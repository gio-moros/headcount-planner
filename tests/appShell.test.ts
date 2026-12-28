// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { emptyInputs } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';
import type { Scenario, Workspace } from '../src/domain/types';

const mocks = vi.hoisted(() => ({
  width: 1440,
  planner: {} as Record<string, unknown>,
  signOut: vi.fn(),
  push: vi.fn(),
  retry: vi.fn(),
  reload: vi.fn(),
  select: vi.fn(),
  switchWorkspace: vi.fn(),
}));
vi.mock('react-native', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('react-native-web')),
  useWindowDimensions: () => ({ width: mocks.width, height: 1000 }),
}));
vi.mock('lucide-react-native', () =>
  Object.fromEntries(
    [
      'ArrowRight',
      'ArrowUpRight',
      'BarChart3',
      'BriefcaseBusiness',
      'CalendarRange',
      'Check',
      'ChevronRight',
      'GitBranch',
      'Layers3',
      'LayoutDashboard',
      'LogOut',
      'Menu',
      'Settings2',
      'UserPlus',
      'Users',
      'X',
    ].map((name) => [name, () => null]),
  ),
);
vi.mock('expo-router', () => ({ router: { push: mocks.push }, usePathname: () => '/forecast' }));
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
vi.mock('../src/data/PlannerContext', () => ({ usePlanner: () => mocks.planner }));
vi.mock('../src/data/supabase', () => ({ supabase: { auth: { signOut: mocks.signOut } } }));
import { AppShell } from '../src/ui/AppShell';

const view = () =>
  React.createElement(AppShell, { children: React.createElement('p', null, 'Private payroll') });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.width = 1440;
  const inputs = emptyInputs('2027-01-01');
  const scenario: Scenario = {
    id: 'base',
    workspaceId: 'w',
    name: 'Base',
    kind: 'plan',
    revision: 2,
    createdAt: '',
    updatedAt: '',
    inputs,
  };
  const workspace: Workspace = { id: 'w', name: 'Engineering', role: 'editor' };
  mocks.planner = {
    mode: 'cloud',
    loading: false,
    session: { user: { id: 'one', email: 'planner@example.test' } },
    workspace,
    workspaces: [workspace, { ...workspace, id: 'b', name: 'Second' }],
    scenario,
    scenarios: [scenario, { ...scenario, id: 'copy', kind: 'snapshot', name: 'Approved' }],
    forecast: calculateForecast(inputs),
    retryForecast: mocks.retry,
    reload: mocks.reload,
    selectScenario: mocks.select,
    switchWorkspace: mocks.switchWorkspace,
    saving: false,
    saveUnconfirmed: false,
    error: null,
  };
  mocks.signOut.mockResolvedValue({ error: null });
});
afterEach(cleanup);

it('hides private content during revalidation and leaves sign-out available on a failed reload', async () => {
  const app = render(view());
  expect(screen.getByText('Private payroll')).toBeTruthy();
  Object.assign(mocks.planner, { loading: true });
  app.rerender(view());
  expect(screen.queryByText('Private payroll')).toBeNull();
  expect(screen.queryByLabelText('Active scenario')).toBeNull();
  Object.assign(mocks.planner, {
    loading: false,
    scenario: undefined,
    workspace: undefined,
    error: 'Access check failed.',
  });
  app.rerender(view());
  expect(screen.queryByText('Private payroll')).toBeNull();
  expect(screen.getByText('Access check failed.')).toBeTruthy();
  click('Try again');
  expect(mocks.reload).toHaveBeenCalledOnce();
  mocks.signOut.mockRejectedValueOnce(new Error('private auth details'));
  await act(async () => click('Sign out'));
  expect(screen.getByText(/couldn’t sign you out/)).toBeTruthy();
  expect(screen.queryByText(/private auth details/)).toBeNull();
  await act(async () => click('Sign out'));
  expect(mocks.signOut).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/couldn’t sign you out/)).toBeNull();
  Object.assign(mocks.planner, { session: null, error: null });
  app.rerender(view());
  expect(screen.getByLabelText('Work email')).toBeTruthy();
  expect(screen.queryByText('Private payroll')).toBeNull();
});

it('distinguishes saving, failed confirmation and saved status and exposes retry actions', () => {
  const app = render(view());
  expect(screen.getByText('Saved to workspace')).toBeTruthy();
  Object.assign(mocks.planner, { saving: true });
  app.rerender(view());
  expect(screen.getByText('Saving…')).toBeTruthy();
  Object.assign(mocks.planner, {
    saving: false,
    saveUnconfirmed: true,
    error: 'REVISION_CONFLICT',
  });
  app.rerender(view());
  expect(screen.getByText('Save not confirmed')).toBeTruthy();
  expect(screen.queryByText('Saved to workspace')).toBeNull();
  click('Reload latest plan');
  expect(mocks.reload).toHaveBeenCalledOnce();
  Object.assign(mocks.planner, { saveUnconfirmed: false, error: null, forecast: undefined });
  app.rerender(view());
  expect(screen.getByText('Calculating forecast…')).toBeTruthy();
  expect(screen.getByText('Saved to workspace')).toBeTruthy();
  Object.assign(mocks.planner, { forecastError: 'Calculation interrupted' });
  app.rerender(view());
  fireEvent.click(screen.getByRole('button', { name: /Retry here/ }));
  expect(mocks.retry).toHaveBeenCalledOnce();
});

it('switches desktop workspaces and scenarios and labels historical read-only reviews', () => {
  const app = render(view());
  fireEvent.change(screen.getByLabelText('Active workspace'), { target: { value: 'b' } });
  expect(mocks.switchWorkspace).toHaveBeenCalledWith('b');
  fireEvent.change(screen.getByLabelText('Active scenario'), { target: { value: 'copy' } });
  expect(mocks.select).toHaveBeenCalledWith('copy');
  Object.assign(mocks.planner, {
    scenario: (mocks.planner.scenarios as Scenario[])[1],
    forecast: { version: '2.0.0' },
  });
  app.rerender(view());
  expect(screen.getByText(/Read-only.*2.0.0/)).toBeTruthy();
  expect(screen.getByText(/retains its earlier calculation version/)).toBeTruthy();
});

it('opens compact navigation, dismisses it and navigates to planning and settings', () => {
  mocks.width = 700;
  render(view());
  expect(screen.queryByRole('link', { name: 'Roadmap' })).toBeNull();
  click('Open navigation');
  click('Dismiss navigation');
  expect(screen.queryByRole('link', { name: 'Roadmap' })).toBeNull();
  click('Open navigation');
  fireEvent.click(screen.getByRole('link', { name: 'Roadmap' }));
  expect(mocks.push).toHaveBeenCalledWith('/roadmap');
  click('Open navigation');
  fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
  expect(mocks.push).toHaveBeenCalledWith('/settings');
  expect(screen.getByRole('button', { name: 'Open navigation' })).toBeTruthy();
});

it('keeps reload available on a narrow screen after dismissing a save error and marks only the affected plan', () => {
  mocks.width = 390;
  Object.assign(mocks.planner, {
    saveUnconfirmed: true,
    unconfirmedScenarioIds: new Set(['base']),
  });
  const app = render(view());
  expect(screen.getByRole('button', { name: 'Reload latest plan' })).toBeTruthy();
  expect(screen.getByRole('option', { name: /Base · Save not confirmed/ })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Approved · Snapshot' })).toBeTruthy();
  click('Reload latest plan');
  expect(mocks.reload).toHaveBeenCalledOnce();
  mocks.width = 1440;
  Object.assign(mocks.planner, { saving: true, savingScenarioId: 'copy', saveUnconfirmed: false });
  app.rerender(view());
  expect(screen.getByText('Saving another plan…')).toBeTruthy();
});
