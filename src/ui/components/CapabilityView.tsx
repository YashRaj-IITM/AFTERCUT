import React from 'react';
import type { CutProblem, FutureScenario } from '../../core';
import { placePartInRegion } from '../../core';
import type { CapabilityComparison, PlanCapability } from '../decisionBridge';
import { formatArea, formatCostMinor, formatPct } from '../presets';
import type { PlanBundle } from '../types';
import { CapabilityMapPanel } from './CapabilityMapPanel';
import { OffcutInventoryPanel } from './OffcutInventoryPanel';

interface CapabilityViewProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  bundles: PlanBundle[];
  planA: PlanBundle | null;
  planB: PlanBundle | null;
  capabilityComparison: CapabilityComparison | null;
  planACapability: PlanCapability | null;
  capabilityCanRotate?: boolean;
  onToggleCapabilityRotate?: () => void;
  onPromoteOffcutToStock: (offcut: { id: string; width: number; height: number }) => void;
}

export const CapabilityView: React.FC<CapabilityViewProps> = ({
  problem,
  scenarios,
  bundles,
  planA,
  planB,
  capabilityComparison,
  planACapability,
  capabilityCanRotate = true,
  onToggleCapabilityRotate,
  onPromoteOffcutToStock,
}) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Live Engine Capability Matrix (computed from src/core) */}
      <section className="panel" aria-label="Offcut Capability Matrix">
        <div className="panel-header">
          <div className="panel-title">
            <span>Offcut Geometric Capability · Live Engine Data</span>
            <span className="badge badge-teal">{bundles.length} Plans Evaluated</span>
          </div>
          <span className="panel-subtitle">
            Exact largest offcut, residual yield, and per-scenario fit via verifyPlan + findFuturePlacement
          </span>
        </div>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="align-left">Rank</th>
                <th className="align-left">Plan</th>
                <th>Offcuts Left</th>
                <th>Largest Offcut</th>
                <th>Offcut Area</th>
                <th>Total Area Yield</th>
                {scenarios.map((s) => (
                  <th key={s.id}>
                    {s.id} ({s.part.width}×{s.part.height})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bundles.slice(0, 15).map((b) => {
                const totalArea = b.plan.layouts.reduce((s, l) => s + l.width * l.height, 0);
                const partArea = b.parts.reduce((s, p) => s + p.rect.w * p.rect.h, 0);
                const offcutArea = b.offcuts.reduce((s, o) => s + o.rect.w * o.rect.h, 0);
                const largest = b.offcuts.reduce(
                  (best, o) => (o.rect.w * o.rect.h > best.w * best.h ? o.rect : best),
                  { x: 0, y: 0, w: 0, h: 0 },
                );

                return (
                  <tr key={b.plan.id}>
                    <td className="align-left">#{b.ranked.rank}</td>
                    <td className="align-left" style={{ fontWeight: 600 }}>
                      {b.plan.id}
                    </td>
                    <td>{b.offcuts.length}</td>
                    <td>{largest.w > 0 ? `${largest.w}×${largest.h} mm` : '—'}</td>
                    <td>{formatArea(offcutArea)}</td>
                    <td>{totalArea > 0 ? formatPct(partArea / totalArea) : '—'}</td>
                    {scenarios.map((s) => {
                      const out = b.ranked.evaluation.outcomes.find((o) => o.scenarioId === s.id);
                      if (!out) return <td key={s.id}>—</td>;
                      return (
                        <td key={s.id}>
                          {out.placement.kind === 'existing-offcut' ? (
                            <span className="badge badge-success">
                              {out.placement.offcutId} (+0)
                            </span>
                          ) : out.placement.kind === 'new-stock' ? (
                            <span className="badge badge-crimson">
                              New Sheet (+{formatCostMinor(out.placement.additionalCostMinor)})
                            </span>
                          ) : (
                            <span className="badge badge-amber">Infeasible</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Proportional SVG Offcut Envelope Comparison + 2D Material Capability Map */}
      <div className="view-grid-2">
        <section className="panel" aria-label="Offcut Envelope Comparison">
          <div className="panel-header">
            <div className="panel-title">Resulting Offcut Envelopes · Slot A vs Slot B</div>
          </div>
          <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              { tag: 'Slot A', bundle: planA },
              { tag: 'Slot B', bundle: planB },
            ].map(({ tag, bundle }) => {
              if (!bundle) return null;
              return (
                <div
                  key={tag}
                  style={{
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius-xs)',
                    padding: 10,
                    background: 'var(--surface-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {tag}: {bundle.plan.id}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {bundle.offcuts.length} offcuts
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {bundle.offcuts.map((o) => {
                      const fitIds = scenarios
                        .filter((s) => placePartInRegion(o.rect.w, o.rect.h, s.part, problem.kerf) !== null)
                        .map((s) => s.id);
                      return (
                        <div
                          key={o.id}
                          style={{
                            border: '1px solid var(--line-strong)',
                            background: 'var(--surface)',
                            padding: '5px 8px',
                            borderRadius: 'var(--radius-xs)',
                          }}
                          className="mono"
                        >
                          <div style={{ fontWeight: 700, fontSize: 11 }}>
                            {o.id}: {o.rect.w}×{o.rect.h} mm
                          </div>
                          <div style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                            {formatArea(o.rect.w * o.rect.h)} · Fits:{' '}
                            {fitIds.length > 0 ? fitIds.join(', ') : 'None of active scenarios'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {onToggleCapabilityRotate && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className={`btn btn-sm ${capabilityCanRotate ? 'btn-teal' : ''}`}
                onClick={onToggleCapabilityRotate}
                aria-pressed={capabilityCanRotate}
              >
                Map Rotation: {capabilityCanRotate ? '90° Allowed' : 'Grain Locked'}
              </button>
            </div>
          )}
          <CapabilityMapPanel
            comparison={capabilityComparison}
            singleCapability={planACapability}
            scenarios={scenarios}
          />
        </div>
      </div>

      {/* Offcut Inventory Thumbnails */}
      <OffcutInventoryPanel
        problem={problem}
        scenarios={scenarios}
        planALabel={`A · ${planA?.plan.id ?? '-'}`}
        planAOffcuts={planA?.offcuts.map((o) => ({ id: o.id, width: o.rect.w, height: o.rect.h })) ?? []}
        planBLabel={planB && planB.plan.id !== planA?.plan.id ? `B · ${planB.plan.id}` : null}
        planBOffcuts={
          planB && planB.plan.id !== planA?.plan.id
            ? planB.offcuts.map((o) => ({ id: o.id, width: o.rect.w, height: o.rect.h }))
            : []
        }
        highlightedOffcutId={null}
        onHighlightOffcut={() => {}}
        onPromoteOffcutToStock={onPromoteOffcutToStock}
      />
    </div>
  );
};
