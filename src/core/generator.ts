import { partFitsRegion, rectArea } from './geometry';
import {
  collectFree,
  isolatePart,
  layoutGeometryKey,
  replaceAt,
  toTreeNode,
  type GNode,
} from './guillotine';
import type { CutOrder, CutPlan, CutProblem, Rect, SheetLayout, SheetSource } from './types';
import { validateProblem } from './verifier';

export interface GeneratorOptions {
  /** Max states kept per search level. Default 2000. */
  beamWidth?: number;
  /** Max new sheets a plan may open. Default 4. */
  maxSheets?: number;
  /** Refuse problems with more part instances than this. Default 16. */
  maxPartInstances?: number;
}

export interface GeneratedCandidate {
  /** Canonical geometry key (also the dedupe key). */
  key: string;
  plan: CutPlan;
}

export interface GenerationResult {
  candidates: GeneratedCandidate[];
  /** True when beam width discarded states at any level: the search is then not exhaustive. */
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
}

interface State {
  layouts: GLayout[];
  remaining: number[];
  newSheets: number;
  key: string;
}

const ORDERS: CutOrder[] = ['horizontal-first', 'vertical-first'];

function stateKey(layouts: GLayout[]): string {
  return layouts
    .filter((l) => l.touched)
    .map((l) => `${l.source.kind === 'inventory' ? `I:${l.source.offcutId}` : 'N'}#${layoutGeometryKey(l.root)}`)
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
  for (const n of names) buckets.get(n)!.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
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

export function generatePlans(problem: CutProblem, options: GeneratorOptions = {}): GenerationResult {
  const beamWidth = options.beamWidth ?? 2000;
  const maxSheets = options.maxSheets ?? 4;
  const maxInstances = options.maxPartInstances ?? 16;
  const fail = (msg: string[]): GenerationResult => ({ candidates: [], truncated: false, statesExpanded: 0, errors: msg });

  const issues = validateProblem(problem);
  if (issues.length > 0) return fail(issues.map((i) => i.message));
  if (problem.parts.length === 0) return fail(['No parts to cut.']);

  const { stock, kerf, parts } = problem;
  const total = parts.reduce((s, p) => s + p.quantity, 0);
  if (total > maxInstances) return fail([`Too many part instances (${total} > ${maxInstances}).`]);

  const orientations = parts.map((p) => {
    const o: Array<{ w: number; h: number; rotated: boolean }> = [{ w: p.width, h: p.height, rotated: false }];
    if (p.canRotate && p.width !== p.height) o.push({ w: p.height, h: p.width, rotated: true });
    return o;
  });

  for (let i = 0; i < parts.length; i++) {
    const ok = orientations[i]!.some((o) => partFitsRegion(stock.width, stock.height, o.w, o.h, kerf));
    if (!ok) {
      return fail([
        `Part "${parts[i]!.id}" (${parts[i]!.width}×${parts[i]!.height}) cannot be placed on an empty ${stock.width}×${stock.height} sheet with kerf ${kerf}.`,
      ]);
    }
  }

  // Inventory offcuts start as untouched free leaves.
  const initialLayouts: GLayout[] = (problem.inventory ?? []).map((o) => ({
    sheetId: `inv-${o.id}`,
    source: { kind: 'inventory', offcutId: o.id },
    width: o.width,
    height: o.height,
    root: { t: 'free', rect: { x: 0, y: 0, w: o.width, h: o.height } },
    touched: false,
  }));
  const initial: State = {
    layouts: initialLayouts,
    remaining: parts.map((p) => p.quantity),
    newSheets: 0,
    key: '',
  };

  let level: State[] = [initial];
  let truncated = false;
  let expanded = 0;

  for (let depth = 0; depth < total; depth++) {
    const next = new Map<string, State>();
    for (const state of level) {
      expanded += 1;
      for (let t = 0; t < parts.length; t++) {
        if (state.remaining[t]! <= 0) continue;
        const opts = orientations[t]!;
        const targets = collectTargets(state, opts, kerf);
        if (targets.length === 0) {
          if (state.newSheets >= maxSheets) continue;
          // No existing free leaf accepts this part type: open a new sheet.
          const sheet: GLayout = {
            sheetId: `sheet-${state.newSheets + 1}`,
            source: { kind: 'new-stock' },
            width: stock.width,
            height: stock.height,
            root: { t: 'free', rect: { x: 0, y: 0, w: stock.width, h: stock.height } },
            touched: false,
          };
          const opened: State = { ...state, layouts: [...state.layouts, sheet], newSheets: state.newSheets + 1 };
          targets.push(...collectTargets(opened, opts, kerf).map((x) => ({ ...x, state: opened })));
        }
        for (const target of targets) {
          const base = target.state ?? state;
          for (const order of ORDERS) {
            const sub = isolatePart(target.rect, target.w, target.h, kerf, order, parts[t]!.id);
            if (!sub) continue;
            const layouts = base.layouts.map((l, i) =>
              i === target.layoutIndex ? { ...l, root: replaceAt(l.root, target.path, sub), touched: true } : l,
            );
            const remaining = base.remaining.slice();
            remaining[t] = remaining[t]! - 1;
            const key = stateKey(layouts);
            if (!next.has(key)) next.set(key, { layouts, remaining, newSheets: base.newSheets, key });
          }
        }
      }
    }
    let states = [...next.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    if (states.length > beamWidth) {
      truncated = true;
      states = selectDiverse(states, beamWidth);
    }
    level = states;
    if (level.length === 0) break;
  }

  const finals = level.filter((s) => s.remaining.every((r) => r === 0));
  finals.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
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
  return {
    candidates,
    truncated,
    statesExpanded: expanded,
    errors: candidates.length === 0 ? ['No plan could place every part under the supported model.'] : [],
  };
}

interface Target {
  layoutIndex: number;
  path: Array<'first' | 'second'>;
  rect: Rect;
  w: number;
  h: number;
  state?: State;
}

function collectTargets(
  state: State,
  opts: Array<{ w: number; h: number; rotated: boolean }>,
  kerf: number,
): Target[] {
  const out: Target[] = [];
  state.layouts.forEach((l, layoutIndex) => {
    for (const leaf of collectFree(l.root)) {
      for (const o of opts) {
        if (partFitsRegion(leaf.rect.w, leaf.rect.h, o.w, o.h, kerf)) {
          out.push({ layoutIndex, path: leaf.path, rect: leaf.rect, w: o.w, h: o.h });
        }
      }
    }
  });
  return out;
}

/** Descriptive label: axis of the first cut on the first layout, or "none". */
export function firstCutAxis(plan: CutPlan): 'horizontal' | 'vertical' | 'none' {
  const t = plan.layouts[0]?.tree;
  return t && t.type === 'cut' ? t.axis : 'none';
}
