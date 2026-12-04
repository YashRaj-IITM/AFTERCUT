import {
  fixtureAFuture,
  fixtureAProblem,
  fixtureBProblem,
  fixtureBScenarioX,
  fixtureBScenarioY,
} from '../core/fixtures';
import type { CutProblem, FutureScenario } from '../core';
import type { PresetDefinition } from './types';

export const PRESET_FIXTURE_B: PresetDefinition = {
  id: 'fixture-b',
  name: 'Square Sheet · Two Future Scenarios (1000×1000)',
  shortName: 'Square Sheet (1000×1000)',
  subtitle: '2× 580×400 mm · Kerf 2 mm · Scenarios X & Y',
  description:
    'Two identical 580×400 mm parts on a 1000×1000 mm sheet. Stacking leaves a 418×1000 mm strip (fits Y: 400×900); rotating one leaves a 598×598 mm block (fits X: 550×550). Optimal choice flips as scenario probabilities shift.',
  problem: structuredClone(fixtureBProblem),
  scenarios: [fixtureBScenarioX(7500), fixtureBScenarioY(2500)],
};

export const PRESET_FIXTURE_A: PresetDefinition = {
  id: 'fixture-a',
  name: 'Panel Orientation · Single Future Order (1000×800)',
  shortName: 'Panel Orientation (1000×800)',
  subtitle: '1× 600×400 mm · Kerf 3 mm · Future 900×350',
  description:
    'One 600×400 mm panel on a 1000×800 mm sheet with 3 mm kerf. Horizontal-first cut leaves a 1000×397 mm strip that accommodates a 900×350 mm future order at +0 cost; vertical-first strands the offcut and forces a second sheet.',
  problem: structuredClone(fixtureAProblem),
  scenarios: [structuredClone(fixtureAFuture)],
};

export const PRESETS: Record<'fixture-b' | 'fixture-a', PresetDefinition> = {
  'fixture-b': PRESET_FIXTURE_B,
  'fixture-a': PRESET_FIXTURE_A,
};

export function cloneProblem(p: CutProblem): CutProblem {
  return {
    stock: { ...p.stock },
    parts: p.parts.map((part) => ({ ...part })),
    kerf: p.kerf,
    inventory: p.inventory ? p.inventory.map((o) => ({ ...o })) : [],
  };
}

export function cloneScenarios(s: FutureScenario[]): FutureScenario[] {
  return s.map((item) => ({
    ...item,
    part: { ...item.part },
  }));
}

const intFormatter = new Intl.NumberFormat('en-US');

export function formatInt(n: number): string {
  return intFormatter.format(Math.round(n));
}

export function formatCostMinor(minor: number): string {
  if (Number.isInteger(minor)) return intFormatter.format(minor);
  return minor.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatCostScaled(scaled: number): string {
  const val = scaled / 10000;
  if (Number.isInteger(val)) return intFormatter.format(val);
  return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatBpAsPercent(bp: number): string {
  const pct = bp / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2)}%`;
}

export function formatArea(mm2: number): string {
  return `${intFormatter.format(mm2)} mm²`;
}

export function formatPct(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}
