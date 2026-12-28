import Decimal from 'decimal.js';
import { COST_CATEGORIES, type Forecast } from './types';

/** Expenses are flows summed over periods; headcount and FTE are period-end balances. */
export function financialPeriods(forecast: Forecast, period: string = 'month', team = 'all') {
  // Accumulate scoped detail once. Reconcile independently of the cached monthly totals.
  const months = forecast.monthlyCosts.map(({ month }) => ({
    month,
    total: new Decimal(0),
    complete: true,
    headcount: 0,
    fte: new Decimal(0),
    categories: Object.fromEntries(COST_CATEGORIES.map((category) => [category, new Decimal(0)])),
  }));
  const byMonth = new Map(months.map((row) => [row.month, row]));
  const inScope = (teamId: string | null) =>
    team === 'all' || (team === 'shared' ? teamId === null : teamId === team);
  for (const line of forecast.costLines) {
    if (!inScope(line.teamId)) continue;
    const row = byMonth.get(line.month)!;
    if (line.usd === null) {
      row.complete = false;
      continue;
    }
    row.total = row.total.add(line.usd);
    row.categories[line.category] = row.categories[line.category]!.add(line.usd);
  }
  for (const cap of forecast.capacity) {
    if (!inScope(cap.teamId)) continue;
    const row = byMonth.get(cap.month)!;
    row.headcount += cap.headcount;
    row.fte = row.fte.add(cap.fte);
  }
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
      fte: last.fte.toNumber(),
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
