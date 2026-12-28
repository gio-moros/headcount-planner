import Decimal from 'decimal.js';
import { addDays, daysBetween } from './dates';
import { newPosition } from './sample';
import { projectPlanSummary } from './projectPlanning';
import { teamLabel } from './teams';
import { projectClassification } from './projectClassification';
import { assertInputs } from './validation';
import type { Forecast, PlanBaseline, ProgressUpdate, ScenarioInputs } from './types';

export function recordProgress(s: ScenarioInputs, update: Omit<ProgressUpdate, 'previous'>) {
  if (!Number.isFinite(update.remaining) || update.remaining < 0)
    throw new Error('Remaining effort must be nonnegative.');
  const estimate = s.estimates.find((e) => e.id === update.estimateId);
  if (!estimate) throw new Error('Estimate no longer exists. Reload the plan.');
  if (update.date < (s.assumptions.statusDate ?? s.assumptions.startDate))
    throw new Error('Check-ins cannot precede the current review date.');
  const previous = estimate.personWeeks;
  estimate.personWeeks = update.remaining;
  estimate.size = 'custom';
  estimate.reviewedDate = update.date;
  if (previous !== update.remaining) {
    delete estimate.optimistic;
    delete estimate.pessimistic;
  }
  s.assumptions.statusDate = update.date;
  s.progressUpdates = [...(s.progressUpdates ?? []), { ...update, previous }];
}
export function captureBaseline(
  s: ScenarioInputs,
  f: Forecast,
  id: string,
  name: string,
  date: string,
): PlanBaseline {
  return {
    id,
    name,
    capturedDate: date,
    engineVersion: f.version,
    projects: s.projects
      .filter((p) => !p.archived)
      .map((p) => {
        const plan = projectPlanSummary(s, f, p);
        return {
          projectId: p.id,
          deadline: p.deadline,
          completionDate: plan.completionDate,
          effort: plan.personWeeks,
        };
      }),
  };
}
export function baselineDrift(s: ScenarioInputs, f: Forecast, baseline?: PlanBaseline) {
  return s.projects
    .filter((p) => !p.archived)
    .map((project) => {
      const current = projectPlanSummary(s, f, project);
      const before = baseline?.projects.find((p) => p.projectId === project.id);
      return {
        project,
        current: current.completionDate,
        baseline: before?.completionDate ?? null,
        days:
          before?.completionDate && current.completionDate
            ? daysBetween(before.completionDate, current.completionDate)
            : null,
        effort: current.personWeeks,
        effortDelta: before ? current.personWeeks - before.effort : null,
        reviewed:
          current.estimates.length > 0 &&
          current.estimates.every(
            (e) =>
              !!e.reviewedDate &&
              e.reviewedDate >= (s.assumptions.statusDate ?? s.assumptions.startDate),
          ),
        newSinceBaseline: !!baseline && !before,
      };
    });
}
export interface Bottleneck {
  projectId: string;
  teamId: string | null;
  kind: string;
  detail: string;
  action: string;
}
export function bottlenecks(s: ScenarioInputs, f: Forecast): Bottleneck[] {
  const result: Bottleneck[] = [];
  for (const project of s.projects.filter((p) => !p.archived)) {
    const plan = projectPlanSummary(s, f, project);
    if (!plan.estimates.length)
      result.push({
        projectId: project.id,
        teamId: null,
        kind: 'Missing sizing',
        detail: 'No participating team has an effort estimate.',
        action: 'Add team estimates',
      });
    for (const row of plan.delivery.filter((r) => r.onTime === false || !r.completionDate)) {
      const estimate = s.estimates.find(
        (e) => e.projectId === project.id && e.teamId === row.teamId,
      )!;
      const cap = f.capacity.filter(
        (c) =>
          c.teamId === row.teamId &&
          c.month >= (s.assumptions.statusDate ?? s.assumptions.startDate).slice(0, 7) &&
          c.month <= project.deadline.slice(0, 7),
      );
      const add = (kind: string, detail: string, action: string) =>
        result.push({ projectId: project.id, teamId: row.teamId, kind, detail, action });
      const deps =
        s.dependencies?.filter((d) => d.projectId === project.id && d.teamId === row.teamId) ?? [];
      if (deps.length)
        add(
          'Predecessor handoffs',
          deps
            .map(
              (d) =>
                `${s.projects.find((p) => p.id === d.predecessorProjectId)?.name}: ${d.predecessorMilestoneId ? s.milestones?.find((m) => m.id === d.predecessorMilestoneId)?.name : 'team completion'} + ${d.lagDays} calendar-day lag`,
            )
            .join('; '),
          'Review dependencies',
        );
      if (estimate.requiredRole?.trim())
        add(
          'Required role',
          `Only positions with role “${estimate.requiredRole}” can contribute. Generic headcount is not interchangeable.`,
          'Review matching positions',
        );
      if (estimate.allocationMode === 'manual')
        add(
          'Assigned resources',
          'This work uses only its explicit position assignments, within their dates and shares.',
          'Adjust assignments',
        );
      if (!cap.some((c) => c.personWeeks > 0))
        add(
          'No capacity before target',
          'No project capacity is available in the target months. Check employment dates, availability, and leave.',
          'Review availability',
        );
      const competing = s.projects.filter(
        (p) =>
          p.id !== project.id &&
          !p.archived &&
          p.startDate <= project.deadline &&
          s.estimates.some((e) => e.projectId === p.id && e.teamId === row.teamId),
      );
      if (competing.length)
        add(
          'Shared team commitments',
          `${competing
            .map((p) => p.name)
            .slice(0, 4)
            .join(
              ', ',
            )}${competing.length > 4 ? ` and ${competing.length - 4} more` : ''} also use this team. Preview a priority change to measure its effect.`,
          'Try a priority change',
        );
      const hires = s.positions.filter(
        (p) =>
          p.teamId === row.teamId &&
          p.status === 'planned' &&
          p.startDate > (s.assumptions.statusDate ?? s.assumptions.startDate),
      );
      if (hires.length)
        add(
          'Future capacity',
          `${hires.length} planned hire(s) start later; ramp-up and availability limit their initial contribution.`,
          'Review hiring dates',
        );
      add(
        'Capacity versus remaining work',
        `${row.effort} person-weeks to deliver; ${row.remaining} remain unfinished at the horizon. Current completion: ${row.completionDate ?? 'not reached'}.`,
        'Review scope and target',
      );
    }
    for (const m of plan.risks)
      if (m.state === 'blocked')
        result.push({
          projectId: project.id,
          teamId: null,
          kind: 'Blocked milestone',
          detail: s.milestones?.find((x) => x.id === m.milestoneId)?.name ?? 'Blocked checkpoint',
          action: 'Resolve milestone blocker',
        });
  }
  return result;
}
export interface AttributionLine {
  month: string;
  projectId: string | null;
  bucket: 'project' | 'unused capacity' | 'reserved capacity' | 'overhead';
  teamId: string | null;
  usd: number;
  complete: boolean;
}
/** Allocate cents once. Payroll attributed to productive work / paid FTE weeks; all residual cost remains visible. */
export function attributeCosts(s: ScenarioInputs, f: Forecast): AttributionLine[] {
  const result: AttributionLine[] = [];
  const labor = new Set(['Salary', 'Bonus', 'Employer contributions', 'Benefits', 'Contractors']);
  const resourceKey = (month: string, position: string, team: string | null) =>
    JSON.stringify([month, position, team]);
  const expenses = new Map(s.expenses.map((expense) => [expense.id, expense]));
  const capacity = new Map<string, Forecast['resourceCapacity'][number]>();
  for (const row of f.resourceCapacity) {
    const key = resourceKey(row.month, row.positionId, row.teamId);
    if (!capacity.has(key)) capacity.set(key, row);
  }
  const contributions = new Map<string, Forecast['resourceUsage']>();
  for (const row of f.resourceUsage) {
    const key = resourceKey(row.month, row.positionId, row.teamId);
    const rows = contributions.get(key) ?? [];
    rows.push(row);
    contributions.set(key, rows);
  }
  for (const line of f.costLines) {
    const expense = line.sourceType === 'expense' ? expenses.get(line.sourceId) : undefined;
    const base = { month: line.month, teamId: line.teamId, complete: line.usd !== null };
    if (expense?.projectId) {
      result.push({ ...base, projectId: expense.projectId, bucket: 'project', usd: line.usd ?? 0 });
      continue;
    }
    const key = resourceKey(line.month, line.sourceId, line.teamId);
    const cap = capacity.get(key);
    if (line.sourceType !== 'position' || !labor.has(line.category) || !cap?.paidPersonWeeks) {
      result.push({ ...base, projectId: null, bucket: 'overhead', usd: line.usd ?? 0 });
      continue;
    }
    const usage = contributions.get(key) ?? [];
    const total = new Decimal(line.usd ?? 0);
    const totalUsed = usage.reduce((n, u) => n + u.personWeeks, 0);
    const denominator = Math.max(cap.paidPersonWeeks, totalUsed, cap.personWeeks);
    let remaining = total;
    for (const u of usage) {
      const value = Decimal.min(
        remaining,
        total.mul(u.personWeeks).div(denominator).toDecimalPlaces(2),
      );
      remaining = remaining.sub(value);
      result.push({ ...base, projectId: u.projectId, bucket: 'project', usd: value.toNumber() });
    }
    const idle = Math.max(0, cap.personWeeks - totalUsed);
    const unused = Decimal.min(remaining, total.mul(idle).div(denominator).toDecimalPlaces(2));
    result.push({ ...base, projectId: null, bucket: 'unused capacity', usd: unused.toNumber() });
    result.push({
      ...base,
      projectId: null,
      bucket: 'reserved capacity',
      usd: remaining.sub(unused).toNumber(),
    });
  }
  return result;
}
export function projectEconomics(s: ScenarioInputs, f: Forecast, lines = attributeCosts(s, f)) {
  const byProject = new Map<string | null, AttributionLine[]>();
  for (const line of lines) {
    const rows = byProject.get(line.projectId) ?? [];
    rows.push(line);
    byProject.set(line.projectId, rows);
  }
  return s.projects.map((project) => {
    const selected = byProject.get(project.id) ?? [];
    const cost = selected.reduce((n, l) => n.add(l.usd), new Decimal(0)).toNumber();
    const complete = selected.every((l) => l.complete);
    return {
      project,
      cost,
      complete,
      budget: project.budgetUSD ?? null,
      variance:
        !complete || project.budgetUSD == null
          ? null
          : new Decimal(project.budgetUSD).sub(cost).toNumber(),
    };
  });
}
export function portfolioRollups(s: ScenarioInputs, f: Forecast) {
  return [...(s.departments ?? []), { id: '', name: 'Unassigned department', owner: '' }].map(
    (department) => {
      const teams = s.teams.filter((t) => (t.departmentId ?? '') === department.id);
      const ids = new Set(teams.map((t) => t.id));
      const costs = f.costLines.filter((l) => !!l.teamId && ids.has(l.teamId));
      const projects = s.projects.filter(
        (p) => !p.archived && s.estimates.some((e) => e.projectId === p.id && ids.has(e.teamId)),
      );
      return {
        department,
        teams,
        projects,
        cost: costs.reduce((n, c) => n.add(c.usd ?? 0), new Decimal(0)).toNumber(),
        complete: costs.every((c) => c.usd !== null),
        capacity: f.capacity.filter((c) => ids.has(c.teamId)),
      };
    },
  );
}
export type EstimateCase = 'optimistic' | 'expected' | 'pessimistic';
export function estimateCase(s: ScenarioInputs, which: EstimateCase) {
  const copy = structuredClone(s);
  if (which !== 'expected')
    copy.estimates = copy.estimates.map((e) => ({
      ...e,
      personWeeks: e[which] ?? e.personWeeks,
      optimistic: undefined,
      pessimistic: undefined,
    }));
  return copy;
}
export interface WhatIfChange {
  employerPercent?: number;
  bonusPercent?: number;
  annualBenefits?: number;
  recruitingCost?: number;
  equipmentCost?: number;
  teamId?: string;
  projectId?: string;
  hires: number;
  role: string;
  salary: number | null;
  currency: string;
  hireDate: string;
  rampDays: number;
  scopePercent: number;
  deadlineShift: number;
  hireDelay: number;
  priority: number | null;
}
export function applyWhatIf(s: ScenarioInputs, change: WhatIfChange) {
  const next = structuredClone(s);
  if (!Number.isInteger(change.hires) || change.hires < 0 || change.hires > 100)
    throw new Error('Use 0–100 additional positions.');
  if (!Number.isFinite(change.scopePercent) || change.scopePercent < 0)
    throw new Error('Scope percentage must be nonnegative.');
  for (const key of ['deadlineShift', 'hireDelay'] as const)
    if (!Number.isInteger(change[key])) throw new Error('Date shifts must be whole days.');
  if (change.hires && !next.teams.some((t) => t.id === change.teamId))
    throw new Error('Choose a team for additional positions.');
  if (change.teamId && !next.teams.some((t) => t.id === change.teamId))
    throw new Error('Unknown team');
  if (change.projectId && !next.projects.some((p) => p.id === change.projectId))
    throw new Error('Unknown project');
  const selected = new Set(
    next.projects
      .filter((p) => !p.archived && (!change.projectId || p.id === change.projectId))
      .map((p) => p.id),
  );
  for (const e of next.estimates)
    if (selected.has(e.projectId) && (!change.teamId || e.teamId === change.teamId)) {
      e.personWeeks *= change.scopePercent / 100;
      if (e.optimistic !== undefined) e.optimistic *= change.scopePercent / 100;
      if (e.pessimistic !== undefined) e.pessimistic *= change.scopePercent / 100;
    }
  for (const p of next.projects)
    if (selected.has(p.id)) {
      p.deadline = addDays(p.deadline, change.deadlineShift);
      if (change.priority !== null) p.priority = change.priority;
    }
  for (const m of next.milestones ?? [])
    if (selected.has(m.projectId) && m.status !== 'complete')
      m.targetDate = addDays(m.targetDate, change.deadlineShift);
  for (const p of next.positions)
    if (p.status === 'planned' && (!change.teamId || p.teamId === change.teamId)) {
      p.startDate = addDays(p.startDate, change.hireDelay);
      if (p.endDate) p.endDate = addDays(p.endDate, change.hireDelay);
    }
  for (let i = 0; i < change.hires; i++) {
    let id = `what-if-${change.teamId}-${i}`;
    while (next.positions.some((p) => p.id === id)) id += 'x';
    next.positions.push({
      ...newPosition(change.teamId!, change.hireDate),
      id,
      role: change.role,
      annualSalary: change.salary,
      currency: change.currency,
      status: 'planned',
      hiringStage: 'approved',
      employerPercent: change.employerPercent ?? 0,
      bonusPercent: change.bonusPercent ?? 0,
      annualBenefits: change.annualBenefits ?? 0,
      recruitingCost: change.recruitingCost ?? 0,
      equipmentCost: change.equipmentCost ?? 0,
      rampDays: change.rampDays,
    });
  }
  assertInputs(next);
  return next;
}
export function planningExportRows(s: ScenarioInputs, f: Forecast, lines = attributeCosts(s, f)) {
  const names = new Map(s.projects.map((p) => [p.id, p.name]));
  const teams = new Map(s.teams.map((t) => [t.id, teamLabel(t)]));
  const classifications = new Map(s.projects.map((p) => [p.id, projectClassification(s, p)]));
  const labels = (id: string | null) => {
    const classification = id ? classifications.get(id) : undefined;
    return {
      'Business unit': classification?.businessUnit ?? '',
      'Primary theme': classification?.theme ?? '',
    };
  };
  return {
    review: baselineDrift(s, f, s.baselines?.at(-1)).map((r) => ({
      Project: r.project.name,
      'Forecast completion': r.current ?? '',
      'Baseline completion': r.baseline ?? '',
      'Drift days': r.days ?? '',
      'Remaining PW': r.effort,
      Reviewed: r.reviewed,
      ...labels(r.project.id),
    })),
    bottlenecks: bottlenecks(s, f).map((b) => ({
      Project: s.projects.find((p) => p.id === b.projectId)?.name ?? b.projectId,
      Team: s.teams.find((t) => t.id === b.teamId)?.name ?? '',
      Issue: b.kind,
      Detail: b.detail,
      Action: b.action,
    })),
    attribution: lines.map((l) => ({
      Month: l.month,
      Project: l.projectId ? names.get(l.projectId)! : '',
      Team: l.teamId ? teams.get(l.teamId)! : 'Shared',
      Bucket: l.bucket,
      'Known USD': l.usd,
      Complete: l.complete,
      ...labels(l.projectId),
    })),
  };
}
