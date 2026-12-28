import Decimal from 'decimal.js';
import { COST_CATEGORIES, type Forecast } from './types';

/** Expenses are flows summed over periods; headcount and FTE are period-end balances. */
export function financialPeriods(forecast: Forecast, period: string = 'month', team = 'all') {
  const months = forecast.monthlyCosts.map((month) => {
    const lines = forecast.costLines.filter(
      (line) =>
        line.month === month.month &&
        (team === 'all' || (team === 'shared' ? line.teamId === null : line.teamId === team)),
    );
    const capacity = forecast.capacity.filter(
      (row) => row.month === month.month && (team === 'all' || row.teamId === team),
    );
    return {
      month: month.month,
      total: lines.reduce((sum, line) => sum.add(line.usd ?? 0), new Decimal(0)),
      complete: lines.every((line) => line.usd !== null),
      headcount: capacity.reduce((sum, row) => sum + row.headcount, 0),
      fte: capacity.reduce((sum, row) => sum + row.fte, 0),
      categories: Object.fromEntries(
        COST_CATEGORIES.map((category) => [
          category,
          lines
            .filter((line) => line.category === category)
            .reduce((sum, line) => sum.add(line.usd ?? 0), new Decimal(0)),
        ]),
      ),
    };
  });
  const groups = new Map<string, typeof months>();
  for (const month of months) {
    const label =
      period === 'year'
        ? month.month.slice(0, 4)
        : period === 'quarter'
          ? `${month.month.slice(0, 4)} Q${Math.ceil(Number(month.month.slice(5, 7)) / 3)}`
          : month.month;
    groups.set(label, [...(groups.get(label) ?? []), month]);
  }
  let cumulative = new Decimal(0);
  return [...groups].map(([label, rows]) => {
    const total = rows.reduce((sum, row) => sum.add(row.total), new Decimal(0));
    cumulative = cumulative.add(total);
    const last = rows.at(-1)!;
    return {
      label,
      total: total.toNumber(),
      cumulative: cumulative.toNumber(),
      complete: rows.every((row) => row.complete),
      headcount: last.headcount,
      fte: last.fte,
      categories: Object.fromEntries(
        COST_CATEGORIES.map((category) => [
          category,
          rows
            .reduce((sum, row) => sum.add(row.categories[category] ?? 0), new Decimal(0))
            .toNumber(),
        ]),
      ),
    };
  });
}

/** A priced current period can still have an incomplete running balance. */
export function withCumulativeStatus<T extends { complete: boolean }>(rows: readonly T[]) {
  let cumulativeComplete = true;
  return rows.map((row) => {
    cumulativeComplete &&= row.complete;
    return { ...row, cumulativeComplete };
  });
}
