import { BP_SCALE, type CutProblem, type FutureScenario, type VerificationIssue } from '../core';
import {
  buildDecisionMatrix,
  infeasibilityIssues,
  NO_ORDER_OUTCOME_ID,
  strCmp,
  type DecisionCandidate,
  type DecisionMatrix,
  type DecisionResult,
} from './matrix';
import { Q0, Q1, q, qAbs, qAdd, qCmp, qDiv, qMul, qSub, toRational, type Q, type Rational } from './rational';

// ---- Pure lower envelope of lines on [0, 1] ---------------------------------

/** A line value(t) = intercept + slope × t, integers (scaled costs). */
export interface EnvelopeLine {
  id: string;
  intercept: bigint;
  slope: bigint;
}

export interface EnvelopeInterval {
  from: Q;
  to: Q;
  /** Ids of the (identical) lines optimal on the whole closed interval. */
  lineIds: string[];
}

export interface EnvelopeResult {
  intervals: EnvelopeInterval[];
  /** Interior points where the optimal line changes. */
  breakpoints: Q[];
  /** For every line id: interval-optimal, optimal at isolated points only, or never optimal on [0, 1]. */
  status: Record<string, 'interval-optimal' | 'point-optimal' | 'never-optimal'>;
  /** Ids of lines achieving the minimum at t (exact). */
  optimalAt: (t: Q) => string[];
}

const valueAt = (l: { intercept: bigint; slope: bigint }, t: Q): Q => q(l.intercept * t.d + l.slope * t.n, t.d);

/**
 * Exact lower envelope over t ∈ [0, 1]. Identical lines are grouped; parallel lines never cross;
 * concurrent lines at a breakpoint are all reported as optimal there.
 */
export function lowerEnvelope(lines: EnvelopeLine[]): EnvelopeResult {
  if (lines.length === 0) throw new Error('lowerEnvelope: no lines');
  const classes = new Map<string, { intercept: bigint; slope: bigint; ids: string[] }>();
  for (const l of lines) {
    const k = `${l.intercept}:${l.slope}`;
    const c = classes.get(k);
    if (c) c.ids.push(l.id);
    else classes.set(k, { intercept: l.intercept, slope: l.slope, ids: [l.id] });
  }
  const cls = [...classes.values()];
  for (const c of cls) c.ids.sort(strCmp);

  let cur = cls.reduce((b, c) => (c.intercept < b.intercept || (c.intercept === b.intercept && c.slope < b.slope) ? c : b));
  let t = Q0;
  const intervals: EnvelopeInterval[] = [];
  const breakpoints: Q[] = [];
  for (;;) {
    let next: (typeof cls)[number] | null = null;
    let nextT: Q | null = null;
    for (const c of cls) {
      if (c.slope >= cur.slope) continue;
      const tc = q(c.intercept - cur.intercept, cur.slope - c.slope);
      if (qCmp(tc, Q1) >= 0 || qCmp(tc, t) <= 0) continue; // a crossing at t = 1 is a touch, not a new interval
      if (!nextT || qCmp(tc, nextT) < 0 || (qCmp(tc, nextT) === 0 && c.slope < next!.slope)) {
        next = c;
        nextT = tc;
      }
    }
    if (!next || !nextT) {
      intervals.push({ from: t, to: Q1, lineIds: cur.ids });
      break;
    }
    intervals.push({ from: t, to: nextT, lineIds: cur.ids });
    breakpoints.push(nextT);
    t = nextT;
    cur = next;
  }

  const envAt = (x: Q): Q => {
    const iv = intervals.find((i) => qCmp(x, i.from) >= 0 && qCmp(x, i.to) <= 0)!;
    const c = cls.find((k) => k.ids[0] === iv.lineIds[0])!;
    return valueAt(c, x);
  };
  const optimalAt = (x: Q): string[] => {
    const e = envAt(x);
    return cls.filter((c) => qCmp(valueAt(c, x), e) === 0).flatMap((c) => c.ids).sort(strCmp);
  };
  const status: EnvelopeResult['status'] = {};
  for (const l of lines) status[l.id] = 'never-optimal';
  for (const p of [Q0, ...breakpoints, Q1]) for (const id of optimalAt(p)) status[id] = 'point-optimal';
  for (const iv of intervals) for (const id of iv.lineIds) status[id] = 'interval-optimal';
  return { intervals, breakpoints, status, optimalAt };
}

/** t where two lines are equal, or null if parallel/identical or outside [0, 1]. */
export function lineCrossing(a: { intercept: bigint; slope: bigint }, b: { intercept: bigint; slope: bigint }): Q | null {
  if (a.slope === b.slope) return null;
  const t = q(b.intercept - a.intercept, a.slope - b.slope);
  return qCmp(t, Q0) < 0 || qCmp(t, Q1) > 0 ? null : t;
}

// ---- Probability paths ------------------------------------------------------

/** Scenario probabilities (bp) at t = 0 and t = 1; probabilities move linearly in between. */
export interface ProbabilityPath {
  from: Record<string, number>;
  to: Record<string, number>;
  label?: string;
}

export interface PathWithCurrent {
  path: ProbabilityPath;
  /** Where the scenarios' own probabilities sit on the path. */
  current: Rational;
}

const bpMap = (s: FutureScenario[]) => Object.fromEntries(s.map((x) => [x.id, x.probabilityBp]));

/** Sweep one scenario from 0 bp to all unassigned mass; others fixed, the residual absorbs the change. */
export function scenarioSweepPath(scenarios: FutureScenario[], scenarioId: string): DecisionResult<PathWithCurrent> {
  const s = scenarios.find((x) => x.id === scenarioId);
  if (!s) return { ok: false, issues: [{ code: 'SCENARIO_UNKNOWN', message: `Unknown scenario "${scenarioId}".` }] };
  const others = scenarios.reduce((m, x) => m + (x.id === scenarioId ? 0 : x.probabilityBp), 0);
  const max = BP_SCALE - others;
  if (max <= 0) return { ok: false, issues: [{ code: 'PATH_EMPTY', message: 'Other scenarios already use all probability mass.' }] };
  const from = bpMap(scenarios);
  const to = bpMap(scenarios);
  from[scenarioId] = 0;
  to[scenarioId] = max;
  return { ok: true, value: { path: { from, to, label: `${s.label}: 0 → ${max} bp` }, current: toRational(q(s.probabilityBp, max)) } };
}

/** Trade mass between two scenarios: A goes 0 → M while B goes M → 0, M = pA + pB. */
export function pairSweepPath(scenarios: FutureScenario[], idA: string, idB: string): DecisionResult<PathWithCurrent> {
  const a = scenarios.find((x) => x.id === idA);
  const b = scenarios.find((x) => x.id === idB);
  if (!a || !b || idA === idB) return { ok: false, issues: [{ code: 'SCENARIO_UNKNOWN', message: 'Two distinct known scenario ids are required.' }] };
  const M = a.probabilityBp + b.probabilityBp;
  if (M === 0) return { ok: false, issues: [{ code: 'PATH_EMPTY', message: 'Both scenarios have zero probability; there is no mass to trade.' }] };
  const from = bpMap(scenarios);
  const to = bpMap(scenarios);
  from[idA] = 0;
  from[idB] = M;
  to[idA] = M;
  to[idB] = 0;
  return { ok: true, value: { path: { from, to, label: `${a.label} ↔ ${b.label}` }, current: toRational(q(a.probabilityBp, M)) } };
}

// ---- Atlas ------------------------------------------------------------------

export interface AtlasLine {
  /** Candidates with identical cost lines (exact ties along the whole path). */
  planIds: string[];
  /** Expected cost × 10000 at t = 0 and the slope per unit t. */
  interceptScaled: number;
  slopeScaled: number;
  costAtStartMinor: number;
  costAtEndMinor: number;
  status: 'interval-optimal' | 'point-optimal' | 'never-optimal';
}

export interface AtlasPoint {
  t: Rational;
  /** Scenario probabilities at t (bp; may be fractional). Includes the residual under NO_ORDER_OUTCOME_ID. */
  probabilitiesBp: Record<string, number>;
  expectedCostMinor: number;
}

export interface AtlasInterval {
  from: AtlasPoint;
  to: AtlasPoint;
  optimalPlanIds: string[];
}

export interface AtlasBreakpoint extends AtlasPoint {
  /** Every candidate optimal exactly at the threshold. */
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
  /** Change of each scenario probability needed to reach the boundary (bp). */
  deltaBp: Record<string, number>;
  /** Optimal set just past the boundary. */
  nextPlanIds: string[];
}

export interface DecisionAtlas {
  path: ProbabilityPath;
  lines: AtlasLine[];
  intervals: AtlasInterval[];
  breakpoints: AtlasBreakpoint[];
  /** Pairwise break-evens in [0, 1] among lines that are optimal somewhere. */
  breakEvens: BreakEven[];
  optimalAtStart: string[];
  optimalAtEnd: string[];
  dominatedPlanIds: string[];
  current?: {
    point: AtlasPoint;
    optimalPlanIds: string[];
    /** Nearest thresholds where the optimal set changes (two when equidistant), [] if none. */
    nearestBoundaries: NearestBoundary[];
  };
}

function validatePath(matrix: DecisionMatrix, path: ProbabilityPath): VerificationIssue[] {
  const issues: VerificationIssue[] = [];
  const ids = new Set(matrix.scenarios.map((s) => s.id));
  for (const [name, ep] of [
    ['from', path.from],
    ['to', path.to],
  ] as const) {
    let sum = 0;
    for (const [id, bp] of Object.entries(ep)) {
      if (!ids.has(id)) issues.push({ code: 'PATH_SCENARIO', message: `Path ${name} names unknown scenario "${id}".` });
      if (!Number.isInteger(bp) || bp < 0 || bp > BP_SCALE) issues.push({ code: 'PATH_BP', message: `Path ${name}["${id}"] must be integer bp in [0, ${BP_SCALE}].` });
      else sum += bp;
    }
    for (const s of matrix.scenarios) if (!(s.id in ep)) sum += s.probabilityBp;
    if (sum > BP_SCALE) issues.push({ code: 'PATH_SUM', message: `Path ${name} probabilities sum to ${sum} bp > ${BP_SCALE}.` });
  }
  return issues;
}

export function buildDecisionAtlas(
  problem: CutProblem,
  candidates: DecisionCandidate[],
  scenarios: FutureScenario[],
  path: ProbabilityPath,
  current?: Rational | { num: number; den: number },
): DecisionResult<DecisionAtlas> {
  const m = buildDecisionMatrix(problem, candidates, scenarios);
  return m.ok ? atlasFromMatrix(m.value, path, current) : m;
}

export function atlasFromMatrix(
  matrix: DecisionMatrix,
  path: ProbabilityPath,
  current?: Rational | { num: number; den: number },
): DecisionResult<DecisionAtlas> {
  const pIssues = validatePath(matrix, path);
  if (pIssues.length > 0) return { ok: false, issues: pIssues };
  const bp = (ep: Record<string, number>, id: string) => ep[id] ?? matrix.scenarios.find((s) => s.id === id)!.probabilityBp;
  const scen = matrix.scenarios.map((s) => s.id);
  const resid = (ep: Record<string, number>) => BP_SCALE - scen.reduce((a, id) => a + bp(ep, id), 0);
  const inf = infeasibilityIssues(matrix, (id) =>
    id === NO_ORDER_OUTCOME_ID ? false : bp(path.from, id) > 0 || bp(path.to, id) > 0,
  );
  if (inf.length > 0) return { ok: false, issues: inf };

  let t0: Q | undefined;
  if (current) {
    if (!Number.isInteger(current.num) || !Number.isInteger(current.den) || current.den === 0) {
      return { ok: false, issues: [{ code: 'CURRENT_T', message: 'current must be an integer fraction.' }] };
    }
    t0 = q(current.num, current.den);
    if (qCmp(t0, Q0) < 0 || qCmp(t0, Q1) > 0) return { ok: false, issues: [{ code: 'CURRENT_T', message: 'current must lie in [0, 1].' }] };
  }

  const expectedAt = (row: DecisionMatrix['rows'][number], ep: Record<string, number>): bigint => {
    let v = BigInt(resid(ep)) * BigInt(row.todayCostMinor);
    for (const id of scen) {
      const p = bp(ep, id);
      if (p > 0) v += BigInt(p) * BigInt(row.cells[id]!.totalCostMinor!);
    }
    return v;
  };
  const raw = matrix.rows.map((r) => {
    const a = expectedAt(r, path.from);
    return { id: r.planId, intercept: a, slope: expectedAt(r, path.to) - a };
  });
  const env = lowerEnvelope(raw);

  const point = (t: Q): AtlasPoint => {
    const probs: Record<string, number> = {};
    let massQ = Q0;
    for (const id of scen) {
      const v = qAdd(q(bp(path.from, id)), qMul(t, q(bp(path.to, id) - bp(path.from, id))));
      probs[id] = Number(v.n) / Number(v.d);
      massQ = qAdd(massQ, v);
    }
    const r = qSub(q(BP_SCALE), massQ);
    probs[NO_ORDER_OUTCOME_ID] = Number(r.n) / Number(r.d);
    const best = env.optimalAt(t)[0]!;
    const line = raw.find((l) => l.id === best)!;
    const v = qDiv(valueAt(line, t), q(BP_SCALE));
    return { t: toRational(t), probabilitiesBp: probs, expectedCostMinor: Number(v.n) / Number(v.d) };
  };

  const groups = new Map<string, AtlasLine>();
  for (const l of raw) {
    const k = `${l.intercept}:${l.slope}`;
    const g = groups.get(k);
    if (g) g.planIds.push(l.id);
    else
      groups.set(k, {
        planIds: [l.id],
        interceptScaled: Number(l.intercept),
        slopeScaled: Number(l.slope),
        costAtStartMinor: Number(l.intercept) / BP_SCALE,
        costAtEndMinor: Number(l.intercept + l.slope) / BP_SCALE,
        status: env.status[l.id]!,
      });
  }
  const lines = [...groups.values()].sort((a, b) => a.interceptScaled - b.interceptScaled || a.slopeScaled - b.slopeScaled);
  for (const l of lines) l.planIds.sort(strCmp);

  const intervals = env.intervals.map((iv) => ({ from: point(iv.from), to: point(iv.to), optimalPlanIds: iv.lineIds }));
  const breakpoints: AtlasBreakpoint[] = env.breakpoints.map((b, i) => ({
    ...point(b),
    tiedPlanIds: env.optimalAt(b),
    leftPlanIds: env.intervals[i]!.lineIds,
    rightPlanIds: env.intervals[i + 1]!.lineIds,
  }));

  const relevant = lines.filter((l) => l.status !== 'never-optimal');
  const breakEvens: BreakEven[] = [];
  for (let i = 0; i < relevant.length; i++)
    for (let j = i + 1; j < relevant.length; j++) {
      const A = relevant[i]!;
      const B = relevant[j]!;
      const la = { intercept: BigInt(A.interceptScaled), slope: BigInt(A.slopeScaled) };
      const t = lineCrossing(la, { intercept: BigInt(B.interceptScaled), slope: BigInt(B.slopeScaled) });
      if (!t) continue;
      const v = qDiv(valueAt(la, t), q(BP_SCALE));
      breakEvens.push({ ...point(t), planIdsA: A.planIds, planIdsB: B.planIds, expectedCostMinor: Number(v.n) / Number(v.d) });
    }
  breakEvens.sort((a, b) => a.t.value - b.t.value);

  const atlas: DecisionAtlas = {
    path,
    lines,
    intervals,
    breakpoints,
    breakEvens,
    optimalAtStart: env.optimalAt(Q0),
    optimalAtEnd: env.optimalAt(Q1),
    dominatedPlanIds: lines.filter((l) => l.status === 'never-optimal').flatMap((l) => l.planIds).sort(strCmp),
  };

  if (t0) {
    const dist = env.breakpoints.map((b) => ({ b, d: qAbs(qSub(b, t0)) }));
    const nearest: NearestBoundary[] = [];
    if (dist.length > 0) {
      const minD = dist.reduce((m, x) => (qCmp(x.d, m) < 0 ? x.d : m), dist[0]!.d);
      for (const { b, d } of dist) {
        if (qCmp(d, minD) !== 0) continue;
        const idx = env.breakpoints.indexOf(b);
        const dir = qCmp(b, t0) === 0 ? 'at' : qCmp(b, t0) > 0 ? 'right' : 'left';
        const deltaBp: Record<string, number> = {};
        for (const id of scen) {
          const v = qMul(qSub(b, t0), q(bp(path.to, id) - bp(path.from, id)));
          deltaBp[id] = Number(v.n) / Number(v.d);
        }
        nearest.push({
          ...point(b),
          direction: dir,
          distance: toRational(d),
          deltaBp,
          nextPlanIds: dir === 'left' ? env.intervals[idx]!.lineIds : env.intervals[idx + 1]!.lineIds,
        });
      }
    }
    atlas.current = { point: point(t0), optimalPlanIds: env.optimalAt(t0), nearestBoundaries: nearest };
  }
  return { ok: true, value: atlas };
}
