import type { CutPlan, CutProblem, FutureScenario, VerificationIssue } from '../core';
import {
  analyzePareto,
  atlasFromMatrix,
  boundaryFromMatrix,
  buildDecisionMatrix,
  buildPlanCapability,
  classifyDimension,
  compareCapabilities,
  ledgerFromMatrix,
  pairSweepPath,
  robustFromMatrix,
  scenarioSweepPath,
  type BaselineChoice,
  type BoundaryAnalysis,
  type CapabilityComparison,
  type CapabilityOptions,
  type DecisionAtlas,
  type DecisionCandidate,
  type DecisionLedger,
  type DecisionMatrix,
  type DecisionResult,
  type DimRect,
  type LedgerOptions,
  type ParetoAnalysis,
  type ParetoObjective,
  type PathWithCurrent,
  type PlanCapability,
  type ProbabilityInterval,
  type ProbabilityPath,
  type RobustRanking,
} from '../decision';

export type {
  BaselineChoice,
  BoundaryAnalysis,
  CapabilityCategory,
  CapabilityComparison,
  CapabilityOptions,
  ComparisonCell,
  CvarResult,
  DecisionAtlas,
  DecisionCandidate,
  DecisionLedger,
  DecisionMatrix,
  DecisionResult,
  DimRect,
  EvpiResult,
  FittingOffcut,
  LedgerEntry,
  LedgerOptions,
  ParetoAnalysis,
  ParetoObjective,
  PathWithCurrent,
  PlanCapability,
  ProbabilityInterval,
  ProbabilityPath,
  Rational,
  RobustRanking,
} from '../decision';

export interface DecisionEngineAdapter {
  buildDecisionMatrix: (
    problem: CutProblem,
    candidates: DecisionCandidate[],
    scenarios: FutureScenario[],
  ) => DecisionResult<DecisionMatrix>;
  ledgerFromMatrix: (matrix: DecisionMatrix, options?: LedgerOptions) => DecisionResult<DecisionLedger>;
  compareCapabilities: (
    problem: CutProblem,
    planA: CutPlan,
    planB: CutPlan,
    options?: CapabilityOptions,
  ) => DecisionResult<CapabilityComparison>;
  buildPlanCapability: (
    problem: CutProblem,
    plan: CutPlan,
    options?: CapabilityOptions,
  ) => DecisionResult<PlanCapability>;
  classifyDimension: <T extends DimRect>(cells: T[], width: number, height: number) => T | null;
  pairSweepPath: (scenarios: FutureScenario[], idA: string, idB: string) => DecisionResult<PathWithCurrent>;
  scenarioSweepPath: (scenarios: FutureScenario[], scenarioId: string) => DecisionResult<PathWithCurrent>;
  atlasFromMatrix: (
    matrix: DecisionMatrix,
    path: ProbabilityPath,
    current?: { num: number; den: number },
  ) => DecisionResult<DecisionAtlas>;
  robustFromMatrix: (
    matrix: DecisionMatrix,
    intervals: ProbabilityInterval[],
  ) => DecisionResult<RobustRanking>;
  boundaryFromMatrix: (matrix: DecisionMatrix) => DecisionResult<BoundaryAnalysis>;
  analyzePareto: (ledger: DecisionLedger, objectives?: ParetoObjective[]) => ParetoAnalysis;
}

export const liveDecisionAdapter: DecisionEngineAdapter = {
  buildDecisionMatrix,
  ledgerFromMatrix,
  compareCapabilities,
  buildPlanCapability,
  classifyDimension,
  pairSweepPath,
  scenarioSweepPath,
  atlasFromMatrix,
  robustFromMatrix,
  boundaryFromMatrix,
  analyzePareto,
};

export interface DecisionSuiteData {
  matrix: DecisionMatrix;
  ledger: DecisionLedger;
  capabilityComparison: CapabilityComparison | null;
  planACapability: PlanCapability | null;
  atlas: DecisionAtlas | null;
  robust: RobustRanking | null;
  boundary: BoundaryAnalysis | null;
  pareto: ParetoAnalysis;
  issues: VerificationIssue[];
}

export interface DecisionSuiteResult {
  ok: true;
  data: DecisionSuiteData;
}

export interface DecisionSuiteError {
  ok: false;
  issues: VerificationIssue[];
}

export interface DecisionSuiteOptions {
  cvarAlphaBp?: number;
  baseline?: BaselineChoice;
  capabilityCanRotate?: boolean;
  probabilityIntervals?: ProbabilityInterval[];
  paretoObjectives?: ParetoObjective[];
}

/**
 * Evaluates the full `src/decision` analytical suite in a single matrix pass
 * (`buildDecisionMatrix` -> `*FromMatrix`). Returns `{ ok: false, issues }`
 * honestly if inputs or positive-probability scenarios are infeasible.
 */
export function evaluateDecisionSuite(
  adapter: DecisionEngineAdapter | null,
  problem: CutProblem,
  candidates: DecisionCandidate[],
  scenarios: FutureScenario[],
  planA: CutPlan | null,
  planB: CutPlan | null,
  options: DecisionSuiteOptions = {},
): DecisionSuiteResult | DecisionSuiteError | null {
  if (!adapter || candidates.length === 0) return null;

  const issues: VerificationIssue[] = [];
  const matRes = adapter.buildDecisionMatrix(problem, candidates, scenarios);
  if (!matRes.ok) {
    return { ok: false, issues: matRes.issues };
  }
  const matrix = matRes.value;

  const ledgerRes = adapter.ledgerFromMatrix(matrix, {
    cvarAlphaBp: options.cvarAlphaBp ?? 9000,
    baseline: options.baseline ?? { kind: 'conventional' },
  });
  if (!ledgerRes.ok) {
    return { ok: false, issues: ledgerRes.issues };
  }
  const ledger = ledgerRes.value;

  let capabilityComparison: CapabilityComparison | null = null;
  let planACapability: PlanCapability | null = null;
  if (planA && planB) {
    const capRes = adapter.compareCapabilities(problem, planA, planB, {
      canRotate: options.capabilityCanRotate ?? true,
    });
    if (capRes.ok) capabilityComparison = capRes.value;
    else issues.push(...capRes.issues);
  } else if (planA) {
    const capRes = adapter.buildPlanCapability(problem, planA, {
      canRotate: options.capabilityCanRotate ?? true,
    });
    if (capRes.ok) planACapability = capRes.value;
    else issues.push(...capRes.issues);
  }

  let atlas: DecisionAtlas | null = null;
  if (scenarios.length >= 2) {
    const pRes = adapter.pairSweepPath(scenarios, scenarios[0]!.id, scenarios[1]!.id);
    if (pRes.ok) {
      const aRes = adapter.atlasFromMatrix(matrix, pRes.value.path, pRes.value.current);
      if (aRes.ok) atlas = aRes.value;
      else issues.push(...aRes.issues);
    }
  } else if (scenarios.length === 1) {
    const pRes = adapter.scenarioSweepPath(scenarios, scenarios[0]!.id);
    if (pRes.ok) {
      const aRes = adapter.atlasFromMatrix(matrix, pRes.value.path, pRes.value.current);
      if (aRes.ok) atlas = aRes.value;
      else issues.push(...aRes.issues);
    }
  }

  let robust: RobustRanking | null = null;
  if (options.probabilityIntervals && options.probabilityIntervals.length > 0) {
    const rRes = adapter.robustFromMatrix(matrix, options.probabilityIntervals);
    if (rRes.ok) robust = rRes.value;
    else issues.push(...rRes.issues);
  }

  let boundary: BoundaryAnalysis | null = null;
  const bRes = adapter.boundaryFromMatrix(matrix);
  if (bRes.ok) boundary = bRes.value;
  else issues.push(...bRes.issues);

  const pareto = adapter.analyzePareto(ledger, options.paretoObjectives);

  return {
    ok: true,
    data: {
      matrix,
      ledger,
      capabilityComparison,
      planACapability,
      atlas,
      robust,
      boundary,
      pareto,
      issues,
    },
  };
}
