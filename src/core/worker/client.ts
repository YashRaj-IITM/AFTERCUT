import type { GenerationProgress } from '../generator';
import { BROWSER_DEFAULT_OPTIONS, runEngine, type EngineOutput, type EngineRequest } from '../pipeline';
import type { WorkerRequest, WorkerResponse } from './protocol';

export interface EngineJob {
  promise: Promise<EngineOutput>;
  /** Terminates the worker; the promise rejects with Error("cancelled"). */
  cancel: () => void;
}

/**
 * Runs the engine in a Web Worker so the UI thread never blocks. Falls back to the main thread
 * when Workers are unavailable. Browser default limits are applied unless the caller overrides them.
 */
export function runEngineInWorker(request: EngineRequest, onProgress?: (p: GenerationProgress) => void): EngineJob {
  const req: EngineRequest = { ...request, options: { ...BROWSER_DEFAULT_OPTIONS, ...request.options } };
  if (typeof Worker === 'undefined') {
    return { promise: Promise.resolve().then(() => runEngine(req, onProgress)), cancel: () => undefined };
  }
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  let reject!: (e: Error) => void;
  const promise = new Promise<EngineOutput>((res, rej) => {
    reject = rej;
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.progress);
      else if (m.type === 'result') {
        worker.terminate();
        res(m.output);
      } else {
        worker.terminate();
        rej(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      rej(new Error(e.message || 'Worker failed'));
    };
  });
  const msg: WorkerRequest = { type: 'run', id: 1, request: req };
  worker.postMessage(msg);
  return {
    promise,
    cancel: () => {
      worker.terminate();
      reject(new Error('cancelled'));
    },
  };
}
