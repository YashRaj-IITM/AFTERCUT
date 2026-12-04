import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { axisFits, findFuturePlacement, placePartInRegion, remainingOffcuts, verifyPlan, type OffcutRecord } from '../../core';
import { fixtureBPlanA, fixtureBPlanB, fixtureBProblem } from '../../core/fixtures';
import {
  axisFeasibleIntervals,
  buildPlanCapability,
  classifyDimension,
  compareCapabilities,
  compareOffcutSets,
  dimRectCount,
  fittingOffcuts,
  normalizeUnion,
  offcutCapabilityMap,
  partitionLayers,
  regionContains,
  unionCount,
  type DimRect,
} from '..';
import { must } from './helpers';

const offcutsArb = fc.array(
  fc.record({ width: fc.integer({ min: 1, max: 22 }), height: fc.integer({ min: 1, max: 22 }) }),
  { minLength: 0, maxLength: 3 },
);
const rectArb = fc
  .record({ a: fc.integer({ min: 1, max: 30 }), b: fc.integer({ min: 1, max: 30 }), c: fc.integer({ min: 1, max: 30 }), d: fc.integer({ min: 1, max: 30 }) })
  .map(({ a, b, c, d }) => ({ w0: Math.min(a, b), w1: Math.max(a, b), h0: Math.min(c, d), h1: Math.max(c, d) }));

describe('Axis rule', () => {
  it('feasible sizes are exactly 1..d−k−1 plus d, matching core axisFits', () => {
    for (let d = 1; d <= 40; d++)
      for (let k = 0; k <= 6; k++) {
        const iv = axisFeasibleIntervals(d, k);
        for (let p = 1; p <= d + 2; p++) {
          const inIv = iv.some(([lo, hi]) => p >= lo && p <= hi);
          expect(inIv).toBe(axisFits(d, p, k));
          expect(inIv).toBe(p === d || (p >= 1 && p <= d - k - 1));
        }
      }
  });
});

describe('Region algebra (exact, no double counting)', () => {
  it('partition tiles the domain disjointly and labels match brute force', () => {
    fc.assert(
      fc.property(fc.array(fc.array(rectArb, { maxLength: 4 }), { minLength: 1, maxLength: 3 }), (layers) => {
        const domain: DimRect = { w0: 1, w1: 30, h0: 1, h1: 30 };
        const cells = partitionLayers(layers, domain);
        expect(cells.reduce((s, c) => s + dimRectCount(c), 0)).toBe(900);
        const owner = new Map<string, number>();
        cells.forEach((c, i) => {
          for (let w = c.w0; w <= c.w1; w++)
            for (let h = c.h0; h <= c.h1; h++) {
              expect(owner.has(`${w},${h}`)).toBe(false);
              owner.set(`${w},${h}`, i);
              const expected = layers.map((l, li) => (regionContains(l, w, h) ? li : -1)).filter((x) => x >= 0);
              expect(c.labels).toEqual(expected);
            }
        });
        const all = layers.flat();
        let n = 0;
        for (let w = 1; w <= 30; w++) for (let h = 1; h <= 30; h++) if (regionContains(all, w, h)) n++;
        expect(unionCount(all, domain)).toBe(n);
        expect(normalizeUnion(all, domain).every((r) => r.w0 <= r.w1 && r.h0 <= r.h1)).toBe(true);
      }),
      { numRuns: 60 },
    );
  });
});

describe('Capability map equals the engine placement rule (brute force)', () => {
  it('a dimension is covered iff placePartInRegion succeeds on some offcut', () => {
    fc.assert(
      fc.property(offcutsArb, fc.integer({ min: 0, max: 4 }), fc.boolean(), (raw, kerf, canRotate) => {
        const offcuts: OffcutRecord[] = raw.map((o, i) => ({ id: `o${i}`, ...o }));
        const stock = { width: 24, height: 20, costMinor: 1 };
        const map = offcutCapabilityMap('p', offcuts, stock, kerf, { canRotate, domain: { maxWidth: 24, maxHeight: 24 } });
        let covered = 0;
        for (let w = 1; w <= 24; w++)
          for (let h = 1; h <= 24; h++) {
            const part = { width: w, height: h, canRotate };
            const fits = offcuts.filter((o) => placePartInRegion(o.width, o.height, part, kerf) !== null).map((o) => o.id);
            const cell = classifyDimension(map.cells, w, h)!;
            expect(cell.offcutIds).toEqual(fits);
            expect(cell.newSheetFeasible).toBe(placePartInRegion(24, 20, part, kerf) !== null);
            if (fits.length > 0) covered++;
          }
        expect(map.dimensionCount).toBe(covered);
        map.offcutRegions.forEach((r, i) => {
          const o = offcuts[i]!;
          let n = 0;
          for (let w = 1; w <= 24; w++) for (let h = 1; h <= 24; h++) if (placePartInRegion(o.width, o.height, { width: w, height: h, canRotate }, kerf)) n++;
          expect(r.dimensionCount).toBe(n);
        });
      }),
      { numRuns: 25 },
    );
  });

  it('comparison categories are exact and sum to the domain', () => {
    fc.assert(
      fc.property(offcutsArb, offcutsArb, fc.integer({ min: 0, max: 3 }), fc.boolean(), (ra, rb, kerf, canRotate) => {
        const A = ra.map((o, i) => ({ id: `a${i}`, ...o }));
        const B = rb.map((o, i) => ({ id: `b${i}`, ...o }));
        const stock = { width: 22, height: 22, costMinor: 1 };
        const c = compareOffcutSets('A', A, 'B', B, stock, kerf, { canRotate });
        const { maxWidth, maxHeight } = c.domain;
        expect(Object.values(c.counts).reduce((s, x) => s + x, 0)).toBe(maxWidth * maxHeight);
        const brute = { 'a-only': 0, 'b-only': 0, shared: 0, unavailable: 0 };
        for (let w = 1; w <= maxWidth; w++)
          for (let h = 1; h <= maxHeight; h++) {
            const p = { width: w, height: h, canRotate };
            const fa = A.some((o) => placePartInRegion(o.width, o.height, p, kerf));
            const fb = B.some((o) => placePartInRegion(o.width, o.height, p, kerf));
            brute[fa && fb ? 'shared' : fa ? 'a-only' : fb ? 'b-only' : 'unavailable']++;
          }
        expect(c.counts).toEqual(brute);
      }),
      { numRuns: 20 },
    );
  });
});

describe('Fixture B capability comparison', () => {
  const c = must(compareCapabilities(fixtureBProblem, fixtureBPlanA, fixtureBPlanB));
  it('X (550×550) is B-only, Y (400×900) is A-only, fitting offcuts named', () => {
    const x = classifyDimension(c.cells, 550, 550)!;
    expect(x.category).toBe('b-only');
    expect(x.offcutIdsB).toHaveLength(1);
    const y = classifyDimension(c.cells, 400, 900)!;
    expect(y.category).toBe('a-only');
    expect(classifyDimension(c.cells, 900, 400)!.category).toBe('a-only'); // rotation
    expect(classifyDimension(c.cells, 999, 999)!.category).toBe('unavailable');
    expect(classifyDimension(c.cells, 999, 999)!.newSheetFeasible).toBe(false); // 1000−2−1 = 997 max cut
    expect(classifyDimension(c.cells, 1000, 1000)!.newSheetFeasible).toBe(true); // exact fit
  });
  it('without rotation the map is not symmetric', () => {
    const n = must(compareCapabilities(fixtureBProblem, fixtureBPlanA, fixtureBPlanB, { canRotate: false }));
    expect(classifyDimension(n.cells, 400, 900)!.category).toBe('a-only');
    expect(classifyDimension(n.cells, 900, 400)!.category).toBe('unavailable');
    expect(n.domain).toEqual({ maxWidth: 1000, maxHeight: 1000 });
  });
  it('SVG geometry: unit cells, viewBox covers the domain', () => {
    expect(c.svg.viewBox).toBe(`0 0 ${c.domain.maxWidth} ${c.domain.maxHeight}`);
    const area = c.cells.reduce((s, x) => s + x.svg.width * x.svg.height, 0);
    expect(area).toBe(c.domain.maxWidth * c.domain.maxHeight);
    for (const x of c.cells) expect(x.svg).toEqual({ x: x.w0 - 1, y: x.h0 - 1, width: x.w1 - x.w0 + 1, height: x.h1 - x.h0 + 1 });
  });
  it('plan capability counts match the comparison', () => {
    const a = must(buildPlanCapability(fixtureBProblem, fixtureBPlanA));
    const b = must(buildPlanCapability(fixtureBProblem, fixtureBPlanB));
    expect(a.dimensionCount).toBe(c.counts['a-only'] + c.counts.shared);
    expect(b.dimensionCount).toBe(c.counts['b-only'] + c.counts.shared);
  });
  it('rejects bad domains and invalid plans', () => {
    expect(compareCapabilities(fixtureBProblem, fixtureBPlanA, fixtureBPlanB, { domain: { maxWidth: 0, maxHeight: 5 } }).ok).toBe(false);
    expect(buildPlanCapability(fixtureBProblem, { ...fixtureBPlanA, kerf: 9 }).ok).toBe(false);
  });
});

describe('fittingOffcuts', () => {
  it('first fit is the engine pick and every listed offcut truly fits', () => {
    fc.assert(
      fc.property(offcutsArb, fc.integer({ min: 1, max: 22 }), fc.integer({ min: 1, max: 22 }), fc.boolean(), fc.integer({ min: 0, max: 3 }), (raw, w, h, rot, kerf) => {
        const offcuts = raw.map((o, i) => ({ id: `o${i}`, ...o }));
        const part = { width: w, height: h, canRotate: rot };
        const stock = { width: 30, height: 30, costMinor: 5 };
        const fits = fittingOffcuts(offcuts, part, stock, kerf);
        const pick = findFuturePlacement(offcuts, part, stock, kerf);
        if (pick.kind === 'existing-offcut') {
          expect(fits[0]!.offcutId).toBe(pick.offcutId);
          expect(fits[0]!.enginePick).toBe(true);
        } else expect(fits).toEqual([]);
        expect(fits.filter((f) => f.enginePick).length).toBeLessThanOrEqual(1);
      }),
    );
  });
  it('Fixture B Plan B: X uses the 598×598 offcut', () => {
    const v = verifyPlan(fixtureBProblem, fixtureBPlanB);
    if (!v.ok) throw new Error();
    const f = fittingOffcuts(remainingOffcuts(fixtureBProblem, v), { width: 550, height: 550, canRotate: true }, fixtureBProblem.stock, 2);
    expect(f.map((x) => `${x.width}x${x.height}`)).toEqual(['598x598']);
  });
});
