# `src/decision` — integration guide

Pure TypeScript decision analysis built on `src/core`. No React, no DOM, no new dependencies.
Every cost, offcut and fit comes from the core engine (`evaluateCandidate`, `verifyPlan`,
`remainingOffcuts`, `placePartInRegion`, `findFuturePlacement`). This layer only aggregates
those numbers exactly. The UI should display these results and must not recompute them.

```ts
import { buildDecisionLedger, compareCapabilities, buildDecisionAtlas, pairSweepPath,
         buildRobustRanking, nearestRecommendationBoundary, analyzePareto } from './decision';
```

## Conventions

- **Units.** Money is in integer minor units. Probability is in integer basis points (bp, 10000 = 100%). Lengths are in integer mm.
- **`…Scaled` fields** are `bp × minor units`: divide by 10000 to get minor units. They are exact integers, so compare these, not the floats.
- **`Rational`** is `{ num, den, value }`. `num/den` is exact and reduced. `value` is a float for display only.
- **Residual.** Probability mass the scenarios leave unassigned is the outcome `'none'` (`NO_ORDER_OUTCOME_ID`). In that outcome the plan costs only today's purchase.
- **Results** use `DecisionResult<T> = { ok: true; value: T } | { ok: false; issues: VerificationIssue[] }`.
- **Candidates** are `{ plan: CutPlan; key: string }[]`, the same shape as `generatePlans(...).candidates` and the input to `rankCandidates`.
- **Wording.** Every "best" or "optimal" here means *best among evaluated candidates* (see `.kiro/steering/claims.md`). The regret and EVPI figures are relative to that candidate set.
- **Infeasibility.** A scenario with positive probability that some plan cannot produce returns `SCENARIO_INFEASIBLE` for the whole analysis. `rankCandidates` instead excludes such candidates individually (`excluded[]`) and aborts only when none remain. The frontend reconciles the two by passing the decision layer exactly the candidates `rankCandidates` ranked. (In the current single-part model a future placement always falls back to new stock, so infeasibility is plan-independent and the two behaviours coincide; the reconciliation keeps them consistent if that changes.)

---

## 1. Decision Ledger

```ts
buildDecisionLedger(problem: CutProblem, candidates: DecisionCandidate[], scenarios: FutureScenario[],
                    options?: { cvarAlphaBp?: number /* default 9000 */; baseline?: BaselineChoice })
  : DecisionResult<DecisionLedger>
ledgerFromMatrix(matrix: DecisionMatrix, options?: LedgerOptions): DecisionResult<DecisionLedger>
conditionalValueAtRisk(dist: { id: string; bp: number; costMinor: number }[], alphaBp = 9000): CvarResult
type BaselineChoice = { kind: 'conventional' } | { kind: 'plan'; planId: string };
```

`DecisionLedger`:

| field | meaning |
|---|---|
| `entries[]` | One per candidate, in the core ranking order (expected cost, maximum regret, kerf, larger offcut, key, id). `rank` is a competition rank, so ties share it. |
| `entries[].expectedTotalCostScaled / Minor` | Equals the engine's `expectedCostScaled`. |
| `entries[].expectedFutureCostScaled / Minor` | Σ bp × future purchase. Total = today × 10000 + future. |
| `entries[].advantageOverBaselineScaled` | Baseline expected cost minus this one's. Positive means cheaper than the baseline. |
| `entries[].expectedRegretScaled`, `maxRegretMinor`, `maxRegretOutcomeIds` | Regret against the cheapest evaluated candidate in each outcome. Max regret counts only outcomes with positive probability. |
| `entries[].cvar` | Upper-tail CVaR at `alphaBp`. CVaR90 is the mean cost of the worst 10% of probability mass, with the boundary atom split. `numeratorScaled / tailBp` gives exact minor units, and `tail[]` lists the composition. |
| `entries[].outcomes[]` | Per-outcome total, future and regret, plus `source` (`existing-offcut` \| `new-stock` \| `no-order` \| `infeasible`) and the `offcutId` used. |
| `recommendedPlanIds` | Every candidate tied at the minimum expected cost. |
| `baseline` | The conventional baseline: least purchase today, then least kerf area. These candidates form `conventionalGroupPlanIds`, because a future-blind optimiser cannot tell them apart. One is picked deterministically. `conventionalAdvantageRangeScaled` reports the recommendation's advantage against both the best and the worst member of the group, so the headline figure does not depend on the tie-break. |
| `evpi` | Candidate-relative EVPI = best expected cost − Σ bp × min-cost per outcome. `perfectInformationChoices` says which plan you would choose if you knew the outcome. |
| `minimaxRegretPlanIds`, `minCvarPlanIds` | Tie groups for the alternative decision rules. |

```ts
const r = buildDecisionLedger(fixtureBProblem, gen.candidates, [fixtureBScenarioX(7500), fixtureBScenarioY(2500)]);
if (r.ok) {
  const top = r.value.entries[0];
  top.expectedTotalCostMinor;          // 1250 (hand-built Fixture B plans)
  top.cvar.valueMinor;                 // 2000
  r.value.evpi.evpiMinor;              // 250
  r.value.baseline.recommendedAdvantageMinor; // 500 vs Plan A (least kerf)
}
```

## 2. Material Capability Map

Feasible future single-part dimensions under the core rule (`axisFits`). Along a region dimension `d` with kerf `k`, a part size `p` fits when `p ∈ [1, d−k−1] ∪ {d}`. With kerf 0 that is the single interval `[1, d]`. A rotatable part also accepts the transpose. The engine's `placePartInRegion` checks the same rule, and the tests compare against it by brute force.

```ts
axisFeasibleIntervals(d: number, kerf: number): Array<[number, number]>
buildPlanCapability(problem, plan, options?: CapabilityOptions): DecisionResult<PlanCapability>
offcutCapabilityMap(planId, offcuts: OffcutRecord[], stock, kerf, options?): PlanCapability
compareCapabilities(problem, planA, planB, options?): DecisionResult<CapabilityComparison>
compareOffcutSets(idA, offcutsA, idB, offcutsB, stock, kerf, options?): CapabilityComparison
classifyDimension<T extends DimRect>(cells: T[], width, height): T | null
fittingOffcuts(offcuts, part: FuturePart, stock, kerf): FittingOffcut[]   // engine order; enginePick flags the one consumed
interface CapabilityOptions { canRotate?: boolean /* default true */; domain?: { maxWidth: number; maxHeight: number } }
```

- **Cells.** `cells` is a disjoint tiling of the domain `[1..maxWidth] × [1..maxHeight]` built by exact coordinate compression, so no dimension is counted twice. Each cell is an inclusive integer box `{w0,w1,h0,h1}` with `count` lattice dimensions.
- **Comparison categories.** In a comparison, every cell has a `category`: `'a-only' | 'b-only' | 'shared' | 'unavailable'`. It also carries `offcutIdsA/B`, which are the fitting offcuts for a tooltip, and `newSheetFeasible`. `counts` sums exactly to `maxWidth × maxHeight`.
- **SVG.** Each cell has `svg: {x, y, width, height}`, and the map has `svg.viewBox = "0 0 maxWidth maxHeight"`. Dimension `(w, h)` maps to the unit square `[w−1, w] × [h−1, h]`, with y pointing down. To draw y upward, wrap the shapes in `transform="scale(1,-1) translate(0,-maxHeight)"`.
- **Default domain.** It covers the stock and every offcut, and is square when `canRotate` is set.

```tsx
const c = compareCapabilities(problem, planA, planB);
if (c.ok) <svg viewBox={c.value.svg.viewBox}>{c.value.cells.map((x, i) =>
  <rect key={i} {...x.svg} className={`cap-${x.category}`} />)}</svg>;
classifyDimension(c.value.cells, 550, 550)?.category; // 'b-only' for Fixture B
```

## 3. Decision Atlas

The scenario probabilities move linearly along a path from `from` (t = 0) to `to` (t = 1). Because expectation is linear, each candidate's expected cost is an exact line `intercept + slope·t`. The lower envelope is computed in BigInt rationals.

```ts
pairSweepPath(scenarios, idA, idB): DecisionResult<{ path: ProbabilityPath; current: Rational }>   // A: 0→M, B: M→0
scenarioSweepPath(scenarios, id): DecisionResult<{ path; current }>                                // id: 0→unassigned mass
buildDecisionAtlas(problem, candidates, scenarios, path: ProbabilityPath, current?: {num, den}): DecisionResult<DecisionAtlas>
atlasFromMatrix(matrix, path, current?)
lowerEnvelope(lines: EnvelopeLine[]): EnvelopeResult         // pure, BigInt
lineCrossing(a, b): Q | null
interface ProbabilityPath { from: Record<string, number>; to: Record<string, number>; label?: string } // scenarios not named keep their own bp
```

`DecisionAtlas`:
- `lines[]` groups candidates with identical lines into `planIds`. Each group has `interceptScaled`, `slopeScaled`, `costAtStartMinor`, `costAtEndMinor`, and a `status` of `'interval-optimal' | 'point-optimal' | 'never-optimal'`. A point-optimal line touches the envelope only at a breakpoint or at an endpoint.
- `intervals[]` are closed intervals `{from, to, optimalPlanIds}`. Every endpoint is an `AtlasPoint` holding `t`, `probabilitiesBp` (with `none`) and the envelope `expectedCostMinor`.
- `breakpoints[]` are the thresholds where the recommendation changes. Each gives `tiedPlanIds`, `leftPlanIds` and `rightPlanIds`.
- `breakEvens[]` lists the pairwise crossings in [0, 1] between lines that are optimal somewhere.
- `dominatedPlanIds` lists the candidates that are never optimal anywhere on the path.
- `current` is present only when `current` is passed. It holds `{ point, optimalPlanIds, nearestBoundaries[] }`. Each boundary has a `direction` (`left`/`right`/`at`), an exact `distance` in t, and `deltaBp`, the change to each scenario's probability needed to reach it. Two boundaries are returned when they are equidistant.

```ts
const p = pairSweepPath(scenarios, 'X', 'Y');
if (p.ok) {
  const a = buildDecisionAtlas(problem, candidates, scenarios, p.value.path, p.value.current);
  // Fixture B hand-built: breakpoints[0].probabilitiesBp = {X:5000, Y:5000, none:0};
  // current.nearestBoundaries[0].deltaBp = {X:-2500, Y:2500}
}
```

## 4. Robust ranking and the nearest boundary in the full simplex

```ts
buildRobustRanking(problem, candidates, scenarios, intervals: ProbabilityInterval[]): DecisionResult<RobustRanking>
robustFromMatrix(matrix, intervals)
interface ProbabilityInterval { scenarioId: string; minBp: number; maxBp: number } // scenarios not listed stay at their bp
nearestRecommendationBoundary(problem, candidates, scenarios): DecisionResult<BoundaryAnalysis>
boundaryFromMatrix(matrix)
maximizeOverBox(box, w, wNone)  // exact LP over the box ∩ {Σp ≤ 10000}
```

- **Probability box.** Each scenario lies in `[minBp, maxBp]`, and the residual `none` takes the rest (≥ 0).
- **Ranking.** Candidates are ranked by the worst-case expected cost over the box (Γ-minimax), then by the best case.
- **Exactness.** Both bounds come from an exact greedy fractional knapsack, which is the exact LP optimum. `worstCaseProbabilitiesBp` gives the distribution that produces the worst case.
- **Robust dominance.** `robustlyDominatedBy` lists candidate `i` when `max(E_i − E_j) ≤ 0` over the whole box and `min(E_i − E_j) < 0`. `robustlyUndominatedPlanIds` is everyone else.
- **Nearest boundary.** `nearestRecommendationBoundary` returns the smallest total-variation shift of probability mass, in bp, that makes some competitor tie the recommendation. It is exact and rational.
  - `moves[]` describes the shift as `{fromOutcomeId, toOutcomeId, bp}` and can include the `none` outcome.
  - `probabilitiesBp` is the boundary point.
  - `nearest` is `null` when no competitor can ever tie, whatever the probabilities.

## 5. Pareto analysis

```ts
analyzePareto(ledger: DecisionLedger, objectives?: ParetoObjective[]): ParetoAnalysis
type ParetoObjective = 'expectedCost' | 'todayCost' | 'expectedFutureCost' | 'cvar' | 'maxRegret' | 'kerfArea' | 'largestOffcut'(maximised)
DEFAULT_PARETO_OBJECTIVES = ['expectedCost', 'cvar', 'maxRegret', 'todayCost']
```

- **Comparison.** Objectives are compared on exact integers.
- **Frontier.** `frontierPlanIds` lists the non-dominated candidates.
- **Witness.** Each entry carries a `witness` that names the dominator with the most strict improvements. It gives the `strictlyBetter` and `equal` comparisons and a sentence for `explanation`.
- **`dominatedByPlanIds`** lists all dominators.
- **`equivalentPlanIds`** lists candidates with an identical objective vector.
- **`scenarioWitness`** shows probability-free dominance: a candidate that costs no more in every outcome, including `none`, and strictly less in at least one. That holds whatever the probabilities are.

```ts
const pa = analyzePareto(ledger);
pa.entries.find(e => e.planId === 'B-plan-A')!.witness!.explanation;
// "\"B-plan-A\" is dominated by \"B-plan-B\": expected total cost 1250 vs 1750; equal CVaR (tail cost) (2000), …"
```

## Shared matrix (to avoid re-evaluating)

```ts
buildDecisionMatrix(problem, candidates, scenarios): DecisionResult<DecisionMatrix>
```

The ledger, atlas, robust and boundary functions each have a `…FromMatrix` variant. Build the matrix once per (problem, candidates, scenarios) and reuse it in the UI. `matrix.rows[i].offcuts` holds the engine's remaining offcuts, which you can pass to `offcutCapabilityMap`.

## Performance

- Evaluation is one `evaluateCandidate` and one `verifyPlan` per candidate.
- The envelope is O(L²) in the number of distinct lines.
- Robust dominance is O(n² · S log S).
- Capability partitioning is O(X · (Y + R)) over the compressed coordinates, which is negligible for typical offcut counts.
