import Decimal from 'decimal.js';
import { projectsAtRisk } from './projectPlanning';
import type { Forecast, Scenario } from './types';

export type CalculatedScenario = { scenario: Scenario; forecast: Forecast };

/** Compare expense flows over identical months; workforce balances retain each plan's horizon. */
export function compareScenarios(activeId: string, scenarios: CalculatedScenario[]) {
  const active = scenarios.find(({ scenario }) => scenario.id === activeId);
  if (!active) throw new Error('The active scenario is missing from the comparison.');
  const months = active.forecast.monthlyCosts
    .map((month) => month.month)
    .filter((month) =>
      scenarios.every(({ forecast }) => forecast.monthlyCosts.some((m) => m.month === month)),
    );
  const common = new Set(months);
  const cost = (forecast: Forecast) =>
    forecast.monthlyCosts
      .filter((month) => common.has(month.month))
      .reduce((total, month) => total.add(month.total), new Decimal(0));
  const complete = (forecast: Forecast) =>
    forecast.monthlyCosts
      .filter((month) => common.has(month.month))
      .every((month) => month.complete);
  const baselineCost = cost(active.forecast);
  return {
    months,
    active,
    rows: scenarios.map(({ scenario, forecast }) => ({
      scenario,
      forecast,
      knownCost: months.length ? cost(forecast).toNumber() : null,
      knownCostDelta: months.length ? cost(forecast).sub(baselineCost).toNumber() : null,
      complete: months.length ? complete(forecast) : null,
      deltaComplete: months.length ? complete(forecast) && complete(active.forecast) : null,
      sameVersion: forecast.version === active.forecast.version,
      totalCost: forecast.monthlyCosts
        .reduce((total, month) => total.add(month.total), new Decimal(0))
        .toNumber(),
      fullHorizonComplete: forecast.monthlyCosts.every((month) => month.complete),
      endHeadcount: forecast.monthlyCosts.at(-1)?.headcount ?? 0,
      endFte: forecast.monthlyCosts.at(-1)?.fte ?? 0,
      projectsAtRisk: projectsAtRisk(forecast).size,
      additionalFte: forecast.staffingGaps
        .reduce((total, gap) => total.add(gap.additionalFte ?? 0), new Decimal(0))
        .toNumber(),
      roundedHires: forecast.staffingGaps.reduce(
        (total, gap) => total + (gap.roundedHires ?? 0),
        0,
      ),
      infeasibleTeams: forecast.staffingGaps.filter((gap) => !gap.feasible).length,
    })),
  };
}
