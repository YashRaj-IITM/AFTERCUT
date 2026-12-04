import { BP_SCALE } from './geometry';
import { findFuturePlacement } from './inventory';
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
  /**
   * sum(bp * regret), scaled by 10000. For display only: it differs from expected cost by a constant across
   * candidates (it equals the expected value of perfect information among the evaluated set), so it cannot break ties.
   */
  expectedRegretScaled: number;
  /** Largest regret among positive-probability outcomes, minor units. Used as the tie-break (minimax). */
  maxRegretMinor: number;
  /** Per-scenario regret, minor units; null when the scenario is infeasible for this candidate ("none" = no further order). */
  regretByScenario: Record<string, number | null>;
  kerfAreaMm2: number;
  largestOffcutAreaMm2: number;
  /** True when expected cost equals the best expected cost. */
  tiedForBest: boolean;
}

export interface ExcludedCandidate {
  planId: string;
  key: string;
  infeasibleScenarioIds: string[];
  /**
   * infeasible-from-stock: a listed scenario cannot be cut even from a new sheet.
   * infeasible-after-plan: every listed scenario could be cut from new stock, but not from the material this plan leaves.
   */
  reason: 'infeasible-from-stock' | 'infeasible-after-plan';
}

export type RankingResult =
  | {
      ok: true;
      /** Candidates with a defined expected cost, best first. */
      ranked: RankedCandidate[];
      /** Plan ids sharing the best expected cost (length > 1 means a tie on the primary metric). */
      bestTieGroup: string[];
      /** Candidates left out because a positive-probability scenario is infeasible for them. */
      excluded: ExcludedCandidate[];
    }
  | { ok: false; issues: VerificationIssue[] };

export const NO_ORDER_ID = 'none';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Rank candidates. Order: expected cost, maximum regret, kerf area, larger largest offcut, key, plan id.
 * The result is "best among evaluated candidates", never a global optimum.
 * A candidate is excluded (not the whole ranking aborted) when a positive-probability scenario is infeasible for it.
 */
export function rankCandidates(
  problem: CutProblem,
  candidates: Array<{ plan: CutPlan; key: string }>,
  scenarios: FutureScenario[],
): RankingResult {
  const sIssues = validateScenarios(scenarios);
  if (sIssues.length > 0) return { ok: false, issues: sIssues };
  if (candidates.length === 0) return { ok: false, issues: [{ code: 'NO_CANDIDATES', message: 'No candidates to rank.' }] };

  const stockFeasible = new Map<string, boolean>();
  for (const s of scenarios) {
    stockFeasible.set(s.id, findFuturePlacement([], s.part, problem.stock, problem.kerf).kind !== 'infeasible');
  }

  const evals: Array<{ c: { plan: CutPlan; key: string }; e: CandidateEvaluation; kerf: number; largest: number }> = [];
  const excluded: ExcludedCandidate[] = [];
  const issues: VerificationIssue[] = [];
  for (const c of candidates) {
    const r = evaluateCandidate(problem, c.plan, scenarios, c.key);
    if (!r.ok) {
      issues.push(...r.issues.map((i) => ({ ...i, message: `Plan "${c.plan.id}": ${i.message}` })));
      continue;
    }
    if (r.evaluation.expectedCostScaled === null) {
      const ids = r.evaluation.outcomes.filter((o) => o.additionalCostMinor === null && o.probabilityBp > 0).map((o) => o.scenarioId);
      excluded.push({
        planId: c.plan.id,
        key: c.key,
        infeasibleScenarioIds: ids,
        reason: ids.some((id) => !stockFeasible.get(id)) ? 'infeasible-from-stock' : 'infeasible-after-plan',
      });
      continue;
    }
    const v = verifyPlan(problem, c.plan);
    if (!v.ok) continue; // unreachable: evaluateCandidate verified it
    evals.push({ c, e: r.evaluation, kerf: v.metrics.kerfAreaMm2, largest: v.offcuts.reduce((m, o) => Math.max(m, o.rect.w * o.rect.h), 0) });
  }
  if (issues.length > 0) return { ok: false, issues };
  excluded.sort((a, b) => cmp(a.key, b.key) || cmp(a.planId, b.planId));

  if (evals.length === 0) {
    const fromStock = new Set<string>();
    const afterPlan = new Set<string>();
    for (const x of excluded) {
      for (const id of x.infeasibleScenarioIds) (stockFeasible.get(id) ? afterPlan : fromStock).add(id);
    }
    return {
      ok: false,
      issues: [
        ...[...fromStock].map((id) => {
          const s = scenarios.find((x) => x.id === id)!;
          return {
            code: 'SCENARIO_INFEASIBLE',
            message: `Scenario "${id}" (${s.part.width}×${s.part.height}) cannot be produced even from a new sheet under the supported model; no cost is reported.`,
          };
        }),
        ...[...afterPlan].map((id) => ({
          code: 'SCENARIO_INFEASIBLE_AFTER_PLAN',
          message: `Scenario "${id}" can be cut from a new sheet but is infeasible after every evaluated plan; no cost is reported.`,
        })),
      ],
    };
  }

  const massBp = scenarios.reduce((s, x) => s + x.probabilityBp, 0);
  const residualBp = BP_SCALE - massBp;

  const total = (e: CandidateEvaluation, sid: string): number | null => {
    if (sid === NO_ORDER_ID) return e.todayCostMinor;
    const o = e.outcomes.find((x) => x.scenarioId === sid)!;
    return o.additionalCostMinor === null ? null : e.todayCostMinor + o.additionalCostMinor;
  };
  const bpOf = (sid: string) => (sid === NO_ORDER_ID ? residualBp : scenarios.find((s) => s.id === sid)!.probabilityBp);
  const allIds = residualBp > 0 ? [...scenarios.map((s) => s.id), NO_ORDER_ID] : scenarios.map((s) => s.id);
  const minCost = new Map<string, number | null>();
  for (const sid of allIds) {
    const vals = evals.map((x) => total(x.e, sid)).filter((v): v is number => v !== null);
    minCost.set(sid, vals.length > 0 ? Math.min(...vals) : null);
  }

  const rows = evals.map((x) => {
    const regretByScenario: Record<string, number | null> = {};
    let expectedRegretScaled = 0;
    let maxRegretMinor = 0;
    for (const sid of allIds) {
      const t = total(x.e, sid);
      const m = minCost.get(sid)!;
      const regret = t === null || m === null ? null : t - m;
      regretByScenario[sid] = regret;
      if (regret !== null) {
        expectedRegretScaled += bpOf(sid) * regret;
        if (bpOf(sid) > 0) maxRegretMinor = Math.max(maxRegretMinor, regret);
      }
    }
    return { x, regretByScenario, expectedRegretScaled, maxRegretMinor };
  });

  rows.sort(
    (a, b) =>
      a.x.e.expectedCostScaled! - b.x.e.expectedCostScaled! ||
      a.maxRegretMinor - b.maxRegretMinor ||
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
  return { ok: true, ranked, bestTieGroup: ranked.filter((r) => r.tiedForBest).map((r) => r.planId), excluded };
}
