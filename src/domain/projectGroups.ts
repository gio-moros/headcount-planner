import type { Delivery, Estimate, Project, ScenarioInputs, Team } from './types';

export interface TeamProjectEntry {
  project: Project;
  estimate: Estimate;
  delivery?: Delivery;
}

export interface TeamProjectGroup {
  team: Team;
  entries: TeamProjectEntry[];
  personWeeks: number;
}

export function groupProjectsByTeam(
  inputs: ScenarioInputs,
  delivery: Delivery[],
  includeArchived = false,
): { groups: TeamProjectGroup[]; unsizedProjects: Project[] } {
  const projects = inputs.projects
    .filter((project) => includeArchived || !project.archived)
    .sort((a, b) => a.priority - b.priority || a.deadline.localeCompare(b.deadline));
  const estimatesByTeam = new Map<string, Map<string, Estimate>>();
  const deliveryByTeam = new Map<string, Map<string, Delivery>>();
  const sizedProjects = new Set<string>();

  for (const estimate of inputs.estimates) {
    const estimates = estimatesByTeam.get(estimate.teamId) ?? new Map<string, Estimate>();
    estimates.set(estimate.projectId, estimate);
    estimatesByTeam.set(estimate.teamId, estimates);
    sizedProjects.add(estimate.projectId);
  }
  for (const row of delivery) {
    const rows = deliveryByTeam.get(row.teamId) ?? new Map<string, Delivery>();
    rows.set(row.projectId, row);
    deliveryByTeam.set(row.teamId, rows);
  }

  const groups = inputs.teams.flatMap((team) => {
    const entries = projects.flatMap((project) => {
      const estimate = estimatesByTeam.get(team.id)?.get(project.id);
      return estimate
        ? [{ project, estimate, delivery: deliveryByTeam.get(team.id)?.get(project.id) }]
        : [];
    });
    if (team.archived && !includeArchived && !entries.length) return [];
    return [
      {
        team,
        entries,
        personWeeks: entries.reduce((sum, row) => sum + row.estimate.personWeeks, 0),
      },
    ];
  });

  return { groups, unsizedProjects: projects.filter((project) => !sizedProjects.has(project.id)) };
}
