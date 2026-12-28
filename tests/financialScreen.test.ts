// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Papa from 'papaparse';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';
const mocks = vi.hoisted(() => ({ planner: {} as any, download: vi.fn() }));
vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () => ({
  ArrowDownToLine: () => null,
  ArrowRight: () => null,
  Plus: () => null,
  Check: () => null,
  X: () => null,
}));
vi.mock('../src/data/PlannerContext', () => ({ usePlanner: () => mocks.planner }));
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
vi.mock('../src/domain/transfers', async (original) => ({
  ...(await original<object>()),
  download: mocks.download,
}));
import Financial from '../src/screens/Financial';
import { TeamSpendBreakdown } from '../src/ui/TeamSpendBreakdown';

function setPlan(id: string, teamId: string, salary: number) {
  const inputs = emptyInputs('2028-01-01');
  inputs.assumptions.horizonMonths = 1;
  inputs.teams = [
    {
      id: teamId,
      name: teamId,
      description: '',
      color: '#123456',
      availability: 0.5,
      archived: false,
    },
  ];
  inputs.positions = [
    {
      ...newPosition(teamId, '2028-01-01'),
      id: 'seat',
      annualSalary: salary,
      status: 'current',
      rampDays: 0,
    },
  ];
  mocks.planner = {
    scenario: { id, name: id, inputs, revision: 3, kind: 'plan' },
    forecast: calculateForecast(inputs),
    canEdit: true,
    update: vi.fn(),
  };
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('resets team filters and open expense forms when switching scenarios, and exports the displayed costs', async () => {
  setPlan('First', 'Team A', 120000);
  const view = render(React.createElement(Financial));
  fireEvent.change(screen.getByRole('combobox', { name: 'Financial team filter' }), {
    target: { value: 'Team A' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  expect(await screen.findByRole('dialog')).toBeTruthy();
  setPlan('Second', 'Team B', 240000);
  view.rerender(React.createElement(Financial));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(
    (screen.getByRole('combobox', { name: 'Financial team filter' }) as HTMLSelectElement).value,
  ).toBe('all');
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  const rows = Papa.parse<Record<string, string>>(mocks.download.mock.calls[0]![0], {
    header: true,
  }).data;
  expect(rows[0]?.['Known expense USD']).toBe('20000');
  expect(rows[0]?.Complete).toBe('Yes');
  expect(rows[0]?.['Scenario ID']).toBe('Second');
  expect(rows[0]?.Revision).toBe('3');
  expect(rows[0]?.['Team scope']).toBe('All teams');
  expect(rows[0]?.['Period aggregation']).toBe('month');
  expect(rows[0]?.['Assumptions confirmed']).toBe('No');
  expect(JSON.parse(rows[0]!['Assumptions JSON']!)).toEqual(
    mocks.planner.scenario.inputs.assumptions,
  );
  expect(mocks.download.mock.calls[0]![1]).toBe('Second-financial-forecast.csv');
});

it('includes the selected team, period, revision and assumptions in a scoped financial CSV', () => {
  setPlan('Plan', 'Team A', 120000);
  render(React.createElement(Financial));
  fireEvent.change(screen.getByRole('combobox', { name: 'Financial team filter' }), {
    target: { value: 'Team A' },
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'Financial period' }), {
    target: { value: 'quarter' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  const row = Papa.parse<Record<string, string>>(mocks.download.mock.calls[0]![0], { header: true })
    .data[0]!;
  expect(row.Period).toBe('2028 Q1');
  expect(row['Known expense USD']).toBe('10000');
  expect(row['Team scope ID']).toBe('Team A');
  expect(row['Team scope']).toBe('Team A');
  expect(row['Period aggregation']).toBe('quarter');
  expect(row['Forecast months']).toBe('1');
  expect(row['Reporting currency']).toBe('USD');
  fireEvent.click(screen.getByRole('button', { name: 'Export monthly detail CSV' }));
  const detail = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(detail[0]).toMatchObject({
    Month: '2028-01',
    'Team ID': 'Team A',
    'Source type': 'position',
    'Source ID': 'seat',
    'Known expense USD': '10000',
  });
  expect(JSON.parse(detail[0]!['Assumptions JSON']!)).toEqual(
    mocks.planner.scenario.inputs.assumptions,
  );
});

it('explains empty monthly cost detail without producing an empty file', () => {
  setPlan('Plan', 'Team A', 120000);
  render(React.createElement(Financial));
  fireEvent.change(screen.getByRole('combobox', { name: 'Financial team filter' }), {
    target: { value: 'shared' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Export monthly detail CSV' }));
  expect(screen.getByRole('alert').textContent).toContain('No monthly cost lines are available');
  expect(mocks.download).not.toHaveBeenCalled();
});

it('falls back to all teams if the filtered team is removed from the current plan', () => {
  setPlan('Plan', 'Team A', 120000);
  const view = render(React.createElement(Financial));
  fireEvent.change(screen.getByRole('combobox', { name: 'Financial team filter' }), {
    target: { value: 'Team A' },
  });
  setPlan('Plan', 'Team B', 240000);
  view.rerender(React.createElement(Financial));
  expect(
    (screen.getByRole('combobox', { name: 'Financial team filter' }) as HTMLSelectElement).value,
  ).toBe('all');
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  expect(
    Papa.parse<Record<string, string>>(mocks.download.mock.calls[0]![0], { header: true })
      .data[0]?.['Known expense USD'],
  ).toBe('20000');
});

it('keeps partial cumulative balances visible after a period recovers, scoped to the selected team', () => {
  setPlan('Partial costs', 'Team A', 120000.06);
  const inputs = mocks.planner.scenario.inputs;
  inputs.assumptions.horizonMonths = 2;
  inputs.expenses = [
    {
      id: 'shared',
      name: 'Shared fee',
      teamId: null,
      category: 'Software',
      amount: 200,
      currency: 'CAD',
      startDate: '2028-01-01',
      endDate: null,
      cadence: 'once',
    },
  ];
  mocks.planner.forecast = calculateForecast(inputs);
  render(React.createElement(Financial));
  expect(screen.getByRole('alert').textContent).toContain('Missing CAD → USD rate for 2028-01.');
  expect(screen.getByText('$20,000.02 · partial')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  const rows = Papa.parse<Record<string, string>>(mocks.download.mock.calls[0]![0], {
    header: true,
  }).data;
  expect(rows[0]).toMatchObject({
    Complete: 'No',
    'Cumulative complete': 'No',
    'Known expense USD': '10000.01',
  });
  expect(rows[1]).toMatchObject({
    Complete: 'Yes',
    'Cumulative complete': 'No',
    'Cumulative known USD': '20000.02',
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'Financial table view' }), {
    target: { value: 'categories' },
  });
  expect(screen.getByText('Known costs only')).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox', { name: 'Financial team filter' }), {
    target: { value: 'Team A' },
  });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('Known costs only')).toBeNull();
  expect(screen.getAllByText('$10,000.01').length).toBeGreaterThan(1);
});

it('keeps assumption review distinct from complete pricing for snapshots and plans', () => {
  setPlan('Source', 'API', 120000);
  const view = render(React.createElement(Financial));
  expect(screen.getByText(/Draft forecast.*review and confirm/)).toBeTruthy();
  expect(screen.getByText('Complete')).toBeTruthy();
  mocks.planner.scenario.kind = 'snapshot';
  view.rerender(React.createElement(Financial));
  expect(screen.getByText(/duplicate this snapshot/)).toBeTruthy();
  mocks.planner.scenario.inputs.assumptions.confirmed = true;
  view.rerender(React.createElement(Financial));
  expect(screen.queryByText(/Draft forecast/)).toBeNull();
});

it('shows and exports the covered months of a priced partial year without annualizing', () => {
  setPlan('Rolling', 'Team A', 120000);
  const { inputs } = mocks.planner.scenario;
  inputs.assumptions.startDate = '2028-11-01';
  inputs.assumptions.horizonMonths = 3;
  inputs.assumptions.confirmed = true;
  inputs.positions[0].endDate = '2028-12-31';
  mocks.planner.forecast = calculateForecast(inputs);
  render(React.createElement(Financial));
  fireEvent.change(screen.getByLabelText('Financial period'), { target: { value: 'year' } });
  expect(screen.getByText('2 of 12 months')).toBeTruthy();
  expect(screen.getByText('1 of 12 months')).toBeTruthy();
  expect(screen.getByText('2028-11 – 2028-12')).toBeTruthy();
  expect(screen.getByText(/only part of a calendar year/)).toBeTruthy();
  expect(screen.getAllByText('Complete')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  const rows = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    Period: '2028',
    'First covered month': '2028-11',
    'Last covered month': '2028-12',
    'Months included': '2',
    'Months in calendar period': '12',
    'Full calendar period': 'No',
    Complete: 'Yes',
    'Known expense USD': '20000',
    'Month-end FTE': '1',
  });
  expect(rows[1]).toMatchObject({
    Period: '2029',
    'Months included': '1',
    'Month-end FTE': '0',
    'Known expense USD': '0',
    'Cumulative known USD': '20000',
  });
  fireEvent.change(screen.getByLabelText('Financial period'), { target: { value: 'month' } });
  expect(screen.queryByText(/only part of a calendar/)).toBeNull();
});

it('marks a partially priced category and leaves the entirely unpriced scope blank in CSV', () => {
  setPlan('Pricing', 'Team A', 120000);
  const { inputs } = mocks.planner.scenario;
  inputs.assumptions.horizonMonths = 3;
  const fee = {
    id: 'fee',
    teamId: null,
    name: 'Subscription',
    currency: 'CAD',
    category: 'Software',
    amount: 250,
    cadence: 'once',
    startDate: '2028-01-01',
    endDate: null,
  };
  inputs.expenses = [fee, { ...fee, id: 'seat', teamId: 'Team A', amount: 0.07, currency: 'USD' }];
  mocks.planner.forecast = calculateForecast(inputs);
  render(React.createElement(Financial));
  fireEvent.change(screen.getByLabelText('Financial period'), { target: { value: 'quarter' } });
  fireEvent.change(screen.getByLabelText('Financial table view'), {
    target: { value: 'categories' },
  });
  expect(screen.queryByText(/only part of a calendar/)).toBeNull();
  expect(screen.getByText('$0.07 · partial')).toBeTruthy();
  const exported = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
    return Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
      header: true,
    }).data[0]!;
  };
  expect(exported()).toMatchObject({
    Period: '2028 Q1',
    'Full calendar period': 'Yes',
    Complete: 'No',
    Software: '0.07',
    'Incomplete categories': 'Software',
    'Known expense USD': '30000.07',
  });
  fireEvent.change(screen.getByLabelText('Financial team filter'), { target: { value: 'shared' } });
  expect(screen.getByText('Unpriced')).toBeTruthy();
  expect(exported()).toMatchObject({
    Software: '',
    'Incomplete categories': 'Software',
    Complete: 'No',
  });
  fireEvent.change(screen.getByLabelText('Financial team filter'), { target: { value: 'Team A' } });
  expect(screen.queryByText('Unpriced')).toBeNull();
  expect(exported()).toMatchObject({
    Software: '0.07',
    'Incomplete categories': '',
    Complete: 'Yes',
  });
});

it('names each financial table, exposes row headings and supports scrolling without moving focus', () => {
  setPlan('FY', 'Team A', 120000);
  const inputs = mocks.planner.scenario.inputs;
  inputs.positions[0].fte = 0.7525;
  inputs.expenses.push({
    id: 'fee',
    name: 'Tools',
    teamId: null,
    category: 'Software',
    amount: 0.02,
    currency: 'USD',
    cadence: 'monthly',
    startDate: '2028-01-01',
    endDate: null,
  });
  mocks.planner.forecast = calculateForecast(inputs);
  render(React.createElement(Financial));
  expect(screen.getByRole('table', { name: 'Monthly summary · All teams · USD' })).toBeTruthy();
  expect(screen.getByRole('table', { name: 'Additional expenses' })).toBeTruthy();
  expect(screen.getByRole('rowheader', { name: '2028-01' })).toBeTruthy();
  expect(screen.getByRole('cell', { name: '0.7525' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Financial period'), { target: { value: 'quarter' } });
  fireEvent.change(screen.getByLabelText('Financial team filter'), { target: { value: 'Team A' } });
  fireEvent.change(screen.getByLabelText('Financial table view'), {
    target: { value: 'categories' },
  });
  const table = screen.getByRole('table', { name: 'Quarterly cost categories · Team A · USD' });
  const region = screen.getByRole('region', { name: /Scroll financial forecast/ });
  expect(region.contains(table)).toBe(true);
  expect(screen.getByRole('rowheader', { name: /2028 Q1.*1 of 3 months/ })).toBeTruthy();
  Object.defineProperties(region, { scrollWidth: { value: 1850 }, clientWidth: { value: 750 } });
  region.focus();
  expect(document.activeElement).toBe(region);
  fireEvent.keyDown(region, { key: 'ArrowRight' });
  expect(region.scrollLeft).toBeGreaterThan(0);
  fireEvent.keyDown(region, { key: 'ArrowLeft' });
  expect(region.scrollLeft).toBe(0);
  fireEvent.keyDown(region, { key: 'End' });
  expect(region.scrollLeft).toBe(1100);
  fireEvent.keyDown(region, { key: 'Home', ctrlKey: true });
  expect(region.scrollLeft).toBe(1100);
  fireEvent.keyDown(region, { key: 'Home' });
  expect(region.scrollLeft).toBe(0);
  expect(document.activeElement).toBe(region);
});

it('labels missing and partial team and shared costs when collapsed and expanded', () => {
  const teams = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: 'team' + i, name: 'Team ' + i, value: 10 })),
    { id: 'half', name: 'Partial spending', value: 2.01, incomplete: true },
    { id: 'none', name: 'No FX', value: 0, incomplete: true },
  ];
  const { rerender } = render(
    React.createElement(TeamSpendBreakdown, { teams, shared: 0, sharedIncomplete: true }),
  );
  expect(screen.getByText('$52.01 · partial')).toBeTruthy();
  expect(screen.getByText('2 other teams')).toBeTruthy();
  expect(screen.getByText('$2.01 · partial')).toBeTruthy();
  expect(screen.getByText('Shared costs')).toBeTruthy();
  expect(screen.getByText('Unpriced')).toBeTruthy();
  expect(screen.getByText(/share of known spend/)).toBeTruthy();
  fireEvent.click(screen.getByText('Show all 7 teams'));
  expect(screen.getByText('No FX')).toBeTruthy();
  expect(screen.getAllByText('Unpriced')).toHaveLength(2);
  expect(screen.getByText('$2.01 · partial')).toBeTruthy();
  expect(screen.queryByText('0%')).toBeNull();
  rerender(
    React.createElement(TeamSpendBreakdown, { teams: [], shared: 0, sharedIncomplete: true }),
  );
  expect(screen.getAllByText('Unpriced')).toHaveLength(2);
  expect(screen.queryByText('$0')).toBeNull();
});

it('shows fractional closing contracts on screen and in the exported table without rounding them away', () => {
  setPlan('Staffing', 'Team A', 120000);
  const inputs = mocks.planner.scenario.inputs;
  inputs.assumptions.horizonMonths = 2;
  inputs.positions[0].fte = 0.33335;
  inputs.changes = [
    { id: 'part-time', positionId: 'seat', effectiveDate: '2028-02-01', fte: 0.00004 },
  ];
  mocks.planner.forecast = calculateForecast(inputs);
  render(React.createElement(Financial));
  expect(screen.getByRole('cell', { name: '0.33335' })).toBeTruthy();
  expect(screen.getByRole('cell', { name: '0.00004' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  const rows = Papa.parse<Record<string, string>>(mocks.download.mock.calls[0]![0], {
    header: true,
    skipEmptyLines: true,
  }).data;
  expect(rows.map((row) => row['Month-end FTE'])).toEqual(['0.33335', '0.00004']);
});
