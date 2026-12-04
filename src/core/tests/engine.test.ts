import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  fixtureAFuture,
  fixtureAHorizontalFirst,
  fixtureAProblem,
  fixtureBPlanA,
  fixtureBPlanB,
  fixtureBProblem,
  fixtureBScenarioX,
  fixtureBScenarioY,
} from '../fixtures';
import { firstCutAxis, generatePlans } from '../generator';
import { allocateFutureParts, findFuturePlacement, remainingOffcuts } from '../inventory';
import { rankCandidates } from '../ranking';
import { evaluateCandidate, validateScenarios } from '../scenarios';
import type { CutPlan, CutProblem, FutureScenario, TreeNode, VerificationResult } from '../types';
import { validateProblem, verifyPlan } from '../verifier';

type Ok = Extract<VerificationResult, { ok: true }>;
function ok(problem: CutProblem, plan: CutPlan): Ok {
  const r = verifyPlan(problem, plan);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r;
}
const codes = (r: VerificationResult) => (r.ok ? [] : r.issues.map((i) => i.code));
const clone = <T,>(x: T): T => structuredClone(x);

const single = (w: number, h: number, pw: number, ph: number, kerf: number, rotate = true, cost = 100): CutProblem => ({
  stock: { width: w, height: h, costMinor: cost },
  parts: [{ id: 'p', width: pw, height: ph, quantity: 1, canRotate: rotate }],
  kerf,
});

// ---- Arbitraries -----------------------------------------------------------

const problemArb: fc.Arbitrary<CutProblem> = fc
  .record({
    w: fc.integer({ min: 30, max: 120 }),
    h: fc.integer({ min: 30, max: 120 }),
    kerf: fc.integer({ min: 0, max: 4 }),
    cost: fc.integer({ min: 0, max: 5000 }),
    parts: fc.array(
      fc.record({
        w: fc.integer({ min: 5, max: 60 }),
        h: fc.integer({ min: 5, max: 60 }),
        q: fc.integer({ min: 1, max: 2 }),
        rot: fc.boolean(),
      }),
      { minLength: 1, maxLength: 2 },
    ),
  })
  .map(({ w, h, kerf, cost, parts }) => ({
    stock: { width: w, height: h, costMinor: cost },
    parts: parts.map((p, i) => ({ id: `p${i}`, width: p.w, height: p.h, quantity: p.q, canRotate: p.rot })),
    kerf,
  }));

function generated(problem: CutProblem) {
  return generatePlans(problem, { beamWidth: 300 });
}

describe('1-2. Mandatory fixtures are covered in fixtures.test.ts; sanity here', () => {
  it('fixture plans verify', () => {
    ok(fixtureAProblem, fixtureAHorizontalFirst);
    ok(fixtureBProblem, fixtureBPlanA);
    ok(fixtureBProblem, fixtureBPlanB);
  });
});

describe('3-4,10,12. Properties over generated plans', () => {
  it('P1-P5: area conservation, disjointness, bounds, exact quantity, rotation permissions, verifier acceptance', () => {
    fc.assert(
      fc.property(problemArb, (problem) => {
        const gen = generated(problem);
        for (const c of gen.candidates) {
          const v = ok(problem, c.plan);
          const m = v.metrics;
          expect(m.partAreaMm2 + m.kerfAreaMm2 + m.remainingAreaMm2).toBe(m.totalAreaMm2);
          expect(m.totalAreaMm2).toBe(m.newSheetsUsed * problem.stock.width * problem.stock.height);
          // independent disjointness + bounds recheck
          for (const l of c.plan.layouts) {
            const rects = [
              ...v.parts.filter((p) => p.sheetId === l.sheetId).map((p) => p.rect),
              ...v.offcuts.filter((o) => o.sheetId === l.sheetId).map((o) => o.rect),
              ...v.kerfStrips.filter((k) => k.sheetId === l.sheetId).map((k) => k.rect),
            ];
            for (const r of rects) {
              expect(r.x).toBeGreaterThanOrEqual(0);
              expect(r.y).toBeGreaterThanOrEqual(0);
              expect(r.x + r.w).toBeLessThanOrEqual(l.width);
              expect(r.y + r.h).toBeLessThanOrEqual(l.height);
              expect(r.w).toBeGreaterThan(0);
              expect(r.h).toBeGreaterThan(0);
            }
            for (let i = 0; i < rects.length; i++)
              for (let j = i + 1; j < rects.length; j++) {
                const a = rects[i]!;
                const b = rects[j]!;
                const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
                expect(overlap).toBe(false);
              }
          }
          for (const spec of problem.parts) {
            const placed = v.parts.filter((p) => p.partId === spec.id);
            expect(placed.length).toBe(spec.quantity);
            if (!spec.canRotate) expect(placed.every((p) => !p.rotated)).toBe(true);
          }
        }
      }),
      { numRuns: 60 },
    );
  });

  it('P6: repeated generation and ranking are deterministic', () => {
    fc.assert(
      fc.property(problemArb, (problem) => {
        const a = generated(problem);
        const b = generated(problem);
        expect(b).toEqual(a);
        const sc: FutureScenario[] = [{ id: 's', label: 's', probabilityBp: 6000, part: { width: 20, height: 20, canRotate: true } }];
        if (a.candidates.length > 0) {
          expect(rankCandidates(problem, b.candidates, sc)).toEqual(rankCandidates(problem, a.candidates, sc));
        }
      }),
      { numRuns: 30 },
    );
  });

  it('20. generator discovers multiple distinct leftover geometries without fixtures', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 40, max: 200 }),
        fc.integer({ min: 40, max: 200 }),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 5, max: 30 }),
        fc.integer({ min: 5, max: 30 }),
        (W, H, kerf, pw, ph) => {
          fc.pre(W - pw >= kerf + 1 && H - ph >= kerf + 1);
          const problem = single(W, H, pw, ph, kerf, false);
          const gen = generatePlans(problem);
          const geoms = new Set(gen.candidates.map((c) => ok(problem, c.plan).offcuts.map((o) => `${o.rect.x},${o.rect.y},${o.rect.w},${o.rect.h}`).sort().join('|')));
          expect(geoms.size).toBeGreaterThanOrEqual(2);
          const axes = new Set(gen.candidates.map((c) => firstCutAxis(c.plan)));
          expect(axes.has('horizontal') && axes.has('vertical')).toBe(true);
        },
      ),
      { numRuns: 80 },
    );
  });
});

describe('5-7. Exact fit, kerf accounting, zero kerf', () => {
  it('exact fit on both axes needs no cut and no kerf', () => {
    const p = single(600, 400, 600, 400, 3);
    const gen = generatePlans(p);
    expect(gen.candidates).toHaveLength(1);
    const plan = gen.candidates[0]!.plan;
    expect(plan.layouts[0]!.tree.type).toBe('part');
    const v = ok(p, plan);
    expect(v.metrics.kerfAreaMm2).toBe(0);
    expect(v.offcuts).toHaveLength(0);
  });
  it('exact fit on one axis needs only one cut', () => {
    const p = single(1000, 800, 1000, 300, 3, false);
    const gen = generatePlans(p);
    expect(gen.candidates).toHaveLength(1);
    const v = ok(p, gen.candidates[0]!.plan);
    expect(v.metrics.kerfAreaMm2).toBe(1000 * 3);
    expect(v.offcuts.map((o) => `${o.rect.w}x${o.rect.h}`)).toEqual(['1000x497']);
  });
  it('kerf accounting equals sum of strips and matches hand calculation', () => {
    const v = ok(fixtureAProblem, fixtureAHorizontalFirst);
    expect(v.kerfStrips.reduce((s, k) => s + k.rect.w * k.rect.h, 0)).toBe(4200);
  });
  it('zero kerf: no kerf strips; leftover is exact', () => {
    const p = single(100, 100, 40, 60, 0, false);
    const gen = generatePlans(p);
    expect(gen.candidates.length).toBeGreaterThanOrEqual(2);
    for (const c of gen.candidates) {
      const v = ok(p, c.plan);
      expect(v.kerfStrips).toHaveLength(0);
      expect(v.metrics.kerfAreaMm2).toBe(0);
      expect(v.metrics.remainingAreaMm2).toBe(100 * 100 - 40 * 60);
    }
  });
});

describe('8-9. Invalid dimensions and impossible orders', () => {
  it.each([
    ['zero stock width', { stock: { width: 0, height: 10, costMinor: 1 } }, 'STOCK_WIDTH'],
    ['negative stock height', { stock: { width: 10, height: -3, costMinor: 1 } }, 'STOCK_HEIGHT'],
    ['fractional stock', { stock: { width: 10.5, height: 10, costMinor: 1 } }, 'STOCK_WIDTH'],
    ['NaN stock', { stock: { width: NaN, height: 10, costMinor: 1 } }, 'STOCK_WIDTH'],
    ['Infinity stock', { stock: { width: Infinity, height: 10, costMinor: 1 } }, 'STOCK_WIDTH'],
    ['fractional cost', { stock: { width: 10, height: 10, costMinor: 1.5 } }, 'STOCK_COST'],
    ['negative kerf', { kerf: -1 }, 'KERF'],
    ['fractional kerf', { kerf: 0.5 }, 'KERF'],
    ['zero part width', { parts: [{ id: 'p', width: 0, height: 5, quantity: 1, canRotate: true }] }, 'PART_WIDTH'],
    ['zero quantity', { parts: [{ id: 'p', width: 5, height: 5, quantity: 0, canRotate: true }] }, 'PART_QUANTITY'],
    ['duplicate ids', { parts: [{ id: 'p', width: 5, height: 5, quantity: 1, canRotate: true }, { id: 'p', width: 6, height: 5, quantity: 1, canRotate: true }] }, 'PART_ID_DUPLICATE'],
    ['bad inventory', { inventory: [{ id: 'o', width: -1, height: 5 }] }, 'OFFCUT_DIMENSIONS'],
  ] as Array<[string, Partial<CutProblem>, string]>)('rejects %s', (_n, patch, code) => {
    const p: CutProblem = { ...single(100, 100, 10, 10, 1), ...patch };
    expect(validateProblem(p).map((i) => i.code)).toContain(code);
    const gen = generatePlans(p);
    expect(gen.candidates).toHaveLength(0);
    expect(gen.errors.length).toBeGreaterThan(0);
  });

  it('part larger than the sheet is reported impossible, not silently dropped', () => {
    const gen = generatePlans(single(1000, 800, 1100, 100, 3));
    expect(gen.candidates).toHaveLength(0);
    expect(gen.errors[0]).toMatch(/cannot be placed/);
  });
  it('sliver smaller than kerf+1 is treated as not placeable (conservative model)', () => {
    const gen = generatePlans(single(1000, 800, 1000, 798, 3));
    expect(gen.candidates).toHaveLength(0);
  });
  it('part that only fits when rotated', () => {
    expect(generatePlans(single(500, 1000, 900, 400, 3, false)).candidates).toHaveLength(0);
    const g = generatePlans(single(500, 1000, 900, 400, 3, true));
    expect(g.candidates.length).toBeGreaterThan(0);
    for (const c of g.candidates) expect(ok(single(500, 1000, 900, 400, 3, true), c.plan).parts.every((p) => p.rotated)).toBe(true);
  });
});

describe('10-11. Exact quantity and rotation restrictions in the verifier', () => {
  const problem: CutProblem = {
    stock: { width: 100, height: 100, costMinor: 10 },
    parts: [{ id: 'p', width: 40, height: 20, quantity: 2, canRotate: false }],
    kerf: 2,
  };
  const gen = generatePlans(problem);
  it('generated plans place exactly the requested quantity', () => {
    expect(gen.candidates.length).toBeGreaterThan(0);
    for (const c of gen.candidates) expect(ok(problem, c.plan).parts).toHaveLength(2);
  });
  it('verifier rejects too few and too many parts', () => {
    const plan = clone(gen.candidates[0]!.plan);
    expect(codes(verifyPlan({ ...problem, parts: [{ ...problem.parts[0]!, quantity: 3 }] }, plan))).toContain('QUANTITY_MISMATCH');
    expect(codes(verifyPlan({ ...problem, parts: [{ ...problem.parts[0]!, quantity: 1 }] }, plan))).toContain('QUANTITY_MISMATCH');
  });
  it('verifier rejects a rotated part when rotation is forbidden', () => {
    const tree: TreeNode = {
      type: 'cut', axis: 'vertical', at: 20,
      first: { type: 'cut', axis: 'horizontal', at: 40, first: { type: 'part', partId: 'p', width: 20, height: 40 }, second: { type: 'offcut' } },
      second: { type: 'offcut' },
    };
    const prob: CutProblem = { ...problem, parts: [{ id: 'p', width: 40, height: 20, quantity: 1, canRotate: false }] };
    const plan: CutPlan = { id: 'x', kerf: 2, layouts: [{ sheetId: 's', source: { kind: 'new-stock' }, width: 100, height: 100, tree }] };
    expect(codes(verifyPlan(prob, plan))).toContain('ROTATION_FORBIDDEN');
    expect(verifyPlan({ ...prob, parts: [{ ...prob.parts[0]!, canRotate: true }] }, plan).ok).toBe(true);
  });
});

describe('13. Inventory double counting', () => {
  const problem: CutProblem = {
    stock: { width: 100, height: 100, costMinor: 50 },
    parts: [{ id: 'p', width: 30, height: 30, quantity: 2, canRotate: true }],
    kerf: 1,
    inventory: [{ id: 'o1', width: 60, height: 40 }],
  };
  it('verifier rejects consuming one inventory offcut in two layouts', () => {
    const t = (): TreeNode => ({ type: 'cut', axis: 'vertical', at: 30, first: { type: 'cut', axis: 'horizontal', at: 30, first: { type: 'part', partId: 'p', width: 30, height: 30 }, second: { type: 'offcut' } }, second: { type: 'offcut' } });
    const plan: CutPlan = {
      id: 'dbl',
      kerf: 1,
      layouts: [
        { sheetId: 'a', source: { kind: 'inventory', offcutId: 'o1' }, width: 60, height: 40, tree: t() },
        { sheetId: 'b', source: { kind: 'inventory', offcutId: 'o1' }, width: 60, height: 40, tree: t() },
      ],
    };
    expect(codes(verifyPlan(problem, plan))).toContain('INVENTORY_DOUBLE_USE');
  });
  it('verifier rejects wrong offcut dimensions and unknown offcuts', () => {
    const base: CutPlan = { id: 'x', kerf: 1, layouts: [{ sheetId: 'a', source: { kind: 'inventory', offcutId: 'o1' }, width: 61, height: 40, tree: { type: 'offcut' } }] };
    expect(codes(verifyPlan(problem, base))).toContain('STOCK_BOUNDS');
    base.layouts[0]!.source = { kind: 'inventory', offcutId: 'nope' };
    expect(codes(verifyPlan(problem, base))).toContain('INVENTORY_UNKNOWN');
  });
  it('generator uses each inventory offcut at most once; unused offcuts stay in remaining inventory', () => {
    const gen = generatePlans(problem);
    expect(gen.candidates.length).toBeGreaterThan(0);
    for (const c of gen.candidates) {
      const v = ok(problem, c.plan);
      expect(new Set(v.metrics.inventoryOffcutsUsed).size).toBe(v.metrics.inventoryOffcutsUsed.length);
      const rem = remainingOffcuts(problem, v);
      expect(new Set(rem.map((r) => r.id)).size).toBe(rem.length);
      const invArea = 60 * 40;
      const unusedInv = v.metrics.inventoryOffcutsUsed.includes('o1') ? 0 : invArea;
      expect(rem.reduce((s, r) => s + r.width * r.height, 0)).toBe(v.metrics.remainingAreaMm2 + unusedInv);
    }
  });
  it('allocateFutureParts consumes one offcut once; the second identical part buys new stock', () => {
    const off = [{ id: 'o1', width: 100, height: 50 }];
    const part = { width: 90, height: 40, canRotate: false };
    const r = allocateFutureParts(off, [part, part], problem.stock, 1);
    expect(r.consumedOffcutIds).toEqual(['o1']);
    expect(r.placements.map((p) => p.kind)).toEqual(['existing-offcut', 'new-stock']);
    expect(r.additionalCostMinor).toBe(50);
  });
  it('property: allocation never reuses an offcut and cost equals new-stock count times stock cost', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ w: fc.integer({ min: 5, max: 80 }), h: fc.integer({ min: 5, max: 80 }) }), { maxLength: 5 }),
        fc.array(fc.record({ w: fc.integer({ min: 5, max: 60 }), h: fc.integer({ min: 5, max: 60 }), r: fc.boolean() }), { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 0, max: 3 }),
        (offs, parts, kerf) => {
          const inv = offs.map((o, i) => ({ id: `o${i}`, width: o.w, height: o.h }));
          const stock = { width: 100, height: 100, costMinor: 70 };
          const r = allocateFutureParts(inv, parts.map((p) => ({ width: p.w, height: p.h, canRotate: p.r })), stock, kerf);
          const used = r.placements.flatMap((p) => (p.kind === 'existing-offcut' ? [p.offcutId] : []));
          expect(new Set(used).size).toBe(used.length);
          if (r.additionalCostMinor !== null) {
            expect(r.additionalCostMinor).toBe(r.placements.filter((p) => p.kind === 'new-stock').length * 70);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('14. Future feasibility', () => {
  it('includes future kerf: 600x400 offcut cannot yield 600x398 at kerf 3, but can at kerf 0', () => {
    const off = [{ id: 'o', width: 600, height: 400 }];
    const stock = { width: 100, height: 100, costMinor: 9 };
    const part = { width: 600, height: 398, canRotate: false };
    expect(findFuturePlacement(off, part, stock, 3).kind).not.toBe('existing-offcut');
    expect(findFuturePlacement(off, part, stock, 0).kind).toBe('existing-offcut');
  });
  it('property: any reported placement verifies against its region', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 5, max: 120 }), fc.integer({ min: 5, max: 120 }),
        fc.integer({ min: 1, max: 120 }), fc.integer({ min: 1, max: 120 }),
        fc.integer({ min: 0, max: 4 }), fc.boolean(),
        (w, h, pw, ph, kerf, rot) => {
          const r = findFuturePlacement([{ id: 'o', width: w, height: h }], { width: pw, height: ph, canRotate: rot }, { width: 5, height: 5, costMinor: 1 }, kerf);
          if (r.kind === 'existing-offcut') {
            const prob: CutProblem = { stock: { width: w, height: h, costMinor: 0 }, parts: [{ id: 'future', width: pw, height: ph, quantity: 1, canRotate: rot }], kerf };
            const plan: CutPlan = { id: 'f', kerf, layouts: [{ sheetId: 'f', source: { kind: 'new-stock' }, width: w, height: h, tree: r.tree }] };
            expect(verifyPlan(prob, plan).ok).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('15-16. Expected cost arithmetic and probability validation', () => {
  it('expected cost matches independent recomputation including residual "no order" mass', () => {
    const problem = fixtureBProblem;
    const scen: FutureScenario[] = [fixtureBScenarioX(3000), fixtureBScenarioY(2000)]; // 50% residual
    const rA = evaluateCandidate(problem, fixtureBPlanA, scen);
    if (!rA.ok) throw new Error('x');
    // A: today 1000; X infeasible-from-offcut => +1000; Y fits => +0. Residual 5000bp => +0.
    expect(rA.evaluation.expectedCostScaled).toBe(5000 * 1000 + 3000 * 2000 + 2000 * 1000);
    expect(rA.evaluation.expectedCostMinor).toBe(1300);
  });
  it('property: expectedScaled = today*10000 + stockCost * sum(bp of scenarios needing new stock)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10000 }), fc.integer({ min: 0, max: 5000 }), (px, py0) => {
        const py = Math.min(py0, 10000 - px);
        const scen = [fixtureBScenarioX(px), fixtureBScenarioY(py)];
        for (const plan of [fixtureBPlanA, fixtureBPlanB]) {
          const r = evaluateCandidate(fixtureBProblem, plan, scen);
          if (!r.ok) throw new Error('x');
          const needsNew = r.evaluation.outcomes.filter((o) => o.additionalCostMinor === 1000).reduce((s, o) => s + o.probabilityBp, 0);
          expect(r.evaluation.expectedCostScaled).toBe(1000 * 10000 + 1000 * needsNew);
        }
      }),
      { numRuns: 100 },
    );
  });
  const base = fixtureBScenarioX(5000);
  it.each([
    ['sum above 100%', [fixtureBScenarioX(6000), fixtureBScenarioY(5000)], 'PROBABILITY_SUM'],
    ['negative', [fixtureBScenarioX(-1)], 'PROBABILITY_RANGE'],
    ['above 10000', [fixtureBScenarioX(10001)], 'PROBABILITY_RANGE'],
    ['fractional bp', [fixtureBScenarioX(12.5)], 'PROBABILITY_RANGE'],
    ['NaN', [fixtureBScenarioX(NaN)], 'PROBABILITY_RANGE'],
    ['duplicate ids', [base, { ...base }], 'SCENARIO_ID_DUPLICATE'],
    ['bad part', [{ ...base, part: { width: 0, height: 5, canRotate: true } }], 'SCENARIO_PART'],
  ] as Array<[string, FutureScenario[], string]>)('P12: rejects %s', (_n, scen, code) => {
    expect(validateScenarios(scen).map((i) => i.code)).toContain(code);
    expect(evaluateCandidate(fixtureBProblem, fixtureBPlanA, scen).ok).toBe(false);
  });
  it('property: out-of-range probabilities are always rejected', () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer({ min: -100000, max: -1 }), fc.integer({ min: 10001, max: 100000 })), (bp) => {
        expect(validateScenarios([fixtureBScenarioX(bp)]).length).toBeGreaterThan(0);
      }),
    );
  });
  it('impossible scenario is reported infeasible and no cost is invented', () => {
    const huge: FutureScenario = { id: 'huge', label: 'huge', probabilityBp: 5000, part: { width: 2000, height: 2000, canRotate: true } };
    const r = evaluateCandidate(fixtureBProblem, fixtureBPlanA, [huge]);
    if (!r.ok) throw new Error('x');
    expect(r.evaluation.infeasibleScenarioIds).toEqual(['huge']);
    expect(r.evaluation.expectedCostScaled).toBeNull();
    expect(r.evaluation.expectedCostMinor).toBeNull();
    const rank = rankCandidates(fixtureBProblem, [{ plan: fixtureBPlanA, key: 'a' }], [huge]);
    expect(rank.ok).toBe(false);
    if (!rank.ok) expect(rank.issues[0]!.code).toBe('SCENARIO_INFEASIBLE');
  });
});

describe('17-18. Candidate-relative regret and deterministic ties', () => {
  const cands = [
    { plan: fixtureBPlanA, key: 'A' },
    { plan: fixtureBPlanB, key: 'B' },
  ];
  it('regret is relative to the best evaluated candidate per scenario', () => {
    const r = rankCandidates(fixtureBProblem, cands, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]);
    if (!r.ok) throw new Error('x');
    const A = r.ranked.find((x) => x.planId === 'B-plan-A')!;
    const B = r.ranked.find((x) => x.planId === 'B-plan-B')!;
    expect(A.regretByScenario).toEqual({ X: 1000, Y: 0 });
    expect(B.regretByScenario).toEqual({ X: 0, Y: 1000 });
    expect(A.expectedRegretScaled).toBe(7500 * 1000);
    expect(B.expectedRegretScaled).toBe(2500 * 1000);
    expect(A.maxRegretMinor).toBe(1000);
  });
  it('regret depends on the evaluated set: removing the better candidate removes the regret', () => {
    const only = rankCandidates(fixtureBProblem, [cands[0]!], [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]);
    if (!only.ok) throw new Error('x');
    expect(only.ranked[0]!.expectedRegretScaled).toBe(0);
  });
  it('property P10: regret >= 0 and every scenario has a zero-regret candidate (generated candidates)', () => {
    fc.assert(
      fc.property(problemArb, fc.integer({ min: 0, max: 10000 }), fc.integer({ min: 5, max: 40 }), (problem, bp, fs) => {
        const gen = generated(problem);
        fc.pre(gen.candidates.length > 0);
        const sc: FutureScenario[] = [{ id: 's', label: 's', probabilityBp: bp, part: { width: fs, height: fs, canRotate: true } }];
        const r = rankCandidates(problem, gen.candidates, sc);
        if (!r.ok) return; // infeasible scenario handled separately
        for (const id of Object.keys(r.ranked[0]!.regretByScenario)) {
          const vals = r.ranked.map((x) => x.regretByScenario[id]).filter((v): v is number => v !== null && v !== undefined);
          expect(vals.every((v) => v >= 0)).toBe(true);
          // null regret means the scenario is infeasible for the candidate; otherwise some candidate has zero regret
          if (vals.length > 0) expect(vals.some((v) => v === 0)).toBe(true);
        }
        for (let i = 1; i < r.ranked.length; i++) expect(r.ranked[i]!.expectedCostScaled).toBeGreaterThanOrEqual(r.ranked[i - 1]!.expectedCostScaled);
      }),
      { numRuns: 40 },
    );
  });
  it('ties: equal expected cost share a rank, are reported, and ordering is independent of input order', () => {
    const gen = generatePlans(fixtureAProblem);
    const r1 = rankCandidates(fixtureAProblem, gen.candidates, []); // no scenarios: every plan costs 1500
    const r2 = rankCandidates(fixtureAProblem, [...gen.candidates].reverse(), []);
    if (!r1.ok || !r2.ok) throw new Error('x');
    expect(r1.bestTieGroup.length).toBe(gen.candidates.length);
    expect(r1.ranked.every((x) => x.rank === 1 && x.tiedForBest)).toBe(true);
    expect(r2.ranked.map((x) => x.key)).toEqual(r1.ranked.map((x) => x.key));
  });
  it('property P11: permuting candidate order does not change the ranking', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10000 }), fc.nat(10), (bp, rot) => {
        const gen = generatePlans(fixtureBProblem, { beamWidth: 200 });
        const sc = [fixtureBScenarioX(bp), fixtureBScenarioY(10000 - bp)];
        const list = gen.candidates;
        const k = rot % list.length;
        const rotated = [...list.slice(k), ...list.slice(0, k)].reverse();
        const a = rankCandidates(fixtureBProblem, list, sc);
        const b = rankCandidates(fixtureBProblem, rotated, sc);
        if (!a.ok || !b.ok) throw new Error('x');
        expect(b.ranked.map((x) => x.key)).toEqual(a.ranked.map((x) => x.key));
      }),
      { numRuns: 15 },
    );
  });
});

describe('19. Deliberately malformed plans are rejected with reasons', () => {
  const problem = fixtureAProblem;
  const mutate = (fn: (p: CutPlan) => void): CutPlan => {
    const p = clone(fixtureAHorizontalFirst);
    fn(p);
    return p;
  };
  const rootCut = (p: CutPlan) => p.layouts[0]!.tree as Extract<TreeNode, { type: 'cut' }>;
  it.each([
    ['cut position zero', (p: CutPlan) => { rootCut(p).at = 0; }, 'CUT_POSITION'],
    ['negative cut position', (p: CutPlan) => { rootCut(p).at = -5; }, 'CUT_POSITION'],
    ['fractional cut position', (p: CutPlan) => { rootCut(p).at = 400.5; }, 'CUT_POSITION'],
    ['cut leaves no room for second region/kerf', (p: CutPlan) => { rootCut(p).at = 798; }, 'CUT_OUT_OF_RANGE'],
    ['cut beyond the sheet', (p: CutPlan) => { rootCut(p).at = 5000; }, 'CUT_OUT_OF_RANGE'],
    ['bad axis', (p: CutPlan) => { (rootCut(p) as { axis: string }).axis = 'diagonal'; }, 'CUT_AXIS'],
    ['part larger than its region', (p: CutPlan) => { rootCut(p).at = 300; }, 'PART_REGION_MISMATCH'],
    ['wrong part dimensions', (p: CutPlan) => { const f = rootCut(p).first as Extract<TreeNode, { type: 'cut' }>; (f.first as { width: number }).width = 601; }, 'PART_REGION_MISMATCH'],
    ['unknown part id', (p: CutPlan) => { const f = rootCut(p).first as Extract<TreeNode, { type: 'cut' }>; (f.first as { partId: string }).partId = 'ghost'; }, 'PART_UNKNOWN'],
    ['part removed (quantity 0)', (p: CutPlan) => { const f = rootCut(p).first as Extract<TreeNode, { type: 'cut' }>; f.first = { type: 'offcut' }; }, 'QUANTITY_MISMATCH'],
    ['part duplicated', (p: CutPlan) => { const f = rootCut(p).first as Extract<TreeNode, { type: 'cut' }>; f.second = { type: 'part', partId: 'panel', width: 397, height: 400 }; }, 'PART_DIMENSIONS'],
    ['kerf mismatch', (p: CutPlan) => { p.kerf = 0; }, 'KERF_MISMATCH'],
    ['sheet larger than stock', (p: CutPlan) => { p.layouts[0]!.width = 1100; }, 'STOCK_BOUNDS'],
    ['empty plan', (p: CutPlan) => { p.layouts = []; }, 'PLAN_EMPTY'],
    ['missing node', (p: CutPlan) => { (rootCut(p) as { second: unknown }).second = undefined; }, 'NODE_MALFORMED'],
    ['unknown node type', (p: CutPlan) => { (rootCut(p) as { second: unknown }).second = { type: 'blob' }; }, 'NODE_TYPE'],
    ['duplicate sheet ids', (p: CutPlan) => { p.layouts.push(clone(p.layouts[0]!)); }, 'SHEET_ID_DUPLICATE'],
  ] as Array<[string, (p: CutPlan) => void, string]>)('rejects: %s', (_n, fn, code) => {
    const r = verifyPlan(problem, mutate(fn));
    expect(r.ok).toBe(false);
    expect(codes(r)).toContain(code);
    if (!r.ok) for (const i of r.issues) expect(i.message.length).toBeGreaterThan(10);
  });
  it('rejects a malformed (non-object) plan', () => {
    expect(verifyPlan(problem, null as unknown as CutPlan).ok).toBe(false);
    expect(verifyPlan(problem, {} as unknown as CutPlan).ok).toBe(false);
  });
  it('P13: corrupting any cut position or part dimension of generated plans is always rejected', () => {
    fc.assert(
      fc.property(problemArb, fc.integer({ min: 1, max: 7 }), (problem, delta) => {
        const gen = generated(problem);
        fc.pre(gen.candidates.length > 0);
        const base = gen.candidates[0]!.plan;
        // (a) widen a part by delta: must be rejected
        const a = clone(base);
        const findPart = (n: TreeNode): Extract<TreeNode, { type: 'part' }> | null =>
          n.type === 'part' ? n : n.type === 'cut' ? findPart(n.first) ?? findPart(n.second) : null;
        const pn = findPart(a.layouts[0]!.tree);
        if (pn) {
          pn.width += delta;
          expect(verifyPlan(problem, a).ok).toBe(false);
        }
        // (b) push the root cut out of range: must be rejected
        const b = clone(base);
        const t = b.layouts[0]!.tree;
        if (t.type === 'cut') {
          t.at = 100000 + delta;
          expect(verifyPlan(problem, b).ok).toBe(false);
        }
      }),
      { numRuns: 60 },
    );
  });
});
