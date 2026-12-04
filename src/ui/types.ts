import type { CutPlan, CutProblem, FutureScenario, PlacedOffcut, PlacedPart, RankedCandidate, Rect } from '../core';

export type NavTab = 'compare' | 'capability' | 'decisions' | 'verify';

export type UiMode = 'explore' | 'lab';

export type PresetId = 'fixture-b' | 'fixture-a' | 'custom';

export interface PresetDefinition {
  id: Exclude<PresetId, 'custom'>;
  name: string;
  shortName: string;
  subtitle: string;
  problem: CutProblem;
  scenarios: FutureScenario[];
  description: string;
}

export interface PersistedLabState {
  version: 1;
  uiMode: UiMode;
  presetId: PresetId;
  /** Last explicitly chosen built-in preset, used by Reset when currently in custom edits. */
  basePresetId?: Exclude<PresetId, 'custom'>;
  activeTab: NavTab;
  problem: CutProblem;
  scenarios: FutureScenario[];
  selectedPlanAId: string | null;
  selectedPlanBId: string | null;
  activeGhostScenarioId: string | null;
  replaySpeed: 0.5 | 1 | 2;
  /** Canonical key of the single plan whose offcuts were physically committed to shop inventory. */
  committedPlanKey: string | null;
}

export interface HoveredElement {
  kind: 'part' | 'offcut' | 'kerf' | 'ghost';
  sheetId: string;
  label: string;
  rect: Rect;
  rotated?: boolean;
  meta?: string;
}

export interface PlanBundle {
  plan: CutPlan;
  key: string;
  ranked: RankedCandidate;
  label: string;
  parts: PlacedPart[];
  offcuts: PlacedOffcut[];
  kerfStrips: Array<{ sheetId: string; rect: Rect }>;
}
