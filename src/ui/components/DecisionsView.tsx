import React from 'react';
import { NO_ORDER_ID, type CutProblem, type FutureScenario, type RankingResult } from '../../core';
import type { DecisionSuiteData } from '../decisionBridge';
import { formatArea, formatBpAsPercent, formatCostMinor, formatCostScaled } from '../presets';
import type { PlanBundle } from '../types';
import { CostCrossoverChart } from './CostCrossoverChart';
import { DecisionAtlasPanel } from './DecisionAtlasPanel';
import { DecisionLedgerPanel } from './DecisionLedgerPanel';
import { ParetoAnalysisPanel } from './ParetoAnalysisPanel';

/** Null regret means the scenario is infeasible for this candidate (no cost exists): never show it as +0. */
function formatRegret(regret: number | null | undefined): string {
  return regret === null || regret === undefined ? 'n/a (infeasible)' : `+${formatCostMinor(regret)}`;
}

interface DecisionsViewProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  ranking: RankingResult;
  bundles: PlanBundle[];
  planA: PlanBundle | null;
  planB: PlanBundle | null;
  decisionSuite: DecisionSuiteData | null;
  cvarAlphaBp?: number;
  robustBoxMarginBp?: number;
  onChangeCvarAlphaBp?: (bp: number) => void;
  onChangeRobustBoxMarginBp?: (bp: number) => void;
  onSelectPlanA: (id: string) => void;
  onSelectPlanB: (id: string) => void;
}

export const DecisionsView: React.FC<DecisionsViewProps> = ({
  problem,
  scenarios,
  ranking,
  bundles,
  planA,
  planB,
  decisionSuite,
  cvarAlphaBp = 9000,
  robustBoxMarginBp = 1500,
  onChangeCvarAlphaBp,
  onChangeRobustBoxMarginBp,
  onSelectPlanA,
  onSelectPlanB,
}) => {
  const massBp = scenarios.reduce((s, x) => s + x.probabilityBp, 0);
  const residualBp = Math.max(0, 10000 - massBp);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Full Ranking & Regret Matrix (Live src/core data) */}
      <section className="panel" aria-label="Full Decision & Regret Matrix">
        <div className="panel-header">
          <div className="panel-title">
            <span>Candidate Ranking &amp; Candidate-Relative Regret</span>
            {ranking.ok && ranking.bestTieGroup.length > 1 && (
              <span className="badge badge-amber">
                Tie Group: {ranking.bestTieGroup.join(', ')}
              </span>
            )}
          </div>
          <span className="panel-subtitle">
            Ordered by: expected cost → expected regret → kerf area → largest offcut → canonical key
          </span>
        </div>

        {ranking.ok ? (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="align-left">Rank</th>
                  <th className="align-left">Plan ID</th>
                  <th>Today Cost</th>
                  <th>Expected Cost</th>
                  <th>Exp. Regret</th>
                  <th>Max Regret</th>
                  {scenarios.map((s) => (
                    <th key={s.id}>
                      Regret ({s.id} · {formatBpAsPercent(s.probabilityBp)})
                    </th>
                  ))}
                  {residualBp > 0 && <th>Regret (None · {formatBpAsPercent(residualBp)})</th>}
                  <th>Kerf Area</th>
                  <th>Slots</th>
                </tr>
              </thead>
              <tbody>
                {bundles.map((b) => {
                  const r = b.ranked;
                  const isA = planA?.plan.id === b.plan.id;
                  const isB = planB?.plan.id === b.plan.id;
                  return (
                    <tr key={b.plan.id} className={isA ? 'is-selected-a' : isB ? 'is-selected-b' : ''}>
                      <td className="align-left">
                        #{r.rank}
                        {r.tiedForBest && ranking.bestTieGroup.length > 1 ? ' (tie)' : ''}
                      </td>
                      <td className="align-left" style={{ fontWeight: 600 }}>
                        {b.plan.id}
                      </td>
                      <td>{formatCostMinor(r.evaluation.todayCostMinor)}</td>
                      <td style={{ fontWeight: 700, color: r.tiedForBest ? 'var(--teal)' : undefined }}>
                        {formatCostScaled(r.expectedCostScaled)}
                      </td>
                      <td>{formatCostScaled(r.expectedRegretScaled)}</td>
                      <td>{formatCostMinor(r.maxRegretMinor)}</td>
                      {scenarios.map((s) => (
                        <td key={s.id}>{formatRegret(r.regretByScenario[s.id])}</td>
                      ))}
                      {residualBp > 0 && <td>{formatRegret(r.regretByScenario[NO_ORDER_ID])}</td>}
                      <td>{formatArea(r.kerfAreaMm2)}</td>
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
        ) : (
          <div style={{ padding: 14 }}>
            <div className="issue-list">
              {ranking.issues.map((i, idx) => (
                <div key={idx}>{i.message}</div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Sensitivity Crossover Chart */}
      <CostCrossoverChart
        problem={problem}
        scenarios={scenarios}
        planA={planA?.plan ?? null}
        planB={planB?.plan ?? null}
        planALabel={planA?.plan.id ?? 'Plan A'}
        planBLabel={planB?.plan.id ?? 'Plan B'}
      />

      {/* Decision Science Analysis Controls */}
      {(onChangeCvarAlphaBp || onChangeRobustBoxMarginBp) && (
        <div className="replay-bar" role="region" aria-label="Decision Science Parameters">
          {onChangeCvarAlphaBp && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="preset-label">CVaR Tail α:</span>
              {([8000, 9000, 9500] as const).map((alpha) => (
                <button
                  key={alpha}
                  type="button"
                  className={`btn btn-sm ${cvarAlphaBp === alpha ? 'btn-teal' : ''}`}
                  onClick={() => onChangeCvarAlphaBp(alpha)}
                >
                  {alpha / 100}%
                </button>
              ))}
            </div>
          )}
          {onChangeRobustBoxMarginBp && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="preset-label">Robust Uncertainty Box:</span>
              {([500, 1000, 1500, 2500] as const).map((margin) => (
                <button
                  key={margin}
                  type="button"
                  className={`btn btn-sm ${robustBoxMarginBp === margin ? 'btn-primary' : ''}`}
                  onClick={() => onChangeRobustBoxMarginBp(margin)}
                >
                  ±{margin / 100}%
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* src/decision Integration Panels: Decision Ledger (EVPI + CVaR + Baseline), Decision Atlas + Boundary + Robust, Pareto */}
      <DecisionLedgerPanel
        ledger={decisionSuite?.ledger ?? null}
        onSelectPlanA={onSelectPlanA}
        onSelectPlanB={onSelectPlanB}
      />

      <DecisionAtlasPanel
        atlas={decisionSuite?.atlas ?? null}
        boundary={decisionSuite?.boundary ?? null}
        robust={decisionSuite?.robust ?? null}
      />

      <ParetoAnalysisPanel pareto={decisionSuite?.pareto ?? null} />
    </div>
  );
};
