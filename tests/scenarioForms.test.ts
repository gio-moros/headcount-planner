// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';
const mocks = vi.hoisted(() => ({ planner: {} as any, params: {} as Record<string, string> }));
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
      'CalendarDays',
      'Copy',
      'Pencil',
      'UserPlus',
      'ArrowDownToLine',
      'LockKeyhole',
      'Download',
      'CircleDollarSign',
      'Users',
      'Zap',
      'BriefcaseBusiness',
    ].map((name) => [name, () => null]),
  ),
);
vi.mock('react-native-svg', () =>
  Object.fromEntries(
    ['default', 'Svg', 'Circle', 'G', 'Line', 'Path', 'Text', 'Rect'].map((name) => [
      name,
      () => null,
    ]),
  ),
);
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), setParams: vi.fn() },
  useLocalSearchParams: () => mocks.params,
}));
vi.mock('../src/data/PlannerContext', () => ({ usePlanner: () => mocks.planner }));
vi.mock('../src/data/supabase', () => ({ supabase: null }));
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
import Section from '../app/[section]';
import Index from '../app/index';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.params = {};
  const inputs = emptyInputs('2027-01-01');
  inputs.assumptions.horizonMonths = 3;
  inputs.teams = [
    {
      id: 'team',
      name: 'API',
      description: '',
      color: '#123456',
      availability: 0.5,
      archived: false,
    },
  ];
  inputs.positions = [
    { ...newPosition('team', '2027-01-01'), id: 'seat', status: 'current', annualSalary: 120000 },
  ];
  inputs.projects = ['project', 'other'].map((id) => ({
    id,
    name: id,
    description: '',
    startDate: '2027-01-01',
    deadline: '2027-03-31',
    priority: 1,
    archived: false,
  }));
  inputs.estimates = inputs.projects.map((project) => ({
    id: `e-${project.id}`,
    projectId: project.id,
    teamId: 'team',
    size: 'XS',
    personWeeks: 1,
  }));
  const scenario = {
    id: 'source',
    workspaceId: 'workspace',
    name: 'Source',
    kind: 'plan',
    revision: 1,
    inputs,
  };
  mocks.planner = {
    mode: 'local',
    session: null,
    workspace: { id: 'workspace', role: 'owner' },
    scenario,
    scenarios: [scenario],
    forecast: calculateForecast(inputs),
    canEdit: true,
    canCreate: true,
    update: vi.fn(),
    clone: vi.fn(),
    create: vi.fn(),
    rename: vi.fn(),
  };
});
afterEach(cleanup);

it('preserves an open draft when only the scenario revision changes', async () => {
  mocks.params = { section: 'projects' };
  const view = render(React.createElement(Section));
  fireEvent.click(screen.getByRole('button', { name: 'New project' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'Project name' }), {
    target: { value: 'Keep this draft' },
  });
  mocks.planner = { ...mocks.planner, scenario: { ...mocks.planner.scenario, revision: 2 } };
  view.rerender(React.createElement(Section));
  expect((screen.getByRole('textbox', { name: 'Project name' }) as HTMLInputElement).value).toBe(
    'Keep this draft',
  );
});

it.each([
  ['projects', 'New project'],
  ['resources', 'Assign resource'],
  ['hiring', 'Propose hires'],
  ['scenarios', 'Duplicate scenario'],
  ['overview', 'New project'],
])('closes the %s form when switching to another scenario', async (section, action) => {
  mocks.params = { section };
  const Page = section === 'overview' ? Index : Section;
  const view = render(React.createElement(Page));
  fireEvent.click(screen.getByRole('button', { name: action }));
  await screen.findByRole('dialog');
  const scenario = { ...mocks.planner.scenario, id: 'next', name: 'Next' };
  mocks.planner = { ...mocks.planner, scenario, scenarios: [scenario] };
  view.rerender(React.createElement(Page));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(mocks.planner.update).not.toHaveBeenCalled();
  expect(mocks.planner.clone).not.toHaveBeenCalled();
});

it('closes a resource form when navigating to a different project in the same scenario', async () => {
  mocks.params = { section: 'resources', projectId: 'project', teamId: 'team' };
  const view = render(React.createElement(Section));
  fireEvent.click(screen.getByRole('button', { name: 'Assign resource' }));
  await screen.findByRole('dialog');
  mocks.params = { ...mocks.params, projectId: 'other' };
  view.rerender(React.createElement(Section));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('closes editor forms after a role change and exposes only viewer controls', async () => {
  mocks.params = { section: 'hiring' };
  const view = render(React.createElement(Section));
  fireEvent.click(screen.getByRole('button', { name: 'Propose hires' }));
  await screen.findByRole('dialog');
  mocks.planner = {
    ...mocks.planner,
    workspace: { ...mocks.planner.workspace, role: 'viewer' },
    canEdit: false,
    canCreate: false,
  };
  view.rerender(React.createElement(Section));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Propose hires' }).getAttribute('aria-disabled')).toBe(
    'true',
  );
});
