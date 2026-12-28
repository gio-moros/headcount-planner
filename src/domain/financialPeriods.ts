import Decimal from 'decimal.js';
import { COST_CATEGORIES, type CostCategory, type Forecast } from './types';

type Detail = Pick<Forecast, 'monthlyCosts' | 'capacity' | 'costLines'>;

function collectMonths(forecast: Detail, team?: string | null) {
  const months = forecast.monthlyCosts.map(({ month, fte }) => ({
    month,
    total: new Decimal(0),
    missing: new Set<CostCategory>(),
    headcount: 0,
    // Use the engine's direct organization balance, never a sum of reported team numbers.
    fte: new Decimal(team === undefined ? fte : 0),
    categories: Object.fromEntries(COST_CATEGORIES.map((category) => [category, new Decimal(0)])),
  }));
  const byMonth = new Map(months.map((row) => [row.month, row]));
  const inScope = (teamId: string | null) => team === undefined || teamId === team;
  for (const line of forecast.costLines) {
    if (!inScope(line.teamId)) continue;
    const row = byMonth.get(line.month)!;
    if (line.usd === null) {
      row.missing.add(line.category);
      continue;
    }
    row.total = row.total.add(line.usd);
    row.categories[line.category] = row.categories[line.category]!.add(line.usd);
  }
  for (const cap of forecast.capacity) {
    if (!inScope(cap.teamId)) continue;
    const row = byMonth.get(cap.month)!;
    row.headcount += cap.headcount;
    if (team !== undefined) row.fte = row.fte.add(cap.fte);
  }
  return months;
}

/** Expenses are flows. Closing balances use the last covered month, even in a partial year. */
function aggregate(months: ReturnType<typeof collectMonths>, period: string) {
  const expectedMonths = period === 'year' ? 12 : period === 'quarter' ? 3 : 1;
  const groups = new Map<string, typeof months>();
  for (const month of months) {
    const label =
      period === 'year'
        ? month.month.slice(0, 4)
        : period === 'quarter'
          ? `${month.month.slice(0, 4)} Q${Math.ceil(Number(month.month.slice(5, 7)) / 3)}`
          : month.month;
    const rows = groups.get(label) ?? [];
    rows.push(month);
    groups.set(label, rows);
  }
  let cumulative = new Decimal(0);
  return [...groups].map(([label, rows]) => {
    const total = rows.reduce((sum, row) => sum.add(row.total), new Decimal(0));
    cumulative = cumulative.add(total);
    const last = rows.at(-1)!;
    const missing = COST_CATEGORIES.filter((category) =>
      rows.some((row) => row.missing.has(category)),
    );
    return {
      label,
      total: total.toNumber(),
      cumulative: cumulative.toNumber(),
      complete: missing.length === 0,
      headcount: last.headcount,
      fte: last.fte.toNumber(),
      categories: Object.fromEntries(
        COST_CATEGORIES.map((category) => [
          category,
          rows.reduce((sum, row) => sum.add(row.categories[category]!), new Decimal(0)).toNumber(),
        ]),
      ),
      coverage: {
        from: rows[0]!.month,
        through: last.month,
        months: rows.length,
        expectedMonths,
        fullPeriod: rows.length === expectedMonths,
        missing,
      },
    };
  });
}

export function financialPeriods(forecast: Forecast, period: string = 'month', team = 'all') {
  const id = team === 'all' ? undefined : team === 'shared' ? null : team;
  return aggregate(collectMonths(forecast, id), period);
}

/** A priced current period can still have an incomplete running balance. */
export function withCumulativeStatus<T extends { complete: boolean }>(rows: readonly T[]) {
  let cumulativeComplete = true;
  return rows.map((row) => {
    cumulativeComplete &&= row.complete;
    return { ...row, cumulativeComplete };
  });
}

// The engine already supplies organization balances. Recompute only for an exact team ID.
export function monthlyBalances(forecast: Forecast, teamId?: string) {
  if (teamId === undefined) return withCumulativeStatus(forecast.monthlyCosts);
  return withCumulativeStatus(aggregate(collectMonths(forecast, teamId), 'month')).map(
    ({ label: month, headcount, fte, total, cumulative, complete, cumulativeComplete }) => ({
      month,
      headcount,
      fte,
      total,
      cumulative,
      complete,
      cumulativeComplete,
    }),
  );
}

function allPeriods(detail: Detail, teamId?: string | null) {
  const months = collectMonths(detail, teamId);
  return {
    month: withCumulativeStatus(aggregate(months, 'month')),
    quarter: withCumulativeStatus(aggregate(months, 'quarter')),
    year: withCumulativeStatus(aggregate(months, 'year')),
  };
}

/** Partition once for workbook exports. Shared costs belong to exactly one scope. */
export function financialBreakdown(forecast: Forecast) {
  const scopes = new Map<string | null, Detail>();
  const scope = (id: string | null) => {
    let detail = scopes.get(id);
    if (!detail) {
      detail = { monthlyCosts: forecast.monthlyCosts, costLines: [], capacity: [] };
      scopes.set(id, detail);
    }
    return detail;
  };
  for (const row of forecast.capacity) scope(row.teamId).capacity.push(row);
  scope(null);
  for (const line of forecast.costLines) scope(line.teamId).costLines.push(line);
  return {
    organization: allPeriods(forecast),
    teams: [...scopes].map(([teamId, detail]) => ({ teamId, periods: allPeriods(detail, teamId) })),
  };
}

export type FinancialPeriod = ReturnType<typeof allPeriods>['month'][number];

/** Preserve known subtotals. Leave fully unpriced categories blank instead of implying zero. */
export function categoryAmount(row: FinancialPeriod, category: CostCategory) {
  const amount = row.categories[category]!;
  return amount === 0 && row.coverage.missing.includes(category) ? null : amount;
}

export function financialPeriodFields(row: FinancialPeriod, engineVersion: string) {
  const c = row.coverage;
  return {
    'Month-end headcount': row.headcount,
    'Month-end FTE': row.fte,
    'Known expense USD': row.total,
    'Cumulative known USD': row.cumulative,
    Complete: row.complete ? 'Yes' : 'No',
    'Engine version': engineVersion,
    'Cumulative complete': row.cumulativeComplete ? 'Yes' : 'No',
    'First covered month': c.from,
    'Last covered month': c.through,
    'Months included': c.months,
    'Months in calendar period': c.expectedMonths,
    'Full calendar period': c.fullPeriod ? 'Yes' : 'No',
    'Incomplete categories': c.missing.join(', '),
    ...Object.fromEntries(
      COST_CATEGORIES.map((category) => [category, categoryAmount(row, category)]),
    ),
  };
}
