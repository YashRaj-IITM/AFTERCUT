import type {
  CutPlan,
  CutProblem,
  FuturePart,
  FutureScenario,
  OffcutRecord,
  StockSheet,
  VerificationIssue,
} from '../core';

/**
 * Exact TypeScript contracts and adapter interface for `src/decision`
 * (implemented in branch `feature/decision-engine`, commit 15273a8).
 *
 * When `src/decision` is merged into this repository, passing the module exports
 * to `evaluateDecisionSuite(decisionModule, ...)` activates the full suite using
 * a single `buildDecisionMatrix` pass and its `*FromMatrix` consumers.
 * No values are ever fabricated when `adapter` is null.
 */

// ---- Shared Primitives -----------------------------------------------------

export interface Rational {
  num: number;
  den: number;
  value: number;
}

export interface DecisionCandidate {
  plan: CutPlan;
  key: string;
}

export type DecisionResult<T> = { ok: true; value: T } | { ok: false; issues: VerificationIssue[] };

export const NO_ORDER_OUTCOME_ID = 'none';

export type CellSource = 'existing-offcut' | 'new-stock' | 'no-order' | 'infeasible';

export interface MatrixCell {
  totalCostMinor: number | null;
  futureCostMinor: number | null;
  source: CellSource;
  offcutId?: string;
  rotated?: boolean;
}

export interface MatrixRow {
  planId: string;
  key: string;
  plan: CutPlan;
  todayCostMinor: number;
  newSheetsUsed: number;
  kerfAreaMm2: number;
  largestOffcutAreaMm2: number;
  offcuts: OffcutRecord[];
  cells: Record<string, MatrixCell>;
}

export interface OutcomeDef {
  id: string;
  label: string;
  probabilityBp: number;
  residual: boolean;
  part?: FuturePart;
}

export interface DecisionMatrix {
  stock: StockSheet;
  kerf: number;
  scenarios: FutureScenario[];
  outcomes: OutcomeDef[];
  residualBp: number;
  rows: MatrixRow[];
}

// ---- 1. Decision Ledger, CVaR & EVPI ---------------------------------------

export interface CvarResult {
  alphaBp: number;
  tailBp: number;
  numeratorScaled: number;
  valueMinor: number;
  tail: Array<{ outcomeId: string; bp: number; costMinor: number }>;
}

export interface LedgerOutcome {
  outcomeId: string;
  label: string;
  probabilityBp: number;
  residual: boolean;
  totalCostMinor: number | null;
  futureCostMinor: number | null;
  regretMinor: number | null;
  source: CellSource;
  offcutId?: string;
  rotated?: boolean;
}

export interface LedgerEntry {
  rank: number;
  planId: string;
  key: string;
  todayCostMinor: number;
  newSheetsUsed: number;
  kerfAreaMm2: number;
  largestOffcutAreaMm2: number;
  expectedTotalCostScaled: number;
  expectedTotalCostMinor: number;
  expectedFutureCostScaled: number;
  expectedFutureCostMinor: number;
  advantageOverBaselineScaled: number;
  advantageOverBaselineMinor: number;
  expectedRegretScaled: number;
  expectedRegretMinor: number;
  maxRegretMinor: number;
  maxRegretOutcomeIds: string[];
  cvar: CvarResult;
  outcomes: LedgerOutcome[];
}

export type BaselineChoice = { kind: 'conventional' } | { kind: 'plan'; planId: string };

export interface LedgerBaseline {
  kind: 'conventional' | 'plan';
  planId: string;
  conventionalGroupPlanIds: string[];
  recommendedAdvantageScaled: number;
  recommendedAdvantageMinor: number;
  conventionalAdvantageRangeScaled: { min: number; max: number };
  explanation: string;
}

export interface EvpiResult {
  expectedCostWithPerfectInformationScaled: number;
  bestExpectedCostScaled: number;
  evpiScaled: number;
  evpiMinor: number;
  perfectInformationChoices: Record<string, string[]>;
}

export interface DecisionLedger {
  alphaBp: number;
  residualBp: number;
  outcomes: OutcomeDef[];
  entries: LedgerEntry[];
  recommendedPlanIds: string[];
  baseline: LedgerBaseline;
  evpi: EvpiResult;
  minimaxRegretPlanIds: string[];
  minCvarPlanIds: string[];
}

export interface LedgerOptions {
  cvarAlphaBp?: number;
  baseline?: BaselineChoice;
}

// ---- 2. Material Capability Map --------------------------------------------

export interface DimRect {
  w0: number;
  w1: number;
  h0: number;
  h1: number;
}

export interface SvgRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CapabilityOptions {
  canRotate?: boolean;
  domain?: { maxWidth: number; maxHeight: number };
}

export interface CapabilityCell extends DimRect {
  count: number;
  offcutIds: string[];
  newSheetFeasible: boolean;
  svg: SvgRect;
}

export interface CapabilitySvg {
  viewBox: string;
  width: number;
  height: number;
}

export interface PlanCapability {
  planId: string;
  kerf: number;
  canRotate: boolean;
  domain: { maxWidth: number; maxHeight: number };
  offcuts: OffcutRecord[];
  offcutRegions: Array<{
    offcutId: string;
    width: number;
    height: number;
    rects: DimRect[];
    dimensionCount: number;
  }>;
  cells: CapabilityCell[];
  dimensionCount: number;
  svg: CapabilitySvg;
}

export type CapabilityCategory = 'a-only' | 'b-only' | 'shared' | 'unavailable';

export interface ComparisonCell extends DimRect {
  category: CapabilityCategory;
  count: number;
  offcutIdsA: string[];
  offcutIdsB: string[];
  newSheetFeasible: boolean;
  svg: SvgRect;
}

export interface CapabilityComparison {
  planIdA: string;
  planIdB: string;
  kerf: number;
  canRotate: boolean;
  domain: { maxWidth: number; maxHeight: number };
  offcutsA: OffcutRecord[];
  offcutsB: OffcutRecord[];
  cells: ComparisonCell[];
  counts: Record<CapabilityCategory, number>;
  newSheetOnlyCount: number;
  svg: CapabilitySvg;
}

export interface FittingOffcut {
  offcutId: string;
  width: number;
  height: number;
  rotated: boolean;
  enginePick: boolean;
}

// ---- 3. Decision Atlas -----------------------------------------------------

export interface ProbabilityPath {
  from: Record<string, number>;
  to: Record<string, number>;
  label?: string;
}

export interface PathWithCurrent {
  path: ProbabilityPath;
  current: Rational;
}

export interface AtlasLine {
  planIds: string[];
  interceptScaled: number;
  slopeScaled: number;
  costAtStartMinor: number;
  costAtEndMinor: number;
  status: 'interval-optimal' | 'point-optimal' | 'never-optimal';
}

export interface AtlasPoint {
  t: Rational;
  probabilitiesBp: Record<string, number>;
  expectedCostMinor: number;
}

export interface AtlasInterval {
  from: AtlasPoint;
  to: AtlasPoint;
  optimalPlanIds: string[];
}

export interface AtlasBreakpoint extends AtlasPoint {
  tiedPlanIds: string[];
  leftPlanIds: string[];
  rightPlanIds: string[];
}

export interface BreakEven extends AtlasPoint {
  planIdsA: string[];
  planIdsB: string[];
}

export interface NearestBoundary extends AtlasPoint {
  direction: 'left' | 'right' | 'at';
  distance: Rational;
  deltaBp: Record<string, number>;
  nextPlanIds: string[];
}

export interface DecisionAtlas {
  path: ProbabilityPath;
  lines: AtlasLine[];
  intervals: AtlasInterval[];
  breakpoints: AtlasBreakpoint[];
  breakEvens: BreakEven[];
  optimalAtStart: string[];
  optimalAtEnd: string[];
  dominatedPlanIds: string[];
  current?: {
    point: AtlasPoint;
    optimalPlanIds: string[];
    nearestBoundaries: NearestBoundary[];
  };
}

// ---- 4. Robust Ranking & Nearest Recommendation Boundary -------------------

export interface ProbabilityInterval {
  scenarioId: string;
  minBp: number;
  maxBp: number;
}

export interface RobustEntry {
  rank: number;
  planId: string;
  key: string;
  worstCaseExpectedScaled: number;
  worstCaseExpectedMinor: number;
  bestCaseExpectedScaled: number;
  bestCaseExpectedMinor: number;
  worstCaseProbabilitiesBp: Record<string, number>;
  robustlyDominatedBy: string[];
}

export interface RobustRanking {
  intervals: ProbabilityInterval[];
  entries: RobustEntry[];
  minimaxPlanIds: string[];
  robustlyUndominatedPlanIds: string[];
}

export interface ProbabilityMove {
  fromOutcomeId: string;
  toOutcomeId: string;
  bp: Rational;
}

export interface RecommendationBoundary {
  recommendedPlanId: string;
  competitorPlanId: string;
  shiftBp: Rational;
  moves: ProbabilityMove[];
  probabilitiesBp: Record<string, number>;
}

export interface BoundaryAnalysis {
  recommendedPlanIds: string[];
  nearest: RecommendationBoundary | null;
  byCompetitor: Array<{ planId: string; shiftBp: Rational | null }>;
}

// ---- 5. Pareto Analysis ----------------------------------------------------

export type ParetoObjective =
  | 'expectedCost'
  | 'todayCost'
  | 'expectedFutureCost'
  | 'cvar'
  | 'maxRegret'
  | 'kerfArea'
  | 'largestOffcut';

export interface ObjectiveComparison {
  objective: ParetoObjective;
  label: string;
  dominator: number;
  dominated: number;
}

export interface DominanceWitness {
  byPlanId: string;
  strictlyBetter: ObjectiveComparison[];
  equal: ObjectiveComparison[];
  explanation: string;
}

export interface ScenarioWitness {
  byPlanId: string;
  strictlyCheaperOutcomeIds: string[];
  explanation: string;
}

export interface ParetoEntry {
  planId: string;
  key: string;
  values: Record<ParetoObjective, number>;
  dominated: boolean;
  witness: DominanceWitness | null;
  dominatedByPlanIds: string[];
  equivalentPlanIds: string[];
  scenarioWitness: ScenarioWitness | null;
}

export interface ParetoAnalysis {
  objectives: ParetoObjective[];
  frontierPlanIds: string[];
  entries: ParetoEntry[];
}

// ---- Adapter & Suite Bundle ------------------------------------------------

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

export interface DecisionSuiteOptions {
  cvarAlphaBp?: number;
  baseline?: BaselineChoice;
  capabilityCanRotate?: boolean;
  probabilityIntervals?: ProbabilityInterval[];
  paretoObjectives?: ParetoObjective[];
}

/**
 * Evaluates the full `src/decision` analytical suite in a single matrix pass
 * (`buildDecisionMatrix` -> `*FromMatrix`), returning `null` when the module
 * adapter is not yet attached.
 */
export function evaluateDecisionSuite(
  adapter: DecisionEngineAdapter | null,
  problem: CutProblem,
  candidates: DecisionCandidate[],
  scenarios: FutureScenario[],
  planA: CutPlan | null,
  planB: CutPlan | null,
  options: DecisionSuiteOptions = {},
): DecisionSuiteData | null {
  if (!adapter || candidates.length === 0) return null;

  const issues: VerificationIssue[] = [];
  const matRes = adapter.buildDecisionMatrix(problem, candidates, scenarios);
  if (!matRes.ok) {
    return null;
  }
  const matrix = matRes.value;

  const ledgerRes = adapter.ledgerFromMatrix(matrix, {
    cvarAlphaBp: options.cvarAlphaBp ?? 9000,
    baseline: options.baseline ?? { kind: 'conventional' },
  });
  if (!ledgerRes.ok) return null;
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
    matrix,
    ledger,
    capabilityComparison,
    planACapability,
    atlas,
    robust,
    boundary,
    pareto,
    issues,
  };
}
