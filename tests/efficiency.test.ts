import { describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { calculateForecast } from '../src/domain/forecast';
import { efficiencyMonths, efficiencyReport, efficiencyRows } from '../src/domain/efficiency';
import { emptyInputs, newPosition } from '../src/domain/sample';

function fixture() {
  const s = emptyInputs('2027-01-01');
  s.assumptions.horizonMonths = 3;
  s.teams = [
    {
      id: 'a',
      name: 'Platform',
      code: 'PLAT',
      description: '',
      color: '#123456',
      availability: 0.5,
      archived: false,
    },
  ];
  s.positions = [
    {
      ...newPosition('a', '2026-01-01'),
      id: 'p',
      status: 'current',
      annualSalary: 120000,
      rampDays: 0,
    },
  ];
  s.projects = [
    {
      id: 'x',
      name: 'Launch',
      description: '',
      startDate: '2027-01-01',
      deadline: '2027-01-29',
      priority: 1,
      archived: false,
      themeId: 'theme-growth',
    },
  ];
  s.estimates = [{ id: 'e', projectId: 'x', teamId: 'a', size: 'custom', personWeeks: 1 }];
  return s;
}
const sum = (values: number[]) => values.reduce((n, v) => n.add(v), new Decimal(0)).toNumber();
describe('efficiency planning signals', () => {
  it('separates deliberate reservations from spare project capacity and committed cost', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const r = efficiencyReport(s, f, '2027-01', '2027-01');
    expect(r.capacity).toMatchObject({ available: 2.1, scheduled: 1 });
    expect(r.capacity.paid).toBeCloseTo(4.2);
    expect(r.capacity.reserved).toBeCloseTo(2.1);
    expect(r.capacity.unused).toBeCloseTo(1.1);
    expect(r.capacity.usePercent).toBeCloseTo(100 / 2.1);
    expect(r.costs).toMatchObject({
      project: 2380.95,
      unused: 2619.05,
      reserved: 5000,
      total: 10000,
      complete: true,
    });
    expect(r.teams[0]!.signal).toBe('Spare project capacity');
  });
  it('does not call reserved capacity spare when project availability is zero', () => {
    const s = fixture();
    s.teams[0]!.availability = 0;
    const r = efficiencyReport(s, calculateForecast(s), '2027-01', '2027-01');
    expect(r.capacity.usePercent).toBeNull();
    expect(r.capacity.unused).toBe(0);
    expect(r.costs.unused).toBe(0);
    expect(r.costs.reserved).toBe(10000);
    expect(r.constraintsWithSpare).toBe(0);
  });
  it('finds spare capacity alongside missed work caused by explicit assignments', () => {
    const s = fixture();
    s.estimates[0]!.allocationMode = 'manual';
    const r = efficiencyReport(s, calculateForecast(s), '2027-01', '2027-01');
    expect(r.capacity.scheduled).toBe(0);
    expect(r.risks).toHaveLength(1);
    expect(r.teams[0]!.overlapMonths).toEqual(['2027-01']);
    expect(r.teams[0]!.signal).toBe('Spare capacity with delivery risk');
  });
  it('identifies capacity matched to the entered work without inferring business value', () => {
    const s = fixture();
    s.estimates[0]!.personWeeks = 2.1;
    const r = efficiencyReport(s, calculateForecast(s), '2027-01', '2027-01');
    expect(r.capacity.usePercent).toBeCloseTo(100);
    expect(r.capacity.unused).toBeCloseTo(0);
    expect(r.teams[0]!.signal).toBe('Capacity matched to plan');
    expect(r.risks).toEqual([]);
  });
  it('does not combine future spare capacity with late work already forecast to finish earlier', () => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-01-04';
    const r = efficiencyReport(s, calculateForecast(s), '2027-02', '2027-03');
    expect(r.capacity.unused).toBeGreaterThan(0);
    expect(r.risks).toEqual([]);
    expect(r.constraintsWithSpare).toBe(0);
    expect(r.costs.total).toBe(20000);
  });
  it('keeps overdue unfinished work visible in later review periods', () => {
    const s = fixture();
    s.estimates[0]!.allocationMode = 'manual';
    const r = efficiencyReport(s, calculateForecast(s), '2027-02', '2027-03');
    expect(r.risks).toHaveLength(1);
    expect(r.risks[0]!.deadline).toBe('2027-01-29');
    expect(r.constraintsWithSpare).toBe(1);
    expect(r.teams[0]!.overlapMonths).toEqual(['2027-02', '2027-03']);
  });
  it('flags milestone risk even when final project delivery is on time', () => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-03-31';
    s.milestones = [
      {
        id: 'm',
        projectId: 'x',
        name: 'Beta',
        description: '',
        owner: '',
        teamId: 'a',
        effortPercent: 100,
        targetDate: '2027-01-04',
        completedDate: null,
        status: 'planned',
      },
    ];
    const r = efficiencyReport(s, calculateForecast(s), '2027-01', '2027-01');
    expect(r.risks).toHaveLength(1);
    expect(r.risks[0]!.target).toBe('Beta');
    s.milestones[0]!.status = 'complete';
    s.milestones[0]!.completedDate = '2027-01-04';
    expect(efficiencyReport(s, calculateForecast(s), '2027-01', '2027-01').risks).toEqual([]);
  });
  it('treats a blocked milestone as a review signal even if its model forecast is on time', () => {
    const s = fixture();
    s.milestones = [
      {
        id: 'm',
        projectId: 'x',
        name: 'Beta',
        description: '',
        owner: '',
        teamId: 'a',
        effortPercent: 100,
        targetDate: '2027-01-29',
        completedDate: null,
        status: 'blocked',
      },
    ];
    const r = efficiencyReport(s, calculateForecast(s), '2027-01', '2027-01');
    expect(r.risks[0]!.target).toBe('Blocked: Beta');
  });
  it('excludes elapsed and partial review months to avoid comparing old capacity with remaining work', () => {
    const s = fixture();
    s.assumptions.statusDate = '2027-01-15';
    const f = calculateForecast(s);
    expect(efficiencyMonths(s, f)).toEqual(['2027-02', '2027-03']);
    expect(() => efficiencyReport(s, f, '2027-01', '2027-03')).toThrow('full forecast months');
    expect(() => efficiencyReport(s, f, '2027-03', '2027-02')).toThrow();
    s.assumptions.statusDate = '2027-03-15';
    expect(efficiencyMonths(s, calculateForecast(s))).toEqual([]);
  });
  it('reconciles business units and themes without duplicating a multi-team project or shared expenses', () => {
    const s = fixture();
    s.businessUnits = [{ id: 'bu', name: 'Commerce', owner: '' }];
    s.projects[0]!.businessUnitId = 'bu';
    s.teams.push({ ...s.teams[0]!, id: 'b', name: 'Data', code: 'DATA' });
    s.positions.push({ ...s.positions[0]!, id: 'q', teamId: 'b' });
    s.estimates.push({ ...s.estimates[0]!, id: 'e2', teamId: 'b' });
    s.expenses = [
      {
        id: 'shared',
        name: 'Tools',
        teamId: null,
        category: 'Software',
        amount: 200,
        currency: 'USD',
        cadence: 'monthly',
        startDate: '2027-01-01',
        endDate: null,
      },
    ];
    const f = calculateForecast(s);
    const r = efficiencyReport(s, f, '2027-01', '2027-01');
    expect(r.themes).toHaveLength(1);
    expect(r.businessUnits).toHaveLength(1);
    expect(r.themes[0]).toMatchObject({ name: 'Growth', projects: 1, scheduled: 2 });
    expect(r.businessUnits[0]!.cost).toBe(r.costs.project);
    expect(sum([r.costs.project, r.costs.unused, r.costs.reserved, r.costs.overhead])).toBe(
      f.monthlyCosts[0]!.total,
    );
    expect(r.costs.overhead).toBe(200);
    const a = efficiencyReport(s, f, '2027-01', '2027-01', 'a');
    expect(a.teams).toHaveLength(1);
    expect(a.costs.total).toBe(10000);
    expect(a.themes[0]!.scheduled).toBe(1);
  });
  it('retains incomplete cost status when salary or FX is missing', () => {
    for (const missing of ['salary', 'fx']) {
      const s = fixture();
      if (missing === 'salary') s.positions[0]!.annualSalary = null;
      else s.positions[0]!.currency = 'CAD';
      const r = efficiencyReport(s, calculateForecast(s), '2027-01', '2027-01');
      expect(r.costs.complete).toBe(false);
      expect(r.teams[0]!.costs.complete).toBe(false);
      expect(r.themes[0]!.complete).toBe(false);
    }
  });
  it('surfaces unentered scope and keeps exported team amounts aligned with the selected period', () => {
    const s = fixture();
    s.estimates = [];
    const f = calculateForecast(s);
    const before = JSON.stringify({ s, f });
    const r = efficiencyReport(s, f, '2027-01', '2027-02');
    expect(r.unsizedProjects.map((p) => p.id)).toEqual(['x']);
    const rows = efficiencyRows(s, f, '2027-01', '2027-02');
    expect(rows[0]).toMatchObject({
      'Team code': 'PLAT',
      'Known team expense USD': 20000,
      'Costs complete': true,
    });
    expect(rows[0]!['Known spare-capacity allocation USD']).toBe(r.teams[0]!.costs.unused);
    expect(JSON.stringify({ s, f })).toBe(before);
  });
});

it('ranks investment by allocated cost and counts a project with two missed targets once', () => {
  const s = fixture();
  s.businessUnits = [
    { id: 'platform', name: 'Platform', owner: '' },
    { id: 'revenue', name: 'Revenue', owner: '' },
  ];
  s.projects[0]!.businessUnitId = 'revenue';
  s.estimates[0]!.personWeeks = 10;
  s.projects.push({
    ...s.projects[0]!,
    id: 'y',
    name: 'Platform work',
    businessUnitId: 'platform',
    priority: 2,
  });
  s.expenses = [
    {
      id: 'shared',
      name: 'Tools',
      teamId: null,
      projectId: 'y',
      category: 'Software',
      amount: 100,
      currency: 'USD',
      cadence: 'once',
      startDate: '2027-01-01',
      endDate: null,
    },
  ];
  s.milestones = [
    {
      id: 'checkpoint',
      projectId: 'x',
      teamId: 'a',
      name: 'Checkpoint',
      description: '',
      owner: '',
      effortPercent: 50,
      targetDate: '2027-01-05',
      status: 'planned',
      completedDate: null,
    },
  ];
  const f = calculateForecast(s);
  const report = efficiencyReport(s, f, '2027-01', '2027-01');
  expect(report.businessUnits.map((b) => b.name)).toEqual(['Revenue', 'Platform']);
  expect(report.teams[0]!.risks).toHaveLength(2);
  expect(efficiencyRows(s, f, '2027-01', '2027-01')[0]!['Projects with missed targets']).toBe(1);
});
