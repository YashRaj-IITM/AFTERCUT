import React from 'react';
import type {
  CutProblem,
  GenerationProgress,
  GenerationResult,
  OffcutRecord,
  PartSpec,
  SearchLimit,
  VerificationIssue,
} from '../../core';
import { formatInt } from '../presets';
import { PanelToggleIcon, PlusIcon, RotateIcon, TrashIcon } from './Icons';

interface ProblemInspectorProps {
  problem: CutProblem;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onChangeProblem: (next: CutProblem) => void;
  problemIssues: VerificationIssue[];
  generation: GenerationResult;
  engineStatus?: 'running' | 'done' | 'error';
  engineProgress?: GenerationProgress | null;
  engineError?: string | null;
  /** True while the displayed results belong to an earlier problem than the one being edited. */
  resultIsStale?: boolean;
}

const LIMIT_LABEL: Record<SearchLimit, string> = {
  maxSheets: 'max sheets',
  beam: 'beam width',
  children: 'child-state cap',
  time: 'time budget',
  maxPartInstances: 'max part instances',
};

const STATUS_LABEL: Record<GenerationResult['status'], string> = {
  ok: 'OK',
  infeasible: 'Infeasible',
  'search-limit': 'Search limit',
  'invalid-input': 'Invalid input',
};

function toIntOrKeep(raw: string, fallback: number, min: number): number {
  if (raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, parsed);
}

export const ProblemInspector: React.FC<ProblemInspectorProps> = ({
  problem,
  collapsed,
  onToggleCollapse,
  onChangeProblem,
  problemIssues,
  generation,
  engineStatus = 'done',
  engineProgress = null,
  engineError = null,
  resultIsStale = false,
}) => {
  if (collapsed) {
    return (
      <aside className="inspector-rail" aria-label="Problem Parameters Inspector">
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleCollapse}
          title="Expand Parameters Inspector"
          aria-label="Expand Parameters Inspector"
        >
          <PanelToggleIcon />
        </button>
      </aside>
    );
  }

  const totalInstances = problem.parts.reduce((s, p) => s + p.quantity, 0);
  const inventory = problem.inventory ?? [];

  const updateStock = (patch: Partial<CutProblem['stock']>) => {
    onChangeProblem({
      ...problem,
      stock: { ...problem.stock, ...patch },
    });
  };

  const updatePart = (idx: number, patch: Partial<PartSpec>) => {
    const nextParts = problem.parts.map((p, i) => (i === idx ? { ...p, ...patch } : p));
    onChangeProblem({ ...problem, parts: nextParts });
  };

  const addPart = () => {
    const nextIdx = problem.parts.length + 1;
    let candidateId = `part-${nextIdx}`;
    const existing = new Set(problem.parts.map((p) => p.id));
    let n = nextIdx;
    while (existing.has(candidateId)) {
      n += 1;
      candidateId = `part-${n}`;
    }
    onChangeProblem({
      ...problem,
      parts: [
        ...problem.parts,
        {
          id: candidateId,
          width: Math.min(300, Math.max(50, Math.floor(problem.stock.width / 3))),
          height: Math.min(250, Math.max(50, Math.floor(problem.stock.height / 4))),
          quantity: 1,
          canRotate: true,
        },
      ],
    });
  };

  const removePart = (idx: number) => {
    if (problem.parts.length <= 1) return;
    onChangeProblem({
      ...problem,
      parts: problem.parts.filter((_, i) => i !== idx),
    });
  };

  const addInventoryOffcut = () => {
    const existing = new Set(inventory.map((o) => o.id));
    let n = inventory.length + 1;
    let id = `rem-${n}`;
    while (existing.has(id)) {
      n += 1;
      id = `rem-${n}`;
    }
    const nextInv: OffcutRecord[] = [...inventory, { id, width: 600, height: 450 }];
    onChangeProblem({ ...problem, inventory: nextInv });
  };

  const updateInventoryOffcut = (idx: number, patch: Partial<OffcutRecord>) => {
    const nextInv = inventory.map((o, i) => (i === idx ? { ...o, ...patch } : o));
    onChangeProblem({ ...problem, inventory: nextInv });
  };

  const removeInventoryOffcut = (idx: number) => {
    onChangeProblem({ ...problem, inventory: inventory.filter((_, i) => i !== idx) });
  };

  return (
    <aside className="inspector-rail" aria-label="Problem Parameters Inspector">
      <div className="rail-header">
        <span className="rail-title">Parameters · mm</span>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleCollapse}
          title="Collapse Inspector"
          aria-label="Collapse Parameters Inspector"
        >
          <PanelToggleIcon />
        </button>
      </div>

      <div className="rail-scroll">
        {/* Stock Sheet */}
        <section className="rail-section">
          <div className="rail-section-head">
            <span className="rail-section-title">Stock Sheet</span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
              {formatInt(problem.stock.width * problem.stock.height)} mm²
            </span>
          </div>
          <div className="field-grid-2">
            <label className="field">
              <span className="field-label">Width (mm)</span>
              <input
                type="number"
                min={10}
                step={1}
                className="input-box"
                value={problem.stock.width}
                onChange={(e) => updateStock({ width: toIntOrKeep(e.target.value, problem.stock.width, 1) })}
              />
            </label>
            <label className="field">
              <span className="field-label">Height (mm)</span>
              <input
                type="number"
                min={10}
                step={1}
                className="input-box"
                value={problem.stock.height}
                onChange={(e) => updateStock({ height: toIntOrKeep(e.target.value, problem.stock.height, 1) })}
              />
            </label>
          </div>
          <div className="field-grid-2">
            <label className="field">
              <span className="field-label">Sheet Cost (minor)</span>
              <input
                type="number"
                min={0}
                step={50}
                className="input-box"
                value={problem.stock.costMinor}
                onChange={(e) => updateStock({ costMinor: toIntOrKeep(e.target.value, problem.stock.costMinor, 0) })}
              />
            </label>
            <label className="field">
              <span className="field-label">Saw Kerf (mm)</span>
              <input
                type="number"
                min={0}
                max={25}
                step={1}
                className="input-box"
                value={problem.kerf}
                onChange={(e) =>
                  onChangeProblem({ ...problem, kerf: toIntOrKeep(e.target.value, problem.kerf, 0) })
                }
              />
            </label>
          </div>
        </section>

        {/* Parts */}
        <section className="rail-section">
          <div className="rail-section-head">
            <span className="rail-section-title">Today&apos;s Parts ({totalInstances}/16)</span>
            <button type="button" className="btn btn-sm" onClick={addPart} disabled={totalInstances >= 16}>
              <PlusIcon /> Add
            </button>
          </div>

          {problem.parts.map((part, idx) => (
            <div key={idx} className="part-row">
              <div className="part-row-top">
                <input
                  type="text"
                  className="input-box input-box-text"
                  aria-label={`Part ${idx + 1} ID`}
                  value={part.id}
                  onChange={(e) => updatePart(idx, { id: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => removePart(idx)}
                  disabled={problem.parts.length <= 1}
                  title="Remove part"
                  aria-label={`Remove part ${part.id}`}
                >
                  <TrashIcon />
                </button>
              </div>
              <div className="part-row-dims">
                <label className="field">
                  <span className="field-label">W (mm)</span>
                  <input
                    type="number"
                    min={1}
                    className="input-box"
                    value={part.width}
                    onChange={(e) => updatePart(idx, { width: toIntOrKeep(e.target.value, part.width, 1) })}
                  />
                </label>
                <label className="field">
                  <span className="field-label">H (mm)</span>
                  <input
                    type="number"
                    min={1}
                    className="input-box"
                    value={part.height}
                    onChange={(e) => updatePart(idx, { height: toIntOrKeep(e.target.value, part.height, 1) })}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Qty</span>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    className="input-box"
                    value={part.quantity}
                    onChange={(e) => updatePart(idx, { quantity: toIntOrKeep(e.target.value, part.quantity, 1) })}
                  />
                </label>
                <button
                  type="button"
                  className={`rotate-toggle ${part.canRotate ? 'is-on' : ''}`}
                  aria-pressed={part.canRotate}
                  onClick={() => updatePart(idx, { canRotate: !part.canRotate })}
                  title={part.canRotate ? '90° rotation allowed' : 'Grain locked (no rotation)'}
                >
                  <RotateIcon />
                  {part.canRotate ? '90°' : 'Lock'}
                </button>
              </div>
            </div>
          ))}
        </section>

        {/* Starting Inventory Offcuts */}
        <section className="rail-section">
          <div className="rail-section-head">
            <span className="rail-section-title">Shop Offcut Stock ({inventory.length})</span>
            <button type="button" className="btn btn-sm" onClick={addInventoryOffcut}>
              <PlusIcon /> Offcut
            </button>
          </div>
          {inventory.length === 0 ? (
            <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              No starting offcuts. Plans open fresh {problem.stock.width}×{problem.stock.height} sheets.
            </div>
          ) : (
            inventory.map((off, idx) => (
              <div key={idx} className="part-row">
                <div className="part-row-top">
                  <input
                    type="text"
                    className="input-box input-box-text"
                    aria-label={`Offcut ${idx + 1} ID`}
                    value={off.id}
                    onChange={(e) => updateInventoryOffcut(idx, { id: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn btn-icon"
                    onClick={() => removeInventoryOffcut(idx)}
                    title="Remove offcut"
                    aria-label={`Remove offcut ${off.id}`}
                  >
                    <TrashIcon />
                  </button>
                </div>
                <div className="field-grid-2">
                  <label className="field">
                    <span className="field-label">W (mm)</span>
                    <input
                      type="number"
                      min={1}
                      className="input-box"
                      value={off.width}
                      onChange={(e) =>
                        updateInventoryOffcut(idx, { width: toIntOrKeep(e.target.value, off.width, 1) })
                      }
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">H (mm)</span>
                    <input
                      type="number"
                      min={1}
                      className="input-box"
                      value={off.height}
                      onChange={(e) =>
                        updateInventoryOffcut(idx, { height: toIntOrKeep(e.target.value, off.height, 1) })
                      }
                    />
                  </label>
                </div>
              </div>
            ))
          )}
        </section>

        {/* Engine Status & Validation */}
        <section className="rail-section">
          <div className="rail-section-head">
            <span className="rail-section-title">Search Engine</span>
            {engineStatus === 'running' ? (
              <span className="badge badge-amber" role="status">
                Computing
                {engineProgress ? ` ${engineProgress.level}/${engineProgress.levels}` : '…'}
              </span>
            ) : engineStatus === 'error' ? (
              <span className="badge badge-crimson">Engine error</span>
            ) : (
              <span className={`badge ${generation.status === 'ok' ? 'badge-success' : 'badge-crimson'}`}>
                {generation.status === 'ok' ? `${generation.candidates.length} Plans` : STATUS_LABEL[generation.status]}
              </span>
            )}
          </div>
          <div className="engine-status-box">
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ink-muted)' }}>Distinct plans</span>
              <span className="mono">{formatInt(generation.candidates.length)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ink-muted)' }}>States expanded</span>
              <span className="mono">{formatInt(generation.statesExpanded)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ink-muted)' }}>Generation status</span>
              <span className="mono">{STATUS_LABEL[generation.status]}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ink-muted)' }}>Beam search</span>
              <span className="mono">{generation.truncated ? 'Truncated' : 'Complete in model'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ink-muted)' }}>Limits hit</span>
              <span className="mono">
                {generation.limitsHit.length === 0
                  ? 'none'
                  : generation.limitsHit.map((l) => LIMIT_LABEL[l]).join(', ')}
              </span>
            </div>
            {engineStatus === 'running' && engineProgress && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--ink-muted)' }}>Progress</span>
                <span className="mono">
                  level {engineProgress.level}/{engineProgress.levels} · {formatInt(engineProgress.states)} states
                </span>
              </div>
            )}
          </div>

          {resultIsStale && engineStatus === 'running' && (
            <div className="warning-box" role="status">
              Recomputing in background; views show the previous result until the new one is ready.
            </div>
          )}

          {engineStatus === 'error' && engineError && (
            <div className="issue-list" role="alert">
              <div>
                <strong>ENGINE_ERROR:</strong> {engineError}
              </div>
            </div>
          )}

          {generation.limitHit !== null && (
            <div className="warning-box">
              {generation.status === 'search-limit'
                ? `No plan found before the ${LIMIT_LABEL[generation.limitHit]} limit stopped the search; this is not a proof of infeasibility.`
                : `Search bounded by: ${generation.limitsHit.map((l) => LIMIT_LABEL[l]).join(', ')}${
                    generation.truncated ? ' (not exhaustive)' : ''
                  }. Recommendation is best among evaluated candidates.`}
            </div>
          )}

          {(problemIssues.length > 0 || generation.errors.length > 0) && (
            <div className="issue-list" role="alert">
              {problemIssues.map((iss, i) => (
                <div key={`pi-${i}`}>
                  <strong>{iss.code}:</strong> {iss.message}
                </div>
              ))}
              {generation.errors.map((err, i) => (
                <div key={`ge-${i}`}>{err}</div>
              ))}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
