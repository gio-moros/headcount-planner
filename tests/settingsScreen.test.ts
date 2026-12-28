// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { emptyInputs } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';
const mocks = vi.hoisted(() => ({
  planner: {} as any,
  query: vi.fn(),
  rpc: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () => ({
  Check: () => null,
  Download: () => null,
  Plus: () => null,
  X: () => null,
}));
vi.mock('../src/data/PlannerContext', () => ({ usePlanner: () => mocks.planner }));
vi.mock('../src/data/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({ eq: (_column: string, value: string) => mocks.query(table, value) }),
    }),
    rpc: mocks.rpc,
  },
}));
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
vi.mock('../src/ui/FilePicker', () => ({ FilePicker: () => null }));
import Settings from '../src/screens/Settings';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const member = (email: string) => ({ user_id: email, email, role: 'owner' });
beforeEach(() => {
  vi.resetAllMocks();
  const inputs = emptyInputs('2027-01-01');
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
  mocks.planner = {
    scenario: { id: 'baseline', revision: 1, inputs },
    workspace: { id: 'workspace', name: 'Workspace', role: 'owner' },
    session: { user: { id: 'owner' } },
    mode: 'cloud',
    canEdit: true,
    update: vi.fn(async () => {}),
    reload: vi.fn(),
    repo: { audit: mocks.audit },
  };
  mocks.audit.mockResolvedValue([]);
  mocks.query.mockResolvedValue({ data: [], error: null });
  mocks.rpc.mockResolvedValue({ data: [], error: null });
});
afterEach(cleanup);

it('requires a new import preview after switching to another scenario at the same revision', () => {
  const view = render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'CSV content' }), {
    target: {
      value: 'team,role,currency,startDate,annualSalary\nAPI,Engineer,USD,2027-01-01,120000',
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
  expect(
    screen.getByRole('button', { name: 'Import validated rows' }).getAttribute('aria-disabled'),
  ).not.toBe('true');
  mocks.planner = { ...mocks.planner, scenario: { ...mocks.planner.scenario, id: 'alternative' } };
  view.rerender(React.createElement(Settings));
  expect(screen.queryByRole('button', { name: 'Import validated rows' })).toBeNull();
  expect(mocks.planner.update).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
  expect(
    screen.getByRole('button', { name: 'Import validated rows' }).getAttribute('aria-disabled'),
  ).not.toBe('true');
});

it('disables an import preview when the source revision changes', () => {
  const view = render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'CSV content' }), {
    target: {
      value: 'team,role,currency,startDate,annualSalary\nAPI,Engineer,USD,2027-01-01,120000',
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
  mocks.planner = { ...mocks.planner, scenario: { ...mocks.planner.scenario, revision: 2 } };
  view.rerender(React.createElement(Settings));
  expect(
    screen.getByRole('button', { name: 'Import validated rows' }).getAttribute('aria-disabled'),
  ).toBe('true');
  expect(screen.getByText('The plan changed. Validate again before importing.')).toBeTruthy();
  expect(mocks.planner.update).not.toHaveBeenCalled();
});

it('previews imported employee and contractor terms and saves the amounts used in the forecast', async () => {
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  expect(screen.getByText(/Blank optional fields default to employee/)).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: 'CSV content' }), {
    target: {
      value:
        'team,role,kind,currency,startDate,annualSalary,employerPercent,contractorMode,monthlyFee\nAPI,Engineer,employee,USD,2027-01-01,120000,20,,\nAPI,Contractor,contractor,USD,2027-01-01,,,monthly,5000',
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
  expect(
    screen.getByText(/annual full-time salary 120000 USD.*employer contributions 20%/),
  ).toBeTruthy();
  expect(screen.getByText(/Contractor · monthly fee 5000 USD/)).toBeTruthy();
  expect(mocks.planner.update).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Import validated rows' }));
  await waitFor(() => expect(mocks.planner.update).toHaveBeenCalledOnce());
  const next = structuredClone(mocks.planner.scenario.inputs);
  mocks.planner.update.mock.calls[0][0](next);
  expect(calculateForecast(next).monthlyCosts[0]).toMatchObject({ total: 17000, complete: true });
  expect(mocks.planner.scenario.inputs.positions).toEqual([]);
});

it('shows an unsupported cost column and provides no import action until corrected', () => {
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'CSV content' }), {
    target: {
      value: 'team,role,currency,startDate,employerPrecent\nAPI,Engineer,USD,2027-01-01,20',
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
  expect(screen.getByText(/Unsupported column: employerPrecent/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Import validated rows' })).toBeNull();
  expect(mocks.planner.update).not.toHaveBeenCalled();
});

it('ignores a previous workspace’s failed response after an account/workspace change', async () => {
  const old = deferred<{ data: null; error: { message: string } }>();
  mocks.query.mockImplementation((table, workspace) => {
    if (table === 'workspace_members' && workspace === 'workspace') return old.promise;
    return Promise.resolve({
      data: table === 'workspace_members' ? [member('new-workspace@example.test')] : [],
      error: null,
    });
  });
  const view = render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Members' }));
  mocks.planner = {
    ...mocks.planner,
    workspace: { id: 'other', name: 'Other workspace', role: 'owner' },
    session: { user: { id: 'other-owner' } },
  };
  view.rerender(React.createElement(Settings));
  await screen.findByText('new-workspace@example.test');
  await act(async () =>
    old.resolve({ data: null, error: { message: 'Previous workspace error' } }),
  );
  expect(screen.queryByText('Previous workspace error')).toBeNull();
  expect(screen.getByText('new-workspace@example.test')).toBeTruthy();
});

it('discards an older members response when the user returns to the tab', async () => {
  const old = deferred<{ data: ReturnType<typeof member>[]; error: null }>();
  mocks.query.mockImplementation((table) =>
    table === 'workspace_members' ? old.promise : Promise.resolve({ data: [], error: null }),
  );
  render(React.createElement(Settings));
  expect(mocks.query).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Members' }));
  expect(screen.getByText('Loading workspace details…')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  mocks.query.mockImplementation(async (table) => ({
    data: table === 'workspace_members' ? [member('latest@example.test')] : [],
    error: null,
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Members' }));
  await screen.findByText('latest@example.test');
  await act(async () => old.resolve({ data: [member('old@example.test')], error: null }));
  expect(screen.queryByText('old@example.test')).toBeNull();
  expect(screen.getByText('latest@example.test')).toBeTruthy();
});

it('clears owner-only invitations after a role change and exposes only viewer controls', async () => {
  mocks.query.mockImplementation(async (table) => ({
    data:
      table === 'workspace_invitations'
        ? [{ id: 'invite', email: 'pending@example.test', role: 'editor', created_at: '' }]
        : [member('owner@example.test')],
    error: null,
  }));
  const view = render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Members' }));
  await screen.findByText('pending@example.test');
  mocks.planner = {
    ...mocks.planner,
    canEdit: false,
    workspace: { ...mocks.planner.workspace, role: 'viewer' },
  };
  view.rerender(React.createElement(Settings));
  await waitFor(() => expect(screen.queryByText('Loading workspace details…')).toBeNull());
  expect(screen.queryByText('pending@example.test')).toBeNull();
  expect(screen.getByRole('button', { name: 'Invite member' }).getAttribute('aria-disabled')).toBe(
    'true',
  );
  expect(screen.getByRole('button', { name: 'Manage access' }).getAttribute('aria-disabled')).toBe(
    'true',
  );
});

it('shows a failed administrative load and retries it without leaving a stale partial list', async () => {
  mocks.query.mockResolvedValueOnce({ data: null, error: { message: 'Connection interrupted' } });
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Members' }));
  await screen.findByText('Connection interrupted');
  mocks.query.mockImplementation(async (table) => ({
    data: table === 'workspace_members' ? [member('recovered@example.test')] : [],
    error: null,
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Reload workspace details' }));
  await screen.findByText('recovered@example.test');
  expect(screen.queryByText('Connection interrupted')).toBeNull();
});

it('lets editors withdraw confirmation without clearing monthly rates or role defaults', async () => {
  const { inputs } = mocks.planner.scenario;
  const fx = { '2027-01': { CAD: 0.72 } };
  const roleDefaults = [
    { id: 'engineer', name: 'Engineer', level: 'L3', currency: 'CAD', annualSalary: null },
  ];
  Object.assign(inputs.assumptions, { confirmed: true, fx, roleDefaults });
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Review and edit assumptions' }));
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.change(screen.getByLabelText('Forecast horizon (months)'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const next = structuredClone(inputs);
  mocks.planner.update.mock.calls[0][0](next);
  expect(next.assumptions).toMatchObject({ confirmed: false, horizonMonths: 12, fx, roleDefaults });
  expect(inputs.assumptions.confirmed).toBe(true);
});
