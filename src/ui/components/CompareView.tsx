import React, { useMemo, useState } from 'react';
import type {
  CutProblem,
  FutureScenario,
  OffcutRecord,
  RankingResult,
  VerificationIssue,
} from '../../core';
import { firstCutAxis } from '../../core';
import { extractCutSequence } from '../cutSequence';
import { formatArea, formatCostMinor, formatCostScaled } from '../presets';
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
  onPromoteOffcutToStock: (offcut: OffcutRecord) => void;
}

export const CompareView: React.FC<CompareViewProps> = ({
  problem,
  scenarios,
  scenarioIssues,
  ranking,
  bundles,
  planA,
  planB,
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
  onPromoteOffcutToStock,
}) => {
  const [highlightedOffcutId, setHighlightedOffcutId] = useState<string | null>(null);
  const [hoverA, setHoverA] = useState<HoveredElement | null>(null);
  const [hoverB, setHoverB] = useState<HoveredElement | null>(null);

  const activeGhostScenario = useMemo(
    () => scenarios.find((s) => s.id === activeGhostScenarioId) ?? null,
    [scenarios, activeGhostScenarioId],
  );

  // Compute shared scale dimensions across Plan A and Plan B sheets (including stock size)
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
            <span className="badge badge-crimson">No verified plan</span>
          </div>
          <div className="svg-stage" style={{ justifyContent: 'center', alignItems: 'center', color: 'var(--ink-muted)' }}>
            Adjust parameters or scenarios to generate feasible cutting plans.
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
            <span className="metric-k">Today Cost</span>
            <span className="metric-v">{formatCostMinor(r.evaluation.todayCostMinor)}</span>
          </div>
          <div className="metric-cell">
            <span className="metric-k">Expected Cost</span>
            <span className={`metric-v ${isWinner ? 'is-teal' : ''}`}>
              {formatCostScaled(r.expectedCostScaled)}
            </span>
          </div>
          <div className="metric-cell">
            <span className="metric-k">Exp. Regret</span>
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
                  <strong>GHOST {activeGhostScenario.id}:</strong> Fits offcut {outcome.placement.offcutId}
                  {outcome.placement.rotated ? ' (rotated 90°)' : ''}
                </span>
                <span className="mono" style={{ fontWeight: 700 }}>
                  +0 COST · Total {formatCostMinor(r.evaluation.todayCostMinor)}
                </span>
              </>
            ) : outcome.placement.kind === 'new-stock' ? (
              <>
                <span className="mono">
                  <strong>GHOST {activeGhostScenario.id}:</strong> Fails all offcuts → Forces new sheet
                </span>
                <span className="mono" style={{ fontWeight: 700 }}>
                  +{formatCostMinor(outcome.placement.additionalCostMinor)} · Total{' '}
                  {formatCostMinor(r.evaluation.todayCostMinor + outcome.placement.additionalCostMinor)}
                </span>
              </>
            ) : (
              <>
                <span className="mono">
                  <strong>GHOST {activeGhostScenario.id}:</strong> Infeasible on stock {problem.stock.width}×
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
              {bundle.parts.length} parts · {bundle.offcuts.length} offcuts · Largest offcut{' '}
              {formatArea(r.largestOffcutAreaMm2)}
              {otherBundle &&
              r.expectedCostScaled !== otherBundle.ranked.expectedCostScaled &&
              slot === 'A'
                ? ` · Δ vs B: ${formatCostScaled(r.expectedCostScaled - otherBundle.ranked.expectedCostScaled)}`
                : ''}
            </span>
          )}
          <span style={{ color: 'var(--ink-muted)' }}>
            {firstCutAxis(bundle.plan)} first
          </span>
        </div>
      </article>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Scenario & Ghost Order Controls */}
      <ScenarioControls
        scenarios={scenarios}
        activeGhostScenarioId={activeGhostScenarioId}
        scenarioIssues={scenarioIssues}
        onSelectGhostScenario={onSelectGhostScenario}
        onChangeScenarios={onChangeScenarios}
      />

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

      {/* Synchronized Side-by-Side Cutting Layouts */}
      <div className="compare-grid">
        {renderPlanViewport('A', planA, planB, onSelectPlanA, hoverA, setHoverA)}
        {renderPlanViewport('B', planB, planA, onSelectPlanB, hoverB, setHoverB)}
      </div>

      {/* Candidate Ranking Table + Cost Sensitivity Chart */}
      <div className="analytics-split">
        <section className="panel" aria-label="Evaluated Candidate Plans">
          <div className="panel-header">
            <div className="panel-title">
              <span>Evaluated Candidates ({bundles.length})</span>
            </div>
            <span className="panel-subtitle">
              Best among evaluated candidates · Click A or B to compare
            </span>
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="align-left">Rank</th>
                  <th className="align-left">Plan</th>
                  <th>Sheets</th>
                  <th>Exp. Cost</th>
                  <th>Exp. Regret</th>
                  <th>Max Regret</th>
                  <th>Largest Offcut</th>
                  <th className="align-left">Scenarios</th>
                  <th>Compare</th>
                </tr>
              </thead>
              <tbody>
                {bundles.slice(0, 12).map((b) => {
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
                      <td>{formatCostMinor(r.maxRegretMinor)}</td>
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

        <CostCrossoverChart
          problem={problem}
          scenarios={scenarios}
          planA={planA?.plan ?? null}
          planB={planB?.plan ?? null}
          planALabel={planA?.plan.id ?? 'Plan A'}
          planBLabel={planB?.plan.id ?? 'Plan B'}
        />
      </div>

      {/* Offcut Inventory Thumbnails */}
      <OffcutInventoryPanel
        problem={problem}
        scenarios={scenarios}
        planALabel={`A · ${planA?.plan.id ?? '-'}`}
        planAOffcuts={
          planA?.offcuts.map((o) => ({ id: o.id, width: o.rect.w, height: o.rect.h })) ?? []
        }
        planBLabel={planB && planB.plan.id !== planA?.plan.id ? `B · ${planB.plan.id}` : null}
        planBOffcuts={
          planB && planB.plan.id !== planA?.plan.id
            ? planB.offcuts.map((o) => ({ id: o.id, width: o.rect.w, height: o.rect.h }))
            : []
        }
        highlightedOffcutId={highlightedOffcutId}
        onHighlightOffcut={setHighlightedOffcutId}
        onPromoteOffcutToStock={onPromoteOffcutToStock}
      />
    </div>
  );
};
