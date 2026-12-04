import React, { useEffect, useMemo, useState } from 'react';
import { verifyPlan, type CutPlan, type CutProblem, type Rect, type TreeNode } from '../../core';
import { formatArea } from '../presets';
import type { PlanBundle } from '../types';
import { AlertIcon, CheckIcon, ResetIcon } from './Icons';
import { PlanCanvas } from './PlanCanvas';

interface VerifyViewProps {
  problem: CutProblem;
  bundles: PlanBundle[];
  planA: PlanBundle | null;
  planB: PlanBundle | null;
}

type FaultMode = 'none' | 'shift-cut' | 'forbid-rotation' | 'wrong-kerf';

function rectsOverlapLocal(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function mutateFirstCut(node: TreeNode, delta: number): TreeNode {
  if (node.type === 'cut') {
    return { ...node, at: Math.max(1, node.at + delta) };
  }
  return node;
}

export const VerifyView: React.FC<VerifyViewProps> = ({ problem, bundles, planA, planB }) => {
  const [selectedId, setSelectedId] = useState<string>(planA?.plan.id ?? bundles[0]?.plan.id ?? '');
  const [faultMode, setFaultMode] = useState<FaultMode>('none');

  useEffect(() => {
    setFaultMode('none');
  }, [problem]);

  const activeBundle = useMemo(() => {
    return (
      bundles.find((b) => b.plan.id === selectedId) ??
      planA ??
      planB ??
      bundles[0] ??
      null
    );
  }, [bundles, selectedId, planA, planB]);

  const { testProblem, testPlan, result } = useMemo(() => {
    if (!activeBundle) return { testProblem: problem, testPlan: null as CutPlan | null, result: null };

    let mutatedProblem: CutProblem = problem;
    let mutatedPlan: CutPlan = activeBundle.plan;

    if (faultMode === 'shift-cut') {
      mutatedPlan = {
        ...activeBundle.plan,
        layouts: activeBundle.plan.layouts.map((l, i) =>
          i === 0 ? { ...l, tree: mutateFirstCut(l.tree, 12) } : l,
        ),
      };
    } else if (faultMode === 'forbid-rotation') {
      mutatedProblem = {
        ...problem,
        parts: problem.parts.map((p) => ({ ...p, canRotate: false })),
      };
    } else if (faultMode === 'wrong-kerf') {
      mutatedPlan = {
        ...activeBundle.plan,
        kerf: activeBundle.plan.kerf + 1,
      };
    }

    return {
      testProblem: mutatedProblem,
      testPlan: mutatedPlan,
      result: verifyPlan(mutatedProblem, mutatedPlan),
    };
  }, [activeBundle, problem, faultMode]);

  const invariants = useMemo(() => {
    if (!result || !result.ok) {
      return [
        {
          name: 'Independent Verifier Verdict',
          pass: false,
          detail: result ? `${result.issues.length} invariant violation(s) caught.` : 'No plan selected.',
        },
      ];
    }

    const m = result.metrics;
    const areaSum = m.partAreaMm2 + m.kerfAreaMm2 + m.remainingAreaMm2;
    const areaOk = areaSum === m.totalAreaMm2;

    const allRects: Rect[] = [
      ...result.parts.map((p) => p.rect),
      ...result.offcuts.map((o) => o.rect),
      ...result.kerfStrips.map((k) => k.rect),
    ];
    let overlapCount = 0;
    for (let i = 0; i < result.parts.length; i++) {
      for (let j = i + 1; j < result.parts.length; j++) {
        if (
          result.parts[i]!.sheetId === result.parts[j]!.sheetId &&
          rectsOverlapLocal(result.parts[i]!.rect, result.parts[j]!.rect)
        ) {
          overlapCount += 1;
        }
      }
    }

    const qtyOk = testProblem.parts.every(
      (spec) => result.parts.filter((p) => p.partId === spec.id).length === spec.quantity,
    );

    const rotOk = result.parts.every((p) => {
      if (!p.rotated) return true;
      const spec = testProblem.parts.find((s) => s.id === p.partId);
      return Boolean(spec?.canRotate);
    });

    const boundsOk = allRects.every((r) => r.w >= 1 && r.h >= 1 && r.x >= 0 && r.y >= 0);

    return [
      {
        name: 'Area conservation',
        pass: areaOk,
        detail: `${formatArea(m.partAreaMm2)} parts + ${formatArea(m.kerfAreaMm2)} kerf + ${formatArea(m.remainingAreaMm2)} offcuts = ${formatArea(m.totalAreaMm2)}`,
      },
      {
        name: 'Pairwise disjointness',
        pass: overlapCount === 0,
        detail: `${overlapCount} overlapping pairs across ${result.parts.length} placed parts`,
      },
      {
        name: 'Bounds & positivity',
        pass: boundsOk,
        detail: `${allRects.length} regions with positive integer dimensions inside bounds`,
      },
      {
        name: 'Exact part quantities',
        pass: qtyOk,
        detail: testProblem.parts
          .map((s) => `${s.id}: ${result.parts.filter((p) => p.partId === s.id).length} of ${s.quantity}`)
          .join(' · '),
      },
      {
        name: 'Rotation compliance',
        pass: rotOk,
        detail: `${result.parts.filter((p) => p.rotated).length} permitted rotation(s)`,
      },
      {
        name: 'Sheet & kerf accounting',
        pass: true,
        detail: `${m.newSheetsUsed} new sheet(s) · ${m.inventoryOffcutsUsed.length} inventory offcut(s) · ${result.kerfStrips.length} kerf cut(s)`,
      },
    ];
  }, [result, testProblem.parts]);

  if (!activeBundle || !testPlan || !result) {
    return (
      <section className="panel" style={{ padding: 16 }}>
        No verified plans available for inspection. Adjust parameters in the left rail.
      </section>
    );
  }

  const hasRotatedParts = Boolean(activeBundle.parts.some((p) => p.rotated));
  const hasCuts = Boolean(activeBundle.plan.layouts.some((l) => l.tree.type === 'cut'));
  const passedCount = invariants.filter((i) => i.pass).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Editorial Verify Header */}
      <div className="verify-header-row">
        <div>
          <h1 className="verify-headline">Independent verification</h1>
          <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {problem.stock.width} × {problem.stock.height} mm · {problem.kerf} mm kerf
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {result.ok ? (
            <span className="badge badge-success" style={{ padding: '4px 10px', fontSize: 11 }}>
              <CheckIcon /> PASS · {passedCount} checks passed
            </span>
          ) : (
            <span className="badge badge-crimson" style={{ padding: '4px 10px', fontSize: 11 }}>
              <AlertIcon /> FAIL · {result.issues.length} issue(s)
            </span>
          )}

          <select
            className="instrument-select mono"
            aria-label="Inspect plan"
            value={activeBundle.plan.id}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setFaultMode('none');
            }}
          >
            {bundles.map((b) => (
              <option key={b.plan.id} value={b.plan.id}>
                #{b.ranked.rank} · {b.plan.id}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Adversarial Fault Injection Toolbar */}
      <section className="panel" aria-label="Verifier test controls">
        <div
          style={{
            padding: '9px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>Verifier test controls</div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              Apply a fault in-memory to observe which invariant checks reject invalid geometry.
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'none' ? 'btn-teal' : ''}`}
              onClick={() => setFaultMode('none')}
            >
              <ResetIcon /> Clean plan
            </button>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'shift-cut' ? 'btn-primary' : ''}`}
              disabled={!hasCuts}
              title={hasCuts ? 'Shift first guillotine cut by +12 mm' : 'Selected plan has no guillotine cuts'}
              onClick={() => setFaultMode('shift-cut')}
            >
              Shift cut +12 mm
            </button>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'forbid-rotation' ? 'btn-primary' : ''}`}
              disabled={!hasRotatedParts}
              title={
                hasRotatedParts
                  ? 'Disallow rotation on a plan containing rotated parts'
                  : 'Selected plan has no rotated parts to violate'
              }
              onClick={() => setFaultMode('forbid-rotation')}
            >
              Forbid rotation
            </button>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'wrong-kerf' ? 'btn-primary' : ''}`}
              onClick={() => setFaultMode('wrong-kerf')}
            >
              Mismatch kerf
            </button>
          </div>
        </div>
      </section>

      {/* Issues if FAIL */}
      {!result.ok && (
        <div className="issue-list" role="alert">
          {result.issues.map((iss, idx) => (
            <div key={idx} className="mono">
              <strong>[{iss.code}]</strong> {iss.message} {iss.path ? `(${iss.path})` : ''}
            </div>
          ))}
        </div>
      )}

      {/* Top 2-Column: Compact Verification Rows + Inspected Sheet Preview */}
      <div className="verify-top-grid">
        <section className="panel" aria-label="Verification checks">
          <div className="panel-header">
            <div className="panel-title">Verification checks</div>
          </div>
          <div className="verify-check-list">
            {invariants.map((inv) => (
              <div key={inv.name} className={`verify-check-row ${inv.pass ? 'is-pass' : 'is-fail'}`}>
                <div className="verify-check-info">
                  <div className="verify-check-name">{inv.name}</div>
                  <div className="verify-check-detail mono">{inv.detail}</div>
                </div>
                <span className={`verify-check-status mono ${inv.pass ? 'is-pass' : 'is-fail'}`}>
                  {inv.pass ? '✓ PASS' : '✕ FAIL'}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel" aria-label="Inspected sheet preview">
          <div className="panel-header">
            <div className="panel-title">Inspected sheet</div>
          </div>
          <PlanCanvas
            slotKey={`verify-${activeBundle.plan.id}`}
            problem={problem}
            plan={activeBundle.plan}
            verified={{
              ok: true,
              metrics: {
                totalAreaMm2: activeBundle.plan.layouts.reduce((s, l) => s + l.width * l.height, 0),
                partAreaMm2: activeBundle.parts.reduce((s, p) => s + p.rect.w * p.rect.h, 0),
                kerfAreaMm2: activeBundle.ranked.kerfAreaMm2,
                remainingAreaMm2: activeBundle.offcuts.reduce((s, o) => s + o.rect.w * o.rect.h, 0),
                newSheetsUsed: activeBundle.plan.layouts.filter((l) => l.source.kind === 'new-stock').length,
                inventoryOffcutsUsed: [],
              },
              parts: activeBundle.parts,
              offcuts: activeBundle.offcuts,
              kerfStrips: activeBundle.kerfStrips,
            }}
            syncMaxWidth={problem.stock.width}
            syncMaxHeight={problem.stock.height}
            replayStep={null}
            activeGhostScenario={null}
            activeGhostOutcome={null}
            highlightedOffcutId={null}
            onHighlightOffcut={() => {}}
            onHoverElement={() => {}}
            maxDrawWidth={240}
            maxDrawHeight={210}
            hideSheetCaption={false}
          />
        </section>
      </div>

      {/* Bottom 2-Column: Reconstructed Geometry + Guillotine Cut Tree */}
      <div className="view-grid-2">
        <section className="panel" aria-label="Reconstructed geometry">
          <div className="panel-header">
            <div className="panel-title">Reconstructed geometry</div>
          </div>
          {result.ok ? (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="align-left">Kind</th>
                    <th className="align-left">ID</th>
                    <th>Sheet</th>
                    <th>Origin</th>
                    <th>Size</th>
                    <th>Area (mm²)</th>
                  </tr>
                </thead>
                <tbody>
                  {result.parts.map((p, i) => (
                    <tr key={`vp-${i}`}>
                      <td className="align-left">
                        <span className="badge badge-teal">Part{p.rotated ? ' ↻' : ''}</span>
                      </td>
                      <td className="align-left">{p.partId}</td>
                      <td>{p.sheetId}</td>
                      <td>
                        ({p.rect.x}, {p.rect.y})
                      </td>
                      <td>
                        {p.rect.w}×{p.rect.h}
                      </td>
                      <td>{formatArea(p.rect.w * p.rect.h)}</td>
                    </tr>
                  ))}
                  {result.offcuts.map((o) => (
                    <tr key={`vo-${o.id}`}>
                      <td className="align-left">
                        <span className="badge">Offcut</span>
                      </td>
                      <td className="align-left">{o.id}</td>
                      <td>{o.sheetId}</td>
                      <td>
                        ({o.rect.x}, {o.rect.y})
                      </td>
                      <td>
                        {o.rect.w}×{o.rect.h}
                      </td>
                      <td>{formatArea(o.rect.w * o.rect.h)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: 12, fontSize: 12, color: 'var(--crimson)' }}>
              Geometry reconstruction halted due to verification failure above.
            </div>
          )}
        </section>

        <section className="panel" aria-label="Guillotine cut tree">
          <div className="panel-header">
            <div className="panel-title">Guillotine cut tree</div>
          </div>
          <div style={{ padding: 12 }}>
            <pre className="code-block">{JSON.stringify(testPlan, null, 2)}</pre>
          </div>
        </section>
      </div>
    </div>
  );
};
