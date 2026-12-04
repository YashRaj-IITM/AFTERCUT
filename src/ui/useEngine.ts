import { useEffect, useRef, useState } from 'react';
import {
  BROWSER_DEFAULT_OPTIONS,
  runEngine,
  runEngineInWorker,
  type CutProblem,
  type EngineJob,
  type EngineOutput,
  type GenerationProgress,
  type GenerationResult,
  type VerificationResult,
} from '../core';

/** Engine output paired with the exact problem object it was computed for. */
export interface EngineSnapshot {
  problem: CutProblem;
  generation: GenerationResult;
  verification: Record<string, VerificationResult>;
}

export interface EngineState {
  /** Last completed result. May belong to an older problem while a new run is in flight. */
  snapshot: EngineSnapshot | null;
  status: 'running' | 'done' | 'error';
  progress: GenerationProgress | null;
  error: string | null;
}

type Runner = (problem: CutProblem, onProgress: (p: GenerationProgress) => void) => EngineJob;

/**
 * Plan generation is problem-only (ranking depends on scenarios and is cheap, so it stays on the main thread).
 * The worker is asked with no scenarios and only generation + verification are used.
 */
const defaultRunner: Runner = (problem, onProgress) => runEngineInWorker({ problem, scenarios: [] }, onProgress);

function snapshotOf(problem: CutProblem, out: EngineOutput): EngineSnapshot {
  return { problem, generation: out.generation, verification: out.verification };
}

/** Synchronous path for environments without Web Workers (SSR, tests): same options as the worker. */
export function computeEngineSnapshotSync(problem: CutProblem): EngineSnapshot {
  return snapshotOf(problem, runEngine({ problem, scenarios: [], options: BROWSER_DEFAULT_OPTIONS }));
}

/**
 * Pure controller behind useEngine, testable without React or a Worker.
 * Every start() supersedes the previous job: the previous job is cancelled and any late progress/result/error
 * it emits is ignored (stale-response protection via a monotonically increasing token).
 */
export function createEngineController(runner: Runner, onState: (update: Partial<EngineState>) => void) {
  let token = 0;
  let current: EngineJob | null = null;
  return {
    start(problem: CutProblem) {
      current?.cancel();
      const mine = ++token;
      onState({ status: 'running', progress: null, error: null });
      const job = runner(problem, (p) => {
        if (mine === token) onState({ progress: p });
      });
      current = job;
      job.promise.then(
        (out) => {
          if (mine !== token) return;
          current = null;
          onState({ snapshot: snapshotOf(problem, out), status: 'done', progress: null, error: null });
        },
        (e: unknown) => {
          if (mine !== token) return;
          current = null;
          onState({ status: 'error', progress: null, error: e instanceof Error ? e.message : String(e) });
        },
      );
    },
    dispose() {
      token++;
      current?.cancel();
      current = null;
    },
  };
}

export function useEngine(problem: CutProblem, runner: Runner = defaultRunner): EngineState {
  const [state, setState] = useState<EngineState>(() =>
    typeof Worker === 'undefined'
      ? { snapshot: computeEngineSnapshotSync(problem), status: 'done', progress: null, error: null }
      : { snapshot: null, status: 'running', progress: null, error: null },
  );
  const ctrlRef = useRef<ReturnType<typeof createEngineController> | null>(null);
  const snapshotProblem = state.snapshot?.problem;

  useEffect(() => {
    const ctrl = createEngineController(runner, (u) => setState((s) => ({ ...s, ...u })));
    ctrlRef.current = ctrl;
    return () => ctrl.dispose();
  }, [runner]);

  useEffect(() => {
    if (snapshotProblem === problem) return; // already computed (synchronous initial render)
    ctrlRef.current?.start(problem);
    // Intentionally keyed on `problem` only: a finished snapshot for it must not restart the run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem]);

  return state;
}
