---
inclusion: always
---
# Technology and architecture

- Stack: React, strict TypeScript, Vite, Vitest, fast-check, SVG, CSS, LocalStorage (later).
- No backend, Docker, database, runtime AI API, HiGHS, or WASM solver. Add no dependency without a stated need.
- Pure computation lives in `src/core` and must not import React, DOM or browser APIs.
- UI code never recomputes geometry or money. It displays engine output.
- `src/core/verifier.ts` must not import `guillotine.ts` or `generator.ts`.
- Frontend contract: call `runEngineInWorker` (browser) or `runEngine` (tests) from `src/core`. Both return `EngineOutput` (`generation`, `ranking`, `verification`). The UI reads absolute-mm rectangles from `verification` and placements; it never recomputes geometry.
- Heavy search runs in the Web Worker (`src/core/worker`), never on the UI thread.
- Scripts: `npm run test` (single run), `npm run test:core`, `npm run build`.
