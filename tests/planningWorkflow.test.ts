import { it, expect } from 'vitest';
import Excel from 'exceljs';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { assertInputs } from '../src/domain/validation';
import { calculateForecast } from '../src/domain/forecast';
import { projectForm, teamForm, teamEstimateForm } from '../src/ui/forms';
import {
  progressForm,
  dependencyForm,
  availabilityForm,
  exceptionForm,
} from '../src/ui/planningForms';
import { captureBaseline, applyWhatIf, attributeCosts } from '../src/domain/planning';
import { buildForecastWorkbook, previewImport } from '../src/domain/transfers';
import type { ScenarioInputs } from '../src/domain/types';
const fixture = () => {
  const s = emptyInputs('2027-01-01');
  s.assumptions.horizonMonths = 3;
  s.assumptions.hiringLeadDays = 0;
  s.assumptions.rampDays = 0;
  s.teams = ['API', 'Web'].map((id) => ({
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
    status: 'current' as const,
    rampDays: 0,
  }));
  s.projects = [
    {
      id: 'p',
      name: 'Release',
      description: 'Ship',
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
it('saves a planning review through real form handlers and forecasts the alternative independently', async () => {
  let s = fixture();
  const update = async (fn: (d: ScenarioInputs) => void) => {
    const next = structuredClone(s);
    fn(next);
    assertInputs(next);
    s = next;
  };
  s.departments = [{ id: 'dept', name: 'Engineering', owner: 'Taylor' }];
  s.initiatives = [{ id: 'initiative', name: 'Growth', owner: 'Casey' }];
  const tf = teamForm(s, update, s.teams[0]);
  await tf.save({ ...tf.initial, departmentId: 'dept' });
  const pf = projectForm(s, update, s.projects[0]);
  await pf.save({ ...pf.initial, initiativeId: 'initiative', budgetUSD: '25000' });
  const ef = teamEstimateForm(s, update, s.projects[0]!, s.teams[0]!);
  await ef.save({
    ...ef.initial,
    optimistic: 0.5,
    pessimistic: 2,
    requiredRole: 'Software engineer',
  });
  expect(s.projects[0]!.budgetUSD).toBe(25000);
  expect(s.teams[0]!.departmentId).toBe('dept');
  await dependencyForm(s, update, 'p').save({
    target: 'Web',
    predecessor: JSON.stringify(['p', 'API', null]),
    lagDays: 0,
  });
  const before = calculateForecast(s);
  expect(before.delivery.find((d) => d.teamId === 'Web')!.completionDate).toBe('2027-01-15');
  s.baselines = [captureBaseline(s, before, 'baseline', 'Approved', '2027-01-01')];
  await availabilityForm(s, update).save({
    teamId: 'API',
    month: '2027-01',
    availability: 50,
    note: 'On-call',
  });
  await exceptionForm(s, update).save({
    positionId: 'API',
    startDate: '2027-01-04',
    endDate: '2027-01-08',
    factor: 0,
    reason: 'Leave',
  });
  expect(calculateForecast(s).delivery.find((d) => d.teamId === 'Web')!.completionDate).toBe(
    '2027-01-29',
  );
  await progressForm(
    s,
    update,
    s.estimates.find((e) => e.teamId === 'API')!,
  ).save({ date: '2027-01-18', remaining: 0.5, note: 'Half completed' });
  expect(s.progressUpdates).toHaveLength(1);
  expect(s.estimates.find((e) => e.teamId === 'API')!.optimistic).toBeUndefined();
  const saved = JSON.stringify(s);
  const alternative = applyWhatIf(s, {
    teamId: 'API',
    hires: 1,
    role: 'Software engineer',
    salary: 120000,
    currency: 'USD',
    hireDate: '2027-01-18',
    rampDays: 0,
    scopePercent: 100,
    deadlineShift: 0,
    hireDelay: 0,
    priority: null,
  });
  const f = calculateForecast(alternative);
  expect(
    f.delivery.find((d) => d.teamId === 'Web')!.completionDate! <
      calculateForecast(s).delivery.find((d) => d.teamId === 'Web')!.completionDate!,
  ).toBe(true);
  expect(JSON.stringify(s)).toBe(saved);
  expect(f.monthlyCosts.at(-1)!.cumulative).toBeGreaterThan(
    calculateForecast(s).monthlyCosts.at(-1)!.cumulative,
  );
});
it('exports exact attribution, baselines and input assumptions to a readable workbook', async () => {
  const s = fixture();
  s.estimates[0]!.optimistic = 0.5;
  s.estimates[0]!.pessimistic = 2;
  const f = calculateForecast(s);
  s.baselines = [captureBaseline(s, f, 'b', 'Approved', '2027-01-01')];
  const bytes = await buildForecastWorkbook(
    {
      id: 's',
      workspaceId: 'w',
      name: 'Planning',
      kind: 'plan',
      revision: 1,
      createdAt: '2027-01-01',
      updatedAt: '2027-01-01',
      inputs: s,
    },
    f,
  );
  const book = new Excel.Workbook();
  await book.xlsx.load(bytes as any);
  expect(book.getWorksheet('Captured baselines')!.getCell('A2').value).toBe('Approved');
  const sheet = book.getWorksheet('Cost attribution')!;
  const total = Array.from({ length: sheet.rowCount - 1 }, (_, i) =>
    Number(sheet.getRow(i + 2).getCell(5).value),
  ).reduce((n, v) => n + v, 0);
  expect(total).toBeCloseTo(f.monthlyCosts.at(-1)!.cumulative, 2);
  expect(sheet.rowCount - 1).toBe(attributeCosts(s, f).length);
  expect(book.getWorksheet('Estimate assumptions')!.getCell('D2').value).toBe(0.5);
});
it('validates optional range, role, hiring-stage and project-expense CSV columns', () => {
  const s = fixture();
  s.estimates = [];
  const estimates = previewImport(
    'project,team,personWeeks,optimistic,pessimistic,requiredRole\nRelease,API,4,2,6,Software engineer',
    'estimates',
    s,
  );
  expect(estimates.errors).toEqual([]);
  expect(estimates.next!.estimates[0]).toMatchObject({
    optimistic: 2,
    pessimistic: 6,
    requiredRole: 'Software engineer',
  });
  expect(
    previewImport('project,team,personWeeks,optimistic\nRelease,API,4,8', 'estimates', s).errors
      .length,
  ).toBeGreaterThan(0);
  const position = previewImport(
    'team,role,currency,startDate,hiringStage\nAPI,Engineer,USD,2027-01-01,offer',
    'positions',
    s,
  );
  expect(position.next!.positions.at(-1)!.hiringStage).toBe('offer');
  const expense = previewImport(
    'name,category,amount,currency,cadence,startDate,project\nTools,Software,100,USD,once,2027-01-01,Release',
    'expenses',
    s,
  );
  expect(expense.next!.expenses[0]!.projectId).toBe('p');
});
