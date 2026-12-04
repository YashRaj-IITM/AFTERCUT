# Design: AFTERCUT Core Engine (Phase 1)

## Architecture

Pure TypeScript in `src/core`, with no DOM or React imports. The UI in `src/` only calls it.

| Module | Role |
| --- | --- |
| `types.ts` | Data types: problem, cut tree, plan, scenario, results |
| `geometry.ts` | Rectangle helpers and the shared axis-fit rule |
| `guillotine.ts` | Builds cut trees that isolate one part in a region (used by generator and future placement) |
| `verifier.ts` | Independent validation and reconstruction. Imports only types |
| `generator.ts` | Bounded beam search over guillotine placements |
| `inventory.ts` | Remaining offcuts, future part placement, single-use allocation |
| `scenarios.ts` | Probability validation and expected-cost evaluation |
| `ranking.ts` | Regret, deterministic ranking, ties |
| `fixtures.ts` | Mandatory fixtures as data and hand-built plans |

## Cut tree

`CutOp { axis, at, first, second }`. A vertical cut at `at` splits a region of width `w` into `first` of width `at`, a kerf strip of width `k`, and `second` of width `w - at - k`. Horizontal cuts split height. Leaves are `part` (declared placed width and height) or `offcut`. Geometry is not stored in nodes. The verifier derives it by walking the tree.

## Generator

Level-by-level beam search. A state holds sheet layouts with free leaves and remaining counts per part type.

1. Expand: for each part type with remaining quantity, each permitted orientation, each free leaf that fits under the axis-fit rule, and each of horizontal-first and vertical-first isolation, replace the free leaf by an isolation subtree.
2. If no free leaf accepts the part type, open a new sheet (inventory offcuts are free leaves from the start).
3. Deduplicate by canonical key: sorted part placements and offcut rectangles per layout, sorted across layouts.
4. If a level exceeds the beam width, bucket states by largest-offcut shape signature and take round-robin from buckets in signature order. Area is never the selection criterion. The result records `truncated`.

Known coverage limit: parts are always placed at a free-leaf corner by two full-width cuts. The test suite compares the generator with an independent exhaustive reference on tiny grids.

## Axis-fit rule

A part of size `p` fits along a region dimension `d` iff `d == p` or `d - p >= kerf + 1`.

## Future placement

For each remaining offcut (smallest area first, id as tie-break), try each permitted orientation and cut order, build an isolation tree, wrap it as a one-sheet plan and run the verifier. First verified placement wins. Otherwise, repeat on a new sheet. Otherwise, infeasible.

## Economics

`todayCost = newSheets * stock.costMinor`.
`expectedScaled = todayCost*10000 + sum(bp_i * additional_i)`.
Expected cost in minor units is `expectedScaled / 10000`.
Regret for candidate c in scenario s is `total_c(s) - min_c' total_c'(s)`.

## Phase 2A changes

- `limits.ts`: bounds that keep scaled arithmetic in the safe-integer range.
- Generator: cached per-layout keys, free leaves collected once per state, child cap per level, optional time budget, progress callback, `status` and `limitHit`, irreplaceable-inventory branch.
- `remainingOffcuts(problem, verified, namespace)` issues unique ids and keeps provenance. `FuturePlacement` carries `sheetId`, `region` and `partRect` in absolute mm.
- Ranking excludes infeasible candidates one by one (`excluded[]`) and breaks ties on maximum regret.
- `pipeline.ts` (`runEngine`) is the stable frontend contract: `{ generation, ranking, verification }`, plain data only. `worker/` wraps it for the browser: `runEngineInWorker(request, onProgress)` returns `{ promise, cancel }`.
- Not done (deferred): matching-based multi-part allocation, shape-diversity refinement, empty purchased sheet warning.

## Correctness properties

Property-based tests (fast-check) validate these. Each maps to requirements.

- **P1 Area conservation.** For any generated plan, part + kerf + remaining area equals total area. (R4.2)
- **P2 Disjointness and bounds.** Reconstructed rectangles are pairwise disjoint and inside the sheet. (R4.2)
- **P3 Verifier acceptance.** Every generated plan verifies. (R3, R4)
- **P4 Quantity.** Placed part counts equal requested quantities. (R4.2)
- **P5 Rotation.** Parts with `canRotate=false` never appear rotated. (R4.2)
- **P6 Determinism.** Two runs on the same input are deeply equal. (R3.5)
- **P7 No double use.** An inventory offcut is consumed at most once. (R5.3)
- **P8 Future-fit soundness.** A reported future placement always verifies. (R5.2)
- **P9 Expected-cost arithmetic.** Expected scaled cost equals the independent re-sum. (R6.5)
- **P10 Regret.** Regret is non-negative and each scenario has a zero-regret candidate. (R7.1)
- **P11 Tie determinism.** Permuting candidate input order does not change ranking. (R7)
- **P12 Probability validation.** Invalid probabilities are always rejected. (R6.1)
- **P13 Mutation rejection.** Corrupting a valid plan's cut positions or dimensions is rejected or yields a different verified geometry, never a silent pass of an inconsistent plan. (R4)
- **P14 Reference agreement.** On tiny grids, every generator offcut multiset exists in the exhaustive reference, and future-fit feasibility agrees. (R3)
