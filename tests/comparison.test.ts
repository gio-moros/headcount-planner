import { expect, it } from 'vitest';
import Excel from 'exceljs';
import Papa from 'papaparse';
import Decimal from 'decimal.js';
import { compareScenarios } from '../src/domain/comparison';
import {
  calculateScenarioForecast,
  ENGINE_VERSION,
  LEGACY_ENGINE_VERSION,
} from '../src/domain/forecast';
import { emptyInputs, newPosition } from '../src/domain/sample';
import {
  buildForecastWorkbook,
  comparisonDeliveryRows,
  comparisonMonthlyRows,
  comparisonSummaryRows,
  costDetailRows,
  csvString,
} from '../src/domain/transfers';
import type { Scenario } from '../src/domain/types';
import { financialPeriods } from '../src/domain/financialPeriods';

function plan(id: string, start = '2027-01-01', months = 3, monthly = 0.1): Scenario {
  const inputs = emptyInputs(start);
  inputs.assumptions.horizonMonths = months;
  inputs.expenses = [
    {
      id: 'tools',
      name: 'Tools',
      teamId: null,
      category: 'Software',
      amount: monthly,
      currency: 'USD',
      cadence: 'monthly',
      startDate: start,
      endDate: null,
    },
  ];
  return {
    id,
    name: 'Same name',
    workspaceId: 'workspace',
    kind: 'plan',
    revision: 3,
    createdAt: '',
    updatedAt: '',
    inputs,
  };
}
const calculate = (...scenarios: Scenario[]) =>
  scenarios.map((scenario) => ({ scenario, forecast: calculateScenarioForecast(scenario) }));

it('compares exactly the overlapping months and sums monetary values with decimal arithmetic', () => {
  const result = compareScenarios(
    'base',
    calculate(plan('base'), plan('other', '2027-02-01', 3, 0.2)),
  );
  expect(result.months).toEqual(['2027-02', '2027-03']);
  expect(result.rows.map((r) => [r.knownCost, r.knownCostDelta, r.totalCost])).toEqual([
    [0.2, 0, 0.3],
    [0.4, 0.2, 0.6],
  ]);
});

it('leaves no-overlap amounts unavailable rather than presenting a zero-cost comparison', () => {
  const comparisons = calculate(plan('base', '2027-01-01', 1), plan('other', '2027-02-01', 1));
  const result = compareScenarios('base', comparisons);
  expect(result.months).toEqual([]);
  expect(
    result.rows.every(
      (r) => r.knownCost === null && r.knownCostDelta === null && r.complete === null,
    ),
  ).toBe(true);
  const rows = Papa.parse<Record<string, string>>(
    csvString(comparisonSummaryRows('base', comparisons)),
    { header: true },
  ).data;
  expect(rows[0]!['Shared-period known expense USD']).toBe('');
  expect(rows[0]!['Known cost delta vs active USD']).toBe('');
  expect(rows[0]!['Shared-period complete']).toBe('No overlap');
  expect(rows[0]!['Comparable expense delta vs active USD']).toBe('');
  expect(rows[0]!['Comparison status']).toBe('No overlap');
});

it('marks deltas incomplete if the active plan lacks costs, even when an alternative is complete', () => {
  const base = plan('base');
  base.inputs.expenses[0]!.currency = 'CAD';
  const result = compareScenarios('base', calculate(base, plan('other')));
  expect(result.rows[0]).toMatchObject({ knownCost: 0, complete: false, deltaComplete: false });
  expect(result.rows[1]).toMatchObject({
    knownCost: 0.3,
    knownCostDelta: 0.3,
    complete: true,
    deltaComplete: false,
    comparableDelta: null,
    comparisonStatus: 'Missing costs',
  });
});

it('evaluates completeness within the common period without hiding full-horizon warnings', () => {
  const base = plan('base');
  base.inputs.expenses[0]!.currency = 'CAD';
  base.inputs.assumptions.fx = { '2027-02': { CAD: 0.75 }, '2027-03': { CAD: 0.75 } };
  const comparisons = calculate(base, plan('other', '2027-02-01', 2));
  expect(comparisons[0]!.forecast.monthlyCosts[0]!.complete).toBe(false);
  expect(
    compareScenarios('base', comparisons).rows.every((r) => r.complete && r.deltaComplete),
  ).toBe(true);
  expect(comparisonSummaryRows('base', comparisons)[0]!['Full-horizon complete']).toBe('No');
});

it('keeps workforce balances at the end of each scenario rather than summing monthly headcount', () => {
  const base = plan('base');
  base.inputs.teams = [
    {
      id: 't',
      name: 'Team',
      description: '',
      color: '#123456',
      availability: 0.5,
      archived: false,
    },
  ];
  base.inputs.positions = [
    {
      ...newPosition('t', '2027-01-01'),
      status: 'current',
      annualSalary: 120000,
      fte: 0.5,
      rampDays: 0,
    },
  ];
  const row = compareScenarios('base', calculate(base)).rows[0]!;
  expect(row.endHeadcount).toBe(1);
  expect(row.endFte).toBe(0.5);
});

it('keeps repeated scenario names distinguishable and exports their own assumptions without mutation', () => {
  const base = plan('base');
  const other = plan('other');
  other.inputs.assumptions.confirmed = true;
  other.inputs.assumptions.hiringLeadDays = 90;
  other.inputs.assumptions.fx = { '2027-01': { CAD: 0.75 } };
  other.inputs.assumptions.roleDefaults = [
    { id: 'r', name: 'Engineer', level: 'L4', annualSalary: null, currency: 'CAD' },
  ];
  const before = JSON.stringify([base, other]);
  const rows = comparisonSummaryRows('base', calculate(base, other));
  expect(rows.map((r) => r['Scenario ID'])).toEqual(['base', 'other']);
  expect(rows.map((r) => r['Active scenario ID'])).toEqual(['base', 'base']);
  expect(JSON.parse(rows[1]!['Assumptions JSON'])).toEqual(other.inputs.assumptions);
  expect(rows[1]!['Assumptions confirmed']).toBe('Yes');
  expect(JSON.stringify([base, other])).toBe(before);
});

it('identifies historical model differences and preserves the pinned calculation in comparisons', () => {
  const snapshot = {
    ...plan('old'),
    kind: 'snapshot' as const,
    snapshotEngineVersion: LEGACY_ENGINE_VERSION,
  };
  const rows = comparisonSummaryRows('old', calculate(snapshot, plan('current')));
  expect(rows[0]!['Engine version']).toBe(LEGACY_ENGINE_VERSION);
  expect(rows[1]!['Engine version']).toBe(ENGINE_VERSION);
  expect(rows[1]!['Active engine version']).toBe(LEGACY_ENGINE_VERSION);
  expect(rows[1]!['Same calculation version']).toBe('No');
  expect(rows[1]!['Comparison status']).toBe('Different versions');
  expect(rows[1]!['Comparable expense delta vs active USD']).toBeNull();
});

it('exports each participating team with its own effort, dates and unfinished work', () => {
  const base = plan('base', '2027-01-01', 1);
  base.inputs.teams = ['a', 'b'].map((id) => ({
    id,
    name: id,
    description: '',
    color: '#123456',
    availability: 1,
    archived: false,
  }));
  base.inputs.positions = [
    { ...newPosition('a', '2027-01-01'), annualSalary: 120000, rampDays: 0 },
  ];
  base.inputs.projects = [
    {
      id: 'p',
      name: 'Launch',
      description: '',
      startDate: '2027-01-04',
      deadline: '2027-01-29',
      priority: 1,
      archived: false,
    },
  ];
  base.inputs.estimates = ['a', 'b'].map((teamId) => ({
    id: teamId,
    projectId: 'p',
    teamId,
    personWeeks: 1,
    size: 'custom' as const,
  }));
  const rows = comparisonDeliveryRows(calculate(base));
  expect(rows.map((r) => [r['Project ID'], r['Team ID'], r['Effort person-weeks']])).toEqual([
    ['p', 'a', 1],
    ['p', 'b', 1],
  ]);
  expect(rows[0]!.Completion).toBe('2027-01-08');
  expect(rows[1]!.Completion).toBe('Beyond horizon');
  expect(rows[1]!['Remaining person-weeks']).toBe(1);
});

it('exports the same comparison summary in CSV and XLSX with context and exact amounts', async () => {
  const comparisons = calculate(plan('base'), plan('other', '2027-02-01', 3, 0.2));
  const rows = comparisonSummaryRows('base', comparisons);
  const csv = Papa.parse<Record<string, string>>(csvString(rows), { header: true }).data;
  const book = new Excel.Workbook();
  await book.xlsx.load(
    (await buildForecastWorkbook(
      comparisons[0]!.scenario,
      comparisons[0]!.forecast,
      comparisons,
    )) as any,
  );
  const sheet = book.getWorksheet('Comparison summary')!;
  const headers = sheet.getRow(1).values as string[];
  rows.forEach((row, index) => {
    for (const [key, value] of Object.entries(row)) {
      expect(String(sheet.getRow(index + 2).getCell(headers.indexOf(key)).value ?? '')).toBe(
        csv[index]![key],
      );
      expect(sheet.getRow(index + 2).getCell(headers.indexOf(key)).value).toBe(value);
    }
  });
  expect(book.getWorksheet('Comparison delivery')).toBeDefined();
  expect(book.getWorksheet('Comparison')).toBeDefined();
});

it('rejects a missing active scenario and keeps formula-like names escaped in CSV', () => {
  const scenario = { ...plan('base'), name: '=SUM(1,2)' };
  const comparisons = calculate(scenario);
  expect(() => compareScenarios('missing', comparisons)).toThrow('active scenario is missing');
  const csv = Papa.parse<Record<string, string>>(
    csvString(comparisonSummaryRows('base', comparisons)),
    { header: true },
  ).data;
  expect(csv[0]!.Scenario).toBe("'=SUM(1,2)");
});

it('reconciles monthly cost detail to scoped reports and preserves unknown values and source identities', () => {
  const scenario = plan('costs', '2027-01-01', 2, 1000);
  scenario.inputs.expenses[0]!.currency = 'CAD';
  scenario.inputs.assumptions.fx = { '2027-01': { CAD: 0.75 } };
  scenario.inputs.teams = [
    { id: 't', name: 'Team', description: '', color: '#123456', availability: 1, archived: false },
  ];
  scenario.inputs.positions = [
    { ...newPosition('t', '2027-01-01'), id: 'tools', name: 'Engineer', annualSalary: 120000 },
    { ...newPosition('t', '2027-01-01'), id: 'unknown', annualSalary: null },
  ];
  const forecast = calculateScenarioForecast(scenario);
  for (const team of ['all', 't', 'shared']) {
    const rows = costDetailRows(scenario, forecast, team);
    const total = rows.reduce((sum, row) => sum.add(row['Known expense USD'] ?? 0), new Decimal(0));
    expect(total.toNumber()).toBe(financialPeriods(forecast, 'quarter', team)[0]!.total);
    expect(rows.every((row) => row['Team scope ID'] === team)).toBe(true);
    expect(JSON.parse(rows[0]!['Assumptions JSON'])).toEqual(scenario.inputs.assumptions);
    expect(rows.slice(1).every((row) => row['Assumptions JSON'] === '')).toBe(true);
  }
  const rows = costDetailRows(scenario, forecast);
  expect(rows.filter((row) => row['Source ID'] === 'tools').map((row) => row.Source)).toEqual(
    expect.arrayContaining(['Engineer', 'Tools']),
  );
  const unknown = rows.filter((row) => row['Known expense USD'] === null);
  expect(unknown).toHaveLength(3);
  expect(unknown.every((row) => row.Complete === 'No')).toBe(true);
  const csv = Papa.parse<Record<string, string>>(csvString(rows), { header: true }).data;
  expect(
    csv.filter((row) => row.Complete === 'No').every((row) => row['Known expense USD'] === ''),
  ).toBe(true);
});

it('separates raw reconciliation amounts from comparable spending differences on either side', () => {
  const base = plan('base', '2027-01-01', 1, 10.07);
  const option = plan('option', '2027-01-01', 1, 10.06);
  const summary = () => comparisonSummaryRows('base', calculate(base, option))[1]!;
  for (const draft of [base, option]) {
    base.inputs.assumptions.confirmed = base !== draft;
    option.inputs.assumptions.confirmed = option !== draft;
    expect(summary()).toMatchObject({
      'Comparison status': 'Unconfirmed assumptions',
      'Both assumptions confirmed': 'No',
      'Comparable expense delta vs active USD': null,
      'Known cost delta vs active USD': -0.01,
    });
  }
  base.inputs.assumptions.confirmed = option.inputs.assumptions.confirmed = true;
  expect(summary()).toMatchObject({
    'Comparison status': 'Comparable',
    'Both assumptions confirmed': 'Yes',
    'Comparable expense delta vs active USD': -0.01,
  });
  option.inputs.expenses[0]!.currency = 'EUR';
  expect(summary()).toMatchObject({
    'Comparison status': 'Missing costs',
    'Comparable expense delta vs active USD': null,
    'Known cost delta vs active USD': -10.07,
  });
});

it('aligns month-end staffing and incremental costs to the same months, excluding earlier expense', () => {
  const base = plan('base', '2027-01-01', 4, 0.1);
  const option = plan('option', '2027-02-01', 4, 0.3);
  for (const s of [base, option]) {
    s.inputs.assumptions.confirmed = true;
    s.inputs.teams = [
      { id: 't', name: 'API', description: '', color: '#123456', archived: false, availability: 1 },
    ];
    s.inputs.positions = [
      {
        ...newPosition('t', '2027-01-01'),
        id: 'p',
        annualSalary: 120000,
        fte: 0.3333,
        employerPercent: 0,
      },
    ];
  }
  option.inputs.positions.push({
    ...newPosition('t', '2027-03-01'),
    id: 'hire',
    annualSalary: 120000,
    fte: 0.1,
    employerPercent: 0,
    endDate: '2027-04-30',
  });
  const cases = calculate(base, option);
  const result = compareScenarios('base', cases);
  expect(result.rows[1]).toMatchObject({
    endHeadcount: 1,
    endFte: 0.3333,
    sharedEndHeadcount: 2,
    sharedEndFte: 0.4333,
    comparableDelta: 2000.6,
  });
  const detail = comparisonMonthlyRows('base', cases);
  expect(detail.map((row) => row.Month)).toEqual([
    '2027-02',
    '2027-02',
    '2027-03',
    '2027-03',
    '2027-04',
    '2027-04',
  ]);
  const selected = detail.filter((row) => row['Scenario ID'] === 'option');
  expect(
    selected.map((row) => [
      row['Month-end headcount'],
      row['Month-end FTE'],
      row['Headcount delta vs active'],
      row['FTE delta vs active'],
      row['Comparable expense delta vs active USD'],
      row['Cumulative comparable delta vs active USD'],
    ]),
  ).toEqual([
    [1, 0.3333, 0, 0, 0.2, 0.2],
    [2, 0.4333, 1, 0.1, 1000.2, 1000.4],
    [2, 0.4333, 1, 0.1, 1000.2, 2000.6],
  ]);
  expect(JSON.parse(selected[0]!['Assumptions JSON'])).toEqual(option.inputs.assumptions);
  expect(selected[1]!['Assumptions JSON']).toBe('');
  const summary = comparisonSummaryRows('base', cases)[1]!;
  expect(summary['Shared end FTE']).toBe(0.4333);
  expect(summary['End FTE']).toBe(0.3333);
});

it('blocks misleading monthly and running deltas without hiding later priced months', () => {
  const base = plan('base', '2027-01-01', 3, 100);
  const option = plan('option', '2027-01-01', 3, 120);
  base.inputs.assumptions.confirmed = option.inputs.assumptions.confirmed = true;
  base.inputs.expenses[0]!.currency = 'CAD';
  base.inputs.assumptions.fx = { '2027-01': { CAD: 0.8 }, '2027-03': { CAD: 0.75 } };
  const rows = () =>
    comparisonMonthlyRows('base', calculate(base, option)).filter(
      (x) => x['Scenario ID'] === 'option',
    );
  expect(
    rows().map((x) => [
      x['Comparison status'],
      x['Comparable expense delta vs active USD'],
      x['Cumulative comparable delta vs active USD'],
      x['Cumulative comparison status'],
    ]),
  ).toEqual([
    ['Comparable', 40, 40, 'Comparable'],
    ['Missing costs', null, null, 'Missing costs'],
    ['Comparable', 45, null, 'Missing costs'],
  ]);
  option.inputs.assumptions.confirmed = false;
  expect(rows()[0]).toMatchObject({
    'Comparison status': 'Unconfirmed assumptions',
    'Comparable expense delta vs active USD': null,
  });
  option.inputs.assumptions.confirmed = true;
  option.kind = 'snapshot';
  option.snapshotEngineVersion = LEGACY_ENGINE_VERSION;
  expect(rows()[0]).toMatchObject({
    'Comparison status': 'Different versions',
    'Cumulative comparable delta vs active USD': null,
  });
  const disjoint = calculate(base, plan('later', '2028-01-01'));
  expect(comparisonMonthlyRows('base', disjoint)).toEqual([]);
  expect(comparisonSummaryRows('base', disjoint)[1]).toMatchObject({
    'Shared end FTE': null,
    'Shared end headcount': null,
  });
});

it('reconciles exported monthly comparison CSV with actual workbook cells, including withheld values', async () => {
  const base = plan('base', '2027-01-01', 2, 10.01);
  const alternative = plan('other', '2027-01-01', 2, 9.91);
  base.inputs.assumptions.confirmed = alternative.inputs.assumptions.confirmed = true;
  alternative.inputs.expenses[0]!.currency = 'EUR';
  alternative.inputs.assumptions.fx = { '2027-01': { EUR: 1 } };
  const cases = calculate(base, alternative);
  const exported = comparisonMonthlyRows('base', cases);
  const csv = Papa.parse<Record<string, string>>(csvString(exported), { header: true }).data;
  const book = new Excel.Workbook();
  await book.xlsx.load((await buildForecastWorkbook(base, cases[0]!.forecast, cases)) as any);
  const sheet = book.getWorksheet('Monthly comparison')!;
  const headers = sheet.getRow(1).values as string[];
  expect(sheet.rowCount).toBe(5);
  expect(csv[1]!['Comparable expense delta vs active USD']).toBe('-0.1');
  expect(csv[3]!['Comparable expense delta vs active USD']).toBe('');
  for (const [index, row] of exported.entries())
    for (const [key, value] of Object.entries(row)) {
      const cell = sheet.getRow(index + 2).getCell(headers.indexOf(key)).value;
      expect(cell).toBe(value);
      expect(String(cell ?? '')).toBe(csv[index]![key]);
    }
});
