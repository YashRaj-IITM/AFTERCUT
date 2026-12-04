import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { generatePlans, rankCandidates, verifyPlan } from '../core';
import * as decisionEngine from '../decision';
import { App } from '../App';
import { CapabilityMapPanel } from './components/CapabilityMapPanel';
import { CapabilityView } from './components/CapabilityView';
import { CompareView } from './components/CompareView';
import { DecisionAtlasPanel } from './components/DecisionAtlasPanel';
import { DecisionLedgerPanel } from './components/DecisionLedgerPanel';
import { DecisionsView } from './components/DecisionsView';
import { OffcutInventoryPanel } from './components/OffcutInventoryPanel';
import { ParetoAnalysisPanel } from './components/ParetoAnalysisPanel';
import { VerifyView } from './components/VerifyView';
import {
  evaluateDecisionSuite,
  type BoundaryAnalysis,
  type CapabilityComparison,
  type DecisionAtlas,
  type DecisionLedger,
  type DecisionSuiteData,
  type ParetoAnalysis,
  type RobustRanking,
} from './decisionBridge';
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
  it('renders App root in Explore presentation mode by default with verified SVG layouts and no NaN/undefined', () => {
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('AFTERCUT');
    expect(html).toContain('Same order. Different future.');
    expect(html).toContain('Explore');
    expect(html).toContain('Engineering Lab');
    expect(html).toContain('598×598');
    expect(html).toContain('1,250');
    expect(html).toContain('1,750');
    expect(html).toContain('28.6%');
    expect(html).toContain('lower expected cost');
    expect(html).toContain('GHOST: X');
    expect(html).toContain('New sheet for X');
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
        decisionSuiteResult: null,
        committedPlanKey: null,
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
        onCommitPlanOffcuts: () => {},
        onClearCommittedInventory: () => {},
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
        decisionSuiteResult: null,
        committedPlanKey: null,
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
        onCommitPlanOffcuts: () => {},
        onClearCommittedInventory: () => {},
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
        decisionSuiteResult: null,
        committedPlanKey: null,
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
        onCommitPlanOffcuts: () => {},
        onClearCommittedInventory: () => {},
      }),
    );
    expect(htmlStep2).toContain('cut-line-active');
  });

  it('renders CapabilityView, DecisionsView, and VerifyView cleanly while awaiting src/decision merge', () => {
    const { ranking, bundles, planA, planB } = buildFixtureBundles(PRESET_FIXTURE_B);

    const capHtml = renderToStaticMarkup(
      React.createElement(CapabilityView, {
        problem: PRESET_FIXTURE_B.problem,
        scenarios: PRESET_FIXTURE_B.scenarios,
        bundles,
        planA,
        planB,
        committedPlanKey: null,
        capabilityComparison: null,
        planACapability: null,
        onCommitPlanOffcuts: () => {},
        onClearCommittedInventory: () => {},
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
        decisionSuite: null,
        onSelectPlanA: () => {},
        onSelectPlanB: () => {},
      }),
    );
    expect(decHtml).toContain('EVPI');
    expect(decHtml).toContain('Decision Ledger');
    expect(decHtml).toContain('Decision Atlas');
    expect(decHtml).toContain('Pareto Frontier');
    expect(decHtml).not.toContain('NaN');

    const verHtml = renderToStaticMarkup(
      React.createElement(VerifyView, {
        problem: PRESET_FIXTURE_B.problem,
        bundles,
        planA,
        planB,
      }),
    );
    expect(verHtml).toContain('PASS · 6 checks passed');
    expect(verHtml).toContain('Area conservation');
    expect(verHtml).not.toContain('NaN');
  });

  it('renders connected src/decision visualization components cleanly against INTEGRATION.md shapes', () => {
    const mockComparison: CapabilityComparison = {
      planIdA: 'B-plan-B',
      planIdB: 'B-plan-A',
      kerf: 2,
      canRotate: true,
      domain: { maxWidth: 1000, maxHeight: 1000 },
      offcutsA: [{ id: 's1/o1', width: 598, height: 598 }],
      offcutsB: [{ id: 's1/o1', width: 418, height: 1000 }],
      cells: [
        {
          w0: 1,
          w1: 598,
          h0: 1,
          h1: 598,
          category: 'a-only',
          count: 598 * 598,
          offcutIdsA: ['s1/o1'],
          offcutIdsB: [],
          newSheetFeasible: true,
          svg: { x: 0, y: 0, width: 598, height: 598 },
        },
      ],
      counts: { 'a-only': 357604, 'b-only': 100000, shared: 200000, unavailable: 342396 },
      newSheetOnlyCount: 340000,
      svg: { viewBox: '0 0 1000 1000', width: 1000, height: 1000 },
    };

    const mockLedger: DecisionLedger = {
      alphaBp: 9000,
      residualBp: 0,
      outcomes: [],
      recommendedPlanIds: ['B-plan-B'],
      minimaxRegretPlanIds: ['B-plan-B'],
      minCvarPlanIds: ['B-plan-B'],
      baseline: {
        kind: 'conventional',
        planId: 'B-plan-A',
        conventionalGroupPlanIds: ['B-plan-A'],
        recommendedAdvantageScaled: 5000000,
        recommendedAdvantageMinor: 500,
        conventionalAdvantageRangeScaled: { min: 5000000, max: 5000000 },
        explanation: 'Conventional baseline B-plan-A (least kerf) incurs +500 higher expected cost.',
      },
      evpi: {
        expectedCostWithPerfectInformationScaled: 10000000,
        bestExpectedCostScaled: 12500000,
        evpiScaled: 2500000,
        evpiMinor: 250,
        perfectInformationChoices: { X: ['B-plan-B'], Y: ['B-plan-A'] },
      },
      entries: [
        {
          rank: 1,
          planId: 'B-plan-B',
          key: 'B',
          todayCostMinor: 1000,
          newSheetsUsed: 1,
          kerfAreaMm2: 4796,
          largestOffcutAreaMm2: 357604,
          expectedTotalCostScaled: 12500000,
          expectedTotalCostMinor: 1250,
          expectedFutureCostScaled: 2500000,
          expectedFutureCostMinor: 250,
          advantageOverBaselineScaled: 5000000,
          advantageOverBaselineMinor: 500,
          expectedRegretScaled: 2500000,
          expectedRegretMinor: 250,
          maxRegretMinor: 1000,
          maxRegretOutcomeIds: ['Y'],
          cvar: {
            alphaBp: 9000,
            tailBp: 1000,
            numeratorScaled: 2000000,
            valueMinor: 2000,
            tail: [{ outcomeId: 'Y', bp: 1000, costMinor: 2000 }],
          },
          outcomes: [],
        },
      ],
    };

    const mockAtlas: DecisionAtlas = {
      path: { from: { X: 0, Y: 10000 }, to: { X: 10000, Y: 0 }, label: 'X ↔ Y' },
      lines: [
        {
          planIds: ['B-plan-B'],
          interceptScaled: 20000000,
          slopeScaled: -10000000,
          costAtStartMinor: 2000,
          costAtEndMinor: 1000,
          status: 'interval-optimal',
        },
        {
          planIds: ['B-plan-A'],
          interceptScaled: 10000000,
          slopeScaled: 10000000,
          costAtStartMinor: 1000,
          costAtEndMinor: 2000,
          status: 'interval-optimal',
        },
      ],
      intervals: [
        {
          from: { t: { num: 0, den: 1, value: 0 }, probabilitiesBp: { X: 0, Y: 10000 }, expectedCostMinor: 1000 },
          to: { t: { num: 1, den: 2, value: 0.5 }, probabilitiesBp: { X: 5000, Y: 5000 }, expectedCostMinor: 1500 },
          optimalPlanIds: ['B-plan-A'],
        },
        {
          from: { t: { num: 1, den: 2, value: 0.5 }, probabilitiesBp: { X: 5000, Y: 5000 }, expectedCostMinor: 1500 },
          to: { t: { num: 1, den: 1, value: 1 }, probabilitiesBp: { X: 10000, Y: 0 }, expectedCostMinor: 1000 },
          optimalPlanIds: ['B-plan-B'],
        },
      ],
      breakpoints: [
        {
          t: { num: 1, den: 2, value: 0.5 },
          probabilitiesBp: { X: 5000, Y: 5000 },
          expectedCostMinor: 1500,
          tiedPlanIds: ['B-plan-A', 'B-plan-B'],
          leftPlanIds: ['B-plan-A'],
          rightPlanIds: ['B-plan-B'],
        },
      ],
      breakEvens: [],
      optimalAtStart: ['B-plan-A'],
      optimalAtEnd: ['B-plan-B'],
      dominatedPlanIds: [],
      current: {
        point: { t: { num: 3, den: 4, value: 0.75 }, probabilitiesBp: { X: 7500, Y: 2500 }, expectedCostMinor: 1250 },
        optimalPlanIds: ['B-plan-B'],
        nearestBoundaries: [
          {
            t: { num: 1, den: 2, value: 0.5 },
            probabilitiesBp: { X: 5000, Y: 5000 },
            expectedCostMinor: 1500,
            direction: 'left',
            distance: { num: 1, den: 4, value: 0.25 },
            deltaBp: { X: -2500, Y: 2500 },
            nextPlanIds: ['B-plan-A'],
          },
        ],
      },
    };

    const mockBoundary: BoundaryAnalysis = {
      recommendedPlanIds: ['B-plan-B'],
      nearest: {
        recommendedPlanId: 'B-plan-B',
        competitorPlanId: 'B-plan-A',
        shiftBp: { num: 2500, den: 1, value: 2500 },
        moves: [{ fromOutcomeId: 'X', toOutcomeId: 'Y', bp: { num: 2500, den: 1, value: 2500 } }],
        probabilitiesBp: { X: 5000, Y: 5000 },
      },
      byCompetitor: [{ planId: 'B-plan-A', shiftBp: { num: 2500, den: 1, value: 2500 } }],
    };

    const mockRobust: RobustRanking = {
      intervals: [{ scenarioId: 'X', minBp: 6000, maxBp: 8500 }],
      minimaxPlanIds: ['B-plan-B'],
      robustlyUndominatedPlanIds: ['B-plan-B'],
      entries: [
        {
          rank: 1,
          planId: 'B-plan-B',
          key: 'B',
          worstCaseExpectedScaled: 14000000,
          worstCaseExpectedMinor: 1400,
          bestCaseExpectedScaled: 11500000,
          bestCaseExpectedMinor: 1150,
          worstCaseProbabilitiesBp: { X: 6000, Y: 4000 },
          robustlyDominatedBy: [],
        },
      ],
    };

    const mockPareto: ParetoAnalysis = {
      objectives: ['expectedCost', 'cvar', 'maxRegret', 'todayCost'],
      frontierPlanIds: ['B-plan-B'],
      entries: [
        {
          planId: 'B-plan-B',
          key: 'B',
          values: {
            expectedCost: 1250,
            todayCost: 1000,
            expectedFutureCost: 250,
            cvar: 2000,
            maxRegret: 1000,
            kerfArea: 4796,
            largestOffcut: 357604,
          },
          dominated: false,
          witness: null,
          dominatedByPlanIds: [],
          equivalentPlanIds: [],
          scenarioWitness: null,
        },
      ],
    };

    const capMapHtml = renderToStaticMarkup(
      React.createElement(CapabilityMapPanel, {
        comparison: mockComparison,
        scenarios: PRESET_FIXTURE_B.scenarios,
      }),
    );
    expect(capMapHtml).toContain('src/decision Connected');
    expect(capMapHtml).toContain('viewBox="0 0 1000 1000"');

    const ledgerHtml = renderToStaticMarkup(React.createElement(DecisionLedgerPanel, { ledger: mockLedger }));
    expect(ledgerHtml).toContain('+500 saved');
    expect(ledgerHtml).toContain('250');
    expect(ledgerHtml).toContain('2,000');

    const atlasHtml = renderToStaticMarkup(
      React.createElement(DecisionAtlasPanel, {
        atlas: mockAtlas,
        boundary: mockBoundary,
        robust: mockRobust,
      }),
    );
    expect(atlasHtml).toContain('t=1/2');
    expect(atlasHtml).toContain('25.00%');
    expect(atlasHtml).toContain('1,400');

    const paretoHtml = renderToStaticMarkup(React.createElement(ParetoAnalysisPanel, { pareto: mockPareto }));
    expect(paretoHtml).toContain('Frontier: B-plan-B');
    expect(paretoHtml).not.toContain('NaN');

    const unusedSuiteCheck: DecisionSuiteData | null = null;
    expect(unusedSuiteCheck).toBeNull();
  });

  it('executes live src/decision engine via evaluateDecisionSuite and renders all views without error', () => {
    const gen = generatePlans(PRESET_FIXTURE_B.problem);
    const { planA, planB } = buildFixtureBundles(PRESET_FIXTURE_B);
    const suiteRes = evaluateDecisionSuite(
      decisionEngine,
      PRESET_FIXTURE_B.problem,
      gen.candidates,
      PRESET_FIXTURE_B.scenarios,
      planA.plan,
      planB?.plan ?? null,
      {
        cvarAlphaBp: 9000,
        probabilityIntervals: PRESET_FIXTURE_B.scenarios.map((s) => ({
          scenarioId: s.id,
          minBp: Math.max(0, s.probabilityBp - 1500),
          maxBp: Math.min(10000, s.probabilityBp + 1500),
        })),
      },
    );
    expect(suiteRes).not.toBeNull();
    expect(suiteRes!.ok).toBe(true);
    if (!suiteRes || !suiteRes.ok) throw new Error('Suite failed');
    const suite = suiteRes.data;
    expect(suite.ledger.evpi.evpiMinor).toBe(250);
    expect(suite.capabilityComparison).not.toBeNull();
    expect(suite.atlas).not.toBeNull();
    expect(suite.boundary).not.toBeNull();
    expect(suite.robust).not.toBeNull();

    const capHtml = renderToStaticMarkup(
      React.createElement(CapabilityMapPanel, {
        comparison: suite.capabilityComparison,
        scenarios: PRESET_FIXTURE_B.scenarios,
      }),
    );
    expect(capHtml).toContain('src/decision Connected');
    expect(capHtml).not.toContain('NaN');

    const ledgerHtml = renderToStaticMarkup(
      React.createElement(DecisionLedgerPanel, { ledger: suite.ledger }),
    );
    expect(ledgerHtml).toContain('src/decision Connected');
    expect(ledgerHtml).toContain('250');
    expect(ledgerHtml).not.toContain('NaN');

    const atlasHtml = renderToStaticMarkup(
      React.createElement(DecisionAtlasPanel, {
        atlas: suite.atlas,
        boundary: suite.boundary,
        robust: suite.robust,
      }),
    );
    expect(atlasHtml).toContain('src/decision Connected');
    expect(atlasHtml).not.toContain('NaN');

    const paretoHtml = renderToStaticMarkup(
      React.createElement(ParetoAnalysisPanel, { pareto: suite.pareto }),
    );
    expect(paretoHtml).toContain('src/decision Connected');
    expect(paretoHtml).not.toContain('NaN');

    // Inventory correctness: committing planA locks duplicate commits on planA
    const invHtml = renderToStaticMarkup(
      React.createElement(OffcutInventoryPanel, {
        problem: { ...PRESET_FIXTURE_B.problem, inventory: [{ id: 's1-o1', width: 598, height: 598 }] },
        scenarios: PRESET_FIXTURE_B.scenarios,
        planA,
        planB,
        committedPlanKey: planA.key,
        highlightedOffcutId: null,
        onHighlightOffcut: () => {},
        onCommitPlanOffcuts: () => {},
        onClearCommittedInventory: () => {},
      }),
    );
    expect(invHtml).toContain(`Committed (${planA.plan.id})`);
    expect(invHtml).toContain('IN STOCK');
  });
});
