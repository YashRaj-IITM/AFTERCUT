import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  rankCandidates,
  validateProblem,
  validateScenarios,
  type CutProblem,
  type FutureScenario,
  type GenerationResult,
  type RankingResult,
} from './core';
import * as decisionEngine from './decision';
import { extractCutSequence } from './ui/cutSequence';
import { CaliperMark, ResetIcon } from './ui/components/Icons';
import { ProblemInspector } from './ui/components/ProblemInspector';
import { ExploreView } from './ui/components/ExploreView';
import { CompareView } from './ui/components/CompareView';
import { CapabilityView } from './ui/components/CapabilityView';
import { DecisionsView } from './ui/components/DecisionsView';
import { VerifyView } from './ui/components/VerifyView';
import { evaluateDecisionSuite } from './ui/decisionBridge';
import { commitPlanToInventory } from './ui/inventoryCommit';
import { useEngine } from './ui/useEngine';
import { PRESETS } from './ui/presets';
import { defaultLabState, loadLabState, resetLabToPreset, saveLabState } from './ui/storage';
import type { NavTab, PersistedLabState, PlanBundle, PresetId } from './ui/types';

const TABS: Array<{ id: NavTab; label: string; keyHint: string }> = [
  { id: 'compare', label: 'Compare', keyHint: '1' },
  { id: 'capability', label: 'Capability', keyHint: '2' },
  { id: 'decisions', label: 'Decisions', keyHint: '3' },
  { id: 'verify', label: 'Verify', keyHint: '4' },
];

const PENDING_GENERATION: GenerationResult = {
  candidates: [],
  status: 'ok',
  limitHit: null,
  limitsHit: [],
  truncated: false,
  statesExpanded: 0,
  errors: [],
};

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
  const [resetAck, setResetAck] = useState<'idle' | 'restored' | 'preserved-stock'>('idle');

  // Auto-clear Reset acknowledgment badge after 1.5s
  useEffect(() => {
    if (resetAck === 'idle') return;
    const t = window.setTimeout(() => setResetAck('idle'), 1500);
    return () => window.clearTimeout(t);
  }, [resetAck]);

  // Persist lab state to localStorage
  useEffect(() => {
    saveLabState(lab);
  }, [lab]);

  const problemIssues = useMemo(() => validateProblem(lab.problem), [lab.problem]);
  const scenarioIssues = useMemo(() => validateScenarios(lab.scenarios), [lab.scenarios]);

  // Plan generation runs in a Web Worker (cancellable, with progress). Every result-derived value below uses
  // the problem the snapshot was computed for, so a stale result is never mixed with newer inputs.
  const engine = useEngine(lab.problem);
  const snapshot = engine.snapshot;
  const resultProblem = snapshot?.problem ?? lab.problem;
  const resultIsStale = snapshot === null || snapshot.problem !== lab.problem;
  const generation: GenerationResult = snapshot?.generation ?? PENDING_GENERATION;

  const ranking = useMemo<RankingResult>(() => {
    if (!snapshot) {
      return {
        ok: false,
        issues: [
          engine.status === 'error'
            ? { code: 'ENGINE_ERROR', message: engine.error ?? 'Engine failed.' }
            : { code: 'ENGINE_RUNNING', message: 'Computing candidate plans…' },
        ],
      };
    }
    if (generation.candidates.length === 0) {
      const code = `GENERATION_${generation.status.toUpperCase().replace('-', '_')}`;
      return { ok: false, issues: generation.errors.map((message) => ({ code, message })) };
    }
    return rankCandidates(resultProblem, generation.candidates, lab.scenarios);
  }, [snapshot, engine.status, engine.error, resultProblem, generation, lab.scenarios]);

  const bundles = useMemo<PlanBundle[]>(() => {
    if (!ranking.ok || !snapshot) return [];
    const out: PlanBundle[] = [];
    for (const r of ranking.ranked) {
      const cand = generation.candidates.find((c) => c.plan.id === r.planId);
      if (!cand) continue;
      const v = snapshot.verification[cand.plan.id];
      if (!v || !v.ok) continue;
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
  }, [ranking, generation.candidates, snapshot]);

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

  // The decision layer sees exactly the candidates the core ranked: per-candidate exclusions made by
  // rankCandidates (positive-probability infeasible scenarios) never abort the whole decision analysis.
  const rankedCandidates = useMemo(() => {
    if (!ranking.ok) return [];
    const ids = new Set(ranking.ranked.map((r) => r.planId));
    return generation.candidates.filter((c) => ids.has(c.plan.id));
  }, [ranking, generation.candidates]);

  const decisionSuiteResult = useMemo(() => {
    const probabilityIntervals = lab.scenarios.map((s) => ({
      scenarioId: s.id,
      minBp: Math.max(0, s.probabilityBp - robustBoxMarginBp),
      maxBp: Math.min(10000, s.probabilityBp + robustBoxMarginBp),
    }));
    return evaluateDecisionSuite(
      decisionEngine,
      resultProblem,
      rankedCandidates,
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
    resultProblem,
    rankedCandidates,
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

      if (e.key === '1') setLab((s) => ({ ...s, uiMode: 'lab', activeTab: 'compare' }));
      else if (e.key === '2') setLab((s) => ({ ...s, uiMode: 'lab', activeTab: 'capability' }));
      else if (e.key === '3') setLab((s) => ({ ...s, uiMode: 'lab', activeTab: 'decisions' }));
      else if (e.key === '4') setLab((s) => ({ ...s, uiMode: 'lab', activeTab: 'verify' }));
      else if (e.key === ' ' && (lab.uiMode === 'explore' || lab.activeTab === 'compare')) {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft' && (lab.uiMode === 'explore' || lab.activeTab === 'compare')) {
        e.preventDefault();
        handleStepReplay(-1);
      } else if (e.key === 'ArrowRight' && (lab.uiMode === 'explore' || lab.activeTab === 'compare')) {
        e.preventDefault();
        handleStepReplay(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lab.uiMode, lab.activeTab, handleTogglePlay, handleStepReplay]);

  const applyPreset = (id: 'fixture-b' | 'fixture-a') => {
    setIsPlaying(false);
    setReplayStep(null);
    setCapabilityCanRotate(true);
    setRobustBoxMarginBp(1500);
    setCvarAlphaBp(9000);
    setLab((s) => resetLabToPreset(s, id));
  };

  const resetActivePreset = () => {
    const targetId =
      lab.presetId === 'fixture-a' || lab.presetId === 'fixture-b'
        ? lab.presetId
        : (lab.basePresetId ?? 'fixture-b');
    const hadCommitted = lab.committedPlanKey !== null;
    setIsPlaying(false);
    setReplayStep(null);
    setCapabilityCanRotate(true);
    setRobustBoxMarginBp(1500);
    setCvarAlphaBp(9000);
    setLab((s) => resetLabToPreset(s, targetId));
    setResetAck(hadCommitted ? 'preserved-stock' : 'restored');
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
    if (resultIsStale) return; // never commit a plan computed for a different problem
    setLab((s) => {
      // One physical commit per job (plans are mutually exclusive); consumed inventory is removed and
      // produced offcuts keep provenance, via the core's remainingOffcuts.
      const res = commitPlanToInventory(s.problem, plan.plan, plan.key, s.committedPlanKey);
      if (!res.ok) return s;
      return {
        ...s,
        presetId: 'custom',
        committedPlanKey: res.committedPlanKey,
        selectedPlanAId: null,
        selectedPlanBId: null,
        problem: { ...s.problem, inventory: res.inventory },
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
      <header className={`lab-header ${lab.uiMode === 'lab' ? 'is-lab-mode' : ''}`}>
        <div className="lab-brand">
          <div className="lab-brand-mark">
            <CaliperMark />
          </div>
          <div className="lab-brand-text">
            <span className="lab-brand-title">AFTERCUT</span>
          </div>
        </div>

        <div className="lab-mode-switch" role="tablist" aria-label="Experience Mode">
          <button
            type="button"
            role="tab"
            aria-selected={lab.uiMode === 'explore'}
            className={`lab-mode-btn ${lab.uiMode === 'explore' ? 'is-active' : ''}`}
            onClick={() => setLab((s) => ({ ...s, uiMode: 'explore' }))}
          >
            Explore
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lab.uiMode === 'lab'}
            className={`lab-mode-btn ${lab.uiMode === 'lab' ? 'is-active' : ''}`}
            onClick={() => setLab((s) => ({ ...s, uiMode: 'lab' }))}
          >
            Engineering Lab
          </button>
        </div>

        <div className="lab-header-actions">
          <div className="preset-select-wrap">
            <select
              id="preset-select"
              aria-label="Select preset problem"
              className="instrument-select instrument-select-quiet"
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
            className={`btn ${resetAck !== 'idle' ? 'btn-teal' : ''}`}
            onClick={resetActivePreset}
            aria-live="polite"
            title="Restore active preset parameters and scenarios (preserves any committed shop inventory)"
          >
            <ResetIcon />{' '}
            {resetAck === 'preserved-stock'
              ? 'Reset · Stock Kept'
              : resetAck === 'restored'
                ? 'Restored'
                : 'Reset'}
          </button>
        </div>
      </header>

      {/* Main Body: Presentation-First Explore Mode vs Full Engineering Lab */}
      {lab.uiMode === 'explore' ? (
        <main>
          <ExploreView
            problem={resultProblem}
            scenarios={lab.scenarios}
            ranking={ranking}
            bundles={bundles}
            planA={planA}
            planB={planB}
            decisionSuiteResult={decisionSuiteResult}
            activeGhostScenarioId={lab.activeGhostScenarioId}
            replayStep={replayStep}
            maxReplaySteps={maxReplaySteps}
            isPlaying={isPlaying}
            onSelectGhostScenario={(id) => setLab((s) => ({ ...s, activeGhostScenarioId: id }))}
            onChangeScenarios={handleChangeScenarios}
            onTogglePlay={handleTogglePlay}
            onStepReplay={handleStepReplay}
            onResetReplay={() => {
              setIsPlaying(false);
              setReplayStep(null);
            }}
            onOpenEngineeringLab={() => setLab((s) => ({ ...s, uiMode: 'lab', activeTab: 'compare' }))}
          />
        </main>
      ) : (
        <>
          <nav className="lab-subnav" role="tablist" aria-label="Laboratory Views">
            {TABS.map((t) => {
              const active = lab.activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`lab-subnav-btn ${active ? 'is-active' : ''}`}
                  onClick={() => setLab((s) => ({ ...s, activeTab: t.id }))}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div className={`lab-body ${railCollapsed ? 'rail-collapsed' : ''}`}>
          <ProblemInspector
            problem={lab.problem}
            collapsed={railCollapsed}
            onToggleCollapse={() => setRailCollapsed((c) => !c)}
            onChangeProblem={handleChangeProblem}
            problemIssues={problemIssues}
            generation={generation}
            engineStatus={engine.status}
            engineProgress={engine.progress}
            engineError={engine.error}
            resultIsStale={resultIsStale}
          />

          <main className="workspace-main">
          {lab.activeTab === 'compare' && (
            <CompareView
              problem={resultProblem}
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
              problem={resultProblem}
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
              problem={resultProblem}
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
              <VerifyView problem={resultProblem} bundles={bundles} planA={planA} planB={planB} />
            )}
          </main>
          </div>
        </>
      )}
    </div>
  );
}
