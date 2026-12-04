import { remainingOffcuts, verifyPlan, type CutPlan, type CutProblem, type OffcutRecord } from '../core';

export type CommitResult =
  | { ok: true; inventory: OffcutRecord[]; committedPlanKey: string; consumedIds: string[]; producedIds: string[] }
  | { ok: false; reason: 'already-committed' | 'plan-invalid-for-problem' };

/**
 * Physically execute one plan against the shop inventory.
 *
 * Plans are mutually exclusive alternatives for the same job, so only one commit is allowed until the
 * inventory is cleared. The resulting inventory is exactly the core's `remainingOffcuts`: inventory the plan
 * consumed is removed, unused inventory keeps its id, produced offcuts get collision-safe ids with
 * provenance (sheetId, absolute x/y). The plan is re-verified against the problem being committed to,
 * so a plan computed for a stale problem can never be committed.
 */
export function commitPlanToInventory(
  problem: CutProblem,
  plan: CutPlan,
  planKey: string,
  committedPlanKey: string | null,
): CommitResult {
  if (committedPlanKey !== null) return { ok: false, reason: 'already-committed' };
  const v = verifyPlan(problem, plan);
  if (!v.ok) return { ok: false, reason: 'plan-invalid-for-problem' };
  const inventory = remainingOffcuts(problem, v);
  const before = new Set((problem.inventory ?? []).map((o) => o.id));
  return {
    ok: true,
    inventory,
    committedPlanKey: planKey,
    consumedIds: [...v.metrics.inventoryOffcutsUsed],
    producedIds: inventory.filter((o) => !before.has(o.id)).map((o) => o.id),
  };
}
