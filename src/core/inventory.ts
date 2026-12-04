import { findPartRect, isolatePart, toTreeNode } from './guillotine';
import type {
  CutOrder,
  CutPlan,
  CutProblem,
  FuturePart,
  FuturePlacement,
  OffcutRecord,
  Rect,
  StockSheet,
  TreeNode,
  VerificationResult,
} from './types';
import { verifyPlan } from './verifier';

/**
 * Offcuts that remain after executing `verified` against `problem`:
 * unused inventory offcuts (original ids kept) plus every offcut leaf produced by the plan.
 *
 * Produced offcuts get ids `${namespace}:${sheetId}/o${n}`. They are guaranteed unique among
 * themselves and against the input inventory (a numeric suffix is appended on the rare clash),
 * so the result can be passed as the next order's inventory. Callers chaining orders should pass
 * a distinct `namespace` per order (default "r"). Provenance (sheetId, absolute x/y) is preserved.
 */
export function remainingOffcuts(
  problem: CutProblem,
  verified: Extract<VerificationResult, { ok: true }>,
  namespace = 'r',
): OffcutRecord[] {
  const consumed = new Set(verified.metrics.inventoryOffcutsUsed);
  const out: OffcutRecord[] = [];
  const taken = new Set<string>((problem.inventory ?? []).map((o) => o.id));
  for (const o of problem.inventory ?? []) {
    if (!consumed.has(o.id)) out.push({ ...o });
  }
  for (const o of verified.offcuts) {
    let id = `${namespace}:${o.id}`;
    for (let n = 2; taken.has(id); n++) id = `${namespace}:${o.id}~${n}`;
    taken.add(id);
    out.push({ id, width: o.rect.w, height: o.rect.h, sheetId: o.sheetId, x: o.rect.x, y: o.rect.y });
  }
  return out;
}

const ORDERS: CutOrder[] = ['horizontal-first', 'vertical-first'];

/**
 * Try to cut `part` from a single region of size w×h. Builds explicit cut trees and
 * accepts one only after the independent verifier confirms it, including kerf.
 */
export function placePartInRegion(
  w: number,
  h: number,
  part: FuturePart,
  kerf: number,
): { tree: TreeNode; rotated: boolean; partRect: Rect } | null {
  const orients: Array<{ pw: number; ph: number; rotated: boolean }> = [{ pw: part.width, ph: part.height, rotated: false }];
  if (part.canRotate && part.width !== part.height) orients.push({ pw: part.height, ph: part.width, rotated: true });
  for (const o of orients) {
    for (const order of ORDERS) {
      const g = isolatePart({ x: 0, y: 0, w, h }, o.pw, o.ph, kerf, order, 'future');
      if (!g) continue;
      const tree = toTreeNode(g);
      const problem: CutProblem = {
        stock: { width: w, height: h, costMinor: 0 },
        parts: [{ id: 'future', width: part.width, height: part.height, quantity: 1, canRotate: part.canRotate }],
        kerf,
      };
      const plan: CutPlan = {
        id: 'future-check',
        kerf,
        layouts: [{ sheetId: 'f', source: { kind: 'new-stock' }, width: w, height: h, tree }],
      };
      const partRect = findPartRect(g);
      if (partRect && verifyPlan(problem, plan).ok) return { tree, rotated: o.rotated, partRect };
    }
  }
  return null;
}

/**
 * Place a future part: smallest fitting existing offcut first (ties by id),
 * otherwise a new sheet, otherwise infeasible.
 * Offcuts listed in `consumed` are skipped; the chosen id is NOT mutated here.
 */
export function findFuturePlacement(
  offcuts: OffcutRecord[],
  part: FuturePart,
  stock: StockSheet,
  kerf: number,
  consumed: ReadonlySet<string> = new Set(),
): FuturePlacement {
  const sorted = offcuts
    .filter((o) => !consumed.has(o.id))
    .slice()
    .sort((a, b) => a.width * a.height - b.width * b.height || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const o of sorted) {
    const placed = placePartInRegion(o.width, o.height, part, kerf);
    if (placed) {
      const ox = o.x ?? 0;
      const oy = o.y ?? 0;
      return {
        kind: 'existing-offcut',
        offcutId: o.id,
        rotated: placed.rotated,
        tree: placed.tree,
        additionalCostMinor: 0,
        sheetId: o.sheetId ?? null,
        region: { x: ox, y: oy, w: o.width, h: o.height },
        partRect: { x: ox + placed.partRect.x, y: oy + placed.partRect.y, w: placed.partRect.w, h: placed.partRect.h },
      };
    }
  }
  const fresh = placePartInRegion(stock.width, stock.height, part, kerf);
  if (fresh) {
    return {
      kind: 'new-stock',
      rotated: fresh.rotated,
      tree: fresh.tree,
      additionalCostMinor: stock.costMinor,
      sheetId: null,
      region: { x: 0, y: 0, w: stock.width, h: stock.height },
      partRect: fresh.partRect,
    };
  }
  return { kind: 'infeasible' };
}

/**
 * Allocate a sequence of future parts. Each existing offcut is consumed at most once;
 * the leftovers of a consumed offcut are NOT re-offered (conservative, documented).
 */
export function allocateFutureParts(
  offcuts: OffcutRecord[],
  parts: FuturePart[],
  stock: StockSheet,
  kerf: number,
): { placements: FuturePlacement[]; consumedOffcutIds: string[]; additionalCostMinor: number | null } {
  const consumed = new Set<string>();
  const placements: FuturePlacement[] = [];
  let cost = 0;
  let infeasible = false;
  for (const p of parts) {
    const pl = findFuturePlacement(offcuts, p, stock, kerf, consumed);
    placements.push(pl);
    if (pl.kind === 'existing-offcut') consumed.add(pl.offcutId);
    else if (pl.kind === 'new-stock') cost += pl.additionalCostMinor;
    else infeasible = true;
  }
  return { placements, consumedOffcutIds: [...consumed], additionalCostMinor: infeasible ? null : cost };
}
