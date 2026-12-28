// @vitest-environment jsdom
import React, { useState } from 'react';
import Excel from 'exceljs';
import Papa from 'papaparse';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { LOCAL_KEY } from '../src/data/repository';
import type { Scenario } from '../src/domain/types';

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  workbook: null as Uint8Array | null,
  download: vi.fn(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => mocks.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mocks.storage.set(key, value);
    },
  },
}));
vi.mock('../src/data/supabase', () => ({ supabase: null, CloudRepository: class {} }));
vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () =>
  Object.fromEntries(
    [
      'ArrowRight',
      'ArrowLeft',
      'Check',
      'X',
      'Archive',
      'Plus',
      'CalendarClock',
      'Copy',
      'Pencil',
      'UserPlus',
      'ArrowDownToLine',
      'LockKeyhole',
      'Download',
    ].map((name) => [name, () => null]),
  ),
);
vi.mock('expo-router', () => ({ router: { push: vi.fn() }, useLocalSearchParams: () => ({}) }));
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
vi.mock('../src/ui/FilePicker', () => ({ FilePicker: () => null }));
vi.mock('../src/domain/transfers', async (original) => {
  const actual = await original<typeof import('../src/domain/transfers')>();
  return {
    ...actual,
    download: mocks.download,
    // Replace only file delivery; the workbook uses the actual export implementation.
    exportWorkbook: async (...args: Parameters<typeof actual.buildForecastWorkbook>) => {
      mocks.workbook = await actual.buildForecastWorkbook(...args);
    },
  };
});
import { PlannerProvider, usePlanner } from '../src/data/PlannerContext';
import Teams from '../src/screens/Teams';
import Projects from '../src/screens/Projects';
import Hiring from '../src/screens/Hiring';
import Scenarios from '../src/screens/Scenarios';
import Settings from '../src/screens/Settings';

let current: ReturnType<typeof usePlanner>;
const screens = { Teams, Projects, Hiring, Scenarios, Settings };
function Workflow() {
  const planner = usePlanner();
  React.useLayoutEffect(() => {
    current = planner;
  }, [planner]);
  const [page, setPage] = useState<keyof typeof screens>('Teams');
  const Component = screens[page];
  return React.createElement(
    React.Fragment,
    null,
    ...Object.keys(screens).map((key) =>
      React.createElement(
        'button',
        {
          key,
          onClick: () => setPage(key as keyof typeof screens),
        },
        `Go to ${key}`,
      ),
    ),
    React.createElement(Component),
  );
}
async function mount(expectedId = 'baseline') {
  // Drain initial storage reads and scenario-change effects before operating the first form.
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      React.createElement(PlannerProvider, { children: React.createElement(Workflow) }),
    );
  });
  await waitFor(() => {
    expect(current.scenario?.id).toBe(expectedId);
    expect(current.loading).toBe(false);
    expect(current.forecast).toBeDefined();
  });
  return view;
}
async function fill(label: string, value: string) {
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
}
async function save(label = 'Save changes') {
  const previous = current.scenario!;
  const dialog = screen.getByRole('dialog');
  // Let the in-memory save and effects that enable the next action finish together.
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: label }));
  });
  await waitFor(() => {
    expect(dialog.isConnected).toBe(false);
    expect(current.saving).toBe(false);
    expect(current.saveUnconfirmed).toBe(false);
    if (label === 'Duplicate scenario' || label === 'Create snapshot') {
      expect(current.scenario?.id).toBeTruthy();
      expect(current.scenario?.id).not.toBe(previous.id);
    } else {
      expect(current.scenario?.id).toBe(previous.id);
      expect(current.scenario?.revision).toBe(previous.revision + 1);
    }
  });
}
beforeEach(() => {
  mocks.storage.clear();
  mocks.workbook = null;
  mocks.download.mockClear();
  const inputs = emptyInputs('2027-01-01');
  Object.assign(inputs.assumptions, {
    horizonMonths: 3,
    hiringLeadDays: 0,
    rampDays: 0,
    confirmed: true,
  });
  inputs.businessUnits = [{ id: 'bu', name: 'Commerce', owner: '' }];
  inputs.projectThemes = [{ id: 'growth', name: 'Growth', description: '' }];
  const scenario: Scenario = {
    id: 'baseline',
    workspaceId: 'workspace',
    name: 'Baseline',
    kind: 'plan',
    revision: 1,
    inputs,
    createdAt: '',
    updatedAt: '',
  };
  mocks.storage.set(
    LOCAL_KEY,
    JSON.stringify({
      workspace: { id: 'workspace', name: 'Planning', role: 'owner' },
      scenarios: [scenario],
      audit: [],
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps an unpriced role unpriced through a level edit, hiring and reload', async () => {
  const view = await mount();
  fireEvent.click(screen.getByRole('button', { name: 'New team' }));
  await fill('Team name', 'Payments');
  await save();
  fireEvent.click(screen.getByRole('button', { name: 'Go to Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Role defaults' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add role default' }));
  await fill('Role name', 'Engineer');
  await save();
  expect(current.scenario!.inputs.assumptions.roleDefaults[0]!.annualSalary).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  await fill('Level', 'L4');
  await save();
  expect(current.scenario!.inputs.assumptions.roleDefaults[0]).toMatchObject({
    annualSalary: null,
    level: 'L4',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Go to Hiring' }));
  fireEvent.click(screen.getByRole('button', { name: 'Propose hires' }));
  await fill('Expected start date', '2027-01-01');
  await save('Create proposals');
  expect(current.forecast!.monthlyCosts.every((m) => m.complete)).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Plan hire' }));
  await waitFor(() => expect(current.forecast!.monthlyCosts[0]!.complete).toBe(false));
  view.unmount();
  await mount();
  expect(current.scenario!.inputs.positions[0]).toMatchObject({
    annualSalary: null,
    role: 'Engineer',
    level: 'L4',
    status: 'planned',
  });
  expect(current.forecast!.monthlyCosts.map((m) => m.complete)).toEqual([false, false, false]);
});

it('reprices only the requested months, retains explicit overrides and flags a cleared rate after reload', async () => {
  const view = await mount();
  fireEvent.click(screen.getByRole('button', { name: 'New team' }));
  await fill('Team name', 'Payments');
  await save();
  fireEvent.click(screen.getByRole('button', { name: 'Add position' }));
  await fill('Start date', '2027-01-01');
  await fill('Annual full-time salary', '120000');
  await fill('Compensation currency', 'CAD');
  await save();
  expect(current.forecast!.monthlyCosts.every((m) => !m.complete)).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Exchange rates' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add currency' }));
  await fill('Source currency', 'cad');
  await fill('Default rate for blank months', '0.7');
  await fill('2027-02 rate', '0.75');
  await save();
  expect(current.forecast!.monthlyCosts.map((m) => m.total)).toEqual([7000, 7500, 7000]);
  fireEvent.click(screen.getByRole('button', { name: 'Edit CAD' }));
  await fill('2027-02 rate', '');
  await fill('2027-03 rate', '0.77');
  await save();
  view.unmount();
  await mount();
  expect(current.forecast!.monthlyCosts.map((m) => [m.total, m.complete])).toEqual([
    [7000, true],
    [0, false],
    [7700, true],
  ]);
});

it('connects team/project forms, staffing proposals, scenario copies and financial exports', async () => {
  const renderErrors = vi.spyOn(console, 'error');
  const view = await mount();
  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  await fill('Comparison view', 'delivery');
  fireEvent.click(screen.getByRole('button', { name: 'Export comparison CSV' }));
  expect(screen.getByRole('alert').textContent).toContain(
    'No team delivery estimates are available',
  );
  expect(mocks.download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Go to Teams' }));
  for (const name of ['API', 'Web']) {
    fireEvent.click(screen.getByRole('button', { name: 'New team' }));
    await fill('Team name', name);
    await fill('Project availability (%)', '50');
    await save();
    const team = current.scenario!.inputs.teams.find((t) => t.name === name)!;
    fireEvent.click(screen.getByRole('button', { name: 'Add position' }));
    await fill('Team', team.id);
    await fill('Planning status', 'current');
    await fill('Start date', '2027-01-01');
    await fill('Annual full-time salary', '120000');
    await save();
  }
  expect(current.forecast!.monthlyCosts.map((m) => m.total)).toEqual([20000, 20000, 20000]);
  const primary = current.scenario!.inputs.teams.find((t) => t.name === 'API')!;
  fireEvent.click(screen.getByRole('button', { name: 'Go to Projects' }));
  fireEvent.click(screen.getByRole('button', { name: 'New project' }));
  await fill('Project name', 'Checkout launch');
  await fill('Description', 'Increase checkout conversion');
  await fill('Business unit', 'bu');
  await fill('Primary project theme', 'growth');
  await fill('Engineering owner', 'Engineering owner');
  await fill('Product owner', 'Product owner');
  await fill('Primary team', primary.id);
  await fill('Start date', '2027-01-04');
  await fill('Target deadline', '2027-01-15');
  await fill('API sizing', 'custom');
  await fill('API person-weeks', '2');
  await fill('Web sizing', 'XS');
  await save();
  expect(current.scenario!.inputs.estimates.map((e) => e.personWeeks)).toEqual([2, 1]);
  expect(current.scenario!.inputs.projects[0]).toMatchObject({
    businessUnitId: 'bu',
    themeId: 'growth',
    primaryTeamId: primary.id,
    engineeringOwner: 'Engineering owner',
    productOwner: 'Product owner',
  });
  expect(current.forecast!.delivery.find((d) => d.teamId === primary.id)!.onTime).toBe(false);
  const gap = current.forecast!.staffingGaps.find((g) => g.teamId === primary.id)!;
  expect(gap.roundedHires).toBe(1);

  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate scenario' }));
  await fill('Scenario name', 'Staffed alternative');
  await save('Duplicate scenario');
  const alternativeId = current.scenario!.id;
  expect(alternativeId).not.toBe('baseline');

  fireEvent.click(screen.getByRole('button', { name: 'Go to Hiring' }));
  const proposal = screen
    .getAllByRole('button', { name: 'Build proposal' })
    .find((button) => button.getAttribute('aria-disabled') !== 'true')!;
  fireEvent.click(proposal);
  await fill('Role', 'Software engineer');
  await fill('Annual full-time salary', '120000');
  await save('Create proposals');
  expect(current.scenario!.inputs.positions.filter((p) => p.status === 'proposal')).toHaveLength(1);
  expect(current.forecast!.monthlyCosts.map((m) => m.total)).toEqual([20000, 20000, 20000]);
  expect(current.forecast!.delivery.find((d) => d.teamId === primary.id)!.onTime).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Plan hire' }));
  await waitFor(() => expect(current.forecast!.monthlyCosts[0]!.total).toBe(30000));
  expect(current.forecast!.monthlyCosts.map((m) => m.headcount)).toEqual([3, 3, 3]);
  expect(current.forecast!.delivery.every((d) => d.onTime)).toBe(true);
  expect(current.scenarios.find((s) => s.id === 'baseline')!.inputs.positions).toHaveLength(2);

  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  expect(screen.getByRole('cell', { name: '$60,000' })).toBeTruthy();
  expect(screen.getByRole('cell', { name: '$90,000' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Export comparison CSV' }));
  const summaryCSV = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(
    summaryCSV.map((row) => [
      row.Scenario,
      row['Shared-period known expense USD'],
      row['Known cost delta vs active USD'],
    ]),
  ).toEqual([
    ['Baseline', '60000', '-30000'],
    ['Staffed alternative', '90000', '0'],
  ]);
  expect(JSON.parse(summaryCSV[1]!['Assumptions JSON']!)).toEqual(
    current.scenario!.inputs.assumptions,
  );
  await fill('Comparison view', 'delivery');
  fireEvent.click(screen.getByRole('button', { name: 'Export comparison CSV' }));
  const deliveryCSV = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(deliveryCSV).toHaveLength(4);
  expect(
    deliveryCSV
      .filter((row) => row['Scenario ID'] === alternativeId)
      .every((row) => row['On time'] === 'Yes'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Export comparison XLSX' }));
  await waitFor(() => expect(mocks.workbook).not.toBeNull());
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(mocks.workbook as any);
  const comparison = workbook.getWorksheet('Comparison')!;
  const headers = comparison.getRow(1).values as string[];
  const totalColumn = headers.indexOf('Known expense USD');
  const nameColumn = headers.indexOf('Scenario');
  const amounts = new Map<string, number>();
  comparison.eachRow((row, index) => {
    if (index === 1) return;
    const name = String(row.getCell(nameColumn).value);
    amounts.set(name, (amounts.get(name) ?? 0) + Number(row.getCell(totalColumn).value));
  });
  expect(Object.fromEntries(amounts)).toEqual({ Baseline: 60000, 'Staffed alternative': 90000 });
  const summary = workbook.getWorksheet('Comparison summary')!;
  const summaryHeaders = summary.getRow(1).values as string[];
  summaryCSV.forEach((row, index) =>
    expect(
      summary.getRow(index + 2).getCell(summaryHeaders.indexOf('Shared-period known expense USD'))
        .value,
    ).toBe(Number(row['Shared-period known expense USD'])),
  );
  expect(workbook.getWorksheet('Comparison delivery')!.rowCount).toBe(5);
  expect(workbook.getWorksheet('Assumptions')!.rowCount).toBeGreaterThan(10);

  fireEvent.click(screen.getByRole('button', { name: 'Create snapshot' }));
  await fill('Scenario name', 'Leadership review');
  await save('Create snapshot');
  expect(current.canEdit).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Teams' }));
  expect(screen.getByRole('button', { name: 'Add position' }).getAttribute('aria-disabled')).toBe(
    'true',
  );
  const snapshotId = current.scenario!.id;
  view.unmount();
  await mount(snapshotId);
  expect(current.scenario!.kind).toBe('snapshot');
  expect(current.forecast!.monthlyCosts.at(-1)!.cumulative).toBe(90000);
  expect(current.scenarios).toHaveLength(3);
  expect((await current.repo.audit('workspace')).length).toBeGreaterThan(5);
  await act(async () => current.selectScenario(alternativeId));
  expect(current.canEdit).toBe(true);
  expect(renderErrors).not.toHaveBeenCalled();
});

it('isolates two current plans from a disjoint snapshot and exports the selected period without changing stored plans', async () => {
  const stored = mocks.storage.get(LOCAL_KEY)!;
  const data = JSON.parse(stored);
  const baseline: Scenario = data.scenarios[0];
  baseline.inputs.assumptions.horizonMonths = 9;
  const option = structuredClone(baseline);
  option.id = 'alternate';
  option.name = 'Alternative';
  option.inputs.assumptions.startDate = '2027-02-01';
  option.inputs.expenses.push({
    id: 'fee',
    name: 'Software',
    amount: 10.15,
    currency: 'CAD',
    category: 'Software',
    startDate: '2027-02-01',
    endDate: null,
    teamId: null,
    cadence: 'monthly',
  });
  option.inputs.assumptions.fx = { '2027-03': { CAD: 1 } };
  const snapshot = structuredClone(baseline);
  snapshot.id = 'archived';
  snapshot.name = 'Alternative';
  snapshot.kind = 'snapshot';
  snapshot.inputs.assumptions.startDate = '2025-01-01';
  data.scenarios.push(option, snapshot);
  const before = JSON.stringify(data);
  mocks.storage.set(LOCAL_KEY, before);
  await mount();
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  click('Go to Scenarios');
  expect(screen.getByText(/No shared months/)).toBeTruthy();
  expect(screen.getByRole('option', { name: /Alternative · #3 · 2025-01/ })).toBeTruthy();
  await fill('Comparison view', 'monthly');
  click('Export comparison CSV');
  expect(screen.getByRole('alert').textContent).toMatch(/shared months/);
  expect(mocks.download).not.toHaveBeenCalled();
  await fill('Compare with', 'alternate');
  expect(screen.getByText(/2027-02 to 2027-09 · 8 shared months/)).toBeTruthy();
  expect(screen.getByText('Earlier costs missing')).toBeTruthy();
  expect(
    screen.getByRole('row', { name: /2027-03 Alternative · #2.*\$10.15.*\$10.15.*—/ }),
  ).toBeTruthy();
  expect(screen.queryByText('Read-only snapshot')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  click('Next rows');
  expect(screen.getByText(/Rows 13–16 of 16/)).toBeTruthy();
  expect(screen.queryByText('Earlier costs missing')).toBeNull();
  click('Previous rows');
  expect(screen.getByText('Earlier costs missing')).toBeTruthy();
  click('Export comparison CSV');
  const csv = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(csv).toHaveLength(16);
  expect([...new Set(csv.map((row) => row['Scenario ID']))]).toEqual(['baseline', 'alternate']);
  expect(csv[3]).toMatchObject({
    Month: '2027-03',
    'Comparable expense delta vs active USD': '10.15',
    'Cumulative comparable delta vs active USD': '',
  });
  click('Export comparison XLSX');
  await waitFor(() => expect(mocks.workbook).not.toBeNull());
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(mocks.workbook as any);
  expect(workbook.getWorksheet('Monthly comparison')!.rowCount).toBe(17);
  expect(workbook.getWorksheet('Comparison summary')!.rowCount).toBe(3);
  expect(workbook.getWorksheet('Comparison')!.rowCount).toBe(19);
  expect(JSON.stringify(workbook.getWorksheet('Assumptions')!.getSheetValues())).not.toContain(
    '[archived]',
  );
  await fill('Compare with', '');
  expect(screen.getByText(/No shared months/)).toBeTruthy();
  expect(mocks.storage.get(LOCAL_KEY)).toBe(before);
});

it('preserves fractional FTE and committed contractor pay before and after planning a hire', async () => {
  await mount();
  await act(async () =>
    current.update((d) => {
      d.teams.push({
        id: 'ops',
        name: 'Operations',
        description: '',
        availability: 1,
        color: '#234501',
        archived: false,
      });
      d.positions.push({
        ...newPosition('ops', '2027-01-01'),
        id: 'hourly',
        role: 'Hourly analyst',
        kind: 'contractor',
        status: 'proposal',
        fte: 0.375,
        hourlyRate: 85.25,
        paidHoursPerWeek: 15,
        contractorMode: 'hourly',
      });
      d.positions.push({
        ...newPosition('ops', '2027-01-01'),
        id: 'fixed',
        role: 'Fixed analyst',
        kind: 'contractor',
        status: 'proposal',
        fte: 0.75,
        monthlyFee: 4100.05,
        contractorMode: 'monthly',
      });
    }),
  );
  const hourly = screen.getByRole('row', { name: /Hourly analyst/ });
  expect(within(hourly).getByText('0.375')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Go to Hiring' }));
  const proposal = screen.getByRole('row', { name: /Hourly analyst/ });
  expect(proposal.textContent).toContain('0.375 FTE');
  expect(proposal.textContent).toContain('85.25 USD/hr');
  expect(proposal.textContent).toContain('15 paid hours/week');
  expect(screen.getByRole('row', { name: /Fixed analyst/ }).textContent).toContain(
    '4,100.05 USD/mo',
  );
  expect(current.forecast!.monthlyCosts[0]!.total).toBe(0);
  await act(async () =>
    fireEvent.click(within(proposal).getByRole('button', { name: 'Plan hire' })),
  );
  const planned = screen.getByRole('row', { name: /Hourly analyst/ });
  expect(planned.textContent).toContain('0.375 FTE');
  expect(planned.textContent).toContain('85.25 USD/hr');
  expect(current.forecast!.monthlyCosts[0]!).toMatchObject({
    headcount: 1,
    fte: 0.375,
    total: 5370.75,
  });
});

it('warns only comparisons containing an unconfirmed plan and reconciles the actual saved revision', async () => {
  const data = JSON.parse(mocks.storage.get(LOCAL_KEY)!) as { scenarios: Scenario[] };
  const base = data.scenarios[0]!;
  data.scenarios.push(
    { ...base, id: 'option', name: 'Expansion' },
    { ...base, id: 'other', name: 'No hires' },
  );
  mocks.storage.set(LOCAL_KEY, JSON.stringify(data));
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  // Another session advanced just the baseline while this view was open.
  base.name = 'Updated elsewhere';
  base.revision++;
  mocks.storage.set(LOCAL_KEY, JSON.stringify(data));
  await act(async () => {
    await expect(current.rename('My edit')).rejects.toThrow('REVISION_CONFLICT');
  });
  const warning = /Comparisons and downloads still use the last loaded revisions of Baseline/;
  expect(screen.getByText(warning)).toBeTruthy();
  act(() => current.selectScenario('option'));
  expect(current.saveUnconfirmed).toBe(false);
  expect(screen.getByText(warning)).toBeTruthy();
  await fill('Compare with', 'other');
  expect(screen.queryByText(warning)).toBeNull();
  await fill('Compare with', 'baseline');
  expect(screen.getByText(warning)).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Reload comparisons' }));
  });
  await waitFor(() => expect(current.loading).toBe(false));
  expect(current.scenario?.id).toBe('option');
  expect(current.scenarios[0]).toMatchObject({ revision: 2, name: 'Updated elsewhere' });
  expect(screen.queryByText(warning)).toBeNull();
  expect(current.unconfirmedScenarioIds.size).toBe(0);
});
