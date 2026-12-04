---
inclusion: always
---
# Technology and architecture

- Stack: React, strict TypeScript, Vite, Vitest, fast-check, SVG, CSS, LocalStorage (later).
- No backend, Docker, database, runtime AI API, HiGHS, or WASM solver. Add no dependency without a stated need.
- Pure computation lives in `src/core` and must not import React, DOM or browser APIs.
- UI code never recomputes geometry or money. It displays engine output.
- `src/core/verifier.ts` must not import `guillotine.ts` or `generator.ts`.
- Scripts: `npm run test` (single run), `npm run test:core`, `npm run build`.
