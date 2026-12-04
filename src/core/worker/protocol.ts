import type { GenerationProgress } from '../generator';
import { runEngine, type EngineOutput, type EngineRequest } from '../pipeline';

export type WorkerRequest = { type: 'run'; id: number; request: EngineRequest };
export type WorkerResponse =
  | { type: 'progress'; id: number; progress: GenerationProgress }
  | { type: 'result'; id: number; output: EngineOutput }
  | { type: 'error'; id: number; message: string };

/** Pure message handler: the worker file only wires this to postMessage, so it is testable without a Worker. */
export function handleWorkerMessage(msg: WorkerRequest, post: (r: WorkerResponse) => void): void {
  if (msg.type !== 'run') return;
  try {
    const output = runEngine(msg.request, (progress) => post({ type: 'progress', id: msg.id, progress }));
    post({ type: 'result', id: msg.id, output });
  } catch (e) {
    post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) });
  }
}
