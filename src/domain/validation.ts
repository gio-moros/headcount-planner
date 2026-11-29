import { z } from 'zod';
import { COST_CATEGORIES, type ScenarioInputs } from './types';
import { allocationConflicts } from './allocations';
import { positionCanJoinTeam } from './positions';
import { validatePlanningStructure } from './planningValidation';
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v;
  }, 'Use a valid date (YYYY-MM-DD)')
  .meta({ format: 'date' });
const id = z.string().min(1);
const name = z.string().trim().min(1, 'A name is required');
const amount = z.number().finite().nonnegative();
const currency = z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code');
const fraction = z.number().min(0).max(1);
const team = z.object({
  id,
  name,
  description: z.string(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  code: z
    .string()
    .regex(
      /^(?:[A-Z0-9][A-Z0-9_-]{0,11})?$/,
      'Use up to 12 letters, numbers, hyphens, or underscores for the team code.',
    )
    .optional(),
  departmentId: id.nullable().optional(),
  availability: fraction,
  archived: z.boolean(),
});
const position = z
  .object({
    id,
    teamId: id,
    name: z.string(),
    role: name,
    level: z.string(),
    kind: z.enum(['employee', 'contractor']),
    status: z.enum(['current', 'planned', 'proposal']),
    hiringStage: z.enum(['approved', 'recruiting', 'offer', 'accepted']).optional(),
    fte: z.number().positive().max(1),
    startDate: date,
    endDate: date.nullable(),
    currency,
    annualSalary: amount.nullable(),
    bonusPercent: amount.max(1000),
    employerPercent: amount.max(1000),
    annualBenefits: amount,
    contractorMode: z.enum(['hourly', 'monthly']),
    hourlyRate: amount.nullable(),
    paidHoursPerWeek: amount.max(168),
    monthlyFee: amount.nullable(),
    recruitingCost: amount,
    equipmentCost: amount,
    rampDays: z.number().int().min(0).max(730),
  })
  .refine((p) => !p.endDate || p.endDate >= p.startDate, {
    message: 'End date must follow start date',
    path: ['endDate'],
  });
const project = z
  .object({
    id,
    name,
    description: z.string(),
    startDate: date,
    deadline: date,
    priority: z.number().int().min(1),
    archived: z.boolean(),
    primaryTeamId: id.nullable().optional(),
    engineeringOwner: z.string().optional(),
    productOwner: z.string().optional(),
    initiativeId: id.nullable().optional(),
    businessUnitId: id.nullable().optional(),
    themeId: id.nullable().optional(),
    budgetUSD: amount.nullable().optional(),
  })
  .refine((p) => p.deadline >= p.startDate, {
    message: 'Deadline must follow start date',
    path: ['deadline'],
  });
const expense = z
  .object({
    id,
    projectId: id.nullable().optional(),
    name,
    teamId: id.nullable(),
    category: z.enum(COST_CATEGORIES as [string, ...string[]]),
    amount,
    currency,
    cadence: z.enum(['monthly', 'once']),
    startDate: date,
    endDate: date.nullable(),
  })
  .refine((e) => !e.endDate || e.endDate >= e.startDate, {
    message: 'End date must follow start date',
    path: ['endDate'],
  });
export const scenarioSchema = z.object({
  businessUnits: z.array(z.object({ id, name, owner: z.string() })).optional(),
  projectThemes: z.array(z.object({ id, name, description: z.string() })).optional(),
  departments: z.array(z.object({ id, name, owner: z.string() })).optional(),
  initiatives: z.array(z.object({ id, name, owner: z.string() })).optional(),
  portfolioViews: z
    .array(
      z.object({
        id,
        name,
        departmentId: z.string().nullable(),
        initiativeId: z.string().nullable(),
        businessUnitId: z.string().nullable().optional(),
        themeId: z.string().nullable().optional(),
      }),
    )
    .optional(),
  teamAvailability: z
    .array(
      z.object({
        id,
        teamId: id,
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        availability: fraction,
        note: z.string(),
      }),
    )
    .optional(),
  capacityExceptions: z
    .array(
      z
        .object({
          id,
          positionId: id,
          startDate: date,
          endDate: date,
          factor: fraction,
          reason: name,
        })
        .refine((x) => x.endDate >= x.startDate, 'Exception end must follow start'),
    )
    .optional(),
  dependencies: z
    .array(
      z.object({
        id,
        projectId: id,
        teamId: id,
        predecessorProjectId: id,
        predecessorTeamId: id.nullable(),
        predecessorMilestoneId: id.nullable(),
        lagDays: z.number().int().min(0).max(730),
      }),
    )
    .optional(),
  progressUpdates: z
    .array(
      z.object({ id, estimateId: id, date, previous: amount, remaining: amount, note: z.string() }),
    )
    .optional(),
  baselines: z
    .array(
      z.object({
        id,
        name,
        capturedDate: date,
        engineVersion: name,
        projects: z.array(
          z.object({
            projectId: id,
            deadline: date,
            completionDate: date.nullable(),
            effort: amount,
          }),
        ),
      }),
    )
    .optional(),
  teams: z.array(team),
  positions: z.array(position),
  changes: z.array(
    z.object({
      id,
      positionId: id,
      effectiveDate: date,
      teamId: id.optional(),
      annualSalary: amount.optional(),
      bonusPercent: amount.max(1000).optional(),
      employerPercent: amount.max(1000).optional(),
      annualBenefits: amount.optional(),
      contractorMode: z.enum(['hourly', 'monthly']).optional(),
      hourlyRate: amount.optional(),
      paidHoursPerWeek: amount.max(168).optional(),
      monthlyFee: amount.optional(),
      currency: currency.optional(),
      fte: z.number().positive().max(1).optional(),
    }),
  ),
  projects: z.array(project),
  estimates: z.array(
    z.object({
      id,
      projectId: id,
      teamId: id,
      size: z.enum(['XS', 'S', 'M', 'L', 'XL', 'custom']),
      personWeeks: amount,
      allocationMode: z.enum(['automatic', 'manual']).optional(),
      deliverable: z.string().optional(),
      optimistic: amount.optional(),
      pessimistic: amount.optional(),
      requiredRole: z.string().optional(),
      reviewedDate: date.optional(),
    }),
  ),
  milestones: z
    .array(
      z
        .object({
          id,
          projectId: id,
          name,
          description: z.string(),
          owner: z.string(),
          teamId: id.nullable(),
          effortPercent: z.number().finite().positive().max(100),
          targetDate: date,
          status: z.enum(['planned', 'in_progress', 'blocked', 'complete']),
          completedDate: date.nullable(),
        })
        .refine(
          (m) => (m.status === 'complete' ? m.completedDate !== null : m.completedDate === null),
          {
            message:
              'Completed milestones need a completion date; open milestones must not have one.',
            path: ['completedDate'],
          },
        ),
    )
    .optional(),
  allocations: z
    .array(
      z
        .object({
          id,
          projectId: id,
          teamId: id,
          positionId: id,
          fraction: z.number().finite().positive().max(1),
          startDate: date,
          endDate: date.nullable(),
        })
        .refine((a) => !a.endDate || a.endDate >= a.startDate, {
          message: 'Allocation end date must follow start date',
          path: ['endDate'],
        }),
    )
    .optional(),
  expenses: z.array(expense),
  assumptions: z.object({
    statusDate: date.optional(),
    startDate: date.refine(
      (d) => d.endsWith('-01'),
      'Forecast must start on the first day of a month',
    ),
    horizonMonths: z.number().int().min(1).max(60),
    sizing: z.object({ XS: amount, S: amount, M: amount, L: amount, XL: amount }),
    hiringLeadDays: z.number().int().min(0).max(730),
    rampDays: z.number().int().min(0).max(730),
    confirmed: z.boolean(),
    fx: z.record(z.string(), z.record(currency, z.number().positive().finite())),
    roleDefaults: z.array(
      z.object({ id, name, level: z.string(), annualSalary: amount.nullable(), currency }),
    ),
  }),
});
export function validateInputs(inputs: unknown): string[] {
  const result = scenarioSchema.safeParse(inputs);
  if (!result.success) return result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  const s = result.data as ScenarioInputs;
  const errors: string[] = validatePlanningStructure(s);
  for (const [label, list] of Object.entries({
    teams: s.teams,
    positions: s.positions,
    changes: s.changes,
    projects: s.projects,
    estimates: s.estimates,
    allocations: s.allocations ?? [],
    milestones: s.milestones ?? [],
    expenses: s.expenses,
    roleDefaults: s.assumptions.roleDefaults,
  })) {
    if (new Set(list.map((x) => x.id)).size !== list.length) errors.push(`${label}: duplicate IDs`);
  }
  const teams = new Set(s.teams.map((t) => t.id));
  const codes = s.teams.map((t) => t.code).filter(Boolean);
  if (new Set(codes).size !== codes.length)
    errors.push('Team codes must be unique, including archived teams.');
  const projects = new Set(s.projects.map((p) => p.id));
  const positions = new Set(s.positions.map((p) => p.id));
  s.positions.forEach((p) => {
    if (!teams.has(p.teamId)) errors.push(`Position ${p.role}: unknown team`);
  });
  s.changes.forEach((c) => {
    if (!positions.has(c.positionId) || (c.teamId && !teams.has(c.teamId)))
      errors.push('Position change references an unknown position or team');
  });
  s.estimates.forEach((e) => {
    if (!teams.has(e.teamId) || !projects.has(e.projectId))
      errors.push('Estimate references an unknown team or project');
  });
  s.projects.forEach((p) => {
    if (
      p.primaryTeamId &&
      !s.estimates.some((e) => e.projectId === p.id && e.teamId === p.primaryTeamId)
    )
      errors.push(`${p.name}: size the primary team's work or leave the primary team unassigned.`);
  });
  for (const milestone of s.milestones ?? []) {
    const p = s.projects.find((p) => p.id === milestone.projectId);
    if (!p) {
      errors.push(`Milestone ${milestone.name}: unknown project`);
      continue;
    }
    if (milestone.targetDate < p.startDate || milestone.targetDate > p.deadline)
      errors.push(
        `Milestone ${milestone.name}: target date must be within the project's delivery timeline.`,
      );
    if (milestone.completedDate && milestone.completedDate < p.startDate)
      errors.push(`Milestone ${milestone.name}: completion date cannot precede the project start.`);
    if (
      milestone.teamId &&
      !s.estimates.some((e) => e.projectId === p.id && e.teamId === milestone.teamId)
    )
      errors.push(
        `Milestone ${milestone.name}: choose a participating team. Reassign or remove this milestone before removing its team's estimate.`,
      );
  }
  if (new Set(s.estimates.map((e) => `${e.projectId}:${e.teamId}`)).size !== s.estimates.length)
    errors.push('Only one estimate is allowed per team and project');
  if (new Set(s.changes.map((c) => `${c.positionId}:${c.effectiveDate}`)).size !== s.changes.length)
    errors.push('Only one change is allowed per position and effective date');
  s.expenses.forEach((e) => {
    if (e.teamId && !teams.has(e.teamId)) errors.push(`Expense ${e.name}: unknown team`);
  });
  for (const a of s.allocations ?? []) {
    const position = s.positions.find((p) => p.id === a.positionId);
    if (!position || !projects.has(a.projectId) || !teams.has(a.teamId)) {
      errors.push('Resource allocation references an unknown position, project, or team');
      continue;
    }
    if (!s.estimates.some((e) => e.projectId === a.projectId && e.teamId === a.teamId))
      errors.push('Add a team effort estimate before assigning resources');
    if (!positionCanJoinTeam(position, a.teamId, s))
      errors.push(
        `${position.name || position.role} does not belong to this team. Schedule a team transfer first.`,
      );
  }
  if (!errors.length) errors.push(...allocationConflicts(s));
  return errors;
}
export function assertInputs(inputs: unknown): asserts inputs is ScenarioInputs {
  const errors = validateInputs(inputs);
  if (errors.length) throw new Error(errors.join('\n'));
}
