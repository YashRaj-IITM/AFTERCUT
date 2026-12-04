import { describe, expect, it } from 'vitest';
import { generatePlans, rankCandidates, verifyPlan } from '../core';
import { fixtureBScenarioX, fixtureBScenarioY } from '../core/fixtures';
import * as decisionEngine from '../decision';
import { evaluateDecisionSuite } from './decisionBridge';
import { PRESET_FIXTURE_A, PRESET_FIXTURE_B } from './presets';
import { computeStrategyFlipInfo, describePlanStrategy, modeledSavingsPercent } from './strategySummary';
import type { PlanBundle } from './types';

function makeBundles(preset: typeof PRESET_FIXTURE_B, scenarios = preset.scenarios) {
  const gen = generatePlans(preset.problem);
  const ranking = rankCandidates(preset.problem, gen.candidates, scenarios);
  if (!ranking.ok) throw new Error('ranking failed');
  const bundles: PlanBundle[] = ranking.ranked.map((r) => {
    const c = gen.candidates.find((x) => x.plan.id === r.planId)!;
    const v = verifyPlan(preset.problem, c.plan);
    if (!v.ok) throw new Error('verify failed');
    return {
      plan: c.plan,
      key: c.key,
      ranked: r,
      label: c.plan.id,
      parts: v.parts,
      offcuts: v.offcuts,
      kerfStrips: v.kerfStrips,
    };
  });
  const sigOf = (b: PlanBundle) =>
    b.ranked.evaluation.outcomes.map((o) => `${o.scenarioId}:${o.additionalCostMinor ?? 'X'}`).join('|');
  const planA = bundles[0]!;
  const planB = bundles.find((b) => sigOf(b) !== sigOf(planA)) ?? bundles[1] ?? null;
  const rankedCands = gen.candidates.filter((c) => ranking.ranked.some((r) => r.planId === c.plan.id));
  const suiteRes = evaluateDecisionSuite(
    decisionEngine,
    preset.problem,
    rankedCands,
    scenarios,
    planA.plan,
    planB?.plan ?? null,
  );
  if (!suiteRes || !suiteRes.ok) throw new Error('suite failed');
  return { bundles, planA, planB, suite: suiteRes.data };
}

describe('strategySummary & flip-threshold disambiguation', () => {
  it('never reports 0.0% flip at 75% Fixture B; identifies 25.0% shift and 50% break-even', () => {
    const { bundles, suite } = makeBundles(PRESET_FIXTURE_B);
    const flip = computeStrategyFlipInfo(suite, bundles);
    expect(flip.isStrategyTie).toBe(false);
    expect(flip.badgeText).not.toContain('0.0%');
    expect(flip.badgeText).toContain('25.0%');
    expect(flip.breakEvenPercentS0).toBe(50);
  });

  it('reports Break-even tie explicitly at 50/50 Fixture B', () => {
    const { bundles, suite } = makeBundles(PRESET_FIXTURE_B, [
      fixtureBScenarioX(5000),
      fixtureBScenarioY(5000),
    ]);
    const flip = computeStrategyFlipInfo(suite, bundles);
    expect(flip.isStrategyTie).toBe(true);
    expect(flip.badgeText).toBe('Break-even tie');
  });

  it('identifies 100.0% shift to tie at 0% future order for Fixture A', () => {
    const { bundles, suite } = makeBundles(PRESET_FIXTURE_A);
    const flip = computeStrategyFlipInfo(suite, bundles);
    expect(flip.isStrategyTie).toBe(false);
    expect(flip.badgeText).toBe('100.0% shift');
  });

  it('produces human-readable strategy descriptions and accurate modeled savings %', () => {
    const { planA, planB } = makeBundles(PRESET_FIXTURE_B);
    const descA = describePlanStrategy(planA, PRESET_FIXTURE_B.problem);
    const descB = describePlanStrategy(planB!, PRESET_FIXTURE_B.problem);
    expect(descA.title).toContain('Square Block Offcut');
    expect(descA.largestOffcutLabel).toBe('598×598 mm');
    expect(['Full-Width Horizontal Span', 'Full-Height Vertical Strip']).toContain(descB.title);
    expect(['1000×418 mm', '418×1000 mm']).toContain(descB.largestOffcutLabel);

    const savings = modeledSavingsPercent(1250 * 10000, 1750 * 10000);
    expect(savings?.percentText).toBe('28.6%');
  });
});
