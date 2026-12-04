import React, { useState } from 'react';
import type { FutureScenario, VerificationIssue } from '../../core';
import { formatBpAsPercent } from '../presets';
import { PlusIcon, RotateIcon, TrashIcon } from './Icons';

interface ScenarioControlsProps {
  scenarios: FutureScenario[];
  activeGhostScenarioId: string | null;
  scenarioIssues: VerificationIssue[];
  onSelectGhostScenario: (id: string | null) => void;
  onChangeScenarios: (next: FutureScenario[]) => void;
}

export const ScenarioControls: React.FC<ScenarioControlsProps> = ({
  scenarios,
  activeGhostScenarioId,
  scenarioIssues,
  onSelectGhostScenario,
  onChangeScenarios,
}) => {
  const [linkPair, setLinkPair] = useState(true);
  const totalBp = scenarios.reduce((s, item) => s + item.probabilityBp, 0);
  const residualBp = Math.max(0, 10000 - totalBp);
  const isTwoScenarioPair = scenarios.length === 2;

  const updateScenario = (idx: number, patch: Partial<FutureScenario>) => {
    onChangeScenarios(scenarios.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const updateScenarioPart = (idx: number, patch: Partial<FutureScenario['part']>) => {
    onChangeScenarios(
      scenarios.map((s, i) => (i === idx ? { ...s, part: { ...s.part, ...patch } } : s)),
    );
  };

  const setProbabilityPercent = (idx: number, percent: number) => {
    const clampedBp = Math.max(0, Math.min(10000, Math.round(percent * 100)));
    if (isTwoScenarioPair && linkPair && totalBp === 10000) {
      // Linked complementary pair when mass is 100% (like Fixture B X/Y)
      const otherIdx = idx === 0 ? 1 : 0;
      onChangeScenarios(
        scenarios.map((s, i) =>
          i === idx
            ? { ...s, probabilityBp: clampedBp }
            : i === otherIdx
              ? { ...s, probabilityBp: 10000 - clampedBp }
              : s,
        ),
      );
      return;
    }
    updateScenario(idx, { probabilityBp: clampedBp });
  };

  const normalizeTo100 = () => {
    if (scenarios.length === 0) return;
    if (totalBp === 0) {
      const even = Math.floor(10000 / scenarios.length);
      const rem = 10000 - even * scenarios.length;
      onChangeScenarios(
        scenarios.map((s, i) => ({ ...s, probabilityBp: even + (i === 0 ? rem : 0) })),
      );
      return;
    }
    let allocated = 0;
    const scaled = scenarios.map((s, i) => {
      if (i === scenarios.length - 1) return Math.max(0, 10000 - allocated);
      const val = Math.round((s.probabilityBp / totalBp) * 10000);
      allocated += val;
      return val;
    });
    onChangeScenarios(scenarios.map((s, i) => ({ ...s, probabilityBp: scaled[i] ?? 0 })));
  };

  const addScenario = () => {
    const existing = new Set(scenarios.map((s) => s.id));
    let idx = scenarios.length + 1;
    let id = `S${idx}`;
    while (existing.has(id)) {
      idx += 1;
      id = `S${idx}`;
    }
    const spareBp = Math.max(0, 10000 - totalBp);
    onChangeScenarios([
      ...scenarios,
      {
        id,
        label: `${id}: future order`,
        probabilityBp: spareBp,
        part: { width: 450, height: 450, canRotate: true },
      },
    ]);
    onSelectGhostScenario(id);
  };

  const removeScenario = (idx: number) => {
    const removed = scenarios[idx];
    const next = scenarios.filter((_, i) => i !== idx);
    onChangeScenarios(next);
    if (removed && activeGhostScenarioId === removed.id) {
      onSelectGhostScenario(next[0]?.id ?? null);
    }
  };

  return (
    <section className="panel" aria-label="Future Scenarios and Ghost Order Controls">
      <div className="panel-header">
        <div className="panel-title">
          <span>Future Scenarios &amp; Ghost Order Overlay</span>
          <span className={`badge ${totalBp <= 10000 ? 'badge-teal' : 'badge-crimson'}`}>
            Mass {formatBpAsPercent(totalBp)}
            {residualBp > 0 && totalBp <= 10000 ? ` · No-order ${formatBpAsPercent(residualBp)}` : ''}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {totalBp !== 10000 && scenarios.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={normalizeTo100}>
              Normalize 100%
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={addScenario} disabled={scenarios.length >= 6}>
            <PlusIcon /> Scenario
          </button>
        </div>
      </div>

      <div className="scenario-bar">
        <div className="scenario-bar-top">
          <div className="ghost-selector" role="group" aria-label="Ghost Order Canvas Overlay">
            <span className="preset-label" style={{ marginRight: 4 }}>
              Ghost Overlay:
            </span>
            <button
              type="button"
              className={`ghost-pill ${activeGhostScenarioId === null ? 'is-active' : ''}`}
              onClick={() => onSelectGhostScenario(null)}
            >
              Off
            </button>
            {scenarios.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`ghost-pill ${activeGhostScenarioId === s.id ? 'is-active' : ''}`}
                onClick={() => onSelectGhostScenario(s.id)}
              >
                <span className="mono">{s.id}</span>
                <span>
                  {s.part.width}×{s.part.height}
                </span>
                <span style={{ color: 'var(--ink-muted)' }}>({formatBpAsPercent(s.probabilityBp)})</span>
              </button>
            ))}
          </div>
          {isTwoScenarioPair && (
            <button
              type="button"
              className={`btn btn-sm ${linkPair && totalBp === 10000 ? 'btn-teal' : ''}`}
              onClick={() => {
                const next = !linkPair;
                setLinkPair(next);
                if (next && totalBp !== 10000) normalizeTo100();
              }}
              aria-pressed={linkPair}
              title="Keep two scenarios summing to 100%, or unlock to allow residual no-order probability"
            >
              {linkPair ? '100% Linked' : 'Independent'}
            </button>
          )}
        </div>

        <div className="scenario-cards">
          {scenarios.map((s, idx) => {
            const pct = Number((s.probabilityBp / 100).toFixed(2));
            const isFocused = activeGhostScenarioId === s.id;
            return (
              <div key={idx} className={`scenario-item ${isFocused ? 'is-focused' : ''}`}>
                <div className="scenario-item-top">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                    <input
                      type="text"
                      className="input-box input-box-text"
                      style={{ width: 58, fontWeight: 700 }}
                      aria-label={`Scenario ${idx + 1} ID`}
                      value={s.id}
                      onChange={(e) => updateScenario(idx, { id: e.target.value })}
                    />
                    <input
                      type="text"
                      className="input-box input-box-text"
                      aria-label={`Scenario ${idx + 1} label`}
                      value={s.label}
                      onChange={(e) => updateScenario(idx, { label: e.target.value })}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-icon"
                    onClick={() => removeScenario(idx)}
                    title="Remove scenario"
                    aria-label={`Remove scenario ${s.id}`}
                  >
                    <TrashIcon />
                  </button>
                </div>

                <div className="scenario-slider-row">
                  <input
                    type="range"
                    className="drafting-slider"
                    min={0}
                    max={100}
                    step={1}
                    aria-label={`Scenario ${s.id} probability percent`}
                    value={Math.round(pct)}
                    onChange={(e) => setProbabilityPercent(idx, Number(e.target.value))}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      className="input-box"
                      style={{ width: 60, textAlign: 'right' }}
                      aria-label={`Scenario ${s.id} probability numeric`}
                      value={pct}
                      onChange={(e) => setProbabilityPercent(idx, Number(e.target.value) || 0)}
                    />
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      %
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <label className="field" style={{ flex: 1 }}>
                    <span className="field-label">W (mm)</span>
                    <input
                      type="number"
                      min={1}
                      className="input-box"
                      value={s.part.width}
                      onChange={(e) =>
                        updateScenarioPart(idx, { width: Math.max(1, Number.parseInt(e.target.value, 10) || 1) })
                      }
                    />
                  </label>
                  <label className="field" style={{ flex: 1 }}>
                    <span className="field-label">H (mm)</span>
                    <input
                      type="number"
                      min={1}
                      className="input-box"
                      value={s.part.height}
                      onChange={(e) =>
                        updateScenarioPart(idx, { height: Math.max(1, Number.parseInt(e.target.value, 10) || 1) })
                      }
                    />
                  </label>
                  <div className="field">
                    <span className="field-label">Orient</span>
                    <button
                      type="button"
                      className={`rotate-toggle ${s.part.canRotate ? 'is-on' : ''}`}
                      onClick={() => updateScenarioPart(idx, { canRotate: !s.part.canRotate })}
                      aria-pressed={s.part.canRotate}
                    >
                      <RotateIcon />
                      {s.part.canRotate ? '90°' : 'Lock'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {scenarioIssues.length > 0 && (
          <div className="issue-list" role="alert">
            {scenarioIssues.map((iss, i) => (
              <div key={i}>
                <strong>{iss.code}:</strong> {iss.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
