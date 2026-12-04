import { PRESET_FIXTURE_B, cloneProblem, cloneScenarios } from './presets';
import type { NavTab, PersistedLabState, PresetId, UiMode } from './types';

const STORAGE_KEY = 'aftercut.lab.v1';

const VALID_TABS: ReadonlySet<NavTab> = new Set(['compare', 'capability', 'decisions', 'verify']);
const VALID_MODES: ReadonlySet<UiMode> = new Set(['explore', 'lab']);
const VALID_PRESETS: ReadonlySet<PresetId> = new Set(['fixture-b', 'fixture-a', 'custom']);
const VALID_SPEEDS: ReadonlySet<number> = new Set([0.5, 1, 2]);

export function defaultLabState(): PersistedLabState {
  return {
    version: 1,
    uiMode: 'explore',
    presetId: 'fixture-b',
    activeTab: 'compare',
    problem: cloneProblem(PRESET_FIXTURE_B.problem),
    scenarios: cloneScenarios(PRESET_FIXTURE_B.scenarios),
    selectedPlanAId: null,
    selectedPlanBId: null,
    activeGhostScenarioId: PRESET_FIXTURE_B.scenarios[0]?.id ?? null,
    replaySpeed: 1,
    committedPlanKey: null,
  };
}

export function loadLabState(): PersistedLabState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaultLabState();
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultLabState();
    const parsed = JSON.parse(raw) as Partial<PersistedLabState>;
    if (!parsed || parsed.version !== 1 || !parsed.problem || !Array.isArray(parsed.scenarios)) {
      return defaultLabState();
    }
    const uiMode: UiMode = parsed.uiMode && VALID_MODES.has(parsed.uiMode) ? parsed.uiMode : 'explore';
    const presetId: PresetId = parsed.presetId && VALID_PRESETS.has(parsed.presetId) ? parsed.presetId : 'custom';
    const activeTab: NavTab = parsed.activeTab && VALID_TABS.has(parsed.activeTab) ? parsed.activeTab : 'compare';
    const replaySpeed: 0.5 | 1 | 2 =
      parsed.replaySpeed && VALID_SPEEDS.has(parsed.replaySpeed) ? (parsed.replaySpeed as 0.5 | 1 | 2) : 1;

    return {
      version: 1,
      uiMode,
      presetId,
      activeTab,
      problem: cloneProblem(parsed.problem),
      scenarios: cloneScenarios(parsed.scenarios),
      selectedPlanAId: typeof parsed.selectedPlanAId === 'string' ? parsed.selectedPlanAId : null,
      selectedPlanBId: typeof parsed.selectedPlanBId === 'string' ? parsed.selectedPlanBId : null,
      activeGhostScenarioId: typeof parsed.activeGhostScenarioId === 'string' ? parsed.activeGhostScenarioId : null,
      replaySpeed,
      committedPlanKey: typeof parsed.committedPlanKey === 'string' ? parsed.committedPlanKey : null,
    };
  } catch {
    return defaultLabState();
  }
}

export function saveLabState(state: PersistedLabState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing errors cleanly.
  }
}
