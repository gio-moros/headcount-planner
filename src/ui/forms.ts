import type {
  Estimate,
  Milestone,
  Expense,
  Position,
  Project,
  ResourceAllocation,
  ScenarioInputs,
  Team,
} from '../domain/types';
import { positionCanJoinTeam, positionOnDay } from '../domain/positions';
import { sortedTeams, teamLabel } from '../domain/teams';
import { defaultProjectThemes, projectThemes } from '../domain/projectClassification';
import { COST_CATEGORIES, SIZES } from '../domain/types';
import { addDays, addMonths } from '../domain/dates';
import { newPosition, uid } from '../domain/sample';
import type { FormConfig, Field } from './primitives';
type Update = (fn: (s: ScenarioInputs) => void, message?: string) => Promise<void>;
const n = (v: any, fallback = 0) => (v === '' || v == null ? fallback : Number(v));
const nullable = (v: any) => (v === '' || v == null ? null : Number(v));
const field = (
  key: string,
  label: string,
  type?: Field['type'],
  extra: Partial<Field> = {},
): Field => ({ key, label, type, ...extra });
export function teamForm(s: ScenarioInputs, update: Update, team?: Team): FormConfig {
  const palette = [
    { label: 'Neutral', value: '#6E7E71' },
    { label: 'Forest', value: '#347968' },
    { label: 'Blue', value: '#7393C1' },
    { label: 'Ochre', value: '#C49A5D' },
    { label: 'Terracotta', value: '#B77C67' },
    { label: 'Slate', value: '#85849E' },
  ];
  const accent = team?.color ?? '#6E7E71';
  return {
    title: team ? 'Edit team' : 'Create a team',
    subtitle:
      'Project availability reserves time for maintenance, meetings, leave, and other work.',
    initial: {
      ...(team ?? { name: '', description: '', availability: 0.7 }),
      code: team?.code ?? '',
      departmentId: team?.departmentId ?? '',
      availability: (team?.availability ?? 0.7) * 100,
      color: accent,
      accent: palette.some((c) => c.value === accent) ? accent : 'custom',
    },
    fields: [
      field('name', 'Team name', undefined, { required: true }),
      field('code', 'Team code (optional)', undefined, {
        hint: 'A short unique label such as PLAT or DATA. Names and codes identify teams even when colors repeat.',
      }),
      field('description', 'Description', 'textarea'),
      field('departmentId', 'Department', 'select', {
        options: [
          { label: 'Unassigned', value: '' },
          ...(s.departments ?? []).map((x) => ({ label: x.name, value: x.id })),
        ],
      }),
      field('availability', 'Project availability (%)', 'number', {
        required: true,
        hint: '0–100%. This changes delivery capacity, not salary expense.',
      }),
      field('accent', 'Accent color', 'select', {
        options: [...palette, { label: 'Custom color', value: 'custom' }],
        hint: 'Optional visual accent. Multiple teams can use the same color.',
      }),
      field('color', 'Custom color (hex)', undefined, {
        hide: (v) => v.accent !== 'custom',
        required: true,
        placeholder: '#347968',
        hint: 'Use a six-digit hex color. Your team name and code remain the primary labels.',
      }),
    ],
    save: async (v) =>
      update((d) => {
        const item: Team = {
          ...team,
          id: team?.id ?? uid(),
          departmentId: v.departmentId || null,
          name: v.name.trim(),
          description: v.description ?? '',
          color: v.accent === 'custom' ? v.color.trim() : (v.accent ?? v.color),
          code: (v.code ?? '').trim().toUpperCase(),
          availability: n(v.availability) / 100,
          archived: team?.archived ?? false,
        };
        if (team) d.teams = d.teams.map((t) => (t.id === team.id ? item : t));
        else d.teams.push(item);
      }),
  };
}
export function positionForm(
  s: ScenarioInputs,
  update: Update,
  position?: Position,
  teamId?: string,
): FormConfig {
  const initial =
    position ??
    newPosition(
      teamId ?? s.teams.find((t) => !t.archived)?.id ?? '',
      addDays(s.assumptions.statusDate ?? s.assumptions.startDate, s.assumptions.hiringLeadDays),
    );
  if (!position) initial.rampDays = s.assumptions.rampDays;
  const fields: Field[] = [
    field('teamId', 'Team', 'select', {
      required: true,
      options: sortedTeams(s.teams).map((t) => ({
        label: teamLabel(t) + (t.archived ? ' (archived)' : ''),
        value: t.id,
      })),
    }),
    field('name', 'Person’s name (optional)'),
    field('role', 'Role', undefined, { required: true }),
    field('level', 'Level'),
    field('status', 'Planning status', 'select', {
      options: [
        { label: 'Current position', value: 'current' },
        { label: 'Planned hire — included in forecast', value: 'planned' },
        { label: 'Proposal — excluded until converted', value: 'proposal' },
      ],
    }),
    field('hiringStage', 'Hiring stage', 'select', {
      hide: (v) => v.status === 'current',
      options: [
        { label: 'Approved', value: 'approved' },
        { label: 'Recruiting', value: 'recruiting' },
        { label: 'Offer', value: 'offer' },
        { label: 'Accepted', value: 'accepted' },
      ],
      hint: 'Tracking only. Planned positions are included from their start date; proposals remain excluded.',
    }),
    field('kind', 'Employment type', 'select', {
      options: [
        { label: 'Employee', value: 'employee' },
        { label: 'Contractor', value: 'contractor' },
      ],
    }),
    field('fte', 'Contracted FTE', 'number', {
      required: true,
      hint: 'Greater than 0 and at most 1 per position.',
      section: 'Availability',
    }),
    field('startDate', 'Start date', 'date', { required: true }),
    field('endDate', 'End date (optional)', 'date'),
    field('rampDays', 'Ramp-up days', 'number', {
      hint: 'Delivery capacity increases linearly from the start date. Zero means fully productive immediately.',
    }),
    field('currency', 'Compensation currency', undefined, {
      required: true,
      section: 'Compensation',
      hint: 'Three-letter code. Non-USD costs require a monthly exchange rate.',
    }),
    field('annualSalary', 'Annual full-time salary', 'number', {
      hide: (v) => v.kind !== 'employee',
      hint: 'Leave blank to flag compensation as incomplete. Part-time cost is scaled by FTE.',
    }),
    field('bonusPercent', 'Bonus accrual (% of salary)', 'number', {
      hide: (v) => v.kind !== 'employee',
    }),
    field('employerPercent', 'Employer contributions (% of salary)', 'number', {
      hide: (v) => v.kind !== 'employee',
    }),
    field('annualBenefits', 'Annual benefits at full-time', 'number', {
      hide: (v) => v.kind !== 'employee',
    }),
    field('contractorMode', 'Contractor billing', 'select', {
      hide: (v) => v.kind !== 'contractor',
      options: [
        { label: 'Hourly', value: 'hourly' },
        { label: 'Fixed monthly fee', value: 'monthly' },
      ],
    }),
    field('hourlyRate', 'Hourly rate', 'number', {
      hide: (v) => v.kind !== 'contractor' || v.contractorMode !== 'hourly',
    }),
    field('paidHoursPerWeek', 'Committed paid hours per week', 'number', {
      hide: (v) => v.kind !== 'contractor' || v.contractorMode !== 'hourly',
      hint: 'Actual paid hours; not multiplied by FTE or delivery availability.',
    }),
    field('monthlyFee', 'Fixed monthly fee', 'number', {
      hide: (v) => v.kind !== 'contractor' || v.contractorMode !== 'monthly',
    }),
    field('recruitingCost', 'One-time recruiting cost', 'number', {
      section: 'Onboarding costs',
      hint: 'Charged on the position’s start date, in its compensation currency.',
    }),
    field('equipmentCost', 'One-time equipment cost', 'number'),
  ];
  return {
    title: position ? 'Edit position' : 'Add a position',
    subtitle: 'Each seat has its own timing, availability, and cost assumptions.',
    initial,
    fields,
    save: async (v) =>
      update((d) => {
        const item: Position = {
          ...initial,
          ...v,
          currency: v.currency.toUpperCase().trim(),
          endDate: v.endDate || null,
          fte: n(v.fte),
          annualSalary: nullable(v.annualSalary),
          bonusPercent: n(v.bonusPercent),
          employerPercent: n(v.employerPercent),
          annualBenefits: n(v.annualBenefits),
          hourlyRate: nullable(v.hourlyRate),
          paidHoursPerWeek: n(v.paidHoursPerWeek),
          monthlyFee: nullable(v.monthlyFee),
          recruitingCost: n(v.recruitingCost),
          equipmentCost: n(v.equipmentCost),
          rampDays: n(v.rampDays),
        };
        if (position) d.positions = d.positions.map((p) => (p.id === position.id ? item : p));
        else d.positions.push(item);
      }),
  };
}
export function changeForm(s: ScenarioInputs, update: Update, position: Position): FormConfig {
  const effectiveDate = addMonths(s.assumptions.startDate, 1);
  const mode = (v: Record<string, any>) =>
    v.contractorMode || positionOnDay(position, v.effectiveDate || effectiveDate, s).contractorMode;
  const employee = () => position.kind !== 'employee';
  const hourly = (v: Record<string, any>) => position.kind !== 'contractor' || mode(v) !== 'hourly';
  const monthly = (v: Record<string, any>) =>
    position.kind !== 'contractor' || mode(v) !== 'monthly';
  const numericFields = [
    field('annualSalary', 'New annual full-time salary', 'number', { hide: employee }),
    field('bonusPercent', 'New bonus (% of salary)', 'number', { hide: employee }),
    field('employerPercent', 'New employer contributions (% of salary)', 'number', {
      hide: employee,
    }),
    field('annualBenefits', 'New annual full-time benefits', 'number', { hide: employee }),
    field('hourlyRate', 'New hourly rate', 'number', { hide: hourly }),
    field('paidHoursPerWeek', 'New committed paid hours per week', 'number', { hide: hourly }),
    field('monthlyFee', 'New monthly contractor fee', 'number', { hide: monthly }),
    field('fte', 'New contracted FTE (optional)', 'number'),
  ];
  return {
    title: 'Schedule a position change',
    subtitle: `${position.name || position.role} · Changes take effect on the chosen date. Blank values keep the effective terms; zero is an explicit zero cost. Paid hours/fees do not change delivery FTE.`,
    initial: {
      effectiveDate,
      teamId: '',
      currency: '',
      contractorMode: '',
      ...Object.fromEntries(numericFields.map((f) => [f.key, ''])),
    },
    fields: [
      field('effectiveDate', 'Effective date', 'date', { required: true }),
      field('teamId', 'Transfer to team', 'select', {
        options: [
          { label: 'Keep current team', value: '' },
          ...sortedTeams(s.teams).map((t) => ({ label: teamLabel(t), value: t.id })),
        ],
      }),
      field('contractorMode', 'New contractor billing', 'select', {
        hide: () => position.kind !== 'contractor',
        options: [
          { value: '', label: 'Keep effective billing mode' },
          { value: 'hourly', label: 'Hourly' },
          { value: 'monthly', label: 'Monthly fee' },
        ],
      }),
      ...numericFields,
      field('currency', 'New currency (optional)'),
    ],
    save: async (v) => {
      const numeric = Object.fromEntries(
        numericFields
          .filter((f) => !f.hide?.(v) && v[f.key] !== '' && v[f.key] != null)
          .map((f) => [f.key, Number(v[f.key])]),
      );
      const billing =
        position.kind === 'contractor' && v.contractorMode
          ? { contractorMode: v.contractorMode }
          : {};
      if (!v.teamId && !v.currency && !Object.keys(numeric).length && !Object.keys(billing).length)
        throw new Error('Choose at least one change.');
      await update((d) =>
        d.changes.push({
          id: uid(),
          positionId: position.id,
          effectiveDate: v.effectiveDate,
          ...(v.teamId ? { teamId: v.teamId } : {}),
          ...(v.currency ? { currency: v.currency.toUpperCase() } : {}),
          ...numeric,
          ...billing,
        }),
      );
    },
  };
}
export function projectForm(s: ScenarioInputs, update: Update, project?: Project): FormConfig {
  const initial: Record<string, any> = project
    ? { ...project }
    : {
        name: '',
        description: '',
        startDate: s.assumptions.startDate,
        deadline: addDays(addMonths(s.assumptions.startDate, 3), -1),
        priority: s.projects.length + 1,
      };
  initial.primaryTeamId = project?.primaryTeamId ?? '';
  initial.engineeringOwner = project?.engineeringOwner ?? '';
  initial.productOwner = project?.productOwner ?? '';
  initial.initiativeId = project?.initiativeId ?? '';
  initial.businessUnitId = project?.businessUnitId ?? '';
  initial.themeId = project?.themeId ?? '';
  initial.budgetUSD = project?.budgetUSD ?? '';
  const fields: Field[] = [
    field('name', 'Project name', undefined, { required: true }),
    field('description', 'Description', 'textarea'),
    field('initiativeId', 'Initiative', 'select', {
      options: [
        { label: 'Unassigned', value: '' },
        ...(s.initiatives ?? []).map((x) => ({ label: x.name, value: x.id })),
      ],
    }),
    field('businessUnitId', 'Business unit', 'select', {
      options: [
        { label: 'Unassigned', value: '' },
        ...(s.businessUnits ?? []).map((b) => ({ label: b.name, value: b.id })),
      ],
      hint: 'The business unit accountable for this project. Manage units in Planning workspace → Portfolio & budgets.',
    }),
    field('themeId', 'Primary project theme', 'select', {
      options: [
        { label: 'Unassigned', value: '' },
        ...projectThemes(s).map((t) => ({ label: t.name, value: t.id })),
      ],
      hint: 'One primary theme keeps strategic cost rollups additive. Add or rename themes in Portfolio & budgets.',
    }),
    field('budgetUSD', 'Budget for forecast horizon (USD)', 'number', {
      hint: 'Compared with allocated forecast labor and direct expenses. Blank means no budget set.',
    }),
    field('engineeringOwner', 'Engineering owner', undefined, {
      section: 'Ownership',
      hint: 'Name of the person accountable for engineering delivery.',
    }),
    field('productOwner', 'Product owner', undefined, {
      hint: 'Name of the person accountable for scope and product outcomes.',
    }),
    field('primaryTeamId', 'Primary team', 'select', {
      options: [
        { label: 'Not assigned yet', value: '' },
        ...sortedTeams(s.teams).map((t) => ({
          label: teamLabel(t) + (t.archived ? ' (archived)' : ''),
          value: t.id,
        })),
      ],
      hint: 'Size this team below. Other participating teams are dependency teams with their own estimates.',
    }),
    field('startDate', 'Start date', 'date', { required: true, section: 'Delivery timeline' }),
    field('deadline', 'Target deadline', 'date', { required: true }),
    field('priority', 'Priority', 'number', {
      required: true,
      hint: 'Lower numbers are scheduled first. Ties use the earliest deadline.',
    }),
  ];
  s.teams
    .filter(
      (t) =>
        !t.archived || s.estimates.some((e) => e.projectId === project?.id && e.teamId === t.id),
    )
    .forEach((team, index) => {
      const estimate = s.estimates.find((e) => e.projectId === project?.id && e.teamId === team.id);
      initial[`size_${team.id}`] = estimate?.size ?? 'none';
      initial[`effort_${team.id}`] = estimate?.personWeeks ?? '';
      initial[`deliverable_${team.id}`] = estimate?.deliverable ?? '';
      fields.push(
        field(`size_${team.id}`, `${team.name} sizing`, 'select', {
          section: index === 0 ? 'Primary and dependency team estimates' : undefined,
          options: [
            { label: 'Not involved', value: 'none' },
            ...SIZES.map((size) => ({
              label: `${size} · ${s.assumptions.sizing[size]} person-weeks`,
              value: size,
            })),
            { label: 'Custom effort', value: 'custom' },
          ],
          hint: estimate
            ? `Stored remaining effort: ${estimate.personWeeks} person-weeks. Existing size estimates retain their resolved effort.`
            : 'Size represents this team’s remaining work, not elapsed project duration.',
        }),
      );
      fields.push(
        field(`deliverable_${team.id}`, `${team.name} deliverable`, 'textarea', {
          hide: (v) => v[`size_${team.id}`] === 'none',
          hint: 'What this team needs to build or provide, including handoffs and acceptance criteria.',
        }),
        field(`effort_${team.id}`, `${team.name} person-weeks`, 'number', {
          required: true,
          hide: (v) => v[`size_${team.id}`] !== 'custom',
        }),
      );
    });
  return {
    title: project ? 'Edit project' : 'Create a project',
    initial,
    fields,
    save: async (v) =>
      update((d) => {
        if (v.themeId && !d.projectThemes) d.projectThemes = defaultProjectThemes();
        const item: Project = {
          ...project,
          id: project?.id ?? uid(),
          initiativeId: v.initiativeId || null,
          businessUnitId: v.businessUnitId || null,
          themeId: v.themeId || null,
          budgetUSD: nullable(v.budgetUSD),
          name: v.name.trim(),
          description: v.description ?? '',
          startDate: v.startDate,
          deadline: v.deadline,
          priority: Number(v.priority),
          archived: project?.archived ?? false,
          primaryTeamId: v.primaryTeamId || null,
          engineeringOwner: (v.engineeringOwner ?? '').trim(),
          productOwner: (v.productOwner ?? '').trim(),
        };
        if (project) d.projects = d.projects.map((p) => (p.id === project.id ? item : p));
        else d.projects.push(item);
        const estimates: Estimate[] = s.teams.flatMap((t) => {
          const size = v[`size_${t.id}`];
          if (!size || size === 'none') return [];
          const existing = s.estimates.find((e) => e.projectId === item.id && e.teamId === t.id);
          return [
            {
              ...existing,
              id: existing?.id ?? uid(),
              projectId: item.id,
              teamId: t.id,
              size,
              deliverable: (v[`deliverable_${t.id}`] ?? existing?.deliverable ?? '').trim(),
              personWeeks:
                size === 'custom'
                  ? Number(v[`effort_${t.id}`])
                  : existing && existing.size === size
                    ? existing.personWeeks
                    : s.assumptions.sizing[size as keyof typeof s.assumptions.sizing],
            },
          ];
        });
        d.estimates = [...d.estimates.filter((e) => e.projectId !== item.id), ...estimates];
        if (d.allocations)
          d.allocations = d.allocations.filter((a) =>
            d.estimates.some((e) => e.projectId === a.projectId && e.teamId === a.teamId),
          );
      }),
  };
}
export function teamEstimateForm(
  s: ScenarioInputs,
  update: Update,
  project: Project,
  team: Team,
): FormConfig {
  const existing = s.estimates.find((e) => e.projectId === project.id && e.teamId === team.id);
  return {
    title: `Edit ${team.name} effort`,
    subtitle: `${project.name} · Size this team's contribution to the project.`,
    initial: {
      size: existing?.size ?? 'none',
      personWeeks: existing?.personWeeks ?? '',
      deliverable: existing?.deliverable ?? '',
      optimistic: existing?.optimistic ?? '',
      pessimistic: existing?.pessimistic ?? '',
      requiredRole: existing?.requiredRole ?? '',
    },
    fields: [
      field('size', 'Team sizing', 'select', {
        options: [
          { label: 'Not involved', value: 'none' },
          ...SIZES.map((size) => ({
            label: `${size} · ${s.assumptions.sizing[size]} person-weeks`,
            value: size,
          })),
          { label: 'Custom effort', value: 'custom' },
        ],
        hint: existing
          ? `Stored effort: ${existing.personWeeks} person-weeks. Keeping the same size preserves its stored estimate.`
          : 'Choose a size or enter a direct person-week estimate.',
      }),
      field('personWeeks', 'Team person-weeks', 'number', {
        required: true,
        hide: (values) => values.size !== 'custom',
      }),
      field('optimistic', 'Optimistic remaining person-weeks', 'number', {
        hide: (v) => v.size === 'none',
        hint: 'Optional lower effort case; must be at most expected effort.',
      }),
      field('pessimistic', 'Pessimistic remaining person-weeks', 'number', {
        hide: (v) => v.size === 'none',
        hint: 'Optional upper effort case; must be at least expected effort.',
      }),
      field('requiredRole', 'Required position role (optional)', undefined, {
        hide: (v) => v.size === 'none',
        hint: 'Only positions with this exact role (case insensitive) can contribute. Leave blank to use any role.',
      }),
      field('deliverable', 'Team deliverable', 'textarea', {
        hide: (v) => v.size === 'none',
        hint: 'Describe the work, handoff, and acceptance criteria for this team.',
      }),
    ],
    save: async (values) =>
      update((d) => {
        const otherEstimates = d.estimates.filter(
          (e) => e.projectId !== project.id || e.teamId !== team.id,
        );
        if (values.size === 'none') {
          d.estimates = otherEstimates;
          if (d.allocations)
            d.allocations = d.allocations.filter(
              (a) => a.projectId !== project.id || a.teamId !== team.id,
            );
          return;
        }
        const estimate: Estimate = {
          ...existing,
          id: existing?.id ?? uid(),
          projectId: project.id,
          teamId: team.id,
          size: values.size,
          optimistic: nullable(values.optimistic) ?? undefined,
          pessimistic: nullable(values.pessimistic) ?? undefined,
          requiredRole: (values.requiredRole ?? '').trim(),
          deliverable: (values.deliverable ?? existing?.deliverable ?? '').trim(),
          personWeeks:
            values.size === 'custom'
              ? Number(values.personWeeks)
              : existing && existing.size === values.size
                ? existing.personWeeks
                : d.assumptions.sizing[values.size as keyof typeof d.assumptions.sizing],
        };
        // Preserve every other team's estimate for the same project.
        d.estimates = [...otherEstimates, estimate];
      }),
  };
}
export function milestoneForm(
  s: ScenarioInputs,
  update: Update,
  project: Project,
  milestone?: Milestone,
): FormConfig {
  const teams = s.teams.filter((t) =>
    s.estimates.some((e) => e.projectId === project.id && e.teamId === t.id),
  );
  return {
    title: milestone ? 'Edit delivery milestone' : 'Add a delivery milestone',
    subtitle: `${project.name} · Define the outcome and the cumulative share of remaining work needed to reach it.`,
    initial: milestone
      ? {
          ...milestone,
          teamId: milestone.teamId ?? '',
          completedDate: milestone.completedDate ?? '',
        }
      : {
          name: '',
          description: '',
          owner: project.engineeringOwner ?? '',
          teamId: '',
          effortPercent: 100,
          targetDate: project.deadline,
          status: 'planned',
          completedDate: '',
        },
    fields: [
      field('name', 'Milestone name', undefined, { required: true }),
      field('description', 'Deliverable and acceptance criteria', 'textarea'),
      field('owner', 'Milestone owner'),
      field('targetDate', 'Milestone target date', 'date', {
        required: true,
        hint: `Within ${project.startDate} to ${project.deadline}.`,
      }),
      field('teamId', 'Milestone scope', 'select', {
        options: [
          { label: 'All participating teams', value: '' },
          ...sortedTeams(teams).map((t) => ({
            label:
              teamLabel(t) +
              (t.id === project.primaryTeamId
                ? ' · Primary'
                : project.primaryTeamId
                  ? ' · Dependency'
                  : ''),
            value: t.id,
          })),
        ],
        hint: 'All-teams checkpoints wait for every participating team to reach the selected share.',
      }),
      field('effortPercent', 'Remaining effort required (%)', 'number', {
        required: true,
        hint: 'Cumulative 1–100% of the current remaining estimate for each scoped team. Checkpoints share the existing work; they do not add effort. This is a planning assumption, not measured progress.',
      }),
      field('status', 'Milestone status', 'select', {
        options: [
          { label: 'Planned', value: 'planned' },
          { label: 'In progress', value: 'in_progress' },
          { label: 'Blocked', value: 'blocked' },
          { label: 'Complete', value: 'complete' },
        ],
        hint: 'Status tracks delivery. Update team remaining effort separately when work is completed. Blockers are not automatically sequenced by the capacity model.',
      }),
      field('completedDate', 'Completed on', 'date', {
        required: true,
        hide: (v) => v.status !== 'complete',
      }),
    ],
    save: async (v) =>
      update((d) => {
        const item: Milestone = {
          id: milestone?.id ?? uid(),
          projectId: project.id,
          name: v.name.trim(),
          description: v.description ?? '',
          owner: (v.owner ?? '').trim(),
          teamId: v.teamId || null,
          effortPercent: Number(v.effortPercent),
          targetDate: v.targetDate,
          status: v.status,
          completedDate: v.status === 'complete' ? v.completedDate || null : null,
        };
        d.milestones = [...(d.milestones ?? []).filter((m) => m.id !== item.id), item];
      }, 'Milestone saved. Delivery and staffing forecasts updated.'),
  };
}
export function allocationForm(
  s: ScenarioInputs,
  update: Update,
  project: Project,
  team: Team,
  allocation?: ResourceAllocation,
  positionId?: string,
): FormConfig {
  const positions = s.positions.filter(
    (p) =>
      positionCanJoinTeam(p, team.id, s) &&
      (p.status !== 'proposal' || p.id === allocation?.positionId),
  );
  const selected =
    positions.find((p) => p.id === (allocation?.positionId ?? positionId)) ?? positions[0];
  return {
    title: allocation ? 'Edit resource allocation' : 'Assign a resource',
    subtitle: `${project.name} · ${team.name}. Saving uses assigned positions for this team's work on this project.`,
    initial: allocation
      ? { ...allocation, percent: allocation.fraction * 100 }
      : {
          positionId: selected?.id ?? '',
          percent: 100,
          startDate: [s.assumptions.startDate, project.startDate, selected?.startDate ?? '']
            .sort()
            .at(-1),
          endDate: '',
        },
    fields: [
      field('positionId', 'Position', 'select', {
        required: true,
        options: positions.map((p) => ({
          label: `${p.name || p.role} · ${p.role}${p.level ? ` · ${p.level}` : ''} · ${p.status}`,
          value: p.id,
        })),
      }),
      field('percent', 'Allocation (% of project capacity)', 'number', {
        required: true,
        hint: `A full-time position at ${numberPercent(team.availability)}% team availability and 50% allocation contributes ${Number((team.availability * 0.5).toFixed(3))} effective FTE before ramp-up. Overlapping reservations cannot exceed 100%.`,
      }),
      field('startDate', 'Allocation start date', 'date', { required: true }),
      field('endDate', 'Allocation end date (optional)', 'date', {
        hint: 'Inclusive. Blank has no fixed end. Use dated windows for sequential reservations. Work stops when complete; employment dates and team transfers still apply.',
      }),
    ],
    submitLabel: allocation ? 'Save allocation' : 'Assign resource',
    save: async (values) =>
      update((d) => {
        if (!d.estimates.some((e) => e.projectId === project.id && e.teamId === team.id))
          throw new Error('Add a team estimate to this project first.');
        const item: ResourceAllocation = {
          id: allocation?.id ?? uid(),
          projectId: project.id,
          teamId: team.id,
          positionId: values.positionId,
          fraction: Number(values.percent) / 100,
          startDate: values.startDate,
          endDate: values.endDate || null,
        };
        d.allocations = [...(d.allocations ?? []).filter((a) => a.id !== item.id), item];
        d.estimates = d.estimates.map((e) =>
          e.projectId === project.id && e.teamId === team.id
            ? { ...e, allocationMode: 'manual' }
            : e,
        );
      }, 'Resource allocation saved. Delivery forecast updated.'),
  };
}
const numberPercent = (fraction: number) => Number((fraction * 100).toFixed(2));
export function expenseForm(s: ScenarioInputs, update: Update, expense?: Expense): FormConfig {
  const initial = expense ?? {
    id: uid(),
    name: '',
    teamId: '',
    category: 'Software',
    amount: '',
    currency: 'USD',
    cadence: 'monthly',
    startDate: s.assumptions.startDate,
    endDate: '',
  };
  return {
    title: expense ? 'Edit expense' : 'Add an expense',
    initial,
    fields: [
      field('name', 'Expense name', undefined, { required: true }),
      field('teamId', 'Team', 'select', {
        options: [
          { label: 'Shared / organization-wide', value: '' },
          ...sortedTeams(s.teams).map((t) => ({ label: teamLabel(t), value: t.id })),
        ],
      }),
      field('projectId', 'Direct project expense (optional)', 'select', {
        options: [
          { label: 'Unallocated overhead', value: '' },
          ...s.projects.map((p) => ({ label: p.name, value: p.id })),
        ],
        hint: 'Assigns this expense once to project cost reporting; team/organization totals are unchanged.',
      }),
      field('category', 'Cost category', 'select', {
        options: COST_CATEGORIES.map((c) => ({ label: c, value: c })),
      }),
      field('amount', 'Amount', 'number', { required: true }),
      field('currency', 'Currency', undefined, { required: true }),
      field('cadence', 'Frequency', 'select', {
        options: [
          { label: 'Monthly accrual', value: 'monthly' },
          { label: 'One-time', value: 'once' },
        ],
      }),
      field('startDate', 'Start date', 'date', { required: true }),
      field('endDate', 'End date (optional)', 'date', { hide: (v) => v.cadence === 'once' }),
    ],
    save: async (v) =>
      update((d) => {
        const item: Expense = {
          ...initial,
          ...v,
          amount: Number(v.amount),
          currency: v.currency.toUpperCase().trim(),
          teamId: v.teamId || null,
          projectId: v.projectId || null,
          endDate: v.endDate || null,
        } as Expense;
        if (expense) d.expenses = d.expenses.map((e) => (e.id === expense.id ? item : e));
        else d.expenses.push(item);
      }),
  };
}
