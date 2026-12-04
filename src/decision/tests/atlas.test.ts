import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generatePlans } from '../../core';
import { fixtureBPlanA, fixtureBPlanB, fixtureBProblem, fixtureBScenarioX, fixtureBScenarioY } from '../../core/fixtures';
import {
  buildDecisionAtlas,
  buildDecisionLedger,
  lineCrossing,
  lowerEnvelope,
  pairSweepPath,
  q,
  qCmp,
  scenarioSweepPath,
  type EnvelopeLine,
  type Q,
} from '..';
import { caseArb, candidatesOf, must } from './helpers';

const L = (id: string, a: number, s: number): EnvelopeLine => ({ id, intercept: BigInt(a), slope: BigInt(s) });
const val = (l: EnvelopeLine, t: Q) => q(l.intercept * t.d + l.slope * t.n, t.d);

function bruteOptimal(lines: EnvelopeLine[], t: Q): string[] {
  let best = val(lines[0]!, t);
  for (const l of lines) if (qCmp(val(l, t), best) < 0) best = val(l, t);
  return lines.filter((l) => qCmp(val(l, t), best) === 0).map((l) => l.id).sort();
}

describe('lowerEnvelope (exact)', () => {
  it('two crossing lines: break-even at 1/2', () => {
    const e = lowerEnvelope([L('a', 0, 10), L('b', 10, -10)]);
    expect(e.breakpoints).toEqual([q(1, 2)]);
    expect(e.intervals.map((i) => i.lineIds)).toEqual([['a'], ['b']]);
    expect(e.optimalAt(q(1, 2))).toEqual(['a', 'b']);
  });
  it('identical lines tie everywhere; parallel lines never cross', () => {
    const e = lowerEnvelope([L('a', 5, 3), L('b', 5, 3), L('c', 7, 3)]);
    expect(e.intervals).toHaveLength(1);
    expect(e.intervals[0]!.lineIds).toEqual(['a', 'b']);
    expect(e.status).toEqual({ a: 'interval-optimal', b: 'interval-optimal', c: 'never-optimal' });
    expect(lineCrossing({ intercept: 5n, slope: 3n }, { intercept: 7n, slope: 3n })).toBeNull();
  });
  it('a line touching only at a concurrent breakpoint is point-optimal', () => {
    // a: 0 + 2t, b: 2 − 2t, c: 1 + 0t all meet at t = 1/2.
    const e = lowerEnvelope([L('a', 0, 2), L('b', 2, -2), L('c', 1, 0)]);
    expect(e.status.c).toBe('point-optimal');
    expect(e.optimalAt(q(1, 2))).toEqual(['a', 'b', 'c']);
    expect(e.breakpoints).toEqual([q(1, 2)]);
  });
  it('tie at t = 0 resolves by slope; crossing exactly at t = 1 is point-optimal', () => {
    const e = lowerEnvelope([L('a', 3, 1), L('b', 3, -1), L('c', 5, -3)]);
    expect(e.intervals.map((i) => i.lineIds)).toEqual([['b']]);
    expect(e.status).toEqual({ a: 'point-optimal', b: 'interval-optimal', c: 'point-optimal' });
  });
  it('matches brute force at every crossing and midpoint (property, small ints force ties)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ a: fc.integer({ min: -6, max: 6 }), s: fc.integer({ min: -6, max: 6 }) }), { minLength: 1, maxLength: 7 }),
        (raw) => {
          const lines = raw.map((r, i) => L(`l${i}`, r.a, r.s));
          const e = lowerEnvelope(lines);
          const pts: Q[] = [q(0), q(1)];
          for (const x of lines) for (const y of lines) {
            const t = lineCrossing(x, y);
            if (t) pts.push(t);
          }
          const sorted = [...pts].sort(qCmp);
          for (let i = 0; i + 1 < sorted.length; i++) pts.push(q(sorted[i]!.n * sorted[i + 1]!.d + sorted[i + 1]!.n * sorted[i]!.d, 2n * sorted[i]!.d * sorted[i + 1]!.d));
          for (const t of pts) expect(e.optimalAt(t)).toEqual(bruteOptimal(lines, t));
          // Intervals tile [0,1] contiguously; neighbours differ; breakpoints strictly increase.
          expect(qCmp(e.intervals[0]!.from, q(0))).toBe(0);
          expect(qCmp(e.intervals[e.intervals.length - 1]!.to, q(1))).toBe(0);
          for (let i = 0; i + 1 < e.intervals.length; i++) {
            expect(qCmp(e.intervals[i]!.to, e.intervals[i + 1]!.from)).toBe(0);
            expect(e.intervals[i]!.lineIds).not.toEqual(e.intervals[i + 1]!.lineIds);
            expect(qCmp(e.intervals[i]!.from, e.intervals[i]!.to)).toBe(-1);
          }
          // Status agrees with brute force over all critical points.
          for (const l of lines) {
            const anyPoint = pts.some((t) => bruteOptimal(lines, t).includes(l.id));
            expect(e.status[l.id] === 'never-optimal').toBe(!anyPoint);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

const handB = [
  { plan: fixtureBPlanA, key: 'A' },
  { plan: fixtureBPlanB, key: 'B' },
];

describe('Decision Atlas on Fixture B', () => {
  const sc = [fixtureBScenarioX(7500), fixtureBScenarioY(2500)];
  const pw = must(pairSweepPath(sc, 'X', 'Y'));

  it('hand-built plans: exact lines, break-even at X = Y = 5000 bp, nearest boundary 2500 bp away', () => {
    const a = must(buildDecisionAtlas(fixtureBProblem, handB, sc, pw.path, pw.current));
    expect(pw.current).toMatchObject({ num: 3, den: 4 });
    // A = 1000 + 1000·pX → t:0→1 gives 1000→2000; B = 1000 + 1000·pY gives 2000→1000.
    expect(a.lines.map((l) => [l.planIds, l.costAtStartMinor, l.costAtEndMinor])).toEqual([
      [['B-plan-A'], 1000, 2000],
      [['B-plan-B'], 2000, 1000],
    ]);
    expect(a.breakpoints).toHaveLength(1);
    expect(a.breakpoints[0]).toMatchObject({
      t: { num: 1, den: 2 },
      probabilitiesBp: { X: 5000, Y: 5000, none: 0 },
      expectedCostMinor: 1500,
      tiedPlanIds: ['B-plan-A', 'B-plan-B'],
      leftPlanIds: ['B-plan-A'],
      rightPlanIds: ['B-plan-B'],
    });
    expect(a.current!.optimalPlanIds).toEqual(['B-plan-B']);
    expect(a.current!.nearestBoundaries).toHaveLength(1);
    expect(a.current!.nearestBoundaries[0]).toMatchObject({ direction: 'left', distance: { num: 1, den: 4 }, deltaBp: { X: -2500, Y: 2500 }, nextPlanIds: ['B-plan-A'] });
    expect(a.breakEvens).toHaveLength(1);
    expect(a.dominatedPlanIds).toEqual([]);
  });

  it('at the break-even itself the boundary distance is 0', () => {
    const a = must(buildDecisionAtlas(fixtureBProblem, handB, sc, pw.path, { num: 1, den: 2 }));
    expect(a.current!.optimalPlanIds).toEqual(['B-plan-A', 'B-plan-B']);
    expect(a.current!.nearestBoundaries[0]!.direction).toBe('at');
  });

  it('single-scenario sweep moves mass against the residual', () => {
    const p = must(scenarioSweepPath([fixtureBScenarioX(3000), fixtureBScenarioY(1000)], 'X'));
    expect(p.path.to.X).toBe(9000);
    expect(p.current).toMatchObject({ num: 1, den: 3 });
    const a = must(buildDecisionAtlas(fixtureBProblem, handB, [fixtureBScenarioX(3000), fixtureBScenarioY(1000)], p.path, p.current));
    // A = 1000 + 1000·pX, B = 1000 + 1000·pY(=0.1). Equal at pX = 0.1 → t = 1000/9000 = 1/9.
    expect(a.breakpoints[0]!.t).toMatchObject({ num: 1, den: 9 });
    expect(a.breakpoints[0]!.probabilitiesBp).toMatchObject({ X: 1000, Y: 1000, none: 8000 });
  });

  it('generator candidates: identical lines grouped, dominated plans listed, envelope = ledger at every probability', () => {
    const g = generatePlans(fixtureBProblem);
    const a = must(buildDecisionAtlas(fixtureBProblem, g.candidates, sc, pw.path, pw.current));
    expect(a.lines.reduce((s, l) => s + l.planIds.length, 0)).toBe(g.candidates.length);
    for (const bp of [0, 1234, 5000, 7500, 10000]) {
      const l = must(buildDecisionLedger(fixtureBProblem, g.candidates, [fixtureBScenarioX(bp), fixtureBScenarioY(10000 - bp)]));
      const at = must(buildDecisionAtlas(fixtureBProblem, g.candidates, sc, pw.path, { num: bp, den: 10000 }));
      expect(at.current!.point.expectedCostMinor).toBe(l.entries[0]!.expectedTotalCostMinor);
      expect(at.current!.optimalPlanIds).toEqual([...l.recommendedPlanIds].sort());
    }
    for (const id of a.dominatedPlanIds) expect(a.intervals.some((i) => i.optimalPlanIds.includes(id))).toBe(false);
  });

  it('rejects invalid paths and infeasible positive scenarios', () => {
    expect(buildDecisionAtlas(fixtureBProblem, handB, sc, { from: { X: 9000, Y: 9000 }, to: {} }).ok).toBe(false);
    expect(buildDecisionAtlas(fixtureBProblem, handB, sc, { from: { Z: 1 }, to: {} }).ok).toBe(false);
    expect(buildDecisionAtlas(fixtureBProblem, handB, sc, pw.path, { num: 3, den: 2 }).ok).toBe(false);
    const huge = { id: 'H', label: 'H', probabilityBp: 0, part: { width: 5000, height: 1, canRotate: false } };
    expect(buildDecisionAtlas(fixtureBProblem, handB, [huge], { from: { H: 0 }, to: { H: 100 } }).ok).toBe(false);
    expect(pairSweepPath(sc, 'X', 'X').ok).toBe(false);
  });
});

describe('Atlas agrees with the ledger along random paths (property)', () => {
  it('at random rational t the envelope equals the best ledger cost at the interpolated probabilities', () => {
    fc.assert(
      fc.property(caseArb, fc.integer({ min: 0, max: 20 }), ({ problem, scenarios }, k) => {
        const cands = candidatesOf(problem);
        if (cands.length === 0) return;
        const p = scenarioSweepPath(scenarios, scenarios[0]!.id);
        if (!p.ok) return;
        const max = p.value.path.to[scenarios[0]!.id]!;
        // Choose t so that the probability is an integer number of bp.
        const bp = Math.round((k / 20) * max);
        const a = must(buildDecisionAtlas(problem, cands, scenarios, p.value.path, { num: bp, den: max }));
        const sc2 = scenarios.map((s, i) => (i === 0 ? { ...s, probabilityBp: bp } : s));
        const l = must(buildDecisionLedger(problem, cands, sc2));
        expect(a.current!.point.expectedCostMinor).toBeCloseTo(l.entries[0]!.expectedTotalCostMinor, 9);
        expect(a.current!.optimalPlanIds).toEqual([...l.recommendedPlanIds].sort());
      }),
      { numRuns: 40 },
    );
  });
});
