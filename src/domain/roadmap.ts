import Decimal from 'decimal.js';
import { monthlyBalances } from './financialPeriods';
import { addDays, addMonths, daysBetween, monthsFor } from './dates';
import { projectPlanSummary } from './projectPlanning';
import { sortedTeams, teamLabel } from './teams';
import { filterPortfolioProjects, projectClassification } from './projectClassification';
import type { Forecast, Milestone, MilestoneForecast, Project, ScenarioInputs } from './types';

export type RoadmapStatus = 'on_track' | 'at_risk' | 'beyond_horizon' | 'needs_sizing' | 'archived';
export const roadmapStatusLabels: Record<RoadmapStatus, string> = {
  on_track: 'On track',
  at_risk: 'Needs attention',
  beyond_horizon: 'Beyond horizon',
  needs_sizing: 'Needs sizing',
  archived: 'Archived',
};
export interface RoadmapMarker {
  milestone: Milestone;
  forecastDate: string | null;
  state: MilestoneForecast['state'];
  onTime: boolean | null;
}
export interface RoadmapRow {
  id: string;
  project: Project;
  teamId: string | null;
  teamLabel: string;
  businessUnitLabel: string;
  themeLabel: string;
  effort: number;
  remaining: number;
  forecastDate: string | null;
  status: RoadmapStatus;
  markers: RoadmapMarker[];
}
export interface RoadmapGroup {
  id: string;
  name: string;
  rows: RoadmapRow[];
}
export interface RoadmapFilters {
  businessUnitId?: string | null;
  themeId?: string | null;
  query?: string;
  teamId?: string;
  status?: RoadmapStatus | 'all';
  includeArchived?: boolean;
  groupBy?: 'project' | 'team';
}

function statusFor(
  archived: boolean,
  sized: boolean,
  completion: string | null,
  atRisk: boolean,
): RoadmapStatus {
  if (archived) return 'archived';
  if (!sized) return 'needs_sizing';
  if (atRisk) return 'at_risk';
  return completion ? 'on_track' : 'beyond_horizon';
}

export function buildRoadmap(
  inputs: ScenarioInputs,
  forecast: Forecast,
  filters: RoadmapFilters = {},
) {
  const terms = (filters.query ?? '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const allRows: RoadmapRow[] = filterPortfolioProjects(inputs, filters)
    .filter((p) => filters.includeArchived || !p.archived)
    .sort(
      (a, b) =>
        a.priority - b.priority || a.deadline.localeCompare(b.deadline) || a.id.localeCompare(b.id),
    )
    .map((project) => {
      const plan = projectPlanSummary(inputs, forecast, project);
      const primary = inputs.teams.find((t) => t.id === project.primaryTeamId);
      return {
        id: project.id,
        businessUnitLabel: projectClassification(inputs, project).businessUnit,
        themeLabel: projectClassification(inputs, project).theme,
        project,
        teamId: null,
        teamLabel: primary ? teamLabel(primary) : 'Primary team unassigned',
        effort: plan.personWeeks,
        remaining: project.archived
          ? plan.personWeeks
          : plan.delivery.reduce((sum, row) => sum + row.remaining, 0),
        forecastDate: plan.completionDate,
        status: statusFor(
          project.archived,
          plan.estimates.length > 0,
          plan.completionDate,
          plan.delivery.some((d) => d.onTime === false) || plan.risks.length > 0,
        ),
        markers: plan.milestones.map((milestone) => {
          const result = forecast.milestones.find((m) => m.milestoneId === milestone.id);
          return {
            milestone,
            forecastDate: result?.forecastDate ?? null,
            state: result?.state ?? 'unsized',
            onTime: result?.onTime ?? null,
          };
        }),
      };
    })
    .filter((row) => {
      const estimates = inputs.estimates.filter((e) => e.projectId === row.project.id);
      if (filters.teamId && !estimates.some((e) => e.teamId === filters.teamId)) return false;
      if (filters.status && filters.status !== 'all' && row.status !== filters.status) return false;
      const text = [
        row.project.name,
        row.project.description,
        row.project.engineeringOwner,
        row.project.productOwner,
        row.businessUnitLabel,
        row.themeLabel,
        ...inputs.teams.filter((t) => estimates.some((e) => e.teamId === t.id)).map(teamLabel),
        ...row.markers.map((m) => m.milestone.name),
      ]
        .join(' ')
        .toLocaleLowerCase();
      return terms.every((term) => text.includes(term));
    });
  if (filters.groupBy !== 'team')
    return {
      projects: allRows,
      groups: [{ id: 'projects', name: 'Projects · priority order', rows: allRows }],
    };
  const groups: RoadmapGroup[] = sortedTeams(inputs.teams)
    .filter((t) => !filters.teamId || t.id === filters.teamId)
    .flatMap((team) => {
      const rows = allRows.flatMap((row) => {
        const estimate = inputs.estimates.find(
          (e) => e.projectId === row.project.id && e.teamId === team.id,
        );
        if (!estimate) return [];
        const delivery = forecast.delivery.find(
          (d) => d.projectId === row.project.id && d.teamId === team.id,
        );
        const markers = row.markers
          .filter((m) => !m.milestone.teamId || m.milestone.teamId === team.id)
          .map((marker) => {
            if (marker.state === 'complete' || marker.state === 'archived') return marker;
            const checkpoint = forecast.milestones
              .find((m) => m.milestoneId === marker.milestone.id)
              ?.teams.find((t) => t.teamId === team.id);
            return {
              ...marker,
              forecastDate: checkpoint?.forecastDate ?? null,
              onTime: checkpoint?.onTime ?? null,
            };
          });
        return [
          {
            ...row,
            id: `${team.id}:${row.id}`,
            teamId: team.id,
            teamLabel: teamLabel(team),
            effort: estimate.personWeeks,
            remaining: delivery?.remaining ?? estimate.personWeeks,
            forecastDate: delivery?.completionDate ?? null,
            markers,
            status: statusFor(
              row.project.archived,
              true,
              delivery?.completionDate ?? null,
              delivery?.onTime === false ||
                markers.some(
                  (m) => m.state !== 'complete' && (m.state === 'blocked' || m.onTime === false),
                ),
            ),
          },
        ];
      });
      return rows.length ? [{ id: team.id, name: teamLabel(team), rows }] : [];
    });
  const unsized = allRows.filter(
    (row) =>
      row.status === 'needs_sizing' ||
      !inputs.estimates.some((e) => e.projectId === row.project.id),
  );
  if (unsized.length) groups.push({ id: 'unsized', name: 'No team estimates', rows: unsized });
  return { projects: allRows, groups };
}

export function roadmapWindow(
  inputs: ScenarioInputs,
  requestedMonth: string,
  count: number | 'all',
) {
  const months = monthsFor(inputs.assumptions.startDate, inputs.assumptions.horizonMonths);
  const offset = Math.max(0, months.indexOf(requestedMonth));
  const visible = months.slice(offset, count === 'all' ? undefined : offset + Math.max(1, count));
  return { months: visible, start: `${visible[0]}-01`, end: addMonths(`${visible.at(-1)}-01`, 1) };
}
/** Timeline geometry is clipped to the viewport; null means fully outside it. End dates are inclusive. */
export function clipTimelineSpan(
  start: string,
  end: string,
  windowStart: string,
  windowEnd: string,
) {
  if (end < start || end < windowStart || start >= windowEnd) return null;
  const duration = Math.max(1, daysBetween(windowStart, windowEnd));
  const clippedStart = start < windowStart ? windowStart : start;
  const endExclusive = end >= addDays(windowEnd, -1) ? windowEnd : addDays(end, 1);
  return {
    left: daysBetween(windowStart, clippedStart) / duration,
    width: daysBetween(clippedStart, endExclusive) / duration,
    clippedStart: start < windowStart,
    clippedEnd: end >= windowEnd,
  };
}
export function timelinePoint(day: string, start: string, end: string) {
  return day < start || day >= end
    ? null
    : (daysBetween(start, day) + 0.5) / Math.max(1, daysBetween(start, end));
}
export function timelineBuckets(months: string[], scale: 'month' | 'quarter') {
  const groups: { key: string; label: string; start: string; end: string }[] = [];
  for (const month of months) {
    const quarter = Math.floor((Number(month.slice(5)) - 1) / 3) + 1;
    const key = scale === 'month' ? month : `${month.slice(0, 4)}-Q${quarter}`;
    const last = groups.at(-1);
    if (last?.key === key) last.end = addMonths(`${month}-01`, 1);
    else
      groups.push({
        key,
        label: scale === 'month' ? month : `Q${quarter} ${month.slice(0, 4)}`,
        start: `${month}-01`,
        end: addMonths(`${month}-01`, 1),
      });
  }
  return groups;
}

export interface ProjectionMonth {
  month: string;
  headcount: number;
  fte: number;
  available: number;
  scheduled: number;
  unscheduled: number;
  utilization: number | null;
  cost: number;
  cumulative: number;
  complete: boolean;
  cumulativeComplete: boolean;
  targetCompletions: number;
  forecastCompletions: number;
}
export function buildProjectionMonths(
  inputs: ScenarioInputs,
  forecast: Forecast,
  projects: Project[],
  teamId?: string,
): ProjectionMonth[] {
  const active = [...new Map(projects.filter((p) => !p.archived).map((p) => [p.id, p])).values()];
  const completion = new Map(
    active.map((p) => [p.id, projectPlanSummary(inputs, forecast, p).completionDate]),
  );
  // Resolve the full plan before narrowing the displayed window. Missing pricing in an
  // earlier month still affects every subsequent running total for this scope.
  const ledger = monthlyBalances(forecast, teamId);
  const work = new Map<string, { available: Decimal; scheduled: Decimal }>();
  for (const cap of forecast.capacity) {
    if (teamId && cap.teamId !== teamId) continue;
    const row = work.get(cap.month) ?? { available: new Decimal(0), scheduled: new Decimal(0) };
    row.available = row.available.add(cap.personWeeks);
    row.scheduled = row.scheduled.add(cap.usedPersonWeeks);
    work.set(cap.month, row);
  }
  return ledger.map(
    ({ month, headcount, fte, total: cost, cumulative, complete, cumulativeComplete }) => {
      const effort = work.get(month);
      const available = effort?.available.toNumber() ?? 0;
      const scheduled = effort?.scheduled.toNumber() ?? 0;
      const monthEnd = addDays(addMonths(month + '-01', 1), -1);
      return {
        month,
        headcount,
        fte,
        available,
        scheduled,
        unscheduled: Math.max(0, new Decimal(available).minus(scheduled).toNumber()),
        utilization: available ? (scheduled / available) * 100 : null,
        cost,
        cumulative,
        complete,
        cumulativeComplete,
        targetCompletions: active.filter((p) => p.deadline <= monthEnd).length,
        forecastCompletions: active.filter(
          (p) => completion.get(p.id) && completion.get(p.id)! <= monthEnd,
        ).length,
      };
    },
  );
}
export function roadmapExportRows(groups: RoadmapGroup[]) {
  return groups.flatMap((group) =>
    group.rows.map((row) => ({
      Project: row.project.name,
      'Project ID': row.project.id,
      'Business unit': row.businessUnitLabel,
      'Primary theme': row.themeLabel,
      Team: row.teamId ? row.teamLabel : 'All contributing teams',
      'Engineering owner': row.project.engineeringOwner ?? '',
      'Product owner': row.project.productOwner ?? '',
      Priority: row.project.priority,
      Start: row.project.startDate,
      Target: row.project.deadline,
      'Forecast completion': row.forecastDate ?? '',
      Status: roadmapStatusLabels[row.status],
      'Remaining estimate person-weeks': row.effort,
      'Unfinished at horizon person-weeks':
        row.status === 'archived' || row.status === 'needs_sizing' ? '' : row.remaining,
    })),
  );
}
