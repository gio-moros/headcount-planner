import Decimal from 'decimal.js';
import { addMonths } from './dates';
import { attributeCosts } from './planning';
import { projectClassification } from './projectClassification';
import type { Forecast, ScenarioInputs } from './types';

const sum = (values: number[]) =>
  values.reduce((n, value) => n.add(value), new Decimal(0)).toNumber();
const epsilon = 0.0001;

/** Historical capacity is not comparable with a forecast of only the remaining work. */
export function efficiencyMonths(s: ScenarioInputs, f: Forecast) {
  const review = s.assumptions.statusDate ?? s.assumptions.startDate;
  const first = review.endsWith('-01')
    ? review.slice(0, 7)
    : addMonths(`${review.slice(0, 7)}-01`, 1).slice(0, 7);
  return f.monthlyCosts.map((m) => m.month).filter((month) => month >= first);
}

export function efficiencyReport(
  s: ScenarioInputs,
  f: Forecast,
  from: string,
  to: string,
  teamId = '',
) {
  const available = efficiencyMonths(s, f);
  if (!available.includes(from) || !available.includes(to) || from > to)
    throw new Error('Choose a valid range of full forecast months after the review date.');
  if (teamId && !s.teams.some((team) => team.id === teamId)) throw new Error('Unknown team.');
  const months = available.filter((month) => month >= from && month <= to);
  const inWindow = (month: string) => month >= from && month <= to;
  const inTeam = (id: string | null) => !teamId || id === teamId;
  const costs = attributeCosts(s, f).filter((line) => inWindow(line.month) && inTeam(line.teamId));
  const usage = f.resourceUsage.filter((row) => inWindow(row.month) && inTeam(row.teamId));
  const end = addMonths(`${to}-01`, 1);
  const risks = [
    ...f.delivery
      .filter((row) => row.onTime === false)
      .map((row) => ({ ...row, target: 'Project delivery', blocked: false })),
    ...f.milestones
      .filter((m) => m.state !== 'archived' && m.state !== 'complete')
      .flatMap((milestone) =>
        milestone.teams
          .filter((row) => row.onTime === false || milestone.state === 'blocked')
          .map((row) => ({
            projectId: row.projectId,
            teamId: row.teamId,
            deadline: row.targetDate,
            completionDate: row.forecastDate,
            blocked: milestone.state === 'blocked',
            target: `${milestone.state === 'blocked' ? 'Blocked: ' : ''}${s.milestones?.find((m) => m.id === row.milestoneId)?.name ?? 'Milestone'}`,
          })),
      ),
  ].filter(
    (row) =>
      row.deadline < end &&
      inTeam(row.teamId) &&
      (row.deadline >= `${from}-01` ||
        row.blocked ||
        !row.completionDate ||
        row.completionDate >= `${from}-01`),
  );
  const capacity = f.capacity.filter((row) => inWindow(row.month) && inTeam(row.teamId));
  const summarize = (rows: typeof capacity) => {
    const keys = new Set(rows.map((row) => JSON.stringify([row.month, row.teamId])));
    const paid = sum(
      f.resourceCapacity
        .filter((resource) => keys.has(JSON.stringify([resource.month, resource.teamId])))
        .map((row) => row.paidPersonWeeks ?? 0),
    );
    const available = sum(rows.map((row) => row.personWeeks));
    const scheduled = sum(rows.map((row) => row.usedPersonWeeks));
    return {
      paid,
      available,
      scheduled,
      unused: Math.max(0, available - scheduled),
      reserved: Math.max(0, paid - available),
      usePercent: available > epsilon ? Math.min(100, (scheduled / available) * 100) : null,
    };
  };
  const costSummary = (lines: typeof costs) => ({
    total: sum(lines.map((line) => line.usd)),
    project: sum(lines.filter((line) => line.bucket === 'project').map((line) => line.usd)),
    unused: sum(lines.filter((line) => line.bucket === 'unused capacity').map((line) => line.usd)),
    reserved: sum(
      lines.filter((line) => line.bucket === 'reserved capacity').map((line) => line.usd),
    ),
    overhead: sum(lines.filter((line) => line.bucket === 'overhead').map((line) => line.usd)),
    complete: lines.every((line) => line.complete),
  });
  const teams = s.teams
    .filter((team) => inTeam(team.id))
    .map((team) => {
      const rows = capacity.filter((row) => row.teamId === team.id);
      const workload = summarize(rows);
      const teamRisks = risks.filter((row) => row.teamId === team.id);
      const overlapMonths = rows
        .filter(
          (row) =>
            row.personWeeks - row.usedPersonWeeks > epsilon &&
            teamRisks.some((risk) => {
              const project = s.projects.find((p) => p.id === risk.projectId)!;
              return (
                project.startDate < addMonths(`${row.month}-01`, 1) &&
                (risk.deadline >= `${row.month}-01` ||
                  risk.blocked ||
                  !risk.completionDate ||
                  risk.completionDate >= `${row.month}-01`)
              );
            }),
        )
        .map((row) => row.month);
      return {
        team,
        ...workload,
        costs: costSummary(costs.filter((line) => line.teamId === team.id)),
        risks: teamRisks,
        overlapMonths,
        signal: overlapMonths.length
          ? 'Spare capacity with delivery risk'
          : workload.unused > epsilon
            ? 'Spare project capacity'
            : teamRisks.length
              ? 'Delivery constraint'
              : workload.available > epsilon
                ? 'Capacity matched to plan'
                : 'No project capacity',
      };
    })
    .sort(
      (a, b) =>
        b.overlapMonths.length - a.overlapMonths.length ||
        b.costs.unused - a.costs.unused ||
        a.team.name.localeCompare(b.team.name),
    );
  const investment = (dimension: 'businessUnit' | 'theme') => {
    const groups = new Map<
      string,
      {
        name: string;
        projects: Set<string>;
        riskProjects: Set<string>;
        scheduled: number;
        cost: number;
        complete: boolean;
      }
    >();
    for (const project of s.projects) {
      const lines = costs.filter((line) => line.projectId === project.id);
      const work = usage.filter((row) => row.projectId === project.id);
      const projectRisks = risks.filter((row) => row.projectId === project.id);
      if (!lines.length && !work.length && !projectRisks.length) continue;
      const key = (dimension === 'businessUnit' ? project.businessUnitId : project.themeId) ?? '';
      const name = projectClassification(s, project)[dimension];
      const group = groups.get(key) ?? {
        name,
        projects: new Set<string>(),
        riskProjects: new Set<string>(),
        scheduled: 0,
        cost: 0,
        complete: true,
      };
      group.projects.add(project.id);
      if (projectRisks.length) group.riskProjects.add(project.id);
      group.scheduled = sum([group.scheduled, ...work.map((row) => row.personWeeks)]);
      group.cost = sum([group.cost, ...lines.map((line) => line.usd)]);
      group.complete &&= lines.every((line) => line.complete);
      groups.set(key, group);
    }
    return [...groups]
      .map(([id, group]) => ({
        id,
        ...group,
        projects: group.projects.size,
        riskProjects: group.riskProjects.size,
      }))
      .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
  };
  return {
    from,
    to,
    months,
    teams,
    risks,
    capacity: summarize(capacity),
    costs: costSummary(costs),
    trend: months.map((month) => ({
      month,
      ...summarize(capacity.filter((row) => row.month === month)),
    })),
    businessUnits: investment('businessUnit'),
    themes: investment('theme'),
    unsizedProjects: s.projects.filter(
      (p) => !p.archived && p.startDate < end && !s.estimates.some((e) => e.projectId === p.id),
    ),
    constraintsWithSpare: teams.filter((row) => row.overlapMonths.length > 0).length,
  };
}

export function efficiencyRows(
  s: ScenarioInputs,
  f: Forecast,
  from: string,
  to: string,
  teamId = '',
) {
  const report = efficiencyReport(s, f, from, to, teamId);
  return report.teams.map((row) => ({
    'Engine version': f.version,
    'Review date': s.assumptions.statusDate ?? s.assumptions.startDate,
    'Assumptions confirmed': s.assumptions.confirmed,
    'Reporting currency': 'USD',
    'From month': from,
    'To month': to,
    Team: row.team.name,
    'Team code': row.team.code ?? '',
    'Paid FTE person-weeks': row.paid,
    'Reserved person-weeks': row.reserved,
    'Available project person-weeks': row.available,
    'Scheduled person-weeks': row.scheduled,
    'Spare project person-weeks': row.unused,
    'Project capacity use (%)': row.usePercent ?? '',
    'Known team expense USD': row.costs.total,
    'Known project-allocated USD': row.costs.project,
    'Known spare-capacity allocation USD': row.costs.unused,
    'Known reserved-capacity allocation USD': row.costs.reserved,
    'Known overhead USD': row.costs.overhead,
    'Costs complete': row.costs.complete,
    'Projects with missed targets': new Set(row.risks.map((risk) => risk.projectId)).size,
    Signal: row.signal,
    Interpretation: 'Planning allocation, not actual productivity or realizable savings',
  }));
}
