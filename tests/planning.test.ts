import { describe, it, expect } from 'vitest';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';
import { validateInputs } from '../src/domain/validation';
import {
  recordProgress,
  captureBaseline,
  baselineDrift,
  bottlenecks,
  attributeCosts,
  projectEconomics,
  portfolioRollups,
  estimateCase,
  applyWhatIf,
  type WhatIfChange,
} from '../src/domain/planning';
const fixture = () => {
  const s = emptyInputs('2027-01-01');
  s.assumptions.confirmed = true;
  s.assumptions.horizonMonths = 3;
  s.assumptions.hiringLeadDays = 0;
  s.assumptions.rampDays = 0;
  s.teams = ['a', 'b'].map((id) => ({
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
    role: 'Engineer',
    status: 'current' as const,
    annualSalary: 120000,
    rampDays: 0,
  }));
  s.projects = [
    {
      id: 'p',
      name: 'Launch',
      description: '',
      startDate: '2027-01-04',
      deadline: '2027-03-31',
      priority: 1,
      archived: false,
    },
  ];
  s.estimates = s.teams.map((t) => ({
    id: t.id,
    projectId: 'p',
    teamId: t.id,
    size: 'custom' as const,
    personWeeks: 1,
  }));
  return s;
};
const dependency = () => ({
  id: 'd',
  projectId: 'p',
  teamId: 'b',
  predecessorProjectId: 'p',
  predecessorTeamId: 'a',
  predecessorMilestoneId: null,
  lagDays: 0,
});
const change: WhatIfChange = {
  hires: 0,
  role: 'Engineer',
  salary: 120000,
  currency: 'USD',
  hireDate: '2027-01-04',
  rampDays: 0,
  scopePercent: 100,
  deadlineShift: 0,
  hireDelay: 0,
  priority: null,
};
describe('staffing searches across handoffs', () => {
  it.each([
    [1, 1],
    [1.000000005, 1],
    [1.000001, null],
  ] as const)('respects a last-day handoff with %s upstream weeks', (effort, expected) => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-01-11';
    s.estimates[0]!.personWeeks = effort;
    s.estimates[1]!.personWeeks = 0.4;
    s.dependencies = [{ ...dependency(), lagDays: 2 }];
    const f = calculateForecast(s);
    expect(f.staffingGaps[1]!.additionalFte).toBe(expected);
    expect(f.delivery[1]!.completionDate).toBe(expected === null ? '2027-01-15' : '2027-01-12');
    expect(f.monthlyCosts).toEqual(calculateForecast(s, { staffing: false }).monthlyCosts);
  });

  it('allows a checkpoint to unlock work before an oversized predecessor finishes', () => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-01-11';
    s.estimates[0]!.personWeeks = 10;
    s.estimates[1]!.personWeeks = 0.4;
    s.milestones = [
      {
        id: 'early',
        projectId: 'p',
        name: 'Interface',
        teamId: 'a',
        description: '',
        owner: '',
        effortPercent: 10,
        targetDate: '2027-01-08',
        status: 'planned',
        completedDate: null,
      },
    ];
    s.dependencies = [
      { ...dependency(), predecessorTeamId: null, predecessorMilestoneId: 'early' },
    ];
    expect(calculateForecast(s).staffingGaps[1]!.additionalFte).toBe(1);
  });

  it('lets hires accelerate both parts of a same-team dependency', () => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-01-11';
    s.projects.push({ ...s.projects[0]!, id: 'next', priority: 2 });
    s.estimates.push({ ...s.estimates[0]!, id: 'next', projectId: 'next' });
    s.dependencies = [{ ...dependency(), projectId: 'next', teamId: 'a' }];
    expect(calculateForecast(s).staffingGaps[0]!.additionalFte).toBe(0.7);
  });

  it('ignores infeasible handoffs outside the horizon while solving an earlier gap', () => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-01-08';
    s.estimates[1]!.personWeeks = 1.5;
    s.projects.push({ ...s.projects[0]!, id: 'later', deadline: '2027-04-01', priority: 2 });
    s.estimates.push(
      ...s.estimates.map((e) => ({
        ...e,
        id: e.id + '-later',
        projectId: 'later',
        personWeeks: 100,
      })),
    );
    s.dependencies = [{ ...dependency(), projectId: 'later', predecessorProjectId: 'later' }];
    const f = calculateForecast(s);
    expect(f.staffingGaps[1]!.additionalFte).toBe(0.5);
    expect(f.delivery.find((d) => d.projectId === 'later' && d.teamId === 'b')!.onTime).toBeNull();
  });

  it('keeps testing a milestone when the final delivery falls outside the horizon', () => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-04-01';
    s.estimates[1]!.personWeeks = 3;
    s.milestones = [
      {
        id: 'early',
        projectId: 'p',
        name: 'Interface',
        teamId: 'b',
        description: '',
        owner: '',
        effortPercent: 50,
        targetDate: '2027-01-10',
        status: 'planned',
        completedDate: null,
      },
    ];
    const f = calculateForecast(s);
    expect(f.staffingGaps[1]!.additionalFte).toBe(0.5);
    expect(f.delivery[1]!.completionDate).toBe('2027-01-22');
  });

  it('does not stop a trial for a different team’s missed target or future work', () => {
    const s = fixture();
    s.estimates.pop();
    s.projects[0]!.deadline = '2027-01-04';
    s.projects.push({
      ...s.projects[0]!,
      id: 'later',
      startDate: '2027-02-01',
      deadline: '2027-02-05',
    });
    s.estimates.push({
      ...s.estimates[0]!,
      id: 'later',
      teamId: 'b',
      projectId: 'later',
      personWeeks: 2.1,
    });
    s.dependencies = [{ ...dependency(), projectId: 'later', lagDays: 3 }];
    const f = calculateForecast(s);
    expect(f.staffingGaps[1]!.additionalFte).toBe(1.1);
    expect(f.delivery[1]!.completionDate).toBe('2027-02-15');
  });
});

describe('planning expansion', () => {
  it('sequences team handoffs without changing costs or duplicating capacity', () => {
    const s = fixture();
    const base = calculateForecast(s);
    s.dependencies = [dependency()];
    const f = calculateForecast(s);
    expect(f.delivery.map((d) => d.completionDate)).toEqual(['2027-01-08', '2027-01-15']);
    expect(f.monthlyCosts).toEqual(base.monthlyCosts);
    expect(f.capacity.every((c) => c.usedPersonWeeks <= c.personWeeks)).toBe(true);
    s.teams.reverse();
    expect(calculateForecast(s).delivery.find((d) => d.teamId === 'b')?.completionDate).toBe(
      '2027-01-15',
    );
  });
  it('supports milestone handoffs, historical completions and calendar lags', () => {
    const s = fixture();
    s.milestones = [
      {
        id: 'm',
        projectId: 'p',
        name: 'API',
        description: '',
        owner: '',
        teamId: 'a',
        effortPercent: 40,
        targetDate: '2027-01-08',
        status: 'planned',
        completedDate: null,
      },
    ];
    s.dependencies = [
      { ...dependency(), predecessorTeamId: null, predecessorMilestoneId: 'm', lagDays: 1 },
    ];
    expect(calculateForecast(s).delivery.find((d) => d.teamId === 'b')?.completionDate).toBe(
      '2027-01-13',
    );
    s.milestones[0]!.status = 'complete';
    s.milestones[0]!.completedDate = '2027-01-04';
    expect(calculateForecast(s).delivery.find((d) => d.teamId === 'b')?.completionDate).toBe(
      '2027-01-12',
    );
  });
  it('rejects dependency cycles and invalid references', () => {
    const s = fixture();
    s.dependencies = [
      dependency(),
      { ...dependency(), id: 'reverse', teamId: 'a', predecessorTeamId: 'b' },
    ];
    expect(validateInputs(s).join(' ')).toContain('cycle');
    s.dependencies = [{ ...dependency(), predecessorTeamId: 'missing' }];
    expect(validateInputs(s).length).toBeGreaterThan(0);
  });
  it('keeps work unresolved behind a predecessor with no capacity', () => {
    const s = fixture();
    s.teams[0]!.availability = 0;
    s.dependencies = [dependency()];
    const f = calculateForecast(s);
    expect(f.delivery.every((d) => d.completionDate === null)).toBe(true);
    expect(f.staffingGaps.find((g) => g.teamId === 'b')?.feasible).toBe(false);
    expect(bottlenecks(s, f).some((b) => b.kind === 'Predecessor handoffs')).toBe(true);
  });
  it('waits for all predecessor teams for project-level handoffs', () => {
    const s = fixture();
    s.estimates[1]!.personWeeks = 2;
    s.projects.push({ ...s.projects[0]!, id: 'next', priority: 2 });
    s.estimates.push({
      id: 'next',
      projectId: 'next',
      teamId: 'a',
      personWeeks: 1,
      size: 'custom',
    });
    s.dependencies = [{ ...dependency(), projectId: 'next', teamId: 'a', predecessorTeamId: null }];
    expect(calculateForecast(s).delivery.find((d) => d.projectId === 'next')?.completionDate).toBe(
      '2027-01-22',
    );
  });
  it('reschedules remaining work from a review date and retains history and baseline', () => {
    const s = fixture();
    s.estimates[0]!.optimistic = 0.5;
    s.estimates[0]!.pessimistic = 2;
    const baseline = captureBaseline(s, calculateForecast(s), 'baseline', 'Approved', '2027-01-01');
    s.baselines = [baseline];
    const saved = JSON.stringify(baseline);
    recordProgress(s, {
      id: 'u',
      estimateId: 'a',
      date: '2027-02-01',
      remaining: 2,
      note: 'Scope grew',
    });
    const f = calculateForecast(s);
    expect(f.resourceUsage.every((u) => u.month >= '2027-02')).toBe(true);
    expect(f.delivery.find((d) => d.teamId === 'a')?.completionDate).toBe('2027-02-12');
    expect(s.progressUpdates?.[0]?.previous).toBe(1);
    expect(s.estimates[0]!.optimistic).toBeUndefined();
    expect(baselineDrift(s, f, baseline)[0]?.days).toBe(35);
    expect(JSON.stringify(baseline)).toBe(saved);
    expect(f.monthlyCosts[0]!.total).toBeGreaterThan(0);
    expect(() =>
      recordProgress(s, { id: 'u2', estimateId: 'a', date: '2027-01-01', remaining: 1, note: '' }),
    ).toThrow();
  });
  it('applies monthly availability and leave without reducing salary', () => {
    const s = fixture();
    const base = calculateForecast(s);
    s.teamAvailability = [
      { id: 'v', teamId: 'a', month: '2027-01', availability: 0.5, note: 'On call' },
    ];
    s.capacityExceptions = [
      {
        id: 'l',
        positionId: 'a',
        startDate: '2027-01-04',
        endDate: '2027-01-08',
        factor: 0,
        reason: 'Leave',
      },
    ];
    const f = calculateForecast(s);
    expect(f.delivery.find((d) => d.teamId === 'a')?.completionDate).toBe('2027-01-22');
    expect(f.monthlyCosts).toEqual(base.monthlyCosts);
    expect(f.capacity.find((c) => c.teamId === 'a' && c.month === '2027-02')?.personWeeks).toBe(
      base.capacity.find((c) => c.teamId === 'a' && c.month === '2027-02')?.personWeeks,
    );
    s.capacityExceptions.push({ ...s.capacityExceptions[0]!, id: 'overlap' });
    expect(validateInputs(s).join(' ')).toContain('overlap');
  });
  it('uses only matching roles and returns unused capacity to other work', () => {
    const s = fixture();
    s.estimates[0]!.requiredRole = 'Designer';
    s.positions.push({ ...s.positions[0]!, id: 'designer', role: 'designer' });
    const f = calculateForecast(s);
    expect(
      f.resourceUsage
        .filter((u) => u.projectId === 'p' && u.teamId === 'a')
        .map((u) => u.positionId),
    ).toEqual(['designer']);
    s.positions.pop();
    expect(calculateForecast(s).delivery.find((d) => d.teamId === 'a')?.completionDate).toBeNull();
    expect(calculateForecast(s).staffingGaps.find((g) => g.teamId === 'a')?.reason).toContain(
      'Role-constrained',
    );
  });
  it('requires role matches for explicit assignments too', () => {
    const s = fixture();
    s.estimates[0]!.requiredRole = 'Designer';
    s.estimates[0]!.allocationMode = 'manual';
    s.allocations = [
      {
        id: 'alloc',
        projectId: 'p',
        teamId: 'a',
        positionId: 'a',
        fraction: 1,
        startDate: '2027-01-01',
        endDate: null,
      },
    ];
    expect(calculateForecast(s).delivery.find((d) => d.teamId === 'a')?.remaining).toBe(1);
  });
  it('reconciles project and residual cost to every monthly cent', () => {
    const s = fixture();
    s.teams[0]!.availability = 0.5;
    s.projects[0]!.budgetUSD = 100;
    s.expenses = [
      {
        id: 'expense',
        projectId: 'p',
        name: 'License',
        teamId: null,
        amount: 123.45,
        currency: 'USD',
        category: 'Software',
        cadence: 'once',
        startDate: '2027-01-01',
        endDate: null,
      },
    ];
    const f = calculateForecast(s);
    const lines = attributeCosts(s, f);
    for (const m of f.monthlyCosts)
      expect(
        Math.round(lines.filter((l) => l.month === m.month).reduce((n, l) => n + l.usd, 0) * 100),
      ).toBe(Math.round(m.total * 100));
    expect(lines.some((l) => l.bucket === 'reserved capacity' && l.usd > 0)).toBe(true);
    expect(lines.some((l) => l.bucket === 'unused capacity' && l.usd > 0)).toBe(true);
    expect(projectEconomics(s, f)[0]!.variance).toBeLessThan(0);
    expect(lines.find((l) => l.projectId === 'p' && l.teamId === null)?.usd).toBe(123.45);
  });
  it('retains missing compensation/FX warnings in project costs', () => {
    const s = fixture();
    s.positions[0]!.annualSalary = null;
    const f = calculateForecast(s);
    expect(projectEconomics(s, f)[0]!.complete).toBe(false);
    expect(f.warnings.length).toBeGreaterThan(0);
  });
  it('rolls up departments without duplicating headcount or shared expense', () => {
    const s = fixture();
    s.departments = [{ id: 'd', name: 'Product', owner: 'Alex' }];
    s.teams[0]!.departmentId = 'd';
    const f = calculateForecast(s);
    const rows = portfolioRollups(s, f);
    expect(rows.reduce((n, r) => n + r.cost, 0)).toBe(f.monthlyCosts.at(-1)!.cumulative);
    expect(rows.map((r) => r.projects.length)).toEqual([1, 1]);
  });
  it('runs effort cases without modifying inputs and validates bounds', () => {
    const s = fixture();
    s.estimates[0]!.optimistic = 0.5;
    s.estimates[0]!.pessimistic = 3;
    const saved = JSON.stringify(s);
    expect(estimateCase(s, 'optimistic').estimates[0]!.personWeeks).toBe(0.5);
    expect(estimateCase(s, 'pessimistic').estimates[0]!.personWeeks).toBe(3);
    expect(estimateCase(s, 'optimistic').estimates[1]!.personWeeks).toBe(1);
    expect(JSON.stringify(s)).toBe(saved);
    s.estimates[0]!.optimistic = 2;
    expect(validateInputs(s).length).toBeGreaterThan(0);
  });
  it('previews hire/scope/date/priority changes independently', () => {
    const s = fixture();
    const saved = JSON.stringify(s);
    const next = applyWhatIf(s, {
      ...change,
      teamId: 'a',
      hires: 2,
      scopePercent: 50,
      deadlineShift: 5,
      priority: 2,
    });
    expect(next.positions.length).toBe(4);
    expect(next.estimates[0]!.personWeeks).toBe(0.5);
    expect(next.estimates[1]!.personWeeks).toBe(1);
    expect(next.projects[0]!.deadline).toBe('2027-04-05');
    expect(calculateForecast(next).monthlyCosts[0]!.total).toBeGreaterThan(
      calculateForecast(s).monthlyCosts[0]!.total,
    );
    expect(JSON.stringify(s)).toBe(saved);
    expect(() => applyWhatIf(s, { ...change, hires: 1 })).toThrow('Choose a team');
  });
  it('flags new hires with unspecified salary instead of making them free', () => {
    const next = applyWhatIf(fixture(), { ...change, teamId: 'a', hires: 1, salary: null });
    expect(calculateForecast(next).monthlyCosts[0]!.complete).toBe(false);
  });
  it('distinguishes identical position and expense IDs, even within one cost category', () => {
    const s = fixture();
    s.projects.push({ ...s.projects[0]!, id: 'q', name: 'Other' });
    s.expenses = [
      {
        id: 'a',
        projectId: 'q',
        name: 'Direct expense',
        teamId: 'a',
        category: 'Salary',
        amount: 100,
        currency: 'USD',
        cadence: 'once',
        startDate: '2027-01-01',
        endDate: null,
      },
    ];
    const f = calculateForecast(s);
    const jan = f.costLines.filter(
      (l) => l.month === '2027-01' && l.sourceId === 'a' && l.category === 'Salary',
    );
    expect(jan).toHaveLength(2);
    expect(new Set(jan.map((l) => l.sourceType)).size).toBe(2);
    const costs = projectEconomics(s, f);
    expect(costs.find((c) => c.project.id === 'q')!.cost).toBe(100);
    expect(costs.find((c) => c.project.id === 'p')!.cost).toBeGreaterThan(100);
    const rows = attributeCosts(s, f);
    expect(rows.filter((r) => r.projectId === 'q').reduce((n, r) => n + r.usd, 0)).toBe(100);
  });
});

describe('review and allocation boundaries', () => {
  const checkpoint = {
    id: 'gate',
    projectId: 'p',
    name: 'API sign-off',
    description: '',
    owner: 'Lead',
    teamId: 'a',
    effortPercent: 50,
    targetDate: '2027-01-15',
    status: 'blocked' as const,
    completedDate: null,
  };

  it('keeps a zero-effort handoff blocked by archived work until the checkpoint is recorded', () => {
    const s = fixture();
    s.projects[0]!.archived = true;
    s.projects.push({ ...s.projects[0]!, id: 'next', name: 'Release', archived: false });
    s.estimates.push({ ...s.estimates[1]!, id: 'release', projectId: 'next', personWeeks: 0 });
    s.milestones = [{ ...checkpoint }];
    s.dependencies = [
      {
        ...dependency(),
        projectId: 'next',
        predecessorTeamId: null,
        predecessorMilestoneId: 'gate',
      },
    ];
    const blocked = calculateForecast(s);
    expect(blocked.warnings.map((w) => w.code)).toContain('ARCHIVED_PREDECESSOR');
    expect(blocked.delivery[0]!.completionDate).toBeNull();
    expect(bottlenecks(s, blocked)).toContainEqual(
      expect.objectContaining({
        kind: 'Predecessor handoffs',
        detail: expect.stringContaining('API sign-off'),
      }),
    );
    s.milestones[0]!.status = 'complete';
    s.milestones[0]!.completedDate = '2027-01-08';
    const cleared = calculateForecast(s);
    expect(cleared.warnings.map((w) => w.code)).not.toContain('ARCHIVED_PREDECESSOR');
    expect(cleared.delivery[0]!.completionDate).toBe('2027-01-11');
    expect(cleared.resourceUsage).toEqual([]);
    expect(cleared.monthlyCosts).toEqual(blocked.monthlyCosts);
  });

  it('distinguishes unsized work, blocked milestones, role constraints and explicit assignments', () => {
    const s = fixture();
    s.projects.push({ ...s.projects[0]!, id: 'new', name: 'Needs estimates' });
    s.milestones = [{ ...checkpoint }];
    s.estimates[0]!.requiredRole = 'Specialist';
    s.estimates[1]!.allocationMode = 'manual';
    const risks = bottlenecks(s, calculateForecast(s));
    expect(risks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ projectId: 'new', kind: 'Missing sizing' }),
        expect.objectContaining({ teamId: 'a', kind: 'Required role' }),
        expect.objectContaining({ teamId: 'b', kind: 'Assigned resources' }),
        expect.objectContaining({ detail: 'API sign-off', kind: 'Blocked milestone' }),
      ]),
    );
  });

  it('shifts only open checkpoints and the selected team’s planned contract, retaining the original review', () => {
    const s = fixture();
    s.milestones = [
      { ...checkpoint },
      { ...checkpoint, id: 'recorded', status: 'complete', completedDate: '2027-01-05' },
    ];
    Object.assign(s.positions[0]!, {
      status: 'planned',
      startDate: '2027-01-01',
      endDate: '2027-01-31',
    });
    const before = structuredClone(s);
    const changed = applyWhatIf(s, {
      ...change,
      teamId: 'a',
      projectId: 'p',
      deadlineShift: 7,
      hireDelay: 31,
    });
    expect(changed.milestones!.map((m) => m.targetDate)).toEqual(['2027-01-22', '2027-01-15']);
    expect(changed.positions[0]).toMatchObject({ startDate: '2027-02-01', endDate: '2027-03-03' });
    expect(changed.positions[1]).toEqual(before.positions[1]);
    expect(calculateForecast(changed).monthlyCosts.map((m) => m.total)).toEqual([
      10000, 20000, 10967.74,
    ]);
    expect(s).toEqual(before);
  });

  it('rejects negative check-ins and invalid previews without editing the source', () => {
    const s = fixture();
    const before = structuredClone(s);
    expect(() =>
      recordProgress(s, {
        id: 'negative',
        estimateId: 'a',
        date: '2027-01-01',
        remaining: -1,
        note: '',
      }),
    ).toThrow('nonnegative');
    expect(() => applyWhatIf(s, { ...change, hires: 101 })).toThrow('positions');
    expect(() => applyWhatIf(s, { ...change, scopePercent: -1 })).toThrow('Scope');
    expect(() => applyWhatIf(s, { ...change, teamId: 'gone' })).toThrow('Unknown team');
    expect(() => applyWhatIf(s, { ...change, projectId: 'gone' })).toThrow('Unknown project');
    expect(s).toEqual(before);
  });

  it('flags orphaned assignments, overlapping changes and mismatched participating teams', () => {
    const s = fixture();
    s.changes = [
      { id: 'a', positionId: 'a', effectiveDate: '2027-02-01', annualSalary: 140000 },
      { id: 'b', positionId: 'a', effectiveDate: '2027-02-01', annualSalary: 130000 },
      { id: 'c', positionId: 'gone', effectiveDate: '2027-02-02', teamId: 'gone' },
    ];
    s.estimates.push({ ...s.estimates[0]!, id: 'c', teamId: 'gone' });
    s.allocations = [
      {
        id: 'other',
        projectId: 'p',
        teamId: 'a',
        positionId: 'b',
        fraction: 1,
        startDate: '2027-01-01',
        endDate: null,
      },
    ];
    expect(validateInputs(s)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Position change references an unknown'),
        expect.stringContaining('Estimate references an unknown'),
        expect.stringContaining('one change is allowed per position'),
        expect.stringContaining('Schedule a team transfer first'),
      ]),
    );
  });

  it('rejects stale organization, review, availability and expense references together', () => {
    const s = fixture();
    s.assumptions.statusDate = '2026-12-31';
    s.estimates[0]!.reviewedDate = '2027-01-02';
    s.teams[0]!.departmentId = 'missing';
    s.projects[0]!.initiativeId = 'missing';
    s.portfolioViews = [
      { id: 'old', name: 'Old org', departmentId: 'missing', initiativeId: null },
    ];
    s.departments = [
      { id: 'same', name: 'Apps', owner: '' },
      { id: 'same', name: 'Data', owner: '' },
    ];
    s.teamAvailability = [
      { id: 'old', teamId: 'missing', month: '2027-01', availability: 1, note: '' },
    ];
    s.capacityExceptions = [
      {
        id: 'old',
        positionId: 'missing',
        startDate: '2027-01-01',
        endDate: '2027-01-03',
        factor: 0,
        reason: 'Leave',
      },
    ];
    s.expenses = [
      {
        id: 'old',
        projectId: 'missing',
        teamId: null,
        name: 'Tools',
        category: 'Software',
        amount: 10,
        currency: 'USD',
        cadence: 'once',
        startDate: '2027-01-01',
        endDate: null,
      },
    ];
    const messages = validateInputs(s);
    for (const phrase of [
      'duplicate IDs',
      'unknown department',
      'unknown initiative',
      'Saved view references',
      'Review date must fall',
      'estimate review cannot follow',
      'Availability references',
      'Capacity exception references',
      'Expense references',
    ]) {
      expect(messages).toContainEqual(expect.stringContaining(phrase));
    }
  });

  it('rejects a nonexistent handoff target or a predecessor defined by both team and milestone', () => {
    const s = fixture();
    s.dependencies = [{ ...dependency(), teamId: 'gone', predecessorMilestoneId: 'missing' }];
    const messages = validateInputs(s);
    expect(messages).toEqual(
      expect.arrayContaining([
        'Dependency requires a target team estimate',
        'Dependency milestone must belong to the predecessor project',
        'Choose a predecessor team or milestone, not both',
      ]),
    );
  });
});
