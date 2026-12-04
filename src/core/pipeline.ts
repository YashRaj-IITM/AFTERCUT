import { generatePlans, type GenerationProgress, type GenerationResult, type GeneratorOptions } from './generator';
import { rankCandidates, type RankingResult } from './ranking';
import type { CutProblem, FutureScenario, VerificationResult } from './types';
import { verifyPlan } from './verifier';

/** Options that survive structured cloning (no callbacks). */
export type SerializableGeneratorOptions = Omit<GeneratorOptions, 'onProgress'>;

export interface EngineRequest {
  problem: CutProblem;
  scenarios: FutureScenario[];
  options?: SerializableGeneratorOptions;
}

/**
 * Stable frontend data contract. Plain JSON-compatible data only.
 * - generation: candidates, status, limitHit, truncated
 * - ranking: ranked candidates (with per-scenario outcomes, placements with absolute geometry), exclusions
 * - verification: independent verifier output per plan id (parts, offcuts, kerf strips in absolute mm)
 */
export interface EngineOutput {
  generation: GenerationResult;
  ranking: RankingResult;
  verification: Record<string, VerificationResult>;
}

/** Browser defaults: bounded work and a time budget so the page stays responsive. */
export const BROWSER_DEFAULT_OPTIONS: SerializableGeneratorOptions = {
  beamWidth: 800,
  maxChildrenPerLevel: 20000,
  timeBudgetMs: 6000,
};

export function runEngine(request: EngineRequest, onProgress?: (p: GenerationProgress) => void): EngineOutput {
  const generation = generatePlans(request.problem, { ...request.options, onProgress });
  const verification: Record<string, VerificationResult> = {};
  for (const c of generation.candidates) verification[c.plan.id] = verifyPlan(request.problem, c.plan);
  const ranking: RankingResult =
    generation.candidates.length > 0
      ? rankCandidates(request.problem, generation.candidates, request.scenarios)
      : { ok: false, issues: generation.errors.map((message) => ({ code: `GENERATION_${generation.status.toUpperCase().replace('-', '_')}`, message })) };
  return { generation, ranking, verification };
}
