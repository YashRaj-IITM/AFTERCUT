import { BP_SCALE, type CutProblem, type FutureScenario } from '../core';
import {
  buildDecisionMatrix,
  cellCost,
  infeasibilityIssues,
  strCmp,
  type CellSource,
  type DecisionCandidate,
  type DecisionMatrix,
  type DecisionResult,
  type OutcomeDef,
} from './matrix';

export interface WeightedOutcome {
  id: string;
  /** Probability in basis points. */
  bp: number;
  costMinor: number;
}

export interface CvarResult {
  alphaBp: number;
  /** 10000 - alphaBp: the probability mass of the upper tail. */
  tailBp: number;
  /** Exact Σ(bp taken × cost) over the tail. CVaR = numeratorScaled / tailBp. */
  numeratorScaled: number;
  valueMinor: number;
  /** Tail composition, worst cost first. The boundary atom may be split. */
  tail: Array<{ outcomeId: string; bp: number; costMinor: number }>;
}

/**
 * Upper-tail CVaR of a discrete cost distribution (Rockafellar–Uryasev, atom at the quantile split).
 * Probabilities must sum to 10000 bp. Exact: all quantities are integers until the final division.
 */
export function conditionalValueAtRisk(dist: WeightedOutcome[], alphaBp = 9000): CvarResult {
  if (!Number.isInteger(alphaBp) || alphaBp < 0 || alphaBp >= BP_SCALE) {
    throw new RangeError(`alphaBp must be an integer in [0, ${BP_SCALE - 1}], got ${alphaBp}`);
  }
  const total = dist.reduce((s, d) => s + d.bp, 0);
  if (total !== BP_SCALE) throw new RangeError(`distribution mass must be ${BP_SCALE} bp, got ${total}`);
  const tailBp = BP_SCALE - alphaBp;
  const sorted = dist
    .map((d, i) => ({ ...d, i }))
    .filter((d) => d.bp > 0)
    .sort((a, b) => b.costMinor - a.costMinor || a.i - b.i);
  let left = tailBp;
  let numeratorScaled = 0;
  const tail: CvarResult['tail'] = [];
  for (const d of sorted) {
    if (left === 0) break;
    const take = Math.min(left, d.bp);
    left -= take;
    numeratorScaled += take * d.costMinor;
    tail.push({ outcomeId: d.id, bp: take, costMinor: d.costMinor });
  }
  return { alphaBp, tailBp, numeratorScaled, valueMinor: numeratorScaled / tailBp, tail };
}

export interface LedgerOutcome {
  outcomeId: string;
  label: string;
  probabilityBp: number;
  residual: boolean;
  totalCostMinor: number | null;
  futureCostMinor: number | null;
  /** Cost minus the cheapest evaluated candidate for this outcome; null if any candidate is infeasible here. */
  regretMinor: number | null;
  source: CellSource;
  offcutId?: string;
  rotated?: boolean;
}

export interface LedgerEntry {
  /** Competition rank by expected total cost (ties share a rank). */
  rank: number;
  planId: string;
  key: string;
  todayCostMinor: number;
  newSheetsUsed: number;
  kerfAreaMm2: number;
  largestOffcutAreaMm2: number;
  /** Σ bp × (today + future), residual mass at today's cost. Divide by 10000 for minor units. */
  expectedTotalCostScaled: number;
  expectedTotalCostMinor: number;
  expectedFutureCostScaled: number;
  expectedFutureCostMinor: number;
  /** Baseline expected cost minus this candidate's (positive = cheaper than baseline). */
  advantageOverBaselineScaled: number;
  advantageOverBaselineMinor: number;
  expectedRegretScaled: number;
  expectedRegretMinor: number;
  /** Max regret over positive-probability outcomes (residual included). */
  maxRegretMinor: number;
  maxRegretOutcomeIds: string[];
  cvar: CvarResult;
  outcomes: LedgerOutcome[];
}

export type BaselineChoice = { kind: 'conventional' } | { kind: 'plan'; planId: string };

export interface LedgerBaseline {
  kind: 'conventional' | 'plan';
  planId: string;
  /**
   * Candidates a future-blind optimiser cannot tell apart: fewest new-sheet cost today, then least kerf area.
   * The conventional baseline is one of them (larger largest offcut, then key, then plan id).
   */
  conventionalGroupPlanIds: string[];
  /** Baseline expected cost minus the recommended candidate's. */
  recommendedAdvantageScaled: number;
  recommendedAdvantageMinor: number;
  /** Recommended advantage against the best and the worst member of the conventional group. */
  conventionalAdvantageRangeScaled: { min: number; max: number };
  explanation: string;
}

export interface EvpiResult {
  /** Σ bp × min over evaluated candidates of the outcome cost (perfect foresight within this candidate set). */
  expectedCostWithPerfectInformationScaled: number;
  bestExpectedCostScaled: number;
  /** Candidate-relative EVPI = best expected cost − expected cost with perfect information. */
  evpiScaled: number;
  evpiMinor: number;
  /** Which candidates you would pick if you knew each outcome in advance. */
  perfectInformationChoices: Record<string, string[]>;
}

export interface DecisionLedger {
  alphaBp: number;
  residualBp: number;
  /** Outcomes with the residual included only when it carries mass. */
  outcomes: OutcomeDef[];
  /** In engine ranking order. */
  entries: LedgerEntry[];
  recommendedPlanIds: string[];
  baseline: LedgerBaseline;
  evpi: EvpiResult;
  minimaxRegretPlanIds: string[];
  minCvarPlanIds: string[];
}

export interface LedgerOptions {
  /** CVaR confidence level in bp (default 9000 = CVaR90). */
  cvarAlphaBp?: number;
  baseline?: BaselineChoice;
}

export function buildDecisionLedger(
  problem: CutProblem,
  candidates: DecisionCandidate[],
  scenarios: FutureScenario[],
  options: LedgerOptions = {},
): DecisionResult<DecisionLedger> {
  const m = buildDecisionMatrix(problem, candidates, scenarios);
  return m.ok ? ledgerFromMatrix(m.value, options) : m;
}

const argminIds = <T>(xs: T[], f: (x: T) => number, id: (x: T) => string): string[] => {
  const best = Math.min(...xs.map(f));
  return xs.filter((x) => f(x) === best).map(id);
};

export function ledgerFromMatrix(matrix: DecisionMatrix, options: LedgerOptions = {}): DecisionResult<DecisionLedger> {
  const alphaBp = options.cvarAlphaBp ?? 9000;
  if (!Number.isInteger(alphaBp) || alphaBp < 0 || alphaBp >= BP_SCALE) {
    return { ok: false, issues: [{ code: 'CVAR_ALPHA', message: `cvarAlphaBp must be an integer in [0, ${BP_SCALE - 1}].` }] };
  }
  const infeasible = infeasibilityIssues(matrix, (id) => matrix.outcomes.find((o) => o.id === id)!.probabilityBp > 0);
  if (infeasible.length > 0) return { ok: false, issues: infeasible };

  const outcomes = matrix.outcomes.filter((o) => !o.residual || o.probabilityBp > 0);
  const live = outcomes.filter((o) => o.probabilityBp > 0);
  const { rows } = matrix;

  const minCost = new Map<string, number | null>();
  for (const o of outcomes) {
    const costs = rows.map((r) => cellCost(r, o.id));
    minCost.set(o.id, costs.some((c) => c === null) ? null : Math.min(...(costs as number[])));
  }

  const drafts = rows.map((r) => {
    let expected = 0;
    let future = 0;
    let regretScaled = 0;
    let maxRegret = 0;
    const lo: LedgerOutcome[] = [];
    for (const o of outcomes) {
      const cell = r.cells[o.id]!;
      const min = minCost.get(o.id)!;
      const regret = cell.totalCostMinor === null || min === null ? null : cell.totalCostMinor - min;
      if (o.probabilityBp > 0) {
        expected += o.probabilityBp * cell.totalCostMinor!;
        future += o.probabilityBp * cell.futureCostMinor!;
        regretScaled += o.probabilityBp * regret!;
        maxRegret = Math.max(maxRegret, regret!);
      }
      lo.push({
        outcomeId: o.id,
        label: o.label,
        probabilityBp: o.probabilityBp,
        residual: o.residual,
        totalCostMinor: cell.totalCostMinor,
        futureCostMinor: cell.futureCostMinor,
        regretMinor: regret,
        source: cell.source,
        ...(cell.offcutId !== undefined ? { offcutId: cell.offcutId } : {}),
        ...(cell.rotated !== undefined ? { rotated: cell.rotated } : {}),
      });
    }
    const cvar = conditionalValueAtRisk(
      live.map((o) => ({ id: o.id, bp: o.probabilityBp, costMinor: r.cells[o.id]!.totalCostMinor! })),
      alphaBp,
    );
    return {
      r,
      expected,
      future,
      regretScaled,
      maxRegret,
      maxRegretOutcomeIds: lo.filter((x) => x.probabilityBp > 0 && x.regretMinor === maxRegret).map((x) => x.outcomeId),
      cvar,
      lo,
    };
  });

  drafts.sort(
    (a, b) =>
      a.expected - b.expected ||
      // Same tie-break as core rankCandidates: maximum regret. Expected regret differs from expected cost by a
      // constant across candidates (candidate-relative EVPI), so it can never break a tie.
      a.maxRegret - b.maxRegret ||
      a.r.kerfAreaMm2 - b.r.kerfAreaMm2 ||
      b.r.largestOffcutAreaMm2 - a.r.largestOffcutAreaMm2 ||
      strCmp(a.r.key, b.r.key) ||
      strCmp(a.r.planId, b.r.planId),
  );

  // Baseline.
  const minToday = Math.min(...drafts.map((d) => d.r.todayCostMinor));
  const cheapToday = drafts.filter((d) => d.r.todayCostMinor === minToday);
  const minKerf = Math.min(...cheapToday.map((d) => d.r.kerfAreaMm2));
  const convGroup = cheapToday
    .filter((d) => d.r.kerfAreaMm2 === minKerf)
    .sort((a, b) => b.r.largestOffcutAreaMm2 - a.r.largestOffcutAreaMm2 || strCmp(a.r.key, b.r.key) || strCmp(a.r.planId, b.r.planId));
  const choice = options.baseline ?? { kind: 'conventional' };
  let baseDraft = convGroup[0]!;
  if (choice.kind === 'plan') {
    const found = drafts.find((d) => d.r.planId === choice.planId);
    if (!found) return { ok: false, issues: [{ code: 'BASELINE_UNKNOWN', message: `Baseline plan "${choice.planId}" is not among the candidates.` }] };
    baseDraft = found;
  }
  const best = drafts[0]!;
  const advantages = convGroup.map((d) => d.expected - best.expected);

  const entries: LedgerEntry[] = [];
  drafts.forEach((d, i) => {
    const prev = entries[i - 1];
    const adv = baseDraft.expected - d.expected;
    entries.push({
      rank: prev && drafts[i - 1]!.expected === d.expected ? prev.rank : i + 1,
      planId: d.r.planId,
      key: d.r.key,
      todayCostMinor: d.r.todayCostMinor,
      newSheetsUsed: d.r.newSheetsUsed,
      kerfAreaMm2: d.r.kerfAreaMm2,
      largestOffcutAreaMm2: d.r.largestOffcutAreaMm2,
      expectedTotalCostScaled: d.expected,
      expectedTotalCostMinor: d.expected / BP_SCALE,
      expectedFutureCostScaled: d.future,
      expectedFutureCostMinor: d.future / BP_SCALE,
      advantageOverBaselineScaled: adv,
      advantageOverBaselineMinor: adv / BP_SCALE,
      expectedRegretScaled: d.regretScaled,
      expectedRegretMinor: d.regretScaled / BP_SCALE,
      maxRegretMinor: d.maxRegret,
      maxRegretOutcomeIds: d.maxRegretOutcomeIds,
      cvar: d.cvar,
      outcomes: d.lo,
    });
  });

  // Candidate-relative EVPI.
  let perfect = 0;
  const choices: Record<string, string[]> = {};
  for (const o of live) {
    const min = minCost.get(o.id)!;
    perfect += o.probabilityBp * min!;
    choices[o.id] = rows.filter((r) => cellCost(r, o.id) === min).map((r) => r.planId);
  }
  const evpiScaled = best.expected - perfect;

  const recommendedAdvantageScaled = baseDraft.expected - best.expected;
  const baseline: LedgerBaseline = {
    kind: choice.kind,
    planId: baseDraft.r.planId,
    conventionalGroupPlanIds: convGroup.map((d) => d.r.planId),
    recommendedAdvantageScaled,
    recommendedAdvantageMinor: recommendedAdvantageScaled / BP_SCALE,
    conventionalAdvantageRangeScaled: { min: Math.min(...advantages), max: Math.max(...advantages) },
    explanation:
      choice.kind === 'plan'
        ? `Baseline is the caller-selected plan "${baseDraft.r.planId}".`
        : `Conventional baseline: least purchase today (${minToday}), then least kerf area (${minKerf} mm²) — ` +
          `${convGroup.length} candidate(s) qualify; "${baseDraft.r.planId}" chosen by larger largest offcut, key, id. ` +
          `Modeled advantage of the recommendation over this group ranges ${Math.min(...advantages) / BP_SCALE}–${Math.max(...advantages) / BP_SCALE} minor units.`,
  };

  return {
    ok: true,
    value: {
      alphaBp,
      residualBp: matrix.residualBp,
      outcomes,
      entries,
      recommendedPlanIds: entries.filter((e) => e.expectedTotalCostScaled === best.expected).map((e) => e.planId),
      baseline,
      evpi: {
        expectedCostWithPerfectInformationScaled: perfect,
        bestExpectedCostScaled: best.expected,
        evpiScaled,
        evpiMinor: evpiScaled / BP_SCALE,
        perfectInformationChoices: choices,
      },
      minimaxRegretPlanIds: argminIds(entries, (e) => e.maxRegretMinor, (e) => e.planId),
      minCvarPlanIds: argminIds(entries, (e) => e.cvar.numeratorScaled, (e) => e.planId),
    },
  };
}
