import { addMonths } from './dates';
import { projectThemes } from './projectClassification';
import type { Dependency, ScenarioInputs } from './types';
export const estimateKey = (projectId: string, teamId: string) =>
  JSON.stringify([projectId, teamId]);
export function dependencySources(s: ScenarioInputs, d: Dependency) {
  const milestone = s.milestones?.find((m) => m.id === d.predecessorMilestoneId);
  const team = milestone?.teamId ?? d.predecessorTeamId;
  return s.estimates.filter(
    (e) => e.projectId === d.predecessorProjectId && (!team || e.teamId === team),
  );
}
export function validatePlanningStructure(s: ScenarioInputs): string[] {
  const errors: string[] = [];
  for (const [label, list] of Object.entries({
    departments: s.departments,
    businessUnits: s.businessUnits,
    projectThemes: s.projectThemes,
    initiatives: s.initiatives,
    portfolioViews: s.portfolioViews,
    teamAvailability: s.teamAvailability,
    capacityExceptions: s.capacityExceptions,
    dependencies: s.dependencies,
    progressUpdates: s.progressUpdates,
    baselines: s.baselines,
  })) {
    if (list && new Set(list.map((x) => x.id)).size !== list.length)
      errors.push(`${label}: duplicate IDs`);
  }
  const units = new Set(s.businessUnits?.map((x) => x.id));
  const themes = new Set(projectThemes(s).map((x) => x.id));
  for (const [label, items] of [
    ['Business unit', s.businessUnits ?? []],
    ['Project theme', projectThemes(s)],
  ] as const) {
    const names = items.map((x) => x.name.trim().toLocaleLowerCase());
    if (new Set(names).size !== names.length)
      errors.push(`${label} names must be unique (ignoring case).`);
  }
  for (const p of s.projects) {
    if (p.businessUnitId && !units.has(p.businessUnitId))
      errors.push(`${p.name}: unknown business unit`);
    if (p.themeId && !themes.has(p.themeId)) errors.push(`${p.name}: unknown project theme`);
  }
  for (const v of s.portfolioViews ?? []) {
    if (v.businessUnitId && !units.has(v.businessUnitId))
      errors.push('Saved view references an unknown business unit');
    if (v.themeId && !themes.has(v.themeId))
      errors.push('Saved view references an unknown project theme');
  }
  const departments = new Set(s.departments?.map((x) => x.id));
  const initiatives = new Set(s.initiatives?.map((x) => x.id));
  for (const t of s.teams)
    if (t.departmentId && !departments.has(t.departmentId))
      errors.push(`${t.name}: unknown department`);
  for (const p of s.projects)
    if (p.initiativeId && !initiatives.has(p.initiativeId))
      errors.push(`${p.name}: unknown initiative`);
  for (const v of s.portfolioViews ?? [])
    if (
      (v.departmentId && !departments.has(v.departmentId)) ||
      (v.initiativeId && !initiatives.has(v.initiativeId))
    )
      errors.push('Saved view references an unknown department or initiative');
  if (
    s.assumptions.statusDate &&
    (s.assumptions.statusDate < s.assumptions.startDate ||
      s.assumptions.statusDate >= addMonths(s.assumptions.startDate, s.assumptions.horizonMonths))
  )
    errors.push('Review date must fall within the forecast horizon');
  for (const e of s.estimates) {
    if (
      (e.optimistic !== undefined && e.optimistic > e.personWeeks) ||
      (e.pessimistic !== undefined && e.pessimistic < e.personWeeks)
    )
      errors.push('Estimate ranges must satisfy optimistic ≤ expected ≤ pessimistic');
    if (e.reviewedDate && e.reviewedDate > (s.assumptions.statusDate ?? s.assumptions.startDate))
      errors.push('An estimate review cannot follow the scenario review date');
  }
  const months = new Set<string>();
  for (const a of s.teamAvailability ?? []) {
    const key = `${a.teamId}:${a.month}`;
    if (!s.teams.some((t) => t.id === a.teamId))
      errors.push('Availability references an unknown team');
    if (months.has(key)) errors.push('Only one availability override is allowed per team/month');
    months.add(key);
  }
  for (const x of s.capacityExceptions ?? []) {
    if (!s.positions.some((p) => p.id === x.positionId))
      errors.push('Capacity exception references an unknown position');
    if (
      s.capacityExceptions!.some(
        (y) =>
          y.id !== x.id &&
          y.positionId === x.positionId &&
          y.startDate <= x.endDate &&
          y.endDate >= x.startDate,
      )
    )
      errors.push('Capacity exceptions for a position cannot overlap');
  }
  for (const e of s.expenses)
    if (e.projectId && !s.projects.some((p) => p.id === e.projectId))
      errors.push('Expense references an unknown project');
  const graph = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const d of s.dependencies ?? []) {
    const key = estimateKey(d.projectId, d.teamId);
    if (!s.estimates.some((e) => e.projectId === d.projectId && e.teamId === d.teamId))
      errors.push('Dependency requires a target team estimate');
    const predecessor = s.projects.find((p) => p.id === d.predecessorProjectId);
    if (!predecessor) errors.push('Dependency references an unknown predecessor project');
    const m = s.milestones?.find((m) => m.id === d.predecessorMilestoneId);
    if (d.predecessorMilestoneId && (!m || m.projectId !== d.predecessorProjectId))
      errors.push('Dependency milestone must belong to the predecessor project');
    if (d.predecessorMilestoneId && d.predecessorTeamId)
      errors.push('Choose a predecessor team or milestone, not both');
    const sources = dependencySources(s, d);
    if (!sources.length) errors.push('Dependency predecessor needs a team estimate');
    const duplicate = JSON.stringify([
      key,
      d.predecessorProjectId,
      d.predecessorTeamId,
      d.predecessorMilestoneId,
    ]);
    if (seen.has(duplicate)) errors.push('Duplicate dependency');
    seen.add(duplicate);
    // Completed checkpoints are history and do not form scheduling edges.
    if (m?.status !== 'complete')
      graph.set(key, [
        ...(graph.get(key) ?? []),
        ...sources.map((e) => estimateKey(e.projectId, e.teamId)),
      ]);
  }
  const visited = new Set<string>();
  const active = new Set<string>();
  const visit = (key: string): boolean => {
    if (active.has(key)) return true;
    if (visited.has(key)) return false;
    active.add(key);
    if ((graph.get(key) ?? []).some(visit)) return true;
    active.delete(key);
    visited.add(key);
    return false;
  };
  if ([...graph.keys()].some(visit))
    errors.push('Dependencies contain a cycle. Remove the circular handoff.');
  return [...new Set(errors)];
}
