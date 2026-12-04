# AFTERCUT

**Every cut leaves a future.** The Counterfactual Material Laboratory (AWS Kiroween 2026, Frankenstein category).

AFTERCUT compares guillotine cutting plans by the future purchase cost implied by the offcuts they leave, then reports the best plan among the candidates it evaluated.

## Status

Implemented (Phase 1, core engine):
- Integer-mm / integer-minor-unit model, kerf, rotation, quantities.
- Bounded deterministic beam search over guillotine placements (horizontal-first and vertical-first).
- Independent verifier that rebuilds geometry from cut records.
- Offcut inventory, future-part placement including future kerf, single-use offcut allocation.
- Single-part mutually exclusive future scenarios, expected cost (exact, integer basis points), candidate-relative regret, deterministic ranking with explicit ties.
- Minimal diagnostic page.

Planned, not implemented: Ghost Orders interface, SVG layouts, LocalStorage, multi-order seeded simulation, multiple stock sizes.

## Limits

Not a globally optimal industrial nesting solver. The search does not enumerate every arrangement and reports truncation. Fixture costs are illustrative. Future-aware cutting-stock optimisation is established research; this project's contribution is an interactive, verified, transparent decision tool.

## Commands

```
npm install
npm run test        # Vitest + fast-check, single run
npm run test:core
npm run build       # tsc --noEmit + vite build
npm run dev
```

Kiro artifacts: `.kiro/specs/aftercut-core-engine/`, `.kiro/steering/`, `.kiro/hooks/`.
