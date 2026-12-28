// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import Excel from 'exceljs';
import Papa from 'papaparse';
import { localSupabase } from '../../scripts/local-supabase.mjs';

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
    removeItem: async (key: string) => {
      mocks.storage.delete(key);
    },
  },
}));
vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () =>
  Object.fromEntries(
    [
      'ArrowRight',
      'ArrowLeft',
      'ArrowUpRight',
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
      'BarChart3',
      'BriefcaseBusiness',
      'CalendarRange',
      'ChevronRight',
      'GitBranch',
      'Layers3',
      'LayoutDashboard',
      'LogOut',
      'Menu',
      'Settings2',
      'Users',
      'Download',
    ].map((name) => [name, () => null]),
  ),
);
vi.mock('expo-router', () => ({
  router: { push: vi.fn() },
  usePathname: () => '/teams',
  useLocalSearchParams: () => ({}),
}));
vi.mock('../../src/ui/Select', () => import('../../src/ui/Select.web'));
vi.mock('../../src/ui/FilePicker', () => ({ FilePicker: () => null }));
vi.mock('../../src/domain/transfers', async (original) => {
  const actual = await original<typeof import('../../src/domain/transfers')>();
  return {
    ...actual,
    download: mocks.download,
    exportWorkbook: async (...args: Parameters<typeof actual.buildForecastWorkbook>) => {
      mocks.workbook = await actual.buildForecastWorkbook(...args);
    },
  };
});

// Only local Auth/API/mail endpoints are contacted. jsdom never navigates to the app origin.
const config = localSupabase();
const authOptions = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.url, config.serviceKey, {
  auth: { ...authOptions.auth, storageKey: `workflow-admin-${randomUUID()}` },
});
const ownerClient = createClient(config.url, config.anonKey, {
  auth: { ...authOptions.auth, storageKey: `workflow-owner-${randomUUID()}` },
});
type PlannerModule = typeof import('../../src/data/PlannerContext');
type CloudModule = typeof import('../../src/data/supabase');
let PlannerProvider: PlannerModule['PlannerProvider'];
let usePlanner: PlannerModule['usePlanner'];
let AppShell: (typeof import('../../src/ui/AppShell'))['AppShell'];
let ScenarioScope: (typeof import('../../src/ui/ScenarioScope'))['ScenarioScope'];
let client: NonNullable<CloudModule['supabase']>;
let current: ReturnType<PlannerModule['usePlanner']>;
let screens: Record<string, React.ComponentType>;
const users: { id: string; email: string; password: string }[] = [];

function Workflow() {
  const planner = usePlanner();
  React.useLayoutEffect(() => {
    current = planner;
  }, [planner]);
  const [page, setPage] = useState('Teams');
  const Component = screens[page]!;
  return React.createElement(AppShell, {
    children: React.createElement(
      React.Fragment,
      null,
      ...Object.keys(screens).map((name) =>
        React.createElement('button', { key: name, onClick: () => setPage(name) }, `Go to ${name}`),
      ),
      React.createElement(ScenarioScope, {
        detail: page,
        children: React.createElement(Component),
      }),
    ),
  });
}
function mount() {
  return render(React.createElement(PlannerProvider, { children: React.createElement(Workflow) }));
}
async function fill(label: string, value: string) {
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
}
async function save(label = 'Save changes') {
  const previous = current.scenario;
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: label }));
  // A dialog leaving the accessibility tree alone does not confirm persistence.
  await waitFor(() => {
    expect(dialog.isConnected).toBe(false);
    expect(current.saving).toBe(false);
    expect(current.saveUnconfirmed).toBe(false);
    if (label === 'Save changes') {
      expect(current.scenario?.id).toBe(previous!.id);
      expect(current.scenario?.revision).toBe(previous!.revision + 1);
    } else if (label === 'Duplicate scenario' || label === 'Create snapshot') {
      expect(current.scenario?.id).toBeTruthy();
      expect(current.scenario?.id).not.toBe(previous!.id);
    }
  });
}
async function succeed<T extends { data: unknown; error: { message: string } | null }>(
  request: PromiseLike<T>,
): Promise<T['data']> {
  const result = await request;
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
async function completeEmailSignIn(email: string) {
  let message: { ID: string } | undefined;
  for (let attempt = 0; attempt < 30; attempt++) {
    const inbox = await (await fetch(`${config.mailUrl}/api/v1/messages`)).json();
    message = inbox.messages.find((item: { To?: { Address: string }[] }) =>
      item.To?.some((to) => to.Address === email),
    );
    if (message) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!message) throw new Error('Local sign-in email was not delivered.');
  const mail = await (await fetch(`${config.mailUrl}/api/v1/message/${message.ID}`)).json();
  const href = mail.HTML.match(/href="([^"]*\/auth\/v1\/verify[^\"]*)"/)?.[1]?.replaceAll(
    '&amp;',
    '&',
  );
  const link = new URL(href);
  expect(link.origin).toBe(config.url);
  const response = await fetch(link, { redirect: 'manual' });
  expect(response.status).toBe(303);
  // Inspect tokens from the Auth response without following its frontend redirect.
  const redirect = new URL(response.headers.get('location')!);
  const tokens = new URLSearchParams(redirect.hash.slice(1));
  await succeed(
    client.auth.setSession({
      access_token: tokens.get('access_token')!,
      refresh_token: tokens.get('refresh_token')!,
    }),
  );
}

beforeAll(async () => {
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', config.url);
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY', config.anonKey);
  client = (await import('../../src/data/supabase')).supabase!;
  ({ PlannerProvider, usePlanner } = await import('../../src/data/PlannerContext'));
  ({ AppShell } = await import('../../src/ui/AppShell'));
  ({ ScenarioScope } = await import('../../src/ui/ScenarioScope'));
  screens = {
    Teams: (await import('../../src/screens/Teams')).default,
    Financial: (await import('../../src/screens/Financial')).default,
    Scenarios: (await import('../../src/screens/Scenarios')).default,
    Settings: (await import('../../src/screens/Settings')).default,
  };
  for (const role of ['owner', 'viewer']) {
    const email = `workflow-${role}-${randomUUID()}@example.test`;
    const password = randomUUID();
    const created = await succeed(
      admin.auth.admin.createUser({ email, password, email_confirm: true }),
    );
    users.push({ id: created.user!.id, email, password });
  }
  await succeed(ownerClient.auth.signInWithPassword(users[0]!));
});
afterAll(async () => {
  cleanup();
  await client?.auth.signOut();
  client?.auth.stopAutoRefresh();
  await ownerClient.auth.signOut();
  // Derive cleanup ownership from this run's disposable owner, even after a partial test failure.
  if (users[0]) {
    const memberships = await succeed(
      admin.from('workspace_members').select('workspace_id').eq('user_id', users[0].id),
    );
    for (const membership of memberships ?? [])
      await succeed(admin.from('workspaces').delete().eq('id', membership.workspace_id));
  }
  for (const user of users) await succeed(admin.auth.admin.deleteUser(user.id));
  mocks.storage.clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('connects sign-in, workspace creation, financial edits, snapshots, viewer invitations and revocation through the shared app', async () => {
  const renderErrors = vi.spyOn(console, 'error');
  let view = mount();
  await fill('Work email', users[0]!.email);
  fireEvent.click(screen.getByRole('button', { name: 'Email sign-in link' }));
  await screen.findByText('Check your email for a sign-in link.');
  await act(async () => completeEmailSignIn(users[0]!.email));
  await fill('Workspace name', 'Shared workflow fixture');
  fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
  await fill('Forecast start date', '2027-01-01');
  await fill('Forecast horizon (months)', '3');
  fireEvent.click(screen.getByRole('checkbox'));
  await save('Confirm and create workspace');
  await screen.findByRole('heading', { name: 'Build the team for what’s next.' });
  expect(current.mode).toBe('cloud');
  const workspaceId = current.workspace!.id;
  const baselineId = current.scenario!.id;
  expect(current.scenario!.inputs.assumptions.confirmed).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Teams' }));
  fireEvent.click(screen.getByRole('button', { name: 'New team' }));
  await fill('Team name', 'API');
  await fill('Project availability (%)', '50');
  await save();
  fireEvent.click(screen.getByRole('button', { name: 'Add position' }));
  await fill('Planning status', 'current');
  await fill('Start date', '2027-01-01');
  await fill('Annual full-time salary', '120000');
  await fill('Employer contributions (% of salary)', '20');
  await save();
  expect(current.forecast!.monthlyCosts.map((month) => month.total)).toEqual([12000, 12000, 12000]);

  fireEvent.click(screen.getByRole('button', { name: 'Go to Financial' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  await fill('Expense name', 'Shared software');
  await fill('Amount', '300');
  await fill('Start date', '2027-01-01');
  await save();
  expect(current.scenario!.inputs.expenses).toMatchObject([
    { name: 'Shared software', amount: 300, cadence: 'monthly', startDate: '2027-01-01' },
  ]);
  expect(screen.getByRole('row', { name: /2027-03.*\$12,300.*\$36,900/ })).toBeTruthy();
  expect(current.forecast!.monthlyCosts.map((month) => month.total)).toEqual([12300, 12300, 12300]);
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  const csv = Papa.parse<Record<string, string>>(mocks.download.mock.calls[0]![0], {
    header: true,
  }).data;
  expect(csv.map((row) => Number(row['Known expense USD']))).toEqual([12300, 12300, 12300]);
  const stored = await succeed(
    ownerClient.from('scenarios').select('inputs,revision').eq('id', baselineId).single(),
  );
  expect(stored!.inputs).toEqual(current.scenario!.inputs);
  expect(stored!.revision).toBe(current.scenario!.revision);

  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate scenario' }));
  await fill('Scenario name', 'Imported contracts alternative');
  await save('Duplicate scenario');
  const importedId = current.scenario!.id;
  const importRevision = current.scenario!.revision;
  fireEvent.click(screen.getByRole('button', { name: 'Go to Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Import & export' }));
  await fill(
    'CSV content',
    'team,role,currency,startDate,employerPrecent\nAPI,Engineer,USD,2027-01-01,20',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
  expect(screen.getByText(/Unsupported column: employerPrecent/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Import validated rows' })).toBeNull();
  expect(current.scenario!.revision).toBe(importRevision);
  await fill(
    'CSV content',
    'team,role,kind,currency,startDate,annualSalary,fte,bonusPercent,employerPercent,annualBenefits,recruitingCost,equipmentCost,contractorMode,monthlyFee,rampDays\nAPI,Imported engineer,employee,USD,2027-01-01,120000,0.5,10,20,1200,3000,1000,,,0\nAPI,Imported contractor,contractor,USD,2027-01-16,,0.25,,,,,,monthly,3100,0',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Validate and preview' }));
  expect(
    screen.getByText(/annual full-time salary 120000 USD.*employer contributions 20%/),
  ).toBeTruthy();
  expect(screen.getByText(/Contractor · monthly fee 3100 USD/)).toBeTruthy();
  expect(screen.getByText('Known expense from new rows · $31,450 USD')).toBeTruthy();
  expect(current.scenario!.revision).toBe(importRevision);
  fireEvent.click(screen.getByRole('button', { name: 'Import validated rows' }));
  await waitFor(() => expect(current.scenario!.revision).toBe(importRevision + 1));
  const imported = await succeed(
    ownerClient.from('scenarios').select('inputs').eq('id', importedId).single(),
  );
  expect(imported!.inputs).toEqual(current.scenario!.inputs);
  await act(async () => current.reload());
  expect(current.forecast!.monthlyCosts.map((month) => month.total)).toEqual([24450, 21950, 21950]);
  expect(current.forecast!.monthlyCosts.every((month) => month.complete)).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Teams' }));
  const contractorRow = screen.getByRole('row', { name: /Imported contractor/ });
  fireEvent.click(within(contractorRow).getByRole('button', { name: 'Change' }));
  await fill('Effective date', '2027-02-01');
  await fill('New monthly contractor fee', '6200');
  expect(screen.queryByLabelText('New annual full-time salary')).toBeNull();
  await save();
  const changed = await succeed(
    ownerClient.from('scenarios').select('inputs').eq('id', importedId).single(),
  );
  expect(changed!.inputs.changes).toEqual(current.scenario!.inputs.changes);
  expect(changed!.inputs.changes.at(-1)).toMatchObject({
    monthlyFee: 6200,
    effectiveDate: '2027-02-01',
  });
  await act(async () => current.reload());
  expect(current.forecast!.monthlyCosts.map((month) => month.total)).toEqual([24450, 25050, 25050]);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Financial' }));
  fireEvent.click(screen.getByRole('button', { name: 'Export table CSV' }));
  const importedCSV = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(importedCSV.map((row) => Number(row['Known expense USD']))).toEqual([24450, 25050, 25050]);
  await fill('Active scenario', baselineId);
  expect(current.forecast!.monthlyCosts.at(-1)!.cumulative).toBe(36900);

  fireEvent.click(screen.getByRole('button', { name: 'Go to Teams' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
  await fill('Team name', 'Stale team edit');
  const concurrentInputs = structuredClone(current.scenario!.inputs);
  concurrentInputs.teams[0]!.name = 'API collaborator edit';
  const concurrent = await succeed(
    ownerClient
      .rpc('save_scenario', {
        scenario_id: baselineId,
        expected_revision: current.scenario!.revision,
        scenario_name: current.scenario!.name,
        scenario_inputs: concurrentInputs,
      })
      .single<{ revision: number }>(),
  );
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }));
  await within(screen.getByRole('dialog')).findByText(/REVISION_CONFLICT/);
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reload latest plan' }));
  await waitFor(() => expect(current.scenario?.revision).toBe(concurrent!.revision));
  expect(screen.getAllByText('API collaborator edit').length).toBeGreaterThan(0);
  expect(screen.queryByText('Stale team edit')).toBeNull();
  expect(current.forecast!.monthlyCosts.at(-1)!.cumulative).toBe(36900);

  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create snapshot' }));
  await fill('Scenario name', 'Shared leadership review');
  await save('Create snapshot');
  const snapshotId = current.scenario!.id;
  expect(current.scenario!.snapshotEngineVersion).toBe(current.forecast!.version);
  view.unmount();
  view = mount();
  await waitFor(() => expect(current.scenario?.id).toBe(snapshotId));
  expect(current.forecast!.monthlyCosts.at(-1)!.cumulative).toBe(36900);
  expect(screen.getByRole('button', { name: 'Add position' }).getAttribute('aria-disabled')).toBe(
    'true',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate scenario' }));
  await fill('Scenario name', 'Discarded review draft');
  const oldClone = current.clone;
  await fill('Active scenario', baselineId);
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => {
    await expect(oldClone('Rejected stale copy', false)).rejects.toThrow(/changed.*reopen/i);
  });
  expect(
    await succeed(ownerClient.from('scenarios').select('id').eq('workspace_id', workspaceId)),
  ).toHaveLength(3);
  expect(current.scenario!.id).toBe(baselineId);

  fireEvent.click(screen.getByRole('button', { name: 'Go to Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Members' }));
  fireEvent.click(screen.getByRole('button', { name: 'Invite member' }));
  await fill('Email address', users[1]!.email);
  await fill('Access', 'viewer');
  await save('Create invitation');
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await screen.findByRole('textbox', { name: 'Work email' });
  await act(async () => {
    await succeed(client.auth.signInWithPassword(users[1]!));
  });
  await screen.findByText('Shared workflow fixture · viewer');
  fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
  await waitFor(() => expect(current.workspace?.role).toBe('viewer'));
  expect(current.scenario!.id).toBe(baselineId);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Financial' }));
  expect(screen.getByRole('button', { name: 'Add expense' }).getAttribute('aria-disabled')).toBe(
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Export full workbook' }));
  await waitFor(() => expect(mocks.workbook).not.toBeNull());
  const book = new Excel.Workbook();
  await book.xlsx.load(mocks.workbook as any);
  expect(book.getWorksheet('Monthly forecast')!.getCell('D2').value).toBe(12300);
  expect(book.getWorksheet('Monthly forecast')!.getCell('E4').value).toBe(36900);
  expect(book.getWorksheet('Annual forecast')!.getCell('D2').value).toBe(36900);
  expect(book.getWorksheet('Quarterly forecast')!.getCell('D2').value).toBe(36900);
  expect(book.getWorksheet('Quarterly by team')!.getCell('G2').value).toBe(36000);
  expect(book.getWorksheet('Quarterly by team')!.getCell('G3').value).toBe(900);
  fireEvent.click(screen.getByRole('button', { name: 'Export monthly detail CSV' }));
  const detail = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(detail.reduce((total, row) => total + Number(row['Known expense USD']), 0)).toBe(36900);
  expect(JSON.parse(detail[0]!['Assumptions JSON']!)).toEqual(current.scenario!.inputs.assumptions);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Scenarios' }));
  fireEvent.click(screen.getByRole('button', { name: 'Export comparison CSV' }));
  const comparison = Papa.parse<Record<string, string>>(mocks.download.mock.calls.at(-1)![0], {
    header: true,
  }).data;
  expect(
    comparison.map((row) => Number(row['Shared-period known expense USD'])).sort((a, b) => a - b),
  ).toEqual([36900, 36900, 74550]);
  expect(
    comparison.every(
      (row) =>
        row['Active scenario ID'] === baselineId && row['Both shared periods complete'] === 'Yes',
    ),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Members' }));
  expect(screen.getByRole('button', { name: 'Invite member' }).getAttribute('aria-disabled')).toBe(
    'true',
  );

  await succeed(ownerClient.auth.signInWithPassword(users[0]!));
  await succeed(
    ownerClient.rpc('set_member_role', {
      target_workspace: workspaceId,
      target_user: users[1]!.id,
      new_role: null,
    }),
  );
  fireEvent.focus(window);
  await screen.findByRole('textbox', { name: 'Workspace name' });
  expect(current.scenario).toBeUndefined();
  expect(screen.queryByText('$12,300')).toBeNull();
  expect(renderErrors).not.toHaveBeenCalled();
});
