import { BP_SCALE } from '../core';
import type { DecisionLedger, LedgerEntry } from './ledger';
import { strCmp } from './matrix';

export type ParetoObjective =
  | 'expectedCost'
  | 'todayCost'
  | 'expectedFutureCost'
  | 'cvar'
  | 'maxRegret'
  | 'kerfArea'
  | 'largestOffcut';

export const DEFAULT_PARETO_OBJECTIVES: ParetoObjective[] = ['expectedCost', 'cvar', 'maxRegret', 'todayCost'];

interface ObjectiveDef {
  label: string;
  sense: 'min' | 'max';
  /** Exact comparable integer. */
  exact: (e: LedgerEntry) => number;
  /** Human value, in minor units / mm². */
  display: (e: LedgerEntry) => number;
}

export const PARETO_OBJECTIVES: Record<ParetoObjective, ObjectiveDef> = {
  expectedCost: { label: 'expected total cost', sense: 'min', exact: (e) => e.expectedTotalCostScaled, display: (e) => e.expectedTotalCostMinor },
  todayCost: { label: 'purchase today', sense: 'min', exact: (e) => e.todayCostMinor, display: (e) => e.todayCostMinor },
  expectedFutureCost: { label: 'expected future purchase', sense: 'min', exact: (e) => e.expectedFutureCostScaled, display: (e) => e.expectedFutureCostScaled / BP_SCALE },
  cvar: { label: 'CVaR (tail cost)', sense: 'min', exact: (e) => e.cvar.numeratorScaled, display: (e) => e.cvar.valueMinor },
  maxRegret: { label: 'maximum regret', sense: 'min', exact: (e) => e.maxRegretMinor, display: (e) => e.maxRegretMinor },
  kerfArea: { label: 'kerf area', sense: 'min', exact: (e) => e.kerfAreaMm2, display: (e) => e.kerfAreaMm2 },
  largestOffcut: { label: 'largest offcut area', sense: 'max', exact: (e) => e.largestOffcutAreaMm2, display: (e) => e.largestOffcutAreaMm2 },
};

export interface ObjectiveComparison {
  objective: ParetoObjective;
  label: string;
  dominator: number;
  dominated: number;
}

export interface DominanceWitness {
  byPlanId: string;
  strictlyBetter: ObjectiveComparison[];
  equal: ObjectiveComparison[];
  explanation: string;
}

export interface ScenarioWitness {
  byPlanId: string;
  /** Outcomes where the dominator is strictly cheaper. */
  strictlyCheaperOutcomeIds: string[];
  explanation: string;
}

export interface ParetoEntry {
  planId: string;
  key: string;
  values: Record<ParetoObjective, number>;
  dominated: boolean;
  /** Most informative dominator (most strict improvements, then engine ranking order). */
  witness: DominanceWitness | null;
  dominatedByPlanIds: string[];
  /** Candidates with an identical objective vector (mutually non-dominating). */
  equivalentPlanIds: string[];
  /**
   * Probability-free dominance: a candidate costing no more in every outcome (all scenarios and
   * "no further order", whatever their probabilities) and strictly less in at least one.
   */
  scenarioWitness: ScenarioWitness | null;
}

export interface ParetoAnalysis {
  objectives: ParetoObjective[];
  frontierPlanIds: string[];
  entries: ParetoEntry[];
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function analyzePareto(ledger: DecisionLedger, objectives: ParetoObjective[] = DEFAULT_PARETO_OBJECTIVES): ParetoAnalysis {
  const objs = [...new Set(objectives)];
  if (objs.length === 0) throw new RangeError('analyzePareto: at least one objective is required');
  const es = ledger.entries;
  const better = (o: ParetoObjective, a: LedgerEntry, b: LedgerEntry) => {
    const d = PARETO_OBJECTIVES[o];
    return d.sense === 'min' ? d.exact(a) < d.exact(b) : d.exact(a) > d.exact(b);
  };
  const equal = (o: ParetoObjective, a: LedgerEntry, b: LedgerEntry) => PARETO_OBJECTIVES[o].exact(a) === PARETO_OBJECTIVES[o].exact(b);
  const dominates = (a: LedgerEntry, b: LedgerEntry) =>
    objs.every((o) => better(o, a, b) || equal(o, a, b)) && objs.some((o) => better(o, a, b));
  const cmpObj = (o: ParetoObjective, a: LedgerEntry, b: LedgerEntry): ObjectiveComparison => ({
    objective: o,
    label: PARETO_OBJECTIVES[o].label,
    dominator: PARETO_OBJECTIVES[o].display(a),
    dominated: PARETO_OBJECTIVES[o].display(b),
  });

  // Every outcome that has a cost for both (zero-probability scenarios included when feasible).
  const scenarioDominates = (a: LedgerEntry, b: LedgerEntry): string[] | null => {
    const strict: string[] = [];
    for (const oa of a.outcomes) {
      const ob = b.outcomes.find((x) => x.outcomeId === oa.outcomeId)!;
      if (oa.totalCostMinor === null || ob.totalCostMinor === null) {
        if (oa.totalCostMinor !== ob.totalCostMinor) return null;
        continue;
      }
      if (oa.totalCostMinor > ob.totalCostMinor) return null;
      if (oa.totalCostMinor < ob.totalCostMinor) strict.push(oa.outcomeId);
    }
    // "No further order" is always a possible state even when it carries 0 bp.
    if (!a.outcomes.some((o) => o.residual)) {
      if (a.todayCostMinor > b.todayCostMinor) return null;
      if (a.todayCostMinor < b.todayCostMinor) strict.push('none');
    }
    return strict.length > 0 ? strict : null;
  };

  const entries: ParetoEntry[] = es.map((b) => {
    const doms = es.filter((a) => a !== b && dominates(a, b));
    let witness: DominanceWitness | null = null;
    if (doms.length > 0) {
      const w = doms.reduce((best, a) =>
        objs.filter((o) => better(o, a, b)).length > objs.filter((o) => better(o, best, b)).length ? a : best,
      );
      const sb = objs.filter((o) => better(o, w, b)).map((o) => cmpObj(o, w, b));
      const eq = objs.filter((o) => equal(o, w, b)).map((o) => cmpObj(o, w, b));
      witness = {
        byPlanId: w.planId,
        strictlyBetter: sb,
        equal: eq,
        explanation:
          `"${b.planId}" is dominated by "${w.planId}": ` +
          sb.map((c) => `${c.label} ${fmt(c.dominator)} vs ${fmt(c.dominated)}`).join(', ') +
          (eq.length > 0 ? `; equal ${eq.map((c) => `${c.label} (${fmt(c.dominator)})`).join(', ')}` : '') +
          '.',
      };
    }
    let scenarioWitness: ScenarioWitness | null = null;
    for (const a of es) {
      if (a === b) continue;
      const strict = scenarioDominates(a, b);
      if (strict) {
        scenarioWitness = {
          byPlanId: a.planId,
          strictlyCheaperOutcomeIds: strict,
          explanation: `"${a.planId}" costs no more than "${b.planId}" in every outcome and less in ${strict.map((s) => `"${s}"`).join(', ')}, whatever the probabilities.`,
        };
        break;
      }
    }
    const values = Object.fromEntries(objs.map((o) => [o, PARETO_OBJECTIVES[o].display(b)])) as Record<ParetoObjective, number>;
    return {
      planId: b.planId,
      key: b.key,
      values,
      dominated: doms.length > 0,
      witness,
      dominatedByPlanIds: doms.map((d) => d.planId).sort(strCmp),
      equivalentPlanIds: es.filter((a) => a !== b && objs.every((o) => equal(o, a, b))).map((a) => a.planId).sort(strCmp),
      scenarioWitness,
    };
  });
  return { objectives: objs, frontierPlanIds: entries.filter((e) => !e.dominated).map((e) => e.planId), entries };
}
