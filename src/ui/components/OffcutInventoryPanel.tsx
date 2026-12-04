import React from 'react';
import type { CutProblem, FutureScenario, OffcutRecord } from '../../core';
import { placePartInRegion } from '../../core';
import { formatArea } from '../presets';
import { PlusIcon } from './Icons';

interface OffcutInventoryPanelProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  planALabel: string;
  planAOffcuts: OffcutRecord[];
  planBLabel: string | null;
  planBOffcuts: OffcutRecord[];
  highlightedOffcutId: string | null;
  onHighlightOffcut: (id: string | null) => void;
  onPromoteOffcutToStock: (offcut: OffcutRecord) => void;
}

export const OffcutInventoryPanel: React.FC<OffcutInventoryPanelProps> = ({
  problem,
  scenarios,
  planALabel,
  planAOffcuts,
  planBLabel,
  planBOffcuts,
  highlightedOffcutId,
  onHighlightOffcut,
  onPromoteOffcutToStock,
}) => {
  const allOffcuts = [...planAOffcuts, ...planBOffcuts, ...(problem.inventory ?? [])];
  const maxDim = allOffcuts.reduce((m, o) => Math.max(m, o.width, o.height), 100);

  const renderThumbnail = (offcut: OffcutRecord, originTag: string, canPromote: boolean) => {
    const thumbScale = Math.min(118 / maxDim, 58 / maxDim);
    const rw = Math.max(8, offcut.width * thumbScale);
    const rh = Math.max(8, offcut.height * thumbScale);
    const isHighlighted = highlightedOffcutId === offcut.id;

    return (
      <div
        key={`${originTag}-${offcut.id}`}
        className={`offcut-thumb-card ${isHighlighted ? 'is-highlighted' : ''}`}
        onMouseEnter={() => onHighlightOffcut(offcut.id)}
        onMouseLeave={() => onHighlightOffcut(null)}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
          <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
            {offcut.id}
          </span>
          <span className="badge">{originTag}</span>
        </div>

        <div className="offcut-thumb-svg-box">
          <svg
            width={rw + 6}
            height={rh + 6}
            viewBox={`0 0 ${rw + 6} ${rh + 6}`}
            aria-label={`Offcut ${offcut.id}: ${offcut.width} by ${offcut.height} mm`}
          >
            <rect
              x={3}
              y={3}
              width={rw}
              height={rh}
              fill="#C9A46B"
              fillOpacity="0.28"
              stroke="#141619"
              strokeWidth="1.2"
              strokeDasharray="3 2"
            />
          </svg>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }} className="mono">
          <strong>
            {offcut.width}×{offcut.height}
          </strong>
          <span style={{ color: 'var(--ink-muted)' }}>{formatArea(offcut.width * offcut.height)}</span>
        </div>

        {scenarios.length > 0 && (
          <div className="offcut-fit-row">
            {scenarios.map((s) => {
              const fits = placePartInRegion(offcut.width, offcut.height, s.part, problem.kerf) !== null;
              return (
                <span key={s.id} className={`badge ${fits ? 'badge-success' : 'badge-crimson'}`}>
                  {s.id}: {fits ? 'FIT' : 'NO'}
                </span>
              );
            })}
          </div>
        )}

        {canPromote && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onPromoteOffcutToStock(offcut)}
            title="Add this offcut to Shop Offcut Stock for future runs"
          >
            <PlusIcon /> Save to Stock
          </button>
        )}
      </div>
    );
  };

  return (
    <section className="panel" aria-label="Offcut Inventory with Geometric Thumbnails">
      <div className="panel-header">
        <div className="panel-title">
          <span>Offcut Inventory · Proportional Thumbnails</span>
        </div>
        <span className="panel-subtitle">
          Relative scale 1:{Math.round(maxDim / 118)} · Hover thumbnail to locate on canvas
        </span>
      </div>

      <div className="offcut-grid">
        {planAOffcuts.map((o) => renderThumbnail(o, planALabel, true))}
        {planBLabel && planBOffcuts.map((o) => renderThumbnail(o, planBLabel, true))}
      </div>
    </section>
  );
};
