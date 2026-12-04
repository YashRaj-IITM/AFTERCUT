import React from 'react';
import type { ParetoAnalysis } from '../decisionBridge';
import { formatArea, formatCostMinor } from '../presets';

interface ParetoAnalysisPanelProps {
  pareto: ParetoAnalysis | null;
}

export const ParetoAnalysisPanel: React.FC<ParetoAnalysisPanelProps> = ({ pareto }) => {
  if (!pareto) {
    return (
      <section className="panel" aria-label="Pareto Frontier & Dominance Witnesses">
        <div className="panel-header">
          <div className="panel-title">
            <span>Pareto Frontier &amp; Dominance Witnesses</span>
            <span className="badge badge-amber">Awaiting src/decision</span>
          </div>
          <span className="panel-subtitle">Bound to analyzePareto(ledger, objectives)</span>
        </div>
        <div style={{ padding: 12 }}>
          <div className="integration-slot">
            <div className="integration-slot-head">
              <strong className="mono" style={{ fontSize: 12 }}>
                src/decision · ParetoAnalysis
              </strong>
              <span className="badge">Integration Ready</span>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
              Prepared for exact integer multi-objective Pareto frontier extraction (<code>expectedCost</code>,{' '}
              <code>cvar</code>, <code>maxRegret</code>, <code>todayCost</code>), dominance witnesses, and
              probability-free <code>scenarioWitness</code> checks.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="panel" aria-label="Pareto Frontier & Dominance Witnesses">
      <div className="panel-header">
        <div className="panel-title">
          <span>Pareto Frontier &amp; Dominance Witnesses</span>
          <span className="badge badge-success">src/decision Connected</span>
        </div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <span className="badge badge-teal">Frontier: {pareto.frontierPlanIds.join(', ')}</span>
          <span className="badge">Objectives: {pareto.objectives.join(' · ')}</span>
        </div>
      </div>

      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th className="align-left">Plan</th>
              <th className="align-left">Status</th>
              {pareto.objectives.map((obj) => (
                <th key={obj}>{obj}</th>
              ))}
              <th className="align-left">Dominance / Probability-Free Witness</th>
            </tr>
          </thead>
          <tbody>
            {pareto.entries.map((entry) => (
              <tr key={entry.planId}>
                <td className="align-left" style={{ fontWeight: 700 }}>
                  {entry.planId}
                </td>
                <td className="align-left">
                  {entry.dominated ? (
                    <span className="badge badge-crimson">Dominated</span>
                  ) : (
                    <span className="badge badge-success">Frontier</span>
                  )}
                </td>
                {pareto.objectives.map((obj) => {
                  const v = entry.values[obj];
                  const formatted =
                    obj === 'kerfArea' || obj === 'largestOffcut' ? formatArea(v) : formatCostMinor(v);
                  return <td key={obj}>{formatted}</td>;
                })}
                <td className="align-left" style={{ whiteSpace: 'normal', maxWidth: 420, fontSize: 11 }}>
                  {entry.witness ? (
                    <div>{entry.witness.explanation}</div>
                  ) : (
                    <span style={{ color: 'var(--ink-muted)' }}>Non-dominated on selected objectives.</span>
                  )}
                  {entry.scenarioWitness && (
                    <div style={{ color: 'var(--crimson)', marginTop: 2 }}>
                      <strong>Probability-free:</strong> {entry.scenarioWitness.explanation}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
