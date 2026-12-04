import React, { useState } from 'react';
import type { CutProblem, FutureScenario, OffcutRecord } from '../../core';
import { placePartInRegion } from '../../core';
import { formatArea } from '../presets';
import type { PlanBundle } from '../types';
import { CheckIcon, PlusIcon, TrashIcon } from './Icons';

interface OffcutInventoryPanelProps {
  problem: CutProblem;
  scenarios: FutureScenario[];
  planA: PlanBundle | null;
  planB: PlanBundle | null;
  committedPlanKey: string | null;
  highlightedOffcutId: string | null;
  onHighlightOffcut: (id: string | null) => void;
  onCommitPlanOffcuts: (plan: PlanBundle) => void;
  onClearCommittedInventory: () => void;
}

export const OffcutInventoryPanel: React.FC<OffcutInventoryPanelProps> = ({
  problem,
  scenarios,
  planA,
  planB,
  committedPlanKey,
  highlightedOffcutId,
  onHighlightOffcut,
  onCommitPlanOffcuts,
  onClearCommittedInventory,
}) => {
  const [previewSlot, setPreviewSlot] = useState<'A' | 'B'>('A');
  const activePreview = previewSlot === 'B' && planB ? planB : planA;

  const previewOffcuts: OffcutRecord[] = activePreview
    ? activePreview.offcuts.map((o) => ({ id: o.id, width: o.rect.w, height: o.rect.h }))
    : [];
  const shopInventory = problem.inventory ?? [];

  const allOffcuts = [...previewOffcuts, ...shopInventory];
  const maxDim = allOffcuts.reduce((m, o) => Math.max(m, o.width, o.height), 100);

  const isSamePlanCommitted = Boolean(activePreview && committedPlanKey && committedPlanKey === activePreview.key);
  const isOtherPlanCommitted = Boolean(activePreview && committedPlanKey && committedPlanKey !== activePreview.key);

  const renderThumbnail = (offcut: OffcutRecord, badgeText: string, badgeClass: string) => {
    const thumbScale = Math.min(118 / maxDim, 54 / maxDim);
    const rw = Math.max(8, offcut.width * thumbScale);
    const rh = Math.max(8, offcut.height * thumbScale);
    const isHighlighted = highlightedOffcutId === offcut.id;

    return (
      <div
        key={`${badgeText}-${offcut.id}`}
        className={`offcut-thumb-card ${isHighlighted ? 'is-highlighted' : ''}`}
        onMouseEnter={() => onHighlightOffcut(offcut.id)}
        onMouseLeave={() => onHighlightOffcut(null)}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
          <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
            {offcut.id}
          </span>
          <span className={`badge ${badgeClass}`}>{badgeText}</span>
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
      </div>
    );
  };

  return (
    <section className="panel" aria-label="Offcut Preview and Physical Inventory">
      <div className="panel-header">
        <div className="panel-title">
          <span>Offcut Inventory · Preview vs Committed Stock</span>
          {committedPlanKey ? (
            <span className="badge badge-success">
              <CheckIcon /> Physical Stock Committed
            </span>
          ) : (
            <span className="badge">Preview Only</span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div className="ghost-selector" role="group" aria-label="Preview Offcuts For Plan">
            {planA && (
              <button
                type="button"
                className={`ghost-pill ${previewSlot === 'A' ? 'is-active' : ''}`}
                onClick={() => setPreviewSlot('A')}
              >
                Preview A ({planA.plan.id})
              </button>
            )}
            {planB && planB.plan.id !== planA?.plan.id && (
              <button
                type="button"
                className={`ghost-pill ${previewSlot === 'B' ? 'is-active' : ''}`}
                onClick={() => setPreviewSlot('B')}
              >
                Preview B ({planB.plan.id})
              </button>
            )}
          </div>

          {activePreview && previewOffcuts.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm ${isSamePlanCommitted ? '' : 'btn-teal'}`}
              disabled={isSamePlanCommitted || isOtherPlanCommitted}
              onClick={() => onCommitPlanOffcuts(activePreview)}
              title={
                isOtherPlanCommitted
                  ? 'Clear committed inventory first: cannot commit mutually exclusive alternative plans simultaneously'
                  : isSamePlanCommitted
                    ? 'This plan is already committed to shop inventory'
                    : `Commit ${activePreview.plan.id} offcuts as physical shop stock`
              }
            >
              <PlusIcon />
              {isSamePlanCommitted
                ? `Committed (${activePreview.plan.id})`
                : isOtherPlanCommitted
                  ? 'Locked (Other Plan Committed)'
                  : `Commit ${activePreview.plan.id} Offcuts`}
            </button>
          )}

          {shopInventory.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onClearCommittedInventory}
              title="Clear committed shop offcut stock"
            >
              <TrashIcon /> Clear Stock ({shopInventory.length})
            </button>
          )}
        </div>
      </div>

      {isOtherPlanCommitted && (
        <div
          style={{
            padding: '6px 12px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--amber-bg)',
            color: 'var(--amber)',
            fontSize: 11,
          }}
        >
          <strong>Physical conservation guard:</strong> An alternative plan&apos;s offcuts are currently committed in
          Shop Stock. Clear Shop Stock before committing {activePreview?.plan.id} to avoid double-counting material
          from mutually exclusive plans.
        </div>
      )}

      <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--line)', background: 'var(--bg-paper)', fontSize: 11, color: 'var(--ink-secondary)' }}>
        Showing counterfactual offcut preview for <strong>Slot {previewSlot}</strong> ({activePreview?.plan.id ?? '—'})
        {' · '}
        <strong>{shopInventory.length}</strong> piece(s) currently in physical Shop Offcut Stock.
      </div>

      <div className="offcut-grid">
        {previewOffcuts.map((o) => renderThumbnail(o, `PREVIEW ${previewSlot}`, ''))}
        {shopInventory.map((o) => renderThumbnail(o, 'IN STOCK', 'badge-teal'))}
      </div>
    </section>
  );
};
