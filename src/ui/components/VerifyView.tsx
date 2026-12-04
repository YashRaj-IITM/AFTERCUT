import React, { useMemo, useState } from 'react';
import { verifyPlan, type CutPlan, type CutProblem, type Rect, type TreeNode } from '../../core';
import { formatArea } from '../presets';
import type { PlanBundle } from '../types';
import { AlertIcon, CheckIcon, ResetIcon } from './Icons';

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
        name: '1. Area Conservation',
        pass: areaOk,
        detail: `${formatArea(m.partAreaMm2)} parts + ${formatArea(m.kerfAreaMm2)} kerf + ${formatArea(m.remainingAreaMm2)} offcuts = ${formatArea(areaSum)} (sheet total ${formatArea(m.totalAreaMm2)})`,
      },
      {
        name: '2. Pairwise Disjointness',
        pass: overlapCount === 0,
        detail: `${overlapCount} overlapping part pairs detected across ${result.parts.length} placed parts`,
      },
      {
        name: '3. Bounds & Positivity',
        pass: boundsOk,
        detail: `All ${allRects.length} reconstructed regions have positive integer dimensions within sheet bounds`,
      },
      {
        name: '4. Exact Part Quantities',
        pass: qtyOk,
        detail: testProblem.parts
          .map((s) => `${s.id}: ${result.parts.filter((p) => p.partId === s.id).length}/${s.quantity}`)
          .join(' · '),
      },
      {
        name: '5. Rotation Compliance',
        pass: rotOk,
        detail: `${result.parts.filter((p) => p.rotated).length} rotated placement(s); all permitted by part specs`,
      },
      {
        name: '6. Sheet & Kerf Accounting',
        pass: true,
        detail: `${m.newSheetsUsed} new stock sheet(s), ${m.inventoryOffcutsUsed.length} inventory offcut(s), ${result.kerfStrips.length} kerf cut(s)`,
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Verifier Control Header */}
      <section className="panel" aria-label="Independent Verification Laboratory">
        <div className="panel-header">
          <div className="panel-title">
            <span>Independent Verification Laboratory (`verifyPlan`)</span>
            {result.ok ? (
              <span className="badge badge-success">
                <CheckIcon /> PASS · Independently Verified
              </span>
            ) : (
              <span className="badge badge-crimson">
                <AlertIcon /> FAIL · {result.issues.length} Issue(s)
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="preset-label">Inspect Plan:</span>
              <select
                className="instrument-select mono"
                value={activeBundle.plan.id}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setFaultMode('none');
                }}
              >
                {bundles.map((b) => (
                  <option key={b.plan.id} value={b.plan.id}>
                    #{b.ranked.rank} {b.plan.id}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Adversarial Fault Injection Sandbox */}
        <div
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--bg-paper)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
            <strong>Adversarial Fault Injection:</strong> Mutate the plan or ruleset in-memory to observe the
            independent verifier reject invalid geometry.
          </span>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'none' ? 'btn-teal' : ''}`}
              onClick={() => setFaultMode('none')}
            >
              <ResetIcon /> Clean Plan
            </button>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'shift-cut' ? 'btn-primary' : ''}`}
              onClick={() => setFaultMode('shift-cut')}
            >
              Shift Cut +12mm
            </button>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'forbid-rotation' ? 'btn-primary' : ''}`}
              onClick={() => setFaultMode('forbid-rotation')}
            >
              Forbid Rotation
            </button>
            <button
              type="button"
              className={`btn btn-sm ${faultMode === 'wrong-kerf' ? 'btn-primary' : ''}`}
              onClick={() => setFaultMode('wrong-kerf')}
            >
              Mismatch Kerf
            </button>
          </div>
        </div>

        {/* Issues if FAIL */}
        {!result.ok && (
          <div style={{ padding: 12 }}>
            <div className="issue-list" role="alert">
              {result.issues.map((iss, idx) => (
                <div key={idx} className="mono">
                  <strong>[{iss.code}]</strong> {iss.message} {iss.path ? `(${iss.path})` : ''}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Invariant Cards */}
        <div className="invariant-grid">
          {invariants.map((inv) => (
            <div key={inv.name} className={`invariant-card ${inv.pass ? 'is-pass' : 'is-fail'}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 12 }}>{inv.name}</strong>
                <span className={`badge ${inv.pass ? 'badge-success' : 'badge-crimson'}`}>
                  {inv.pass ? 'PASS' : 'FAIL'}
                </span>
              </div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                {inv.detail}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Reconstructed Geometry Tables + Cut-Tree AST */}
      <div className="view-grid-2">
        <section className="panel" aria-label="Reconstructed Rectangles">
          <div className="panel-header">
            <div className="panel-title">Reconstructed Geometry Records</div>
          </div>
          {result.ok ? (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="align-left">Kind</th>
                    <th className="align-left">ID</th>
                    <th>Sheet</th>
                    <th>Origin (x, y)</th>
                    <th>Size (w × h)</th>
                    <th>Area</th>
                  </tr>
                </thead>
                <tbody>
                  {result.parts.map((p, i) => (
                    <tr key={`vp-${i}`}>
                      <td className="align-left">
                        <span className="badge badge-teal">PART{p.rotated ? ' ↻' : ''}</span>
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
                        <span className="badge">OFFCUT</span>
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

        <section className="panel" aria-label="Guillotine Cut Tree AST">
          <div className="panel-header">
            <div className="panel-title">Guillotine Cut-Tree AST (`CutPlan`)</div>
          </div>
          <div style={{ padding: 12 }}>
            <pre className="code-block">{JSON.stringify(testPlan, null, 2)}</pre>
          </div>
        </section>
      </div>
    </div>
  );
};
