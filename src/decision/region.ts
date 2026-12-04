/**
 * Exact integer-lattice regions in part-dimension space.
 * A DimRect is the set of integer (width, height) pairs with w0 ≤ w ≤ w1 and h0 ≤ h ≤ h1 (inclusive).
 */
export interface DimRect {
  w0: number;
  w1: number;
  h0: number;
  h1: number;
}

export const dimRectCount = (r: DimRect) => (r.w1 - r.w0 + 1) * (r.h1 - r.h0 + 1);
export const dimRectContains = (r: DimRect, w: number, h: number) => w >= r.w0 && w <= r.w1 && h >= r.h0 && h <= r.h1;
export const regionContains = (rs: DimRect[], w: number, h: number) => rs.some((r) => dimRectContains(r, w, h));

/**
 * Feasible part sizes along one region dimension `d` under the core axis-fit rule:
 * exact fit (p = d, no cut) or a cut leaving at least 1 mm after the kerf (1 ≤ p ≤ d − kerf − 1).
 */
export function axisFeasibleIntervals(d: number, kerf: number): Array<[number, number]> {
  const hi = d - kerf - 1;
  if (hi < 1) return [[d, d]];
  if (hi >= d - 1) return [[1, d]]; // kerf 0: the two pieces touch
  return [
    [1, hi],
    [d, d],
  ];
}

/** Dimensions (part width, part height) one w×h offcut can produce as a single part. May overlap. */
export function offcutCapabilityRects(w: number, h: number, kerf: number, canRotate: boolean): DimRect[] {
  const out: DimRect[] = [];
  const W = axisFeasibleIntervals(w, kerf);
  const H = axisFeasibleIntervals(h, kerf);
  for (const [w0, w1] of W) for (const [h0, h1] of H) out.push({ w0, w1, h0, h1 });
  if (canRotate) for (const [w0, w1] of H) for (const [h0, h1] of W) out.push({ w0, w1, h0, h1 });
  return out;
}

export interface LabeledRect extends DimRect {
  /** Indices of the layers containing every point of this rectangle, ascending. */
  labels: number[];
}

function clip(r: DimRect, d: DimRect): DimRect | null {
  const c = { w0: Math.max(r.w0, d.w0), w1: Math.min(r.w1, d.w1), h0: Math.max(r.h0, d.h0), h1: Math.min(r.h1, d.h1) };
  return c.w0 <= c.w1 && c.h0 <= c.h1 ? c : null;
}

/**
 * Exact arrangement of several (possibly self-overlapping) layers inside `domain`.
 * Returns disjoint rectangles that tile the domain, each labelled with the layers covering it.
 * Coordinate compression + run merging: no point is counted twice.
 */
export function partitionLayers(layers: DimRect[][], domain: DimRect): LabeledRect[] {
  const clipped = layers.map((l) => l.map((r) => clip(r, domain)).filter((r): r is DimRect => r !== null));
  const xs = new Set<number>([domain.w0, domain.w1 + 1]);
  const ys = new Set<number>([domain.h0, domain.h1 + 1]);
  for (const l of clipped)
    for (const r of l) {
      xs.add(r.w0).add(r.w1 + 1);
      ys.add(r.h0).add(r.h1 + 1);
    }
  const X = [...xs].sort((a, b) => a - b);
  const Y = [...ys].sort((a, b) => a - b);
  const yIndex = new Map(Y.map((y, i) => [y, i]));

  const done: LabeledRect[] = [];
  let active = new Map<string, LabeledRect>();
  for (let i = 0; i + 1 < X.length; i++) {
    const x0 = X[i]!;
    const x1 = X[i + 1]! - 1;
    const cellLabels: number[][] = Array.from({ length: Y.length - 1 }, () => []);
    clipped.forEach((l, li) => {
      for (const r of l) {
        if (r.w0 > x0 || r.w1 < x1) continue;
        const a = yIndex.get(r.h0)!;
        const b = yIndex.get(r.h1 + 1)!;
        for (let j = a; j < b; j++) {
          const c = cellLabels[j]!;
          if (c[c.length - 1] !== li) c.push(li);
        }
      }
    });
    const next = new Map<string, LabeledRect>();
    let j = 0;
    while (j < Y.length - 1) {
      const key = cellLabels[j]!.join(',');
      let k = j + 1;
      while (k < Y.length - 1 && cellLabels[k]!.join(',') === key) k++;
      const h0 = Y[j]!;
      const h1 = Y[k]! - 1;
      const runKey = `${h0}:${h1}:${key}`;
      const prev = active.get(runKey);
      if (prev && prev.w1 + 1 === x0) {
        prev.w1 = x1;
        next.set(runKey, prev);
        active.delete(runKey);
      } else next.set(runKey, { w0: x0, w1: x1, h0, h1, labels: [...cellLabels[j]!] });
      j = k;
    }
    done.push(...active.values());
    active = next;
  }
  done.push(...active.values());
  return done.sort((a, b) => a.h0 - b.h0 || a.w0 - b.w0);
}

/** Disjoint normalisation of a union of rectangles. */
export function normalizeUnion(rects: DimRect[], domain: DimRect): DimRect[] {
  return partitionLayers([rects], domain)
    .filter((c) => c.labels.length > 0)
    .map(({ w0, w1, h0, h1 }) => ({ w0, w1, h0, h1 }));
}

export function unionCount(rects: DimRect[], domain: DimRect): number {
  return normalizeUnion(rects, domain).reduce((s, r) => s + dimRectCount(r), 0);
}

export interface SvgRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Lattice point (w, h) is drawn as the unit square [w−1, w] × [h−1, h]; y grows downward like the geometry. */
export const dimRectToSvg = (r: DimRect): SvgRect => ({ x: r.w0 - 1, y: r.h0 - 1, width: r.w1 - r.w0 + 1, height: r.h1 - r.h0 + 1 });
