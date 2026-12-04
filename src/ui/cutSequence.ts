import type { Axis, CutPlan, PlacedOffcut, PlacedPart, Rect, SheetLayout, TreeNode } from '../core';

export interface CutRecord {
  stepIndex: number;
  sheetId: string;
  sheetIndex: number;
  axis: Axis;
  at: number;
  parentRect: Rect;
  cutLine: { x1: number; y1: number; x2: number; y2: number };
  kerfRect: Rect;
  firstRect: Rect;
  secondRect: Rect;
  depth: number;
}

export interface TreeGeometry {
  parts: PlacedPart[];
  offcuts: PlacedOffcut[];
  kerfStrips: Array<{ sheetId: string; rect: Rect }>;
  cuts: CutRecord[];
}

/**
 * Deterministically walks a verified TreeNode starting at `rootRect` to extract
 * placed parts, offcuts, kerf strips, and ordered guillotine cut records.
 */
export function extractTreeGeometry(
  tree: TreeNode,
  rootRect: Rect,
  kerf: number,
  sheetId: string,
  sheetIndex = 0,
): TreeGeometry {
  const parts: PlacedPart[] = [];
  const offcuts: PlacedOffcut[] = [];
  const kerfStrips: Array<{ sheetId: string; rect: Rect }> = [];
  const cuts: CutRecord[] = [];

  const walk = (node: TreeNode, region: Rect, depth: number): void => {
    if (node.type === 'part') {
      const rotated = node.width !== region.w || node.height !== region.h ? false : undefined;
      void rotated;
      parts.push({
        sheetId,
        partId: node.partId,
        rect: region,
        rotated: false,
      });
      return;
    }
    if (node.type === 'offcut') {
      offcuts.push({
        id: `${sheetId}/o${offcuts.length}`,
        sheetId,
        rect: region,
      });
      return;
    }
    const dim = node.axis === 'vertical' ? region.w : region.h;
    const secondDim = dim - node.at - kerf;
    let firstRect: Rect;
    let kerfRect: Rect;
    let secondRect: Rect;
    let cutLine: { x1: number; y1: number; x2: number; y2: number };

    if (node.axis === 'vertical') {
      firstRect = { x: region.x, y: region.y, w: node.at, h: region.h };
      kerfRect = { x: region.x + node.at, y: region.y, w: kerf, h: region.h };
      secondRect = { x: region.x + node.at + kerf, y: region.y, w: secondDim, h: region.h };
      const midX = region.x + node.at + kerf / 2;
      cutLine = { x1: midX, y1: region.y, x2: midX, y2: region.y + region.h };
    } else {
      firstRect = { x: region.x, y: region.y, w: region.w, h: node.at };
      kerfRect = { x: region.x, y: region.y + node.at, w: region.w, h: kerf };
      secondRect = { x: region.x, y: region.y + node.at + kerf, w: region.w, h: secondDim };
      const midY = region.y + node.at + kerf / 2;
      cutLine = { x1: region.x, y1: midY, x2: region.x + region.w, y2: midY };
    }

    cuts.push({
      stepIndex: cuts.length,
      sheetId,
      sheetIndex,
      axis: node.axis,
      at: node.at,
      parentRect: region,
      cutLine,
      kerfRect,
      firstRect,
      secondRect,
      depth,
    });

    if (kerf > 0) {
      kerfStrips.push({ sheetId, rect: kerfRect });
    }

    walk(node.first, firstRect, depth + 1);
    walk(node.second, secondRect, depth + 1);
  };

  walk(tree, rootRect, 0);
  return { parts, offcuts, kerfStrips, cuts };
}

/**
 * Extracts all guillotine cut records across every sheet in a plan, in execution order.
 */
export function extractCutSequence(plan: CutPlan): CutRecord[] {
  const all: CutRecord[] = [];
  plan.layouts.forEach((layout, sheetIndex) => {
    const geom = extractTreeGeometry(
      layout.tree,
      { x: 0, y: 0, w: layout.width, h: layout.height },
      plan.kerf,
      layout.sheetId,
      sheetIndex,
    );
    for (const c of geom.cuts) {
      all.push({ ...c, stepIndex: all.length });
    }
  });
  return all;
}

export interface ReplayRegionState {
  unsplitRegions: Rect[];
  revealedParts: PlacedPart[];
  revealedOffcuts: PlacedOffcut[];
  completedKerfs: Rect[];
  activeCut: CutRecord | null;
}

/**
 * Computes the exact partial sheet geometry after executing `cutsExecuted` cuts on `layout`.
 * Note: `cutsExecuted` is local to this layout (0..totalLayoutCuts).
 */
export function buildReplayState(
  layout: SheetLayout,
  kerf: number,
  cutsExecuted: number,
  partRotationLookup?: ReadonlyMap<string, boolean>,
): ReplayRegionState {
  const unsplitRegions: Rect[] = [];
  const revealedParts: PlacedPart[] = [];
  const revealedOffcuts: PlacedOffcut[] = [];
  const completedKerfs: Rect[] = [];
  let activeCut: CutRecord | null = null;
  let offcutCounter = 0;
  let cutCounter = 0;

  const visit = (node: TreeNode, region: Rect, depth: number): void => {
    if (node.type === 'part') {
      const key = `${layout.sheetId}:${region.x},${region.y},${region.w},${region.h}`;
      revealedParts.push({
        sheetId: layout.sheetId,
        partId: node.partId,
        rect: region,
        rotated: partRotationLookup?.get(key) ?? false,
      });
      return;
    }
    if (node.type === 'offcut') {
      revealedOffcuts.push({
        id: `${layout.sheetId}/o${offcutCounter}`,
        sheetId: layout.sheetId,
        rect: region,
      });
      offcutCounter += 1;
      return;
    }

    const thisCutIndex = cutCounter;
    cutCounter += 1;

    const dim = node.axis === 'vertical' ? region.w : region.h;
    const secondDim = dim - node.at - kerf;
    let firstRect: Rect;
    let kerfRect: Rect;
    let secondRect: Rect;
    let cutLine: { x1: number; y1: number; x2: number; y2: number };

    if (node.axis === 'vertical') {
      firstRect = { x: region.x, y: region.y, w: node.at, h: region.h };
      kerfRect = { x: region.x + node.at, y: region.y, w: kerf, h: region.h };
      secondRect = { x: region.x + node.at + kerf, y: region.y, w: secondDim, h: region.h };
      const midX = region.x + node.at + kerf / 2;
      cutLine = { x1: midX, y1: region.y, x2: midX, y2: region.y + region.h };
    } else {
      firstRect = { x: region.x, y: region.y, w: region.w, h: node.at };
      kerfRect = { x: region.x, y: region.y + node.at, w: region.w, h: kerf };
      secondRect = { x: region.x, y: region.y + node.at + kerf, w: region.w, h: secondDim };
      const midY = region.y + node.at + kerf / 2;
      cutLine = { x1: region.x, y1: midY, x2: region.x + region.w, y2: midY };
    }

    if (thisCutIndex >= cutsExecuted) {
      // This cut has not yet completed; stop descending and treat this region as still raw material.
      // If thisCutIndex === cutsExecuted - 1 doesn't apply here; instead mark active cut if it is the NEXT cut when playing or the LAST executed cut.
      unsplitRegions.push(region);
      // Still advance offcutCounter deterministically for skipped leaves so IDs stay stable if needed:
      const countSkippedOffcuts = (n: TreeNode): void => {
        if (n.type === 'offcut') offcutCounter += 1;
        else if (n.type === 'cut') {
          countSkippedOffcuts(n.first);
          countSkippedOffcuts(n.second);
        }
      };
      countSkippedOffcuts(node);
      return;
    }

    if (thisCutIndex === cutsExecuted - 1) {
      activeCut = {
        stepIndex: thisCutIndex,
        sheetId: layout.sheetId,
        sheetIndex: 0,
        axis: node.axis,
        at: node.at,
        parentRect: region,
        cutLine,
        kerfRect,
        firstRect,
        secondRect,
        depth,
      };
    }

    if (kerf > 0) {
      completedKerfs.push(kerfRect);
    }

    visit(node.first, firstRect, depth + 1);
    visit(node.second, secondRect, depth + 1);
  };

  visit(layout.tree, { x: 0, y: 0, w: layout.width, h: layout.height }, 0);
  return { unsplitRegions, revealedParts, revealedOffcuts, completedKerfs, activeCut };
}

/**
 * Counts total cuts inside a single SheetLayout.
 */
export function countLayoutCuts(tree: TreeNode): number {
  if (tree.type !== 'cut') return 0;
  return 1 + countLayoutCuts(tree.first) + countLayoutCuts(tree.second);
}
