// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Papa from 'papaparse';
import Decimal from 'decimal.js';
import { roadmapFixture } from './support/roadmapFixture';
import type { Scenario } from '../src/domain/types';
import { LOCAL_KEY } from '../src/data/repository';

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  params: {} as Record<string, string>,
  push: vi.fn(),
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
vi.mock('expo-router', () => ({
  router: { push: mocks.push },
  useLocalSearchParams: () => mocks.params,
}));
vi.mock('lucide-react-native', () =>
  Object.fromEntries(
    ['ArrowRight', 'ArrowLeft', 'Archive', 'Check', 'Download', 'Plus', 'X'].map((key) => [
      key,
      () => null,
    ]),
  ),
);
vi.mock('react-native-svg', () =>
  Object.fromEntries(
    ['default', 'Circle', 'G', 'Line', 'Path', 'Text', 'Rect'].map((key) => [key, () => null]),
  ),
);
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
vi.mock('../src/domain/transfers', async (original) => ({
  ...(await original<object>()),
  download: mocks.download,
}));
import { PlannerProvider, usePlanner } from '../src/data/PlannerContext';
import Roadmap from '../src/screens/Roadmap';
import Planning from '../src/screens/Planning';
import Projects from '../src/screens/Projects';

let current: ReturnType<typeof usePlanner>;
function Screen({ page }: { page: React.ComponentType }) {
  current = usePlanner();
  return current.forecast ? React.createElement(page) : null;
}
async function mount(page: React.ComponentType, params: Record<string, string> = {}) {
  mocks.params = params;
  const view = render(
    React.createElement(PlannerProvider, { children: React.createElement(Screen, { page }) }),
  );
  await waitFor(() => expect(current.forecast).toBeDefined());
  return view;
}
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
async function save() {
  await act(async () => click('Save changes'));
  expect(screen.queryByRole('dialog')).toBeNull();
}
function csv(label: string) {
  mocks.download.mockClear();
  click(label);
  expect(mocks.download).toHaveBeenCalledOnce();
  const result = Papa.parse<Record<string, string>>(mocks.download.mock.calls[0]![0], {
    header: true,
    skipEmptyLines: true,
  });
  expect(result.errors).toEqual([]);
  return result.data;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.storage.clear();
  const inputs = roadmapFixture();
  inputs.businessUnits = [{ id: 'commerce', name: 'Commerce', owner: 'Jamie' }];
  inputs.projectThemes = [{ id: 'growth', name: 'Growth', description: 'Expand checkout' }];
  Object.assign(inputs.projects[0]!, {
    businessUnitId: 'commerce',
    themeId: 'growth',
    budgetUSD: 42000.01,
  });
  const scenario: Scenario = {
    id: 'plan',
    workspaceId: 'demo',
    name: 'Launch',
    kind: 'plan',
    revision: 1,
    inputs,
    createdAt: '',
    updatedAt: '',
  };
  mocks.storage.set(
    LOCAL_KEY,
    JSON.stringify({
      workspace: { id: 'demo', name: 'Studio', role: 'owner' },
      scenarios: [scenario],
      audit: [],
    }),
  );
});
afterEach(cleanup);

it('flags earlier missing pricing after scrolling out of the month, then reconciles the corrected forecast and team filter', async () => {
  await mount(Roadmap);
  await act(async () =>
    current.update((d) => {
      Object.assign(d.expenses[0]!, { currency: 'CAD', cadence: 'once', amount: 1000.04 });
      d.positions[0]!.annualSalary = 120000.12;
    }),
  );
  fill('Roadmap start month', '2027-02');
  fill('Roadmap spending chart', 'cumulative');
  click('Show monthly projection table');
  expect(screen.getByText(/Cumulative spend is incomplete/)).toBeTruthy();
  expect(screen.getByText('$40,000.02 · partial')).toBeTruthy();
  expect(screen.getAllByText('Incomplete')).toHaveLength(2);
  const rows = csv('Export projections CSV');
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    Month: '2027-02',
    Complete: 'Yes',
    'Cumulative complete': 'No',
    'Known cost USD': '20000.01',
    'Cumulative known USD since forecast start': '40000.02',
  });
  fill('Roadmap team', 'platform');
  expect(screen.queryByText(/Cumulative spend is incomplete/)).toBeNull();
  expect(csv('Export projections CSV')[0]).toMatchObject({
    'Cumulative complete': 'Yes',
    'Cumulative known USD since forecast start': '20000.02',
  });
  fill('Roadmap team', 'all');
  await act(async () =>
    current.update((d) => {
      d.assumptions.fx['2027-01'] = { CAD: 0.75 };
    }),
  );
  expect(screen.queryByText(/Cumulative spend is incomplete/)).toBeNull();
  expect(csv('Export projections CSV')[0]).toMatchObject({
    'Cumulative complete': 'Yes',
    'Cumulative known USD since forecast start': '40750.05',
  });
});

it('keeps both contributions visible on a grouped roadmap and drills into the selected project and month', async () => {
  await mount(Roadmap);
  fill('Roadmap timeline scale', 'quarter');
  fill('Roadmap grouping', 'team');
  fill('Roadmap business unit', 'commerce');
  fill('Roadmap theme', 'growth');
  const rows = csv('Export roadmap CSV');
  expect(rows.map((r) => [r.Project, r.Team, r['Remaining estimate person-weeks']])).toEqual([
    ['Alpha', 'CORE · Platform', '2'],
    ['Alpha', 'SUP · Support', '4'],
  ]);
  fill('Roadmap team', 'support');
  fill('Roadmap display', 'table');
  click('Alpha');
  expect(screen.getByText('Engineering owner')).toBeTruthy();
  click('Adjust resource allocation');
  expect(mocks.push).toHaveBeenCalledWith({
    pathname: '/resources',
    params: { projectId: 'Alpha', teamId: 'support' },
  });
  fireEvent.click(screen.getAllByRole('button', { name: /Inspect capacity/ })[1]!);
  click('Explore team resources');
  expect(mocks.push).toHaveBeenCalledWith({
    pathname: '/resources',
    params: { teamId: 'support', month: '2027-02' },
  });
  fill('Inspect projection month', '2027-03');
  expect(csv('Export projections CSV').at(-1)).toMatchObject({
    Scope: 'SUP · Support',
    'Cumulative forecast project completions': '1',
    'Known cost USD': '10000',
  });
});

it('persists the dependency estimate, updates milestone timing and keeps payroll unchanged after reopening the plan', async () => {
  const view = await mount(Projects);
  fill('Group projects by', 'team');
  const team = within(screen.getByRole('region', { name: 'Support projects' }));
  expect(team.getByText('4 person-wks')).toBeTruthy();
  fireEvent.click(team.getByRole('button', { name: 'Edit effort' }));
  fill('Team sizing', 'custom');
  fill('Team person-weeks', '1');
  fill('Team deliverable', 'Reporting endpoint');
  await save();
  expect(current.forecast!.monthlyCosts.at(-1)!.cumulative).toBe(63000);
  view.unmount();
  await mount(Projects, { projectId: 'Alpha' });
  expect(screen.getByText('Delivery timeline')).toBeTruthy();
  expect(screen.getByText('Reporting endpoint')).toBeTruthy();
  expect(screen.getByText('3 person-weeks')).toBeTruthy();
  expect(csv('Export milestones')).toContainEqual(
    expect.objectContaining({ Milestone: 'API ready', 'Forecast date': '2027-01-08' }),
  );
});

it('reconciles allocated investment to filtered business units and themes without counting shared costs twice', async () => {
  await mount(Planning, { tab: 'portfolio' });
  fill('Business unit', 'commerce');
  fill('Project theme', 'growth');
  fill('Capacity month', '2027-02');
  click('Save this view');
  fill('View name', 'Checkout funding');
  await save();
  fill('Project theme', 'all');
  click('Checkout funding');
  expect((screen.getByLabelText('Project theme') as HTMLSelectElement).value).toBe('growth');
  const byUnit = csv('Export filtered rollup').find((r) => r.Group === 'Commerce')!;
  expect(byUnit).toMatchObject({
    Projects: '1',
    'Active remaining PW': '6',
    'Set budgets USD': '42000.01',
  });
  fill('Investment grouping', 'theme');
  expect(csv('Export filtered rollup')).toContainEqual({ ...byUnit, Group: 'Growth' });
  const ledger = csv('Export all cost allocations');
  const sum = (rows: typeof ledger) =>
    rows.reduce((n, r) => n.add(r['Known USD']!), new Decimal(0)).toNumber();
  expect(sum(ledger.filter((r) => r.Project === 'Alpha'))).toBe(
    Number(byUnit['Known allocated USD']),
  );
  expect(sum(ledger.filter((r) => r.Team === 'Shared'))).toBe(3000);
  expect(sum(ledger)).toBe(63000);
  expect(screen.getByText('Total: $63,000')).toBeTruthy();
});

it('requires approval before baseline capture and shows drift after a remaining-work update', async () => {
  await mount(Planning);
  fill('Review project', 'Alpha');
  click('Capture baseline');
  await act(async () => click('Save changes'));
  expect(screen.getByText('Confirm approval before capturing the baseline.')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox'));
  await save();
  fireEvent.click(screen.getAllByRole('button', { name: 'Check in' })[1]!);
  fill('Remaining person-weeks', '1');
  await save();
  const alpha = csv('Export review').find((r) => r.Project === 'Alpha');
  expect(alpha).toMatchObject({
    'Baseline completion': '2027-01-29',
    'Forecast completion': '2027-01-15',
    'Remaining PW': '3',
    'Drift days': '-14',
  });
});

it('reduces available capacity through an override and leave, then restores it without changing pay', async () => {
  await mount(Planning, { tab: 'capacity' });
  const capacity = () =>
    current.forecast!.capacity.find((c) => c.month === '2027-01' && c.teamId === 'platform')!
      .personWeeks;
  expect(capacity()).toBeCloseTo(4.2);
  click('Set monthly availability');
  fill('Project availability (%)', '50');
  fill('Reason', 'On call');
  await save();
  expect(capacity()).toBeCloseTo(2.1);
  click('Add exception');
  fill('First day', '2027-01-04');
  fill('Last day (inclusive)', '2027-01-08');
  fill('Remaining capacity (%)', '0');
  fill('Reason', 'Leave');
  await save();
  expect(capacity()).toBeCloseTo(1.6);
  expect(current.forecast!.monthlyCosts[0]!.total).toBe(21000);
  for (let i = 0; i < 2; i++)
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!));
  expect(capacity()).toBeCloseTo(4.2);
  expect(current.forecast!.monthlyCosts.at(-1)!.cumulative).toBe(63000);
});

it('shows the same quarter-time position in the roadmap, the month drill-down and the export', async () => {
  await mount(Roadmap);
  await act(async () =>
    current.update((d) => {
      d.positions[0]!.fte = 0.25;
    }),
  );
  fill('Roadmap team', 'platform');
  click('Show monthly projection table');
  expect(screen.getByText('1 / 0.25')).toBeTruthy();
  expect(screen.getAllByRole('cell', { name: '0.25' }).length).toBeGreaterThanOrEqual(3);
  expect(csv('Export projections CSV').every((r) => r.FTE === '0.25')).toBe(true);
});
