import type { FuturePlacement, OffcutRecord, PlacedOffcut, Rect, VerificationResult } from '../core';

/**
 * Where a Ghost Order lands, resolved from the core's geometric lineage rather than from ids.
 *
 * The core evaluates futures against `remainingOffcuts()`, which renames offcuts produced by the
 * plan (`sheet-1/o2` -> `r:sheet-1/o2`) to stay collision-safe, while unused starting inventory keeps
 * its original id. The verifier's offcuts carry the raw id. So a produced offcut must be matched by
 * source sheet + absolute region, never by id string.
 */
export type GhostTarget =
  | {
      kind: 'sheet-offcut';
      offcut: PlacedOffcut;
      sheetId: string;
      /** Future part, absolute mm on `sheetId`. */
      partRect: Rect;
      region: Rect;
      rotated: boolean;
    }
  | {
      kind: 'inventory';
      item: OffcutRecord;
      /** Future part relative to the inventory piece's own origin (0,0). */
      localPartRect: Rect;
      region: Rect;
      rotated: boolean;
    };

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

const inside = (inner: Rect, outer: Rect) =>
  inner.w > 0 &&
  inner.h > 0 &&
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

export function resolveGhostTarget(
  placement: FuturePlacement | null | undefined,
  verified: Extract<VerificationResult, { ok: true }>,
  inventory: readonly OffcutRecord[] | undefined,
): GhostTarget | null {
  if (!placement || placement.kind !== 'existing-offcut') return null;
  if (!inside(placement.partRect, placement.region)) return null;

  // 1. Unused starting inventory: ids are preserved verbatim by remainingOffcuts, and produced ids
  //    are guaranteed not to collide with them.
  const consumed = new Set(verified.metrics.inventoryOffcutsUsed);
  const item = (inventory ?? []).find((o) => o.id === placement.offcutId && !consumed.has(o.id));
  if (item) {
    if (placement.region.w !== item.width || placement.region.h !== item.height) return null;
    return {
      kind: 'inventory',
      item,
      region: placement.region,
      localPartRect: {
        x: placement.partRect.x - placement.region.x,
        y: placement.partRect.y - placement.region.y,
        w: placement.partRect.w,
        h: placement.partRect.h,
      },
      rotated: placement.rotated,
    };
  }

  // 2. Offcut produced by this plan: match by source sheet and absolute region.
  if (placement.sheetId === null) return null;
  const offcut = verified.offcuts.find(
    (o) => o.sheetId === placement.sheetId && sameRect(o.rect, placement.region),
  );
  if (!offcut) return null;
  return {
    kind: 'sheet-offcut',
    offcut,
    sheetId: offcut.sheetId,
    partRect: placement.partRect,
    region: placement.region,
    rotated: placement.rotated,
  };
}
