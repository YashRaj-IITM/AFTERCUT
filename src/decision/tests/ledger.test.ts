import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generatePlans, rankCandidates } from '../../core';
import {
  fixtureAFuture,
  fixtureAHorizontalFirst,
  fixtureAProblem,
  fixtureAVerticalFirst,
  fixtureBPlanA,
  fixtureBPlanB,
  fixtureBProblem,
  fixtureBScenarioX,
  fixtureBScenarioY,
} from '../../core/fixtures';
import { buildDecisionLedger, buildDecisionMatrix, conditionalValueAtRisk } from '..';
import { caseArb, candidatesOf, must } from './helpers';

const handB = [
  { plan: fixtureBPlanA, key: 'A' },
  { plan: fixtureBPlanB, key: 'B' },
];

describe('Decision Ledger — fixtures', () => {
  it('Fixture B at X=75%, Y=25%: costs, regret, CVaR90, EVPI, baseline advantage', () => {
    const l = must(buildDecisionLedger(fixtureBProblem, handB, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]));
    const [b, a] = l.entries;
    expect(b!.planId).toBe('B-plan-B');
    expect(b!.expectedTotalCostMinor).toBe(1250);
    expect(a!.expectedTotalCostMinor).toBe(1750);
    expect(b!.expectedFutureCostMinor).toBe(250);
    expect(a!.expectedFutureCostMinor).toBe(750);
    expect(b!.maxRegretMinor).toBe(1000);
    expect(b!.maxRegretOutcomeIds).toEqual(['Y']);
    expect(a!.maxRegretOutcomeIds).toEqual(['X']);
    // Worst 10%: B pays 2000 when Y happens (25% ≥ 10% tail); A pays 2000 when X happens.
    expect(b!.cvar.valueMinor).toBe(2000);
    expect(a!.cvar.valueMinor).toBe(2000);
    expect(l.evpi.evpiMinor).toBe(250);
    expect(l.evpi.perfectInformationChoices).toEqual({ X: ['B-plan-B'], Y: ['B-plan-A'] });
    // Conventional baseline = least kerf among one-sheet plans = Plan A (4320 < 4796 mm²).
    expect(l.baseline.planId).toBe('B-plan-A');
    expect(l.baseline.recommendedAdvantageMinor).toBe(500);
    expect(b!.advantageOverBaselineMinor).toBe(500);
    expect(l.recommendedPlanIds).toEqual(['B-plan-B']);
  });

  it('Fixture A: conventional group spans both plans, advantage range 0..1500', () => {
    const l = must(
      buildDecisionLedger(
        fixtureAProblem,
        [
          { plan: fixtureAHorizontalFirst, key: 'h' },
          { plan: fixtureAVerticalFirst, key: 'v' },
        ],
        [fixtureAFuture],
      ),
    );
    expect(l.baseline.conventionalGroupPlanIds.sort()).toEqual(['A-horizontal-first', 'A-vertical-first']);
    expect(l.baseline.conventionalAdvantageRangeScaled).toEqual({ min: 0, max: 1500 * 10000 });
    expect(l.evpi.evpiScaled).toBe(0);
    expect(l.entries[1]!.cvar.valueMinor).toBe(3000);
  });

  it('residual no-order mass is an outcome at today\'s cost', () => {
    const l = must(buildDecisionLedger(fixtureBProblem, handB, [fixtureBScenarioX(3000), fixtureBScenarioY(1000)]));
    expect(l.residualBp).toBe(6000);
    const none = l.entries[0]!.outcomes.find((o) => o.outcomeId === 'none')!;
    expect(none).toMatchObject({ probabilityBp: 6000, residual: true, totalCostMinor: 1000, futureCostMinor: 0, source: 'no-order' });
    // A: 1000 + 0.3×1000 = 1300; B: 1000 + 0.1×1000 = 1100.
    expect(l.entries.map((e) => [e.planId, e.expectedTotalCostMinor])).toEqual([
      ['B-plan-B', 1100],
      ['B-plan-A', 1300],
    ]);
    // Tail is 10% of the 30% (B) / 10% (A) of mass that buys a sheet.
    expect(l.entries[0]!.cvar.valueMinor).toBe(2000);
  });

  it('residual omitted when scenarios use all mass', () => {
    const l = must(buildDecisionLedger(fixtureBProblem, handB, [fixtureBScenarioX(5000), fixtureBScenarioY(5000)]));
    expect(l.outcomes.map((o) => o.id)).toEqual(['X', 'Y']);
    expect(l.recommendedPlanIds.sort()).toEqual(['B-plan-A', 'B-plan-B']);
    expect(l.entries.map((e) => e.rank)).toEqual([1, 1]);
  });

  it('rejects positive-probability infeasible scenarios and bad baseline', () => {
    const big = { id: 'huge', label: 'huge', probabilityBp: 100, part: { width: 5000, height: 5000, canRotate: true } };
    const r = buildDecisionLedger(fixtureBProblem, handB, [big]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]!.code).toBe('SCENARIO_INFEASIBLE');
    const zero = must(buildDecisionLedger(fixtureBProblem, handB, [{ ...big, probabilityBp: 0 }]));
    expect(zero.entries[0]!.outcomes[0]!.totalCostMinor).toBeNull();
    const b = buildDecisionLedger(fixtureBProblem, handB, [fixtureBScenarioX(1)], { baseline: { kind: 'plan', planId: 'nope' } });
    expect(b.ok).toBe(false);
  });

  it('duplicate plan ids and reserved scenario id are rejected', () => {
    expect(buildDecisionMatrix(fixtureBProblem, [handB[0]!, handB[0]!], [fixtureBScenarioX(1)]).ok).toBe(false);
    expect(buildDecisionMatrix(fixtureBProblem, handB, [{ ...fixtureBScenarioX(1), id: 'none' }]).ok).toBe(false);
  });
});

describe('CVaR', () => {
  it('splits the boundary atom exactly', () => {
    const r = conditionalValueAtRisk(
      [
        { id: 'a', bp: 9500, costMinor: 100 },
        { id: 'b', bp: 500, costMinor: 300 },
      ],
      9000,
    );
    expect(r.tail).toEqual([
      { outcomeId: 'b', bp: 500, costMinor: 300 },
      { outcomeId: 'a', bp: 500, costMinor: 100 },
    ]);
    expect(r.valueMinor).toBe(200);
  });
  it('properties: E ≤ CVaR ≤ max, alpha=0 equals E, monotone in alpha', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ w: fc.integer({ min: 1, max: 100 }), c: fc.integer({ min: 0, max: 10000 }) }), { minLength: 1, maxLength: 6 }),
        fc.integer({ min: 0, max: 9999 }),
        fc.integer({ min: 0, max: 9999 }),
        (xs, a1, a2) => {
          const tw = xs.reduce((s, x) => s + x.w, 0);
          const bps = xs.map((x) => Math.floor((x.w * 10000) / tw));
          bps[0]! += 10000 - bps.reduce((s, b) => s + b, 0);
          const dist = xs.map((x, i) => ({ id: `o${i}`, bp: bps[i]!, costMinor: x.c }));
          const Es = dist.reduce((s, d) => s + d.bp * d.costMinor, 0);
          const E = Es / 10000;
          const max = Math.max(...dist.filter((d) => d.bp > 0).map((d) => d.costMinor));
          const lo = conditionalValueAtRisk(dist, Math.min(a1, a2));
          const hi = conditionalValueAtRisk(dist, Math.max(a1, a2));
          expect(conditionalValueAtRisk(dist, 0).numeratorScaled).toBe(Es);
          expect(lo.numeratorScaled * hi.tailBp).toBeLessThanOrEqual(hi.numeratorScaled * lo.tailBp);
          expect(hi.valueMinor).toBeLessThanOrEqual(max + 1e-9);
          expect(lo.valueMinor).toBeGreaterThanOrEqual(E - 1e-9);
          expect(hi.tail.reduce((s, t) => s + t.bp, 0)).toBe(hi.tailBp);
        },
      ),
    );
  });
});

describe('Ledger agrees with the core engine (property)', () => {
  it('expected cost, regret and max regret equal rankCandidates; identities hold', () => {
    fc.assert(
      fc.property(caseArb, ({ problem, scenarios }) => {
        const cands = candidatesOf(problem);
        if (cands.length === 0) return;
        const l = must(buildDecisionLedger(problem, cands, scenarios));
        const r = rankCandidates(problem, cands, scenarios);
        if (!r.ok) throw new Error(JSON.stringify(r.issues));
        expect(l.entries.map((e) => e.planId)).toEqual(r.ranked.map((x) => x.planId));
        l.entries.forEach((e, i) => {
          const x = r.ranked[i]!;
          expect(e.rank).toBe(x.rank);
          expect(e.expectedTotalCostScaled).toBe(x.expectedCostScaled);
          expect(e.expectedRegretScaled).toBe(x.expectedRegretScaled);
          expect(e.maxRegretMinor).toBe(x.maxRegretMinor);
          expect(e.expectedTotalCostScaled).toBe(e.todayCostMinor * 10000 + e.expectedFutureCostScaled);
          expect(e.advantageOverBaselineScaled).toBe(
            l.entries.find((y) => y.planId === l.baseline.planId)!.expectedTotalCostScaled - e.expectedTotalCostScaled,
          );
          expect(e.cvar.numeratorScaled * 10000).toBeGreaterThanOrEqual(e.expectedTotalCostScaled * e.cvar.tailBp);
        });
        // EVPI = min expected regret ≥ 0, and recommended advantage ≥ 0.
        expect(l.evpi.evpiScaled).toBe(Math.min(...l.entries.map((e) => e.expectedRegretScaled)));
        expect(l.evpi.evpiScaled).toBeGreaterThanOrEqual(0);
        expect(l.baseline.recommendedAdvantageScaled).toBeGreaterThanOrEqual(0);
        expect(l.baseline.conventionalAdvantageRangeScaled.min).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 40 },
    );
  });

  it('generator-driven Fixture B ledger recommends a 1250 plan', () => {
    const g = generatePlans(fixtureBProblem);
    const l = must(buildDecisionLedger(fixtureBProblem, g.candidates, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]));
    expect(l.entries[0]!.expectedTotalCostMinor).toBeLessThanOrEqual(1250);
    expect(l.evpi.evpiScaled).toBeGreaterThanOrEqual(0);
  });
});
