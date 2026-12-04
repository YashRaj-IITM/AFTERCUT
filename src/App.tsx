import { useMemo, useState } from 'react';
import { generatePlans, rankCandidates, verifyPlan, type FutureScenario } from './core';
import { fixtureBProblem, fixtureBScenarioX, fixtureBScenarioY } from './core/fixtures';

/**
 * Phase 1 diagnostic view. It only displays output of the core engine.
 * The polished interface (Ghost Orders overlay, SVG layouts) is planned, not implemented.
 */
export function App() {
  const [xPercent, setXPercent] = useState(75);
  const xBp = xPercent * 100;
  const scenarios: FutureScenario[] = [fixtureBScenarioX(xBp), fixtureBScenarioY(10000 - xBp)];

  const { gen, ranking } = useMemo(() => {
    const gen = generatePlans(fixtureBProblem);
    return { gen, ranking: rankCandidates(fixtureBProblem, gen.candidates, [fixtureBScenarioX(xBp), fixtureBScenarioY(10000 - xBp)]) };
  }, [xBp]);

  return (
    <main>
      <h1>AFTERCUT <small>diagnostic · Phase 1</small></h1>
      <p>Every cut leaves a future. This page runs the real engine on the 1000 × 1000 mm, two 580 × 400 mm, kerf 2 mm example. The full interface is not built yet.</p>
      <label>
        P(X: 550×550) = {xPercent}% &nbsp; P(Y: 400×900) = {100 - xPercent}%
        <input type="range" min={0} max={100} value={xPercent} onChange={(e) => setXPercent(Number(e.target.value))} />
      </label>
      <p>
        Generated {gen.candidates.length} distinct candidate plans{gen.truncated ? ' (search truncated)' : ' (search not truncated within its supported model)'}; scenarios: {scenarios.map((s) => `${s.id} ${s.probabilityBp / 100}%`).join(', ')}.
      </p>
      {ranking.ok ? (
        <table>
          <thead>
            <tr><th>Rank</th><th>Plan</th><th>Sheets</th><th>Kerf mm²</th><th>Expected cost</th><th>Exp. regret</th><th>Max regret</th><th>Verified</th></tr>
          </thead>
          <tbody>
            {ranking.ranked.slice(0, 10).map((r) => {
              const cand = gen.candidates.find((c) => c.plan.id === r.planId)!;
              const v = verifyPlan(fixtureBProblem, cand.plan);
              return (
                <tr key={r.planId} className={r.tiedForBest ? 'best' : ''}>
                  <td>{r.rank}{r.tiedForBest && ranking.bestTieGroup.length > 1 ? ' (tie)' : ''}</td>
                  <td>{r.planId}</td>
                  <td>{r.evaluation.todayCostMinor / fixtureBProblem.stock.costMinor}</td>
                  <td>{r.kerfAreaMm2}</td>
                  <td>{r.expectedCostScaled / 10000}</td>
                  <td>{r.expectedRegretScaled / 10000}</td>
                  <td>{r.maxRegretMinor}</td>
                  <td>{v.ok ? 'yes' : 'NO'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <pre>{ranking.issues.map((i) => i.message).join('\n')}</pre>
      )}
      <p className="note">Result is the best among the evaluated candidates, not a global optimum. Costs are illustrative material-purchase costs.</p>
    </main>
  );
}
