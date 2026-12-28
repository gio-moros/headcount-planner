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

it.each(['Add currency', 'Edit EUR'])(
  'protects existing monthly rates from %s collisions',
  async (action) => {
    const assumptions = mocks.planner.scenario.inputs.assumptions;
    assumptions.horizonMonths = 2;
    assumptions.fx = { '2027-01': { CAD: 0.71, EUR: 1.02 }, '2027-02': { CAD: 0.73 } };
    render(React.createElement(Settings));
    fireEvent.click(screen.getByRole('button', { name: 'Exchange rates' }));
    fireEvent.click(screen.getByRole('button', { name: action }));
    fireEvent.change(screen.getByLabelText('Source currency'), { target: { value: ' cad ' } });
    fireEvent.change(screen.getByLabelText('2027-01 rate'), { target: { value: '0.6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Edit CAD');
    expect(mocks.planner.update).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  },
);

it.each([
  ['USD', '', '', 'three-letter non-USD currency'],
  ['CAD', '', '', 'at least one monthly rate'],
  ['CAD', '0', '0.8', 'default exchange rate must be greater than zero'],
  ['CAD', '0.75', '-1', '2027-01 exchange rate must be greater than zero'],
])(
  'rejects a new %s rate with default "%s" and month "%s"',
  async (currency, fallback, monthly, message) => {
    mocks.planner.scenario.inputs.assumptions.horizonMonths = 1;
    render(React.createElement(Settings));
    fireEvent.click(screen.getByRole('button', { name: 'Exchange rates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add currency' }));
    fireEvent.change(screen.getByLabelText('Source currency'), { target: { value: currency } });
    fireEvent.change(screen.getByLabelText('Default rate for blank months'), {
      target: { value: fallback },
    });
    fireEvent.change(screen.getByLabelText('2027-01 rate'), { target: { value: monthly } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(mocks.planner.update).not.toHaveBeenCalled();
  },
);

it('distinguishes an explicit zero salary from a missing role default', async () => {
  const { inputs } = mocks.planner.scenario;
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Role defaults' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add role default' }));
  fireEvent.change(screen.getByLabelText('Role name'), { target: { value: 'Engineer' } });
  fireEvent.change(screen.getByLabelText('Annual full-time salary'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const next = structuredClone(inputs);
  mocks.planner.update.mock.calls[0][0](next);
  expect(next.assumptions.roleDefaults[0].annualSalary).toBe(0);
});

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

function previewCsv(csv: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'CSV content' }), {
    target: { value: csv },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
}

it('shows missing pay and FX beyond the first page before saving and resets the page on correction', () => {
  mocks.planner.scenario.inputs.assumptions.horizonMonths = 1;
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  const header = 'team,role,currency,startDate,annualSalary\n';
  const csv =
    header +
    'API,Developer,USD,2027-01-01,120000\n'.repeat(5) +
    'API,Unknown,USD,2027-01-01,\nAPI,Canadian,CAD,2027-01-01,90000';
  previewCsv(csv);
  expect(screen.getByText('Records 1–5 of 7')).toBeTruthy();
  expect(screen.getByText('Known expense from new rows · $50,000 USD')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('2 of 7');
  expect(screen.queryByText('Canadian')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Records 6–7 of 7')).toBeTruthy();
  expect(screen.getByText('Canadian')).toBeTruthy();
  expect(screen.getByText('— · Missing FX')).toBeTruthy();
  expect(screen.getByText('— · Missing pay')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(screen.getByText('Records 1–5 of 7')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Last' }));
  previewCsv(header + 'API,Corrected,USD,2027-01-01,120000');
  expect(screen.getByText('Known expense from new rows · $10,000 USD')).toBeTruthy();
  expect(screen.getByText('Corrected')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(mocks.planner.update).not.toHaveBeenCalled();
});

it('shows the expense owner, scope, dates, category, and cents across the chosen horizon', () => {
  const inputs = mocks.planner.scenario.inputs;
  inputs.projects = [
    {
      id: 'migration',
      name: 'Migration',
      description: '',
      startDate: '2027-01-01',
      deadline: '2027-03-31',
      priority: 1,
      archived: false,
    },
  ];
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  fireEvent.change(screen.getByLabelText('Import type'), { target: { value: 'expenses' } });
  previewCsv(
    'name,team,category,amount,currency,cadence,startDate,endDate,project\nBilling,API,Software,310,USD,monthly,2027-01-16,2027-01-31,Migration\nSetup,,Software,12.07,USD,once,2027-01-03,,',
  );
  expect(screen.getByText('Known expense from new rows · $172.07 USD')).toBeTruthy();
  expect(
    screen.getByText('API · Migration · Software · 310 USD · monthly · 2027-01-16 to 2027-01-31'),
  ).toBeTruthy();
  expect(screen.getByText('Shared · Software · 12.07 USD · once · 2027-01-03')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Import type'), { target: { value: 'estimates' } });
  previewCsv(
    'project,team,personWeeks,optimistic,pessimistic,requiredRole\nMigration,API,8,6,10,Engineer',
  );
  expect(
    screen.getByText('API · 8 person-weeks · optimistic 6 · pessimistic 10 · requires Engineer'),
  ).toBeTruthy();
  expect(screen.queryByText(/Known expense from new rows/)).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Import validated rows' }).getAttribute('aria-disabled'),
  ).not.toBe('true');
});

it('paginates all validation failures without enabling a partial import', () => {
  render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  previewCsv(
    'team,role,currency,startDate,annualSalary,monthlyFee\n' +
      'API,Engineer,USD,2027-01-01,120000,5000\n'.repeat(11),
  );
  expect(screen.getByText('Errors 1–5 of 11')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Last' }));
  expect(screen.getByText(/Row 12: Unused pay fields for this employee: monthlyFee/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Import validated rows' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'First' }));
  expect(screen.getByText(/Row 2: Unused pay fields/)).toBeTruthy();
  expect(mocks.planner.update).not.toHaveBeenCalled();
});

it('clears compensation data when moving to another workspace', () => {
  const view = render(React.createElement(Settings));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  previewCsv('team,role,currency,startDate,annualSalary\nAPI,Private,USD,2027-01-01,120000');
  expect(screen.getByText('Private')).toBeTruthy();
  mocks.planner = { ...mocks.planner, workspace: { ...mocks.planner.workspace, id: 'another' } };
  view.rerender(React.createElement(Settings));
  expect((screen.getByRole('textbox', { name: 'CSV content' }) as HTMLTextAreaElement).value).toBe(
    '',
  );
  expect(screen.queryByText('Private')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Import validated rows' })).toBeNull();
});
