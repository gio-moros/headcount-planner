import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { calculateForecast } from '../src/domain/forecast';
import {
  milestoneOutlook,
  projectPlanSummary,
  projectsAtRisk,
} from '../src/domain/projectPlanning';
import { emptyInputs, newPosition, sampleInputs } from '../src/domain/sample';
import { assertInputs, validateInputs } from '../src/domain/validation';
import { buildForecastWorkbook, projectPlanRows } from '../src/domain/transfers';
import type { Milestone, ScenarioInputs } from '../src/domain/types';
import { milestoneForm, projectForm, teamEstimateForm } from '../src/ui/forms';
import { LocalRepository } from '../src/data/repository';

function fixture() {
  const s = emptyInputs('2027-01-01');
  Object.assign(s.assumptions, {
    horizonMonths: 3,
    hiringLeadDays: 0,
    rampDays: 0,
    confirmed: true,
  });
  s.teams = ['Primary', 'Dependency'].map((id) => ({
    id,
    name: id,
    description: '',
    color: '#123456',
    availability: 1,
    archived: false,
  }));
  s.positions = s.teams.map((t) => ({
    ...newPosition(t.id, '2026-01-01'),
    id: t.id,
    annualSalary: 120000,
    employerPercent: 20,
    rampDays: 0,
  }));
  s.projects = [
    {
      id: 'p',
      name: 'Workspace',
      description: 'Launch a usable workspace.',
      startDate: '2027-01-04',
      deadline: '2027-03-31',
      priority: 1,
      archived: false,
      primaryTeamId: 'Primary',
      engineeringOwner: 'Engineering lead',
      productOwner: 'Product lead',
    },
  ];
  s.estimates = s.teams.map((t, i) => ({
    id: `estimate-${t.id}`,
    projectId: 'p',
    teamId: t.id,
    size: 'custom' as const,
    personWeeks: i ? 8 : 4,
    deliverable: i ? 'Integrated data API' : 'Customer experience',
  }));
  return s;
}
function milestone(s: ScenarioInputs, overrides: Partial<Milestone> = {}) {
  const m: Milestone = {
    id: `milestone-${s.milestones?.length ?? 0}`,
    projectId: 'p',
    name: 'Beta ready',
    description: 'Acceptance tests pass.',
    owner: 'Engineering lead',
    teamId: 'Primary',
    effortPercent: 50,
    targetDate: '2027-01-15',
    status: 'planned',
    completedDate: null,
    ...overrides,
  };
  s.milestones = [...(s.milestones ?? []), m];
  return m;
}
const updateFor = (s: ScenarioInputs) => async (mutate: (next: ScenarioInputs) => void) => {
  const next = structuredClone(s);
  mutate(next);
  assertInputs(next);
  Object.assign(s, next);
};

describe('project and milestone forecasting', () => {
  it('forecasts cumulative checkpoints per team and waits for every team on shared milestones', () => {
    const s = fixture();
    milestone(s);
    milestone(s, { teamId: null, targetDate: '2027-01-29' });
    milestone(s, { teamId: null, effortPercent: 100, targetDate: '2027-03-31' });
    const f = calculateForecast(s);
    expect(f.milestones.map((m) => m.forecastDate)).toEqual([
      '2027-01-15',
      '2027-01-29',
      '2027-02-26',
    ]);
    expect(
      f.milestones[1]!.teams.map((t) => [t.teamId, t.requiredPersonWeeks, t.forecastDate]),
    ).toEqual([
      ['Primary', 2, '2027-01-15'],
      ['Dependency', 4, '2027-01-29'],
    ]);
    const plan = projectPlanSummary(s, f, s.projects[0]!);
    expect(plan.completionDate).toBe('2027-02-26');
    expect(plan.personWeeks).toBe(12);
    expect(plan.missing).toEqual([]);
  });

  it('observes the same work without increasing effort, payroll, headcount, or allocations', () => {
    const s = fixture();
    const before = calculateForecast(s);
    milestone(s);
    milestone(s, { effortPercent: 100, targetDate: '2027-02-01' });
    const inputBefore = JSON.stringify(s);
    const after = calculateForecast(s);
    expect(after.delivery).toEqual(before.delivery);
    expect(after.capacity).toEqual(before.capacity);
    expect(after.resourceUsage).toEqual(before.resourceUsage);
    expect(after.monthlyCosts).toEqual(before.monthlyCosts);
    expect(after.costLines).toEqual(before.costLines);
    expect(JSON.stringify(s)).toBe(inputBefore);
  });

  it('finds hiring needs for an early milestone even when the final deadline is achievable', () => {
    const s = fixture();
    expect(calculateForecast(s).staffingGaps.every((g) => g.additionalFte === 0)).toBe(true);
    milestone(s, { targetDate: '2027-01-08' });
    const f = calculateForecast(s);
    expect(f.delivery.every((d) => d.onTime)).toBe(true);
    expect(f.milestones[0]).toMatchObject({ forecastDate: '2027-01-15', onTime: false });
    expect(f.staffingGaps.find((g) => g.teamId === 'Primary')).toMatchObject({
      additionalFte: 1,
      roundedHires: 1,
      feasible: true,
    });
    expect(f.staffingGaps.find((g) => g.teamId === 'Dependency')!.additionalFte).toBe(0);
    expect([...projectsAtRisk(f)]).toEqual(['p']);
    s.positions.push({ ...s.positions[0]!, id: 'hire' });
    expect(calculateForecast(s).milestones[0]!.forecastDate).toBe('2027-01-08');
    s.positions.pop();
    s.assumptions.hiringLeadDays = 30;
    expect(calculateForecast(s).staffingGaps.find((g) => g.teamId === 'Primary')!.feasible).toBe(
      false,
    );
  });

  it('honors competing project priorities and explicit resource reservations', () => {
    const s = fixture();
    s.projects[0]!.priority = 2;
    s.projects.push({ ...s.projects[0]!, id: 'urgent', priority: 1 });
    s.estimates.push({
      ...s.estimates[0]!,
      id: 'urgent-effort',
      projectId: 'urgent',
      personWeeks: 2,
    });
    milestone(s, { targetDate: '2027-01-29' });
    expect(calculateForecast(s).milestones[0]!.forecastDate).toBe('2027-01-29');
    s.estimates[0]!.allocationMode = 'manual';
    s.allocations = [
      {
        id: 'allocation',
        projectId: 'p',
        teamId: 'Primary',
        positionId: 'Primary',
        fraction: 0.5,
        startDate: '2027-01-04',
        endDate: null,
      },
    ];
    s.milestones![0]!.targetDate = '2027-01-15';
    const f = calculateForecast(s);
    expect(f.milestones[0]!.forecastDate).toBe('2027-01-29');
    expect(f.staffingGaps.find((g) => g.teamId === 'Primary')!.reason).toContain(
      'explicitly assigned',
    );
  });

  it('respects ramp-up, employment starts, and effective team transfers', () => {
    const s = fixture();
    s.positions[0]!.startDate = '2027-01-11';
    s.positions[0]!.rampDays = 5;
    milestone(s, { effortPercent: 25, targetDate: '2027-02-01' });
    // Jan 11–15 delivers .6 person-weeks; Jan 18–19 adds .4.
    expect(calculateForecast(s).milestones[0]!.forecastDate).toBe('2027-01-19');
    s.changes.push({
      id: 'transfer',
      positionId: 'Primary',
      effectiveDate: '2027-01-18',
      teamId: 'Dependency',
    });
    expect(calculateForecast(s).milestones[0]).toMatchObject({ forecastDate: null, onTime: false });
  });

  it('represents zero effort, missing sizing, and unfinished work beyond the horizon explicitly', () => {
    const s = fixture();
    milestone(s);
    s.estimates[0]!.personWeeks = 0;
    expect(calculateForecast(s).milestones[0]!.forecastDate).toBe('2027-01-04');
    s.estimates = [];
    s.projects[0]!.primaryTeamId = null;
    s.milestones![0]!.teamId = null;
    expect(calculateForecast(s).milestones[0]).toMatchObject({
      state: 'unsized',
      forecastDate: null,
      onTime: null,
    });
    const future = fixture();
    milestone(future, { targetDate: '2027-03-15' });
    future.assumptions.horizonMonths = 1;
    future.estimates[0]!.personWeeks = 100;
    expect(calculateForecast(future).milestones[0]).toMatchObject({
      forecastDate: null,
      onTime: null,
    });
    expect(calculateForecast(future).staffingGaps.every((g) => g.additionalFte === 0)).toBe(true);
  });

  it('tracks completed milestones as history and blocked milestones as unresolved risks', () => {
    const s = fixture();
    milestone(s, { status: 'complete', completedDate: '2027-01-18' });
    const f = calculateForecast(s);
    expect(f.milestones[0]).toMatchObject({
      state: 'complete',
      forecastDate: '2027-01-18',
      onTime: false,
    });
    expect(milestoneOutlook(f.milestones[0])).toBe('Completed late');
    expect(f.staffingGaps.every((g) => g.additionalFte === 0)).toBe(true);
    expect(projectsAtRisk(f).size).toBe(0);
    milestone(s, { status: 'blocked', targetDate: '2027-02-01' });
    const blocked = calculateForecast(s);
    expect(blocked.milestones[1]).toMatchObject({ state: 'blocked', forecastDate: '2027-01-15' });
    expect(milestoneOutlook(blocked.milestones[1])).toBe('Blocked');
    expect(projectsAtRisk(blocked).size).toBe(1);
  });

  it('excludes archived project checkpoints from delivery and hiring but retains completion history', () => {
    const s = fixture();
    milestone(s, { targetDate: '2027-01-08' });
    milestone(s, { status: 'complete', completedDate: '2027-01-14' });
    s.projects[0]!.archived = true;
    const f = calculateForecast(s);
    expect(f.milestones[0]).toMatchObject({ state: 'archived', forecastDate: null });
    expect(f.milestones[1]!.state).toBe('complete');
    expect(f.delivery).toEqual([]);
    expect(f.staffingGaps.every((g) => g.additionalFte === 0)).toBe(true);
    expect(projectsAtRisk(f).size).toBe(0);
  });
});

describe('project planning validation and editing', () => {
  it('accepts older scenarios and reports incomplete planning metadata without inventing owners', () => {
    const s = fixture();
    delete s.projects[0]!.primaryTeamId;
    delete s.projects[0]!.engineeringOwner;
    delete s.projects[0]!.productOwner;
    expect(validateInputs(s)).toEqual([]);
    const plan = projectPlanSummary(s, calculateForecast(s), s.projects[0]!);
    expect(plan.missing).toContain('Choose a primary team.');
    expect(plan.missing).toContain('Assign an engineering owner.');
    expect(plan.missing).toContain('Add delivery milestones.');
  });

  it('requires a sized primary team and valid milestone references, percentages, dates, and completion status', () => {
    const s = fixture();
    s.projects[0]!.primaryTeamId = 'missing';
    expect(validateInputs(s).join(' ')).toContain('primary team');
    s.projects[0]!.primaryTeamId = 'Primary';
    milestone(s);
    for (const bad of [
      { projectId: 'missing' },
      { teamId: 'missing' },
      { effortPercent: 0 },
      { effortPercent: 101 },
      { targetDate: '2027-01-03' },
      { targetDate: '2027-04-01' },
      { targetDate: '2027-02-30' },
      { status: 'complete' as const },
      { completedDate: '2027-01-14' },
      { status: 'complete' as const, completedDate: '2027-01-01' },
    ]) {
      const copy = structuredClone(s);
      Object.assign(copy.milestones![0]!, bad);
      expect(validateInputs(copy).length).toBeGreaterThan(0);
    }
    s.milestones!.push({ ...s.milestones![0]! });
    expect(validateInputs(s).join(' ')).toContain('duplicate IDs');
  });

  it('saves owners, primary team, separate team deliverables and estimates, retaining allocations and milestones', async () => {
    const s = fixture();
    milestone(s);
    s.estimates[0]!.allocationMode = 'manual';
    s.allocations = [
      {
        id: 'a',
        projectId: 'p',
        teamId: 'Primary',
        positionId: 'Primary',
        fraction: 0.5,
        startDate: '2027-01-04',
        endDate: null,
      },
    ];
    const form = projectForm(s, updateFor(s), s.projects[0]!);
    const before = structuredClone(s);
    await form.save({
      ...form.initial,
      name: 'New workspace',
      engineeringOwner: ' Alex ',
      productOwner: ' Jamie ',
      primaryTeamId: 'Dependency',
      effort_Dependency: '10',
      deliverable_Dependency: 'Validated API',
    });
    expect(s.projects[0]).toMatchObject({
      name: 'New workspace',
      primaryTeamId: 'Dependency',
      engineeringOwner: 'Alex',
      productOwner: 'Jamie',
    });
    expect(s.estimates[1]).toMatchObject({ personWeeks: 10, deliverable: 'Validated API' });
    expect(s.estimates[0]).toEqual(before.estimates[0]);
    expect(s.allocations).toEqual(before.allocations);
    expect(s.milestones).toEqual(before.milestones);
  });

  it('protects scoped milestones and primary teams when removing team estimates', async () => {
    const s = fixture();
    milestone(s, { teamId: 'Dependency' });
    await expect(
      teamEstimateForm(s, updateFor(s), s.projects[0]!, s.teams[1]!).save({ size: 'none' }),
    ).rejects.toThrow('Reassign or remove');
    await expect(
      teamEstimateForm(s, updateFor(s), s.projects[0]!, s.teams[0]!).save({ size: 'none' }),
    ).rejects.toThrow('primary team');
    expect(s.estimates.length).toBe(2);
    s.milestones![0]!.teamId = null;
    await teamEstimateForm(s, updateFor(s), s.projects[0]!, s.teams[1]!).save({ size: 'none' });
    expect(s.estimates.length).toBe(1);
    expect(calculateForecast(s).milestones[0]!.teams.length).toBe(1);
  });

  it('reforecasts milestones when remaining effort changes without rewriting the milestone definition', async () => {
    const s = fixture();
    milestone(s);
    const before = structuredClone(s.milestones);
    await teamEstimateForm(s, updateFor(s), s.projects[0]!, s.teams[0]!).save({
      size: 'custom',
      personWeeks: '8',
      deliverable: 'Expanded scope',
    });
    expect(s.milestones).toEqual(before);
    expect(calculateForecast(s).milestones[0]!.forecastDate).toBe('2027-01-29');
  });

  it('creates, completes, and reopens milestones without subtracting project effort', async () => {
    const s = fixture();
    const create = milestoneForm(s, updateFor(s), s.projects[0]!);
    await create.save({
      ...create.initial,
      name: 'Integration ready',
      teamId: 'Dependency',
      effortPercent: '25',
      targetDate: '2027-01-15',
    });
    expect(s.milestones![0]).toMatchObject({
      name: 'Integration ready',
      teamId: 'Dependency',
      effortPercent: 25,
    });
    const estimatesBefore = structuredClone(s.estimates);
    const edit = milestoneForm(s, updateFor(s), s.projects[0]!, s.milestones![0]);
    await expect(edit.save({ ...edit.initial, status: 'complete' })).rejects.toThrow(
      'completion date',
    );
    await edit.save({ ...edit.initial, status: 'complete', completedDate: '2027-01-14' });
    expect(calculateForecast(s).milestones[0]!.state).toBe('complete');
    const reopen = milestoneForm(s, updateFor(s), s.projects[0]!, s.milestones![0]);
    await reopen.save({ ...reopen.initial, status: 'in_progress' });
    expect(s.milestones![0]!.completedDate).toBeNull();
    expect(s.estimates).toEqual(estimatesBefore);
  });

  it('provides a valid sample with owners, primary and dependency estimates, and milestones', () => {
    const s = sampleInputs('2027-01-01');
    expect(validateInputs(s)).toEqual([]);
    expect(s.projects.every((p) => p.primaryTeamId && p.engineeringOwner && p.productOwner)).toBe(
      true,
    );
    expect(s.milestones).toHaveLength(6);
    expect(s.estimates.every((e) => e.deliverable)).toBe(true);
  });
});

describe('project planning persistence and exports', () => {
  it('copies project metadata and milestones independently and keeps snapshots immutable', async () => {
    const storage = new Map<string, string>();
    const r = new LocalRepository({
      getItem: async (k) => storage.get(k) ?? null,
      setItem: async (k, v) => {
        storage.set(k, v);
      },
    });
    const workspace = (await r.list()).workspaces[0]!;
    const s = fixture();
    milestone(s);
    const base = await r.create(workspace.id, 'Delivery plan', s);
    const copy = await r.clone(base, 'Alternative', false);
    const snapshot = await r.clone(base, 'Review', true);
    copy.inputs.projects[0]!.engineeringOwner = 'New owner';
    copy.inputs.milestones![0]!.effortPercent = 75;
    await r.save(copy, copy.inputs);
    const saved = (await r.list()).scenarios;
    expect(saved.find((x) => x.id === base.id)!.inputs).toEqual(s);
    expect(saved.find((x) => x.id === snapshot.id)!.inputs).toEqual(s);
    expect(saved.find((x) => x.id === copy.id)!.inputs.milestones![0]!.effortPercent).toBe(75);
    await expect(r.save(snapshot, copy.inputs)).rejects.toThrow('read-only');
  });

  it('exports owners, team roles and deliverables, and matching milestone forecasts to XLSX', async () => {
    const s = fixture();
    milestone(s);
    const f = calculateForecast(s);
    const rows = projectPlanRows(s, f);
    expect(rows.projects[0]).toMatchObject({
      'Engineering owner': 'Engineering lead',
      'Primary team': 'Primary',
      Forecast: '2027-02-26',
    });
    expect(rows.estimates.map((r) => r.Contribution)).toEqual(['Primary', 'Dependency']);
    expect(rows.milestones[0]).toMatchObject({
      'Forecast date': '2027-01-15',
      Outlook: 'On track',
    });
    const scenario = {
      id: 's',
      workspaceId: 'w',
      name: 'Plan',
      kind: 'plan' as const,
      revision: 1,
      createdAt: '',
      updatedAt: '',
      inputs: s,
    };
    const bytes = await buildForecastWorkbook(scenario, f, [{ scenario, forecast: f }]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    expect(workbook.getWorksheet('Project plans')!.getCell('E2').value).toBe('Engineering lead');
    expect(workbook.getWorksheet('Team estimates')!.getCell('E3').value).toBe(
      'Integrated data API',
    );
    expect(workbook.getWorksheet('Delivery milestones')!.getCell('J2').value).toBe('2027-01-15');
    expect(workbook.getWorksheet('Comparison milestones')!.rowCount).toBe(2);
  });
});
