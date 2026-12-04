import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { evaluateCandidate, generatePlans, rankCandidates, verifyPlan, type CutProblem, type VerificationResult } from '../core';
import { PlanCanvas } from './components/PlanCanvas';
import { resolveGhostTarget } from './ghostTarget';
import { PRESET_FIXTURE_A, PRESET_FIXTURE_B } from './presets';

type Verified = Extract<VerificationResult, { ok: true }>;

function bestPlanFor(problem: CutProblem, scenarios = PRESET_FIXTURE_B.scenarios) {
  const gen = generatePlans(problem);
  const ranking = rankCandidates(problem, gen.candidates, scenarios);
  if (!ranking.ok) throw new Error('ranking failed');
  const top = ranking.ranked[0]!;
  const plan = gen.candidates.find((c) => c.plan.id === top.planId)!.plan;
  const v = verifyPlan(problem, plan);
  if (!v.ok) throw new Error('verify failed');
  return { plan, verified: v as Verified, ranked: top };
}

const inside = (i: { x: number; y: number; w: number; h: number }, o: typeof i) =>
  i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;

describe('Ghost Order target resolution (namespaced offcut id regression)', () => {
  it('Fixture B scenario X: core id r:<sheet>/oN resolves to the verifier offcut <sheet>/oN by geometry', () => {
    const problem = PRESET_FIXTURE_B.problem;
    const { verified, ranked } = bestPlanFor(problem);
    const outX = ranked.evaluation.outcomes.find((o) => o.scenarioId === 'X')!;
    const pl = outX.placement;
    expect(pl.kind).toBe('existing-offcut');
    if (pl.kind !== 'existing-offcut') return;

    // The identifier mismatch this regression guards: core id is namespaced, verifier id is raw.
    expect(pl.offcutId.startsWith('r:')).toBe(true);
    expect(verified.offcuts.some((o) => o.id === pl.offcutId)).toBe(false);

    const t = resolveGhostTarget(pl, verified, problem.inventory);
    expect(t?.kind).toBe('sheet-offcut');
    if (t?.kind !== 'sheet-offcut') return;
    expect(`r:${t.offcut.id}`).toBe(pl.offcutId);
    expect(t.sheetId).toBe(pl.sheetId);
    expect(t.offcut.rect).toEqual(pl.region);
    expect(t.offcut.rect).toEqual({ x: t.offcut.rect.x, y: t.offcut.rect.y, w: 598, h: 598 });
    // Future part 550×550 cut inside the 598×598 offcut at absolute sheet coordinates.
    expect(t.partRect).toEqual(pl.partRect);
    expect(t.partRect.w * t.partRect.h).toBe(550 * 550);
    expect(inside(t.partRect, t.offcut.rect)).toBe(true);
  });

  it('PlanCanvas renders the ghost rectangle at the absolute partRect, with correct size and rotation flag', () => {
    const problem = PRESET_FIXTURE_B.problem;
    const { plan, verified, ranked } = bestPlanFor(problem);
    const outX = ranked.evaluation.outcomes.find((o) => o.scenarioId === 'X')!;
    const pl = outX.placement;
    if (pl.kind !== 'existing-offcut') throw new Error('expected existing-offcut');

    const html = renderToStaticMarkup(
      React.createElement(PlanCanvas, {
        slotKey: 'A',
        problem,
        plan,
        verified,
        syncMaxWidth: 1000,
        syncMaxHeight: 1000,
        replayStep: null,
        activeGhostScenario: PRESET_FIXTURE_B.scenarios.find((s) => s.id === 'X')!,
        activeGhostOutcome: outX,
        highlightedOffcutId: null,
        onHighlightOffcut: () => {},
        onHoverElement: () => {},
      }),
    );
    expect(html).toContain('GHOST: X');
    const { x, y, w, h } = pl.partRect;
    expect(html).toContain(`data-ghost-sheet="${pl.sheetId}"`);
    expect(html).toContain(`data-ghost-mm="${x},${y},${w},${h}"`);
    expect(html).toContain(`data-ghost-rotated="${pl.rotated ? 'true' : 'false'}"`);
    expect(html.match(/data-ghost-mm=/g)?.length).toBe(1);
  });

  it('rotated future part keeps the core rotation and swapped dimensions', () => {
    // Fixture A future is 900×350 and fits the 1000×397 strip unrotated; force a rotation by
    // offering only a tall unused inventory piece.
    const problem: CutProblem = {
      ...PRESET_FIXTURE_A.problem,
      inventory: [{ id: 'inv-tall', width: 360, height: 950 }],
    };
    const gen = generatePlans(problem);
    const c = gen.candidates.find((cand) => {
      const v = verifyPlan(problem, cand.plan);
      return v.ok && !v.metrics.inventoryOffcutsUsed.includes('inv-tall');
    });
    expect(c).toBeDefined();
    if (!c) return;
    const v = verifyPlan(problem, c.plan) as Verified;
    const ev = evaluateCandidate(problem, c.plan, [{ id: 'R', label: 'R', probabilityBp: 10000, part: { width: 900, height: 350, canRotate: true } }]);
    if (!ev.ok) throw new Error('evaluate failed');
    const pl = ev.evaluation.outcomes[0]!.placement;
    expect(pl.kind === 'existing-offcut' && pl.offcutId).toBe('inv-tall');
    if (pl.kind !== 'existing-offcut') return;
    const t = resolveGhostTarget(pl, v, problem.inventory);
    expect(t?.kind).toBe('inventory');
    if (t?.kind !== 'inventory') return;
    expect(pl.rotated).toBe(true);
    expect(t.rotated).toBe(true);
    expect([t.localPartRect.w, t.localPartRect.h]).toEqual([350, 900]);
    expect(inside(t.localPartRect, { x: 0, y: 0, w: 360, h: 950 })).toBe(true);
  });

  it('does not confuse a committed inventory piece whose provenance sheetId equals a current sheet', () => {
    const problem = PRESET_FIXTURE_B.problem;
    const { verified } = bestPlanFor(problem);
    const produced = verified.offcuts[0]!;
    const inventory = [{ id: 'r:sheet-1/o0', width: produced.rect.w, height: produced.rect.h, sheetId: produced.sheetId, x: produced.rect.x, y: produced.rect.y }];
    const pl = {
      kind: 'existing-offcut' as const,
      offcutId: 'r:sheet-1/o0',
      rotated: false,
      tree: { type: 'offcut' } as never,
      additionalCostMinor: 0 as const,
      sheetId: produced.sheetId,
      region: produced.rect,
      partRect: { ...produced.rect, w: 1, h: 1 },
    };
    // Unused inventory id wins: it must be drawn on the inventory panel, not on the current sheet.
    expect(resolveGhostTarget(pl, verified, inventory)?.kind).toBe('inventory');
    // An unknown, geometrically mismatched placement resolves to nothing rather than a wrong offcut.
    expect(resolveGhostTarget({ ...pl, region: { ...produced.rect, x: produced.rect.x + 1 } }, verified, [])).toBeNull();
  });
});
