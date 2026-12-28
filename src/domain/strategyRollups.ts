import Decimal from 'decimal.js';
import { projectEconomics } from './planning';
import { projectThemes } from './projectClassification';
import type { Forecast, Project, ScenarioInputs } from './types';
export function strategyRollups(
  s: ScenarioInputs,
  f: Forecast,
  dimension: 'businessUnit' | 'theme',
  projects: Project[] = s.projects,
) {
  const ids = new Set(projects.map((p) => p.id));
  return summarizeInvestment(
    s,
    dimension,
    projectEconomics(s, f).filter((r) => ids.has(r.project.id)),
  );
}

export function summarizeInvestment(
  s: ScenarioInputs,
  dimension: 'businessUnit' | 'theme',
  economics: ReturnType<typeof projectEconomics>,
) {
  const definitions = dimension === 'businessUnit' ? (s.businessUnits ?? []) : projectThemes(s);
  const key = dimension === 'businessUnit' ? 'businessUnitId' : 'themeId';
  const sum = (values: number[]) => values.reduce((n, v) => n.add(v), new Decimal(0)).toNumber();
  return [...definitions, { id: '', name: 'Unassigned' }].map((group) => {
    const rows = economics.filter((r) => (r.project[key] ?? '') === group.id);
    const groupIds = new Set(rows.map((r) => r.project.id));
    return {
      id: group.id,
      name: group.name,
      projectCount: rows.length,
      archivedCount: rows.filter((r) => r.project.archived).length,
      effort: sum(
        s.estimates
          .filter(
            (e) =>
              groupIds.has(e.projectId) && !s.projects.find((p) => p.id === e.projectId)?.archived,
          )
          .map((e) => e.personWeeks),
      ),
      cost: sum(rows.map((r) => r.cost)),
      budget: sum(rows.map((r) => r.budget ?? 0)),
      unbudgeted: rows.filter((r) => r.budget === null).length,
      complete: rows.every((r) => r.complete),
    };
  });
}
