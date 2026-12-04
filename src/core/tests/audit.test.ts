import { describe, expect, it } from 'vitest';
import {
  fixtureAFuture,
  fixtureAHorizontalFirst,
  fixtureAProblem,
  fixtureBProblem,
  fixtureBScenarioX,
  fixtureBScenarioY,
} from '../fixtures';
import { generatePlans } from '../generator';
import { allocateFutureParts, findFuturePlacement, remainingOffcuts } from '../inventory';
import { runEngine } from '../pipeline';
import { rankCandidates } from '../ranking';
import { evaluateCandidate, validateScenarios } from '../scenarios';
import type { CutPlan, CutProblem, FutureScenario, VerificationResult } from '../types';
import { validateProblem, verifyPlan } from '../verifier';
import { handleWorkerMessage, type WorkerResponse } from '../worker/protocol';

type Ok = Extract<VerificationResult, { ok: true }>;
const ok = (p: CutProblem, plan: CutPlan): Ok => {
  const r = verifyPlan(p, plan);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r;
};

describe('Audit C1: search-limit exhaustion vs geometric infeasibility', () => {
  const five: CutProblem = { stock: { width: 10, height: 10, costMinor: 1 }, parts: [{ id: 'a', width: 10, height: 10, quantity: 5, canRotate: false }], kerf: 0 };
  it('maxSheets exhaustion is reported as a search limit', () => {
    const r = generatePlans(five);
    expect(r.candidates).toHaveLength(0);
    expect(r.status).toBe('search-limit');
    expect(r.limitHit).toBe('maxSheets');
    expect(r.errors[0]).toMatch(/search limit/);
  });
  it('raising the limit finds the plan', () => {
    const r = generatePlans(five, { maxSheets: 5 });
    expect(r.status).toBe('ok');
    expect(r.candidates).toHaveLength(1);
    expect(ok(five, r.candidates[0]!.plan).metrics.newSheetsUsed).toBe(5);
  });
  it('a part that cannot fit any sheet is infeasible, with no limit hit', () => {
    const r = generatePlans({ ...five, parts: [{ id: 'a', width: 20, height: 20, quantity: 1, canRotate: true }] });
    expect(r.status).toBe('infeasible');
    expect(r.limitHit).toBeNull();
  });
  it('invalid input and instance cap have their own status', () => {
    expect(generatePlans({ ...five, kerf: -1 }).status).toBe('invalid-input');
    const r = generatePlans(five, { maxPartInstances: 3 });
    expect(r.status).toBe('search-limit');
    expect(r.limitHit).toBe('maxPartInstances');
  });
  it('beam truncation is reported with limitHit "beam"', () => {
    const r = generatePlans(fixtureBProblem, { beamWidth: 3 });
    expect(r.truncated).toBe(true);
    expect(r.limitsHit).toContain('beam');
  });
});

describe('Audit C3 + provenance: collision-safe offcut ids and absolute geometry', () => {
  const problem: CutProblem = {
    stock: { width: 100, height: 100, costMinor: 1 },
    parts: [{ id: 'a', width: 50, height: 100, quantity: 1, canRotate: false }],
    kerf: 0,
    inventory: [{ id: 'sheet-1/o0', width: 10, height: 10 }, { id: 'r:sheet-1/o0', width: 5, height: 5 }],
  };
  const gen = generatePlans(problem);
  it('remaining offcut ids are unique and never equal an inventory id', () => {
    expect(gen.status).toBe('ok');
    for (const c of gen.candidates) {
      const rem = remainingOffcuts(problem, ok(problem, c.plan));
      const ids = rem.map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((i) => i === 'sheet-1/o0' || i === 'r:sheet-1/o0').length).toBeLessThanOrEqual(2);
      const produced = rem.filter((r) => r.sheetId !== undefined);
      for (const p of produced) expect(problem.inventory!.some((i) => i.id === p.id)).toBe(false);
    }
  });
  it('remaining offcuts can be fed back as the next order inventory', () => {
    const c = gen.candidates[0]!;
    const rem = remainingOffcuts(problem, ok(problem, c.plan), 'order2');
    expect(validateProblem({ ...problem, inventory: rem })).toEqual([]);
    expect(generatePlans({ ...problem, inventory: rem }).status).toBe('ok');
  });
  it('consuming one offcut never consumes a look-alike id', () => {
    const inv = [{ id: 'sheet-1/o0', width: 100, height: 50 }, { id: 'r:sheet-1/o0', width: 100, height: 50 }];
    const part = { width: 90, height: 40, canRotate: false };
    const r = allocateFutureParts(inv, [part, part], { width: 10, height: 10, costMinor: 7 }, 0);
    expect(r.consumedOffcutIds.sort()).toEqual(['r:sheet-1/o0', 'sheet-1/o0']);
    expect(r.additionalCostMinor).toBe(0);
  });
  it('offcuts keep source sheet id and absolute coordinates', () => {
    const rem = remainingOffcuts(problem, ok(problem, gen.candidates[0]!.plan)).filter((r) => r.sheetId);
    expect(rem).toHaveLength(1);
    expect(rem[0]).toMatchObject({ sheetId: 'sheet-1', x: 50, y: 0, width: 50, height: 100 });
  });
  it('future placement carries source sheet, region and absolute part rectangle (fixture A)', () => {
    const v = ok(fixtureAProblem, fixtureAHorizontalFirst);
    const rem = remainingOffcuts(fixtureAProblem, v);
    const p = findFuturePlacement(rem, fixtureAFuture.part, fixtureAProblem.stock, fixtureAProblem.kerf);
    if (p.kind !== 'existing-offcut') throw new Error('expected existing offcut');
    expect(p.sheetId).toBe('s1');
    expect(p.region).toEqual({ x: 0, y: 403, w: 1000, h: 397 });
    expect(p.partRect).toEqual({ x: 0, y: 403, w: 900, h: 350 });
  });
  it('new-stock placement is on a fresh sheet', () => {
    const p = findFuturePlacement([], { width: 300, height: 200, canRotate: false }, { width: 1000, height: 800, costMinor: 5 }, 3);
    if (p.kind !== 'new-stock') throw new Error('expected new stock');
    expect(p.sheetId).toBeNull();
    expect(p.region).toEqual({ x: 0, y: 0, w: 1000, h: 800 });
    expect(p.partRect).toEqual({ x: 0, y: 0, w: 300, h: 200 });
  });
  it('verifier rejects sheet ids that could make offcut ids ambiguous', () => {
    const plan = clonePlan(fixtureAHorizontalFirst);
    plan.layouts[0]!.sheetId = 'a/o1';
    expect(verifyPlan(fixtureAProblem, plan).ok).toBe(false);
  });
});

function clonePlan(p: CutPlan): CutPlan {
  return structuredClone(p);
}

describe('Audit C4: expected regret is a constant shift; ties break on maximum regret', () => {
  const gen = generatePlans(fixtureBProblem);
  const sc = [fixtureBScenarioX(5000), fixtureBScenarioY(5000)];
  const r = rankCandidates(fixtureBProblem, gen.candidates, sc);
  if (!r.ok) throw new Error('rank failed');
  it('cost minus expected regret is identical for every candidate', () => {
    const shifts = new Set(r.ranked.map((x) => x.expectedCostScaled - x.expectedRegretScaled));
    expect(shifts.size).toBe(1);
  });
  it('within equal expected cost, maximum regret never decreases down the list', () => {
    for (let i = 1; i < r.ranked.length; i++) {
      const a = r.ranked[i - 1]!;
      const b = r.ranked[i]!;
      if (a.expectedCostScaled === b.expectedCostScaled) expect(b.maxRegretMinor).toBeGreaterThanOrEqual(a.maxRegretMinor);
    }
  });
});

describe('Audit C5: irreplaceable inventory is preserved; infeasibility is per candidate', () => {
  const problem: CutProblem = {
    stock: { width: 1000, height: 800, costMinor: 100 },
    parts: [{ id: 'a', width: 500, height: 400, quantity: 1, canRotate: false }],
    kerf: 0,
    inventory: [{ id: 'big', width: 2000, height: 500 }],
  };
  const scen: FutureScenario[] = [{ id: 'S', label: 'long', probabilityBp: 5000, part: { width: 1800, height: 500, canRotate: false } }];
  const gen = generatePlans(problem);
  it('generator also produces plans that leave the oversized offcut untouched', () => {
    const kinds = gen.candidates.map((c) => c.plan.layouts.map((l) => l.source.kind).sort().join(','));
    expect(kinds).toContain('new-stock');
    expect(kinds.some((k) => k.includes('inventory'))).toBe(true);
  });
  it('ranking keeps feasible candidates and excludes the others instead of aborting', () => {
    const r = rankCandidates(problem, gen.candidates, scen);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.ranked.length).toBeGreaterThan(0);
    expect(r.excluded.length).toBeGreaterThan(0);
    for (const x of r.ranked) {
      const plan = gen.candidates.find((c) => c.plan.id === x.planId)!.plan;
      expect(plan.layouts.every((l) => l.source.kind === 'new-stock')).toBe(true);
    }
    expect(r.ranked[0]!.expectedCostScaled).toBe(100 * 10000);
    expect(r.excluded.every((e) => e.reason === 'infeasible-from-stock')).toBe(true);
  });
  it('reason is "after-plan" when new stock could have produced the scenario', () => {
    const p2: CutProblem = { ...problem, stock: { width: 2000, height: 600, costMinor: 100 }, inventory: undefined,
      parts: [{ id: 'a', width: 2000, height: 600, quantity: 1, canRotate: false }] };
    const g2 = generatePlans(p2);
    const r = rankCandidates(p2, g2.candidates, [{ id: 'S', label: '', probabilityBp: 10000, part: { width: 100, height: 100, canRotate: false } }]);
    // the plan consumes the only sheet entirely, but a new sheet can host S, so it is feasible at the cost of a purchase
    if (!r.ok) throw new Error('rank failed');
    expect(r.excluded).toHaveLength(0);
    expect(r.ranked[0]!.expectedCostScaled).toBe(200 * 10000);
  });
  it('when every candidate is infeasible, the error distinguishes from-stock', () => {
    const r = rankCandidates(fixtureBProblem, generatePlans(fixtureBProblem).candidates, [
      { id: 'huge', label: '', probabilityBp: 5000, part: { width: 2000, height: 2000, canRotate: true } },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]!.code).toBe('SCENARIO_INFEASIBLE');
  });
});

describe('Regression: property-test counterexample seed 1461109444 (P10 vs null regret)', () => {
  it('0% infeasible scenario gives null regret for every candidate and does not break ranking', () => {
    const problem: CutProblem = {
      stock: { width: 30, height: 30, costMinor: 0 },
      parts: [{ id: 'p0', width: 5, height: 5, quantity: 1, canRotate: false }],
      kerf: 0,
    };
    const gen = generatePlans(problem, { beamWidth: 300 });
    const r = rankCandidates(problem, gen.candidates, [{ id: 's', label: 's', probabilityBp: 0, part: { width: 31, height: 31, canRotate: true } }]);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    for (const x of r.ranked) expect(x.regretByScenario['s']).toBeNull();
  });
});

describe('Audit C6: zero-probability infeasible scenario has null regret', () => {
  it('regret is null, not 0', () => {
    const gen = generatePlans(fixtureBProblem);
    const sc: FutureScenario[] = [
      fixtureBScenarioX(10000),
      { id: 'Z', label: 'z', probabilityBp: 0, part: { width: 5000, height: 5000, canRotate: false } },
    ];
    const r = rankCandidates(fixtureBProblem, gen.candidates, sc);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    for (const x of r.ranked) expect(x.regretByScenario['Z']).toBeNull();
    expect(r.ranked[0]!.expectedCostScaled).toBeGreaterThan(0);
  });
});

describe('Audit C7: safe-integer bounds', () => {
  const base: CutProblem = { stock: { width: 1, height: 1, costMinor: 1 }, parts: [{ id: 'a', width: 1, height: 1, quantity: 1, canRotate: false }], kerf: 0 };
  it('rejects costs, dimensions and quantities beyond the bounds', () => {
    expect(validateProblem({ ...base, stock: { width: 1, height: 1, costMinor: 3e15 } }).map((i) => i.code)).toContain('STOCK_COST');
    expect(validateProblem({ ...base, stock: { width: 100001, height: 1, costMinor: 1 } }).map((i) => i.code)).toContain('STOCK_WIDTH');
    expect(validateProblem({ ...base, parts: [{ ...base.parts[0]!, quantity: 1001 }] }).map((i) => i.code)).toContain('PART_QUANTITY');
    expect(generatePlans({ ...base, stock: { width: 1, height: 1, costMinor: 3e15 } }).status).toBe('invalid-input');
  });
  it('accepts the maximum cost and keeps expected cost a safe integer', () => {
    const p = { ...base, stock: { width: 1, height: 1, costMinor: 1_000_000_000 } };
    const g = generatePlans(p);
    const e = evaluateCandidate(p, g.candidates[0]!.plan, [{ id: 'S', label: '', probabilityBp: 3333, part: { width: 1, height: 1, canRotate: false } }]);
    if (!e.ok) throw new Error('x');
    expect(Number.isSafeInteger(e.evaluation.expectedCostScaled)).toBe(true);
  });
  it('scenario canRotate must be boolean and part dimensions bounded', () => {
    const s = fixtureBScenarioX(100);
    expect(validateScenarios([{ ...s, part: { ...s.part, canRotate: 'yes' as unknown as boolean } }]).length).toBeGreaterThan(0);
    expect(validateScenarios([{ ...s, part: { width: 100001, height: 5, canRotate: true } }]).length).toBeGreaterThan(0);
  });
});

describe('Collision-safe canonical keys', () => {
  it('part ids containing key delimiters do not change the candidate set', () => {
    const mk = (id: string): CutProblem => ({
      stock: { width: 60, height: 40, costMinor: 1 },
      parts: [{ id, width: 20, height: 10, quantity: 2, canRotate: true }],
      kerf: 1,
    });
    const plain = generatePlans(mk('a'));
    const odd = generatePlans(mk('a";|#@:P'));
    expect(odd.candidates.length).toBe(plain.candidates.length);
    expect(new Set(odd.candidates.map((c) => c.key)).size).toBe(odd.candidates.length);
  });
  it('inventory ids containing delimiters keep candidates distinct', () => {
    const p: CutProblem = {
      stock: { width: 60, height: 40, costMinor: 1 },
      parts: [{ id: 'p', width: 20, height: 10, quantity: 1, canRotate: false }],
      kerf: 1,
      inventory: [{ id: 'x|y#z', width: 30, height: 30 }, { id: 'x', width: 30, height: 30 }],
    };
    const g = generatePlans(p);
    expect(new Set(g.candidates.map((c) => c.key)).size).toBe(g.candidates.length);
    expect(g.candidates.length).toBeGreaterThan(1);
  });
});

describe('Bounded search and worker protocol', () => {
  const heavy: CutProblem = {
    stock: { width: 2440, height: 1220, costMinor: 1 },
    kerf: 3,
    parts: [
      { id: 'a', width: 600, height: 400, quantity: 4, canRotate: true },
      { id: 'b', width: 300, height: 250, quantity: 4, canRotate: true },
      { id: 'c', width: 500, height: 500, quantity: 4, canRotate: true },
      { id: 'd', width: 200, height: 700, quantity: 4, canRotate: true },
    ],
  };
  it('C9: 16 instances finish quickly under deterministic caps, report the limit, and verify', () => {
    const opts = { beamWidth: 60, maxChildrenPerLevel: 1500 };
    const t = Date.now();
    const a = generatePlans(heavy, opts);
    const elapsed = Date.now() - t;
    expect(elapsed).toBeLessThan(10000);
    expect(a.limitHit).not.toBeNull();
    expect(a.truncated).toBe(true);
    expect(a.candidates.length).toBeGreaterThan(0);
    for (const c of a.candidates) expect(verifyPlan(heavy, c.plan).ok).toBe(true);
    expect(generatePlans(heavy, opts)).toEqual(a);
  });
  it('time budget degrades to a narrow beam and still returns plans', () => {
    const small: CutProblem = { ...heavy, parts: heavy.parts.map((p) => ({ ...p, quantity: 2 })) };
    const r = generatePlans(small, { timeBudgetMs: 0 });
    expect(r.limitsHit).toContain('time');
    expect(r.candidates.length).toBeGreaterThan(0);
  });
  it('reports progress per level', () => {
    const seen: number[] = [];
    generatePlans(fixtureBProblem, { onProgress: (p) => seen.push(p.level) });
    expect(seen).toEqual([1, 2]);
  });
  it('worker message handler returns progress then a result matching the direct pipeline', () => {
    const posted: WorkerResponse[] = [];
    const request = { problem: fixtureBProblem, scenarios: [fixtureBScenarioX(7500), fixtureBScenarioY(2500)] };
    handleWorkerMessage({ type: 'run', id: 7, request }, (r) => posted.push(r));
    expect(posted.map((p) => p.type)).toEqual(['progress', 'progress', 'result']);
    const last = posted[2]!;
    if (last.type !== 'result') throw new Error('no result');
    expect(last.id).toBe(7);
    expect(JSON.parse(JSON.stringify(last.output))).toEqual(JSON.parse(JSON.stringify(runEngine(request))));
    expect(Object.keys(last.output.verification).length).toBe(last.output.generation.candidates.length);
  });
  it('worker handler reports errors instead of throwing', () => {
    const posted: WorkerResponse[] = [];
    handleWorkerMessage({ type: 'run', id: 1, request: null as never }, (r) => posted.push(r));
    expect(posted[0]!.type).toBe('error');
  });
  it('pipeline surfaces generation failure as ranking issues', () => {
    const out = runEngine({ problem: { ...fixtureBProblem, kerf: -1 }, scenarios: [] });
    expect(out.ranking.ok).toBe(false);
    expect(out.generation.status).toBe('invalid-input');
  });
});

describe('Audit items deferred (out of scope for Phase 2A)', () => {
  it.todo('C2: optimal (matching) allocation of multi-part futures to offcuts');
  it.todo('C8: warn on purchased sheets that hold no parts');
});
