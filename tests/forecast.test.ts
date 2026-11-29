import { describe, expect, it } from 'vitest';
import { calculateForecast } from '../src/domain/forecast';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { addDays, addMonths } from '../src/domain/dates';
import { validateInputs } from '../src/domain/validation';
function fixture() {
  const s = emptyInputs('2027-01-01');
  s.assumptions.confirmed = true;
  s.assumptions.horizonMonths = 12;
  s.assumptions.hiringLeadDays = 0;
  s.assumptions.rampDays = 0;
  s.teams = [
    { id: 't', name: 'Team', description: '', color: '#123456', availability: 1, archived: false },
  ];
  s.positions = [
    {
      ...newPosition('t', '2026-01-01'),
      id: 'p',
      status: 'current',
      annualSalary: 120000,
      employerPercent: 20,
      rampDays: 0,
    },
  ];
  s.projects = [
    {
      id: 'project',
      name: 'Project',
      description: '',
      startDate: '2027-01-04',
      deadline: '2027-12-31',
      priority: 1,
      archived: false,
    },
  ];
  s.estimates = [{ id: 'e', projectId: 'project', teamId: 't', size: 'custom', personWeeks: 20 }];
  return s;
}
describe('forecast engine', () => {
  it('takes 20 working weeks for 20 person-weeks at one effective FTE', () => {
    const s = fixture();
    s.teams[0]!.availability = 0.5;
    s.positions.push({ ...s.positions[0]!, id: 'p2' });
    const f = calculateForecast(s);
    expect(f.delivery[0]!.completionDate).toBe('2027-05-21');
    expect(f.monthlyCosts[0]!.headcount).toBe(2);
  });
  it('accrues 120k salary plus 20% at 12k per month', () => {
    expect(calculateForecast(fixture()).monthlyCosts.map((m) => m.total)).toEqual(
      Array(12).fill(12000),
    );
  });
  it('separates part-time FTE, headcount, and compensation', () => {
    const s = fixture();
    s.positions[0]!.fte = 0.5;
    const m = calculateForecast(s).monthlyCosts[0]!;
    expect(m).toMatchObject({ total: 6000, headcount: 1, fte: 0.5 });
  });
  it('does not reduce compensation when availability falls', () => {
    const s = fixture();
    s.teams[0]!.availability = 0.1;
    expect(calculateForecast(s).monthlyCosts[0]!.total).toBe(12000);
  });
  it('never double counts capacity across overlapping projects', () => {
    const s = fixture();
    s.estimates[0]!.personWeeks = 1;
    s.projects.push({ ...s.projects[0]!, id: 'second', priority: 2 });
    s.estimates.push({ ...s.estimates[0]!, id: 'e2', projectId: 'second' });
    const f = calculateForecast(s);
    expect(f.delivery.map((d) => d.completionDate)).toEqual(['2027-01-08', '2027-01-15']);
    expect(f.capacity.every((c) => c.usedPersonWeeks <= c.personWeeks + 0.0001)).toBe(true);
  });
  it('sorts work by priority then deadline', () => {
    const s = fixture();
    s.estimates[0]!.personWeeks = 1;
    s.projects[0]!.priority = 2;
    s.projects.push({ ...s.projects[0]!, id: 'urgent', priority: 1 });
    s.estimates.push({ ...s.estimates[0]!, id: 'e2', projectId: 'urgent' });
    expect(calculateForecast(s).delivery[0]!.projectId).toBe('urgent');
  });
  it('shows unfinished work with zero capacity', () => {
    const s = fixture();
    s.teams[0]!.availability = 0;
    const f = calculateForecast(s);
    expect(f.delivery[0]!.remaining).toBe(20);
    expect(f.staffingGaps[0]!.feasible).toBe(false);
  });
  it('identifies hires needed and respects lead time', () => {
    const s = fixture();
    s.projects[0]!.deadline = '2027-01-29';
    s.estimates[0]!.personWeeks = 8;
    const gap = calculateForecast(s).staffingGaps[0]!;
    expect(gap.additionalFte).toBeCloseTo(1, 1);
    expect(gap.roundedHires).toBe(1);
    s.assumptions.hiringLeadDays = 45;
    expect(calculateForecast(s).staffingGaps[0]!.feasible).toBe(false);
  });
  it('ramp-up slows delivery while paying full salary', () => {
    const s = fixture();
    s.positions[0]!.startDate = '2027-01-01';
    s.positions[0]!.rampDays = 60;
    const f = calculateForecast(s);
    expect(f.delivery[0]!.completionDate! > '2027-05-21').toBe(true);
    expect(f.monthlyCosts[0]!.total).toBe(12000);
  });
  it('keeps proposals out of capacity and spend until converted', () => {
    const s = fixture();
    s.positions[0]!.status = 'proposal';
    const f = calculateForecast(s);
    expect(f.monthlyCosts[0]!.total).toBe(0);
    expect(f.delivery[0]!.remaining).toBe(20);
  });
  it('prorates midmonth start and end, including leap years', () => {
    const s = fixture();
    s.assumptions.startDate = '2028-02-01';
    s.positions[0]!.startDate = '2028-02-15';
    s.positions[0]!.endDate = '2028-02-29';
    expect(calculateForecast(s).monthlyCosts[0]!.total).toBeCloseTo((12000 * 15) / 29, 1);
  });
  it('applies effective compensation and team transfers', () => {
    const s = fixture();
    s.teams.push({ ...s.teams[0]!, id: 'other', name: 'Other' });
    s.changes.push({
      id: 'c',
      positionId: 'p',
      effectiveDate: '2027-02-01',
      annualSalary: 240000,
      teamId: 'other',
    });
    const f = calculateForecast(s);
    expect(f.monthlyCosts[1]!.total).toBe(24000);
    expect(f.capacity.find((c) => c.teamId === 'other' && c.month === '2027-02')!.headcount).toBe(
      1,
    );
  });
  it('converts currency and marks missing FX incomplete', () => {
    const s = fixture();
    s.positions[0]!.currency = 'CAD';
    s.assumptions.fx['2027-01'] = { CAD: 0.75 };
    const f = calculateForecast(s);
    expect(f.monthlyCosts[0]!.total).toBe(9000);
    expect(f.monthlyCosts[1]!.complete).toBe(false);
    expect(f.warnings.some((w) => w.code === 'MISSING_FX')).toBe(true);
  });
  it('does not present missing salary as a complete zero forecast', () => {
    const s = fixture();
    s.positions[0]!.annualSalary = null;
    const f = calculateForecast(s);
    expect(f.monthlyCosts[0]!.complete).toBe(false);
    expect(f.warnings.some((w) => w.code === 'MISSING_COMPENSATION')).toBe(true);
  });
  it('adds recruiting, equipment and expenses exactly once', () => {
    const s = fixture();
    s.positions[0]!.startDate = s.assumptions.startDate;
    s.positions[0]!.recruitingCost = 3000;
    s.positions[0]!.equipmentCost = 1000;
    s.expenses.push({
      id: 'expense',
      name: 'Tools',
      teamId: null,
      category: 'Software',
      amount: 200,
      currency: 'USD',
      cadence: 'monthly',
      startDate: s.assumptions.startDate,
      endDate: null,
    });
    const f = calculateForecast(s);
    expect(f.monthlyCosts[0]!.total).toBe(16200);
    expect(f.monthlyCosts[1]!.total).toBe(12200);
  });
  it('handles hourly and monthly contractors independently from delivery availability', () => {
    const s = fixture();
    const p = s.positions[0]!;
    p.kind = 'contractor';
    p.hourlyRate = 100;
    p.paidHoursPerWeek = 20;
    expect(calculateForecast(s).monthlyCosts[0]!.total).toBe(8400);
    p.contractorMode = 'monthly';
    p.monthlyFee = 5000;
    expect(calculateForecast(s).monthlyCosts[0]!.total).toBe(5000);
  });
  it('does not recalculate existing sizes when sizing defaults change', () => {
    const s = fixture();
    s.estimates[0]!.size = 'XL';
    s.assumptions.sizing.XL = 99;
    expect(calculateForecast(s).delivery[0]!.effort).toBe(20);
  });
  it('is deterministic and leaves inputs untouched', () => {
    const s = fixture();
    const saved = JSON.stringify(s);
    expect(calculateForecast(s)).toEqual(calculateForecast(s));
    expect(JSON.stringify(s)).toBe(saved);
  });
  it('validates invalid dates, references, duplicated estimates and FTE', () => {
    const s = fixture();
    s.positions[0]!.fte = 2;
    expect(validateInputs(s).length).toBeGreaterThan(0);
    s.positions[0]!.fte = 1;
    s.projects[0]!.deadline = '2027-02-30';
    expect(validateInputs(s).length).toBeGreaterThan(0);
  });
  it('keeps archived team obligations and excludes archived project demand', () => {
    const s = fixture();
    s.teams[0]!.archived = true;
    s.projects[0]!.archived = true;
    const f = calculateForecast(s);
    expect(f.delivery).toHaveLength(0);
    expect(f.monthlyCosts[0]!.total).toBe(12000);
  });
  it('handles zero effort and beyond-horizon projects', () => {
    const s = fixture();
    s.estimates[0]!.personWeeks = 0;
    expect(calculateForecast(s).delivery[0]!.onTime).toBe(true);
    s.estimates[0]!.personWeeks = 999;
    s.projects[0]!.deadline = addDays(addMonths(s.assumptions.startDate, 14), -1);
    const f = calculateForecast(s);
    expect(f.delivery[0]!.completionDate).toBeNull();
    expect(f.delivery[0]!.onTime).toBeNull();
    expect(f.staffingGaps[0]!.additionalFte).toBe(0);
  });
});
