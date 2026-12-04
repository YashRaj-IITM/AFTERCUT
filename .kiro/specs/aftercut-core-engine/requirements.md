# Requirements: AFTERCUT Core Engine (Phase 1)

## Introduction

AFTERCUT compares guillotine cutting plans by the future economic value of the offcuts they leave. Phase 1 delivers the pure computational core: plan generation, independent verification, offcut inventory, future-scenario evaluation and deterministic ranking. It has no persistence and no polished UI.

## Glossary

- **Plan**: a set of sheet layouts, each holding a guillotine cut tree.
- **Cut tree**: binary tree whose internal nodes are full-width guillotine cuts and whose leaves are parts or offcuts.
- **Offcut**: a leaf rectangle that holds no part and remains available as material.
- **Kerf**: width in mm removed by each cut.
- **Scenario**: a mutually exclusive future order containing one rectangular part and a probability in basis points.
- **Verifier**: the module that validates plans without using generator code.

## Requirements

### R1: Integer units
**User story:** As a workshop owner, I want exact dimensions and money, so that results are not distorted by floating-point error.

1. THE Engine SHALL represent lengths in integer millimetres and money in integer minor currency units.
2. THE Engine SHALL represent probabilities as integer basis points (1 bp = 0.01%).
3. WHEN an input dimension, quantity, kerf, cost or probability is non-integer, negative where not allowed, or non-finite, THE Verifier SHALL reject it with a reason naming the field.

### R2: Cut model
1. WHEN a cut is applied to a region, THE Engine SHALL produce a first region, a kerf strip of width equal to the kerf, and a second region, all within the original region.
2. THE Engine SHALL require both resulting regions to have positive integer dimensions.
3. WHEN a part already occupies the full available dimension along an axis, THE Engine SHALL NOT require a cut along that axis.
4. WHEN a region exceeds a part by at least 1 mm but by no more than the kerf along an axis, THE Engine SHALL treat the part as not placeable by a cut along that axis (conservative model).

### R3: Candidate generation
1. THE Generator SHALL enumerate placements of ordered parts with all permitted rotations and both horizontal-first and vertical-first isolation.
2. THE Generator SHALL NOT prune candidates by current waste area alone.
3. THE Generator SHALL deduplicate candidates by a canonical key built from part placements and offcut rectangles.
4. WHEN the beam width truncates a search level, THE Generator SHALL report that the search was truncated and SHALL select survivors by shape diversity.
5. THE Generator SHALL be deterministic: identical inputs SHALL produce identical outputs in identical order.
6. IF a part cannot be placed on an empty sheet, THEN THE Generator SHALL return no candidates and a reason.
7. THE Generator SHALL NOT claim to discover every possible arrangement.

### R3A: Search limits, bounded execution (Phase 2A)
1. THE Generator SHALL return a status of ok, infeasible, search-limit or invalid-input, and SHALL name the first reached limit (maxSheets, beam, children, time, maxPartInstances) in `limitHit`.
2. WHEN no candidate is found because a limit stopped the search, THE Generator SHALL report search-limit, NOT infeasible.
3. THE Generator SHALL cap child states per level deterministically, and MAY apply an optional time budget that narrows the beam.
4. WHEN an untouched inventory offcut cannot be replaced by a new stock sheet, THE Generator SHALL also produce plans that leave it unused.
5. THE Engine SHALL run in a Web Worker for browser use through a plain-data request and response protocol.
6. THE Engine SHALL bound dimensions to [1, 100000] mm, costs to [0, 1e9] minor units and quantities to [1, 1000], and SHALL reject a scaled expected cost that is not a safe integer.
7. THE Generator SHALL build canonical keys from JSON-encoded identifiers so that ids containing delimiters cannot collide.

### R4: Independent verification
1. THE Verifier SHALL reconstruct all regions, parts, offcuts and kerf strips from the cut records instead of trusting stored totals.
2. THE Verifier SHALL check stock bounds, positive dimensions, legal cut positions, rotation permissions, non-overlap, exact area conservation and exact part quantities.
3. THE Verifier SHALL reject a plan that uses the same inventory offcut twice.
4. THE Verifier SHALL return machine-readable issue codes and human-readable messages.
5. THE Verifier SHALL NOT import generator or guillotine-construction code.

### R5: Offcut inventory and future feasibility
1. THE Engine SHALL list remaining offcuts after a plan, including unused inventory offcuts.
2. WHEN a future part is placed, THE Engine SHALL build an explicit cut tree for it and confirm it with the Verifier, including future kerf.
3. THE Engine SHALL consume each offcut at most once across a sequence of future parts.
4. THE Engine SHALL give produced offcuts ids `${namespace}:${sheetId}/o${n}` that are unique among themselves and against the input inventory, and SHALL keep each offcut's source sheet id and absolute coordinates.
5. THE Engine SHALL report, for each feasible future placement, the source sheet id, the hosting region and the absolute part rectangle.
6. THE Verifier SHALL accept only sheet ids made of letters, digits, `_`, `.` and `-`.

### R6: Scenario economics
1. THE Engine SHALL validate that each probability is an integer in [0, 10000], that the sum is at most 10000, and that scenario ids are unique.
2. THE Engine SHALL treat a probability mass below 10000 as "no further order" with zero future cost.
3. THE Engine SHALL compute today's cost as new sheets used times stock cost, and each scenario's additional cost as 0 when an existing offcut fits or the stock cost when a new sheet is needed.
4. IF a positive-probability scenario cannot be placed for a candidate, THEN THE Engine SHALL report it as infeasible for that candidate, SHALL NOT report an expected cost for it, and SHALL exclude only that candidate from ranking, stating whether the cause is stock (no new sheet can host it) or the plan (material left by this plan).
5. THE Engine SHALL compute expected cost exactly as an integer scaled by 10000.

### R7: Ranking and regret
1. THE Engine SHALL compute per-scenario regret relative to the best evaluated candidate in that scenario (null when infeasible), and expected and maximum regret per candidate. Expected regret is for display only, because it differs from expected cost by a constant.
2. THE Engine SHALL rank by expected cost, then maximum regret, then kerf area, then larger largest-offcut area, then canonical key.
3. THE Engine SHALL report tied candidates explicitly.
4. THE Engine SHALL describe results as "best among evaluated candidates" and SHALL NOT claim global optimality.

### R8: Mandatory fixtures
1. Fixture A (1000×800, part 600×400, kerf 3, future 900×350, stock 1500) SHALL yield the specified offcuts, areas and costs 1500 and 3000.
2. Fixture B (1000×1000, two 580×400, kerf 2) SHALL yield the specified plans, areas, feasibility results, expected costs 1750 and 1250, and reversed preference under reversed probabilities.
3. Fixtures SHALL exist only as tests and fixture data; the engine SHALL NOT contain hardcoded fixture results.
