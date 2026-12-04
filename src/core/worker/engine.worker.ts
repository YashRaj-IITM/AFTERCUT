import { handleWorkerMessage, type WorkerRequest, type WorkerResponse } from './protocol';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (r: WorkerResponse) => void;
};

ctx.onmessage = (e) => handleWorkerMessage(e.data, (r) => ctx.postMessage(r));
