import { firstCutAxis, type CutProblem } from '../core';
import type { DecisionSuiteData } from './decisionBridge';
import { formatInt } from './presets';
import type { PlanBundle } from './types';

export interface StrategyDescription {
  title: string;
  subtitle: string;
  largestOffcutLabel: string;
}

/**
 * Derives a clear, human-readable strategy title and offcut description strictly
 * from verified plan geometry (parts, rotations, cut order, and largest offcut).
 */
export function describePlanStrategy(bundle: PlanBundle, problem: CutProblem): StrategyDescription {
  const axis = firstCutAxis(bundle.plan);
  const rotatedCount = bundle.parts.filter((p) => p.rotated).length;
  const largest = bundle.offcuts.reduce(
    (best, o) => (o.rect.w * o.rect.h > best.w * best.h ? o.rect : best),
    { x: 0, y: 0, w: 0, h: 0 },
  );
  const largestOffcutLabel = largest.w > 0 ? `${largest.w}×${largest.h} mm` : 'None';

  const minSide = Math.min(largest.w, largest.h);
  const maxSide = Math.max(1, Math.max(largest.w, largest.h));
  const aspect = minSide / maxSide;

  // Classify geometric offcut character cleanly from actual dimensions
  let shapeTitle = 'Balanced Residual Offcut';
  if (largest.w === 0) {
    shapeTitle = 'Full Sheet Utilization';
  } else if (aspect >= 0.85) {
    shapeTitle = 'Square Block Offcut';
  } else if (largest.w === problem.stock.width || largest.w >= problem.stock.width * 0.85) {
    shapeTitle = 'Full-Width Horizontal Span';
  } else if (largest.h === problem.stock.height || largest.h >= problem.stock.height * 0.85) {
    shapeTitle = 'Full-Height Vertical Strip';
  } else if (axis === 'horizontal') {
    shapeTitle = 'Horizontal-First Span';
  } else if (axis === 'vertical') {
    shapeTitle = 'Vertical-First Strip';
  }

  const orientationNote =
    rotatedCount > 0
      ? `rotates ${rotatedCount} part${rotatedCount > 1 ? 's' : ''} 90°`
      : axis === 'horizontal'
        ? 'horizontal cut first'
        : axis === 'vertical'
          ? 'vertical cut first'
          : 'single cut';

  return {
    title: shapeTitle,
    subtitle: `Leaves ${largestOffcutLabel} offcut (${orientationNote})`,
    largestOffcutLabel,
  };
}

export interface StrategyFlipInfo {
  /** Human-readable short badge value, e.g. "25.0% shift", "Break-even tie", or "Robust (no flip)" */
  badgeText: string;
  /** Detailed plain-English explanation distinguishing equivalent ties from strategy reversals */
  detailText: string;
  /** True when multiple distinct strategies tie at the current operating probability */
  isStrategyTie: boolean;
  /** True when the winning group contains equivalent plans with identical scenario costs */
  hasEquivalentTies: boolean;
  /** Exact break-even probability percentage for scenario 0 (0..100) if a single threshold exists on the sweep */
  breakEvenPercentS0: number | null;
}

/**
 * Computes the nearest meaningful *strategy* reversal threshold from `src/decision`
 * outputs, avoiding the confusing `0.0%` caused by equivalent tied candidates inside
 * `recommendedPlanIds`.
 */
export function computeStrategyFlipInfo(
  decisionData: DecisionSuiteData | null,
  bundles: PlanBundle[],
): StrategyFlipInfo {
  if (!decisionData) {
    return {
      badgeText: '—',
      detailText: 'Awaiting decision engine evaluation.',
      isStrategyTie: false,
      hasEquivalentTies: false,
      breakEvenPercentS0: null,
    };
  }

  const recIds = new Set(decisionData.ledger.recommendedPlanIds);
  const sigOf = (b: PlanBundle) =>
    b.ranked.evaluation.outcomes.map((o) => `${o.scenarioId}:${o.additionalCostMinor ?? 'X'}`).join('|');

  const recBundles = bundles.filter((b) => recIds.has(b.plan.id));
  const recSignatures = new Set(recBundles.map(sigOf));
  const isStrategyTie = recSignatures.size > 1;
  const hasEquivalentTies = recBundles.length > 1 && recSignatures.size === 1;

  // Break-even on 2-scenario / 1-scenario sweep path from DecisionAtlas
  const firstBp = decisionData.atlas?.breakpoints[0];
  const scenario0Id = decisionData.matrix.scenarios[0]?.id;
  const breakEvenPercentS0 =
    firstBp && scenario0Id && typeof firstBp.probabilitiesBp[scenario0Id] === 'number'
      ? Number((firstBp.probabilitiesBp[scenario0Id]! / 100).toFixed(1))
      : null;

  if (isStrategyTie) {
    return {
      badgeText: 'Break-even tie',
      detailText: 'Two distinct strategies tie in expected cost at this exact probability.',
      isStrategyTie: true,
      hasEquivalentTies,
      breakEvenPercentS0,
    };
  }

  // Prefer Atlas nearest boundary (already skips equivalent twins on the active sweep path)
  const atlasBoundary = decisionData.atlas?.current?.nearestBoundaries[0];
  if (atlasBoundary && atlasBoundary.distance.value > 0) {
    const shiftPct = (atlasBoundary.distance.value * 100).toFixed(1);
    const dirNote =
      breakEvenPercentS0 !== null ? ` (break-even at ${breakEvenPercentS0}%)` : '';
    return {
      badgeText: `${shiftPct}% path shift`,
      detailText: `Recommendation reverses after a ${shiftPct}% probability shift along the active scenarios${dirNote}.`,
      isStrategyTie: false,
      hasEquivalentTies,
      breakEvenPercentS0,
    };
  }

  // Fallback to simplex boundary excluding already-tied equivalents in recommendedPlanIds
  const nonTiedCompetitor = decisionData.boundary?.byCompetitor.find(
    (c) => !recIds.has(c.planId) && c.shiftBp !== null && c.shiftBp.value > 0,
  );
  if (nonTiedCompetitor && nonTiedCompetitor.shiftBp) {
    const shiftPct = (nonTiedCompetitor.shiftBp.value / 100).toFixed(1);
    const detailText =
      nonTiedCompetitor.shiftBp.value >= 10000
        ? 'Current strategy remains preferred unless future order likelihood drops to 0%.'
        : `Requires a ${shiftPct}% probability shift for the alternative strategy to match.`;
    return {
      badgeText: `${shiftPct}% shift`,
      detailText,
      isStrategyTie: false,
      hasEquivalentTies,
      breakEvenPercentS0,
    };
  }

  return {
    badgeText: 'No flip',
    detailText: 'Current strategy remains optimal across all valid scenario probabilities.',
    isStrategyTie: false,
    hasEquivalentTies,
    breakEvenPercentS0,
  };
}

/**
 * Computes modeled percentage advantage of `winnerCostScaled` relative to `referenceCostScaled`.
 * Returns null if reference is 0 or winner is not strictly cheaper.
 */
export function modeledSavingsPercent(
  winnerCostScaled: number,
  referenceCostScaled: number,
): { savedScaled: number; percentText: string } | null {
  if (referenceCostScaled <= 0 || winnerCostScaled >= referenceCostScaled) return null;
  const savedScaled = referenceCostScaled - winnerCostScaled;
  const pct = (savedScaled / referenceCostScaled) * 100;
  return {
    savedScaled,
    percentText: `${pct.toFixed(1)}%`,
  };
}

export function formatProblemQuickSpec(problem: CutProblem): string {
  const partsDesc = problem.parts
    .map((p) => `${p.quantity}× ${p.width}×${p.height} mm`)
    .join(', ');
  return `${problem.stock.width}×${problem.stock.height} mm stock · ${partsDesc} · ${problem.kerf} mm kerf · Sheet cost ${formatInt(problem.stock.costMinor)}`;
}
