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

  // Primary probability slider controls scenario[0] (linked to scenario[1] when 2 scenarios sum to 100%)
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

  const renderExhibitCard = (
    slot: 'A' | 'B',
    bundle: PlanBundle | null,
    otherBundle: PlanBundle | null,
    hoverEl: HoveredElement | null,
    onHover: (el: HoveredElement | null) => void,
  ) => {
    if (!bundle) {
      return (
        <article className="exhibit-card">
          <div className="exhibit-card-head">
            <h2 className="exhibit-card-title">Alternative Strategy</h2>
            <span className="badge">Unavailable</span>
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
    const savings =
      otherBundle && bundle.ranked.expectedCostScaled < otherBundle.ranked.expectedCostScaled
        ? modeledSavingsPercent(bundle.ranked.expectedCostScaled, otherBundle.ranked.expectedCostScaled)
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
            <div className="exhibit-card-title-row">
              <h2 className="exhibit-card-title">{desc.title}</h2>
              <span className="exhibit-plan-ref">{bundle.plan.id}</span>
            </div>
            <p className="exhibit-card-sub">{desc.subtitle}</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {isTie ? (
              <span className="badge badge-amber">Break-Even Tie</span>
            ) : isBest ? (
              <span className="badge badge-teal">Recommended</span>
            ) : (
              <span className="badge">Counterfactual</span>
            )}
          </div>
        </div>

        {/* Clean 3-column summary */}
        <div className="exhibit-metrics">
          <div className="exhibit-metric">
            <span className="exhibit-metric-label">Today&apos;s Sheet</span>
            <span className="exhibit-metric-val">
              {formatCostMinor(bundle.ranked.evaluation.todayCostMinor)}
            </span>
            <span className="exhibit-metric-note">
              {newSheetsCount} sheet{newSheetsCount === 1 ? '' : 's'}
            </span>
          </div>

          <div className="exhibit-metric">
            <span className="exhibit-metric-label">
              {activeGhostScenario ? `Ghost ${activeGhostScenario.id}` : 'Remaining Material'}
            </span>
            {outcome ? (
              outcome.placement.kind === 'existing-offcut' ? (
                <>
                  <span className="exhibit-metric-val is-teal">Fits (+0)</span>
                  <span className="exhibit-metric-note">Reuses {desc.largestOffcutLabel}</span>
                </>
              ) : outcome.placement.kind === 'new-stock' ? (
                <>
                  <span className="exhibit-metric-val is-crimson">
                    +{formatCostMinor(outcome.placement.additionalCostMinor)}
                  </span>
                  <span className="exhibit-metric-note">Requires +1 new sheet</span>
                </>
              ) : (
                <>
                  <span className="exhibit-metric-val is-amber">Infeasible</span>
                  <span className="exhibit-metric-note">Exceeds stock sheet</span>
                </>
              )
            ) : (
              <>
                <span className="exhibit-metric-val">{desc.largestOffcutLabel}</span>
                <span className="exhibit-metric-note">Largest offcut</span>
              </>
            )}
          </div>

          <div className="exhibit-metric">
            <span className="exhibit-metric-label">Expected Cost</span>
            <span className={`exhibit-metric-val ${isBest ? 'is-teal' : ''}`}>
              {formatCostScaled(bundle.ranked.expectedCostScaled)}
            </span>
            <span className="exhibit-metric-note">
              {savings ? `${savings.percentText} lower cost` : 'Modeled total'}
            </span>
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
          maxDrawWidth={290}
          maxDrawHeight={195}
          compactGhostNewSheet={true}
        />

        <div className="exhibit-card-foot">
          {hoverEl ? (
            <span>
              <strong>{hoverEl.label}</strong> · {hoverEl.rect.w}×{hoverEl.rect.h} mm
              {hoverEl.meta ? ` · ${hoverEl.meta}` : ''}
            </span>
          ) : (
            <span>
              Hover any region to inspect exact dimensions · Verified geometry
            </span>
          )}
        </div>
      </article>
    );
  };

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
          <div className="explore-outcome-callout" role="status">
            {flipInfo.isStrategyTie ? (
              <>
                <div className="explore-outcome-label">Exact Break-Even</div>
                <div className="explore-outcome-value">
                  Both strategies tie at {formatCostScaled(planA.ranked.expectedCostScaled)}
                </div>
                <div className="explore-outcome-sub">
                  Shift probability either way to reveal the winning geometry.
                </div>
              </>
            ) : savingsVsB ? (
              <>
                <div className="explore-outcome-label">Modeled Cost Advantage</div>
                <div className="explore-outcome-value is-teal">
                  {savingsVsB.percentText} lower expected cost
                </div>
                <div className="explore-outcome-sub">
                  Saves {formatCostScaled(savingsVsB.savedScaled)} minor units ({formatCostScaled(planA.ranked.expectedCostScaled)} vs{' '}
                  {formatCostScaled(planB.ranked.expectedCostScaled)})
                </div>
              </>
            ) : (
              <>
                <div className="explore-outcome-label">Recommended Plan</div>
                <div className="explore-outcome-value">
                  {formatCostScaled(planA.ranked.expectedCostScaled)} expected cost
                </div>
                <div className="explore-outcome-sub">Best among evaluated verified plans</div>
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

      {/* Interactive Probability & Ghost Order Discovery Strip */}
      <section className="explore-discovery-bar" aria-label="Interactive Future Scenario Discovery">
        <div className="explore-ghost-group">
          <span className="explore-control-label">Preview Future Order</span>
          <div className="ghost-selector">
            <button
              type="button"
              className={`ghost-pill ${activeGhostScenarioId === null ? 'is-active' : ''}`}
              onClick={() => onSelectGhostScenario(null)}
            >
              Today Only
            </button>
            {scenarios.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`ghost-pill ${activeGhostScenarioId === s.id ? 'is-active' : ''}`}
                onClick={() => onSelectGhostScenario(s.id)}
              >
                <span>
                  {s.id}: {s.part.width}×{s.part.height} mm
                </span>
                <span style={{ color: 'var(--ink-muted)' }}>({formatBpAsPercent(s.probabilityBp)})</span>
              </button>
            ))}
          </div>
        </div>

        {s0 && (
          <div className="explore-probability-control">
            <div className="explore-prob-header">
              <span className="explore-control-label">
                Likelihood of {s0.id} ({s0.part.width}×{s0.part.height})
                {s1 ? ' vs ' + s1.id + ' (' + s1.part.width + '×' + s1.part.height + ')' : ''}
              </span>
              <span className="explore-prob-readout">
                <strong>{formatBpAsPercent(s0.probabilityBp)}</strong>
                {s1 ? ` / ${formatBpAsPercent(s1.probabilityBp)}` : ''}
              </span>
            </div>

            <div className="explore-slider-shell">
              <input
                type="range"
                className="drafting-slider"
                min={0}
                max={100}
                step={1}
                aria-label={`Adjust probability of future order ${s0.id}`}
                value={Math.round(s0.probabilityBp / 100)}
                onChange={(e) => handleExploreSliderChange(Number(e.target.value))}
              />
              {flipInfo.breakEvenPercentS0 !== null && (
                <div
                  className="breakeven-marker"
                  style={{ left: `${flipInfo.breakEvenPercentS0}%` }}
                  title={`Break-even threshold at ${flipInfo.breakEvenPercentS0}%`}
                >
                  <span className="breakeven-tick" />
                  <span className="breakeven-label">{flipInfo.breakEvenPercentS0}% break-even</span>
                </div>
              )}
            </div>

            <div className="explore-flip-note">
              <span>{flipInfo.detailText}</span>
            </div>
          </div>
        )}
      </section>

      {/* Dominant Side-by-Side Cutting Diagrams */}
      <section className="explore-compare-grid" aria-label="Synchronized Cutting Plan Comparison">
        {renderExhibitCard('A', planA, planB, hoverA, setHoverA)}
        {renderExhibitCard('B', planB, planA, hoverB, setHoverB)}
      </section>

      {/* Material Legend + Cut Replay + Engineering Lab Entry */}
      <footer className="explore-footer-bar">
        <div className="explore-legend" aria-label="Geometry Key">
          <span className="legend-item">
            <span className="legend-swatch swatch-birch" /> Today&apos;s parts
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-offcut" /> Remaining offcut
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-ghost" /> Ghost Order fits (+0)
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-new" /> Additional sheet required
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="replay-controls">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onTogglePlay}
              disabled={maxReplaySteps === 0}
            >
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
              {isPlaying ? 'Pause' : 'Replay Cuts'}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={() => onStepReplay(-1)}
              disabled={maxReplaySteps === 0 || replayStep === 0}
              aria-label="Step back one cut"
            >
              <StepBackIcon />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={() => onStepReplay(1)}
              disabled={maxReplaySteps === 0 || replayStep === null || replayStep >= maxReplaySteps}
              aria-label="Step forward one cut"
            >
              <StepForwardIcon />
            </button>
            {replayStep !== null && (
              <button type="button" className="btn btn-sm" onClick={onResetReplay}>
                <ResetIcon /> Full
              </button>
            )}
          </div>

          <button type="button" className="btn btn-sm btn-teal" onClick={onOpenEngineeringLab}>
            Engineering Lab →
          </button>
        </div>
      </footer>
    </div>
  );
};
