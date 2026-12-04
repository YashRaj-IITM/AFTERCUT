import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  generatePlans,
  rankCandidates,
  remainingOffcuts,
  runEngine,
  verifyPlan,
  type CutProblem,
  type EngineJob,
  type EngineOutput,
  type FutureScenario,
  type GenerationProgress,
} from '../core';
import { fixtureBScenarioX, fixtureBScenarioY } from '../core/fixtures';
import * as decision from '../decision';
import { DecisionsView } from './components/DecisionsView';
import { ProblemInspector } from './components/ProblemInspector';
import { commitPlanToInventory } from './inventoryCommit';
import { PRESET_FIXTURE_A, PRESET_FIXTURE_B } from './presets';
import { defaultLabState, resetLabToPreset } from './storage';
import type { PlanBundle } from './types';
import { createEngineController, type EngineState } from './useEngine';

const area = (xs: Array<{ width: number; height: number }>) => xs.reduce((s, o) => s + o.width * o.height, 0);

function rankAndBundle(problem: CutProblem, scenarios: FutureScenario[]) {
  const gen = generatePlans(problem);
  const ranking = rankCandidates(problem, gen.candidates, scenarios);
  if (!ranking.ok) throw new Error(JSON.stringify(ranking.issues));
  const bundles: PlanBundle[] = ranking.ranked.map((r) => {
    const c = gen.candidates.find((x) => x.plan.id === r.planId)!;
    const v = verifyPlan(problem, c.plan);
    if (!v.ok) throw new Error('verify');
    return { plan: c.plan, key: c.key, ranked: r, label: c.plan.id, parts: v.parts, offcuts: v.offcuts, kerfStrips: v.kerfStrips };
  });
  return { gen, ranking, bundles };
}

describe('Worker integration: cancellation, progress and stale-response protection', () => {
  function deferredRunner() {
    const jobs: Array<{
      problem: CutProblem;
      resolve: (o: EngineOutput) => void;
      reject: (e: Error) => void;
      progress: (p: GenerationProgress) => void;
      cancelled: boolean;
    }> = [];
    const runner = (problem: CutProblem, onProgress: (p: GenerationProgress) => void): EngineJob => {
      let resolve!: (o: EngineOutput) => void;
      let reject!: (e: Error) => void;
      const promise = new Promise<EngineOutput>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      const rec = { problem, resolve, reject, progress: onProgress, cancelled: false };
      jobs.push(rec);
      return {
        promise,
        cancel: () => {
          rec.cancelled = true;
          reject(new Error('cancelled'));
        },
      };
    };
    return { jobs, runner };
  }

  it('a superseded job is cancelled and its late progress/result/error never reach state', async () => {
    const { jobs, runner } = deferredRunner();
    let state: Partial<EngineState> = {};
    const ctrl = createEngineController(runner, (u) => (state = { ...state, ...u }));
    const pA = PRESET_FIXTURE_A.problem;
    const pB = PRESET_FIXTURE_B.problem;

    ctrl.start(pA);
    jobs[0]!.progress({ level: 1, levels: 3, states: 10 });
    expect(state.status).toBe('running');
    expect(state.progress).toEqual({ level: 1, levels: 3, states: 10 });

    ctrl.start(pB);
    expect(jobs[0]!.cancelled).toBe(true);
    expect(state.progress).toBeNull();

    // Late events from job A are ignored.
    jobs[0]!.progress({ level: 3, levels: 3, states: 99 });
    jobs[0]!.resolve(runEngine({ problem: pA, scenarios: [] }));
    await Promise.resolve();
    await Promise.resolve();
    expect(state.progress).toBeNull();
    expect(state.snapshot).toBeUndefined();
    expect(state.status).toBe('running');
    expect(state.error).toBeNull();

    jobs[1]!.resolve(runEngine({ problem: pB, scenarios: [] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(state.status).toBe('done');
    expect(state.snapshot?.problem).toBe(pB);
    expect(state.snapshot?.generation.candidates.length).toBeGreaterThan(0);
    ctrl.dispose();
  });

  it('a real error from the current job is surfaced; dispose silences everything', async () => {
    const { jobs, runner } = deferredRunner();
    let state: Partial<EngineState> = {};
    const ctrl = createEngineController(runner, (u) => (state = { ...state, ...u }));
    ctrl.start(PRESET_FIXTURE_B.problem);
    jobs[0]!.reject(new Error('boom'));
    await new Promise((r) => setTimeout(r, 0));
    expect(state.status).toBe('error');
    expect(state.error).toBe('boom');

    ctrl.start(PRESET_FIXTURE_B.problem);
    ctrl.dispose();
    expect(jobs[1]!.cancelled).toBe(true);
    jobs[1]!.resolve(runEngine({ problem: PRESET_FIXTURE_B.problem, scenarios: [] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(state.status).toBe('running');
  });
});

describe('Physical inventory conservation on commit', () => {
  const base: CutProblem = {
    ...PRESET_FIXTURE_B.problem,
    inventory: [
      { id: 'inv-big', width: 1000, height: 1000 },
      { id: 'inv-small', width: 50, height: 50 },
    ],
  };

  it('removes consumed inventory, keeps unused ids, adds produced offcuts with provenance; area is conserved', () => {
    const gen = generatePlans(base);
    const c = gen.candidates.find((x) => {
      const v = verifyPlan(base, x.plan);
      return v.ok && v.metrics.inventoryOffcutsUsed.includes('inv-big');
    });
    expect(c).toBeDefined();
    const v = verifyPlan(base, c!.plan);
    if (!v.ok) throw new Error('verify');
    const res = commitPlanToInventory(base, c!.plan, c!.key, null);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const ids = res.inventory.map((o) => o.id);
    expect(ids).not.toContain('inv-big');
    expect(ids).toContain('inv-small');
    expect(new Set(ids).size).toBe(ids.length);
    expect(res.consumedIds).toEqual(['inv-big']);
    expect(res.inventory).toEqual(remainingOffcuts(base, v));
    for (const id of res.producedIds) {
      const rec = res.inventory.find((o) => o.id === id)!;
      expect(rec.sheetId).toBeDefined();
      expect(rec.x).toBeDefined();
      expect(rec.y).toBeDefined();
    }
    const unused = base.inventory!.filter((o) => !v.metrics.inventoryOffcutsUsed.includes(o.id));
    const producedArea = v.offcuts.reduce((s, o) => s + o.rect.w * o.rect.h, 0);
    expect(area(res.inventory)).toBe(area(unused) + producedArea);
  });

  it('refuses a duplicate commit and a mutually exclusive second plan', () => {
    const gen = generatePlans(PRESET_FIXTURE_B.problem);
    const [p1, p2] = gen.candidates;
    const first = commitPlanToInventory(PRESET_FIXTURE_B.problem, p1!.plan, p1!.key, null);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const after = { ...PRESET_FIXTURE_B.problem, inventory: first.inventory };
    expect(commitPlanToInventory(after, p1!.plan, p1!.key, first.committedPlanKey)).toEqual({ ok: false, reason: 'already-committed' });
    expect(commitPlanToInventory(after, p2!.plan, p2!.key, first.committedPlanKey)).toEqual({ ok: false, reason: 'already-committed' });
  });

  it('refuses a plan computed for a different (stale) problem', () => {
    const gen = generatePlans(PRESET_FIXTURE_B.problem);
    const stale = { ...PRESET_FIXTURE_B.problem, kerf: PRESET_FIXTURE_B.problem.kerf + 1 };
    expect(commitPlanToInventory(stale, gen.candidates[0]!.plan, gen.candidates[0]!.key, null)).toEqual({
      ok: false,
      reason: 'plan-invalid-for-problem',
    });
  });
});

describe('Core ranking and decision ledger agree (maximum-regret tie-break, same candidate set)', () => {
  for (const [name, preset] of [
    ['Fixture B', PRESET_FIXTURE_B],
    ['Fixture A', PRESET_FIXTURE_A],
  ] as const) {
    it(`${name}: ledger entry order and ranks equal core rankCandidates`, () => {
      const { gen, ranking } = rankAndBundle(preset.problem, preset.scenarios);
      const ids = new Set(ranking.ranked.map((r) => r.planId));
      const ledger = decision.buildDecisionLedger(
        preset.problem,
        gen.candidates.filter((c) => ids.has(c.plan.id)),
        preset.scenarios,
      );
      if (!ledger.ok) throw new Error(JSON.stringify(ledger.issues));
      expect(ledger.value.entries.map((e) => e.planId)).toEqual(ranking.ranked.map((r) => r.planId));
      expect(ledger.value.entries.map((e) => e.rank)).toEqual(ranking.ranked.map((r) => r.rank));
      for (const e of ledger.value.entries) {
        const r = ranking.ranked.find((x) => x.planId === e.planId)!;
        expect(e.expectedTotalCostScaled).toBe(r.expectedCostScaled);
        expect(e.maxRegretMinor).toBe(r.maxRegretMinor);
      }
    });
  }

  it('within an expected-cost tie the ledger orders by maximum regret, never by expected regret', () => {
    // Fixture B at 50/50 makes the two archetypes tie on expected cost.
    const scenarios = [fixtureBScenarioX(5000), fixtureBScenarioY(5000)];
    const { gen, ranking } = rankAndBundle(PRESET_FIXTURE_B.problem, scenarios);
    const ledger = decision.buildDecisionLedger(PRESET_FIXTURE_B.problem, gen.candidates, scenarios);
    if (!ledger.ok) throw new Error('ledger');
    const es = ledger.value.entries;
    for (let i = 1; i < es.length; i++) {
      if (es[i]!.expectedTotalCostScaled === es[i - 1]!.expectedTotalCostScaled) {
        expect(es[i]!.maxRegretMinor).toBeGreaterThanOrEqual(es[i - 1]!.maxRegretMinor);
      }
    }
    expect(es.map((e) => e.planId)).toEqual(ranking.ranked.map((r) => r.planId));
  });
});

describe('Ledger tie-break discriminates maximum regret from kerf (crafted matrix)', () => {
  it('equal expected cost: lower maximum regret ranks first even with more kerf', () => {
    const cell = (t: number) => ({ totalCostMinor: t, futureCostMinor: t - 1000, source: 'new-stock' as const });
    const row = (planId: string, kerf: number, x: number, y: number): decision.MatrixRow => ({
      planId,
      key: planId,
      plan: { id: planId, kerf: 0, layouts: [] },
      todayCostMinor: 1000,
      newSheetsUsed: 1,
      kerfAreaMm2: kerf,
      largestOffcutAreaMm2: 0,
      offcuts: [],
      cells: { X: cell(x), Y: cell(y), none: { totalCostMinor: 1000, futureCostMinor: 0, source: 'no-order' } },
    });
    // All E = 2000. Max regrets: P1 1500, P2 1000, P3 1500. Kerf: P1 < P2 < P3.
    const matrix: decision.DecisionMatrix = {
      stock: PRESET_FIXTURE_B.problem.stock,
      kerf: 2,
      scenarios: [],
      outcomes: [
        { id: 'X', label: 'X', probabilityBp: 5000, residual: false },
        { id: 'Y', label: 'Y', probabilityBp: 5000, residual: false },
        { id: 'none', label: 'No further order', probabilityBp: 0, residual: true },
      ],
      residualBp: 0,
      rows: [row('P1', 10, 1000, 3000), row('P2', 20, 2000, 2000), row('P3', 30, 2500, 1500)],
    };
    const l = decision.ledgerFromMatrix(matrix);
    if (!l.ok) throw new Error(JSON.stringify(l.issues));
    expect(l.value.entries.map((e) => [e.planId, e.maxRegretMinor])).toEqual([
      ['P2', 1000],
      ['P1', 1500],
      ['P3', 1500],
    ]);
    expect(l.value.entries.every((e) => e.rank === 1)).toBe(true);
  });
});

describe('Nullable regret is never displayed as zero', () => {
  it('a 0% scenario infeasible even from stock renders n/a, not +0', () => {
    const scenarios: FutureScenario[] = [
      ...PRESET_FIXTURE_B.scenarios,
      { id: 'Z', label: 'Too big', probabilityBp: 0, part: { width: 5000, height: 5000, canRotate: false } },
    ];
    const { ranking, bundles } = rankAndBundle(PRESET_FIXTURE_B.problem, scenarios);
    for (const r of ranking.ranked) expect(r.regretByScenario['Z']).toBeNull();
    const html = renderToStaticMarkup(
      React.createElement(DecisionsView, {
        problem: PRESET_FIXTURE_B.problem,
        scenarios,
        ranking,
        bundles,
        planA: bundles[0]!,
        planB: bundles[1] ?? null,
        decisionSuite: null,
        onSelectPlanA: () => {},
        onSelectPlanB: () => {},
      }),
    );
    expect(html).toContain('n/a (infeasible)');
  });
});

describe('Generation status and limits are exposed', () => {
  it('renders status, every limit hit and the bounded-search warning', () => {
    const generation = generatePlans(PRESET_FIXTURE_B.problem, { beamWidth: 1 });
    expect(generation.limitsHit.length).toBeGreaterThan(0);
    const html = renderToStaticMarkup(
      React.createElement(ProblemInspector, {
        problem: PRESET_FIXTURE_B.problem,
        collapsed: false,
        onToggleCollapse: () => {},
        onChangeProblem: () => {},
        problemIssues: [],
        generation,
      }),
    );
    expect(html).toContain('Generation status');
    expect(html).toContain('Limits hit');
    expect(html).toContain('beam width');
    expect(html).toContain('Search bounded by');
  });

  it('renders worker progress while running', () => {
    const html = renderToStaticMarkup(
      React.createElement(ProblemInspector, {
        problem: PRESET_FIXTURE_B.problem,
        collapsed: false,
        onToggleCollapse: () => {},
        onChangeProblem: () => {},
        problemIssues: [],
        generation: generatePlans(PRESET_FIXTURE_B.problem),
        engineStatus: 'running',
        engineProgress: { level: 2, levels: 4, states: 1234 },
        resultIsStale: true,
      }),
    );
    expect(html).toContain('Computing 2/4');
    expect(html).toContain('1,234 states');
    expect(html).toContain('Recomputing in background');
  });
});

describe('Demo presets: money units, probabilities, Ghost Orders, reversal, EVPI, break-even, capability', () => {
  it('Fixture B: 1,250 vs 1,750 expected (minor units), EVPI 250, Ghost X fits / Ghost Y buys a sheet', () => {
    const { gen, ranking, bundles } = rankAndBundle(PRESET_FIXTURE_B.problem, PRESET_FIXTURE_B.scenarios);
    expect(PRESET_FIXTURE_B.scenarios.reduce((s, x) => s + x.probabilityBp, 0)).toBe(10000);
    const best = ranking.ranked[0]!;
    expect(best.expectedCostScaled).toBe(1250 * 10000);
    expect(best.evaluation.expectedCostMinor).toBe(1250);
    expect(ranking.ranked.some((r) => r.expectedCostScaled === 1750 * 10000)).toBe(true);
    const x = best.evaluation.outcomes.find((o) => o.scenarioId === 'X')!;
    const y = best.evaluation.outcomes.find((o) => o.scenarioId === 'Y')!;
    expect(x.placement.kind).toBe('existing-offcut');
    expect(x.additionalCostMinor).toBe(0);
    expect(y.placement.kind).toBe('new-stock');
    expect(y.additionalCostMinor).toBe(1000);
    expect(bundles[0]!.offcuts.some((o) => o.rect.w === 598 && o.rect.h === 598)).toBe(true);

    const ledger = decision.buildDecisionLedger(PRESET_FIXTURE_B.problem, gen.candidates, PRESET_FIXTURE_B.scenarios);
    if (!ledger.ok) throw new Error('ledger');
    expect(ledger.value.evpi.evpiScaled).toBe(250 * 10000);
    expect(ledger.value.evpi.evpiMinor).toBe(250);
  });

  it('Fixture B probability reversal and 50/50 break-even on the X↔Y atlas', () => {
    const gen = generatePlans(PRESET_FIXTURE_B.problem);
    const hi = rankCandidates(PRESET_FIXTURE_B.problem, gen.candidates, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]);
    const lo = rankCandidates(PRESET_FIXTURE_B.problem, gen.candidates, [fixtureBScenarioX(2500), fixtureBScenarioY(7500)]);
    if (!hi.ok || !lo.ok) throw new Error('rank');
    const keyHi = hi.ranked[0]!.key;
    const keyLo = lo.ranked[0]!.key;
    expect(keyHi).not.toBe(keyLo);
    expect(hi.ranked[0]!.expectedCostScaled).toBe(lo.ranked[0]!.expectedCostScaled);

    const m = decision.buildDecisionMatrix(PRESET_FIXTURE_B.problem, gen.candidates, PRESET_FIXTURE_B.scenarios);
    if (!m.ok) throw new Error('matrix');
    const path = decision.pairSweepPath(PRESET_FIXTURE_B.scenarios, 'X', 'Y');
    if (!path.ok) throw new Error('path');
    const atlas = decision.atlasFromMatrix(m.value, path.value.path, path.value.current);
    if (!atlas.ok) throw new Error('atlas');
    expect(atlas.value.breakpoints.some((b) => b.probabilitiesBp['X'] === 5000 && b.probabilitiesBp['Y'] === 5000)).toBe(true);
  });

  it('Fixture A: 1,500 vs 3,000 for the single 900×350 future order', () => {
    const { ranking } = rankAndBundle(PRESET_FIXTURE_A.problem, PRESET_FIXTURE_A.scenarios);
    const costs = new Set(ranking.ranked.map((r) => r.expectedCostScaled / 10000));
    expect(ranking.ranked[0]!.expectedCostScaled).toBe(1500 * 10000);
    expect(costs.has(3000)).toBe(true);
  });

  it('capability map cells partition the whole dimension domain', () => {
    const { bundles } = rankAndBundle(PRESET_FIXTURE_B.problem, PRESET_FIXTURE_B.scenarios);
    const a = bundles[0]!;
    const b = bundles.find((x) => x.ranked.expectedCostScaled !== a.ranked.expectedCostScaled)!;
    const cmp = decision.compareCapabilities(PRESET_FIXTURE_B.problem, a.plan, b.plan, { canRotate: true });
    if (!cmp.ok) throw new Error('cap');
    const c = cmp.value.counts;
    expect(c['a-only'] + c['b-only'] + c.shared + c.unavailable).toBe(cmp.value.domain.maxWidth * cmp.value.domain.maxHeight);
    expect(c['a-only']).toBeGreaterThan(0);
  });
});

describe('Reset and preset transitions preserve mode and committed physical inventory', () => {
  it('restores modified stock, scenarios, probabilities, and plan selections while keeping uiMode and activeTab', () => {
    const base = defaultLabState();
    const modified = {
      ...base,
      uiMode: 'lab' as const,
      activeTab: 'decisions' as const,
      presetId: 'custom' as const,
      basePresetId: 'fixture-a' as const,
      problem: {
        stock: { width: 2440, height: 1220, costMinor: 5000 },
        parts: [{ id: 'custom-part', width: 500, height: 300, quantity: 3, canRotate: false }],
        kerf: 5,
        inventory: [{ id: 'draft-uncommitted', width: 400, height: 400 }],
      },
      scenarios: [{ id: 'Z', label: 'Z', probabilityBp: 1000, part: { width: 200, height: 200, canRotate: true } }],
      selectedPlanAId: 'plan-3',
      selectedPlanBId: 'plan-7',
      committedPlanKey: null,
    };

    const restored = resetLabToPreset(modified, 'fixture-a');
    expect(restored.uiMode).toBe('lab');
    expect(restored.activeTab).toBe('decisions');
    expect(restored.presetId).toBe('fixture-a');
    expect(restored.problem.stock).toEqual(PRESET_FIXTURE_A.problem.stock);
    expect(restored.problem.kerf).toBe(PRESET_FIXTURE_A.problem.kerf);
    expect(restored.problem.parts).toEqual(PRESET_FIXTURE_A.problem.parts);
    expect(restored.problem.inventory).toEqual([]);
    expect(restored.scenarios).toEqual(PRESET_FIXTURE_A.scenarios);
    expect(restored.selectedPlanAId).toBeNull();
    expect(restored.selectedPlanBId).toBeNull();
  });

  it('does not silently wipe or corrupt committed physical inventory on Reset or preset switch', () => {
    const base = defaultLabState();
    const gen = generatePlans(PRESET_FIXTURE_B.problem);
    const commitRes = commitPlanToInventory(
      PRESET_FIXTURE_B.problem,
      gen.candidates[0]!.plan,
      gen.candidates[0]!.key,
      null,
    );
    if (!commitRes.ok) throw new Error('commit failed');

    const withCommitted = {
      ...base,
      uiMode: 'lab' as const,
      activeTab: 'compare' as const,
      presetId: 'custom' as const,
      basePresetId: 'fixture-b' as const,
      committedPlanKey: commitRes.committedPlanKey,
      problem: {
        ...PRESET_FIXTURE_B.problem,
        stock: { width: 1500, height: 1500, costMinor: 2500 },
        inventory: commitRes.inventory,
      },
    };

    const afterReset = resetLabToPreset(withCommitted, 'fixture-b');
    expect(afterReset.problem.stock).toEqual(PRESET_FIXTURE_B.problem.stock);
    expect(afterReset.committedPlanKey).toBe(commitRes.committedPlanKey);
    expect(afterReset.problem.inventory).toEqual(commitRes.inventory);

    const afterPresetSwitch = resetLabToPreset(afterReset, 'fixture-a');
    expect(afterPresetSwitch.problem.stock).toEqual(PRESET_FIXTURE_A.problem.stock);
    expect(afterPresetSwitch.committedPlanKey).toBe(commitRes.committedPlanKey);
    expect(afterPresetSwitch.problem.inventory).toEqual(commitRes.inventory);
  });
});
