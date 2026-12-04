import { BP_SCALE } from './geometry';
import { evaluateCandidate, validateScenarios } from './scenarios';
import type { CandidateEvaluation, CutPlan, CutProblem, FutureScenario, VerificationIssue } from './types';
import { verifyPlan } from './verifier';

export interface RankedCandidate {
  /** Competition rank by expected cost: tied candidates share a rank. */
  rank: number;
  planId: string;
  key: string;
  evaluation: CandidateEvaluation;
  expectedCostScaled: number;
  /** sum(bp * regret) over scenarios (and the implicit "no further order" mass). Scaled by 10000. */
  expectedRegretScaled: number;
  /** Largest per-scenario regret among positive-probability outcomes, minor units. */
  maxRegretMinor: number;
  /** Per-scenario regret in minor units, keyed by scenario id ("none" = residual no-order mass). */
  regretByScenario: Record<string, number>;
  kerfAreaMm2: number;
  largestOffcutAreaMm2: number;
  /** True when expected cost equals the best expected cost. */
  tiedForBest: boolean;
}

export type RankingResult =
  | {
      ok: true;
      ranked: RankedCandidate[];
      /** Plan ids sharing the best expected cost (length > 1 means a tie on the primary metric). */
      bestTieGroup: string[];
    }
  | { ok: false; issues: VerificationIssue[] };

export const NO_ORDER_ID = 'none';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Rank candidates. Order: expected cost, expected regret, kerf area, larger largest offcut, key, plan id.
 * The result is "best among evaluated candidates", never a global optimum.
 */
export function rankCandidates(
  problem: CutProblem,
  candidates: Array<{ plan: CutPlan; key: string }>,
  scenarios: FutureScenario[],
): RankingResult {
  const sIssues = validateScenarios(scenarios);
  if (sIssues.length > 0) return { ok: false, issues: sIssues };
  if (candidates.length === 0) return { ok: false, issues: [{ code: 'NO_CANDIDATES', message: 'No candidates to rank.' }] };

  const evals: Array<{ c: { plan: CutPlan; key: string }; e: CandidateEvaluation; kerf: number; largest: number }> = [];
  const issues: VerificationIssue[] = [];
  for (const c of candidates) {
    const r = evaluateCandidate(problem, c.plan, scenarios, c.key);
    if (!r.ok) {
      issues.push(...r.issues.map((i) => ({ ...i, message: `Plan "${c.plan.id}": ${i.message}` })));
      continue;
    }
    const v = verifyPlan(problem, c.plan);
    if (!v.ok) continue; // unreachable: evaluateCandidate verified it
    const largest = v.offcuts.reduce((m, o) => Math.max(m, o.rect.w * o.rect.h), 0);
    evals.push({ c, e: r.evaluation, kerf: v.metrics.kerfAreaMm2, largest });
  }
  if (issues.length > 0) return { ok: false, issues };

  const infeasible = new Set<string>();
  for (const x of evals) for (const id of x.e.infeasibleScenarioIds) infeasible.add(id);
  const positiveInfeasible = scenarios.filter((s) => infeasible.has(s.id) && s.probabilityBp > 0);
  if (positiveInfeasible.length > 0) {
    return {
      ok: false,
      issues: positiveInfeasible.map((s) => ({
        code: 'SCENARIO_INFEASIBLE',
        message: `Scenario "${s.id}" (${s.part.width}×${s.part.height}) cannot be produced even from a new sheet under the supported model; no cost is reported.`,
      })),
    };
  }

  const massBp = scenarios.reduce((s, x) => s + x.probabilityBp, 0);
  const residualBp = BP_SCALE - massBp;

  // Per-scenario minimum total cost across the evaluated candidate set.
  const total = (e: CandidateEvaluation, sid: string): number => {
    if (sid === NO_ORDER_ID) return e.todayCostMinor;
    const o = e.outcomes.find((x) => x.scenarioId === sid)!;
    return e.todayCostMinor + (o.additionalCostMinor ?? 0);
  };
  const scenarioIds = scenarios.map((s) => s.id);
  const bpOf = (sid: string) => (sid === NO_ORDER_ID ? residualBp : scenarios.find((s) => s.id === sid)!.probabilityBp);
  const allIds = residualBp > 0 ? [...scenarioIds, NO_ORDER_ID] : scenarioIds;
  const minCost = new Map<string, number>();
  for (const sid of allIds) minCost.set(sid, Math.min(...evals.map((x) => total(x.e, sid))));

  const rows = evals.map((x) => {
    const regretByScenario: Record<string, number> = {};
    let expectedRegretScaled = 0;
    let maxRegretMinor = 0;
    for (const sid of allIds) {
      const regret = total(x.e, sid) - minCost.get(sid)!;
      regretByScenario[sid] = regret;
      expectedRegretScaled += bpOf(sid) * regret;
      if (bpOf(sid) > 0) maxRegretMinor = Math.max(maxRegretMinor, regret);
    }
    return { x, regretByScenario, expectedRegretScaled, maxRegretMinor };
  });

  rows.sort(
    (a, b) =>
      a.x.e.expectedCostScaled! - b.x.e.expectedCostScaled! ||
      a.expectedRegretScaled - b.expectedRegretScaled ||
      a.x.kerf - b.x.kerf ||
      b.x.largest - a.x.largest ||
      cmp(a.x.c.key, b.x.c.key) ||
      cmp(a.x.c.plan.id, b.x.c.plan.id),
  );

  const best = rows[0]!.x.e.expectedCostScaled!;
  const ranked: RankedCandidate[] = [];
  rows.forEach((r, i) => {
    const prev = ranked[i - 1];
    const sameCost = prev && prev.expectedCostScaled === r.x.e.expectedCostScaled;
    ranked.push({
      rank: sameCost ? prev.rank : i + 1,
      planId: r.x.c.plan.id,
      key: r.x.c.key,
      evaluation: r.x.e,
      expectedCostScaled: r.x.e.expectedCostScaled!,
      expectedRegretScaled: r.expectedRegretScaled,
      maxRegretMinor: r.maxRegretMinor,
      regretByScenario: r.regretByScenario,
      kerfAreaMm2: r.x.kerf,
      largestOffcutAreaMm2: r.x.largest,
      tiedForBest: r.x.e.expectedCostScaled === best,
    });
  });
  return { ok: true, ranked, bestTieGroup: ranked.filter((r) => r.tiedForBest).map((r) => r.planId) };
}
