# Defect log

## Genuine defects discovered by tests

None in Phase 1. All property tests and the exhaustive-reference comparison passed against the engine as written.

## Test-side corrections (not engine defects)

- The single-sheet exhaustive reference initially disagreed with the generator on a three-part case. Cause: ten of 17 generated candidates legitimately used two sheets, which the single-sheet reference does not model. The comparison now filters to single-sheet plans. The engine was unchanged.
- One hand-written expectation was wrong (expected 1500, correct value 1300 = 1000 + 30% x 1000). The scaled-integer assertion beside it had already passed. The test was corrected.

## Deliberate mutation (not a discovered bug)

To check test sensitivity, the second-region size in `guillotine.ts` was temporarily changed to ignore kerf. The suite failed as intended. The change was reverted.
