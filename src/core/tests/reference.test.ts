import { describe, expect, it } from 'vitest';
import { generatePlans } from '../generator';
import type { CutProblem } from '../types';
import { verifyPlan } from '../verifier';
import { referenceOffcutSets, setAllowsFuture, type RefPart } from './reference';

function generatorSets(problem: CutProblem): { sets: Set<string>; truncated: boolean } {
  const gen = generatePlans(problem);
  const sets = new Set<string>();
  for (const c of gen.candidates) {
    const v = verifyPlan(problem, c.plan);
    if (!v.ok) throw new Error(JSON.stringify(v.issues));
    // The reference models a single sheet, so compare only single-sheet plans.
    if (v.metrics.newSheetsUsed !== 1) continue;
    sets.add(v.offcuts.map((o) => `${o.rect.w}x${o.rect.h}`).sort().join(','));
  }
  return { sets, truncated: gen.truncated };
}

function expandParts(problem: CutProblem): RefPart[] {
  return problem.parts.flatMap((p) => Array.from({ length: p.quantity }, () => ({ w: p.width, h: p.height, canRotate: p.canRotate })));
}

const cases: Array<{ name: string; problem: CutProblem }> = [
  {
    name: '9x7, one 4x3, kerf 1',
    problem: { stock: { width: 9, height: 7, costMinor: 100 }, parts: [{ id: 'a', width: 4, height: 3, quantity: 1, canRotate: true }], kerf: 1 },
  },
  {
    name: '9x7, 4x3 and 3x2, kerf 1',
    problem: {
      stock: { width: 9, height: 7, costMinor: 100 },
      parts: [
        { id: 'a', width: 4, height: 3, quantity: 1, canRotate: true },
        { id: 'b', width: 3, height: 2, quantity: 1, canRotate: true },
      ],
      kerf: 1,
    },
  },
  {
    name: '8x6, two 3x2, kerf 0, no rotation',
    problem: { stock: { width: 8, height: 6, costMinor: 100 }, parts: [{ id: 'a', width: 3, height: 2, quantity: 2, canRotate: false }], kerf: 0 },
  },
  {
    name: '8x6, 5x2 and 2x3 and 3x3, kerf 1',
    problem: {
      stock: { width: 8, height: 6, costMinor: 100 },
      parts: [
        { id: 'a', width: 5, height: 2, quantity: 1, canRotate: true },
        { id: 'b', width: 2, height: 3, quantity: 1, canRotate: false },
        { id: 'c', width: 3, height: 3, quantity: 1, canRotate: true },
      ],
      kerf: 1,
    },
  },
];

describe('generator vs independent exhaustive reference (tiny grids)', () => {
  for (const { name, problem } of cases) {
    describe(name, () => {
      const ref = referenceOffcutSets(problem.stock.width, problem.stock.height, problem.kerf, expandParts(problem));
      const { sets: gen, truncated } = generatorSets(problem);

      it('search was not truncated', () => expect(truncated).toBe(false));

      it('every generator outcome is a real guillotine outcome in the reference (soundness)', () => {
        for (const g of gen) expect(ref.has(g)).toBe(true);
      });

      it('future-fit feasibility agrees with the reference for every future size', () => {
        for (const rotate of [false, true]) {
          for (let fw = 1; fw <= problem.stock.width; fw++) {
            for (let fh = 1; fh <= problem.stock.height; fh++) {
              const r = setAllowsFuture(ref, fw, fh, rotate, problem.kerf);
              const g = setAllowsFuture(gen, fw, fh, rotate, problem.kerf);
              if (r !== g) throw new Error(`Disagreement for future ${fw}x${fh} rotate=${rotate}: reference=${r} generator=${g}`);
            }
          }
        }
      });
    });
  }
});
