import React, { useMemo } from 'react';
import type {
  CutPlan,
  CutProblem,
  FutureScenario,
  PlacedOffcut,
  PlacedPart,
  Rect,
  ScenarioOutcome,
  VerificationResult,
} from '../../core';
import { buildReplayState, countLayoutCuts, extractTreeGeometry } from '../cutSequence';
import { resolveGhostTarget } from '../ghostTarget';
import { formatArea, formatCostMinor } from '../presets';
import type { HoveredElement } from '../types';

interface PlanCanvasProps {
  slotKey: string;
  problem: CutProblem;
  plan: CutPlan;
  verified: Extract<VerificationResult, { ok: true }>;
  /** Shared maximum dimensions across Plan A & Plan B for 1:1 synchronized scale */
  syncMaxWidth: number;
  syncMaxHeight: number;
  /** Cumulative cuts executed across the whole plan, or null when replay is off / finished */
  replayStep: number | null;
  activeGhostScenario: FutureScenario | null;
  activeGhostOutcome: ScenarioOutcome | null;
  highlightedOffcutId: string | null;
  onHighlightOffcut: (offcutId: string | null) => void;
  onHoverElement: (el: HoveredElement | null) => void;
  maxDrawWidth?: number;
  maxDrawHeight?: number;
  compactGhostNewSheet?: boolean;
  hideInternalIds?: boolean;
  hideSheetCaption?: boolean;
  showGhostNewSheetInStage?: boolean;
}

const MARGIN_LEFT = 34;
const MARGIN_TOP = 18;
const MARGIN_RIGHT = 12;
const MARGIN_BOTTOM = 10;
const DEFAULT_DRAW_MAX_W = 340;
const DEFAULT_DRAW_MAX_H = 275;

function pickTickStep(maxMm: number): number {
  if (maxMm <= 400) return 100;
  if (maxMm <= 1200) return 200;
  if (maxMm <= 2500) return 500;
  return 1000;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function truncateLabel(text: string, maxPx: number, charPx = 6.2): string {
  const maxChars = Math.floor((maxPx - 8) / charPx);
  if (maxChars <= 2) return '';
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

export const PlanCanvas: React.FC<PlanCanvasProps> = ({
  slotKey,
  problem,
  plan,
  verified,
  syncMaxWidth,
  syncMaxHeight,
  replayStep,
  activeGhostScenario,
  activeGhostOutcome,
  highlightedOffcutId,
  onHighlightOffcut,
  onHoverElement,
  maxDrawWidth = DEFAULT_DRAW_MAX_W,
  maxDrawHeight = DEFAULT_DRAW_MAX_H,
  compactGhostNewSheet = true,
  hideInternalIds = false,
  hideSheetCaption = false,
  showGhostNewSheetInStage = true,
}) => {
  const scale = useMemo(() => {
    const safeW = Math.max(1, syncMaxWidth);
    const safeH = Math.max(1, syncMaxHeight);
    return Math.min(maxDrawWidth / safeW, maxDrawHeight / safeH);
  }, [syncMaxWidth, syncMaxHeight, maxDrawWidth, maxDrawHeight]);

  const rotationLookup = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const p of verified.parts) {
      map.set(`${p.sheetId}:${p.rect.x},${p.rect.y},${p.rect.w},${p.rect.h}`, p.rotated);
    }
    return map;
  }, [verified.parts]);

  const sheetSlices = useMemo(() => {
    let offset = 0;
    return plan.layouts.map((layout) => {
      const totalCuts = countLayoutCuts(layout.tree);
      const localDone =
        replayStep === null ? totalCuts : Math.max(0, Math.min(totalCuts, replayStep - offset));
      offset += totalCuts;
      const state = buildReplayState(layout, plan.kerf, localDone, rotationLookup);
      return {
        layout,
        totalCuts,
        localDone,
        state,
      };
    });
  }, [plan, replayStep, rotationLookup]);

  const ghostPlacement = activeGhostOutcome?.placement ?? null;

  // Resolve by source sheet + absolute region (core lineage), not by id: the core namespaces produced
  // offcut ids (r:sheet-1/o2) while the verifier reports raw ids (sheet-1/o2).
  const ghostTarget = useMemo(
    () => resolveGhostTarget(ghostPlacement, verified, problem.inventory),
    [ghostPlacement, verified, problem.inventory],
  );
  const ghostSheetOffcutTarget = ghostTarget?.kind === 'sheet-offcut' ? ghostTarget : null;
  const ghostInventoryTarget = ghostTarget?.kind === 'inventory' ? ghostTarget.item : null;

  const renderRectTextFits = (rectPxW: number, rectPxH: number) => rectPxW >= 40 && rectPxH >= 20;

  const renderSheetSvg = (
    sheetId: string,
    sheetW: number,
    sheetH: number,
    captionLeft: string,
    captionRight: string,
    parts: PlacedPart[],
    offcuts: PlacedOffcut[],
    kerfs: Rect[],
    unsplitRegions: Rect[],
    activeCut: ReturnType<typeof buildReplayState>['activeCut'],
    mode: 'normal' | 'ghost-new' | 'ghost-inv',
  ) => {
    const uid = sanitizeId(`${slotKey}-${sheetId}`);
    const patternGrainId = `birch-grain-${uid}`;
    const patternGhostId = `ghost-hatch-${uid}`;
    const patternFailId = `fail-hatch-${uid}`;
    const patternGridId = `draft-grid-${uid}`;

    const pxW = sheetW * scale;
    const pxH = sheetH * scale;
    const svgW = Math.max(120, MARGIN_LEFT + pxW + MARGIN_RIGHT);
    const svgH = MARGIN_TOP + pxH + MARGIN_BOTTOM;
    const tickStep = pickTickStep(Math.max(sheetW, sheetH));
    const gridMinorPx = Math.max(8, 50 * scale);
    const gridMajorPx = gridMinorPx * 2;

    const xTicks: number[] = [];
    for (let x = 0; x <= sheetW; x += tickStep) xTicks.push(x);
    if (xTicks[xTicks.length - 1] !== sheetW) xTicks.push(sheetW);

    const yTicks: number[] = [];
    for (let y = 0; y <= sheetH; y += tickStep) yTicks.push(y);
    if (yTicks[yTicks.length - 1] !== sheetH) yTicks.push(sheetH);

    const isGhostNewSheet = mode === 'ghost-new';
    const isGhostInvSheet = mode === 'ghost-inv';

    const targetOffcut =
      mode === 'normal' && ghostSheetOffcutTarget && ghostSheetOffcutTarget.sheetId === sheetId
        ? ghostSheetOffcutTarget
        : null;
    // Kerf strips come from the placement tree laid into the host region; the part rectangle itself is
    // the core's verified absolute partRect (local to the panel for inventory pieces).
    const ghostSubGeom =
      targetOffcut && ghostPlacement && ghostPlacement.kind === 'existing-offcut' && activeGhostScenario
        ? {
            partRect: targetOffcut.partRect,
            kerfStrips: extractTreeGeometry(ghostPlacement.tree, targetOffcut.region, problem.kerf, sheetId)
              .kerfStrips,
          }
        : null;

    const ghostInvGeom =
      isGhostInvSheet &&
      ghostTarget?.kind === 'inventory' &&
      ghostPlacement?.kind === 'existing-offcut' &&
      activeGhostScenario
        ? {
            partRect: ghostTarget.localPartRect,
            kerfStrips: extractTreeGeometry(
              ghostPlacement.tree,
              { x: 0, y: 0, w: sheetW, h: sheetH },
              problem.kerf,
              ghostTarget.item.id,
            ).kerfStrips,
          }
        : null;

    const ghostNewGeom =
      isGhostNewSheet && ghostPlacement && ghostPlacement.kind === 'new-stock' && activeGhostScenario
        ? extractTreeGeometry(ghostPlacement.tree, { x: 0, y: 0, w: sheetW, h: sheetH }, problem.kerf, sheetId)
        : null;

    const showGhostFailureOnOffcuts =
      mode === 'normal' &&
      activeGhostScenario !== null &&
      ghostPlacement !== null &&
      ghostPlacement.kind !== 'existing-offcut';

    const captionClass = isGhostNewSheet
      ? 'svg-sheet-caption is-ghost-new'
      : isGhostInvSheet
        ? 'svg-sheet-caption is-ghost-inv'
        : 'svg-sheet-caption';

    return (
      <div key={sheetId} className="svg-canvas-frame">
        {!hideSheetCaption && (
          <div className={captionClass}>
            <span>{captionLeft}</span>
            <span>{captionRight}</span>
          </div>
        )}
        <svg
          className="plan-svg"
          viewBox={`0 0 ${svgW} ${svgH}`}
          width={svgW}
          height={svgH}
          style={{ width: '100%', maxWidth: `${svgW}px`, height: 'auto' }}
          role="img"
          aria-label={`Cutting layout ${sheetId} (${sheetW} by ${sheetH} mm)`}
        >
          <defs>
            <pattern id={patternGridId} width={gridMajorPx} height={gridMajorPx} patternUnits="userSpaceOnUse">
              <path
                d={`M ${gridMinorPx} 0 L ${gridMinorPx} ${gridMajorPx} M 0 ${gridMinorPx} L ${gridMajorPx} ${gridMinorPx}`}
                stroke="#DEDAD0"
                strokeWidth="0.6"
              />
              <path
                d={`M ${gridMajorPx} 0 L 0 0 0 ${gridMajorPx}`}
                fill="none"
                stroke="#D0CCC0"
                strokeWidth="0.9"
              />
            </pattern>
            <pattern id={patternGrainId} width="18" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(8)">
              <rect width="18" height="10" fill="#C9A46B" />
              <line x1="0" y1="3" x2="18" y2="3" stroke="#BD965C" strokeWidth="0.8" />
              <line x1="0" y1="7.5" x2="18" y2="7.5" stroke="#D2B07B" strokeWidth="0.6" />
            </pattern>
            <pattern id={patternGhostId} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="8" height="8" fill="#1E6B64" fillOpacity="0.16" />
              <line x1="0" y1="0" x2="0" y2="8" stroke="#1E6B64" strokeWidth="1.2" strokeOpacity="0.45" />
            </pattern>
            <pattern id={patternFailId} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <rect width="8" height="8" fill="#B83227" fillOpacity="0.06" />
              <line x1="0" y1="0" x2="0" y2="8" stroke="#B83227" strokeWidth="1" strokeOpacity="0.24" />
            </pattern>
          </defs>

          {/* Coordinate ticks along X */}
          {xTicks.map((tx) => {
            const cx = MARGIN_LEFT + tx * scale;
            return (
              <g key={`xt-${tx}`}>
                <line x1={cx} y1={MARGIN_TOP - 4} x2={cx} y2={MARGIN_TOP} stroke="#686D76" strokeWidth="0.9" />
                <text
                  x={cx}
                  y={MARGIN_TOP - 6}
                  textAnchor={tx === sheetW ? 'end' : tx === 0 ? 'start' : 'middle'}
                  fill="#686D76"
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                >
                  {tx}
                </text>
              </g>
            );
          })}

          {/* Coordinate ticks along Y */}
          {yTicks.map((ty) => {
            const cy = MARGIN_TOP + ty * scale;
            return (
              <g key={`yt-${ty}`}>
                <line x1={MARGIN_LEFT - 4} y1={cy} x2={MARGIN_LEFT} y2={cy} stroke="#686D76" strokeWidth="0.9" />
                <text
                  x={MARGIN_LEFT - 6}
                  y={cy + 3}
                  textAnchor="end"
                  fill="#686D76"
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                >
                  {ty}
                </text>
              </g>
            );
          })}

          {/* Sheet drafting stage */}
          <g transform={`translate(${MARGIN_LEFT}, ${MARGIN_TOP})`}>
            <rect
              x={0}
              y={0}
              width={pxW}
              height={pxH}
              fill={isGhostNewSheet ? '#FAF5F4' : `url(#${patternGridId})`}
            />

            {/* Unsplit raw birch regions during cut replay */}
            {unsplitRegions.map((r, idx) => {
              const rw = r.w * scale;
              const rh = r.h * scale;
              const rawLabel = truncateLabel(`RAW ${r.w}×${r.h}`, rw, 5.8);
              return (
                <g key={`raw-${idx}`}>
                  <rect
                    x={r.x * scale}
                    y={r.y * scale}
                    width={rw}
                    height={rh}
                    fill={`url(#${patternGrainId})`}
                    fillOpacity="0.48"
                    stroke="#8E6D3B"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                  {renderRectTextFits(rw, rh) && rawLabel && (
                    <text
                      x={(r.x + r.w / 2) * scale}
                      y={(r.y + r.h / 2) * scale + 3}
                      textAnchor="middle"
                      fill="#5C441E"
                      fontSize="9.5"
                      fontFamily="var(--font-mono)"
                    >
                      {rawLabel}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Revealed offcuts (drafting void) */}
            {offcuts.map((o) => {
              const rx = o.rect.x * scale;
              const ry = o.rect.y * scale;
              const rw = o.rect.w * scale;
              const rh = o.rect.h * scale;
              const isHighlighted = highlightedOffcutId === o.id;
              const isGhostTarget =
                targetOffcut !== null &&
                o.rect.x === targetOffcut.region.x &&
                o.rect.y === targetOffcut.region.y &&
                o.rect.w === targetOffcut.region.w &&
                o.rect.h === targetOffcut.region.h;
              const dimsFontSize = rw < 62 ? 8.2 : 10;
              const dimsCharPx = rw < 62 ? 4.4 : 6.0;
              const dimsLabel = truncateLabel(`${o.rect.w}×${o.rect.h}`, rw, dimsCharPx);
              const shortOffcutId = o.id.includes('/') ? o.id.split('/').pop() ?? o.id : o.id;
              const displayId = rw >= 76 ? o.id : shortOffcutId;
              const idLabel = truncateLabel(displayId, rw, 5.0);

              return (
                <g
                  key={o.id}
                  onMouseEnter={() => {
                    onHighlightOffcut(o.id);
                    onHoverElement({
                      kind: 'offcut',
                      sheetId,
                      label: o.id,
                      rect: o.rect,
                      meta: isGhostTarget
                        ? `Fits Ghost ${activeGhostScenario?.id}`
                        : showGhostFailureOnOffcuts
                          ? `Too small for Ghost ${activeGhostScenario?.id}`
                          : 'Reusable offcut',
                    });
                  }}
                  onMouseLeave={() => {
                    onHighlightOffcut(null);
                    onHoverElement(null);
                  }}
                >
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill={
                      isGhostTarget
                        ? '#EAF3F2'
                        : showGhostFailureOnOffcuts
                          ? `url(#${patternFailId})`
                          : isHighlighted
                            ? '#EAF3F2'
                            : '#FFFFFF'
                    }
                    fillOpacity={isGhostTarget || isHighlighted ? 0.92 : 0.86}
                    stroke={isGhostTarget ? '#1E6B64' : isHighlighted ? '#1E6B64' : '#9B9688'}
                    strokeWidth={isGhostTarget || isHighlighted ? 1.6 : 1}
                    strokeDasharray={isGhostTarget ? 'none' : '4 3'}
                  />
                  {renderRectTextFits(rw, rh) && !isGhostTarget && (
                    <>
                      {dimsLabel && (
                        <text
                          x={rx + rw / 2}
                          y={hideInternalIds || !idLabel ? ry + rh / 2 + 3.5 : ry + rh / 2 - 3}
                          textAnchor="middle"
                          fill={showGhostFailureOnOffcuts ? '#8F2B22' : '#43474F'}
                          fontSize={hideInternalIds ? Math.max(dimsFontSize, 10.5) : dimsFontSize}
                          fontFamily="var(--font-mono)"
                          fontWeight="600"
                        >
                          {dimsLabel}
                        </text>
                      )}
                      {!hideInternalIds && idLabel && (
                        <text
                          x={rx + rw / 2}
                          y={ry + rh / 2 + 10}
                          textAnchor="middle"
                          fill="#686D76"
                          fontSize="8.5"
                          fontFamily="var(--font-mono)"
                        >
                          {idLabel}
                        </text>
                      )}
                    </>
                  )}
                </g>
              );
            })}

            {/* Cut parts (Birch material) */}
            {parts.map((p, idx) => {
              const rx = p.rect.x * scale;
              const ry = p.rect.y * scale;
              const rw = p.rect.w * scale;
              const rh = p.rect.h * scale;
              const fitsLabel = renderRectTextFits(rw, rh);
              const partTitle = truncateLabel(p.partId, rw, 6.4);
              const dimText = truncateLabel(`${p.rect.w}×${p.rect.h}${p.rotated ? ' ↻' : ''}`, rw, 5.8);

              return (
                <g
                  key={`${p.sheetId}-p-${idx}`}
                  onMouseEnter={() =>
                    onHoverElement({
                      kind: 'part',
                      sheetId,
                      label: p.partId,
                      rect: p.rect,
                      rotated: p.rotated,
                      meta: p.rotated ? 'Rotated 90°' : 'Nominal orientation',
                    })
                  }
                  onMouseLeave={() => onHoverElement(null)}
                >
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill={`url(#${patternGrainId})`}
                    stroke="#141619"
                    strokeWidth="1.2"
                  />
                  {fitsLabel && (
                    <>
                      {partTitle && (
                        <text
                          x={rx + rw / 2}
                          y={ry + rh / 2 - 4}
                          textAnchor="middle"
                          fill="#141619"
                          fontSize="10.5"
                          fontFamily="var(--font-mono)"
                          fontWeight="700"
                        >
                          {partTitle}
                        </text>
                      )}
                      {dimText && (
                        <text
                          x={rx + rw / 2}
                          y={ry + rh / 2 + 9}
                          textAnchor="middle"
                          fill="#3D2E15"
                          fontSize="9.5"
                          fontFamily="var(--font-mono)"
                          fontWeight="600"
                        >
                          {dimText}
                        </text>
                      )}
                    </>
                  )}
                </g>
              );
            })}

            {/* Kerf strips */}
            {kerfs.map((k, idx) => {
              const rx = k.x * scale;
              const ry = k.y * scale;
              const rw = Math.max(1.5, k.w * scale);
              const rh = Math.max(1.5, k.h * scale);
              return (
                <rect
                  key={`k-${idx}`}
                  x={rx}
                  y={ry}
                  width={rw}
                  height={rh}
                  fill="#141619"
                  fillOpacity="0.82"
                  onMouseEnter={() =>
                    onHoverElement({
                      kind: 'kerf',
                      sheetId,
                      label: `Kerf ${problem.kerf} mm`,
                      rect: k,
                      meta: formatArea(k.w * k.h),
                    })
                  }
                  onMouseLeave={() => onHoverElement(null)}
                />
              );
            })}

            {/* Ghost Order overlay inside winning existing offcut (sheet offcut or starting inventory) */}
            {(ghostSubGeom || ghostInvGeom) &&
              activeGhostScenario &&
              ghostPlacement?.kind === 'existing-offcut' &&
              (() => {
                const geom = ghostSubGeom ?? ghostInvGeom!;
                const gp = { rect: geom.partRect };
                const rx = gp.rect.x * scale;
                const ry = gp.rect.y * scale;
                const rw = gp.rect.w * scale;
                const rh = gp.rect.h * scale;
                const title = truncateLabel(`GHOST: ${activeGhostScenario.id}`, rw, 6.2);
                const sub = truncateLabel(
                  `${gp.rect.w}×${gp.rect.h}${ghostPlacement.rotated ? ' ↻' : ''} · +0`,
                  rw,
                  5.8,
                );
                return (
                  <g
                    onMouseEnter={() =>
                      onHoverElement({
                        kind: 'ghost',
                        sheetId,
                        label: `Ghost ${activeGhostScenario.id}`,
                        rect: gp.rect,
                        rotated: ghostPlacement.rotated,
                        meta: `Fits offcut ${ghostPlacement.offcutId} · +0 cost`,
                      })
                    }
                    onMouseLeave={() => onHoverElement(null)}
                  >
                    <rect
                      data-ghost-sheet={sheetId}
                      data-ghost-mm={`${gp.rect.x},${gp.rect.y},${gp.rect.w},${gp.rect.h}`}
                      data-ghost-rotated={ghostPlacement.rotated ? 'true' : 'false'}
                      x={rx}
                      y={ry}
                      width={rw}
                      height={rh}
                      fill={`url(#${patternGhostId})`}
                      stroke="#1E6B64"
                      strokeWidth="1.8"
                      strokeDasharray="5 3"
                    />
                    {geom.kerfStrips.map((gk, idx) => (
                      <rect
                        key={`gk-${idx}`}
                        x={gk.rect.x * scale}
                        y={gk.rect.y * scale}
                        width={Math.max(1.4, gk.rect.w * scale)}
                        height={Math.max(1.4, gk.rect.h * scale)}
                        fill="#1E6B64"
                        fillOpacity="0.7"
                      />
                    ))}
                    {renderRectTextFits(rw, rh) && (
                      <>
                        {title && (
                          <text
                            x={rx + rw / 2}
                            y={ry + rh / 2 - 4}
                            textAnchor="middle"
                            fill="#134B46"
                            fontSize="10"
                            fontFamily="var(--font-mono)"
                            fontWeight="700"
                          >
                            {title}
                          </text>
                        )}
                        {sub && (
                          <text
                            x={rx + rw / 2}
                            y={ry + rh / 2 + 9}
                            textAnchor="middle"
                            fill="#1E6B64"
                            fontSize="9.5"
                            fontFamily="var(--font-mono)"
                            fontWeight="600"
                          >
                            {sub}
                          </text>
                        )}
                      </>
                    )}
                  </g>
                );
              })()}

            {/* Ghost Order placement inside Ghost New Stock Sheet */}
            {ghostNewGeom &&
              activeGhostScenario &&
              ghostPlacement?.kind === 'new-stock' &&
              (() => {
                const gp = ghostNewGeom.parts[0];
                if (!gp) return null;
                const rw = gp.rect.w * scale;
                const rh = gp.rect.h * scale;
                const title = truncateLabel(`NEW SHEET: ${activeGhostScenario.id}`, rw, 6.2);
                const sub = truncateLabel(
                  `${gp.rect.w}×${gp.rect.h}${ghostPlacement.rotated ? ' ↻' : ''} · +${formatCostMinor(problem.stock.costMinor)}`,
                  rw,
                  5.8,
                );
                return (
                  <g>
                    {ghostNewGeom.offcuts.map((go) => (
                      <rect
                        key={go.id}
                        x={go.rect.x * scale}
                        y={go.rect.y * scale}
                        width={go.rect.w * scale}
                        height={go.rect.h * scale}
                        fill="#FFFFFF"
                        stroke="#D4A6A1"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                    ))}
                    <rect
                      x={gp.rect.x * scale}
                      y={gp.rect.y * scale}
                      width={rw}
                      height={rh}
                      fill="#B83227"
                      fillOpacity="0.14"
                      stroke="#B83227"
                      strokeWidth="1.6"
                      strokeDasharray="5 3"
                    />
                    {ghostNewGeom.kerfStrips.map((gk, idx) => (
                      <rect
                        key={`gnk-${idx}`}
                        x={gk.rect.x * scale}
                        y={gk.rect.y * scale}
                        width={Math.max(1.4, gk.rect.w * scale)}
                        height={Math.max(1.4, gk.rect.h * scale)}
                        fill="#B83227"
                        fillOpacity="0.7"
                      />
                    ))}
                    {renderRectTextFits(rw, rh) && (
                      <>
                        {title && (
                          <text
                            x={(gp.rect.x + gp.rect.w / 2) * scale}
                            y={(gp.rect.y + gp.rect.h / 2) * scale - 4}
                            textAnchor="middle"
                            fill="#8F2219"
                            fontSize="10"
                            fontFamily="var(--font-mono)"
                            fontWeight="700"
                          >
                            {title}
                          </text>
                        )}
                        {sub && (
                          <text
                            x={(gp.rect.x + gp.rect.w / 2) * scale}
                            y={(gp.rect.y + gp.rect.h / 2) * scale + 9}
                            textAnchor="middle"
                            fill="#B83227"
                            fontSize="9.5"
                            fontFamily="var(--font-mono)"
                            fontWeight="700"
                          >
                            {sub}
                          </text>
                        )}
                      </>
                    )}
                  </g>
                );
              })()}

            {/* Active Cut Replay saw-line indicator */}
            {activeCut && (
              <g pointerEvents="none">
                <line
                  className="cut-line-active"
                  x1={activeCut.cutLine.x1 * scale}
                  y1={activeCut.cutLine.y1 * scale}
                  x2={activeCut.cutLine.x2 * scale}
                  y2={activeCut.cutLine.y2 * scale}
                  stroke="#B83227"
                  strokeWidth="2.2"
                />
                <circle cx={activeCut.cutLine.x1 * scale} cy={activeCut.cutLine.y1 * scale} r="3" fill="#B83227" />
                <circle cx={activeCut.cutLine.x2 * scale} cy={activeCut.cutLine.y2 * scale} r="3" fill="#B83227" />
              </g>
            )}

            {/* Outer sheet frame */}
            <rect
              x={0}
              y={0}
              width={pxW}
              height={pxH}
              fill="none"
              stroke={isGhostNewSheet ? '#B83227' : '#141619'}
              strokeWidth={isGhostNewSheet ? '1.6' : '1.5'}
              strokeDasharray={isGhostNewSheet ? '6 4' : undefined}
              pointerEvents="none"
            />
          </g>
        </svg>
      </div>
    );
  };

  return (
    <div className="svg-stage">
      {sheetSlices.map((slice, idx) => {
        const captionLeft =
          slice.layout.source.kind === 'new-stock'
            ? hideInternalIds
              ? plan.layouts.length > 1
                ? `NEW STOCK SHEET ${idx + 1}`
                : 'NEW STOCK SHEET'
              : `${slice.layout.sheetId.toUpperCase()} · NEW STOCK`
            : hideInternalIds
              ? 'REUSED SHOP OFFCUT'
              : `INVENTORY ${slice.layout.source.offcutId.toUpperCase()}`;
        const captionRight = `${slice.layout.width}×${slice.layout.height} mm`;

        return renderSheetSvg(
          slice.layout.sheetId,
          slice.layout.width,
          slice.layout.height,
          captionLeft,
          captionRight,
          slice.state.revealedParts,
          slice.state.revealedOffcuts,
          slice.state.completedKerfs,
          slice.state.unsplitRegions,
          slice.state.activeCut,
          'normal',
        );
      })}

      {/* If Ghost Order fits an unused starting inventory offcut */}
      {ghostInventoryTarget &&
        ghostPlacement?.kind === 'existing-offcut' &&
        activeGhostScenario &&
        (() => {
          const geom = extractTreeGeometry(
            ghostPlacement.tree,
            { x: 0, y: 0, w: ghostInventoryTarget.width, h: ghostInventoryTarget.height },
            problem.kerf,
            ghostInventoryTarget.id,
          );
          return renderSheetSvg(
            `ghost-inv-${ghostInventoryTarget.id}`,
            ghostInventoryTarget.width,
            ghostInventoryTarget.height,
            `GHOST FITS INVENTORY: ${ghostInventoryTarget.id}`,
            `${ghostInventoryTarget.width}×${ghostInventoryTarget.height} mm · +0 COST`,
            [],
            geom.offcuts,
            geom.kerfStrips.map((k) => k.rect),
            [],
            null,
            'ghost-inv',
          );
        })()}

      {/* If Ghost Order requires buying a new stock sheet */}
      {showGhostNewSheetInStage &&
        activeGhostScenario &&
        ghostPlacement?.kind === 'new-stock' &&
        (compactGhostNewSheet ? (
          (() => {
            const geom = extractTreeGeometry(
              ghostPlacement.tree,
              { x: 0, y: 0, w: problem.stock.width, h: problem.stock.height },
              problem.kerf,
              'ghost-new',
            );
            const gp = geom.parts[0];
            const miniScale = Math.min(48 / Math.max(1, problem.stock.width), 48 / Math.max(1, problem.stock.height));
            const mw = Math.round(problem.stock.width * miniScale);
            const mh = Math.round(problem.stock.height * miniScale);
            return (
              <div className="ghost-new-compact-strip" aria-label="Additional sheet required for Ghost Order">
                <svg
                  width={mw + 4}
                  height={mh + 4}
                  viewBox={`0 0 ${mw + 4} ${mh + 4}`}
                  role="img"
                  aria-label={`Additional new stock sheet (${problem.stock.width} by ${problem.stock.height} mm)`}
                  style={{ flexShrink: 0 }}
                >
                  <g transform="translate(2, 2)">
                    <rect
                      x={0}
                      y={0}
                      width={mw}
                      height={mh}
                      fill="#FAF5F4"
                      stroke="#B83227"
                      strokeWidth="1.3"
                      strokeDasharray="4 2"
                    />
                    {geom.offcuts.map((o) => (
                      <rect
                        key={o.id}
                        x={o.rect.x * miniScale}
                        y={o.rect.y * miniScale}
                        width={o.rect.w * miniScale}
                        height={o.rect.h * miniScale}
                        fill="#FFFFFF"
                        stroke="#D4A6A1"
                        strokeWidth="0.8"
                      />
                    ))}
                    {gp && (
                      <rect
                        x={gp.rect.x * miniScale}
                        y={gp.rect.y * miniScale}
                        width={gp.rect.w * miniScale}
                        height={gp.rect.h * miniScale}
                        fill="#B83227"
                        fillOpacity="0.18"
                        stroke="#B83227"
                        strokeWidth="1.2"
                      />
                    )}
                    {geom.kerfStrips.map((k, idx) => (
                      <rect
                        key={idx}
                        x={k.rect.x * miniScale}
                        y={k.rect.y * miniScale}
                        width={Math.max(1, k.rect.w * miniScale)}
                        height={Math.max(1, k.rect.h * miniScale)}
                        fill="#B83227"
                      />
                    ))}
                  </g>
                </svg>
                <div className="ghost-new-compact-text">
                  <div className="ghost-new-compact-title">
                    NEW SHEET: {activeGhostScenario.id} · +{formatCostMinor(problem.stock.costMinor)} additional purchase
                  </div>
                  <div className="ghost-new-compact-sub">
                    Existing offcuts cannot fit {activeGhostScenario.part.width}×{activeGhostScenario.part.height} mm —
                    requires cutting a fresh {problem.stock.width}×{problem.stock.height} mm sheet
                    {gp ? ` (${gp.rect.w}×${gp.rect.h}${ghostPlacement.rotated ? ' ↻' : ''})` : ''}.
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
          renderSheetSvg(
            'ghost-new-stock',
            problem.stock.width,
            problem.stock.height,
            `GHOST CONSEQUENCE: +1 NEW SHEET`,
            `${problem.stock.width}×${problem.stock.height} mm · +${formatCostMinor(problem.stock.costMinor)}`,
            [],
            [],
            [],
            [],
            null,
            'ghost-new',
          )
        ))}
    </div>
  );
};
