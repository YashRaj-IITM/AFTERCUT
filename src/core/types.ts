/** Units: lengths in integer mm, money in integer minor units, probability in integer basis points. */

export type Axis = 'vertical' | 'horizontal';
export type CutOrder = 'horizontal-first' | 'vertical-first';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StockSheet {
  width: number;
  height: number;
  /** Purchase cost of one new sheet, integer minor units. */
  costMinor: number;
}

export interface PartSpec {
  id: string;
  width: number;
  height: number;
  quantity: number;
  canRotate: boolean;
}

/** A reusable rectangular offcut already in inventory. */
export interface OffcutRecord {
  id: string;
  width: number;
  height: number;
  /** Provenance, set on offcuts produced by a plan. Absent on user-entered inventory. */
  sheetId?: string;
  /** Absolute position of the offcut on `sheetId`, mm. */
  x?: number;
  y?: number;
}

export interface CutProblem {
  stock: StockSheet;
  parts: PartSpec[];
  /** Kerf in mm; 0 allowed. */
  kerf: number;
  inventory?: OffcutRecord[];
}

// ---- Cut tree -------------------------------------------------------------

export interface PartNode {
  type: 'part';
  partId: string;
  /** Placed width/height (after any rotation). Must equal the region exactly. */
  width: number;
  height: number;
}

export interface OffcutNode {
  type: 'offcut';
}

/**
 * Vertical cut: first = left region of width `at`; horizontal cut: first = top region of height `at`.
 * A kerf strip follows `first`, then `second` takes the rest.
 */
export interface CutNode {
  type: 'cut';
  axis: Axis;
  at: number;
  first: TreeNode;
  second: TreeNode;
}

export type TreeNode = PartNode | OffcutNode | CutNode;

export type SheetSource = { kind: 'new-stock' } | { kind: 'inventory'; offcutId: string };

export interface SheetLayout {
  sheetId: string;
  source: SheetSource;
  width: number;
  height: number;
  tree: TreeNode;
}

export interface CutPlan {
  id: string;
  kerf: number;
  layouts: SheetLayout[];
}

// ---- Verification output --------------------------------------------------

export interface VerificationIssue {
  code: string;
  message: string;
  path?: string;
}

export interface PlacedPart {
  sheetId: string;
  partId: string;
  rect: Rect;
  rotated: boolean;
}

export interface PlacedOffcut {
  /** Deterministic id: `${sheetId}/o${n}` in tree traversal order. */
  id: string;
  sheetId: string;
  rect: Rect;
}

export interface PlanMetrics {
  totalAreaMm2: number;
  partAreaMm2: number;
  kerfAreaMm2: number;
  remainingAreaMm2: number;
  newSheetsUsed: number;
  inventoryOffcutsUsed: string[];
}

export type VerificationResult =
  | {
      ok: true;
      metrics: PlanMetrics;
      parts: PlacedPart[];
      offcuts: PlacedOffcut[];
      kerfStrips: Array<{ sheetId: string; rect: Rect }>;
    }
  | { ok: false; issues: VerificationIssue[] };

// ---- Scenarios ------------------------------------------------------------

export interface FuturePart {
  width: number;
  height: number;
  canRotate: boolean;
}

export interface FutureScenario {
  id: string;
  label: string;
  /** Integer basis points, 0..10000. */
  probabilityBp: number;
  part: FuturePart;
}

/**
 * Geometry shared by every feasible placement. All rectangles are absolute millimetres on `sheetId`
 * (for new stock, on a fresh sheet with sheetId null and origin 0,0).
 */
export interface PlacementGeometry {
  /** Source sheet of the offcut, or null for new stock / user inventory without provenance. */
  sheetId: string | null;
  /** The whole region (offcut or new sheet) that hosts the future part. */
  region: Rect;
  /** The future part as cut, absolute on the same sheet. */
  partRect: Rect;
}

export type FuturePlacement =
  | ({ kind: 'existing-offcut'; offcutId: string; rotated: boolean; tree: TreeNode; additionalCostMinor: 0 } & PlacementGeometry)
  | ({ kind: 'new-stock'; rotated: boolean; tree: TreeNode; additionalCostMinor: number } & PlacementGeometry)
  | { kind: 'infeasible' };

export interface ScenarioOutcome {
  scenarioId: string;
  probabilityBp: number;
  placement: FuturePlacement;
  /** null when infeasible. */
  additionalCostMinor: number | null;
}

export interface CandidateEvaluation {
  planId: string;
  key: string;
  todayCostMinor: number;
  outcomes: ScenarioOutcome[];
  infeasibleScenarioIds: string[];
  /** Exact: sum(bp * totalCost) over scenarios plus residual mass * todayCost. null if any positive-probability scenario is infeasible. */
  expectedCostScaled: number | null;
  /** expectedCostScaled / 10000, may be fractional. */
  expectedCostMinor: number | null;
}
