import { BP_SCALE } from './geometry';
import { MAX_DIMENSION_MM } from './limits';
import { findFuturePlacement, remainingOffcuts } from './inventory';
import type {
  CandidateEvaluation,
  CutPlan,
  CutProblem,
  FutureScenario,
  ScenarioOutcome,
  VerificationIssue,
} from './types';
import { verifyPlan } from './verifier';

export function validateScenarios(scenarios: FutureScenario[]): VerificationIssue[] {
  const issues: VerificationIssue[] = [];
  if (!Array.isArray(scenarios)) return [{ code: 'SCENARIOS_TYPE', message: 'Scenarios must be an array.' }];
  const ids = new Set<string>();
  let sum = 0;
  scenarios.forEach((s, i) => {
    const path = `scenarios[${i}]`;
    if (!s || typeof s.id !== 'string' || s.id === '') {
      issues.push({ code: 'SCENARIO_ID', message: 'Scenario id must be a non-empty string.', path });
      return;
    }
    if (ids.has(s.id)) issues.push({ code: 'SCENARIO_ID_DUPLICATE', message: `Duplicate scenario id "${s.id}".`, path });
    ids.add(s.id);
    if (!Number.isInteger(s.probabilityBp) || s.probabilityBp < 0 || s.probabilityBp > BP_SCALE) {
      issues.push({
        code: 'PROBABILITY_RANGE',
        message: `Scenario "${s.id}" probability must be an integer number of basis points in [0, ${BP_SCALE}], got ${String(s.probabilityBp)}.`,
        path,
      });
    } else sum += s.probabilityBp;
    const p = s.part;
    const okDim = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_DIMENSION_MM;
    if (!p || !okDim(p.width) || !okDim(p.height)) {
      issues.push({ code: 'SCENARIO_PART', message: `Scenario "${s.id}" part dimensions must be integers mm in [1, ${MAX_DIMENSION_MM}].`, path });
    } else if (typeof p.canRotate !== 'boolean') {
      issues.push({ code: 'SCENARIO_PART', message: `Scenario "${s.id}" part canRotate must be boolean.`, path });
    }
  });
  if (sum > BP_SCALE) {
    issues.push({ code: 'PROBABILITY_SUM', message: `Scenario probabilities sum to ${sum} bp, which exceeds ${BP_SCALE} bp (100%).`, path: 'scenarios' });
  }
  return issues;
}

export type EvaluationResult =
  | { ok: true; evaluation: CandidateEvaluation }
  | { ok: false; issues: VerificationIssue[] };

/**
 * Today's purchase cost plus expected additional future purchase cost for one plan.
 * Probability mass below 100% is treated as "no further order" (zero additional cost).
 */
export function evaluateCandidate(
  problem: CutProblem,
  plan: CutPlan,
  scenarios: FutureScenario[],
  key = '',
): EvaluationResult {
  const sIssues = validateScenarios(scenarios);
  if (sIssues.length > 0) return { ok: false, issues: sIssues };
  const verified = verifyPlan(problem, plan);
  if (!verified.ok) return { ok: false, issues: verified.issues };

  const todayCostMinor = verified.metrics.newSheetsUsed * problem.stock.costMinor;
  const offcuts = remainingOffcuts(problem, verified);

  const outcomes: ScenarioOutcome[] = [];
  const infeasibleScenarioIds: string[] = [];
  let scaled = 0;
  let massBp = 0;
  for (const s of scenarios) {
    const placement = findFuturePlacement(offcuts, s.part, problem.stock, problem.kerf);
    const additional = placement.kind === 'infeasible' ? null : placement.additionalCostMinor;
    outcomes.push({ scenarioId: s.id, probabilityBp: s.probabilityBp, placement, additionalCostMinor: additional });
    massBp += s.probabilityBp;
    if (additional === null) {
      infeasibleScenarioIds.push(s.id);
    } else {
      scaled += s.probabilityBp * (todayCostMinor + additional);
    }
  }
  scaled += (BP_SCALE - massBp) * todayCostMinor;

  if (!Number.isSafeInteger(scaled)) {
    return {
      ok: false,
      issues: [{ code: 'UNSAFE_INTEGER', message: `Expected cost ${scaled} (scaled by ${BP_SCALE}) exceeds the safe integer range; reduce costs or sheet counts.` }],
    };
  }
  const positiveInfeasible = outcomes.some((o) => o.additionalCostMinor === null && o.probabilityBp > 0);
  return {
    ok: true,
    evaluation: {
      planId: plan.id,
      key,
      todayCostMinor,
      outcomes,
      infeasibleScenarioIds,
      expectedCostScaled: positiveInfeasible ? null : scaled,
      expectedCostMinor: positiveInfeasible ? null : scaled / BP_SCALE,
    },
  };
}
