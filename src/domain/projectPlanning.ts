import { addMonths } from './dates';
import type {
  Forecast,
  MilestoneForecast,
  MilestoneTeamForecast,
  Project,
  ScenarioInputs,
} from './types';

export function summarizeMilestones(
  inputs: ScenarioInputs,
  checkpoints: MilestoneTeamForecast[],
): MilestoneForecast[] {
  const horizonEnd = addMonths(inputs.assumptions.startDate, inputs.assumptions.horizonMonths);
  return (inputs.milestones ?? []).map((m) => {
    const teams = checkpoints.filter((c) => c.milestoneId === m.id);
    const common = { milestoneId: m.id, projectId: m.projectId, targetDate: m.targetDate, teams };
    if (m.status === 'complete')
      return {
        ...common,
        state: 'complete',
        forecastDate: m.completedDate,
        onTime: m.completedDate! <= m.targetDate,
      };
    if (inputs.projects.find((p) => p.id === m.projectId)?.archived)
      return { ...common, state: 'archived', forecastDate: null, onTime: null };
    if (!teams.length) return { ...common, state: 'unsized', forecastDate: null, onTime: null };
    const forecastDate = teams.every((t) => t.forecastDate)
      ? teams
          .map((t) => t.forecastDate!)
          .sort()
          .at(-1)!
      : null;
    return {
      ...common,
      state: m.status === 'blocked' ? 'blocked' : 'forecast',
      forecastDate,
      onTime: forecastDate
        ? forecastDate <= m.targetDate
        : m.targetDate < horizonEnd
          ? false
          : null,
    };
  });
}

export function projectPlanSummary(inputs: ScenarioInputs, forecast: Forecast, project: Project) {
  const estimates = inputs.estimates.filter((e) => e.projectId === project.id);
  const delivery = forecast.delivery.filter((d) => d.projectId === project.id);
  const milestones = (inputs.milestones ?? [])
    .filter((m) => m.projectId === project.id)
    .sort((a, b) => a.targetDate.localeCompare(b.targetDate) || a.id.localeCompare(b.id));
  const completionDate =
    delivery.length === estimates.length &&
    delivery.length > 0 &&
    delivery.every((d) => d.completionDate)
      ? delivery
          .map((d) => d.completionDate!)
          .sort()
          .at(-1)!
      : null;
  const nextMilestone = milestones.find((m) => m.status !== 'complete');
  const risks = forecast.milestones.filter(
    (m) =>
      m.projectId === project.id &&
      m.state !== 'complete' &&
      m.state !== 'archived' &&
      (m.onTime === false || m.state === 'blocked'),
  );
  const missing = [
    !project.primaryTeamId && 'Choose a primary team.',
    !project.engineeringOwner?.trim() && 'Assign an engineering owner.',
    !project.productOwner?.trim() && 'Assign a product owner.',
    !estimates.length && 'Size the participating teams’ work.',
    estimates.some((e) => !e.deliverable?.trim()) && 'Describe each team’s deliverable.',
    !milestones.length && 'Add delivery milestones.',
  ].filter((v): v is string => Boolean(v));
  return {
    estimates,
    delivery,
    milestones,
    completionDate,
    nextMilestone,
    risks,
    missing,
    personWeeks: estimates.reduce((sum, e) => sum + e.personWeeks, 0),
  };
}

export function milestoneOutlook(result?: MilestoneForecast) {
  if (!result) return 'Not scheduled';
  if (result.state === 'complete') return result.onTime ? 'Completed on time' : 'Completed late';
  if (result.state === 'archived') return 'Archived';
  if (result.state === 'unsized') return 'Needs sizing';
  if (result.state === 'blocked') return 'Blocked';
  if (result.onTime === null) return 'Beyond horizon';
  return result.onTime ? 'On track' : result.forecastDate ? 'After target' : 'Unfinished';
}
export function projectsAtRisk(forecast: Forecast): Set<string> {
  return new Set([
    ...forecast.delivery.filter((d) => d.onTime === false).map((d) => d.projectId),
    ...forecast.milestones
      .filter(
        (m) =>
          m.state !== 'complete' &&
          m.state !== 'archived' &&
          (m.onTime === false || m.state === 'blocked'),
      )
      .map((m) => m.projectId),
  ]);
}
