import { partFitsRegion, rectArea } from './geometry';
import {
  collectFree,
  isolatePart,
  layoutGeometryKey,
  replaceAt,
  toTreeNode,
  type FreeLeaf,
  type GNode,
} from './guillotine';
import type { CutOrder, CutPlan, CutProblem, Rect, SheetLayout, SheetSource } from './types';
import { validateProblem } from './verifier';

export type SearchLimit = 'maxSheets' | 'beam' | 'children' | 'time' | 'maxPartInstances';

export interface GenerationProgress {
  level: number;
  levels: number;
  states: number;
}

export interface GeneratorOptions {
  /** Max states kept per search level. Default 2000. */
  beamWidth?: number;
  /** Max new sheets a plan may open. Default 4. */
  maxSheets?: number;
  /** Refuse problems with more part instances than this. Default 16. */
  maxPartInstances?: number;
  /** Hard cap on child states built per level (deterministic). Default 50000. */
  maxChildrenPerLevel?: number;
  /**
   * Optional wall-clock budget. When exceeded the search continues with a narrow beam so that it still
   * finishes. Results then depend on machine speed, so leave unset when exact reproducibility matters.
   */
  timeBudgetMs?: number;
  onProgress?: (p: GenerationProgress) => void;
}

export interface GeneratedCandidate {
  /** Canonical geometry key (also the dedupe key). */
  key: string;
  plan: CutPlan;
}

export type GenerationStatus = 'ok' | 'infeasible' | 'search-limit' | 'invalid-input';

export interface GenerationResult {
  candidates: GeneratedCandidate[];
  /**
   * ok: candidates found. infeasible: the part set cannot be cut under the supported model.
   * search-limit: no candidate found, but a configured limit cut the search short (see limitHit).
   * invalid-input: the problem failed validation.
   */
  status: GenerationStatus;
  /** First search limit that was reached, or null. Can be set even when status is "ok". */
  limitHit: SearchLimit | null;
  limitsHit: SearchLimit[];
  /** True when beam width, child cap or time budget discarded states: the search is then not exhaustive. */
  truncated: boolean;
  statesExpanded: number;
  errors: string[];
}

interface GLayout {
  sheetId: string;
  source: SheetSource;
  width: number;
  height: number;
  root: GNode;
  touched: boolean;
  /** Cached canonical geometry key of `root`. */
  geomKey: string;
  /** Untouched inventory offcut that a new stock sheet could not replace. */
  irreplaceable: boolean;
}

interface State {
  layouts: GLayout[];
  remaining: number[];
  newSheets: number;
  key: string;
}

const ORDERS: CutOrder[] = ['horizontal-first', 'vertical-first'];
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function stateKey(layouts: GLayout[]): string {
  return layouts
    .filter((l) => l.touched)
    .map((l) => `${l.source.kind === 'inventory' ? `I${JSON.stringify(l.source.offcutId)}` : 'N'}#${l.geomKey}`)
    .sort()
    .join('||');
}

/** Largest free rectangle (by area then dims) as a coarse shape signature for diversity. */
function shapeSignature(s: State): string {
  let best: Rect | null = null;
  let count = 0;
  for (const l of s.layouts) {
    for (const f of collectFree(l.root)) {
      count += 1;
      if (!best || rectArea(f.rect) > rectArea(best) || (rectArea(f.rect) === rectArea(best) && f.rect.w > best.w)) best = f.rect;
    }
  }
  return best ? `${best.w}x${best.h}/${count}` : '0';
}

/** Round-robin over shape buckets so that area never decides survival. */
function selectDiverse(states: State[], width: number): State[] {
  const buckets = new Map<string, State[]>();
  for (const s of states) {
    const sig = shapeSignature(s);
    const b = buckets.get(sig);
    if (b) b.push(s);
    else buckets.set(sig, [s]);
  }
  const names = [...buckets.keys()].sort();
  for (const n of names) buckets.get(n)!.sort((a, b) => cmp(a.key, b.key));
  const out: State[] = [];
  for (let round = 0; out.length < width; round++) {
    let any = false;
    for (const n of names) {
      const s = buckets.get(n)![round];
      if (s) {
        any = true;
        out.push(s);
        if (out.length >= width) break;
      }
    }
    if (!any) break;
  }
  return out;
}

interface Target {
  layoutIndex: number;
  path: FreeLeaf['path'];
  rect: Rect;
  w: number;
  h: number;
  state?: State;
}

type Orientation = { w: number; h: number; rotated: boolean };

function collectTargets(
  state: State,
  free: FreeLeaf[][],
  opts: Orientation[],
  kerf: number,
  irreplaceable: boolean,
): Target[] {
  const out: Target[] = [];
  state.layouts.forEach((l, layoutIndex) => {
    if ((l.irreplaceable && !l.touched) !== irreplaceable) return;
    for (const leaf of free[layoutIndex] ?? []) {
      for (const o of opts) {
        if (partFitsRegion(leaf.rect.w, leaf.rect.h, o.w, o.h, kerf)) {
          out.push({ layoutIndex, path: leaf.path, rect: leaf.rect, w: o.w, h: o.h });
        }
      }
    }
  });
  return out;
}

function emptyResult(status: GenerationStatus, errors: string[], limit: SearchLimit | null = null): GenerationResult {
  return { candidates: [], status, limitHit: limit, limitsHit: limit ? [limit] : [], truncated: false, statesExpanded: 0, errors };
}

export function generatePlans(problem: CutProblem, options: GeneratorOptions = {}): GenerationResult {
  let beamWidth = options.beamWidth ?? 2000;
  let maxChildren = options.maxChildrenPerLevel ?? 50000;
  const maxSheets = options.maxSheets ?? 4;
  const maxInstances = options.maxPartInstances ?? 16;

  const issues = validateProblem(problem);
  if (issues.length > 0) return emptyResult('invalid-input', issues.map((i) => i.message));
  if (problem.parts.length === 0) return emptyResult('invalid-input', ['No parts to cut.']);

  const { stock, kerf, parts } = problem;
  const total = parts.reduce((s, p) => s + p.quantity, 0);
  if (total > maxInstances) {
    return emptyResult('search-limit', [`Too many part instances (${total} > ${maxInstances}).`], 'maxPartInstances');
  }

  const orientations: Orientation[][] = parts.map((p) => {
    const o: Orientation[] = [{ w: p.width, h: p.height, rotated: false }];
    if (p.canRotate && p.width !== p.height) o.push({ w: p.height, h: p.width, rotated: true });
    return o;
  });

  for (let i = 0; i < parts.length; i++) {
    const ok = orientations[i]!.some((o) => partFitsRegion(stock.width, stock.height, o.w, o.h, kerf));
    if (!ok) {
      return emptyResult('infeasible', [
        `Part "${parts[i]!.id}" (${parts[i]!.width}×${parts[i]!.height}) cannot be placed on an empty ${stock.width}×${stock.height} sheet with kerf ${kerf}.`,
      ]);
    }
  }

  const limits: SearchLimit[] = [];
  const hit = (l: SearchLimit) => {
    if (!limits.includes(l)) limits.push(l);
  };

  // Inventory offcuts start as untouched free leaves.
  const fitsStock = (w: number, h: number) =>
    (w <= stock.width && h <= stock.height) || (w <= stock.height && h <= stock.width);
  const initialLayouts: GLayout[] = (problem.inventory ?? []).map((o, i) => {
    const root: GNode = { t: 'free', rect: { x: 0, y: 0, w: o.width, h: o.height } };
    return {
      sheetId: `inv-${i + 1}`,
      source: { kind: 'inventory', offcutId: o.id },
      width: o.width,
      height: o.height,
      root,
      touched: false,
      geomKey: layoutGeometryKey(root),
      irreplaceable: !fitsStock(o.width, o.height),
    };
  });
  const initial: State = { layouts: initialLayouts, remaining: parts.map((p) => p.quantity), newSheets: 0, key: '' };

  const started = Date.now();
  let timedOut = false;
  let level: State[] = [initial];
  let expanded = 0;

  for (let depth = 0; depth < total; depth++) {
    const next = new Map<string, State>();
    let childCapReached = false;
    stateLoop: for (const state of level) {
      if (!timedOut && options.timeBudgetMs !== undefined && Date.now() - started > options.timeBudgetMs) {
        timedOut = true;
        hit('time');
        beamWidth = Math.min(beamWidth, 25);
        maxChildren = Math.min(maxChildren, 2000);
      }
      expanded += 1;
      const free = state.layouts.map((l) => collectFree(l.root)); // once per state
      for (let t = 0; t < parts.length; t++) {
        if (state.remaining[t]! <= 0) continue;
        const opts = orientations[t]!;
        const targets = collectTargets(state, free, opts, kerf, false);
        const irr = collectTargets(state, free, opts, kerf, true);
        if (targets.length === 0) {
          if (state.newSheets >= maxSheets) {
            hit('maxSheets');
          } else {
            // No ordinary free leaf accepts this part type: open a new sheet.
            const root: GNode = { t: 'free', rect: { x: 0, y: 0, w: stock.width, h: stock.height } };
            const sheet: GLayout = {
              sheetId: `sheet-${state.newSheets + 1}`,
              source: { kind: 'new-stock' },
              width: stock.width,
              height: stock.height,
              root,
              touched: false,
              geomKey: layoutGeometryKey(root),
              irreplaceable: false,
            };
            const opened: State = { ...state, layouts: [...state.layouts, sheet], newSheets: state.newSheets + 1 };
            const openedFree = [...free, collectFree(root)];
            targets.push(...collectTargets(opened, openedFree, opts, kerf, false).map((x) => ({ ...x, state: opened })));
          }
        }
        // Irreplaceable inventory is an additional option, never forced, so plans that leave it whole survive.
        targets.push(...irr);
        for (const target of targets) {
          const base = target.state ?? state;
          for (const order of ORDERS) {
            const sub = isolatePart(target.rect, target.w, target.h, kerf, order, parts[t]!.id);
            if (!sub) continue;
            const layouts = base.layouts.map((l, i) => {
              if (i !== target.layoutIndex) return l;
              const root = replaceAt(l.root, target.path, sub);
              return { ...l, root, touched: true, geomKey: layoutGeometryKey(root) };
            });
            const remaining = base.remaining.slice();
            remaining[t] = remaining[t]! - 1;
            const key = stateKey(layouts);
            if (!next.has(key)) {
              if (next.size >= maxChildren) {
                childCapReached = true;
                continue;
              }
              next.set(key, { layouts, remaining, newSheets: base.newSheets, key });
            }
          }
        }
        if (childCapReached && next.size >= maxChildren) {
          hit('children');
          break stateLoop;
        }
      }
    }
    let states = [...next.values()].sort((a, b) => cmp(a.key, b.key));
    if (states.length > beamWidth) {
      hit('beam');
      states = selectDiverse(states, beamWidth);
    }
    level = states;
    options.onProgress?.({ level: depth + 1, levels: total, states: level.length });
    if (level.length === 0) break;
  }

  const finals = level.filter((s) => s.remaining.every((r) => r === 0));
  finals.sort((a, b) => cmp(a.key, b.key));
  const candidates: GeneratedCandidate[] = finals.map((s, i) => ({
    key: s.key,
    plan: {
      id: `plan-${i + 1}`,
      kerf,
      layouts: s.layouts
        .filter((l) => l.touched)
        .map<SheetLayout>((l) => ({
          sheetId: l.sheetId,
          source: l.source,
          width: l.width,
          height: l.height,
          tree: toTreeNode(l.root),
        })),
    },
  }));
  const truncated = limits.some((l) => l === 'beam' || l === 'children' || l === 'time');
  let status: GenerationStatus = 'ok';
  const errors: string[] = [];
  if (candidates.length === 0) {
    if (limits.length > 0) {
      status = 'search-limit';
      errors.push(`No plan found before a search limit was reached (${limits.join(', ')}). Raising the limit may find plans.`);
    } else {
      status = 'infeasible';
      errors.push('No plan can place every part under the supported model.');
    }
  }
  return { candidates, status, limitHit: limits[0] ?? null, limitsHit: limits, truncated, statesExpanded: expanded, errors };
}

/** Descriptive label: axis of the first cut on the first layout, or "none". */
export function firstCutAxis(plan: CutPlan): 'horizontal' | 'vertical' | 'none' {
  const t = plan.layouts[0]?.tree;
  return t && t.type === 'cut' ? t.axis : 'none';
}
