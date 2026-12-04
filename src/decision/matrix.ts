import {
  NO_ORDER_ID,
  evaluateCandidate,
  remainingOffcuts,
  validateScenarios,
  verifyPlan,
  type CutPlan,
  type CutProblem,
  type FuturePart,
  type FutureScenario,
  type OffcutRecord,
  type StockSheet,
  type VerificationIssue,
} from '../core';
import { BP_SCALE } from '../core';

/** Same shape as the generator's GeneratedCandidate and rankCandidates' input. */
export interface DecisionCandidate {
  plan: CutPlan;
  key: string;
}

export type DecisionResult<T> = { ok: true; value: T } | { ok: false; issues: VerificationIssue[] };

/** Id of the implicit residual outcome (probability mass not assigned to any scenario). */
export const NO_ORDER_OUTCOME_ID = NO_ORDER_ID;

export type CellSource = 'existing-offcut' | 'new-stock' | 'no-order' | 'infeasible';

export interface MatrixCell {
  /** Today's purchase + future purchase for this outcome; null when the future part is infeasible. */
  totalCostMinor: number | null;
  futureCostMinor: number | null;
  source: CellSource;
  offcutId?: string;
  rotated?: boolean;
}

export interface MatrixRow {
  planId: string;
  key: string;
  plan: CutPlan;
  todayCostMinor: number;
  newSheetsUsed: number;
  kerfAreaMm2: number;
  largestOffcutAreaMm2: number;
  /** Offcuts available after the plan runs (unused inventory + plan offcuts), from the engine. */
  offcuts: OffcutRecord[];
  /** Keyed by scenario id, plus NO_ORDER_OUTCOME_ID. */
  cells: Record<string, MatrixCell>;
}

export interface OutcomeDef {
  id: string;
  label: string;
  probabilityBp: number;
  residual: boolean;
  part?: FuturePart;
}

/** Candidates × outcomes, every number produced by the core engine. */
export interface DecisionMatrix {
  stock: StockSheet;
  kerf: number;
  scenarios: FutureScenario[];
  /** Scenarios in input order, then the residual no-order outcome (always present, possibly 0 bp). */
  outcomes: OutcomeDef[];
  residualBp: number;
  rows: MatrixRow[];
}

export function buildDecisionMatrix(
  problem: CutProblem,
  candidates: DecisionCandidate[],
  scenarios: FutureScenario[],
): DecisionResult<DecisionMatrix> {
  const sIssues = validateScenarios(scenarios);
  if (sIssues.length > 0) return { ok: false, issues: sIssues };
  if (scenarios.some((s) => s.id === NO_ORDER_OUTCOME_ID)) {
    return { ok: false, issues: [{ code: 'SCENARIO_ID_RESERVED', message: `Scenario id "${NO_ORDER_OUTCOME_ID}" is reserved for the no-order outcome.` }] };
  }
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { ok: false, issues: [{ code: 'NO_CANDIDATES', message: 'No candidates to analyse.' }] };
  }
  const issues: VerificationIssue[] = [];
  const seen = new Set<string>();
  const rows: MatrixRow[] = [];
  for (const c of candidates) {
    if (seen.has(c.plan.id)) {
      issues.push({ code: 'DUPLICATE_PLAN_ID', message: `Duplicate plan id "${c.plan.id}".` });
      continue;
    }
    seen.add(c.plan.id);
    const ev = evaluateCandidate(problem, c.plan, scenarios, c.key);
    if (!ev.ok) {
      issues.push(...ev.issues.map((i) => ({ ...i, message: `Plan "${c.plan.id}": ${i.message}` })));
      continue;
    }
    const v = verifyPlan(problem, c.plan);
    if (!v.ok) continue; // unreachable: evaluateCandidate verified the plan
    const today = ev.evaluation.todayCostMinor;
    const cells: Record<string, MatrixCell> = {};
    for (const o of ev.evaluation.outcomes) {
      const p = o.placement;
      if (p.kind === 'infeasible') cells[o.scenarioId] = { totalCostMinor: null, futureCostMinor: null, source: 'infeasible' };
      else if (p.kind === 'existing-offcut')
        cells[o.scenarioId] = { totalCostMinor: today, futureCostMinor: 0, source: 'existing-offcut', offcutId: p.offcutId, rotated: p.rotated };
      else
        cells[o.scenarioId] = {
          totalCostMinor: today + p.additionalCostMinor,
          futureCostMinor: p.additionalCostMinor,
          source: 'new-stock',
          rotated: p.rotated,
        };
    }
    cells[NO_ORDER_OUTCOME_ID] = { totalCostMinor: today, futureCostMinor: 0, source: 'no-order' };
    rows.push({
      planId: c.plan.id,
      key: c.key,
      plan: c.plan,
      todayCostMinor: today,
      newSheetsUsed: v.metrics.newSheetsUsed,
      kerfAreaMm2: v.metrics.kerfAreaMm2,
      largestOffcutAreaMm2: v.offcuts.reduce((m, o) => Math.max(m, o.rect.w * o.rect.h), 0),
      offcuts: remainingOffcuts(problem, v),
      cells,
    });
  }
  if (issues.length > 0) return { ok: false, issues };
  const massBp = scenarios.reduce((s, x) => s + x.probabilityBp, 0);
  const residualBp = BP_SCALE - massBp;
  const outcomes: OutcomeDef[] = [
    ...scenarios.map((s) => ({ id: s.id, label: s.label, probabilityBp: s.probabilityBp, residual: false, part: s.part })),
    { id: NO_ORDER_OUTCOME_ID, label: 'No further order', probabilityBp: residualBp, residual: true },
  ];
  return { ok: true, value: { stock: problem.stock, kerf: problem.kerf, scenarios, outcomes, residualBp, rows } };
}

/**
 * Issues for every outcome that some candidate cannot produce while it carries positive probability.
 * `positive` decides which outcomes carry mass (the atlas and robust analysis pass their own).
 */
export function infeasibilityIssues(matrix: DecisionMatrix, positive: (outcomeId: string) => boolean): VerificationIssue[] {
  const out: VerificationIssue[] = [];
  for (const o of matrix.outcomes) {
    if (!positive(o.id)) continue;
    const bad = matrix.rows.filter((r) => r.cells[o.id]!.totalCostMinor === null).map((r) => r.planId);
    if (bad.length > 0) {
      out.push({
        code: 'SCENARIO_INFEASIBLE',
        message: `Scenario "${o.id}" has positive probability but cannot be produced by plan(s) ${bad.join(', ')} even from a new sheet; no cost is reported.`,
      });
    }
  }
  return out;
}

export const cellCost = (row: MatrixRow, outcomeId: string): number | null => row.cells[outcomeId]!.totalCostMinor;

/** Engine ranking order: expected cost, expected regret, kerf, larger largest offcut, key, plan id. */
export const strCmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
