import type { Rect } from './types';

export const BP_SCALE = 10000;

export function rectArea(r: Rect): number {
  return r.w * r.h;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function isPositiveInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1;
}

export function isNonNegativeInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0;
}

/**
 * Axis-fit rule: a part of size `p` can be isolated along a region dimension `d` when
 * it fills the dimension exactly (no cut) or a cut leaves a second region of at least 1 mm.
 */
export function axisFits(d: number, p: number, kerf: number): boolean {
  return p === d || d - p >= kerf + 1;
}

export function partFitsRegion(rw: number, rh: number, pw: number, ph: number, kerf: number): boolean {
  return axisFits(rw, pw, kerf) && axisFits(rh, ph, kerf);
}

export function compareRects(a: Rect, b: Rect): number {
  return a.x - b.x || a.y - b.y || a.w - b.w || a.h - b.h;
}
