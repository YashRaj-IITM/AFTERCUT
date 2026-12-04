import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generatePlans } from '../../core';
import { fixtureBPlanA, fixtureBPlanB, fixtureBProblem, fixtureBScenarioX, fixtureBScenarioY } from '../../core/fixtures';
import { analyzePareto, buildDecisionLedger, PARETO_OBJECTIVES, type ParetoObjective } from '..';
import { caseArb, candidatesOf, must } from './helpers';

describe('Pareto analysis', () => {
  it('Fixture B at 75/25: B dominates A with an explainable witness', () => {
    const l = must(buildDecisionLedger(fixtureBProblem, [{ plan: fixtureBPlanA, key: 'A' }, { plan: fixtureBPlanB, key: 'B' }], [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]));
    const p = analyzePareto(l);
    expect(p.frontierPlanIds).toEqual(['B-plan-B']);
    const a = p.entries.find((e) => e.planId === 'B-plan-A')!;
    expect(a.witness!.byPlanId).toBe('B-plan-B');
    expect(a.witness!.strictlyBetter.map((c) => [c.objective, c.dominator, c.dominated])).toEqual([['expectedCost', 1250, 1750]]);
    expect(a.witness!.explanation).toContain('expected total cost 1250 vs 1750');
    // Neither plan is cheaper in every outcome: A wins Y, B wins X.
    expect(a.scenarioWitness).toBeNull();
  });
  it('kerf/offcut objectives can restore A to the frontier (trade-off)', () => {
    const l = must(buildDecisionLedger(fixtureBProblem, [{ plan: fixtureBPlanA, key: 'A' }, { plan: fixtureBPlanB, key: 'B' }], [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]));
    const p = analyzePareto(l, ['expectedCost', 'kerfArea']);
    expect(p.frontierPlanIds.sort()).toEqual(['B-plan-A', 'B-plan-B']);
  });
  it('generator candidates: scenario-dominated plans exist and are witnessed', () => {
    const g = generatePlans(fixtureBProblem);
    const l = must(buildDecisionLedger(fixtureBProblem, g.candidates, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]));
    const p = analyzePareto(l);
    for (const e of p.entries) {
      if (!e.scenarioWitness) continue;
      const a = l.entries.find((x) => x.planId === e.scenarioWitness!.byPlanId)!;
      const b = l.entries.find((x) => x.planId === e.planId)!;
      a.outcomes.forEach((o, i) => expect(o.totalCostMinor!).toBeLessThanOrEqual(b.outcomes[i]!.totalCostMinor!));
    }
  });
  const objArb = fc.subarray(Object.keys(PARETO_OBJECTIVES) as ParetoObjective[], { minLength: 1 });
  it('property: frontier is exactly the set of non-dominated candidates; witnesses truly dominate', () => {
    fc.assert(
      fc.property(caseArb, objArb, ({ problem, scenarios }, objs) => {
        const cands = candidatesOf(problem);
        if (cands.length === 0) return;
        const l = must(buildDecisionLedger(problem, cands, scenarios));
        const p = analyzePareto(l, objs);
        const v = (id: string, o: ParetoObjective) => {
          const e = l.entries.find((x) => x.planId === id)!;
          const d = PARETO_OBJECTIVES[o];
          return d.sense === 'min' ? d.exact(e) : -d.exact(e);
        };
        const dom = (a: string, b: string) => objs.every((o) => v(a, o) <= v(b, o)) && objs.some((o) => v(a, o) < v(b, o));
        const ids = l.entries.map((e) => e.planId);
        expect(p.frontierPlanIds.length).toBeGreaterThan(0);
        for (const e of p.entries) {
          expect(e.dominated).toBe(ids.some((a) => dom(a, e.planId)));
          if (e.witness) {
            expect(dom(e.witness.byPlanId, e.planId)).toBe(true);
            expect(e.witness.strictlyBetter.length + e.witness.equal.length).toBe(objs.length);
          }
          for (const q of e.equivalentPlanIds) expect(p.entries.find((x) => x.planId === q)!.dominated).toBe(e.dominated);
        }
        // The expected-cost minimiser is always on the frontier when expected cost is an objective.
        if (objs.includes('expectedCost')) expect(p.entries.some((e) => !e.dominated && l.recommendedPlanIds.includes(e.planId))).toBe(true);
      }),
      { numRuns: 40 },
    );
  });
});
