import type { Project, ProjectTheme, ScenarioInputs } from './types';
// Stable starter IDs allow old plans to offer themes without silently classifying their projects.
export function defaultProjectThemes(): ProjectTheme[] {
  return [
    {
      id: 'theme-protect-revenue',
      name: 'Protect revenue',
      description: 'Retain existing customers and protect recurring revenue.',
    },
    {
      id: 'theme-revenue-generator',
      name: 'Revenue generator',
      description: 'Create monetization opportunities and new revenue streams.',
    },
    {
      id: 'theme-growth',
      name: 'Growth',
      description: 'Expand adoption, acquisition, engagement, or new markets.',
    },
    {
      id: 'theme-efficiency',
      name: 'Operational efficiency',
      description: 'Reduce delivery costs and improve operating efficiency.',
    },
    {
      id: 'theme-risk',
      name: 'Risk & compliance',
      description: 'Address security, reliability, regulatory, or business risks.',
    },
    {
      id: 'theme-enablement',
      name: 'Strategic enablement',
      description: 'Build foundations and capabilities for future initiatives.',
    },
  ];
}
export const projectThemes = (s: ScenarioInputs) => s.projectThemes ?? defaultProjectThemes();
export function projectClassification(s: ScenarioInputs, p: Project) {
  return {
    businessUnit: s.businessUnits?.find((b) => b.id === p.businessUnitId)?.name ?? 'Unassigned',
    theme: projectThemes(s).find((t) => t.id === p.themeId)?.name ?? 'Unassigned',
  };
}
export interface ProjectFilters {
  departmentId?: string | null;
  initiativeId?: string | null;
  businessUnitId?: string | null;
  themeId?: string | null;
}
/** Null/undefined means all; an empty string selects unassigned. Projects are never duplicated. */
export function filterPortfolioProjects(s: ScenarioInputs, filters: ProjectFilters): Project[] {
  const match = (value: string | null | undefined, selected: string | null | undefined) =>
    selected == null || (value ?? '') === selected;
  return s.projects.filter(
    (p) =>
      match(p.initiativeId, filters.initiativeId) &&
      match(p.businessUnitId, filters.businessUnitId) &&
      match(p.themeId, filters.themeId) &&
      (filters.departmentId == null ||
        s.estimates.some(
          (e) =>
            e.projectId === p.id &&
            s.teams.some((t) => t.id === e.teamId && match(t.departmentId, filters.departmentId)),
        )),
  );
}
