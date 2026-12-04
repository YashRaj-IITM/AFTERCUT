import {
  findFuturePlacement,
  placePartInRegion,
  verifyPlan,
  remainingOffcuts,
  type CutPlan,
  type CutProblem,
  type FuturePart,
  type OffcutRecord,
  type StockSheet,
} from '../core';
import type { DecisionResult } from './matrix';
import {
  dimRectCount,
  dimRectContains,
  dimRectToSvg,
  normalizeUnion,
  offcutCapabilityRects,
  partitionLayers,
  type DimRect,
  type SvgRect,
} from './region';

export interface CapabilityOptions {
  /** Whether the hypothetical future part may be rotated 90°. Default true. */
  canRotate?: boolean;
  /** Plotted dimension domain [1..maxWidth] × [1..maxHeight]. Default: large enough for stock and every offcut. */
  domain?: { maxWidth: number; maxHeight: number };
}

export interface CapabilityCell extends DimRect {
  /** Number of integer (width, height) pairs in the cell. */
  count: number;
  /** Offcuts that can each produce every dimension in this cell. Empty = not available from offcuts. */
  offcutIds: string[];
  /** A fresh stock sheet could produce these dimensions. */
  newSheetFeasible: boolean;
  svg: SvgRect;
}

export interface CapabilitySvg {
  viewBox: string;
  width: number;
  height: number;
}

export interface PlanCapability {
  planId: string;
  kerf: number;
  canRotate: boolean;
  domain: { maxWidth: number; maxHeight: number };
  offcuts: OffcutRecord[];
  /** Per-offcut disjoint feasible region. */
  offcutRegions: Array<{ offcutId: string; width: number; height: number; rects: DimRect[]; dimensionCount: number }>;
  /** Disjoint tiling of the whole domain. */
  cells: CapabilityCell[];
  /** Distinct dimensions available from at least one offcut (no double counting). */
  dimensionCount: number;
  svg: CapabilitySvg;
}

const domainRect = (d: { maxWidth: number; maxHeight: number }): DimRect => ({ w0: 1, w1: d.maxWidth, h0: 1, h1: d.maxHeight });

function defaultDomain(stock: StockSheet, offcuts: OffcutRecord[], canRotate: boolean) {
  const ws = [stock.width, ...offcuts.map((o) => o.width)];
  const hs = [stock.height, ...offcuts.map((o) => o.height)];
  if (canRotate) {
    const m = Math.max(...ws, ...hs);
    return { maxWidth: m, maxHeight: m };
  }
  return { maxWidth: Math.max(...ws), maxHeight: Math.max(...hs) };
}

const svgOf = (d: { maxWidth: number; maxHeight: number }): CapabilitySvg => ({
  viewBox: `0 0 ${d.maxWidth} ${d.maxHeight}`,
  width: d.maxWidth,
  height: d.maxHeight,
});

function checkDomain(d: { maxWidth: number; maxHeight: number }) {
  return Number.isInteger(d.maxWidth) && Number.isInteger(d.maxHeight) && d.maxWidth >= 1 && d.maxHeight >= 1;
}

/** Capability map for an explicit offcut list (pure; no plan needed). */
export function offcutCapabilityMap(
  planId: string,
  offcuts: OffcutRecord[],
  stock: StockSheet,
  kerf: number,
  options: CapabilityOptions = {},
): PlanCapability {
  const canRotate = options.canRotate ?? true;
  const domain = options.domain ?? defaultDomain(stock, offcuts, canRotate);
  const D = domainRect(domain);
  const layers = offcuts.map((o) => offcutCapabilityRects(o.width, o.height, kerf, canRotate));
  const stockLayer = offcutCapabilityRects(stock.width, stock.height, kerf, canRotate);
  const parts = partitionLayers([...layers, stockLayer], D);
  const S = offcuts.length;
  const cells: CapabilityCell[] = parts.map((p) => ({
    w0: p.w0,
    w1: p.w1,
    h0: p.h0,
    h1: p.h1,
    count: dimRectCount(p),
    offcutIds: p.labels.filter((l) => l < S).map((l) => offcuts[l]!.id),
    newSheetFeasible: p.labels.includes(S),
    svg: dimRectToSvg(p),
  }));
  return {
    planId,
    kerf,
    canRotate,
    domain,
    offcuts,
    offcutRegions: offcuts.map((o, i) => {
      const rects = normalizeUnion(layers[i]!, D);
      return { offcutId: o.id, width: o.width, height: o.height, rects, dimensionCount: rects.reduce((s, r) => s + dimRectCount(r), 0) };
    }),
    cells,
    dimensionCount: cells.filter((c) => c.offcutIds.length > 0).reduce((s, c) => s + c.count, 0),
    svg: svgOf(domain),
  };
}

function planOffcuts(problem: CutProblem, plan: CutPlan): DecisionResult<OffcutRecord[]> {
  const v = verifyPlan(problem, plan);
  if (!v.ok) return { ok: false, issues: v.issues.map((i) => ({ ...i, message: `Plan "${plan.id}": ${i.message}` })) };
  return { ok: true, value: remainingOffcuts(problem, v) };
}

export function buildPlanCapability(problem: CutProblem, plan: CutPlan, options: CapabilityOptions = {}): DecisionResult<PlanCapability> {
  if (options.domain && !checkDomain(options.domain)) {
    return { ok: false, issues: [{ code: 'DOMAIN', message: 'Domain bounds must be positive integers.' }] };
  }
  const o = planOffcuts(problem, plan);
  return o.ok ? { ok: true, value: offcutCapabilityMap(plan.id, o.value, problem.stock, problem.kerf, options) } : o;
}

export type CapabilityCategory = 'a-only' | 'b-only' | 'shared' | 'unavailable';

export interface ComparisonCell extends DimRect {
  category: CapabilityCategory;
  count: number;
  offcutIdsA: string[];
  offcutIdsB: string[];
  /** For unavailable cells: a new sheet could still produce it (at stock cost). */
  newSheetFeasible: boolean;
  svg: SvgRect;
}

export interface CapabilityComparison {
  planIdA: string;
  planIdB: string;
  kerf: number;
  canRotate: boolean;
  domain: { maxWidth: number; maxHeight: number };
  offcutsA: OffcutRecord[];
  offcutsB: OffcutRecord[];
  /** Disjoint tiling of the whole domain. */
  cells: ComparisonCell[];
  /** Exact dimension counts per category; they sum to maxWidth × maxHeight. */
  counts: Record<CapabilityCategory, number>;
  /** Unavailable dimensions a new sheet can still produce. */
  newSheetOnlyCount: number;
  svg: CapabilitySvg;
}

/** Compare which future single-part dimensions each plan's leftovers can serve. */
export function compareCapabilities(
  problem: CutProblem,
  planA: CutPlan,
  planB: CutPlan,
  options: CapabilityOptions = {},
): DecisionResult<CapabilityComparison> {
  if (options.domain && !checkDomain(options.domain)) {
    return { ok: false, issues: [{ code: 'DOMAIN', message: 'Domain bounds must be positive integers.' }] };
  }
  const a = planOffcuts(problem, planA);
  const b = planOffcuts(problem, planB);
  if (!a.ok || !b.ok) return { ok: false, issues: [...(a.ok ? [] : a.issues), ...(b.ok ? [] : b.issues)] };
  return { ok: true, value: compareOffcutSets(planA.id, a.value, planB.id, b.value, problem.stock, problem.kerf, options) };
}

/** Pure comparison over explicit offcut lists. */
export function compareOffcutSets(
  planIdA: string,
  offcutsA: OffcutRecord[],
  planIdB: string,
  offcutsB: OffcutRecord[],
  stock: StockSheet,
  kerf: number,
  options: CapabilityOptions = {},
): CapabilityComparison {
  const canRotate = options.canRotate ?? true;
  const domain = options.domain ?? defaultDomain(stock, [...offcutsA, ...offcutsB], canRotate);
  const all = [...offcutsA, ...offcutsB];
  const NA = offcutsA.length;
  const NS = all.length;
  const layers = [...all.map((o) => offcutCapabilityRects(o.width, o.height, kerf, canRotate)), offcutCapabilityRects(stock.width, stock.height, kerf, canRotate)];
  const parts = partitionLayers(layers, domainRect(domain));
  const counts: Record<CapabilityCategory, number> = { 'a-only': 0, 'b-only': 0, shared: 0, unavailable: 0 };
  let newSheetOnlyCount = 0;
  const cells: ComparisonCell[] = parts.map((p) => {
    const idsA = p.labels.filter((l) => l < NA).map((l) => all[l]!.id);
    const idsB = p.labels.filter((l) => l >= NA && l < NS).map((l) => all[l]!.id);
    const category: CapabilityCategory =
      idsA.length > 0 && idsB.length > 0 ? 'shared' : idsA.length > 0 ? 'a-only' : idsB.length > 0 ? 'b-only' : 'unavailable';
    const count = dimRectCount(p);
    const newSheetFeasible = p.labels.includes(NS);
    counts[category] += count;
    if (category === 'unavailable' && newSheetFeasible) newSheetOnlyCount += count;
    return { w0: p.w0, w1: p.w1, h0: p.h0, h1: p.h1, category, count, offcutIdsA: idsA, offcutIdsB: idsB, newSheetFeasible, svg: dimRectToSvg(p) };
  });
  return { planIdA, planIdB, kerf, canRotate, domain, offcutsA, offcutsB, cells, counts, newSheetOnlyCount, svg: svgOf(domain) };
}

/** The comparison cell containing a dimension, or null outside the domain. */
export function classifyDimension<T extends DimRect>(cells: T[], width: number, height: number): T | null {
  return cells.find((c) => dimRectContains(c, width, height)) ?? null;
}

export interface FittingOffcut {
  offcutId: string;
  width: number;
  height: number;
  rotated: boolean;
  /** True for the offcut the core engine would actually consume (smallest area, then id). */
  enginePick: boolean;
}

/**
 * Every offcut that can produce `part`, in the engine's preference order (area, then id).
 * Each fit is decided by the engine's own verified placement routine.
 */
export function fittingOffcuts(offcuts: OffcutRecord[], part: FuturePart, stock: StockSheet, kerf: number): FittingOffcut[] {
  const pick = findFuturePlacement(offcuts, part, stock, kerf);
  const pickId = pick.kind === 'existing-offcut' ? pick.offcutId : null;
  return offcuts
    .slice()
    .sort((a, b) => a.width * a.height - b.width * b.height || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .flatMap((o) => {
      const p = placePartInRegion(o.width, o.height, part, kerf);
      return p ? [{ offcutId: o.id, width: o.width, height: o.height, rotated: p.rotated, enginePick: o.id === pickId }] : [];
    });
}
