import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fixtureBPlanA, fixtureBPlanB, fixtureBProblem, fixtureBScenarioX, fixtureBScenarioY } from '../../core/fixtures';
import { buildDecisionLedger, buildDecisionMatrix, buildRobustRanking, maximizeOverBox, nearestRecommendationBoundary, robustFromMatrix } from '..';
import { caseArb, candidatesOf, must } from './helpers';

const handB = [
  { plan: fixtureBPlanA, key: 'A' },
  { plan: fixtureBPlanB, key: 'B' },
];

describe('maximizeOverBox', () => {
  it('equals brute force over every integer point of small boxes near the sum limit', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ lo: fc.integer({ min: 0, max: 4990 }), span: fc.integer({ min: 0, max: 12 }), w: fc.integer({ min: -50, max: 50 }) }), { minLength: 1, maxLength: 2 }),
        fc.integer({ min: -50, max: 50 }),
        (xs, wNone) => {
          const lo = xs.map((x) => x.lo);
          const hi = xs.map((x) => x.lo + x.span);
          const w = xs.map((x) => x.w);
          const box = { ids: xs.map((_, i) => `s${i}`), lo, hi };
          const got = maximizeOverBox(box, w, wNone);
          let best = -Infinity;
          const rec = (i: number, p: number[]) => {
            if (i === xs.length) {
              const s = p.reduce((a, b) => a + b, 0);
              if (s > 10000) return;
              best = Math.max(best, p.reduce((a, x, k) => a + x * w[k]!, 0) + (10000 - s) * wNone);
              return;
            }
            for (let v = lo[i]!; v <= hi[i]!; v++) rec(i + 1, [...p, v]);
          };
          rec(0, []);
          expect(got.value).toBe(best);
          expect(got.bp.every((b, i) => b >= lo[i]! && b <= hi[i]!)).toBe(true);
        },
      ),
    );
  });
});

describe('Robust ranking over probability intervals', () => {
  const sc = [fixtureBScenarioX(7500), fixtureBScenarioY(2500)];
  it('Fixture B with X ∈ [60%, 90%], Y ∈ [10%, 40%]: B is minimax and robustly dominates A', () => {
    const r = must(
      buildRobustRanking(fixtureBProblem, handB, sc, [
        { scenarioId: 'X', minBp: 6000, maxBp: 9000 },
        { scenarioId: 'Y', minBp: 1000, maxBp: 4000 },
      ]),
    );
    expect(r.entries.map((e) => [e.planId, e.worstCaseExpectedMinor, e.bestCaseExpectedMinor])).toEqual([
      ['B-plan-B', 1400, 1100],
      ['B-plan-A', 1900, 1600],
    ]);
    expect(r.entries[0]!.worstCaseProbabilitiesBp).toEqual({ X: 6000, Y: 4000, none: 0 });
    expect(r.entries[1]!.robustlyDominatedBy).toEqual(['B-plan-B']);
    expect(r.robustlyUndominatedPlanIds).toEqual(['B-plan-B']);
  });
  it('intervals straddling the break-even leave both plans undominated', () => {
    const r = must(buildRobustRanking(fixtureBProblem, handB, sc, [{ scenarioId: 'X', minBp: 3000, maxBp: 7000 }, { scenarioId: 'Y', minBp: 3000, maxBp: 7000 }]));
    expect(r.robustlyUndominatedPlanIds.sort()).toEqual(['B-plan-A', 'B-plan-B']);
    expect(r.entries.map((e) => e.rank)).toEqual([1, 1]);
  });
  it('validates intervals', () => {
    expect(buildRobustRanking(fixtureBProblem, handB, sc, [{ scenarioId: 'X', minBp: 5, maxBp: 4 }]).ok).toBe(false);
    expect(buildRobustRanking(fixtureBProblem, handB, sc, [{ scenarioId: 'Q', minBp: 0, maxBp: 4 }]).ok).toBe(false);
    expect(buildRobustRanking(fixtureBProblem, handB, sc, [{ scenarioId: 'X', minBp: 8000, maxBp: 9000 }]).ok).toBe(false); // 8000 + Y 2500 > 10000
  });
  it('properties: degenerate box = nominal ledger; worst ≥ nominal ≥ best inside the box', () => {
    fc.assert(
      fc.property(caseArb, fc.integer({ min: 0, max: 800 }), ({ problem, scenarios }, slack) => {
        const cands = candidatesOf(problem);
        if (cands.length === 0) return;
        const m = must(buildDecisionMatrix(problem, cands, scenarios));
        const l = must(buildDecisionLedger(problem, cands, scenarios));
        const exact = must(robustFromMatrix(m, scenarios.map((s) => ({ scenarioId: s.id, minBp: s.probabilityBp, maxBp: s.probabilityBp }))));
        for (const e of exact.entries) {
          const n = l.entries.find((x) => x.planId === e.planId)!.expectedTotalCostScaled;
          expect(e.worstCaseExpectedScaled).toBe(n);
          expect(e.bestCaseExpectedScaled).toBe(n);
        }
        const wide = robustFromMatrix(m, scenarios.map((s) => ({ scenarioId: s.id, minBp: Math.max(0, s.probabilityBp - slack), maxBp: Math.min(10000, s.probabilityBp + slack) })));
        if (!wide.ok) return;
        for (const e of wide.value.entries) {
          const n = l.entries.find((x) => x.planId === e.planId)!.expectedTotalCostScaled;
          expect(e.worstCaseExpectedScaled).toBeGreaterThanOrEqual(n);
          expect(e.bestCaseExpectedScaled).toBeLessThanOrEqual(n);
          expect(wide.value.robustlyUndominatedPlanIds.includes(e.planId)).toBe(e.robustlyDominatedBy.length === 0);
          expect(e.robustlyDominatedBy).not.toContain(e.planId);
        }
        expect(wide.value.robustlyUndominatedPlanIds.length).toBeGreaterThan(0);
      }),
      { numRuns: 30 },
    );
  });
});

describe('Nearest recommendation boundary in the probability simplex', () => {
  it('Fixture B: moving 2500 bp from X to Y makes A tie B', () => {
    const b = must(nearestRecommendationBoundary(fixtureBProblem, handB, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]));
    expect(b.nearest).toMatchObject({
      recommendedPlanId: 'B-plan-B',
      competitorPlanId: 'B-plan-A',
      shiftBp: { num: 2500, den: 1 },
      moves: [{ fromOutcomeId: 'X', toOutcomeId: 'Y', bp: { num: 2500, den: 1 } }],
      probabilitiesBp: { X: 5000, Y: 5000, none: 0 },
    });
  });
  it('with residual mass, the cheapest move goes to the outcome where the competitor gains most', () => {
    // X 30%, Y 10%, none 60%: B leads (1100 vs 1300), gap 200 × 10000 scaled.
    // d = A − B per outcome: X +1000, Y −1000, none 0. Each bp moved X→Y closes 2000, so 1000 bp suffice;
    // moving X→none would close only 1000 per bp and need 2000 bp.
    const b = must(nearestRecommendationBoundary(fixtureBProblem, handB, [fixtureBScenarioX(3000), fixtureBScenarioY(1000)]));
    expect(b.nearest!.shiftBp.value).toBe(1000);
    expect(b.nearest!.moves).toEqual([{ fromOutcomeId: 'X', toOutcomeId: 'Y', bp: { num: 1000, den: 1, value: 1000 } }]);
  });
  it('tied recommendation is already on the boundary', () => {
    const b = must(nearestRecommendationBoundary(fixtureBProblem, handB, [fixtureBScenarioX(5000), fixtureBScenarioY(5000)]));
    expect(b.nearest!.shiftBp.value).toBe(0);
  });
  it('property: boundary point ties exactly, and no sampled distribution with a better competitor is closer', () => {
    fc.assert(
      fc.property(caseArb, fc.array(fc.nat(10000), { minLength: 4, maxLength: 4 }), ({ problem, scenarios }, raw) => {
        const cands = candidatesOf(problem);
        if (cands.length < 2) return;
        const res = must(nearestRecommendationBoundary(problem, cands, scenarios));
        const m = must(buildDecisionMatrix(problem, cands, scenarios));
        const rec = m.rows.find((r) => r.planId === must(buildDecisionLedger(problem, cands, scenarios)).entries[0]!.planId)!;
        const ids = m.outcomes.map((o) => o.id);
        const E = (row: (typeof m.rows)[number], p: Record<string, number>) => ids.reduce((s, id) => s + (p[id] ?? 0) * row.cells[id]!.totalCostMinor!, 0);
        if (res.nearest) {
          const comp = m.rows.find((r) => r.planId === res.nearest!.competitorPlanId)!;
          expect(E(comp, res.nearest.probabilitiesBp)).toBeCloseTo(E(rec, res.nearest.probabilitiesBp), 3);
          expect(Object.values(res.nearest.probabilitiesBp).reduce((a, b) => a + b, 0)).toBeCloseTo(10000, 6);
        }
        // Random distribution q: if some competitor is at least as good there, TV(p, q) ≥ shift.
        const tot = raw.slice(0, ids.length).reduce((a, b) => a + b, 0) || 1;
        const qd: Record<string, number> = {};
        ids.forEach((id, i) => (qd[id] = (raw[i]! * 10000) / tot));
        const p: Record<string, number> = Object.fromEntries(m.outcomes.map((o) => [o.id, o.probabilityBp]));
        const tv = ids.reduce((s, id) => s + Math.abs(qd[id]! - p[id]!), 0) / 2;
        const beaten = m.rows.some((r) => r !== rec && E(r, qd) <= E(rec, qd) - 1e-6);
        if (beaten) {
          expect(res.nearest).not.toBeNull();
          expect(tv).toBeGreaterThanOrEqual(res.nearest!.shiftBp.value - 1e-6);
        }
      }),
      { numRuns: 60 },
    );
  });
});
