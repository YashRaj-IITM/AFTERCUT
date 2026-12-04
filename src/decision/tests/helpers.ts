import fc from 'fast-check';
import type { CutPlan, CutProblem, FutureScenario } from '../../core';
import { generatePlans } from '../../core';

/** Small random problems with generated candidates, plus random feasible scenarios. */
export const problemArb: fc.Arbitrary<CutProblem> = fc
  .record({
    w: fc.integer({ min: 30, max: 90 }),
    h: fc.integer({ min: 30, max: 90 }),
    kerf: fc.integer({ min: 0, max: 3 }),
    cost: fc.integer({ min: 1, max: 3000 }),
    pw: fc.integer({ min: 5, max: 40 }),
    ph: fc.integer({ min: 5, max: 40 }),
    q: fc.integer({ min: 1, max: 2 }),
    rot: fc.boolean(),
  })
  .map(({ w, h, kerf, cost, pw, ph, q, rot }) => ({
    stock: { width: w, height: h, costMinor: cost },
    parts: [{ id: 'p', width: pw, height: ph, quantity: q, canRotate: rot }],
    kerf,
  }));

/** Scenario parts always fit a fresh sheet (≤ half the stock), so every scenario is feasible. */
export const caseArb = problemArb.chain((problem) =>
  fc
    .array(
      fc.record({
        w: fc.integer({ min: 1, max: Math.max(1, Math.floor(problem.stock.width / 2)) }),
        h: fc.integer({ min: 1, max: Math.max(1, Math.floor(problem.stock.height / 2)) }),
        rot: fc.boolean(),
        bp: fc.integer({ min: 0, max: 5000 }),
      }),
      { minLength: 1, maxLength: 3 },
    )
    .map((ss) => {
      let left = 10000;
      const scenarios: FutureScenario[] = ss.map((s, i) => {
        const bp = Math.min(s.bp, left);
        left -= bp;
        return { id: `s${i}`, label: `S${i}`, probabilityBp: bp, part: { width: s.w, height: s.h, canRotate: s.rot } };
      });
      return { problem, scenarios };
    }),
);

const cache = new WeakMap<CutProblem, Array<{ plan: CutPlan; key: string }>>();
export function candidatesOf(problem: CutProblem) {
  let c = cache.get(problem);
  if (!c) {
    c = generatePlans(problem, { beamWidth: 150, maxSheets: 2 }).candidates.slice(0, 25);
    cache.set(problem, c);
  }
  return c;
}

export function must<T>(r: { ok: true; value: T } | { ok: false; issues: unknown }): T {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}
