import { describe, expect, it } from 'vitest';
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
} from '../fixtures';
import { generatePlans } from '../generator';
import { findFuturePlacement, remainingOffcuts } from '../inventory';
import { rankCandidates } from '../ranking';
import { evaluateCandidate } from '../scenarios';
import type { CutPlan, CutProblem, FuturePart, VerificationResult } from '../types';
import { verifyPlan } from '../verifier';

function ok(problem: CutProblem, plan: CutPlan) {
  const r = verifyPlan(problem, plan);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r as Extract<VerificationResult, { ok: true }>;
}
const dims = (r: Extract<VerificationResult, { ok: true }>) =>
  r.offcuts.map((o) => `${o.rect.w}x${o.rect.h}`).sort();
const fits = (problem: CutProblem, plan: CutPlan, part: FuturePart) =>
  findFuturePlacement(remainingOffcuts(problem, ok(problem, plan)), part, problem.stock, problem.kerf).kind === 'existing-offcut';

describe('Fixture A (hand-built plans through the independent verifier)', () => {
  const h = ok(fixtureAProblem, fixtureAHorizontalFirst);
  const v = ok(fixtureAProblem, fixtureAVerticalFirst);

  it('horizontal-first leaves 1000x397 and 397x400', () => {
    expect(dims(h)).toEqual(['1000x397', '397x400'].sort());
  });
  it('vertical-first leaves 397x800 and 600x397', () => {
    expect(dims(v)).toEqual(['397x800', '600x397'].sort());
  });
  it.each([
    ['horizontal-first', h],
    ['vertical-first', v],
  ])('%s area accounting', (_n, r) => {
    expect(r.metrics.partAreaMm2).toBe(240000);
    expect(r.metrics.kerfAreaMm2).toBe(4200);
    expect(r.metrics.remainingAreaMm2).toBe(555800);
    expect(r.metrics.totalAreaMm2).toBe(800000);
  });
  it('future 900x350: fits horizontal-first, not vertical-first (rotation allowed)', () => {
    expect(fits(fixtureAProblem, fixtureAHorizontalFirst, fixtureAFuture.part)).toBe(true);
    expect(fits(fixtureAProblem, fixtureAVerticalFirst, fixtureAFuture.part)).toBe(false);
  });
  it('two-order material purchase cost: 1500 vs 3000', () => {
    const eh = evaluateCandidate(fixtureAProblem, fixtureAHorizontalFirst, [fixtureAFuture]);
    const ev = evaluateCandidate(fixtureAProblem, fixtureAVerticalFirst, [fixtureAFuture]);
    if (!eh.ok || !ev.ok) throw new Error('evaluation failed');
    expect(eh.evaluation.todayCostMinor + (eh.evaluation.outcomes[0]!.additionalCostMinor ?? NaN)).toBe(1500);
    expect(ev.evaluation.todayCostMinor + (ev.evaluation.outcomes[0]!.additionalCostMinor ?? NaN)).toBe(3000);
    expect(eh.evaluation.expectedCostMinor).toBe(1500);
    expect(ev.evaluation.expectedCostMinor).toBe(3000);
  });
});

describe('Fixture A through the real generator (no hardcoding)', () => {
  const gen = generatePlans(fixtureAProblem);
  it('discovers both mandatory arrangements among its candidates', () => {
    expect(gen.errors).toEqual([]);
    const sets = gen.candidates.map((c) => dims(ok(fixtureAProblem, c.plan)).join('|'));
    expect(sets).toContain(['1000x397', '397x400'].sort().join('|'));
    expect(sets).toContain(['397x800', '600x397'].sort().join('|'));
    expect(gen.candidates.length).toBeGreaterThanOrEqual(2);
  });
  it('every generated plan verifies and ranking prefers the 1500 plan, rejects the 3000 plan', () => {
    const r = rankCandidates(fixtureAProblem, gen.candidates, [fixtureAFuture]);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.ranked[0]!.expectedCostScaled / 10000).toBe(1500);
    expect(r.ranked[r.ranked.length - 1]!.expectedCostScaled / 10000).toBe(3000);
    expect(r.ranked[0]!.maxRegretMinor).toBe(0);
    expect(r.ranked[r.ranked.length - 1]!.maxRegretMinor).toBe(1500);
  });
});

describe('Fixture B', () => {
  const a = ok(fixtureBProblem, fixtureBPlanA);
  const b = ok(fixtureBProblem, fixtureBPlanB);
  const X = fixtureBScenarioX(7500).part;
  const Y = fixtureBScenarioY(2500).part;

  it('Plan A remaining rectangles and areas', () => {
    expect(dims(a)).toEqual(['418x1000', '580x196'].sort());
    expect(a.metrics.kerfAreaMm2).toBe(4320);
    expect(a.metrics.remainingAreaMm2).toBe(531680);
    expect(a.metrics.partAreaMm2).toBe(464000);
    expect(a.metrics.totalAreaMm2).toBe(1000000);
  });
  it('Plan B remaining rectangles and areas (includes rotated part)', () => {
    expect(dims(b)).toEqual(['400x418', '598x598', '16x400'].sort());
    expect(b.metrics.kerfAreaMm2).toBe(4796);
    expect(b.metrics.remainingAreaMm2).toBe(531204);
    expect(b.metrics.partAreaMm2).toBe(464000);
    expect(b.parts.filter((p) => p.rotated)).toHaveLength(1);
  });
  it('X fits B but not A; Y fits A but not B', () => {
    expect(fits(fixtureBProblem, fixtureBPlanA, X)).toBe(false);
    expect(fits(fixtureBProblem, fixtureBPlanB, X)).toBe(true);
    expect(fits(fixtureBProblem, fixtureBPlanA, Y)).toBe(true);
    expect(fits(fixtureBProblem, fixtureBPlanB, Y)).toBe(false);
  });
  const cost = (plan: CutPlan, px: number, py: number) => {
    const r = evaluateCandidate(fixtureBProblem, plan, [fixtureBScenarioX(px), fixtureBScenarioY(py)]);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    return r.evaluation.expectedCostMinor;
  };
  it('expected cost with X=75%, Y=25%: A=1750, B=1250', () => {
    expect(cost(fixtureBPlanA, 7500, 2500)).toBe(1750);
    expect(cost(fixtureBPlanB, 7500, 2500)).toBe(1250);
  });
  it('reversed probabilities reverse the preference', () => {
    expect(cost(fixtureBPlanA, 2500, 7500)).toBe(1250);
    expect(cost(fixtureBPlanB, 2500, 7500)).toBe(1750);
  });
  it('ranking of the two hand-built plans follows the probabilities', () => {
    const cands = [
      { plan: fixtureBPlanA, key: 'A' },
      { plan: fixtureBPlanB, key: 'B' },
    ];
    const r1 = rankCandidates(fixtureBProblem, cands, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]);
    const r2 = rankCandidates(fixtureBProblem, cands, [fixtureBScenarioX(2500), fixtureBScenarioY(7500)]);
    if (!r1.ok || !r2.ok) throw new Error('rank failed');
    expect(r1.ranked[0]!.planId).toBe('B-plan-B');
    expect(r2.ranked[0]!.planId).toBe('B-plan-A');
  });
});

describe('Fixture B through the real generator', () => {
  const gen = generatePlans(fixtureBProblem);
  it('discovers plans geometrically equivalent to both mandatory plans', () => {
    expect(gen.errors).toEqual([]);
    const sets = gen.candidates.map((c) => dims(ok(fixtureBProblem, c.plan)).join('|'));
    expect(sets).toContain(['418x1000', '580x196'].sort().join('|'));
    expect(sets).toContain(['400x418', '598x598', '16x400'].sort().join('|'));
  });
  it('generator-driven recommendation reverses with the probabilities', () => {
    const r1 = rankCandidates(fixtureBProblem, gen.candidates, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]);
    const r2 = rankCandidates(fixtureBProblem, gen.candidates, [fixtureBScenarioX(2500), fixtureBScenarioY(7500)]);
    if (!r1.ok || !r2.ok) throw new Error('rank failed');
    // Best among evaluated candidates can be at most as expensive as the hand-built best.
    expect(r1.ranked[0]!.expectedCostScaled).toBeLessThanOrEqual(1250 * 10000);
    expect(r2.ranked[0]!.expectedCostScaled).toBeLessThanOrEqual(1250 * 10000);
    // Under 75% X the best plan keeps X feasible from stock; under 75% Y it keeps Y feasible.
    const best1 = r1.ranked[0]!.evaluation.outcomes;
    const best2 = r2.ranked[0]!.evaluation.outcomes;
    expect(best1.find((o) => o.scenarioId === 'X')!.additionalCostMinor).toBe(0);
    expect(best2.find((o) => o.scenarioId === 'Y')!.additionalCostMinor).toBe(0);
    expect(r1.ranked[0]!.key).not.toBe(r2.ranked[0]!.key);
  });
});
