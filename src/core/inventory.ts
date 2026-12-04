import { toTreeNode, isolatePart } from './guillotine';
import type {
  CutOrder,
  CutPlan,
  CutProblem,
  FuturePart,
  FuturePlacement,
  OffcutRecord,
  StockSheet,
  TreeNode,
  VerificationResult,
} from './types';
import { verifyPlan } from './verifier';

/**
 * Offcuts that remain after executing `verified` against `problem`:
 * unused inventory offcuts plus every offcut leaf produced by the plan.
 */
export function remainingOffcuts(problem: CutProblem, verified: Extract<VerificationResult, { ok: true }>): OffcutRecord[] {
  const consumed = new Set(verified.metrics.inventoryOffcutsUsed);
  const out: OffcutRecord[] = [];
  for (const o of problem.inventory ?? []) {
    if (!consumed.has(o.id)) out.push({ id: o.id, width: o.width, height: o.height });
  }
  for (const o of verified.offcuts) out.push({ id: o.id, width: o.rect.w, height: o.rect.h });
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
): { tree: TreeNode; rotated: boolean } | null {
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
      if (verifyPlan(problem, plan).ok) return { tree, rotated: o.rotated };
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
    if (placed) return { kind: 'existing-offcut', offcutId: o.id, rotated: placed.rotated, tree: placed.tree, additionalCostMinor: 0 };
  }
  const fresh = placePartInRegion(stock.width, stock.height, part, kerf);
  if (fresh) return { kind: 'new-stock', rotated: fresh.rotated, tree: fresh.tree, additionalCostMinor: stock.costMinor };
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
