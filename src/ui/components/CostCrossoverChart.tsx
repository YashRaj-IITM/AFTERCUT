import React, { useMemo } from 'react';
import type { CutPlan, CutProblem, FutureScenario } from '../../core';
import { evaluateCandidate } from '../../core';
import { formatBpAsPercent, formatCostMinor } from '../presets';

interface CostCrossoverChartProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  planA: CutPlan | null;
  planB: CutPlan | null;
  planALabel: string;
  planBLabel: string;
}

const CHART_W = 540;
const CHART_H = 210;
const PAD_L = 56;
const PAD_R = 20;
const PAD_T = 18;
const PAD_B = 34;

export const CostCrossoverChart: React.FC<CostCrossoverChartProps> = ({
  problem,
  scenarios,
  planA,
  planB,
  planALabel,
  planBLabel,
}) => {
  const data = useMemo(() => {
    if (!planA || scenarios.length < 2) return null;
    const s0 = scenarios[0]!;
    const s1 = scenarios[1]!;

    // Compute exact expected costs across P(s0) from 0..10000 bp in 500 bp (5%) steps using real engine evaluateCandidate
    const steps: number[] = [];
    for (let bp = 0; bp <= 10000; bp += 500) steps.push(bp);

    const seriesA: Array<{ bp: number; cost: number }> = [];
    const seriesB: Array<{ bp: number; cost: number }> = [];

    for (const bp of steps) {
      const sweepScenarios: FutureScenario[] = [
        { ...s0, probabilityBp: bp },
        { ...s1, probabilityBp: 10000 - bp },
      ];
      const ea = evaluateCandidate(problem, planA, sweepScenarios, 'A');
      if (ea.ok && ea.evaluation.expectedCostMinor !== null) {
        seriesA.push({ bp, cost: ea.evaluation.expectedCostMinor });
      }
      if (planB) {
        const eb = evaluateCandidate(problem, planB, sweepScenarios, 'B');
        if (eb.ok && eb.evaluation.expectedCostMinor !== null) {
          seriesB.push({ bp, cost: eb.evaluation.expectedCostMinor });
        }
      }
    }

    if (seriesA.length < 2) return null;

    const allCosts = [...seriesA.map((p) => p.cost), ...seriesB.map((p) => p.cost)];
    const minCost = Math.min(...allCosts);
    const maxCost = Math.max(...allCosts);
    const span = Math.max(100, maxCost - minCost);
    const yMin = Math.max(0, Math.floor((minCost - span * 0.15) / 50) * 50);
    const yMax = Math.ceil((maxCost + span * 0.15) / 50) * 50;

    // Exact linear crossover if A and B cross
    let crossoverBp: number | null = null;
    if (seriesB.length === seriesA.length) {
      const a0 = seriesA[0]!.cost;
      const a1 = seriesA[seriesA.length - 1]!.cost;
      const b0 = seriesB[0]!.cost;
      const b1 = seriesB[seriesB.length - 1]!.cost;
      const d0 = a0 - b0;
      const d1 = a1 - b1;
      if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
        crossoverBp = Math.round((Math.abs(d0) / (Math.abs(d0) + Math.abs(d1))) * 10000);
      }
    }

    return {
      s0,
      s1,
      seriesA,
      seriesB,
      yMin,
      yMax,
      currentBp: s0.probabilityBp,
      crossoverBp,
    };
  }, [problem, scenarios, planA, planB]);

  if (!data) {
    return (
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title">Expected Cost Sensitivity</div>
        </div>
        <div style={{ padding: 14, fontSize: 12, color: 'var(--ink-muted)' }}>
          Add at least two feasible scenarios to plot the probability sensitivity crossover curve.
        </div>
      </section>
    );
  }

  const plotW = CHART_W - PAD_L - PAD_R;
  const plotH = CHART_H - PAD_T - PAD_B;
  const xOf = (bp: number) => PAD_L + (bp / 10000) * plotW;
  const yOf = (cost: number) => PAD_T + (1 - (cost - data.yMin) / Math.max(1, data.yMax - data.yMin)) * plotH;

  const polyA = data.seriesA.map((p) => `${xOf(p.bp).toFixed(1)},${yOf(p.cost).toFixed(1)}`).join(' ');
  const polyB = data.seriesB.map((p) => `${xOf(p.bp).toFixed(1)},${yOf(p.cost).toFixed(1)}`).join(' ');

  const yTicks = [data.yMin, Math.round((data.yMin + data.yMax) / 2), data.yMax];
  const xTicks = [0, 2500, 5000, 7500, 10000];

  return (
    <section className="panel" aria-label="Expected Cost Sensitivity Chart">
      <div className="panel-header">
        <div className="panel-title">
          <span>Counterfactual Cost Sensitivity</span>
          {data.crossoverBp !== null && (
            <span className="badge badge-amber">
              Crossover P({data.s0.id}) = {formatBpAsPercent(data.crossoverBp)}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 12, height: 2, background: 'var(--teal)', display: 'inline-block' }} />
            <span className="mono">{planALabel}</span>
          </span>
          {planB && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 12, height: 2, background: 'var(--amber)', display: 'inline-block' }} />
              <span className="mono">{planBLabel}</span>
            </span>
          )}
        </div>
      </div>

      <div style={{ padding: '10px 12px' }}>
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label="Expected cost sensitivity across scenario probabilities"
        >
          {/* Grid & Y ticks */}
          {yTicks.map((val) => {
            const cy = yOf(val);
            return (
              <g key={`yt-${val}`}>
                <line x1={PAD_L} y1={cy} x2={CHART_W - PAD_R} y2={cy} stroke="#E2DFD5" strokeWidth="1" />
                <text x={PAD_L - 6} y={cy + 3} textAnchor="end" fontSize="9.5" fontFamily="var(--font-mono)" fill="#686D76">
                  {formatCostMinor(val)}
                </text>
              </g>
            );
          })}

          {/* X ticks */}
          {xTicks.map((bp) => {
            const cx = xOf(bp);
            return (
              <g key={`xt-${bp}`}>
                <line x1={cx} y1={PAD_T} x2={cx} y2={PAD_T + plotH} stroke="#ECEAE2" strokeWidth="1" />
                <text x={cx} y={CHART_H - 12} textAnchor="middle" fontSize="9.5" fontFamily="var(--font-mono)" fill="#686D76">
                  {bp / 100}%
                </text>
              </g>
            );
          })}

          {/* Axes */}
          <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={PAD_T + plotH} stroke="#141619" strokeWidth="1.2" />
          <line x1={PAD_L} y1={PAD_T + plotH} x2={CHART_W - PAD_R} y2={PAD_T + plotH} stroke="#141619" strokeWidth="1.2" />

          {/* Series B */}
          {data.seriesB.length > 1 && (
            <polyline fill="none" stroke="#9A5B13" strokeWidth="2" strokeDasharray="5 3" points={polyB} />
          )}

          {/* Series A */}
          <polyline fill="none" stroke="#1E6B64" strokeWidth="2.4" points={polyA} />

          {/* Current probability hairline */}
          <line
            x1={xOf(data.currentBp)}
            y1={PAD_T}
            x2={xOf(data.currentBp)}
            y2={PAD_T + plotH}
            stroke="#141619"
            strokeWidth="1.2"
            strokeDasharray="2 2"
          />
          <text
            x={Math.min(CHART_W - PAD_R - 4, Math.max(PAD_L + 4, xOf(data.currentBp)))}
            y={PAD_T + 10}
            textAnchor={data.currentBp > 8000 ? 'end' : data.currentBp < 2000 ? 'start' : 'middle'}
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fontWeight="700"
            fill="#141619"
          >
            NOW {formatBpAsPercent(data.currentBp)}
          </text>

          {/* Axis label */}
          <text
            x={PAD_L + plotW / 2}
            y={CHART_H - 1}
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
            fill="#43474F"
          >
            P({data.s0.id}) · Complement P({data.s1.id}) = 100% − P({data.s0.id})
          </text>
        </svg>
      </div>
    </section>
  );
};
