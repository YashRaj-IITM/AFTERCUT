import { BP_SCALE, type CutProblem, type FutureScenario, type VerificationIssue } from '../core';
import { ledgerFromMatrix } from './ledger';
import {
  buildDecisionMatrix,
  infeasibilityIssues,
  NO_ORDER_OUTCOME_ID,
  strCmp,
  type DecisionCandidate,
  type DecisionMatrix,
  type DecisionResult,
  type MatrixRow,
} from './matrix';
import { q, qAdd, qCmp, qSub, toRational, Q0, type Q, type Rational } from './rational';

// ---- Interval-box linear optimisation ---------------------------------------

export interface ProbabilityInterval {
  scenarioId: string;
  minBp: number;
  maxBp: number;
}

interface Box {
  ids: string[];
  lo: number[];
  hi: number[];
}

/**
 * max Σ p_s·w_s + r·wNone over lo ≤ p ≤ hi, r = 10000 − Σp ≥ 0. Exact greedy (fractional knapsack);
 * integer bounds make the optimum integral. Returns value (scaled) and the maximising probabilities.
 */
export function maximizeOverBox(box: Box, w: number[], wNone: number): { value: number; bp: number[] } {
  const p = box.lo.slice();
  let budget = BP_SCALE - p.reduce((a, b) => a + b, 0);
  const order = box.ids.map((_, i) => i).filter((i) => w[i]! - wNone > 0);
  order.sort((a, b) => w[b]! - w[a]! || a - b);
  for (const i of order) {
    if (budget === 0) break;
    const add = Math.min(budget, box.hi[i]! - box.lo[i]!);
    p[i] = p[i]! + add;
    budget -= add;
  }
  const r = BP_SCALE - p.reduce((a, b) => a + b, 0);
  return { value: p.reduce((s, x, i) => s + x * w[i]!, 0) + r * wNone, bp: p };
}

export interface RobustEntry {
  rank: number;
  planId: string;
  key: string;
  /** Max expected cost over the probability box (scaled ×10000). */
  worstCaseExpectedScaled: number;
  worstCaseExpectedMinor: number;
  bestCaseExpectedScaled: number;
  bestCaseExpectedMinor: number;
  /** Probabilities (bp) attaining the worst case, residual included. */
  worstCaseProbabilitiesBp: Record<string, number>;
  /** Candidates that are never worse anywhere in the box and strictly better somewhere. */
  robustlyDominatedBy: string[];
}

export interface RobustRanking {
  intervals: ProbabilityInterval[];
  /** Ranked by worst-case expected cost (Γ-minimax), then best case, then key, then plan id. */
  entries: RobustEntry[];
  minimaxPlanIds: string[];
  /** Not robustly dominated by any candidate. */
  robustlyUndominatedPlanIds: string[];
}

function makeBox(matrix: DecisionMatrix, intervals: ProbabilityInterval[]): DecisionResult<Box> {
  const issues: VerificationIssue[] = [];
  const byId = new Map<string, ProbabilityInterval>();
  for (const iv of intervals) {
    if (!matrix.scenarios.some((s) => s.id === iv.scenarioId)) issues.push({ code: 'INTERVAL_SCENARIO', message: `Unknown scenario "${iv.scenarioId}".` });
    else if (byId.has(iv.scenarioId)) issues.push({ code: 'INTERVAL_DUPLICATE', message: `Duplicate interval for "${iv.scenarioId}".` });
    if (!Number.isInteger(iv.minBp) || !Number.isInteger(iv.maxBp) || iv.minBp < 0 || iv.maxBp > BP_SCALE || iv.minBp > iv.maxBp) {
      issues.push({ code: 'INTERVAL_RANGE', message: `Interval for "${iv.scenarioId}" must satisfy 0 ≤ minBp ≤ maxBp ≤ ${BP_SCALE} (integers).` });
    }
    byId.set(iv.scenarioId, iv);
  }
  if (issues.length > 0) return { ok: false, issues };
  const ids = matrix.scenarios.map((s) => s.id);
  const lo = matrix.scenarios.map((s) => byId.get(s.id)?.minBp ?? s.probabilityBp);
  const hi = matrix.scenarios.map((s) => byId.get(s.id)?.maxBp ?? s.probabilityBp);
  const sumLo = lo.reduce((a, b) => a + b, 0);
  if (sumLo > BP_SCALE) return { ok: false, issues: [{ code: 'INTERVAL_SUM', message: `Interval minimums sum to ${sumLo} bp > ${BP_SCALE}.` }] };
  const inf = infeasibilityIssues(matrix, (id) => id !== NO_ORDER_OUTCOME_ID && hi[ids.indexOf(id)]! > 0);
  if (inf.length > 0) return { ok: false, issues: inf };
  return { ok: true, value: { ids, lo, hi } };
}

const costVec = (row: MatrixRow, box: Box, hi: number[]) => box.ids.map((id, i) => (hi[i]! > 0 ? row.cells[id]!.totalCostMinor! : 0));

export function buildRobustRanking(
  problem: CutProblem,
  candidates: DecisionCandidate[],
  scenarios: FutureScenario[],
  intervals: ProbabilityInterval[],
): DecisionResult<RobustRanking> {
  const m = buildDecisionMatrix(problem, candidates, scenarios);
  return m.ok ? robustFromMatrix(m.value, intervals) : m;
}

export function robustFromMatrix(matrix: DecisionMatrix, intervals: ProbabilityInterval[]): DecisionResult<RobustRanking> {
  const b = makeBox(matrix, intervals);
  if (!b.ok) return b;
  const box = b.value;
  const rows = matrix.rows.map((r) => {
    const w = costVec(r, box, box.hi);
    const worst = maximizeOverBox(box, w, r.todayCostMinor);
    const best = maximizeOverBox(box, w.map((x) => -x), -r.todayCostMinor);
    const probs: Record<string, number> = {};
    box.ids.forEach((id, i) => (probs[id] = worst.bp[i]!));
    probs[NO_ORDER_OUTCOME_ID] = BP_SCALE - worst.bp.reduce((a, x) => a + x, 0);
    return { r, w, worst: worst.value, best: -best.value, probs };
  });
  // i robustly dominates j iff max over box of (E_i − E_j) ≤ 0 and min < 0.
  const dominatedBy = new Map<string, string[]>();
  for (const j of rows) {
    const by: string[] = [];
    for (const i of rows) {
      if (i === j) continue;
      const d = i.w.map((x, k) => x - j.w[k]!);
      const dn = i.r.todayCostMinor - j.r.todayCostMinor;
      const max = maximizeOverBox(box, d, dn).value;
      const min = -maximizeOverBox(box, d.map((x) => -x), -dn).value;
      if (max <= 0 && min < 0) by.push(i.r.planId);
    }
    dominatedBy.set(j.r.planId, by.sort(strCmp));
  }
  rows.sort((a, b) => a.worst - b.worst || a.best - b.best || strCmp(a.r.key, b.r.key) || strCmp(a.r.planId, b.r.planId));
  const entries: RobustEntry[] = [];
  rows.forEach((x, i) => {
    const prev = entries[i - 1];
    entries.push({
      rank: prev && prev.worstCaseExpectedScaled === x.worst ? prev.rank : i + 1,
      planId: x.r.planId,
      key: x.r.key,
      worstCaseExpectedScaled: x.worst,
      worstCaseExpectedMinor: x.worst / BP_SCALE,
      bestCaseExpectedScaled: x.best,
      bestCaseExpectedMinor: x.best / BP_SCALE,
      worstCaseProbabilitiesBp: x.probs,
      robustlyDominatedBy: dominatedBy.get(x.r.planId)!,
    });
  });
  const minWorst = entries[0]!.worstCaseExpectedScaled;
  return {
    ok: true,
    value: {
      intervals,
      entries,
      minimaxPlanIds: entries.filter((e) => e.worstCaseExpectedScaled === minWorst).map((e) => e.planId),
      robustlyUndominatedPlanIds: entries.filter((e) => e.robustlyDominatedBy.length === 0).map((e) => e.planId),
    },
  };
}

// ---- Nearest recommendation boundary in the full probability simplex -------

export interface ProbabilityMove {
  fromOutcomeId: string;
  toOutcomeId: string;
  bp: Rational;
}

export interface RecommendationBoundary {
  recommendedPlanId: string;
  /** Competitor that ties the recommendation first. */
  competitorPlanId: string;
  /** Minimal probability mass to move (total-variation distance, bp). 0 when already tied. */
  shiftBp: Rational;
  moves: ProbabilityMove[];
  /** Outcome probabilities (bp, residual included) at the boundary point. */
  probabilitiesBp: Record<string, number>;
}

export interface BoundaryAnalysis {
  recommendedPlanIds: string[];
  /** Nearest boundary; null when no competitor can ever tie (recommendation is probability-proof). */
  nearest: RecommendationBoundary | null;
  /** Per competitor; null shift = that competitor can never tie. */
  byCompetitor: Array<{ planId: string; shiftBp: Rational | null }>;
}

interface Outc {
  id: string;
  bp: number;
}

/**
 * Smallest total-variation move making `j` tie `c`. Moving δ mass from outcome s to r changes
 * E_j − E_c by δ(d_r − d_s); the optimum sends mass from the largest d_s to the single smallest d_r.
 */
function minimalShift(outs: Outc[], d: number[]): { shift: Q; moves: Array<{ from: number; to: number; bp: Q }> } | null {
  let D = outs.reduce((s, o, i) => s + o.bp * d[i]!, 0);
  if (D <= 0) return { shift: Q0, moves: [] };
  let r = 0;
  d.forEach((x, i) => {
    if (x < d[r]!) r = i;
  });
  const order = outs.map((_, i) => i).filter((i) => i !== r && outs[i]!.bp > 0 && d[i]! > d[r]!);
  order.sort((a, b) => d[b]! - d[a]! || a - b);
  let shift = Q0;
  const moves: Array<{ from: number; to: number; bp: Q }> = [];
  for (const s of order) {
    const gain = d[s]! - d[r]!;
    const full = outs[s]!.bp * gain;
    if (full >= D) {
      const part = q(D, gain);
      moves.push({ from: s, to: r, bp: part });
      return { shift: qAdd(shift, part), moves };
    }
    D -= full;
    shift = qAdd(shift, q(outs[s]!.bp));
    moves.push({ from: s, to: r, bp: q(outs[s]!.bp) });
  }
  return null;
}

export function nearestRecommendationBoundary(
  problem: CutProblem,
  candidates: DecisionCandidate[],
  scenarios: FutureScenario[],
): DecisionResult<BoundaryAnalysis> {
  const m = buildDecisionMatrix(problem, candidates, scenarios);
  return m.ok ? boundaryFromMatrix(m.value) : m;
}

/**
 * Only outcomes every candidate can produce are allowed to receive mass, so the boundary point
 * stays inside the engine's feasible model.
 */
export function boundaryFromMatrix(matrix: DecisionMatrix): DecisionResult<BoundaryAnalysis> {
  const l = ledgerFromMatrix(matrix);
  if (!l.ok) return l;
  const ledger = l.value;
  const recId = ledger.entries[0]!.planId;
  const rec = matrix.rows.find((r) => r.planId === recId)!;
  const outs = matrix.outcomes
    .filter((o) => matrix.rows.every((r) => r.cells[o.id]!.totalCostMinor !== null))
    .map((o) => ({ id: o.id, bp: o.probabilityBp }));
  const byCompetitor: BoundaryAnalysis['byCompetitor'] = [];
  let nearest: RecommendationBoundary | null = null;
  let nearestQ: Q | null = null;
  for (const row of matrix.rows) {
    if (row === rec) continue;
    const d = outs.map((o) => row.cells[o.id]!.totalCostMinor! - rec.cells[o.id]!.totalCostMinor!);
    const res = minimalShift(outs, d);
    byCompetitor.push({ planId: row.planId, shiftBp: res ? toRational(res.shift) : null });
    if (!res) continue;
    if (nearestQ && qCmp(res.shift, nearestQ) >= 0) continue;
    nearestQ = res.shift;
    const probs = outs.map((o) => q(o.bp));
    for (const mv of res.moves) {
      probs[mv.from] = qSub(probs[mv.from]!, mv.bp);
      probs[mv.to] = qAdd(probs[mv.to]!, mv.bp);
    }
    nearest = {
      recommendedPlanId: recId,
      competitorPlanId: row.planId,
      shiftBp: toRational(res.shift),
      moves: res.moves.map((mv) => ({ fromOutcomeId: outs[mv.from]!.id, toOutcomeId: outs[mv.to]!.id, bp: toRational(mv.bp) })),
      probabilitiesBp: Object.fromEntries(outs.map((o, i) => [o.id, Number(probs[i]!.n) / Number(probs[i]!.d)])),
    };
  }
  byCompetitor.sort((a, b) => (a.shiftBp?.value ?? Infinity) - (b.shiftBp?.value ?? Infinity) || strCmp(a.planId, b.planId));
  return { ok: true, value: { recommendedPlanIds: ledger.recommendedPlanIds, nearest, byCompetitor } };
}

