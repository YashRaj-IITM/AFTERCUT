import { describe, expect, it } from 'vitest';
import { generatePlans, verifyPlan } from '../core';
import {
  fixtureAHorizontalFirst,
  fixtureAProblem,
  fixtureAVerticalFirst,
  fixtureBPlanA,
  fixtureBPlanB,
  fixtureBProblem,
} from '../core/fixtures';
import { buildReplayState, countLayoutCuts, extractCutSequence, extractTreeGeometry } from './cutSequence';

describe('UI cutSequence & tree geometry reconstruction', () => {
  it('matches verifyPlan rectangles and kerf strips for Fixture A and B hand-built plans', () => {
    const cases = [
      { problem: fixtureAProblem, plan: fixtureAHorizontalFirst },
      { problem: fixtureAProblem, plan: fixtureAVerticalFirst },
      { problem: fixtureBProblem, plan: fixtureBPlanA },
      { problem: fixtureBProblem, plan: fixtureBPlanB },
    ];

    for (const { problem, plan } of cases) {
      const v = verifyPlan(problem, plan);
      expect(v.ok).toBe(true);
      if (!v.ok) continue;

      const layout = plan.layouts[0]!;
      const geom = extractTreeGeometry(
        layout.tree,
        { x: 0, y: 0, w: layout.width, h: layout.height },
        plan.kerf,
        layout.sheetId,
      );

      expect(geom.parts.map((p) => p.rect)).toEqual(v.parts.map((p) => p.rect));
      expect(geom.offcuts).toEqual(v.offcuts);
      expect(geom.kerfStrips).toEqual(v.kerfStrips);
    }
  });

  it('step-by-step replay transitions smoothly from raw sheet (0 cuts) to full verified geometry', () => {
    const v = verifyPlan(fixtureBProblem, fixtureBPlanB);
    expect(v.ok).toBe(true);
    if (!v.ok) return;

    const layout = fixtureBPlanB.layouts[0]!;
    const totalCuts = countLayoutCuts(layout.tree);
    expect(totalCuts).toBe(4);

    const step0 = buildReplayState(layout, fixtureBPlanB.kerf, 0);
    expect(step0.unsplitRegions).toEqual([{ x: 0, y: 0, w: 1000, h: 1000 }]);
    expect(step0.revealedParts).toHaveLength(0);
    expect(step0.revealedOffcuts).toHaveLength(0);
    expect(step0.completedKerfs).toHaveLength(0);

    for (let k = 0; k <= totalCuts; k++) {
      const state = buildReplayState(layout, fixtureBPlanB.kerf, k);
      const areaSum =
        state.unsplitRegions.reduce((s, r) => s + r.w * r.h, 0) +
        state.revealedParts.reduce((s, p) => s + p.rect.w * p.rect.h, 0) +
        state.revealedOffcuts.reduce((s, o) => s + o.rect.w * o.rect.h, 0) +
        state.completedKerfs.reduce((s, r) => s + r.w * r.h, 0);
      expect(areaSum).toBe(1000 * 1000);
    }

    const finalState = buildReplayState(layout, fixtureBPlanB.kerf, totalCuts);
    expect(finalState.unsplitRegions).toHaveLength(0);
    expect(finalState.revealedParts.map((p) => p.rect)).toEqual(v.parts.map((p) => p.rect));
    expect(finalState.revealedOffcuts).toEqual(v.offcuts);
    expect(finalState.completedKerfs).toEqual(v.kerfStrips.map((k) => k.rect));
  });

  it('extractCutSequence produces consistent step indices across generated plans', () => {
    const gen = generatePlans(fixtureBProblem);
    expect(gen.candidates.length).toBeGreaterThan(0);
    for (const c of gen.candidates.slice(0, 6)) {
      const seq = extractCutSequence(c.plan);
      seq.forEach((step, idx) => {
        expect(step.stepIndex).toBe(idx);
      });
    }
  });
});
