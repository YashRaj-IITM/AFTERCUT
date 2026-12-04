import React, { useState } from 'react';
import type { FutureScenario } from '../../core';
import type { CapabilityCategory, CapabilityComparison, ComparisonCell, PlanCapability } from '../decisionBridge';
import { formatInt } from '../presets';

interface CapabilityMapPanelProps {
  comparison: CapabilityComparison | null;
  singleCapability?: PlanCapability | null;
  scenarios: FutureScenario[];
  canRotate?: boolean;
  onToggleRotate?: () => void;
}

const CATEGORY_FILL: Record<CapabilityCategory, string> = {
  'a-only': '#1E6B64',
  'b-only': '#9A5B13',
  shared: '#C9A46B',
  unavailable: '#F7F6F2',
};

const CATEGORY_OPACITY: Record<CapabilityCategory, number> = {
  'a-only': 0.78,
  'b-only': 0.78,
  shared: 0.58,
  unavailable: 0.9,
};

export const CapabilityMapPanel: React.FC<CapabilityMapPanelProps> = ({
  comparison,
  singleCapability,
  scenarios,
  canRotate = true,
  onToggleRotate,
}) => {
  const [hoveredCell, setHoveredCell] = useState<ComparisonCell | null>(null);

  if (!comparison && !singleCapability) {
    return (
      <section className="panel" aria-label="Material Capability Map">
        <div className="panel-header">
          <div className="panel-title">
            <span>2D Material Capability Map</span>
            <span className="badge badge-amber">Awaiting src/decision</span>
          </div>
          <span className="panel-subtitle">
            Bound to compareCapabilities · offcutCapabilityMap · classifyDimension
          </span>
        </div>
        <div style={{ padding: 12 }}>
          <div className="integration-slot">
            <div className="integration-slot-head">
              <strong className="mono" style={{ fontSize: 12 }}>
                src/decision · CapabilityComparison
              </strong>
              <span className="badge">Integration Ready</span>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
              Ready to render the exact coordinate-compressed disjoint tiling of feasible{' '}
              <code>(width, height)</code> future-part dimensions (`a-only`, `b-only`, `shared`, `unavailable`) from{' '}
              <code>feature/decision-engine</code> (commit <code>15273a8</code>).
            </p>
            <pre className="code-block">
              {`compareCapabilities(problem, planA, planB, { canRotate })\n// Returns CapabilityComparison { svg: { viewBox, width, height }, cells, counts, newSheetOnlyCount }`}
            </pre>
          </div>
        </div>
      </section>
    );
  }

  if (comparison) {
    const maxW = comparison.domain.maxWidth;
    const maxH = comparison.domain.maxHeight;
    const totalLattice = maxW * maxH;

    return (
      <section className="panel" aria-label="Material Capability Map">
        <div className="panel-header">
          <div className="panel-title">
            <span>
              2D Material Capability Map ({comparison.planIdA} vs {comparison.planIdB})
            </span>
            <span className="badge badge-success">src/decision Connected</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className="badge badge-teal">
              {comparison.planIdA} only: {formatInt(comparison.counts['a-only'])}
            </span>
            <span className="badge badge-amber">
              {comparison.planIdB} only: {formatInt(comparison.counts['b-only'])}
            </span>
            <span className="badge">Shared: {formatInt(comparison.counts.shared)}</span>
            <span className="badge">
              Domain: {maxW}×{maxH} ({formatInt(totalLattice)})
            </span>
            {onToggleRotate && (
              <button
                type="button"
                className={`btn btn-sm ${canRotate ? 'btn-teal' : ''}`}
                onClick={onToggleRotate}
                aria-pressed={canRotate}
              >
                {canRotate ? '90° Allowed' : 'Grain Locked'}
              </button>
            )}
          </div>
        </div>

        <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              background: 'var(--bg-canvas)',
              border: '1px solid var(--line)',
              padding: 10,
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <svg
              viewBox={comparison.svg.viewBox}
              style={{ width: '100%', maxWidth: 420, height: 'auto', border: '1px solid var(--ink)', background: '#FFFFFF' }}
              role="img"
              aria-label={`Material Capability Map comparing ${comparison.planIdA} and ${comparison.planIdB}`}
            >
              {/* Draw y upward per INTEGRATION.md */}
              <g transform={`scale(1,-1) translate(0,-${maxH})`}>
                {comparison.cells.map((cell, idx) => (
                  <rect
                    key={idx}
                    x={cell.svg.x}
                    y={cell.svg.y}
                    width={cell.svg.width}
                    height={cell.svg.height}
                    fill={CATEGORY_FILL[cell.category]}
                    fillOpacity={CATEGORY_OPACITY[cell.category]}
                    stroke="#141619"
                    strokeOpacity={0.18}
                    strokeWidth={Math.max(1, maxW / 400)}
                    onMouseEnter={() => setHoveredCell(cell)}
                    onMouseLeave={() => setHoveredCell(null)}
                  />
                ))}

                {/* Active scenario coordinate markers */}
                {scenarios.map((s) => {
                  const r = Math.max(6, Math.round(maxW * 0.015));
                  const strokeW = Math.max(2, Math.round(maxW * 0.004));
                  return (
                    <g key={s.id}>
                      <circle
                        cx={s.part.width - 0.5}
                        cy={s.part.height - 0.5}
                        r={r}
                        fill="#FFFFFF"
                        stroke="#B83227"
                        strokeWidth={strokeW}
                      />
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>

          <div className="canvas-status-bar" style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius-xs)' }}>
            {hoveredCell ? (
              <span>
                <strong>{hoveredCell.category.toUpperCase()}</strong> · W [{hoveredCell.w0}..{hoveredCell.w1}] × H [
                {hoveredCell.h0}..{hoveredCell.h1}] mm ({formatInt(hoveredCell.count)} dims) · A offcuts:{' '}
                {hoveredCell.offcutIdsA.join(', ') || 'none'} · B offcuts:{' '}
                {hoveredCell.offcutIdsB.join(', ') || 'none'}
              </span>
            ) : (
              <span style={{ color: 'var(--ink-muted)' }}>
                Hover any capability region to inspect exact dimension bounds and serving offcuts · Red rings mark
                active scenarios ({scenarios.map((s) => `${s.id}: ${s.part.width}×${s.part.height}`).join(', ')})
              </span>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Single-plan fallback when only Plan A exists
  const cap = singleCapability!;
  return (
    <section className="panel" aria-label="Single Plan Capability Map">
      <div className="panel-header">
        <div className="panel-title">
          <span>Material Capability Map · {cap.planId}</span>
          <span className="badge badge-success">src/decision Connected</span>
        </div>
        <span className="badge badge-teal">{formatInt(cap.dimensionCount)} Feasible Dims</span>
      </div>
      <div style={{ padding: 12 }}>
        <svg
          viewBox={cap.svg.viewBox}
          style={{ width: '100%', maxWidth: 420, height: 'auto', border: '1px solid var(--ink)', background: '#FFFFFF' }}
          role="img"
          aria-label={`Capability map for ${cap.planId}`}
        >
          <g transform={`scale(1,-1) translate(0,-${cap.domain.maxHeight})`}>
            {cap.cells.map((cell, idx) => (
              <rect
                key={idx}
                x={cell.svg.x}
                y={cell.svg.y}
                width={cell.svg.width}
                height={cell.svg.height}
                fill={cell.offcutIds.length > 0 ? '#1E6B64' : '#F7F6F2'}
                fillOpacity={cell.offcutIds.length > 0 ? 0.72 : 0.9}
                stroke="#141619"
                strokeOpacity={0.18}
                strokeWidth={Math.max(1, cap.domain.maxWidth / 400)}
              />
            ))}
          </g>
        </svg>
      </div>
    </section>
  );
};
