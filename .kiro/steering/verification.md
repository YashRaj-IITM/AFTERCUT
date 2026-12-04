---
inclusion: always
---
# Verification and testing

- Every plan shown or ranked must pass `verifyPlan`. The verifier reconstructs geometry from cut records.
- Mandatory fixtures A and B are tests. Product code never contains their expected values.
- Use fast-check for invariants: area conservation, disjointness, determinism, quantity, rotation, no double use, arithmetic, regret.
- Compare small instances with the independent exhaustive reference in `src/core/tests/reference.ts`.
- If a property test finds a real defect, keep the counterexample as a regression test and record it in `docs/BUGS.md`. Never label a deliberate mutation as a discovered bug.
- Report search outcomes by `status` and `limitHit`. "Infeasible" means geometry forbids it; "search-limit" means the search stopped early.
- Audit counterexamples live in `src/core/tests/audit.test.ts` as assertions.
- Run `npm run test` and `npm run build` before declaring a task complete.
