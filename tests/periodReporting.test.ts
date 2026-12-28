import Excel from 'exceljs';
import Decimal from 'decimal.js';
import { expect, it } from 'vitest';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';
import {
  financialBreakdown,
  financialPeriodFields,
  financialPeriods,
  withCumulativeStatus,
} from '../src/domain/financialPeriods';
import { buildForecastWorkbook } from '../src/domain/transfers';
import { COST_CATEGORIES, type Scenario } from '../src/domain/types';

function fixture(): Scenario {
  const start = '2027-11-01';
  const inputs = emptyInputs(start);
  inputs.assumptions.horizonMonths = 15;
  inputs.teams = ['one', 'two', 'empty'].map((id) => ({
    id,
    name: 'Core',
    description: '',
    color: '#254D42',
    availability: 0.5,
    archived: id === 'empty',
  }));
  inputs.positions = [
    {
      ...newPosition('one', start),
      id: 'seat',
      status: 'current',
      annualSalary: 120000,
      employerPercent: 20,
      endDate: '2028-12-31',
    },
  ];
  inputs.changes = [
    { id: 'move', positionId: 'seat', effectiveDate: '2028-01-01', teamId: 'two', fte: 0.5 },
  ];
  const subscription = {
    id: 'tools',
    name: 'License',
    teamId: null,
    category: 'Software',
    currency: 'USD',
    amount: 0.07,
    cadence: 'monthly',
    startDate: start,
    endDate: null,
  } as const;
  inputs.expenses = [
    subscription,
    {
      ...subscription,
      id: 'seat',
      teamId: 'two',
      currency: 'CAD',
      amount: 300,
      cadence: 'once',
      startDate: '2028-01-01',
    },
  ];
  return {
    id: 'case',
    name: 'Rolling plan',
    workspaceId: 'workspace',
    revision: 3,
    kind: 'plan',
    createdAt: '',
    updatedAt: '',
    inputs,
  };
}

it('separates partial calendar coverage, price completeness and cumulative completeness for a rolling plan', () => {
  const forecast = calculateForecast(fixture().inputs);
  const { organization } = financialBreakdown(forecast);
  const [opening, full, closing] = organization.year;
  expect(opening).toMatchObject({
    label: '2027',
    total: 24000.14,
    complete: true,
    cumulativeComplete: true,
    headcount: 1,
    fte: 1,
    coverage: {
      from: '2027-11',
      through: '2027-12',
      months: 2,
      expectedMonths: 12,
      fullPeriod: false,
      missing: [],
    },
  });
  expect(full).toMatchObject({
    label: '2028',
    total: 72000.84,
    complete: false,
    cumulativeComplete: false,
    headcount: 1,
    fte: 0.5,
    coverage: {
      from: '2028-01',
      through: '2028-12',
      months: 12,
      expectedMonths: 12,
      fullPeriod: true,
      missing: ['Software'],
    },
  });
  expect(closing).toMatchObject({
    label: '2029',
    total: 0.07,
    cumulative: 96001.05,
    complete: true,
    cumulativeComplete: false,
    headcount: 0,
    fte: 0,
    coverage: {
      from: '2029-01',
      through: '2029-01',
      months: 1,
      expectedMonths: 12,
      fullPeriod: false,
      missing: [],
    },
  });
  expect(
    organization.quarter.map((r) => [r.label, r.coverage.months, r.coverage.fullPeriod]),
  ).toEqual([
    ['2027 Q4', 2, false],
    ['2028 Q1', 3, true],
    ['2028 Q2', 3, true],
    ['2028 Q3', 3, true],
    ['2028 Q4', 3, true],
    ['2029 Q1', 1, false],
  ]);
});

it('reconciles every included month for every start month over short, full and maximum horizons', () => {
  for (let start = 0; start < 12; start++)
    for (const length of [1, 2, 3, 4, 11, 12, 13, 24, 60]) {
      const startDate = new Date(Date.UTC(2027, start, 1)).toISOString().slice(0, 10);
      const s = emptyInputs(startDate);
      s.assumptions.horizonMonths = length;
      s.expenses = [{ ...fixture().inputs.expenses[0]!, startDate }];
      const f = calculateForecast(s);
      for (const [period, count] of [
        ['month', 1],
        ['quarter', 3],
        ['year', 12],
      ] as const) {
        const rows = financialPeriods(f, period, 'shared');
        let offset = 0;
        for (const row of rows) {
          const expected = Math.min(length - offset, count - ((start + offset) % count));
          const included = f.monthlyCosts.slice(offset, offset + expected);
          expect(row.coverage).toEqual({
            from: included[0]!.month,
            through: included.at(-1)!.month,
            months: expected,
            expectedMonths: count,
            fullPeriod: expected === count,
            missing: [],
          });
          expect(row.total).toBe((expected * 7) / 100);
          offset += expected;
        }
        expect(offset).toBe(length);
      }
    }
});

it('leaves unknown amounts blank, keeps partially priced subtotals and preserves priced zero categories', () => {
  const f = calculateForecast(fixture().inputs);
  const { organization, teams } = financialBreakdown(f);
  const fields = (id: string | null) =>
    financialPeriodFields(teams.find((t) => t.teamId === id)!.periods.year[1]!, f.version);
  expect(fields('two')).toMatchObject({
    Software: null,
    Salary: 60000,
    Contractors: 0,
    Complete: 'No',
    'Incomplete categories': 'Software',
  });
  expect(fields('one')).toMatchObject({
    Software: 0,
    Complete: 'Yes',
    'Incomplete categories': '',
  });
  expect(fields(null)).toMatchObject({ Software: 0.84, Complete: 'Yes' });
  expect(financialPeriodFields(organization.year[1]!, f.version)).toMatchObject({
    Software: 0.84,
    Complete: 'No',
    'Incomplete categories': 'Software',
  });
});

it('retains team and shared scopes without scanning unrelated costs into the selected period', () => {
  const f = calculateForecast(fixture().inputs);
  const breakdown = financialBreakdown(f);
  expect(breakdown.teams.map((t) => t.teamId)).toEqual(['one', 'two', 'empty', null]);
  for (const key of ['month', 'quarter', 'year'] as const) {
    expect(breakdown.organization[key]).toEqual(withCumulativeStatus(financialPeriods(f, key)));
    for (const team of breakdown.teams) {
      expect(team.periods[key]).toEqual(
        withCumulativeStatus(financialPeriods(f, key, team.teamId ?? 'shared')),
      );
    }
  }
});

function sheetRows(book: Excel.Workbook, name: string) {
  const sheet = book.getWorksheet(name)!;
  const [header, ...data] = sheet.getSheetValues().slice(1) as (string | number)[][];
  return data.map((row) =>
    Object.fromEntries(header!.slice(1).map((column, i) => [column, row[i + 1] ?? null])),
  );
}
it('reconciles each decoded workbook period, category and closing balance across duplicate team names and shared costs', async () => {
  const scenario = fixture(),
    f = calculateForecast(scenario.inputs);
  const book = new Excel.Workbook();
  await book.xlsx.load((await buildForecastWorkbook(scenario, f)) as any);
  for (const [key, title] of [
    ['month', 'Monthly'],
    ['quarter', 'Quarterly'],
    ['year', 'Annual'],
  ] as const) {
    const label = key === 'month' ? 'Month' : 'Period';
    const rows = sheetRows(book, title + ' forecast'),
      details = sheetRows(book, title + ' by team');
    const expected = withCumulativeStatus(financialPeriods(f, key));
    expect(rows).toHaveLength(expected.length);
    expect(details).toHaveLength(rows.length * 4);
    for (const [index, row] of rows.entries()) {
      const period = expected[index]!;
      expect(row).toMatchObject({
        [label]: period.label,
        ...financialPeriodFields(period, f.version),
      });
      const matches = details.filter((t) => t[label] === period.label);
      expect(matches.map((r) => r['Team ID'])).toEqual(['one', 'two', 'empty', '']);
      expect(matches.filter((t) => t.Scope === 'Shared costs')).toHaveLength(1);
      for (const field of [
        'Month-end headcount',
        'Month-end FTE',
        'Known expense USD',
        'Cumulative known USD',
        ...COST_CATEGORIES,
      ]) {
        const amount = matches.reduce((sum, r) => sum.add(r[field] ?? 0), new Decimal(0));
        expect(amount.toNumber()).toBe(row[field] ?? 0);
      }
      expect(matches.every((t) => t.Complete === 'Yes')).toBe(row.Complete === 'Yes');
    }
  }
  const unknown = sheetRows(book, 'Annual by team').find(
    (r) => r.Period === '2028' && r['Team ID'] === 'two',
  )!;
  expect(unknown).toMatchObject({
    Software: null,
    'Incomplete categories': 'Software',
    'Months included': 12,
    'Full calendar period': 'Yes',
    Complete: 'No',
  });
  const detail = sheetRows(book, 'Cost detail').filter((r) => r['Source ID'] === 'seat');
  expect(new Set(detail.map((r) => r['Source type']))).toEqual(new Set(['position', 'expense']));
  expect(detail.find((r) => r['Source type'] === 'expense')).toMatchObject({
    'Team ID': 'two',
    USD: null,
  });
});
