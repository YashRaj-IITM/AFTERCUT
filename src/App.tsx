import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  generatePlans,
  rankCandidates,
  validateProblem,
  validateScenarios,
  verifyPlan,
  type CutProblem,
  type FutureScenario,
} from './core';
import * as decisionEngine from './decision';
import { extractCutSequence } from './ui/cutSequence';
import { CaliperMark, ResetIcon } from './ui/components/Icons';
import { ProblemInspector } from './ui/components/ProblemInspector';
import { CompareView } from './ui/components/CompareView';
import { CapabilityView } from './ui/components/CapabilityView';
import { DecisionsView } from './ui/components/DecisionsView';
import { VerifyView } from './ui/components/VerifyView';
import { evaluateDecisionSuite } from './ui/decisionBridge';
import { PRESETS, cloneProblem, cloneScenarios } from './ui/presets';
import { defaultLabState, loadLabState, saveLabState } from './ui/storage';
import type { NavTab, PersistedLabState, PlanBundle, PresetId } from './ui/types';

const TABS: Array<{ id: NavTab; label: string; keyHint: string }> = [
  { id: 'compare', label: 'Compare', keyHint: '1' },
  { id: 'capability', label: 'Capability', keyHint: '2' },
  { id: 'decisions', label: 'Decisions', keyHint: '3' },
  { id: 'verify', label: 'Verify', keyHint: '4' },
];

export function App() {
  const [lab, setLab] = useState<PersistedLabState>(() => loadLabState());
  const [railCollapsed, setRailCollapsed] = useState(false);

  // Cut replay state (null = show completed layout)
  const [replayStep, setReplayStep] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  // Decision science analysis controls
  const [capabilityCanRotate, setCapabilityCanRotate] = useState(true);
  const [robustBoxMarginBp, setRobustBoxMarginBp] = useState(1500);
  const [cvarAlphaBp, setCvarAlphaBp] = useState(9000);

  // Persist lab state to localStorage
  useEffect(() => {
    saveLabState(lab);
  }, [lab]);

  const problemIssues = useMemo(() => validateProblem(lab.problem), [lab.problem]);
  const scenarioIssues = useMemo(() => validateScenarios(lab.scenarios), [lab.scenarios]);

  const generation = useMemo(() => generatePlans(lab.problem), [lab.problem]);

  const ranking = useMemo(() => {
    if (generation.candidates.length === 0) {
      return { ok: false as const, issues: generation.errors.map((m) => ({ code: 'GEN_EMPTY', message: m })) };
    }
    return rankCandidates(lab.problem, generation.candidates, lab.scenarios);
  }, [lab.problem, generation.candidates, lab.scenarios]);

  const bundles = useMemo<PlanBundle[]>(() => {
    if (!ranking.ok) return [];
    const out: PlanBundle[] = [];
    for (const r of ranking.ranked) {
      const cand = generation.candidates.find((c) => c.plan.id === r.planId);
      if (!cand) continue;
      const v = verifyPlan(lab.problem, cand.plan);
      if (!v.ok) continue;
      out.push({
        plan: cand.plan,
        key: cand.key,
        ranked: r,
        label: cand.plan.id,
        parts: v.parts,
        offcuts: v.offcuts,
        kerfStrips: v.kerfStrips,
      });
    }
    return out;
  }, [ranking, generation.candidates, lab.problem]);

  // Resolve Slot A and Slot B with intelligent counterfactual default
  const { planA, planB } = useMemo(() => {
    if (bundles.length === 0) return { planA: null, planB: null };

    const explicitA = lab.selectedPlanAId ? bundles.find((b) => b.plan.id === lab.selectedPlanAId) ?? null : null;
    const slotA = explicitA ?? bundles[0]!;

    const explicitB = lab.selectedPlanBId ? bundles.find((b) => b.plan.id === lab.selectedPlanBId) ?? null : null;
    if (explicitB && explicitB.plan.id !== slotA.plan.id) {
      return { planA: slotA, planB: explicitB };
    }

    // Pick highest-ranked counterfactual plan whose scenario outcome signature differs from Slot A
    const sigOf = (b: PlanBundle) =>
      b.ranked.evaluation.outcomes.map((o) => `${o.scenarioId}:${o.additionalCostMinor ?? 'X'}`).join('|');
    const sigA = sigOf(slotA);
    const counterfactual =
      bundles.find((b) => b.plan.id !== slotA.plan.id && sigOf(b) !== sigA) ??
      bundles.find((b) => b.plan.id !== slotA.plan.id) ??
      null;

    return { planA: slotA, planB: counterfactual };
  }, [bundles, lab.selectedPlanAId, lab.selectedPlanBId]);

  const decisionSuiteResult = useMemo(() => {
    const probabilityIntervals = lab.scenarios.map((s) => ({
      scenarioId: s.id,
      minBp: Math.max(0, s.probabilityBp - robustBoxMarginBp),
      maxBp: Math.min(10000, s.probabilityBp + robustBoxMarginBp),
    }));
    return evaluateDecisionSuite(
      decisionEngine,
      lab.problem,
      generation.candidates,
      lab.scenarios,
      planA?.plan ?? null,
      planB?.plan ?? null,
      {
        cvarAlphaBp,
        capabilityCanRotate,
        probabilityIntervals,
      },
    );
  }, [
    lab.problem,
    generation.candidates,
    lab.scenarios,
    planA,
    planB,
    cvarAlphaBp,
    capabilityCanRotate,
    robustBoxMarginBp,
  ]);

  const decisionSuite = decisionSuiteResult && decisionSuiteResult.ok ? decisionSuiteResult.data : null;

  const maxReplaySteps = useMemo(() => {
    const countA = planA ? extractCutSequence(planA.plan).length : 0;
    const countB = planB ? extractCutSequence(planB.plan).length : 0;
    return Math.max(countA, countB);
  }, [planA, planB]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || maxReplaySteps === 0) return;
    const intervalMs = Math.round(750 / lab.replaySpeed);
    const timer = window.setInterval(() => {
      setReplayStep((prev) => {
        const cur = prev === null ? 0 : prev;
        if (cur >= maxReplaySteps) {
          setIsPlaying(false);
          return null;
        }
        const next = cur + 1;
        if (next >= maxReplaySteps) {
          setIsPlaying(false);
          return null;
        }
        return next;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, maxReplaySteps, lab.replaySpeed]);

  const handleTogglePlay = useCallback(() => {
    if (maxReplaySteps === 0) return;
    setIsPlaying((playing) => {
      if (playing) return false;
      setReplayStep((cur) => (cur === null || cur >= maxReplaySteps ? 0 : cur));
      return true;
    });
  }, [maxReplaySteps]);

  const handleStepReplay = useCallback(
    (delta: number) => {
      if (maxReplaySteps === 0) return;
      setIsPlaying(false);
      setReplayStep((prev) => {
        const cur = prev === null ? maxReplaySteps : prev;
        const next = Math.max(0, Math.min(maxReplaySteps, cur + delta));
        return next >= maxReplaySteps ? null : next;
      });
    },
    [maxReplaySteps],
  );

  // Global keyboard shortcuts (1-4 tabs, Space replay, Left/Right step)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '1') setLab((s) => ({ ...s, activeTab: 'compare' }));
      else if (e.key === '2') setLab((s) => ({ ...s, activeTab: 'capability' }));
      else if (e.key === '3') setLab((s) => ({ ...s, activeTab: 'decisions' }));
      else if (e.key === '4') setLab((s) => ({ ...s, activeTab: 'verify' }));
      else if (e.key === ' ' && lab.activeTab === 'compare') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft' && lab.activeTab === 'compare') {
        e.preventDefault();
        handleStepReplay(-1);
      } else if (e.key === 'ArrowRight' && lab.activeTab === 'compare') {
        e.preventDefault();
        handleStepReplay(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lab.activeTab, handleTogglePlay, handleStepReplay]);

  const applyPreset = (id: 'fixture-b' | 'fixture-a') => {
    const p = PRESETS[id];
    setIsPlaying(false);
    setReplayStep(null);
    setLab((s) => ({
      ...s,
      presetId: id,
      problem: cloneProblem(p.problem),
      scenarios: cloneScenarios(p.scenarios),
      selectedPlanAId: null,
      selectedPlanBId: null,
      activeGhostScenarioId: p.scenarios[0]?.id ?? null,
      committedPlanKey: null,
    }));
  };

  const resetActivePreset = () => {
    if (lab.presetId === 'fixture-a' || lab.presetId === 'fixture-b') {
      applyPreset(lab.presetId);
    } else {
      setIsPlaying(false);
      setReplayStep(null);
      setLab(defaultLabState());
    }
  };

  const handleChangeProblem = (next: CutProblem) => {
    setIsPlaying(false);
    setReplayStep(null);
    const nextInv = next.inventory ?? [];
    setLab((s) => ({
      ...s,
      presetId: 'custom',
      problem: next,
      selectedPlanAId: null,
      selectedPlanBId: null,
      committedPlanKey: nextInv.length === 0 ? null : s.committedPlanKey,
    }));
  };

  const handleChangeScenarios = (next: FutureScenario[]) => {
    setLab((s) => ({
      ...s,
      scenarios: next,
    }));
  };

  const handleCommitPlanOffcuts = (plan: PlanBundle) => {
    setLab((s) => {
      // Prevent committing from a mutually exclusive alternative plan or double-committing
      if (s.committedPlanKey !== null) return s;
      const existing = new Set((s.problem.inventory ?? []).map((o) => o.id));
      const newRecords = plan.offcuts.map((offcut) => {
        const baseId = offcut.id.replace('/', '-');
        let id = baseId;
        let counter = 1;
        while (existing.has(id)) {
          counter += 1;
          id = `${baseId}-${counter}`;
        }
        existing.add(id);
        return { id, width: offcut.rect.w, height: offcut.rect.h };
      });
      if (newRecords.length === 0) return s;
      return {
        ...s,
        presetId: 'custom',
        committedPlanKey: plan.key,
        selectedPlanAId: null,
        selectedPlanBId: null,
        problem: {
          ...s.problem,
          inventory: [...(s.problem.inventory ?? []), ...newRecords],
        },
      };
    });
  };

  const handleClearCommittedInventory = () => {
    setIsPlaying(false);
    setReplayStep(null);
    setLab((s) => ({
      ...s,
      committedPlanKey: null,
      selectedPlanAId: null,
      selectedPlanBId: null,
      problem: {
        ...s.problem,
        inventory: [],
      },
    }));
  };

  return (
    <div className="lab-shell">
      {/* Top Workstation Header */}
      <header className="lab-header">
        <div className="lab-brand">
          <div className="lab-brand-mark">
            <CaliperMark />
          </div>
          <div className="lab-brand-text">
            <span className="lab-brand-title">AFTERCUT</span>
            <span className="lab-brand-tagline">
              Counterfactual Material Laboratory · Every cut leaves a future.
            </span>
          </div>
        </div>

        <nav className="lab-nav" role="tablist" aria-label="Laboratory Views">
          {TABS.map((t) => {
            const active = lab.activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`lab-nav-btn ${active ? 'is-active' : ''}`}
                onClick={() => setLab((s) => ({ ...s, activeTab: t.id }))}
              >
                <span>{t.label}</span>
                <span className="lab-nav-shortcut">{t.keyHint}</span>
              </button>
            );
          })}
        </nav>

        <div className="lab-header-actions">
          <div className="preset-select-wrap">
            <label htmlFor="preset-select" className="preset-label">
              Preset
            </label>
            <select
              id="preset-select"
              className="instrument-select"
              value={lab.presetId}
              onChange={(e) => {
                const val = e.target.value as PresetId;
                if (val === 'fixture-a' || val === 'fixture-b') applyPreset(val);
              }}
            >
              <option value="fixture-b">{PRESETS['fixture-b'].name}</option>
              <option value="fixture-a">{PRESETS['fixture-a'].name}</option>
              {lab.presetId === 'custom' && <option value="custom">Custom Configuration</option>}
            </select>
          </div>
          <button
            type="button"
            className="btn"
            onClick={resetActivePreset}
            title="Reset parameters and scenarios to selected preset"
          >
            <ResetIcon /> Reset
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className={`lab-body ${railCollapsed ? 'rail-collapsed' : ''}`}>
        <ProblemInspector
          problem={lab.problem}
          collapsed={railCollapsed}
          onToggleCollapse={() => setRailCollapsed((c) => !c)}
          onChangeProblem={handleChangeProblem}
          problemIssues={problemIssues}
          generation={generation}
        />

        <main className="workspace-main">
          {lab.activeTab === 'compare' && (
            <CompareView
              problem={lab.problem}
              scenarios={lab.scenarios}
              scenarioIssues={scenarioIssues}
              ranking={ranking}
              bundles={bundles}
              planA={planA}
              planB={planB}
              decisionSuiteResult={decisionSuiteResult}
              committedPlanKey={lab.committedPlanKey}
              activeGhostScenarioId={lab.activeGhostScenarioId}
              replayStep={replayStep}
              maxReplaySteps={maxReplaySteps}
              isPlaying={isPlaying}
              replaySpeed={lab.replaySpeed}
              onSelectPlanA={(id) => {
                setIsPlaying(false);
                setReplayStep(null);
                setLab((s) => ({ ...s, selectedPlanAId: id }));
              }}
              onSelectPlanB={(id) => {
                setIsPlaying(false);
                setReplayStep(null);
                setLab((s) => ({ ...s, selectedPlanBId: id }));
              }}
              onSelectGhostScenario={(id) => setLab((s) => ({ ...s, activeGhostScenarioId: id }))}
              onChangeScenarios={handleChangeScenarios}
              onTogglePlay={handleTogglePlay}
              onStepReplay={handleStepReplay}
              onSetReplayStep={(step) => {
                setIsPlaying(false);
                setReplayStep(step);
              }}
              onResetReplay={() => {
                setIsPlaying(false);
                setReplayStep(null);
              }}
              onChangeReplaySpeed={(speed) => setLab((s) => ({ ...s, replaySpeed: speed }))}
              onCommitPlanOffcuts={handleCommitPlanOffcuts}
              onClearCommittedInventory={handleClearCommittedInventory}
              onNavigateDecisions={() => setLab((s) => ({ ...s, activeTab: 'decisions' }))}
            />
          )}

          {lab.activeTab === 'capability' && (
            <CapabilityView
              problem={lab.problem}
              scenarios={lab.scenarios}
              bundles={bundles}
              planA={planA}
              planB={planB}
              committedPlanKey={lab.committedPlanKey}
              capabilityComparison={decisionSuite?.capabilityComparison ?? null}
              planACapability={decisionSuite?.planACapability ?? null}
              capabilityCanRotate={capabilityCanRotate}
              onToggleCapabilityRotate={() => setCapabilityCanRotate((v) => !v)}
              onCommitPlanOffcuts={handleCommitPlanOffcuts}
              onClearCommittedInventory={handleClearCommittedInventory}
            />
          )}

          {lab.activeTab === 'decisions' && (
            <DecisionsView
              problem={lab.problem}
              scenarios={lab.scenarios}
              ranking={ranking}
              bundles={bundles}
              planA={planA}
              planB={planB}
              decisionSuite={decisionSuite}
              cvarAlphaBp={cvarAlphaBp}
              robustBoxMarginBp={robustBoxMarginBp}
              onChangeCvarAlphaBp={setCvarAlphaBp}
              onChangeRobustBoxMarginBp={setRobustBoxMarginBp}
              onSelectPlanA={(id) => setLab((s) => ({ ...s, selectedPlanAId: id }))}
              onSelectPlanB={(id) => setLab((s) => ({ ...s, selectedPlanBId: id }))}
            />
          )}

          {lab.activeTab === 'verify' && (
            <VerifyView problem={lab.problem} bundles={bundles} planA={planA} planB={planB} />
          )}
        </main>
      </div>
    </div>
  );
}
