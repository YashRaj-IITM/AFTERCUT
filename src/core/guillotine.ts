import { axisFits } from './geometry';
import type { Axis, CutOrder, Rect, TreeNode } from './types';

/**
 * Generator-side tree that remembers absolute rectangles. It is converted to the
 * geometry-free public TreeNode before verification.
 */
export type GNode =
  | { t: 'part'; partId: string; rect: Rect }
  | { t: 'free'; rect: Rect }
  | { t: 'cut'; axis: Axis; at: number; first: GNode; second: GNode };

function isolateAxis(
  rect: Rect,
  size: number,
  axis: Axis,
  kerf: number,
  inner: (r: Rect) => GNode,
): GNode {
  const dim = axis === 'vertical' ? rect.w : rect.h;
  if (dim === size) return inner(rect); // exact fit: no cut needed along this axis
  if (axis === 'vertical') {
    const first: Rect = { x: rect.x, y: rect.y, w: size, h: rect.h };
    const second: Rect = { x: rect.x + size + kerf, y: rect.y, w: rect.w - size - kerf, h: rect.h };
    return { t: 'cut', axis, at: size, first: inner(first), second: { t: 'free', rect: second } };
  }
  const first: Rect = { x: rect.x, y: rect.y, w: rect.w, h: size };
  const second: Rect = { x: rect.x, y: rect.y + size + kerf, w: rect.w, h: rect.h - size - kerf };
  return { t: 'cut', axis, at: size, first: inner(first), second: { t: 'free', rect: second } };
}

/**
 * Isolate a pw×ph part at the top-left corner of `rect` using at most two full-width cuts.
 * Returns null when the axis-fit rule is violated.
 */
export function isolatePart(
  rect: Rect,
  pw: number,
  ph: number,
  kerf: number,
  order: CutOrder,
  partId: string,
): GNode | null {
  if (!axisFits(rect.w, pw, kerf) || !axisFits(rect.h, ph, kerf)) return null;
  const leaf = (r: Rect): GNode => ({ t: 'part', partId, rect: r });
  if (order === 'horizontal-first') {
    return isolateAxis(rect, ph, 'horizontal', kerf, (r) => isolateAxis(r, pw, 'vertical', kerf, leaf));
  }
  return isolateAxis(rect, pw, 'vertical', kerf, (r) => isolateAxis(r, ph, 'horizontal', kerf, leaf));
}

export function toTreeNode(n: GNode): TreeNode {
  switch (n.t) {
    case 'part':
      return { type: 'part', partId: n.partId, width: n.rect.w, height: n.rect.h };
    case 'free':
      return { type: 'offcut' };
    case 'cut':
      return { type: 'cut', axis: n.axis, at: n.at, first: toTreeNode(n.first), second: toTreeNode(n.second) };
  }
}

export interface FreeLeaf {
  path: Array<'first' | 'second'>;
  rect: Rect;
}

export function collectFree(n: GNode, path: Array<'first' | 'second'> = [], out: FreeLeaf[] = []): FreeLeaf[] {
  if (n.t === 'free') out.push({ path, rect: n.rect });
  else if (n.t === 'cut') {
    collectFree(n.first, [...path, 'first'], out);
    collectFree(n.second, [...path, 'second'], out);
  }
  return out;
}

export function replaceAt(n: GNode, path: Array<'first' | 'second'>, replacement: GNode): GNode {
  if (path.length === 0) return replacement;
  if (n.t !== 'cut') throw new Error('replaceAt: path leaves tree');
  const [head, ...rest] = path;
  return head === 'first'
    ? { ...n, first: replaceAt(n.first, rest, replacement) }
    : { ...n, second: replaceAt(n.second, rest, replacement) };
}

/** Canonical geometry key of one layout: sorted part placements and sorted offcut rectangles. */
export function layoutGeometryKey(n: GNode): string {
  const parts: string[] = [];
  const free: string[] = [];
  const visit = (m: GNode): void => {
    if (m.t === 'part') parts.push(`P${JSON.stringify(m.partId)}@${m.rect.x},${m.rect.y},${m.rect.w},${m.rect.h}`);
    else if (m.t === 'free') free.push(`O@${m.rect.x},${m.rect.y},${m.rect.w},${m.rect.h}`);
    else {
      visit(m.first);
      visit(m.second);
    }
  };
  visit(n);
  parts.sort();
  free.sort();
  return `${parts.join(';')}|${free.join(';')}`;
}

/** First part rectangle in a generator tree (relative to the tree's root origin). */
export function findPartRect(n: GNode): Rect | null {
  if (n.t === 'part') return n.rect;
  if (n.t === 'cut') return findPartRect(n.first) ?? findPartRect(n.second);
  return null;
}
