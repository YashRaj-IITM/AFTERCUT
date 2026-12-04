import type { CutPlan, CutProblem, FutureScenario, RankedCandidate } from '../core';

/**
 * Typed integration contracts for Claude Code's forthcoming `src/decision` modules:
 * - Material Capability Map
 * - Decision Ledger
 * - EVPI (Expected Value of Perfect Information)
 * - Decision Atlas
 *
 * The UI never fabricates values for these modules; when `DecisionModuleBundle` is null
 * or a field is undefined, the UI renders honest integration placeholders wired to these contracts.
 */

export interface MaterialCapabilityPoint {
  width: number;
  height: number;
  feasibleOnOffcuts: boolean;
  additionalCostMinor: number;
}

export interface MaterialCapabilityMapData {
  planId: string;
  maxFeasibleWidthMm: number;
  maxFeasibleHeightMm: number;
  envelopeAreaMm2: number;
  gridStepMm?: number;
  points?: MaterialCapabilityPoint[];
  summaryLabel?: string;
}

export interface EvpiBreakdown {
  expectedCostWithImperfectInfoMinor: number;
  expectedCostWithPerfectInfoMinor: number;
  evpiMinor: number;
  dominantUncertaintyScenarioId?: string;
}

export interface DecisionLedgerEntry {
  id: string;
  timestampIso: string;
  chosenPlanId: string;
  alternativePlanId?: string;
  expectedCostMinor: number;
  maxRegretMinor: number;
  rationale: string;
  verifiedOk: boolean;
}

export interface DecisionAtlasRegime {
  id: string;
  winningPlanId: string;
  probabilityRangeLabel: string;
  minBp: number;
  maxBp: number;
}

export interface DecisionAtlasData {
  regimes: DecisionAtlasRegime[];
  crossoverProbabilitiesBp: number[];
}

export interface DecisionModuleBundle {
  capabilityMaps?: Record<string, MaterialCapabilityMapData>;
  evpi?: EvpiBreakdown;
  ledger?: DecisionLedgerEntry[];
  atlas?: DecisionAtlasData;
}

export interface DecisionIntegrationContext {
  problem: CutProblem;
  scenarios: FutureScenario[];
  ranked: RankedCandidate[];
  plans: CutPlan[];
  externalModules: DecisionModuleBundle | null;
}
