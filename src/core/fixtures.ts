/**
 * Mandatory feasibility fixtures as INPUT DATA and hand-built plans.
 * Expected numbers live in the tests, not here, and the engine never imports this file.
 */
import type { CutPlan, CutProblem, FutureScenario, TreeNode } from './types';

const part = (partId: string, width: number, height: number): TreeNode => ({ type: 'part', partId, width, height });
const off: TreeNode = { type: 'offcut' };
const cut = (axis: 'vertical' | 'horizontal', at: number, first: TreeNode, second: TreeNode): TreeNode => ({
  type: 'cut',
  axis,
  at,
  first,
  second,
});

// ---- Fixture A -------------------------------------------------------------

export const fixtureAProblem: CutProblem = {
  stock: { width: 1000, height: 800, costMinor: 1500 },
  parts: [{ id: 'panel', width: 600, height: 400, quantity: 1, canRotate: true }],
  kerf: 3,
};

export const fixtureAFuture: FutureScenario = {
  id: 'future-900x350',
  label: '900 × 350 future order',
  probabilityBp: 10000,
  part: { width: 900, height: 350, canRotate: true },
};

export const fixtureAHorizontalFirst: CutPlan = {
  id: 'A-horizontal-first',
  kerf: 3,
  layouts: [
    {
      sheetId: 's1',
      source: { kind: 'new-stock' },
      width: 1000,
      height: 800,
      tree: cut('horizontal', 400, cut('vertical', 600, part('panel', 600, 400), off), off),
    },
  ],
};

export const fixtureAVerticalFirst: CutPlan = {
  id: 'A-vertical-first',
  kerf: 3,
  layouts: [
    {
      sheetId: 's1',
      source: { kind: 'new-stock' },
      width: 1000,
      height: 800,
      tree: cut('vertical', 600, cut('horizontal', 400, part('panel', 600, 400), off), off),
    },
  ],
};

// ---- Fixture B -------------------------------------------------------------

export const fixtureBProblem: CutProblem = {
  stock: { width: 1000, height: 1000, costMinor: 1000 },
  parts: [{ id: 'panel', width: 580, height: 400, quantity: 2, canRotate: true }],
  kerf: 2,
};

export const fixtureBPlanA: CutPlan = {
  id: 'B-plan-A',
  kerf: 2,
  layouts: [
    {
      sheetId: 's1',
      source: { kind: 'new-stock' },
      width: 1000,
      height: 1000,
      tree: cut(
        'vertical',
        580,
        cut('horizontal', 400, part('panel', 580, 400), cut('horizontal', 400, part('panel', 580, 400), off)),
        off,
      ),
    },
  ],
};

export const fixtureBPlanB: CutPlan = {
  id: 'B-plan-B',
  kerf: 2,
  layouts: [
    {
      sheetId: 's1',
      source: { kind: 'new-stock' },
      width: 1000,
      height: 1000,
      tree: cut(
        'vertical',
        400,
        cut('horizontal', 580, part('panel', 400, 580), off),
        cut('horizontal', 400, cut('vertical', 580, part('panel', 580, 400), off), off),
      ),
    },
  ],
};

export const fixtureBScenarioX = (probabilityBp: number): FutureScenario => ({
  id: 'X',
  label: 'X: one 550 × 550 panel',
  probabilityBp,
  part: { width: 550, height: 550, canRotate: true },
});

export const fixtureBScenarioY = (probabilityBp: number): FutureScenario => ({
  id: 'Y',
  label: 'Y: one 400 × 900 panel',
  probabilityBp,
  part: { width: 400, height: 900, canRotate: true },
});
