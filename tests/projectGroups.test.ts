import { describe, expect, it } from 'vitest';
import { calculateForecast } from '../src/domain/forecast';
import { groupProjectsByTeam } from '../src/domain/projectGroups';
import { emptyInputs, newPosition } from '../src/domain/sample';
import type { ScenarioInputs, Team } from '../src/domain/types';
import { assertInputs } from '../src/domain/validation';
import { teamEstimateForm } from '../src/ui/forms';

function fixture() {
  const inputs = emptyInputs('2027-01-01');
  inputs.assumptions.horizonMonths = 6;
  inputs.assumptions.hiringLeadDays = 0;
  inputs.assumptions.rampDays = 0;
  const team = (id: string, name: string): Team => ({
    id,
    name,
    description: '',
    color: '#347968',
    availability: 1,
    archived: false,
  });
  inputs.teams = [team('platform', 'Platform'), team('product', 'Product'), team('data', 'Data')];
  inputs.positions = inputs.teams.map((t) => ({ ...newPosition(t.id, '2026-01-01'), rampDays: 0 }));
  inputs.projects = [
    {
      id: 'shared',
      name: 'Shared project',
      description: '',
      startDate: '2027-01-04',
      deadline: '2027-01-29',
      priority: 1,
      archived: false,
    },
    {
      id: 'platform-only',
      name: 'Platform project',
      description: '',
      startDate: '2027-01-04',
      deadline: '2027-03-31',
      priority: 2,
      archived: false,
    },
    {
      id: 'unsized',
      name: 'New idea',
      description: '',
      startDate: '2027-02-01',
      deadline: '2027-03-31',
      priority: 3,
      archived: false,
    },
  ];
  inputs.estimates = [
    { id: 'a', projectId: 'shared', teamId: 'platform', size: 'S', personWeeks: 2 },
    { id: 'b', projectId: 'shared', teamId: 'product', size: 'L', personWeeks: 8 },
    { id: 'c', projectId: 'platform-only', teamId: 'platform', size: 'custom', personWeeks: 5 },
  ];
  return inputs;
}

describe('project grouping by team', () => {
  it('shows a shared project in every contributing team with only that team’s effort and outlook', () => {
    const inputs = fixture();
    const original = JSON.stringify(inputs);
    const forecast = calculateForecast(inputs);
    const { groups } = groupProjectsByTeam(inputs, forecast.delivery);
    const platform = groups.find((g) => g.team.id === 'platform')!;
    const product = groups.find((g) => g.team.id === 'product')!;
    expect(platform.entries.map((e) => e.project.id)).toEqual(['shared', 'platform-only']);
    expect(product.entries.map((e) => e.project.id)).toEqual(['shared']);
    expect(platform.entries[0]!.estimate.personWeeks).toBe(2);
    expect(product.entries[0]!.estimate.personWeeks).toBe(8);
    expect(platform.entries[0]!.delivery).toMatchObject({
      onTime: true,
      completionDate: '2027-01-15',
    });
    expect(product.entries[0]!.delivery).toMatchObject({
      onTime: false,
      completionDate: '2027-02-26',
    });
    expect(platform.personWeeks).toBe(7);
    expect(product.personWeeks).toBe(8);
    expect(groups.reduce((sum, group) => sum + group.personWeeks, 0)).toBe(15);
    expect(JSON.stringify(inputs)).toBe(original);
  });

  it('keeps unsized projects and teams without assigned projects visible', () => {
    const { groups, unsizedProjects } = groupProjectsByTeam(fixture(), []);
    expect(unsizedProjects.map((p) => p.id)).toEqual(['unsized']);
    expect(groups.find((g) => g.team.id === 'data')).toMatchObject({ entries: [], personWeeks: 0 });
  });

  it('applies archived-project filtering to assignments, totals, and unsized projects', () => {
    const inputs = fixture();
    inputs.projects[0]!.archived = true;
    inputs.projects[2]!.archived = true;
    const hidden = groupProjectsByTeam(inputs, []);
    expect(hidden.groups.find((g) => g.team.id === 'platform')!.personWeeks).toBe(5);
    expect(hidden.groups.find((g) => g.team.id === 'product')!.entries).toHaveLength(0);
    expect(hidden.unsizedProjects).toHaveLength(0);
    const shown = groupProjectsByTeam(inputs, [], true);
    expect(shown.groups.find((g) => g.team.id === 'platform')!.personWeeks).toBe(7);
    expect(shown.unsizedProjects.map((p) => p.id)).toEqual(['unsized']);
  });

  it('retains active work assigned to archived teams and retains explicit zero effort', () => {
    const inputs = fixture();
    inputs.teams[0]!.archived = true;
    inputs.teams[2]!.archived = true;
    inputs.estimates[1]!.personWeeks = 0;
    const grouped = groupProjectsByTeam(inputs, []);
    expect(grouped.groups.map((g) => g.team.id)).toEqual(['platform', 'product']);
    expect(
      grouped.groups.find((g) => g.team.id === 'product')!.entries[0]!.estimate.personWeeks,
    ).toBe(0);
    expect(grouped.unsizedProjects.map((p) => p.id)).toEqual(['unsized']);
  });

  it('orders each team’s projects by priority, then deadline', () => {
    const inputs = fixture();
    inputs.projects[1]!.priority = 1;
    inputs.projects[1]!.deadline = '2027-01-10';
    expect(groupProjectsByTeam(inputs, []).groups[0]!.entries.map((e) => e.project.id)).toEqual([
      'platform-only',
      'shared',
    ]);
  });
});

describe('editing one team’s project effort', () => {
  const updateFor = (inputs: ScenarioInputs) => async (mutate: (next: ScenarioInputs) => void) => {
    mutate(inputs);
    assertInputs(inputs);
  };

  it('updates one contribution without changing any other team or the project itself', async () => {
    const inputs = fixture();
    const projectsBefore = structuredClone(inputs.projects);
    const otherBefore = structuredClone(inputs.estimates.filter((e) => e.id !== 'a'));
    const form = teamEstimateForm(inputs, updateFor(inputs), inputs.projects[0]!, inputs.teams[0]!);
    await form.save({ size: 'custom', personWeeks: '12' });
    expect(inputs.projects).toEqual(projectsBefore);
    expect(inputs.estimates.filter((e) => e.id !== 'a')).toEqual(otherBefore);
    expect(inputs.estimates.find((e) => e.id === 'a')).toMatchObject({
      size: 'custom',
      personWeeks: 12,
    });
    const grouped = groupProjectsByTeam(inputs, calculateForecast(inputs).delivery);
    expect(grouped.groups.find((g) => g.team.id === 'platform')!.personWeeks).toBe(17);
    expect(grouped.groups.find((g) => g.team.id === 'product')!.personWeeks).toBe(8);
  });

  it('removes only the selected team’s involvement', async () => {
    const inputs = fixture();
    await teamEstimateForm(inputs, updateFor(inputs), inputs.projects[0]!, inputs.teams[0]!).save({
      size: 'none',
    });
    expect(inputs.estimates.filter((e) => e.projectId === 'shared')).toEqual([
      { id: 'b', projectId: 'shared', teamId: 'product', size: 'L', personWeeks: 8 },
    ]);
    expect(groupProjectsByTeam(inputs, []).unsizedProjects.map((p) => p.id)).toEqual(['unsized']);
  });

  it('preserves stored effort when keeping a size and resolves changed sizes using current defaults', async () => {
    const inputs = fixture();
    inputs.assumptions.sizing.S = 99;
    await teamEstimateForm(inputs, updateFor(inputs), inputs.projects[0]!, inputs.teams[0]!).save({
      size: 'S',
    });
    expect(inputs.estimates.find((e) => e.id === 'a')!.personWeeks).toBe(2);
    await teamEstimateForm(inputs, updateFor(inputs), inputs.projects[0]!, inputs.teams[0]!).save({
      size: 'M',
    });
    expect(inputs.estimates.find((e) => e.id === 'a')!.personWeeks).toBe(4);
  });
});
