import React, { useMemo, useState } from 'react';
import type {
  CutProblem,
  FutureScenario,
  RankingResult,
  VerificationIssue,
} from '../../core';
import { firstCutAxis } from '../../core';
import { extractCutSequence } from '../cutSequence';
import type { DecisionSuiteError, DecisionSuiteResult } from '../decisionBridge';
import { formatArea, formatCostMinor, formatCostScaled } from '../presets';
import { computeStrategyFlipInfo } from '../strategySummary';
import type { HoveredElement, PlanBundle } from '../types';
import { CostCrossoverChart } from './CostCrossoverChart';
import { PauseIcon, PlayIcon, ResetIcon, StepBackIcon, StepForwardIcon } from './Icons';
import { OffcutInventoryPanel } from './OffcutInventoryPanel';
import { PlanCanvas } from './PlanCanvas';
import { ScenarioControls } from './ScenarioControls';

interface CompareViewProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  scenarioIssues: VerificationIssue[];
  ranking: RankingResult;
  bundles: PlanBundle[];
  planA: PlanBundle | null;
  planB: PlanBundle | null;
  decisionSuiteResult: DecisionSuiteResult | DecisionSuiteError | null;
  committedPlanKey: string | null;
  activeGhostScenarioId: string | null;
  replayStep: number | null;
  maxReplaySteps: number;
  isPlaying: boolean;
  replaySpeed: 0.5 | 1 | 2;
  onSelectPlanA: (planId: string) => void;
  onSelectPlanB: (planId: string) => void;
  onSelectGhostScenario: (id: string | null) => void;
  onChangeScenarios: (next: FutureScenario[]) => void;
  onTogglePlay: () => void;
  onStepReplay: (delta: number) => void;
  onSetReplayStep: (step: number | null) => void;
  onResetReplay: () => void;
  onChangeReplaySpeed: (speed: 0.5 | 1 | 2) => void;
  onCommitPlanOffcuts: (plan: PlanBundle) => void;
  onClearCommittedInventory: () => void;
  onNavigateDecisions?: () => void;
}

export const CompareView: React.FC<CompareViewProps> = ({
  problem,
  scenarios,
  scenarioIssues,
  ranking,
  bundles,
  planA,
  planB,
  decisionSuiteResult,
  committedPlanKey,
  activeGhostScenarioId,
  replayStep,
  maxReplaySteps,
  isPlaying,
  replaySpeed,
  onSelectPlanA,
  onSelectPlanB,
  onSelectGhostScenario,
  onChangeScenarios,
  onTogglePlay,
  onStepReplay,
  onSetReplayStep,
  onResetReplay,
  onChangeReplaySpeed,
  onCommitPlanOffcuts,
  onClearCommittedInventory,
  onNavigateDecisions,
}) => {
  const [highlightedOffcutId, setHighlightedOffcutId] = useState<string | null>(null);
  const [hoverA, setHoverA] = useState<HoveredElement | null>(null);
  const [hoverB, setHoverB] = useState<HoveredElement | null>(null);
  const [showAllCandidates, setShowAllCandidates] = useState(false);

  const activeGhostScenario = useMemo(
    () => scenarios.find((s) => s.id === activeGhostScenarioId) ?? null,
    [scenarios, activeGhostScenarioId],
  );

  const decisionData = decisionSuiteResult && decisionSuiteResult.ok ? decisionSuiteResult.data : null;
  const flipInfo = useMemo(
    () => computeStrategyFlipInfo(decisionData, bundles),
    [decisionData, bundles],
  );

  // Shared 1:1 scale across Plan A and Plan B
  const { syncMaxWidth, syncMaxHeight } = useMemo(() => {
    let w = problem.stock.width;
    let h = problem.stock.height;
    for (const bundle of [planA, planB]) {
      if (!bundle) continue;
      for (const l of bundle.plan.layouts) {
        w = Math.max(w, l.width);
        h = Math.max(h, l.height);
      }
    }
    return { syncMaxWidth: w, syncMaxHeight: h };
  }, [problem.stock.width, problem.stock.height, planA, planB]);

  const cutsA = useMemo(() => (planA ? extractCutSequence(planA.plan) : []), [planA]);
  const cutsB = useMemo(() => (planB ? extractCutSequence(planB.plan) : []), [planB]);

  const currentCutSummary = useMemo(() => {
    if (replayStep === null) return `Full layout (${maxReplaySteps} cuts)`;
    if (replayStep === 0) return 'Step 0 · Uncut raw stock';
    const cutA = cutsA[Math.min(replayStep - 1, cutsA.length - 1)];
    if (!cutA) return `Cut ${replayStep}/${maxReplaySteps}`;
    const axisTag = cutA.axis === 'vertical' ? 'V' : 'H';
    return `Cut ${replayStep}/${maxReplaySteps} · ${cutA.sheetId} ${axisTag} @ ${cutA.at} mm`;
  }, [replayStep, maxReplaySteps, cutsA]);

  // Visible rows in candidate table: Top 5 + selected Slot A / Slot B if outside Top 5
  const visibleBundles = useMemo(() => {
    if (showAllCandidates || bundles.length <= 5) return bundles;
    const top5 = bundles.slice(0, 5);
    const ids = new Set(top5.map((b) => b.plan.id));
    if (planA && !ids.has(planA.plan.id)) {
      top5.push(planA);
      ids.add(planA.plan.id);
    }
    if (planB && !ids.has(planB.plan.id)) {
      top5.push(planB);
    }
    return top5;
  }, [bundles, showAllCandidates, planA, planB]);

  // Live financial summary for top banner
  const activeOutcomeA = useMemo(() => {
    if (!planA || !activeGhostScenario) return null;
    return planA.ranked.evaluation.outcomes.find((o) => o.scenarioId === activeGhostScenario.id) ?? null;
  }, [planA, activeGhostScenario]);

  const activeOutcomeB = useMemo(() => {
    if (!planB || !activeGhostScenario) return null;
    return planB.ranked.evaluation.outcomes.find((o) => o.scenarioId === activeGhostScenario.id) ?? null;
  }, [planB, activeGhostScenario]);

  const sheetsAvoided = useMemo(() => {
    if (!activeOutcomeA || !activeOutcomeB) return 0;
    const aNeedsSheet = activeOutcomeA.placement.kind === 'new-stock' ? 1 : 0;
    const bNeedsSheet = activeOutcomeB.placement.kind === 'new-stock' ? 1 : 0;
    return Math.max(0, bNeedsSheet - aNeedsSheet);
  }, [activeOutcomeA, activeOutcomeB]);

  const renderPlanViewport = (
    slot: 'A' | 'B',
    bundle: PlanBundle | null,
    otherBundle: PlanBundle | null,
    onSelectPlan: (id: string) => void,
    hoverEl: HoveredElement | null,
    onHover: (el: HoveredElement | null) => void,
  ) => {
    if (!bundle) {
      return (
        <div className="plan-viewport-card">
          <div className="plan-card-head">
            <span className="plan-slot-label">Plan {slot}</span>
            <span className="badge badge-crimson">Unavailable</span>
          </div>
          <div className="svg-stage" style={{ alignItems: 'center', color: 'var(--ink-muted)' }}>
            No feasible plan for current parameters and positive-probability scenarios.
          </div>
        </div>
      );
    }

    const r = bundle.ranked;
    const isWinner = r.rank === 1;
    const outcome = activeGhostScenario
      ? r.evaluation.outcomes.find((o) => o.scenarioId === activeGhostScenario.id) ?? null
      : null;

    const slotReplayStep =
      replayStep === null ? null : Math.min(replayStep, slot === 'A' ? cutsA.length : cutsB.length);

    return (
      <article className={`plan-viewport-card ${isWinner ? 'is-winner' : ''}`} aria-label={`Plan ${slot} viewport`}>
        <div className="plan-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span className="plan-slot-label">Slot {slot}</span>
            <select
              className="instrument-select mono"
              aria-label={`Select candidate for Slot ${slot}`}
              value={bundle.plan.id}
              onChange={(e) => onSelectPlan(e.target.value)}
            >
              {bundles.map((b) => (
                <option key={b.plan.id} value={b.plan.id}>
                  #{b.ranked.rank} {b.plan.id} ({firstCutAxis(b.plan)} · exp {formatCostScaled(b.ranked.expectedCostScaled)})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            {r.tiedForBest && ranking.ok && ranking.bestTieGroup.length > 1 ? (
              <span className="badge badge-teal">Tie #1</span>
            ) : isWinner ? (
              <span className="badge badge-teal">Best #1</span>
            ) : (
              <span className="badge">Rank #{r.rank}</span>
            )}
            <span className="badge badge-success">Verified</span>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="plan-metrics-strip">
          <div className="metric-cell">
            <span className="metric-k">Purchase Today</span>
            <span className="metric-v">{formatCostMinor(r.evaluation.todayCostMinor)}</span>
          </div>
          <div className="metric-cell">
            <span className="metric-k">Expected Total</span>
            <span className={`metric-v ${isWinner ? 'is-teal' : ''}`}>
              {formatCostScaled(r.expectedCostScaled)}
            </span>
          </div>
          <div className="metric-cell">
            <span className="metric-k">Avg Regret</span>
            <span className={`metric-v ${r.expectedRegretScaled === 0 ? 'is-teal' : 'is-amber'}`}>
              {formatCostScaled(r.expectedRegretScaled)}
            </span>
          </div>
          <div className="metric-cell">
            <span className="metric-k">Kerf Loss</span>
            <span className="metric-v">{formatArea(r.kerfAreaMm2)}</span>
          </div>
        </div>

        {/* Ghost Order Consequence Banner */}
        {activeGhostScenario && outcome && (
          <div
            className={`ghost-consequence-banner ${
              outcome.placement.kind === 'existing-offcut'
                ? 'is-fit'
                : outcome.placement.kind === 'new-stock'
                  ? 'is-new-stock'
                  : 'is-infeasible'
            }`}
          >
            {outcome.placement.kind === 'existing-offcut' ? (
              <>
                <span className="mono">
                  <strong>Ghost {activeGhostScenario.id}:</strong> Fits offcut {outcome.placement.offcutId}
                  {outcome.placement.rotated ? ' (90°)' : ''}
                </span>
                <span className="mono" style={{ fontWeight: 700 }}>
                  +0 future cost · Total {formatCostMinor(r.evaluation.todayCostMinor)}
                </span>
              </>
            ) : outcome.placement.kind === 'new-stock' ? (
              <>
                <span className="mono">
                  <strong>Ghost {activeGhostScenario.id}:</strong> Fails offcuts → +1 new sheet
                </span>
                <span className="mono" style={{ fontWeight: 700 }}>
                  +{formatCostMinor(outcome.placement.additionalCostMinor)} · Total{' '}
                  {formatCostMinor(r.evaluation.todayCostMinor + outcome.placement.additionalCostMinor)}
                </span>
              </>
            ) : (
              <>
                <span className="mono">
                  <strong>Ghost {activeGhostScenario.id}:</strong> Infeasible on {problem.stock.width}×
                  {problem.stock.height}
                </span>
                <span className="mono" style={{ fontWeight: 700 }}>
                  INFEASIBLE
                </span>
              </>
            )}
          </div>
        )}

        {/* Synchronized SVG Canvas */}
        <PlanCanvas
          slotKey={`${slot}-${bundle.plan.id}`}
          problem={problem}
          plan={bundle.plan}
          verified={{
            ok: true,
            metrics: {
              totalAreaMm2: bundle.plan.layouts.reduce((s, l) => s + l.width * l.height, 0),
              partAreaMm2: bundle.parts.reduce((s, p) => s + p.rect.w * p.rect.h, 0),
              kerfAreaMm2: r.kerfAreaMm2,
              remainingAreaMm2: bundle.offcuts.reduce((s, o) => s + o.rect.w * o.rect.h, 0),
              newSheetsUsed: bundle.plan.layouts.filter((l) => l.source.kind === 'new-stock').length,
              inventoryOffcutsUsed: [],
            },
            parts: bundle.parts,
            offcuts: bundle.offcuts,
            kerfStrips: bundle.kerfStrips,
          }}
          syncMaxWidth={syncMaxWidth}
          syncMaxHeight={syncMaxHeight}
          replayStep={slotReplayStep}
          activeGhostScenario={activeGhostScenario}
          activeGhostOutcome={outcome}
          highlightedOffcutId={highlightedOffcutId}
          onHighlightOffcut={setHighlightedOffcutId}
          onHoverElement={onHover}
          maxDrawWidth={280}
          maxDrawHeight={235}
          compactGhostNewSheet={true}
        />

        {/* Drafting Status Strip */}
        <div className="canvas-status-bar">
          {hoverEl ? (
            <span>
              <strong>{hoverEl.label}</strong> ({hoverEl.sheetId}) @ ({hoverEl.rect.x}, {hoverEl.rect.y}) ·{' '}
              {hoverEl.rect.w}×{hoverEl.rect.h} mm · {formatArea(hoverEl.rect.w * hoverEl.rect.h)}
              {hoverEl.meta ? ` · ${hoverEl.meta}` : ''}
            </span>
          ) : (
            <span style={{ color: 'var(--ink-muted)' }}>
              {bundle.parts.length} parts · {bundle.offcuts.length} offcuts · Largest{' '}
              {formatArea(r.largestOffcutAreaMm2)}
              {otherBundle &&
              r.expectedCostScaled !== otherBundle.ranked.expectedCostScaled &&
              slot === 'A'
                ? ` · Δ vs B: ${formatCostScaled(r.expectedCostScaled - otherBundle.ranked.expectedCostScaled)}`
                : ''}
            </span>
          )}
          <span style={{ color: 'var(--ink-muted)' }}>{firstCutAxis(bundle.plan)} first</span>
        </div>
      </article>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Restrained Live Decision Summary Strip */}
      {decisionSuiteResult && !decisionSuiteResult.ok ? (
        <div className="issue-list" role="alert">
          {decisionSuiteResult.issues.map((iss, idx) => (
            <div key={idx}>
              <strong>{iss.code}:</strong> {iss.message}
            </div>
          ))}
        </div>
      ) : decisionData && planA ? (
        <div className="decision-summary-strip" role="status" aria-label="Modeled Decision Summary">
          <div className="decision-summary-main">
            <span className="decision-summary-headline">
              {decisionData.ledger.baseline.recommendedAdvantageScaled > 0 ? (
                <>
                  {planA.plan.id} saves{' '}
                  <span className="mono" style={{ color: 'var(--teal)' }}>
                    +{formatCostScaled(decisionData.ledger.baseline.recommendedAdvantageScaled)}
                  </span>{' '}
                  expected vs conventional ({decisionData.ledger.baseline.planId})
                </>
              ) : (
                <>
                  Recommended: <span className="mono">{planA.plan.id}</span> · Expected total{' '}
                  <span className="mono">{formatCostScaled(planA.ranked.expectedCostScaled)}</span>
                </>
              )}
            </span>
            <span className="decision-summary-sub">
              {activeGhostScenario && activeOutcomeA
                ? activeOutcomeA.placement.kind === 'existing-offcut'
                  ? `Ghost ${activeGhostScenario.id} fits ${activeOutcomeA.placement.offcutId} (+0 cost${sheetsAvoided > 0 ? `, ${sheetsAvoided} new sheet avoided vs ${planB?.plan.id}` : ''})`
                  : activeOutcomeA.placement.kind === 'new-stock'
                    ? `Ghost ${activeGhostScenario.id} requires +1 new sheet (+${formatCostMinor(activeOutcomeA.placement.additionalCostMinor)})`
                    : `Ghost ${activeGhostScenario.id} is infeasible on current stock`
                : 'Best among evaluated candidates · Costs in minor units'}
            </span>
          </div>

          <div className="decision-summary-kpis">
            <span className="badge badge-teal">
              Exp. Total: {formatCostScaled(planA.ranked.expectedCostScaled)}
            </span>
            <span className="badge badge-amber">
              EVPI: {formatCostScaled(decisionData.ledger.evpi.evpiScaled)}
            </span>
            {decisionData.ledger.entries[0] && (
              <span className="badge">
                CVaR{Math.round(decisionData.ledger.alphaBp / 100)}:{' '}
                {formatCostMinor(decisionData.ledger.entries[0].cvar.valueMinor)}
              </span>
            )}
          </div>
        </div>
      ) : null}

      {/* Compact Scenario & Ghost Order Controls (above the fold) */}
      <ScenarioControls
        scenarios={scenarios}
        activeGhostScenarioId={activeGhostScenarioId}
        scenarioIssues={scenarioIssues}
        onSelectGhostScenario={onSelectGhostScenario}
        onChangeScenarios={onChangeScenarios}
      />

      {/* Synchronized Side-by-Side Cutting Layouts (Above the fold on 1280x800 / 1440x900) */}
      <div className="compare-grid">
        {renderPlanViewport('A', planA, planB, onSelectPlanA, hoverA, setHoverA)}
        {renderPlanViewport('B', planB, planA, onSelectPlanB, hoverB, setHoverB)}
      </div>

      {/* Animated Cut Replay Toolbar */}
      <div className="replay-bar" role="region" aria-label="Animated Cut Replay Controls">
        <div className="replay-controls">
          <span className="preset-label" style={{ marginRight: 4 }}>
            Cut Replay:
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onTogglePlay}
            disabled={maxReplaySteps === 0}
            aria-label={isPlaying ? 'Pause cut replay' : 'Play cut replay'}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
            {isPlaying ? 'Pause' : 'Replay Cuts'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={() => onStepReplay(-1)}
            disabled={maxReplaySteps === 0 || replayStep === 0}
            title="Step back one cut (Left Arrow)"
            aria-label="Step back one cut"
          >
            <StepBackIcon />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={() => onStepReplay(1)}
            disabled={maxReplaySteps === 0 || replayStep === null || replayStep >= maxReplaySteps}
            title="Step forward one cut (Right Arrow)"
            aria-label="Step forward one cut"
          >
            <StepForwardIcon />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onResetReplay}
            disabled={replayStep === null}
            title="Show completed layout"
          >
            <ResetIcon /> Full
          </button>
        </div>

        <div className="replay-scrubber">
          <input
            type="range"
            className="drafting-slider"
            min={0}
            max={Math.max(1, maxReplaySteps)}
            value={replayStep === null ? maxReplaySteps : replayStep}
            disabled={maxReplaySteps === 0}
            aria-label="Cut replay step scrubber"
            onChange={(e) => {
              const val = Number(e.target.value);
              onSetReplayStep(val >= maxReplaySteps ? null : val);
            }}
          />
          <span className="replay-step-readout">{currentCutSummary}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span className="preset-label">Speed</span>
          {([0.5, 1, 2] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              className={`btn btn-sm ${replaySpeed === sp ? 'btn-teal' : ''}`}
              onClick={() => onChangeReplaySpeed(sp)}
            >
              {sp}×
            </button>
          ))}
        </div>
      </div>

      {/* Candidate Table + Balanced Cost Sensitivity & Risk Snapshot */}
      <div className="analytics-split">
        <section className="panel" aria-label="Evaluated Candidate Plans">
          <div className="panel-header">
            <div className="panel-title">
              <span>Evaluated Candidates ({bundles.length})</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="panel-subtitle">Best among evaluated candidates</span>
              {bundles.length > 5 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowAllCandidates((v) => !v)}
                >
                  {showAllCandidates ? 'Top 5' : `Show all (${bundles.length})`}
                </button>
              )}
            </div>
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="align-left">Rank</th>
                  <th className="align-left">Plan</th>
                  <th>Sheets</th>
                  <th>Exp. Total</th>
                  <th>Downside</th>
                  <th>Largest Offcut</th>
                  <th className="align-left">Future Fit</th>
                  <th>Compare</th>
                </tr>
              </thead>
              <tbody>
                {visibleBundles.map((b) => {
                  const r = b.ranked;
                  const isA = planA?.plan.id === b.plan.id;
                  const isB = planB?.plan.id === b.plan.id;
                  return (
                    <tr
                      key={b.plan.id}
                      className={isA ? 'is-selected-a' : isB ? 'is-selected-b' : ''}
                    >
                      <td className="align-left">
                        #{r.rank}
                        {r.tiedForBest && ranking.ok && ranking.bestTieGroup.length > 1 ? ' tie' : ''}
                      </td>
                      <td className="align-left" style={{ fontWeight: 600 }}>
                        {b.plan.id}
                      </td>
                      <td>{b.plan.layouts.filter((l) => l.source.kind === 'new-stock').length}</td>
                      <td style={{ fontWeight: 700, color: r.tiedForBest ? 'var(--teal)' : undefined }}>
                        {formatCostScaled(r.expectedCostScaled)}
                      </td>
                      <td>{formatCostScaled(r.expectedRegretScaled)}</td>
                      <td>{formatArea(r.largestOffcutAreaMm2)}</td>
                      <td className="align-left">
                        <div style={{ display: 'flex', gap: 3 }}>
                          {r.evaluation.outcomes.map((o) => (
                            <span
                              key={o.scenarioId}
                              className={`badge ${
                                o.placement.kind === 'existing-offcut'
                                  ? 'badge-success'
                                  : o.placement.kind === 'new-stock'
                                    ? 'badge-crimson'
                                    : 'badge-amber'
                              }`}
                            >
                              {o.scenarioId}:{o.placement.kind === 'existing-offcut' ? '0' : `+${o.additionalCostMinor ?? '×'}`}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${isA ? 'btn-teal' : ''}`}
                            onClick={() => onSelectPlanA(b.plan.id)}
                          >
                            A
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${isB ? 'btn-primary' : ''}`}
                            onClick={() => onSelectPlanB(b.plan.id)}
                          >
                            B
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <CostCrossoverChart
            problem={problem}
            scenarios={scenarios}
            planA={planA?.plan ?? null}
            planB={planB?.plan ?? null}
            planALabel={planA?.plan.id ?? 'Plan A'}
            planBLabel={planB?.plan.id ?? 'Plan B'}
          />

          {/* Balanced Decision Engine Snapshot (eliminates empty void below chart) */}
          {decisionData && (
            <section className="panel" aria-label="Decision Engine Snapshot">
              <div className="panel-header">
                <div className="panel-title">Decision Risk &amp; Boundary Snapshot</div>
                {onNavigateDecisions && (
                  <button type="button" className="btn btn-sm" onClick={onNavigateDecisions}>
                    Full Ledger →
                  </button>
                )}
              </div>
              <div className="plan-metrics-strip">
                <div className="metric-cell">
                  <span className="metric-k">Foresight (EVPI)</span>
                  <span className="metric-v is-amber">{formatCostScaled(decisionData.ledger.evpi.evpiScaled)}</span>
                </div>
                <div className="metric-cell">
                  <span className="metric-k">Strategy Flip</span>
                  <span className="metric-v" title={flipInfo.detailText}>
                    {flipInfo.badgeText}
                  </span>
                </div>
                <div className="metric-cell">
                  <span className="metric-k">Pareto Frontier</span>
                  <span className="metric-v is-teal">{decisionData.pareto.frontierPlanIds.length} plan(s)</span>
                </div>
                <div className="metric-cell">
                  <span className="metric-k">Atlas Regimes</span>
                  <span className="metric-v">{decisionData.atlas?.intervals.length ?? 1}</span>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Offcut Preview & Single-Plan Physical Inventory Commit */}
      <OffcutInventoryPanel
        problem={problem}
        scenarios={scenarios}
        planA={planA}
        planB={planB}
        committedPlanKey={committedPlanKey}
        highlightedOffcutId={highlightedOffcutId}
        onHighlightOffcut={setHighlightedOffcutId}
        onCommitPlanOffcuts={onCommitPlanOffcuts}
        onClearCommittedInventory={onClearCommittedInventory}
      />
    </div>
  );
};
