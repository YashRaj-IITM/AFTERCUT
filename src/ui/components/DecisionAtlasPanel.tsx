import React from 'react';
import type { BoundaryAnalysis, DecisionAtlas, RobustRanking } from '../decisionBridge';
import { formatCostMinor } from '../presets';

interface DecisionAtlasPanelProps {
  atlas: DecisionAtlas | null;
  boundary: BoundaryAnalysis | null;
  robust: RobustRanking | null;
}

const CHART_W = 540;
const CHART_H = 220;
const PAD_L = 56;
const PAD_R = 20;
const PAD_T = 24;
const PAD_B = 34;

export const DecisionAtlasPanel: React.FC<DecisionAtlasPanelProps> = ({ atlas, boundary, robust }) => {
  if (!atlas && !boundary && !robust) {
    return (
      <div className="view-grid-2">
        <section className="panel" aria-label="Decision Atlas Integration">
          <div className="panel-header">
            <div className="panel-title">
              <span>Decision Atlas · Exact Lower Envelope</span>
              <span className="badge badge-amber">Awaiting src/decision</span>
            </div>
          </div>
          <div style={{ padding: 12 }}>
            <div className="integration-slot">
              <div className="integration-slot-head">
                <strong className="mono" style={{ fontSize: 12 }}>
                  src/decision · DecisionAtlas (BigInt Lower Envelope)
                </strong>
                <span className="badge">Integration Ready</span>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
                Prepared for <code>pairSweepPath</code> + <code>atlasFromMatrix</code>: renders optimal closed
                intervals, rational breakpoints, dominated lines, and <code>nearestBoundaries</code> shift distances.
              </p>
            </div>
          </div>
        </section>

        <section className="panel" aria-label="Nearest Boundary & Robust Ranking Integration">
          <div className="panel-header">
            <div className="panel-title">
              <span>Simplex Boundary &amp; Robust Γ-Minimax</span>
              <span className="badge badge-amber">Awaiting src/decision</span>
            </div>
          </div>
          <div style={{ padding: 12 }}>
            <div className="integration-slot">
              <div className="integration-slot-head">
                <strong className="mono" style={{ fontSize: 12 }}>
                  src/decision · BoundaryAnalysis &amp; RobustRanking
                </strong>
                <span className="badge">Integration Ready</span>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
                Prepared for <code>boundaryFromMatrix</code> (exact total-variation shift in bp) and{' '}
                <code>robustFromMatrix</code> (box worst-case / best-case bounds and robust dominance).
              </p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const renderAtlasSvg = (a: DecisionAtlas) => {
    const plotW = CHART_W - PAD_L - PAD_R;
    const plotH = CHART_H - PAD_T - PAD_B;

    const costs = a.lines.flatMap((l) => [l.costAtStartMinor, l.costAtEndMinor]);
    const minC = Math.min(...costs);
    const maxC = Math.max(...costs);
    const span = Math.max(100, maxC - minC);
    const yMin = Math.max(0, Math.floor((minC - span * 0.15) / 50) * 50);
    const yMax = Math.ceil((maxC + span * 0.15) / 50) * 50;

    const xOf = (tVal: number) => PAD_L + tVal * plotW;
    const yOf = (cost: number) => PAD_T + (1 - (cost - yMin) / Math.max(1, yMax - yMin)) * plotH;

    const palette = ['#1E6B64', '#9A5B13', '#2F6F4E', '#43474F', '#B83227'];

    return (
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label="Decision Atlas lower envelope"
      >
        {/* Optimal intervals band along top */}
        {a.intervals.map((iv, idx) => {
          const x1 = xOf(iv.from.t.value);
          const x2 = xOf(iv.to.t.value);
          return (
            <g key={`iv-${idx}`}>
              <rect
                x={x1}
                y={PAD_T}
                width={Math.max(1, x2 - x1)}
                height={14}
                fill={idx % 2 === 0 ? '#EAF3F2' : '#F8EFE4'}
                stroke="#D4D1C7"
                strokeWidth="0.7"
              />
              <text
                x={(x1 + x2) / 2}
                y={PAD_T + 10}
                textAnchor="middle"
                fontSize="8.5"
                fontFamily="var(--font-mono)"
                fontWeight="700"
                fill="#141619"
              >
                {iv.optimalPlanIds.join(',')}
              </text>
            </g>
          );
        })}

        {/* Axes */}
        <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={PAD_T + plotH} stroke="#141619" strokeWidth="1.2" />
        <line x1={PAD_L} y1={PAD_T + plotH} x2={CHART_W - PAD_R} y2={PAD_T + plotH} stroke="#141619" strokeWidth="1.2" />

        {/* Y labels */}
        {[yMin, Math.round((yMin + yMax) / 2), yMax].map((v) => (
          <text
            key={v}
            x={PAD_L - 6}
            y={yOf(v) + 3}
            textAnchor="end"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fill="#686D76"
          >
            {formatCostMinor(v)}
          </text>
        ))}

        {/* Candidate cost lines */}
        {a.lines.map((line, idx) => {
          const isDom = line.status === 'never-optimal';
          const color = isDom ? '#B4B0A4' : palette[idx % palette.length]!;
          return (
            <line
              key={line.planIds.join('-')}
              x1={xOf(0)}
              y1={yOf(line.costAtStartMinor)}
              x2={xOf(1)}
              y2={yOf(line.costAtEndMinor)}
              stroke={color}
              strokeWidth={isDom ? 1.2 : 2.2}
              strokeDasharray={isDom ? '3 3' : undefined}
            />
          );
        })}

        {/* Exact rational breakpoints */}
        {a.breakpoints.map((bp, idx) => {
          const cx = xOf(bp.t.value);
          return (
            <g key={`bp-${idx}`}>
              <line x1={cx} y1={PAD_T} x2={cx} y2={PAD_T + plotH} stroke="#B83227" strokeWidth="1.2" strokeDasharray="3 2" />
              <circle cx={cx} cy={yOf(bp.expectedCostMinor)} r="3.5" fill="#B83227" />
              <text x={cx} y={CHART_H - 14} textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill="#B83227">
                t={bp.t.num}/{bp.t.den}
              </text>
            </g>
          );
        })}

        {/* Current operating point */}
        {a.current && (
          <g>
            <line
              x1={xOf(a.current.point.t.value)}
              y1={PAD_T}
              x2={xOf(a.current.point.t.value)}
              y2={PAD_T + plotH}
              stroke="#141619"
              strokeWidth="1.4"
            />
            <circle cx={xOf(a.current.point.t.value)} cy={yOf(a.current.point.expectedCostMinor)} r="4" fill="#141619" />
          </g>
        )}

        <text x={PAD_L + plotW / 2} y={CHART_H - 2} textAnchor="middle" fontSize="9.5" fontFamily="var(--font-mono)" fill="#43474F">
          {a.path.label ?? 'Probability Sweep t ∈ [0, 1]'}
        </text>
      </svg>
    );
  };

  return (
    <div className="view-grid-2">
      {/* Decision Atlas */}
      {atlas && (
        <section className="panel" aria-label="Decision Atlas">
          <div className="panel-header">
            <div className="panel-title">
              <span>Decision Atlas · Exact Lower Envelope</span>
              <span className="badge badge-success">src/decision Connected</span>
            </div>
            <span className="badge">{atlas.breakpoints.length} Breakpoint(s)</span>
          </div>
          <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {renderAtlasSvg(atlas)}
            {atlas.current && atlas.current.nearestBoundaries.length > 0 && (
              <div className="engine-status-box">
                <div style={{ fontWeight: 700, fontSize: 11 }}>
                  Nearest Path Threshold ({atlas.current.nearestBoundaries[0]!.direction}):
                </div>
                <div className="mono" style={{ fontSize: 11 }}>
                  Next optimal: {atlas.current.nearestBoundaries[0]!.nextPlanIds.join(', ')} · Δbp:{' '}
                  {Object.entries(atlas.current.nearestBoundaries[0]!.deltaBp)
                    .map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${v}`)
                    .join(', ')}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Nearest Boundary & Robust Ranking */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {boundary && (
          <section className="panel" aria-label="Simplex Nearest Recommendation Boundary">
            <div className="panel-header">
              <div className="panel-title">
                <span>Nearest Simplex Boundary</span>
                <span className="badge badge-success">Exact Rational</span>
              </div>
            </div>
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {boundary.nearest ? (
                <div className="engine-status-box">
                  {(() => {
                    const recSet = new Set(boundary.recommendedPlanIds);
                    const isEquivalenceTie =
                      boundary.nearest.shiftBp.value === 0 && recSet.has(boundary.nearest.competitorPlanId);
                    const nextNonTied = boundary.byCompetitor.find(
                      (c) => !recSet.has(c.planId) && c.shiftBp !== null && c.shiftBp.value > 0,
                    );
                    return (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                          <span>
                            <strong>{boundary.nearest.recommendedPlanId}</strong> ties{' '}
                            <strong>{boundary.nearest.competitorPlanId}</strong>
                            {isEquivalenceTie ? ' (equivalent candidate tie)' : ''}
                          </span>
                          <span className="badge badge-amber">
                            {isEquivalenceTie
                              ? 'Equivalent Tie (0 bp)'
                              : `Shift ${(boundary.nearest.shiftBp.value / 100).toFixed(2)}% (${boundary.nearest.shiftBp.num}/${boundary.nearest.shiftBp.den} bp)`}
                          </span>
                        </div>
                        {nextNonTied && nextNonTied.shiftBp && (
                          <div className="mono" style={{ fontSize: 11, color: 'var(--teal)' }}>
                            Nearest strategy shift: <strong>{nextNonTied.planId}</strong> ties after{' '}
                            {(nextNonTied.shiftBp.value / 100).toFixed(2)}% probability shift
                          </div>
                        )}
                      </>
                    );
                  })()}
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                    Moves:{' '}
                    {boundary.nearest.moves.length === 0
                      ? 'Already tied (0 bp shift)'
                      : boundary.nearest.moves
                          .map((m) => `${m.fromOutcomeId} → ${m.toOutcomeId} (${(m.bp.value / 100).toFixed(2)}%)`)
                          .join(', ')}
                  </div>
                </div>
              ) : (
                <div className="engine-status-box">
                  Recommendation is probability-proof: no competitor can tie under any valid distribution.
                </div>
              )}
            </div>
          </section>
        )}

        {robust && (
          <section className="panel" aria-label="Robust Box Ranking">
            <div className="panel-header">
              <div className="panel-title">
                <span>Robust Γ-Minimax Ranking</span>
                <span className="badge badge-teal">Minimax: {robust.minimaxPlanIds.join(', ')}</span>
              </div>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="align-left">Rank</th>
                    <th className="align-left">Plan</th>
                    <th>Best Case</th>
                    <th>Worst Case</th>
                    <th className="align-left">Dominated By</th>
                  </tr>
                </thead>
                <tbody>
                  {robust.entries.map((r) => (
                    <tr key={r.planId}>
                      <td className="align-left">#{r.rank}</td>
                      <td className="align-left">{r.planId}</td>
                      <td>{formatCostMinor(r.bestCaseExpectedMinor)}</td>
                      <td style={{ fontWeight: 700 }}>{formatCostMinor(r.worstCaseExpectedMinor)}</td>
                      <td
                        className="align-left"
                        style={{ whiteSpace: 'normal', maxWidth: 220, wordBreak: 'break-word', fontSize: 11 }}
                        title={r.robustlyDominatedBy.join(', ')}
                      >
                        {r.robustlyDominatedBy.length === 0 ? (
                          <span className="badge badge-success">Undominated</span>
                        ) : r.robustlyDominatedBy.length > 3 ? (
                          `${r.robustlyDominatedBy.slice(0, 3).join(', ')} +${r.robustlyDominatedBy.length - 3} more`
                        ) : (
                          r.robustlyDominatedBy.join(', ')
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
