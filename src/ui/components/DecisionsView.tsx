import React from 'react';
import { NO_ORDER_ID, type CutProblem, type FutureScenario, type RankingResult } from '../../core';
import type { DecisionModuleBundle } from '../decisionBridge';
import { formatArea, formatBpAsPercent, formatCostMinor, formatCostScaled } from '../presets';
import type { PlanBundle } from '../types';
import { CostCrossoverChart } from './CostCrossoverChart';

interface DecisionsViewProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  ranking: RankingResult;
  bundles: PlanBundle[];
  planA: PlanBundle | null;
  planB: PlanBundle | null;
  externalModules: DecisionModuleBundle | null;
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
  externalModules,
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
                        <td key={s.id}>+{formatCostMinor(r.regretByScenario[s.id] ?? 0)}</td>
                      ))}
                      {residualBp > 0 && <td>+{formatCostMinor(r.regretByScenario[NO_ORDER_ID] ?? 0)}</td>}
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

      {/* Integration Mounts for Claude Code's src/decision modules (no fabricated data) */}
      <div className="view-grid-2">
        {/* EVPI Integration Slot */}
        <section className="panel" aria-label="EVPI Integration Module">
          <div className="panel-header">
            <div className="panel-title">
              <span>EVPI · Expected Value of Perfect Information</span>
              <span className={`badge ${externalModules?.evpi ? 'badge-success' : 'badge-amber'}`}>
                {externalModules?.evpi ? 'src/decision Connected' : 'Awaiting src/decision'}
              </span>
            </div>
          </div>
          <div style={{ padding: 12 }}>
            {externalModules?.evpi ? (
              <div className="engine-status-box">
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Imperfect Info Expected Cost</span>
                  <strong className="mono">{formatCostMinor(externalModules.evpi.expectedCostWithImperfectInfoMinor)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Perfect Info Expected Cost</span>
                  <strong className="mono">{formatCostMinor(externalModules.evpi.expectedCostWithPerfectInfoMinor)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>EVPI</span>
                  <strong className="mono" style={{ color: 'var(--teal)' }}>
                    {formatCostMinor(externalModules.evpi.evpiMinor)}
                  </strong>
                </div>
              </div>
            ) : (
              <div className="integration-slot">
                <div className="integration-slot-head">
                  <strong className="mono" style={{ fontSize: 12 }}>
                    src/decision · EvpiBreakdown
                  </strong>
                  <span className="badge">Integration Ready</span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
                  Integration mount ready for Claude Code&apos;s exact EVPI solver (`EvpiBreakdown`). Values are
                  intentionally withheld until `src/decision` is present.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Decision Atlas Integration Slot */}
        <section className="panel" aria-label="Decision Atlas Integration Module">
          <div className="panel-header">
            <div className="panel-title">
              <span>Decision Atlas</span>
              <span className={`badge ${externalModules?.atlas ? 'badge-success' : 'badge-amber'}`}>
                {externalModules?.atlas ? 'src/decision Connected' : 'Awaiting src/decision'}
              </span>
            </div>
          </div>
          <div style={{ padding: 12 }}>
            {externalModules?.atlas ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {externalModules.atlas.regimes.map((reg) => (
                  <div key={reg.id} className="engine-status-box">
                    <strong className="mono">{reg.winningPlanId}</strong>
                    <span className="mono">{reg.probabilityRangeLabel}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="integration-slot">
                <div className="integration-slot-head">
                  <strong className="mono" style={{ fontSize: 12 }}>
                    src/decision · DecisionAtlasData
                  </strong>
                  <span className="badge">Integration Ready</span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
                  Integration mount ready for multi-dimensional probability-regime phase maps (`DecisionAtlasData`).
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Decision Ledger Integration Slot */}
      <section className="panel" aria-label="Decision Ledger Integration Module">
        <div className="panel-header">
          <div className="panel-title">
            <span>Decision Ledger</span>
            <span className={`badge ${externalModules?.ledger ? 'badge-success' : 'badge-amber'}`}>
              {externalModules?.ledger ? `${externalModules.ledger.length} Records` : 'Awaiting src/decision'}
            </span>
          </div>
        </div>
        <div style={{ padding: 12 }}>
          {externalModules?.ledger ? (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="align-left">Timestamp</th>
                    <th className="align-left">Chosen Plan</th>
                    <th>Expected Cost</th>
                    <th>Max Regret</th>
                    <th className="align-left">Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {externalModules.ledger.map((e) => (
                    <tr key={e.id}>
                      <td className="align-left">{e.timestampIso}</td>
                      <td className="align-left">{e.chosenPlanId}</td>
                      <td>{formatCostMinor(e.expectedCostMinor)}</td>
                      <td>{formatCostMinor(e.maxRegretMinor)}</td>
                      <td className="align-left">{e.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="integration-slot">
              <div className="integration-slot-head">
                <strong className="mono" style={{ fontSize: 12 }}>
                  src/decision · DecisionLedgerEntry[]
                </strong>
                <span className="badge">Integration Ready</span>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
                Prepared ledger table bound to `DecisionLedgerEntry[]`. Will record immutable counterfactual rationale,
                verified plan hashes, and realized outcomes once `src/decision` is connected.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
