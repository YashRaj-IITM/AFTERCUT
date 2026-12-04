import React, { useMemo, useState } from 'react';
import type { CutProblem, FutureScenario, RankingResult, VerificationIssue } from '../../core';
import { extractCutSequence } from '../cutSequence';
import type { DecisionSuiteError, DecisionSuiteResult } from '../decisionBridge';
import { formatBpAsPercent, formatCostMinor, formatCostScaled } from '../presets';
import {
  computeStrategyFlipInfo,
  describePlanStrategy,
  formatProblemQuickSpec,
  modeledSavingsPercent,
} from '../strategySummary';
import type { HoveredElement, PlanBundle } from '../types';
import { PauseIcon, PlayIcon, ResetIcon, StepBackIcon, StepForwardIcon } from './Icons';
import { PlanCanvas } from './PlanCanvas';

interface ExploreViewProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  ranking: RankingResult;
  bundles: PlanBundle[];
  planA: PlanBundle | null;
  planB: PlanBundle | null;
  decisionSuiteResult: DecisionSuiteResult | DecisionSuiteError | null;
  activeGhostScenarioId: string | null;
  replayStep: number | null;
  maxReplaySteps: number;
  isPlaying: boolean;
  onSelectGhostScenario: (id: string | null) => void;
  onChangeScenarios: (next: FutureScenario[]) => void;
  onTogglePlay: () => void;
  onStepReplay: (delta: number) => void;
  onResetReplay: () => void;
  onOpenEngineeringLab: () => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  problem,
  scenarios,
  ranking,
  bundles,
  planA,
  planB,
  decisionSuiteResult,
  activeGhostScenarioId,
  replayStep,
  maxReplaySteps,
  isPlaying,
  onSelectGhostScenario,
  onChangeScenarios,
  onTogglePlay,
  onStepReplay,
  onResetReplay,
  onOpenEngineeringLab,
}) => {
  const [highlightedOffcutId, setHighlightedOffcutId] = useState<string | null>(null);
  const [hoverA, setHoverA] = useState<HoveredElement | null>(null);
  const [hoverB, setHoverB] = useState<HoveredElement | null>(null);

  const decisionData = decisionSuiteResult && decisionSuiteResult.ok ? decisionSuiteResult.data : null;
  const activeGhostScenario = useMemo(
    () => scenarios.find((s) => s.id === activeGhostScenarioId) ?? null,
    [scenarios, activeGhostScenarioId],
  );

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

  const flipInfo = useMemo(
    () => computeStrategyFlipInfo(decisionData, bundles),
    [decisionData, bundles],
  );

  const savingsVsB = useMemo(() => {
    if (!planA || !planB) return null;
    return modeledSavingsPercent(planA.ranked.expectedCostScaled, planB.ranked.expectedCostScaled);
  }, [planA, planB]);

  const s0 = scenarios[0] ?? null;
  const s1 = scenarios[1] ?? null;
  const totalBp = scenarios.reduce((sum, s) => sum + s.probabilityBp, 0);
  const canAdjustPair = scenarios.length === 2 && totalBp === 10000 && s0 !== null && s1 !== null;

  const handleExploreSliderChange = (pct0: number) => {
    if (!s0) return;
    const bp0 = Math.max(0, Math.min(10000, Math.round(pct0 * 100)));
    if (canAdjustPair && s1) {
      onChangeScenarios([
        { ...s0, probabilityBp: bp0 },
        { ...s1, probabilityBp: 10000 - bp0 },
      ]);
    } else {
      onChangeScenarios(scenarios.map((s, idx) => (idx === 0 ? { ...s, probabilityBp: bp0 } : s)));
    }
  };

  const suiteErrors: VerificationIssue[] =
    decisionSuiteResult && !decisionSuiteResult.ok
      ? decisionSuiteResult.issues
      : !ranking.ok
        ? ranking.issues
        : [];

  const formatHoverText = (hoverEl: HoveredElement) => {
    const cleanName =
      hoverEl.kind === 'offcut'
        ? 'Remaining offcut'
        : hoverEl.kind === 'ghost'
          ? hoverEl.label
          : hoverEl.kind === 'kerf'
            ? hoverEl.label
            : `Part (${hoverEl.label})`;
    return `${cleanName} · ${hoverEl.rect.w}×${hoverEl.rect.h} mm${hoverEl.rotated ? ' (rotated 90°)' : ''}`;
  };

  const renderExhibitCard = (
    slot: 'A' | 'B',
    bundle: PlanBundle | null,
    hoverEl: HoveredElement | null,
    onHover: (el: HoveredElement | null) => void,
  ) => {
    if (!bundle) {
      return (
        <article className="exhibit-card">
          <div className="exhibit-card-head">
            <div>
              <span className="exhibit-kicker">UNAVAILABLE</span>
              <h2 className="exhibit-card-title">Alternative Strategy</h2>
            </div>
          </div>
          <div className="svg-stage" style={{ alignItems: 'center', color: 'var(--ink-muted)' }}>
            No alternative plan is available for the current parameters.
          </div>
        </article>
      );
    }

    const desc = describePlanStrategy(bundle, problem);
    const isBest = bundle.ranked.rank === 1 && !flipInfo.isStrategyTie;
    const isTie = flipInfo.isStrategyTie && bundle.ranked.rank === 1;
    const outcome = activeGhostScenario
      ? bundle.ranked.evaluation.outcomes.find((o) => o.scenarioId === activeGhostScenario.id) ?? null
      : null;

    const slotReplayStep =
      replayStep === null ? null : Math.min(replayStep, slot === 'A' ? cutsA.length : cutsB.length);

    const newSheetsCount = bundle.plan.layouts.filter((l) => l.source.kind === 'new-stock').length;

    return (
      <article
        className={`exhibit-card ${isBest ? 'is-recommended' : ''}`}
        aria-label={`${desc.title} layout`}
      >
        <div className="exhibit-card-head">
          <div>
            <span className={`exhibit-kicker ${isBest ? 'is-teal' : isTie ? 'is-amber' : ''}`}>
              {isTie ? 'BREAK-EVEN TIE' : isBest ? 'RECOMMENDED' : 'ALTERNATIVE'}
            </span>
            <h2 className="exhibit-card-title">{desc.title}</h2>
            <p className="exhibit-card-sub">{desc.subtitle}</p>
          </div>

          <div className="exhibit-cost-block">
            <div className={`exhibit-cost-value ${isBest ? 'is-teal' : ''}`}>
              {formatCostScaled(bundle.ranked.expectedCostScaled)}
            </div>
            <div className="exhibit-cost-label">Expected cost</div>
          </div>
        </div>

        {/* Dominant Synchronized SVG Diagram */}
        <PlanCanvas
          slotKey={`explore-${slot}-${bundle.plan.id}`}
          problem={problem}
          plan={bundle.plan}
          verified={{
            ok: true,
            metrics: {
              totalAreaMm2: bundle.plan.layouts.reduce((s, l) => s + l.width * l.height, 0),
              partAreaMm2: bundle.parts.reduce((s, p) => s + p.rect.w * p.rect.h, 0),
              kerfAreaMm2: bundle.ranked.kerfAreaMm2,
              remainingAreaMm2: bundle.offcuts.reduce((s, o) => s + o.rect.w * o.rect.h, 0),
              newSheetsUsed: newSheetsCount,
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
          maxDrawWidth={420}
          maxDrawHeight={340}
          compactGhostNewSheet={true}
          hideInternalIds={true}
          hideSheetCaption={true}
          showGhostNewSheetInStage={false}
        />

        {/* Crisp 1-line Bottom Consequence Strip */}
        <div className="exhibit-card-foot">
          <span className="exhibit-foot-left">
            {hoverEl ? formatHoverText(hoverEl) : `Today · ${formatCostMinor(bundle.ranked.evaluation.todayCostMinor)}`}
          </span>{' '}

          {activeGhostScenario && outcome ? (
            outcome.placement.kind === 'existing-offcut' ? (
              <span className="exhibit-foot-right is-teal">
                Order {activeGhostScenario.id} fits · +0
              </span>
            ) : outcome.placement.kind === 'new-stock' ? (
              <span className="exhibit-foot-right is-crimson">
                New sheet for {activeGhostScenario.id} · +{formatCostMinor(outcome.placement.additionalCostMinor)}
              </span>
            ) : (
              <span className="exhibit-foot-right is-amber">
                Infeasible for {activeGhostScenario.id}
              </span>
            )
          ) : (
            <span className="exhibit-foot-right">
              Leaves {desc.largestOffcutLabel}
            </span>
          )}
        </div>
      </article>
    );
  };

  const s0Pct = s0 ? Math.round(s0.probabilityBp / 100) : 0;

  return (
    <div className="explore-wrap">
      {/* Editorial Hero Statement */}
      <section className="explore-hero" aria-label="Counterfactual Material Experiment">
        <div className="explore-hero-copy">
          <h1 className="explore-headline">Same order. Different future.</h1>
          <p className="explore-lead">
            Both cutting plans use one sheet today. But the shape of what remains determines tomorrow&apos;s cost.
          </p>
          <p className="explore-spec">{formatProblemQuickSpec(problem)}</p>
        </div>

        {planA && planB && (
          <div className="explore-outcome-summary" role="status">
            {flipInfo.isStrategyTie ? (
              <>
                <div className="explore-outcome-hero-num">Tie</div>
                <div className="explore-outcome-label-strong">
                  both cost {formatCostScaled(planA.ranked.expectedCostScaled)}
                </div>
                <div className="explore-outcome-sub">
                  Adjust likelihood to reveal winning cut
                </div>
              </>
            ) : savingsVsB ? (
              <>
                <div className="explore-outcome-hero-num is-teal">{savingsVsB.percentText}</div>
                <div className="explore-outcome-label-strong is-teal">lower expected cost</div>
                <div className="explore-outcome-sub">
                  {formatCostScaled(savingsVsB.savedScaled)} minor units saved ({formatCostScaled(planA.ranked.expectedCostScaled)} vs{' '}
                  {formatCostScaled(planB.ranked.expectedCostScaled)})
                </div>
              </>
            ) : (
              <>
                <div className="explore-outcome-hero-num">
                  {formatCostScaled(planA.ranked.expectedCostScaled)}
                </div>
                <div className="explore-outcome-label-strong">expected total cost</div>
                <div className="explore-outcome-sub">Lowest cost among evaluated plans</div>
              </>
            )}
          </div>
        )}
      </section>

      {suiteErrors.length > 0 && (
        <div className="issue-list" role="alert">
          {suiteErrors.map((iss, i) => (
            <div key={i}>
              <strong>{iss.code}:</strong> {iss.message}
            </div>
          ))}
        </div>
      )}

      {/* Clean Borderless Discovery Band */}
      <section className="explore-discovery-band" aria-label="Interactive Future Scenario Discovery">
        <div className="explore-ghost-group">
          <span className="explore-control-label">Preview future order</span>
          <div className="ghost-selector">
            <button
              type="button"
              className={`ghost-pill ${activeGhostScenarioId === null ? 'is-active' : ''}`}
              onClick={() => onSelectGhostScenario(null)}
            >
              Today only
            </button>
            {scenarios.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`ghost-pill ${activeGhostScenarioId === s.id ? 'is-active' : ''}`}
                onClick={() => onSelectGhostScenario(s.id)}
              >
                {s.id} · {s.part.width} × {s.part.height}
              </button>
            ))}
          </div>
        </div>

        {s0 && (
          <div className="explore-probability-control">
            <div className="explore-prob-header">
              <span className="explore-control-label">Scenario likelihood</span>
              <span className="explore-prob-readout">
                {s0.id} <strong>{formatBpAsPercent(s0.probabilityBp)}</strong>
                {s1 ? (
                  <>
                    {' '}
                    / {s1.id} <strong>{formatBpAsPercent(s1.probabilityBp)}</strong>
                  </>
                ) : null}
              </span>
            </div>

            <div className="explore-slider-shell">
              <input
                type="range"
                className="precision-slider"
                min={0}
                max={100}
                step={1}
                aria-label={`Adjust likelihood of future order ${s0.id}`}
                value={s0Pct}
                style={{ '--slider-pct': `${s0Pct}%` } as React.CSSProperties}
                onChange={(e) => handleExploreSliderChange(Number(e.target.value))}
              />

              {flipInfo.breakEvenPercentS0 !== null && (
                <button
                  type="button"
                  className="breakeven-tick-btn"
                  style={{ left: `${flipInfo.breakEvenPercentS0}%` }}
                  onClick={() => handleExploreSliderChange(flipInfo.breakEvenPercentS0!)}
                  title={`Jump to ${flipInfo.breakEvenPercentS0}% break-even`}
                >
                  <span className="breakeven-tick-line" />
                  <span className="breakeven-tick-label">{flipInfo.breakEvenPercentS0}% break-even</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Dominant Side-by-Side Cutting Diagrams */}
      <section className="explore-compare-grid" aria-label="Synchronized Cutting Plan Comparison">
        {renderExhibitCard('A', planA, hoverA, setHoverA)}
        {renderExhibitCard('B', planB, hoverB, setHoverB)}
      </section>

      {/* Clean Legend + Cut Replay + Engineering Lab Entry */}
      <footer className="explore-footer-bar">
        <div className="explore-legend" aria-label="Geometry Key">
          <span className="legend-item">
            <span className="legend-swatch swatch-birch" /> Today&apos;s parts
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-offcut" /> Remaining offcut
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-ghost" /> Future order fits
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-new" /> Additional sheet required
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="replay-controls">
            <button
              type="button"
              className="btn btn-teal"
              onClick={onTogglePlay}
              disabled={maxReplaySteps === 0}
            >
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
              {isPlaying ? 'Pause' : 'Replay cuts'}
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => onStepReplay(-1)}
              disabled={maxReplaySteps === 0 || replayStep === 0}
              aria-label="Step back one cut"
            >
              <StepBackIcon />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => onStepReplay(1)}
              disabled={maxReplaySteps === 0 || replayStep === null || replayStep >= maxReplaySteps}
              aria-label="Step forward one cut"
            >
              <StepForwardIcon />
            </button>
            {replayStep !== null && (
              <button type="button" className="btn" onClick={onResetReplay}>
                <ResetIcon /> Full
              </button>
            )}
          </div>

          <button type="button" className="btn" onClick={onOpenEngineeringLab}>
            Engineering Lab →
          </button>
        </div>
      </footer>
    </div>
  );
};
