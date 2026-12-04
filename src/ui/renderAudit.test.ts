import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { generatePlans, rankCandidates, verifyPlan } from '../core';
import { App } from '../App';
import { CapabilityView } from './components/CapabilityView';
import { CompareView } from './components/CompareView';
import { DecisionsView } from './components/DecisionsView';
import { VerifyView } from './components/VerifyView';
import { PRESET_FIXTURE_A, PRESET_FIXTURE_B } from './presets';
import type { PlanBundle } from './types';

function buildFixtureBundles(preset: typeof PRESET_FIXTURE_B) {
  const gen = generatePlans(preset.problem);
  const ranking = rankCandidates(preset.problem, gen.candidates, preset.scenarios);
  if (!ranking.ok) throw new Error('Ranking failed in test');
  const bundles: PlanBundle[] = [];
  for (const r of ranking.ranked) {
    const c = gen.candidates.find((x) => x.plan.id === r.planId)!;
    const v = verifyPlan(preset.problem, c.plan);
    if (!v.ok) throw new Error('Verify failed in test');
    bundles.push({
      plan: c.plan,
      key: c.key,
      ranked: r,
      label: c.plan.id,
      parts: v.parts,
      offcuts: v.offcuts,
      kerfStrips: v.kerfStrips,
    });
  }
  const sigOf = (b: PlanBundle) =>
    b.ranked.evaluation.outcomes.map((o) => `${o.scenarioId}:${o.additionalCostMinor ?? 'X'}`).join('|');
  const planA = bundles[0]!;
  const planB = bundles.find((b) => sigOf(b) !== sigOf(planA)) ?? bundles[1] ?? null;
  return { ranking, bundles, planA, planB };
}

describe('SSR & SVG Geometry Audit across all views', () => {
  it('renders App root with Fixture B default, no NaN/undefined, and verified SVG layouts', () => {
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('AFTERCUT');
    expect(html).toContain('Compare');
    expect(html).toContain('Capability');
    expect(html).toContain('Decisions');
    expect(html).toContain('Verify');
    expect(html).toContain('598×598');
    expect(html).toContain('1,250');
    expect(html).toContain('1,750');
    expect(html).toContain('GHOST: X');
    expect(html).toContain('NEW SHEET: X');
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('undefined');
  });

  it('renders Fixture A counterfactual in CompareView (1500 vs 3000)', () => {
    const { ranking, bundles, planA, planB } = buildFixtureBundles(PRESET_FIXTURE_A);
    const html = renderToStaticMarkup(
      React.createElement(CompareView, {
        problem: PRESET_FIXTURE_A.problem,
        scenarios: PRESET_FIXTURE_A.scenarios,
        scenarioIssues: [],
        ranking,
        bundles,
        planA,
        planB,
        activeGhostScenarioId: PRESET_FIXTURE_A.scenarios[0]!.id,
        replayStep: null,
        maxReplaySteps: 2,
        isPlaying: false,
        replaySpeed: 1,
        onSelectPlanA: () => {},
        onSelectPlanB: () => {},
        onSelectGhostScenario: () => {},
        onChangeScenarios: () => {},
        onTogglePlay: () => {},
        onStepReplay: () => {},
        onSetReplayStep: () => {},
        onResetReplay: () => {},
        onChangeReplaySpeed: () => {},
        onPromoteOffcutToStock: () => {},
      }),
    );
    expect(html).toContain('1,500');
    expect(html).toContain('3,000');
    expect(html).toContain('900×350');
    expect(html).not.toContain('NaN');
  });

  it('renders Cut Replay step 0 and mid-step active saw line cleanly', () => {
    const { ranking, bundles, planA, planB } = buildFixtureBundles(PRESET_FIXTURE_B);
    const htmlStep0 = renderToStaticMarkup(
      React.createElement(CompareView, {
        problem: PRESET_FIXTURE_B.problem,
        scenarios: PRESET_FIXTURE_B.scenarios,
        scenarioIssues: [],
        ranking,
        bundles,
        planA,
        planB,
        activeGhostScenarioId: 'X',
        replayStep: 0,
        maxReplaySteps: 4,
        isPlaying: false,
        replaySpeed: 1,
        onSelectPlanA: () => {},
        onSelectPlanB: () => {},
        onSelectGhostScenario: () => {},
        onChangeScenarios: () => {},
        onTogglePlay: () => {},
        onStepReplay: () => {},
        onSetReplayStep: () => {},
        onResetReplay: () => {},
        onChangeReplaySpeed: () => {},
        onPromoteOffcutToStock: () => {},
      }),
    );
    expect(htmlStep0).toContain('RAW 1000×1000');

    const htmlStep2 = renderToStaticMarkup(
      React.createElement(CompareView, {
        problem: PRESET_FIXTURE_B.problem,
        scenarios: PRESET_FIXTURE_B.scenarios,
        scenarioIssues: [],
        ranking,
        bundles,
        planA,
        planB,
        activeGhostScenarioId: 'X',
        replayStep: 2,
        maxReplaySteps: 4,
        isPlaying: false,
        replaySpeed: 1,
        onSelectPlanA: () => {},
        onSelectPlanB: () => {},
        onSelectGhostScenario: () => {},
        onChangeScenarios: () => {},
        onTogglePlay: () => {},
        onStepReplay: () => {},
        onSetReplayStep: () => {},
        onResetReplay: () => {},
        onChangeReplaySpeed: () => {},
        onPromoteOffcutToStock: () => {},
      }),
    );
    expect(htmlStep2).toContain('cut-line-active');
  });

  it('renders CapabilityView, DecisionsView, and VerifyView cleanly without fabricating src/decision values', () => {
    const { ranking, bundles, planA, planB } = buildFixtureBundles(PRESET_FIXTURE_B);

    const capHtml = renderToStaticMarkup(
      React.createElement(CapabilityView, {
        problem: PRESET_FIXTURE_B.problem,
        scenarios: PRESET_FIXTURE_B.scenarios,
        bundles,
        planA,
        planB,
        onPromoteOffcutToStock: () => {},
      }),
    );
    expect(capHtml).toContain('Awaiting src/decision');
    expect(capHtml).toContain('598×598 mm');
    expect(capHtml).not.toContain('NaN');

    const decHtml = renderToStaticMarkup(
      React.createElement(DecisionsView, {
        problem: PRESET_FIXTURE_B.problem,
        scenarios: PRESET_FIXTURE_B.scenarios,
        ranking,
        bundles,
        planA,
        planB,
        externalModules: null,
        onSelectPlanA: () => {},
        onSelectPlanB: () => {},
      }),
    );
    expect(decHtml).toContain('EVPI');
    expect(decHtml).toContain('Decision Ledger');
    expect(decHtml).toContain('Decision Atlas');
    expect(decHtml).not.toContain('NaN');

    const verHtml = renderToStaticMarkup(
      React.createElement(VerifyView, {
        problem: PRESET_FIXTURE_B.problem,
        bundles,
        planA,
        planB,
      }),
    );
    expect(verHtml).toContain('PASS · Independently Verified');
    expect(verHtml).toContain('1. Area Conservation');
    expect(verHtml).not.toContain('NaN');
  });
});
