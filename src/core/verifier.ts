/**
 * Independent plan verifier.
 *
 * Imports ONLY types. It deliberately re-implements its own integer checks and
 * overlap tests so that a defect in geometry.ts / guillotine.ts / generator.ts
 * cannot silently validate itself.
 */
import type {
  CutPlan,
  CutProblem,
  PlacedOffcut,
  PlacedPart,
  Rect,
  SheetLayout,
  TreeNode,
  VerificationIssue,
  VerificationResult,
} from './types';
import { MAX_COST_MINOR, MAX_DIMENSION_MM, MAX_QUANTITY } from './limits';

const SHEET_ID_PATTERN = /^[A-Za-z0-9_.-]+$/;

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const isPos = (n: unknown): n is number => isInt(n) && n >= 1;
const isDim = (n: unknown): n is number => isInt(n) && n >= 1 && n <= MAX_DIMENSION_MM;
const isNonNeg = (n: unknown): n is number => isInt(n) && n >= 0;

export function validateProblem(problem: CutProblem): VerificationIssue[] {
  const issues: VerificationIssue[] = [];
  const add = (code: string, message: string, path: string) => issues.push({ code, message, path });

  if (!problem || typeof problem !== 'object') {
    return [{ code: 'INPUT_MISSING', message: 'Problem is missing.' }];
  }
  const { stock, parts, kerf, inventory } = problem;
  if (!stock) add('STOCK_MISSING', 'Stock sheet is missing.', 'stock');
  else {
    if (!isDim(stock.width)) add('STOCK_WIDTH', `Stock width must be an integer mm in [1, ${MAX_DIMENSION_MM}], got ${String(stock.width)}.`, 'stock.width');
    if (!isDim(stock.height)) add('STOCK_HEIGHT', `Stock height must be an integer mm in [1, ${MAX_DIMENSION_MM}], got ${String(stock.height)}.`, 'stock.height');
    if (!isNonNeg(stock.costMinor) || stock.costMinor > MAX_COST_MINOR) add('STOCK_COST', `Stock cost must be a integer in minor units in [0, ${MAX_COST_MINOR}], got ${String(stock.costMinor)}.`, 'stock.costMinor');
  }
  if (!isNonNeg(kerf) || kerf > MAX_DIMENSION_MM) add('KERF', `Kerf must be an integer mm in [0, ${MAX_DIMENSION_MM}], got ${String(kerf)}.`, 'kerf');

  if (!Array.isArray(parts)) add('PARTS_MISSING', 'Parts must be an array.', 'parts');
  else {
    const seen = new Set<string>();
    parts.forEach((p, i) => {
      const path = `parts[${i}]`;
      if (!p || typeof p.id !== 'string' || p.id === '') add('PART_ID', 'Part id must be a non-empty string.', `${path}.id`);
      else if (seen.has(p.id)) add('PART_ID_DUPLICATE', `Duplicate part id "${p.id}".`, `${path}.id`);
      else seen.add(p.id);
      if (!p) return;
      if (!isDim(p.width)) add('PART_WIDTH', `Part "${p.id}" width must be an integer mm in [1, ${MAX_DIMENSION_MM}], got ${String(p.width)}.`, `${path}.width`);
      if (!isDim(p.height)) add('PART_HEIGHT', `Part "${p.id}" height must be an integer mm in [1, ${MAX_DIMENSION_MM}], got ${String(p.height)}.`, `${path}.height`);
      if (!isPos(p.quantity) || p.quantity > MAX_QUANTITY) add('PART_QUANTITY', `Part "${p.id}" quantity must be an integer in [1, ${MAX_QUANTITY}], got ${String(p.quantity)}.`, `${path}.quantity`);
      if (typeof p.canRotate !== 'boolean') add('PART_ROTATE', `Part "${p.id}" canRotate must be boolean.`, `${path}.canRotate`);
    });
  }

  if (inventory !== undefined) {
    if (!Array.isArray(inventory)) add('INVENTORY_TYPE', 'Inventory must be an array.', 'inventory');
    else {
      const seen = new Set<string>();
      inventory.forEach((o, i) => {
        const path = `inventory[${i}]`;
        if (!o || typeof o.id !== 'string' || o.id === '') add('OFFCUT_ID', 'Offcut id must be a non-empty string.', `${path}.id`);
        else if (seen.has(o.id)) add('OFFCUT_ID_DUPLICATE', `Duplicate offcut id "${o.id}".`, `${path}.id`);
        else seen.add(o.id);
        if (!o) return;
        if (!isDim(o.width) || !isDim(o.height)) add('OFFCUT_DIMENSIONS', `Offcut "${o.id}" dimensions must be integers mm in [1, ${MAX_DIMENSION_MM}].`, path);
      });
    }
  }
  return issues;
}

interface Collected {
  parts: PlacedPart[];
  offcuts: PlacedOffcut[];
  kerfs: Rect[];
}

type PartInfo = { width: number; height: number; canRotate: boolean };

export function verifyPlan(problem: CutProblem, plan: CutPlan): VerificationResult {
  const issues: VerificationIssue[] = validateProblem(problem);
  if (issues.length > 0) return { ok: false, issues };

  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.layouts)) {
    return { ok: false, issues: [{ code: 'PLAN_MALFORMED', message: 'Plan must contain a layouts array.' }] };
  }
  if (plan.kerf !== problem.kerf) {
    issues.push({ code: 'KERF_MISMATCH', message: `Plan kerf ${String(plan.kerf)} differs from problem kerf ${problem.kerf}.`, path: 'kerf' });
  }
  if (plan.layouts.length === 0) {
    issues.push({ code: 'PLAN_EMPTY', message: 'Plan has no sheet layouts.', path: 'layouts' });
  }

  const partInfo = new Map<string, PartInfo>();
  for (const p of problem.parts) partInfo.set(p.id, { width: p.width, height: p.height, canRotate: p.canRotate });
  const inventory = new Map((problem.inventory ?? []).map((o) => [o.id, o]));

  const placedParts: PlacedPart[] = [];
  const placedOffcuts: PlacedOffcut[] = [];
  const kerfStrips: Array<{ sheetId: string; rect: Rect }> = [];
  const sheetIds = new Set<string>();
  const inventoryUsed: string[] = [];
  let newSheets = 0;
  let totalArea = 0;
  let partArea = 0;
  let kerfArea = 0;
  let remainingArea = 0;

  plan.layouts.forEach((layout: SheetLayout, li) => {
    const lp = `layouts[${li}]`;
    if (!layout || typeof layout.sheetId !== 'string' || layout.sheetId === '') {
      issues.push({ code: 'SHEET_ID', message: 'Layout sheetId must be a non-empty string.', path: lp });
      return;
    }
    if (sheetIds.has(layout.sheetId)) {
      issues.push({ code: 'SHEET_ID_DUPLICATE', message: `Duplicate sheetId "${layout.sheetId}".`, path: lp });
      return;
    }
    if (!SHEET_ID_PATTERN.test(layout.sheetId)) {
      issues.push({ code: 'SHEET_ID', message: `Sheet id "${layout.sheetId}" may only contain letters, digits, "_", "." and "-".`, path: lp });
      return;
    }
    sheetIds.add(layout.sheetId);

    if (!isPos(layout.width) || !isPos(layout.height)) {
      issues.push({ code: 'SHEET_DIMENSIONS', message: `Sheet "${layout.sheetId}" dimensions must be positive integers.`, path: lp });
      return;
    }
    const src = layout.source;
    if (!src || (src.kind !== 'new-stock' && src.kind !== 'inventory')) {
      issues.push({ code: 'SOURCE_INVALID', message: `Sheet "${layout.sheetId}" has an unknown source.`, path: `${lp}.source` });
      return;
    }
    if (src.kind === 'new-stock') {
      newSheets += 1;
      if (layout.width !== problem.stock.width || layout.height !== problem.stock.height) {
        issues.push({
          code: 'STOCK_BOUNDS',
          message: `Sheet "${layout.sheetId}" is ${layout.width}×${layout.height} but stock is ${problem.stock.width}×${problem.stock.height}.`,
          path: lp,
        });
        return;
      }
    } else {
      const rec = inventory.get(src.offcutId);
      if (!rec) {
        issues.push({ code: 'INVENTORY_UNKNOWN', message: `Sheet "${layout.sheetId}" uses unknown inventory offcut "${src.offcutId}".`, path: `${lp}.source` });
        return;
      }
      if (inventoryUsed.includes(src.offcutId)) {
        issues.push({ code: 'INVENTORY_DOUBLE_USE', message: `Inventory offcut "${src.offcutId}" is consumed more than once.`, path: `${lp}.source` });
        return;
      }
      inventoryUsed.push(src.offcutId);
      if (layout.width !== rec.width || layout.height !== rec.height) {
        issues.push({
          code: 'STOCK_BOUNDS',
          message: `Sheet "${layout.sheetId}" is ${layout.width}×${layout.height} but offcut "${rec.id}" is ${rec.width}×${rec.height}.`,
          path: lp,
        });
        return;
      }
    }

    const sheetRect: Rect = { x: 0, y: 0, w: layout.width, h: layout.height };
    const collected: Collected = { parts: [], offcuts: [], kerfs: [] };
    const before = issues.length;
    walk(layout.tree, sheetRect, problem.kerf, layout.sheetId, partInfo, collected, issues, `${lp}.tree`);
    if (issues.length > before) return; // geometry broken; skip further checks for this sheet

    // Independent consistency checks over reconstructed rectangles.
    const all: Array<{ kind: string; rect: Rect }> = [
      ...collected.parts.map((p) => ({ kind: `part ${p.partId}`, rect: p.rect })),
      ...collected.offcuts.map((o) => ({ kind: `offcut ${o.id}`, rect: o.rect })),
      ...collected.kerfs.map((r) => ({ kind: 'kerf', rect: r })),
    ];
    let sum = 0;
    for (const a of all) {
      const r = a.rect;
      if (r.w < 1 || r.h < 1) {
        issues.push({ code: 'NON_POSITIVE_REGION', message: `${a.kind} on "${layout.sheetId}" has non-positive size.`, path: lp });
      }
      if (r.x < 0 || r.y < 0 || r.x + r.w > layout.width || r.y + r.h > layout.height) {
        issues.push({ code: 'OUT_OF_BOUNDS', message: `${a.kind} on "${layout.sheetId}" lies outside the sheet.`, path: lp });
      }
      sum += r.w * r.h;
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!.rect;
        const b = all[j]!.rect;
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
          issues.push({ code: 'OVERLAP', message: `${all[i]!.kind} overlaps ${all[j]!.kind} on "${layout.sheetId}".`, path: lp });
        }
      }
    }
    const sheetArea = layout.width * layout.height;
    if (sum !== sheetArea) {
      issues.push({ code: 'AREA_NOT_CONSERVED', message: `Regions on "${layout.sheetId}" sum to ${sum} mm² but the sheet is ${sheetArea} mm².`, path: lp });
    }

    totalArea += sheetArea;
    for (const p of collected.parts) partArea += p.rect.w * p.rect.h;
    for (const o of collected.offcuts) remainingArea += o.rect.w * o.rect.h;
    for (const k of collected.kerfs) kerfArea += k.w * k.h;
    placedParts.push(...collected.parts);
    placedOffcuts.push(...collected.offcuts);
    for (const k of collected.kerfs) kerfStrips.push({ sheetId: layout.sheetId, rect: k });
  });

  // Exact quantities.
  const counts = new Map<string, number>();
  for (const p of placedParts) counts.set(p.partId, (counts.get(p.partId) ?? 0) + 1);
  for (const spec of problem.parts) {
    const got = counts.get(spec.id) ?? 0;
    if (got !== spec.quantity) {
      issues.push({ code: 'QUANTITY_MISMATCH', message: `Part "${spec.id}" requires exactly ${spec.quantity} but plan places ${got}.`, path: 'layouts' });
    }
  }

  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    metrics: {
      totalAreaMm2: totalArea,
      partAreaMm2: partArea,
      kerfAreaMm2: kerfArea,
      remainingAreaMm2: remainingArea,
      newSheetsUsed: newSheets,
      inventoryOffcutsUsed: inventoryUsed,
    },
    parts: placedParts,
    offcuts: placedOffcuts,
    kerfStrips,
  };
}

function walk(
  node: TreeNode,
  region: Rect,
  kerf: number,
  sheetId: string,
  partInfo: Map<string, PartInfo>,
  out: Collected,
  issues: VerificationIssue[],
  path: string,
): void {
  if (!node || typeof node !== 'object') {
    issues.push({ code: 'NODE_MALFORMED', message: `Missing or malformed tree node at ${path}.`, path });
    return;
  }
  switch (node.type) {
    case 'offcut': {
      out.offcuts.push({ id: `${sheetId}/o${out.offcuts.length}`, sheetId, rect: region });
      return;
    }
    case 'part': {
      const info = partInfo.get(node.partId);
      if (!info) {
        issues.push({ code: 'PART_UNKNOWN', message: `Unknown part "${String(node.partId)}" at ${path}.`, path });
        return;
      }
      if (node.width !== region.w || node.height !== region.h) {
        issues.push({
          code: 'PART_REGION_MISMATCH',
          message: `Part "${node.partId}" declared ${node.width}×${node.height} but its region is ${region.w}×${region.h} (a part must fill its region exactly).`,
          path,
        });
        return;
      }
      const same = node.width === info.width && node.height === info.height;
      const swapped = node.width === info.height && node.height === info.width;
      if (!same && !swapped) {
        issues.push({
          code: 'PART_DIMENSIONS',
          message: `Part "${node.partId}" is ${info.width}×${info.height} but placed as ${node.width}×${node.height}.`,
          path,
        });
        return;
      }
      const rotated = !same;
      if (rotated && !info.canRotate) {
        issues.push({ code: 'ROTATION_FORBIDDEN', message: `Part "${node.partId}" is rotated but rotation is not permitted.`, path });
        return;
      }
      out.parts.push({ sheetId, partId: node.partId, rect: region, rotated });
      return;
    }
    case 'cut': {
      if (node.axis !== 'vertical' && node.axis !== 'horizontal') {
        issues.push({ code: 'CUT_AXIS', message: `Cut axis must be "vertical" or "horizontal" at ${path}.`, path });
        return;
      }
      if (!isInt(node.at) || node.at < 1) {
        issues.push({ code: 'CUT_POSITION', message: `Cut position must be a positive integer at ${path}, got ${String(node.at)}.`, path });
        return;
      }
      const dim = node.axis === 'vertical' ? region.w : region.h;
      const secondDim = dim - node.at - kerf;
      if (secondDim < 1) {
        issues.push({
          code: 'CUT_OUT_OF_RANGE',
          message: `${node.axis} cut at ${node.at} with kerf ${kerf} leaves ${secondDim} mm in a ${dim} mm region at ${path}; both sides must be at least 1 mm.`,
          path,
        });
        return;
      }
      let first: Rect;
      let kerfRect: Rect;
      let second: Rect;
      if (node.axis === 'vertical') {
        first = { x: region.x, y: region.y, w: node.at, h: region.h };
        kerfRect = { x: region.x + node.at, y: region.y, w: kerf, h: region.h };
        second = { x: region.x + node.at + kerf, y: region.y, w: secondDim, h: region.h };
      } else {
        first = { x: region.x, y: region.y, w: region.w, h: node.at };
        kerfRect = { x: region.x, y: region.y + node.at, w: region.w, h: kerf };
        second = { x: region.x, y: region.y + node.at + kerf, w: region.w, h: secondDim };
      }
      if (kerf > 0) out.kerfs.push(kerfRect);
      walk(node.first, first, kerf, sheetId, partInfo, out, issues, `${path}.first`);
      walk(node.second, second, kerf, sheetId, partInfo, out, issues, `${path}.second`);
      return;
    }
    default:
      issues.push({ code: 'NODE_TYPE', message: `Unknown node type at ${path}.`, path });
  }
}
