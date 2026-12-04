# AFTERCUT

**Every cut leaves a future.**
*The Counterfactual Material Laboratory.* Built for AWS Kiroween 2026, Frankenstein category.

| | |
|---|---|
| Live application | _Pending: URL will be added at release._ |
| Demo video | _Pending: URL will be added at release._ |

---

## The problem

A small woodworking shop cuts rectangular parts from sheet stock. Cutting tools usually judge a plan by what it wastes today. But two plans that use the same number of sheets today can leave very differently shaped offcuts, and those shapes decide what the shop has to **buy for the next order**.

One plan leaves a 598×598 mm block. Another leaves a 418×1000 mm strip. Which is better depends on what the next order turns out to be.

AFTERCUT makes that hidden consequence visible. It compares guillotine cutting plans by the **modeled future material-purchase cost** their offcuts imply, given future orders and probabilities that **you** supply. It then reports the best plan **among the candidates it evaluated**.

## Original contribution and Frankenstein category fit

Future-aware cutting-stock optimisation is established research, and AFTERCUT does not claim to have invented it. Its contribution is an **interactive, transparent, independently verified counterfactual laboratory**. It stitches together parts that normally live apart:

| Stitched-together part | Comes from |
|---|---|
| Bounded guillotine plan search with kerf and rotation | Operations research / cutting stock |
| An independent verifier that rebuilds every layout from its cut records | Verification practice |
| Expected cost, regret, EVPI, CVaR, robust ranking, Pareto analysis | Decision science |
| Exact probability sweeps and break-even thresholds | Sensitivity analysis |
| Ghost Orders: future parts drawn translucently on today's offcuts | Interactive visualisation |
| Property-based testing against an exhaustive reference | Software testing |

## Implemented features

Everything listed here is implemented in this repository and runs entirely in the browser. There is no backend.

### Explore mode (default)

A presentation-first view of the same verified engine output:

- **"Same order. Different future."** The recommended plan and an alternative strategy are shown side by side at the same scale. Each is labelled with a strategy description taken from its verified geometry (largest offcut, rotation, first cut axis).
- **Probability slider** for the future scenarios, with a **break-even marker** read from the exact Decision Atlas.
- **Ghost Order preview:** choose a future order and see it placed on the offcut it would use, or on a new sheet it would force you to buy.
- **Cut replay:** step through cuts, or play them as an animation.
- **Modeled cost advantage** between the two strategies, in minor units, marked as "best among evaluated verified plans".

### Engineering Lab mode

The full instrument, in four views:

- **Compare:**
  - Plan A and Plan B side by side at the same 1:1 scale, with cut replay.
  - Ghost Orders drawn at the engine's verified absolute coordinates.
  - Editable scenarios.
  - An offcut inventory with a single-plan physical commit. Consumed stock is removed and produced offcuts are added with their source sheet and position.
- **Capability:** a capability map showing which future part sizes each plan's offcuts can produce (A-only, B-only, shared, unavailable).
- **Decisions:**
  - Decision Ledger: expected cost, expected and maximum regret, CVaR, conventional baseline and candidate-relative EVPI.
  - Decision Atlas: an exact rational probability sweep with breakpoints.
  - Boundary analysis, robust ranking over probability intervals, and a Pareto frontier.
  - A per-scenario regret table. Infeasible regret is shown as `n/a`, never as 0.
- **Verify:** the independent verifier's audit for each plan.

**Also included:**
- Two demo presets and an editable problem inspector.
- The session is saved to LocalStorage.
- Keyboard shortcuts:
  - `1`–`4` open the Lab views.
  - `Space` plays or pauses the replay.
  - `←` and `→` step through cuts.

### Engine (`src/core`)

- Integer model: lengths in mm, money in integer minor units, probabilities in integer basis points (10000 bp = 100%).
- Bounded, deterministic beam search over guillotine plans (horizontal-first and vertical-first), with kerf, rotation and quantities.
- Explicit search limits: beam width, child-state cap, time budget, maximum sheets and maximum part instances.
- Every run reports:
  - `status`: one of `ok`, `infeasible`, `search-limit` or `invalid-input`
  - `limitHit` and `limitsHit`
  - `truncated`
- Offcut inventory with collision-safe ids. Each offcut keeps its source sheet and absolute position.
- Placement of single-part future orders, including future kerf. The smallest fitting offcut is used first, otherwise a new sheet.
- Exact expected cost and candidate-relative regret. Ranking order: expected cost, then maximum regret, then kerf area, then larger largest offcut, then key, then plan id. Tied plans share a rank.
- Plan generation runs in a **Web Worker**, with progress reporting, cancellation and protection against stale responses.

### Planned, not implemented

- Multi-order seeded simulation.
- Multiple stock sizes.
- Best-match allocation of multi-part future orders (deferred test C2).
- A warning for purchased sheets that hold no parts (deferred test C8).

## Architecture

```
src/
  core/            Pure TypeScript engine: no React, no DOM
    generator.ts     bounded guillotine beam search
    guillotine.ts    cut-tree construction
    verifier.ts      independent verifier (does not import generator or guillotine)
    inventory.ts     remaining offcuts, future placement
    scenarios.ts     expected cost
    ranking.ts       regret and deterministic ranking
    pipeline.ts      runEngine → EngineOutput { generation, ranking, verification }
    worker/          Web Worker client, protocol and entry point
    tests/           unit, property, exhaustive-reference and audit tests
  decision/        Ledger, atlas, boundary, robust, capability, Pareto (built on core outputs)
  ui/              React components (Explore and Lab), SVG rendering, presets, storage, engine hook
.kiro/             Specs, steering and hook configuration
docs/BUGS.md       Defect and test-correction log
```

- **Stack:** React 19, strict TypeScript, Vite, Vitest, fast-check, SVG, CSS and LocalStorage. There is no backend, database, runtime AI service or external solver.
- **Separation of concerns:** the interface never recomputes geometry or money. It displays rectangles (in absolute mm) and amounts produced by the engine.
- **Worker:** `runEngineInWorker` runs plan generation with browser default limits. Starting a new run cancels the previous one, and late responses from cancelled runs are ignored.

## Local installation and execution

Requirements: Node.js 20.19+ or 22.12+ (developed with Node 24), and npm.

```bash
git clone https://github.com/YashRaj-IITM/AFTERCUT.git
cd AFTERCUT
npm ci
npm run dev          # http://localhost:5173
```

| Script | Purpose |
|---|---|
| `npm run dev` | Vite development server |
| `npm run test` | Full Vitest + fast-check suite (single run) |
| `npm run test:core` | Core engine tests only |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Type check, then production build into `dist/` |

## Production build and deployment

```bash
npm run build
npx vite preview     # serve dist/ locally
```

The build output is a static site in `dist/`. The engine Web Worker is emitted as its own module file. Any static host can serve it. The project is intended for Vercel, which detects the Vite preset (build command `npm run build`, output directory `dist`).

_Deployment status: pending. The live URL will be added at release._

## Reproducible mathematical fixtures

Both fixtures are asserted in `src/core/tests/fixtures.test.ts`. The engine contains no hard-coded fixture results; every value below is computed and verified. Costs are **illustrative** material-purchase prices in minor units.

### Fixture A: Panel orientation (one future order)

- Stock 1000×800 mm, cost 1500. One 600×400 part. Kerf 3 mm.
- Future order: 900×350 (rotation allowed) at 100% probability.

Both plans have **identical area accounting**: 240,000 mm² of parts, 4,200 mm² of kerf and 555,800 mm² of offcuts. Only the shape of the offcuts differs.

| Plan | Offcuts | Future 900×350 | Total purchase cost |
|---|---|---|---|
| Horizontal-first | 1000×397, 397×400 | fits the 1000×397 strip (+0) | **1,500** |
| Vertical-first | 397×800, 600×397 | does not fit, new sheet (+1,500) | **3,000** |

Same waste today, double the material purchase tomorrow.

### Fixture B: Square sheet, two scenarios (probability reversal)

- Stock 1000×1000 mm, cost 1000. Two 580×400 parts (rotation allowed). Kerf 2 mm.
- Scenario X: 550×550 at 75%. Scenario Y: 400×900 at 25%.

Both plans use one sheet today (cost 1000), but their **waste differs**: rotating a part costs 476 mm² more kerf.

| Plan | Offcuts | Kerf area | X (550×550) | Y (400×900) | Expected cost |
|---|---|---|---|---|---|
| Stack both parts | 418×1000, 580×196 | 4,320 mm² | new sheet (+1000) | fits (+0) | 1000 + 0.75 × 1000 = **1,750** |
| Rotate one part | 598×598, 400×418, 16×400 | 4,796 mm² | fits (+0) | new sheet (+1000) | 1000 + 0.25 × 1000 = **1,250** |

So the plan with slightly **more** waste today has the lower modeled expected cost.

- **EVPI** (relative to the evaluated candidates): 1,250 − 1,000 = **250**.
- **Break-even:** the two plans tie at X = Y = 50%.
- **Reversal:** with X = 25% and Y = 75%, the costs swap (stack 1,250, rotate 1,750) and the recommendation reverses.

## Built with Kiro

The repository contains the Kiro artifacts used during development.

- **Spec:** `.kiro/specs/aftercut-core-engine/`, made of `requirements.md`, `design.md` and `tasks.md`. Requirements R1–R8 cover:
  - integer units and the cut model
  - candidate generation and search limits
  - independent verification
  - offcut inventory and scenario economics
  - ranking and regret
  - the mandatory fixtures
- **Steering** (`.kiro/steering/`, all `inclusion: always`):
  - `product.md`: scope and objectives
  - `tech.md`: stack and architecture rules
  - `geometry.md`: units and cut conventions
  - `verification.md`: testing obligations
  - `claims.md`: honest scientific and financial claims
- **Hooks** (`.kiro/hooks/`):
  - `core-correctness-on-save.json`: on saving `src/core/*.ts` (`PostFileSave`), runs `npm run test:core`.
  - `full-checks-after-task.json`: after a spec task completes (`PostTaskExec`), runs `npm run test && npm run build`.

**Hook status:** both hooks are configured, and their commands have been run and tested manually. **Automatic triggering of these hooks inside Kiro has not been verified.** The test and build results in this README come from running the commands directly.

## Verification and testing

- **Independent verifier.** `verifyPlan` rebuilds every layout from its cut records alone. It checks:
  - bounds and disjointness
  - kerf
  - exact part quantities and rotation permissions
  - single use of inventory
  - the exact area identity *parts + kerf + offcuts = sheet area*

  Every plan the interface shows or ranks has passed it. The verifier does not import the generator.
- **Property-based testing (fast-check).** Invariants checked:
  - area conservation, disjointness, bounds, quantities and rotation (P1–P5)
  - determinism (P6)
  - regret (P10) and independence from candidate order (P11)
  - scenario validation (P12)
  - rejection of corrupted plans (P13)
  - decision-layer properties for the atlas, ledger, robust ranking, capability map and Pareto analysis
- **Exhaustive reference.** Small instances are cross-checked against an independent exhaustive solver (`src/core/tests/reference.ts`).
- **Regression tests:**
  - audit counterexamples (`src/core/tests/audit.test.ts`), including property-test seed 1461109444, documented in [`docs/BUGS.md`](docs/BUGS.md)
  - Ghost Order identifier and geometry checks
  - physical inventory conservation
  - worker cancellation and handling of stale responses
  - agreement between the core ranking and the ledger tie-break
  - server-side render audits of every view
- **Verified baseline** (commit `b5b947b`): **205 tests passed, 0 failed, 2 deferred (`it.todo`)**, across 14 test files. `npm run build` succeeds. The earlier checkpoint `8d65e42` (201 passing) is preserved in history.

## Candidate-relative optimality and financial assumptions

**Modeled outcomes are not real-world savings.** Every cost, "advantage" and "saving" shown by AFTERCUT is a **modeled material-purchase outcome**. It is computed from the stock price, the plans and the scenario probabilities you enter. It is not a measured saving for any shop or customer, and **no real-world savings are claimed.**

- **"Best" means best among evaluated candidates.** The search is bounded, does not list every arrangement, and reports when a limit cut it short. Regret and EVPI are relative to the evaluated set.
- **Probabilities are user inputs.** AFTERCUT does not forecast demand.
- **Cost model:** only material purchases count. Labour, machine time, storage, disposal and the resale value of leftovers are excluded.
- **Scenario model:** each future scenario is a single part, and scenarios are mutually exclusive. Probability that no scenario claims means "no further order", which costs only today's purchase.
- **Geometry model:** rectangular parts, guillotine cuts, one stock size, kerf and rotation. Grain direction, edge banding and non-rectangular nesting are not modeled.
- **Fixture prices are illustrative.**

## Known limitations

- Future orders use a simple rule (smallest fitting offcut first). The offcuts left after cutting a future part are not offered again.
- One stock size per problem. There is no multi-order seeded simulation.
- Decision analysis, and re-ranking after a scenario edit, run on the main thread. Only plan generation runs in the worker.
- With a time budget set, search results can depend on machine speed. Leave it unset for exact reproducibility.
- The inventory preview lists a plan's offcuts next to the whole current inventory, without removing the pieces that plan would consume. The actual commit is correct.
- LocalStorage persistence is implemented but not covered by an automated test.

### Deferred tests

Both are in `src/core/tests/audit.test.ts` and were explicitly ruled out of scope for Phase 2A. They are reported as deferred, not as passing.

1. `C2: optimal (matching) allocation of multi-part futures to offcuts`: multi-part future orders currently use the simple rule above.
2. `C8: warn on purchased sheets that hold no parts`: no warning is shown yet.

## Credits and acknowledgments

AFTERCUT was built for **AWS Kiroween 2026** with three AI development tools, under human direction:

- **Kiro**: the spec (`.kiro/specs/`), steering rules (`.kiro/steering/`), hook configuration (`.kiro/hooks/`) and the core engine development those artifacts guided.
- **Antigravity**: the frontend, including the industrial visual design and the presentation-first Explore experience.
- **Claude Code**: final release integration and documentation, including:
  - the Ghost Order identifier fix
  - connecting the Web Worker
  - physical inventory conservation
  - aligning the ranking tie-break between the core and decision modules
  - the related regression tests

Open-source foundations: React, TypeScript, Vite, Vitest and fast-check.

Thanks to the cutting-stock and decision-analysis research community, whose established work this laboratory makes interactive.

## License

_License pending. No license has been chosen yet. Until one is added, all rights are reserved by the authors._
