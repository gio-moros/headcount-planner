// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { calculateForecast, LEGACY_ENGINE_VERSION } from '../src/domain/forecast';
const mocks = vi.hoisted(() => ({
  planner: {} as any,
  push: vi.fn(),
  download: vi.fn(),
  params: { teamId: 'b', projectId: 'x' },
}));
vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () => ({
  ArrowRight: () => null,
  Check: () => null,
  X: () => null,
}));
vi.mock('expo-router', () => ({
  router: { push: mocks.push },
  useLocalSearchParams: () => mocks.params,
}));
vi.mock('../src/data/PlannerContext', () => ({ usePlanner: () => mocks.planner }));
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
vi.mock('../src/domain/transfers', async (original) => ({
  ...(await original<object>()),
  download: mocks.download,
}));
import Efficiency from '../src/screens/Efficiency';
import WhatIf from '../src/screens/WhatIf';
beforeEach(() => {
  vi.clearAllMocks();
  const inputs = emptyInputs('2027-01-01');
  inputs.assumptions.horizonMonths = 3;
  inputs.assumptions.confirmed = true;
  inputs.teams = ['a', 'b'].map((id) => ({
    id,
    name: id === 'a' ? 'Platform' : 'Data',
    description: '',
    color: '#123456',
    availability: 0.5,
    archived: false,
  }));
  inputs.positions = inputs.teams.map((team) => ({
    ...newPosition(team.id, '2026-01-01'),
    id: `position-${team.id}`,
    status: 'current',
    annualSalary: 120000,
    rampDays: 0,
  }));
  mocks.planner = {
    scenario: { id: 'scenario', name: 'Baseline', inputs },
    forecast: calculateForecast(inputs),
  };
});
afterEach(cleanup);
describe('efficiency screen controls', () => {
  it('filters team analysis, scopes the what-if action and exports the displayed range', () => {
    render(React.createElement(Efficiency));
    expect(screen.getByRole('heading', { name: 'Find room to deliver more.' })).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Through month' }), {
      target: { value: '2027-01' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Efficiency team' }), {
      target: { value: 'b' },
    });
    expect(screen.getAllByRole('button', { name: 'Test team change' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Test team change' }));
    expect(mocks.push).toHaveBeenCalledWith({
      pathname: '/planning',
      params: { tab: 'whatif', teamId: 'b', projectId: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Export team analysis' }));
    const csv = mocks.download.mock.calls[0]![0] as string;
    expect(csv).toContain('Data');
    expect(csv).not.toContain('Platform');
    expect(csv).toContain('10000');
    expect(mocks.download.mock.calls[0]![1]).toBe('Baseline-efficiency-2027-01-2027-01.csv');
  });
  it('shows a recoverable empty period after a mid-month review at the end of the horizon', () => {
    const inputs = mocks.planner.scenario.inputs;
    inputs.assumptions.statusDate = '2027-03-15';
    mocks.planner.forecast = calculateForecast(inputs);
    render(React.createElement(Efficiency));
    expect(screen.getByText('Choose a future planning period')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Review horizon' }));
    expect(mocks.push).toHaveBeenCalledWith('/settings');
  });
  it('opens what-if with the team and project from an efficiency action', () => {
    const inputs = mocks.planner.scenario.inputs;
    inputs.projects = [
      {
        id: 'x',
        name: 'Launch',
        description: '',
        startDate: '2027-01-01',
        deadline: '2027-03-31',
        priority: 1,
        archived: false,
      },
    ];
    inputs.estimates = [{ id: 'e', projectId: 'x', teamId: 'b', size: 'custom', personWeeks: 1 }];
    mocks.planner.forecast = calculateForecast(inputs);
    render(React.createElement(WhatIf));
    fireEvent.click(screen.getByRole('button', { name: 'Configure what-if' }));
    expect((screen.getByRole('combobox', { name: 'Team' }) as HTMLSelectElement).value).toBe('b');
    expect((screen.getByRole('combobox', { name: 'Project' }) as HTMLSelectElement).value).toBe(
      'x',
    );
  });
  it('compares an unchanged what-if using the current model on both sides of a legacy snapshot', async () => {
    const scenario = mocks.planner.scenario;
    scenario.kind = 'snapshot';
    scenario.revision = 1;
    scenario.inputs.positions[0].annualSalary = null;
    scenario.inputs.changes = [
      { id: 'known', positionId: 'position-a', effectiveDate: '2027-01-16', annualSalary: 120000 },
    ];
    mocks.planner.forecast = calculateForecast(scenario.inputs, { version: LEGACY_ENGINE_VERSION });
    const originalTotal = mocks.planner.forecast.monthlyCosts.at(-1).cumulative;
    render(React.createElement(WhatIf));
    expect(
      screen.getByText(/both the current inputs and the preview use calculation/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Configure what-if' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Calculate preview' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const row = screen.getByText('Known horizon expense').closest('[role="row"]')! as HTMLElement;
    expect(within(row).getAllByText('$55,161.29')).toHaveLength(2);
    expect(within(row).getByText('Missing costs')).toBeTruthy();
    expect(within(row).queryByText('$0')).toBeNull();
    expect(mocks.planner.forecast.monthlyCosts.at(-1).cumulative).toBe(originalTotal);
  });
  it.each([true, false])(
    'shows an exact what-if delta only with reviewed assumptions (%s)',
    async (confirmed) => {
      const inputs = mocks.planner.scenario.inputs;
      inputs.assumptions.confirmed = confirmed;
      inputs.assumptions.hiringLeadDays = 0;
      mocks.planner.forecast = calculateForecast(inputs);
      render(React.createElement(WhatIf));
      fireEvent.click(screen.getByRole('button', { name: 'Configure what-if' }));
      fireEvent.change(await screen.findByLabelText('Additional full-time positions'), {
        target: { value: '1' },
      });
      fireEvent.change(screen.getByLabelText('Annual salary per full-time hire'), {
        target: { value: '120000.12' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Calculate preview' }));
      const row = (await screen.findByText('Known horizon expense')).closest(
        '[role="row"]',
      )! as HTMLElement;
      expect(
        within(row).getByText(confirmed ? '$30,000.03' : 'Unconfirmed assumptions'),
      ).toBeTruthy();
    },
  );
  it('clears scenario-specific what-if inputs and effort cases when the active scenario changes', async () => {
    const view = render(React.createElement(WhatIf));
    fireEvent.click(screen.getByRole('button', { name: 'Compare estimate cases' }));
    expect(
      await screen.findByRole('columnheader', { name: /Known horizon expense/i }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Configure what-if' }));
    await screen.findByRole('dialog');
    mocks.planner = { ...mocks.planner, scenario: { ...mocks.planner.scenario, id: 'second' } };
    view.rerender(React.createElement(WhatIf));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Known horizon expense/i })).toBeNull();
  });
});

it('shows the cents in the reconciliation and the team analysis CSV', () => {
  const s = mocks.planner.scenario.inputs;
  s.assumptions.horizonMonths = 1;
  s.positions[0].annualSalary = 120000.12;
  mocks.planner.forecast = calculateForecast(s);
  render(React.createElement(Efficiency));
  const row = screen.getByText('Total selected expense').closest('[role="row"]') as HTMLElement;
  expect(within(row).getByText('$20,000.01')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Export team analysis' }));
  expect(mocks.download.mock.calls[0]![0]).toContain('10000.01');
});

it('marks missing project cost in the what-if result independently from fully priced projects', async () => {
  const s = mocks.planner.scenario.inputs;
  s.projects = ['Launch', 'Billing'].map((name, i) => ({
    id: String(i),
    name,
    description: '',
    startDate: '2027-01-01',
    deadline: '2027-03-31',
    priority: 1,
    archived: false,
  }));
  s.expenses = s.projects.map((p: { id: string }, i: number) => ({
    id: p.id,
    name: 'Fee',
    teamId: null,
    projectId: p.id,
    category: 'Software',
    cadence: 'once',
    currency: i ? 'USD' : 'CAD',
    amount: 33.75,
    startDate: '2027-01-01',
    endDate: null,
  }));
  mocks.planner.forecast = calculateForecast(s);
  render(React.createElement(WhatIf));
  fireEvent.click(screen.getByRole('button', { name: 'Configure what-if' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Calculate preview' }));
  expect(await screen.findByRole('row', { name: /Launch.*Unpriced/ })).toBeTruthy();
  expect(screen.getByRole('row', { name: /Billing.*\$33\.75/ }).textContent).not.toContain(
    'partial',
  );
});
