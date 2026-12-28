import { expect, it } from 'vitest';
import { calculateForecast } from '../src/domain/forecast';
import { financialBreakdown } from '../src/domain/financialPeriods';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { csvString, forecastRows, comparisonMonthlyRows } from '../src/domain/transfers';
import type { Scenario } from '../src/domain/types';

function transferFixture(count = 100) {
  const s = emptyInputs('2028-01-01');
  Object.assign(s.assumptions, { confirmed: true, horizonMonths: 3 });
  s.teams = Array.from({ length: count }, (_, i) => ({
    id: 't' + i,
    name: 'Team ' + i,
    availability: 0.7,
    description: '',
    color: '#112233',
    archived: false,
  }));
  s.positions = s.teams.map((t, i) => ({
    ...newPosition(t.id, s.assumptions.startDate),
    id: 'p' + i,
    annualSalary: 120000,
    fte: 0.33335,
    rampDays: 0,
    status: 'current' as const,
  }));
  s.changes = s.positions.slice(1).map((p) => ({
    id: 'transfer' + p.id,
    positionId: p.id,
    teamId: 't0',
    effectiveDate: '2028-02-15',
  }));
  return s;
}

it('keeps the same closing FTE and expense when 100 teams consolidate mid-February in a leap year', () => {
  const s = transferFixture();
  const f = calculateForecast(s);
  const { organization, teams } = financialBreakdown(f);
  for (const row of [...f.monthlyCosts, ...organization.month])
    expect(row).toMatchObject({ headcount: 100, fte: 33.335, total: 333350, complete: true });
  for (const row of [...organization.quarter, ...organization.year])
    expect(row).toMatchObject({ headcount: 100, fte: 33.335, total: 1000050 });
  expect(teams.find((t) => t.teamId === 't0')!.periods.month.map((r) => r.fte)).toEqual([
    0.33335, 33.335, 33.335,
  ]);
  expect(teams.find((t) => t.teamId === 't1')!.periods.month.map((r) => r.fte)).toEqual([
    0.33335, 0, 0,
  ]);
  expect(forecastRows(f).map((row) => row['Month-end FTE'])).toEqual([33.335, 33.335, 33.335]);
  expect(csvString(forecastRows(f))).toContain('33.335');
});

it('does not report artificial FTE savings for a reorganization', () => {
  const reorganized = transferFixture(12);
  const base = { ...reorganized, changes: [] };
  function plan(id: string, inputs: typeof base | typeof reorganized) {
    const scenario: Scenario = {
      id,
      inputs,
      workspaceId: 'w',
      name: id,
      createdAt: '2027-01-01',
      updatedAt: '2027-01-01',
      revision: 1,
      kind: 'plan',
    };
    return { scenario, forecast: calculateForecast(inputs) };
  }
  const rows = comparisonMonthlyRows('base', [
    plan('base', base),
    plan('reorganized', reorganized),
  ]).filter((r) => r.Scenario === 'reorganized');
  expect(rows.map((r) => r['FTE delta vs active'])).toEqual([0, 0, 0]);
  expect(rows.map((r) => r['Comparable expense delta vs active USD'])).toEqual([0, 0, 0]);
});

it('counts a small contract at its effective closing rate even if delivery availability is zero', () => {
  const s = transferFixture(1);
  s.teams[0]!.availability = 0;
  s.changes = [{ id: 'new-hours', effectiveDate: '2028-02-29', positionId: 'p0', fte: 0.00004 }];
  const f = calculateForecast(s);
  expect(f.capacity.map((c) => [c.fte, c.personWeeks])).toEqual([
    [0.33335, 0],
    [0.00004, 0],
    [0.00004, 0],
  ]);
  expect(f.monthlyCosts[2]).toMatchObject({ total: 0.4, fte: 0.00004, headcount: 1 });
});

it('retains rounded closing balances and corrected half-cent salaries in 2.1.1 reviews', () => {
  const s = transferFixture(2);
  s.positions[0]!.annualSalary = 120000.06;
  s.positions[0]!.fte = 1;
  const old = calculateForecast(s, { version: '2.1.1' });
  expect(old.monthlyCosts[0]).toMatchObject({ fte: 1.3334, total: 13333.51 });
  const current = calculateForecast(s);
  expect(current.monthlyCosts[0]).toMatchObject({ fte: 1.33335, total: 13333.51 });
  expect(current.costLines).toEqual(old.costLines);
});

it('keeps the organization balance independent of the numeric precision of intermediate team totals', () => {
  const s = transferFixture(3);
  s.positions[0]!.fte = 1;
  s.positions[1]!.fte = 0.6666666666666666;
  s.positions[1]!.teamId = 't0';
  s.positions[2]!.fte = 0.2;
  s.changes = [];
  const forecast = calculateForecast(s);
  expect(forecast.monthlyCosts[0]!.fte).toBe(1.8666666666666667);
  expect(financialBreakdown(forecast).organization.quarter[0]!.fte).toBe(1.8666666666666667);
});
