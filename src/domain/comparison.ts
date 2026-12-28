import Decimal from 'decimal.js';
import { projectsAtRisk } from './projectPlanning';
import type { Forecast, Scenario } from './types';

export type CalculatedScenario = { scenario: Scenario; forecast: Forecast };

export function spendingDifference(
  current: Decimal.Value,
  alternative: Decimal.Value,
  eligibility: { complete: boolean | null; sameVersion: boolean; confirmed: boolean },
) {
  const comparisonStatus =
    eligibility.complete === null
      ? 'No overlap'
      : !eligibility.complete
        ? 'Missing costs'
        : !eligibility.sameVersion
          ? 'Different versions'
          : !eligibility.confirmed
            ? 'Unconfirmed assumptions'
            : 'Comparable';
  const knownCostDelta =
    eligibility.complete === null ? null : new Decimal(alternative).sub(current).toNumber();
  return {
    comparisonStatus,
    knownCostDelta,
    comparableDelta: comparisonStatus === 'Comparable' ? knownCostDelta : null,
  };
}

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
  const sharedPeriod = (forecast: Forecast) => {
    const rows = forecast.monthlyCosts.filter((month) => common.has(month.month));
    return {
      cost: rows.reduce((total, month) => total.add(month.total), new Decimal(0)),
      complete: rows.length ? rows.every((month) => month.complete) : null,
    };
  };
  const baseline = sharedPeriod(active.forecast);
  return {
    months,
    active,
    rows: scenarios.map(({ scenario, forecast }) => {
      const { cost, complete } = sharedPeriod(forecast);
      const deltaComplete = complete && baseline.complete;
      const sameVersion = forecast.version === active.forecast.version;
      const bothConfirmed =
        scenario.inputs.assumptions.confirmed && active.scenario.inputs.assumptions.confirmed;
      return {
        scenario,
        forecast,
        knownCost: complete === null ? null : cost.toNumber(),
        complete,
        deltaComplete,
        sameVersion,
        bothConfirmed,
        ...spendingDifference(baseline.cost, cost, {
          complete: deltaComplete,
          sameVersion,
          confirmed: bothConfirmed,
        }),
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
      };
    }),
  };
}
