# Tasks: AFTERCUT Core Engine (Phase 1)

- [x] 1. Scaffold Vite + React + TypeScript (strict) + Vitest + fast-check
- [x] 2. Core types and geometry (R1, R2)
- [x] 3. Independent verifier (R4)
  - [x] 3.1 Input validation
  - [x] 3.2 Tree reconstruction, bounds, overlap, area conservation, quantities
  - [x] 3.3 Rejection tests with deliberately malformed plans
- [x] 4. Isolation tree builder and generator (R3)
  - [x] 4.1 Beam search with canonical dedupe and diversity selection
  - [x] 4.2 Determinism and property tests
  - [x] 4.3 Exhaustive reference comparison on tiny grids
- [x] 5. Inventory and future placement (R5)
- [x] 6. Scenario evaluation (R6)
- [x] 7. Regret and ranking (R7)
- [x] 8. Mandatory fixtures A and B (R8)
- [x] 9. Minimal diagnostic UI running the real engine
- [x] 10. Run full tests and build; write the phase report

## Phase 2A: core engine corrections

- [x] 11. Collision-safe offcut ids with provenance (R5.4)
- [x] 12. Search status and limit reporting (R3A.1-3A.2)
- [x] 13. Per-candidate infeasibility and reasons (R6.4)
- [x] 14. Preserve irreplaceable inventory (R3A.4)
- [x] 15. Maximum-regret tie-break (R7.2)
- [x] 16. Safe-integer bounds and collision-safe keys (R3A.6-3A.7)
- [x] 17. Absolute placement geometry (R5.5)
- [x] 18. Worker protocol, pipeline, bounded search (R3A.3, R3A.5)
- [x] 19. Audit counterexample regression tests (`audit.test.ts`)
- [ ] 20. Matching-based multi-part allocation (deferred, `it.todo`)
- [ ] 21. Warning for purchased sheets with no parts (deferred, `it.todo`)

## Deferred to later phases

- [ ] Multi-order seeded simulation with matched random futures
- [x] Polished SVG interface with Ghost Orders overlay (`src/ui/components/PlanCanvas.tsx`, `src/ui/ghostTarget.ts`; tested in `src/ui/ghostTarget.test.ts`, `src/ui/renderAudit.test.ts`)
- [ ] LocalStorage persistence (implemented in `src/ui/storage.ts`; not yet covered by an automated test)
- [ ] Multiple stock sizes
