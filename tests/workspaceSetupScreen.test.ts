// @vitest-environment jsdom
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ planner: {} as any, rpc: vi.fn(), signOut: vi.fn() }));
vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () => ({
  ArrowRight: () => null,
  Layers3: () => null,
  X: () => null,
}));
vi.mock('../src/data/PlannerContext', () => ({ usePlanner: () => mocks.planner }));
vi.mock('../src/data/supabase', () => ({
  supabase: { rpc: mocks.rpc, auth: { signOut: mocks.signOut } },
}));
import { WorkspaceSetup } from '../src/ui/AuthScreen';
import { useSignOut } from '../src/data/useSignOut';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const invited = (name: string) => ({
  data: [{ id: name, workspace_name: name, role: 'editor' }],
  error: null,
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.planner = {
    mode: 'cloud',
    session: { user: { id: 'first' } },
    reload: vi.fn(async () => {}),
    setDemo: vi.fn(),
  };
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  mocks.signOut.mockResolvedValue({ error: null });
});
afterEach(cleanup);

it('reloads invitations after an account change and ignores an older response', async () => {
  const old = deferred<ReturnType<typeof invited>>();
  mocks.rpc.mockReturnValueOnce(old.promise).mockResolvedValueOnce(invited('Current workspace'));
  const view = render(React.createElement(WorkspaceSetup));
  fireEvent.change(screen.getByRole('textbox', { name: 'Workspace name' }), {
    target: { value: 'First account draft' },
  });
  mocks.planner = { ...mocks.planner, session: { user: { id: 'second' } } };
  view.rerender(React.createElement(WorkspaceSetup));
  await screen.findByText('Current workspace · editor');
  await act(async () => old.resolve(invited('Previous workspace')));
  expect(screen.queryByText('Previous workspace · editor')).toBeNull();
  expect((screen.getByRole('textbox', { name: 'Workspace name' }) as HTMLInputElement).value).toBe(
    '',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
  await waitFor(() =>
    expect(mocks.rpc).toHaveBeenCalledWith('accept_invitation', {
      invitation_id: 'Current workspace',
    }),
  );
});

it('shows failed invitation loading and offers a retry', async () => {
  const first = deferred<{ data: null; error: { message: string } }>();
  const retry = deferred<ReturnType<typeof invited>>();
  mocks.rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(retry.promise);
  render(React.createElement(WorkspaceSetup));
  expect(screen.getByText('Loading invitations…')).toBeTruthy();
  await act(async () =>
    first.resolve({ data: null, error: { message: 'Invitation service unavailable' } }),
  );
  expect(screen.getByText('Invitation service unavailable')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Reload invitations' }));
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Loading invitations…')).toBeTruthy();
  expect(screen.queryByText('Invitation service unavailable')).toBeNull();
  await act(async () => retry.resolve(invited('Recovered workspace')));
  expect(screen.getByText('Recovered workspace · editor')).toBeTruthy();
});

it('handles a rejected invitation request and recovers to an empty list', async () => {
  mocks.rpc.mockRejectedValueOnce(new Error('Network interrupted'));
  render(React.createElement(WorkspaceSetup));
  await screen.findByText('Network interrupted');
  fireEvent.click(screen.getByRole('button', { name: 'Reload invitations' }));
  await screen.findByText('No pending invitations.');
  expect(screen.queryByText('Network interrupted')).toBeNull();
});

it('does not reload the current account after a previous account finishes accepting an invitation', async () => {
  const pending = deferred<{ data: string; error: null }>();
  mocks.rpc.mockImplementation((name) =>
    name === 'accept_invitation' ? pending.promise : Promise.resolve(invited('First workspace')),
  );
  const view = render(React.createElement(WorkspaceSetup));
  await screen.findByText('First workspace · editor');
  fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
  expect(screen.getByRole('button', { name: 'Accepting…' }).getAttribute('aria-disabled')).toBe(
    'true',
  );
  expect(screen.getByRole('button', { name: 'Create workspace' })).toBeTruthy();
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  mocks.planner = { ...mocks.planner, session: { user: { id: 'second' } } };
  view.rerender(React.createElement(WorkspaceSetup));
  await screen.findByText('No pending invitations.');
  await act(async () => pending.resolve({ data: 'first-workspace-id', error: null }));
  expect(mocks.planner.reload).not.toHaveBeenCalled();
});

it('keeps failed invitation acceptance recoverable without claiming workspace creation', async () => {
  mocks.rpc.mockImplementation(async (name) =>
    name === 'accept_invitation'
      ? { error: { message: 'Invitation expired' } }
      : invited('Workspace'),
  );
  render(React.createElement(WorkspaceSetup));
  await screen.findByText('Workspace · editor');
  fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
  await screen.findByText('Invitation expired');
  expect(
    screen.getByRole('button', { name: 'Accept invitation' }).getAttribute('aria-disabled'),
  ).not.toBe('true');
  expect(mocks.planner.reload).not.toHaveBeenCalled();
});

it('retries a failed workspace creation and preserves entered fields', async () => {
  const firstAttempt = deferred<{ error: { message: string } }>();
  mocks.rpc
    .mockResolvedValueOnce({ data: [], error: null })
    .mockReturnValueOnce(firstAttempt.promise)
    .mockResolvedValueOnce({ data: 'workspace', error: null });
  render(React.createElement(WorkspaceSetup));
  await screen.findByText('No pending invitations.');
  fireEvent.change(screen.getByRole('textbox', { name: 'Workspace name' }), {
    target: { value: 'Engineering' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
  fireEvent.click(screen.getByRole('checkbox'));
  const submit = () => screen.getByRole('button', { name: 'Confirm and create workspace' });
  fireEvent.click(submit());
  expect(submit().getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(submit());
  expect(mocks.rpc).toHaveBeenCalledTimes(2); // Invitation lookup and one creation request.
  await act(async () => firstAttempt.resolve({ error: { message: 'Creation failed' } }));
  expect(screen.getByText('Creation failed')).toBeTruthy();
  expect(submit().getAttribute('aria-disabled')).not.toBe('true');
  expect(
    (screen.getByRole('textbox', { name: 'Workspace name', hidden: true }) as HTMLInputElement)
      .value,
  ).toBe('Engineering');
  await act(async () => fireEvent.click(submit()));
  expect(mocks.rpc).toHaveBeenCalledTimes(3);
  expect(mocks.rpc).toHaveBeenNthCalledWith(
    2,
    'create_workspace',
    expect.objectContaining({ workspace_name: 'Engineering' }),
  );
  expect(mocks.rpc.mock.calls[2]).toEqual(mocks.rpc.mock.calls[1]);
  expect(mocks.planner.reload).toHaveBeenCalledOnce();
  expect(screen.queryByText('Creation failed')).toBeNull();
});

it.each(['returned', 'rejected'])('recovers from a %s sign-out error', async (kind) => {
  if (kind === 'returned')
    mocks.signOut.mockResolvedValueOnce({ error: new Error('private auth failure') });
  else mocks.signOut.mockRejectedValueOnce(new Error('private auth failure'));
  render(React.createElement(WorkspaceSetup));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign out' })));
  await screen.findByText('We couldn’t sign you out. Check your connection and try again.');
  expect(screen.queryByText('private auth failure')).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign out' })));
  await waitFor(() =>
    expect(
      screen.queryByText('We couldn’t sign you out. Check your connection and try again.'),
    ).toBeNull(),
  );
  expect(mocks.signOut).toHaveBeenCalledTimes(2);
});

it('ignores old sign-out results after account switches, including a return to the original account', async () => {
  const pending = deferred<{ error: Error }>();
  mocks.signOut.mockReturnValueOnce(pending.promise);
  const { result, rerender } = renderHook(({ scope }) => useSignOut(scope), {
    initialProps: { scope: 'first' },
  });
  let request!: Promise<void>;
  act(() => {
    request = result.current.signOut();
  });
  expect(result.current.signingOut).toBe(true);
  await act(async () => {
    await result.current.signOut();
  });
  expect(mocks.signOut).toHaveBeenCalledOnce();
  rerender({ scope: 'second' });
  rerender({ scope: 'first' });
  await act(async () => {
    pending.resolve({ error: new Error('Old failure') });
    await request;
  });
  expect(result.current.signOutError).toBe('');
  expect(result.current.signingOut).toBe(false);
});

it('creates a baseline only after review and preserves the chosen timing and size defaults', async () => {
  render(React.createElement(WorkspaceSetup));
  await screen.findByText('No pending invitations.');
  fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: 'Finance' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
  const submit = screen.getByRole('button', { name: 'Confirm and create workspace' });
  fireEvent.click(submit);
  await screen.findByText(/Check the required confirmation/);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(screen.getByLabelText('Forecast start date'), {
    target: { value: '2027-01-20' },
  });
  fireEvent.click(submit);
  await screen.findByText(/first day of a month$/);
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Forecast start date'), {
    target: { value: '2027-01-01' },
  });
  fireEvent.change(screen.getByLabelText('M person-weeks'), { target: { value: '6' } });
  fireEvent.change(screen.getByLabelText('Hiring lead time (calendar days)'), {
    target: { value: '0' },
  });
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.planner.reload).toHaveBeenCalledOnce());
  expect(mocks.rpc).toHaveBeenLastCalledWith('create_workspace', {
    workspace_name: 'Finance',
    initial_inputs: expect.objectContaining({
      positions: [],
      projects: [],
      expenses: [],
      assumptions: expect.objectContaining({
        startDate: '2027-01-01',
        horizonMonths: 24,
        hiringLeadDays: 0,
        confirmed: true,
        sizing: { XS: 1, S: 2, M: 6, L: 8, XL: 16 },
        fx: {},
        roleDefaults: [],
      }),
    }),
  });
});
