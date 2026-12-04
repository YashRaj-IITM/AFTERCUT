import React from 'react';
import type { DecisionLedger } from '../decisionBridge';
import { formatBpAsPercent, formatCostMinor, formatCostScaled } from '../presets';

interface DecisionLedgerPanelProps {
  ledger: DecisionLedger | null;
  onSelectPlanA?: (planId: string) => void;
  onSelectPlanB?: (planId: string) => void;
}

export const DecisionLedgerPanel: React.FC<DecisionLedgerPanelProps> = ({
  ledger,
  onSelectPlanA,
  onSelectPlanB,
}) => {
  if (!ledger) {
    return (
      <section className="panel" aria-label="Decision Ledger, EVPI & CVaR">
        <div className="panel-header">
          <div className="panel-title">
            <span>Decision Ledger · EVPI · CVaR &amp; Conventional Baseline</span>
            <span className="badge badge-amber">Awaiting src/decision</span>
          </div>
          <span className="panel-subtitle">Bound to buildDecisionLedger / ledgerFromMatrix</span>
        </div>
        <div style={{ padding: 12 }}>
          <div className="integration-slot">
            <div className="integration-slot-head">
              <strong className="mono" style={{ fontSize: 12 }}>
                src/decision · DecisionLedger (EVPI + CVaR90 + Conventional Baseline)
              </strong>
              <span className="badge">Integration Ready</span>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
              Prepared to display candidate-relative EVPI, exact Rockafellar–Uryasev upper-tail CVaR90 with tail
              composition, future-blind conventional baseline comparison (`conventionalAdvantageRangeScaled`), minimax
              regret group, and full outcome provenance once <code>feature/decision-engine</code> (commit{' '}
              <code>15273a8</code>) is merged.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const cvarPct = Math.round(ledger.alphaBp / 100);

  return (
    <section className="panel" aria-label="Decision Ledger, EVPI & CVaR">
      <div className="panel-header">
        <div className="panel-title">
          <span>Decision Ledger · EVPI · CVaR{cvarPct}</span>
          <span className="badge badge-success">src/decision Connected</span>
        </div>
        <span className="panel-subtitle">
          Recommended: {ledger.recommendedPlanIds.join(', ')} · Minimax Regret:{' '}
          {ledger.minimaxRegretPlanIds.join(', ')} · Min CVaR{cvarPct}: {ledger.minCvarPlanIds.join(', ')}
        </span>
      </div>

      {/* Executive Summary Strip */}
      <div className="plan-metrics-strip" style={{ borderBottom: '1px solid var(--line)' }}>
        <div className="metric-cell">
          <span className="metric-k">vs Conventional ({ledger.baseline.planId})</span>
          <span
            className={`metric-v ${
              ledger.baseline.recommendedAdvantageScaled > 0
                ? 'is-teal'
                : ledger.baseline.recommendedAdvantageScaled < 0
                  ? 'is-crimson'
                  : ''
            }`}
          >
            {ledger.baseline.recommendedAdvantageScaled >= 0 ? '+' : ''}
            {formatCostScaled(ledger.baseline.recommendedAdvantageScaled)} saved
          </span>
        </div>
        <div className="metric-cell">
          <span className="metric-k">Candidate-Relative EVPI</span>
          <span className="metric-v is-amber">{formatCostScaled(ledger.evpi.evpiScaled)}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-k">Perfect Info Cost</span>
          <span className="metric-v">{formatCostScaled(ledger.evpi.expectedCostWithPerfectInformationScaled)}</span>
        </div>
        <div className="metric-cell">
          <span className="metric-k">Conventional Group Adv. Range</span>
          <span className="metric-v">
            {formatCostScaled(ledger.baseline.conventionalAdvantageRangeScaled.min)} ..{' '}
            {formatCostScaled(ledger.baseline.conventionalAdvantageRangeScaled.max)}
          </span>
        </div>
      </div>

      {/* Baseline & EVPI Details */}
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--bg-paper)',
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          fontSize: 11,
        }}
      >
        <span>{ledger.baseline.explanation}</span>
        <span className="mono" style={{ color: 'var(--ink-secondary)' }}>
          Foresight picks:{' '}
          {Object.entries(ledger.evpi.perfectInformationChoices)
            .map(([oid, ids]) => `${oid}→${ids.join('/')}`)
            .join(' · ')}
        </span>
      </div>

      {/* Full Ledger Entries Table */}
      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th className="align-left">Rank</th>
              <th className="align-left">Plan</th>
              <th>Today</th>
              <th>Exp. Future</th>
              <th>Exp. Total</th>
              <th>vs Baseline</th>
              <th>Max Regret</th>
              <th>CVaR{cvarPct}</th>
              <th className="align-left">Tail Composition</th>
              {(onSelectPlanA || onSelectPlanB) && <th>Slots</th>}
            </tr>
          </thead>
          <tbody>
            {ledger.entries.map((e) => (
              <tr key={e.planId}>
                <td className="align-left">#{e.rank}</td>
                <td className="align-left" style={{ fontWeight: 700 }}>
                  {e.planId}
                </td>
                <td>{formatCostMinor(e.todayCostMinor)}</td>
                <td>{formatCostScaled(e.expectedFutureCostScaled)}</td>
                <td style={{ fontWeight: 700 }}>{formatCostScaled(e.expectedTotalCostScaled)}</td>
                <td style={{ color: e.advantageOverBaselineScaled > 0 ? 'var(--teal)' : undefined }}>
                  {e.advantageOverBaselineScaled >= 0 ? '+' : ''}
                  {formatCostScaled(e.advantageOverBaselineScaled)}
                </td>
                <td>
                  {formatCostMinor(e.maxRegretMinor)}{' '}
                  <span style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                    ({e.maxRegretOutcomeIds.join(',')})
                  </span>
                </td>
                <td style={{ fontWeight: 700 }}>{formatCostMinor(e.cvar.valueMinor)}</td>
                <td className="align-left" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                  {e.cvar.tail
                    .map((t) => `${t.outcomeId} (${formatBpAsPercent(t.bp)} @ ${formatCostMinor(t.costMinor)})`)
                    .join(' + ')}
                </td>
                {(onSelectPlanA || onSelectPlanB) && (
                  <td>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      {onSelectPlanA && (
                        <button type="button" className="btn btn-sm" onClick={() => onSelectPlanA(e.planId)}>
                          A
                        </button>
                      )}
                      {onSelectPlanB && (
                        <button type="button" className="btn btn-sm" onClick={() => onSelectPlanB(e.planId)}>
                          B
                        </button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
