import { addDays, addMonths, isWorkingDay, monthOf } from './dates';
import { rampOn } from './positions';
import { dependencySources, estimateKey } from './planningValidation';
import type { Delivery, MilestoneTeamForecast, ResourceUsageMonth, ScenarioInputs } from './types';

export interface DailyResource {
  positionId: string;
  personWeeks: number;
  role?: string;
}
const epsilon = 1e-8;
export function availabilityOn(inputs: ScenarioInputs, teamId: string, day: string) {
  return (
    inputs.teamAvailability?.find((a) => a.teamId === teamId && a.month === monthOf(day))
      ?.availability ?? inputs.teams.find((t) => t.id === teamId)!.availability
  );
}
export function capacityFactorOn(inputs: ScenarioInputs, positionId: string, day: string) {
  return (
    inputs.capacityExceptions?.find(
      (x) => x.positionId === positionId && x.startDate <= day && x.endDate >= day,
    )?.factor ?? 1
  );
}
/** Preserve first-match semantics while avoiding whole-portfolio scans per position/day. */
export function createCapacityCalendar(inputs: ScenarioInputs) {
  const teams = new Map(inputs.teams.map((team) => [team.id, team.availability]));
  const availability = new Map<string, number>();
  for (const row of inputs.teamAvailability ?? []) {
    const key = JSON.stringify([row.teamId, row.month]);
    if (!availability.has(key)) availability.set(key, row.availability);
  }
  const exceptions = new Map<string, NonNullable<ScenarioInputs['capacityExceptions']>>();
  for (const row of inputs.capacityExceptions ?? []) {
    const rows = exceptions.get(row.positionId) ?? [];
    rows.push(row);
    exceptions.set(row.positionId, rows);
  }
  return {
    availability: (teamId: string, day: string) =>
      availability.get(JSON.stringify([teamId, monthOf(day)])) ?? teams.get(teamId)!,
    factor: (positionId: string, day: string) =>
      exceptions.get(positionId)?.find((row) => row.startDate <= day && row.endDate >= day)
        ?.factor ?? 1,
  };
}
/** One daily simulation across the portfolio. Handoffs release the next day, never retroactively. */
export function simulatePortfolio(
  inputs: ScenarioInputs,
  days: string[],
  dailyResources: Map<string, DailyResource[][]>,
  additional: Record<string, number> = {},
  record = false,
  calendar = createCapacityCalendar(inputs),
  trialTeamId?: string,
) {
  const a = inputs.assumptions;
  const end = addMonths(a.startDate, a.horizonMonths);
  const statusDate = a.statusDate ?? a.startDate;
  const earliestStart = addDays(statusDate, a.hiringLeadDays);
  const projects = new Map(inputs.projects.filter((p) => !p.archived).map((p) => [p.id, p]));
  const dependencies = inputs.dependencies ?? [];
  const states = new Map(
    inputs.teams.map((team) => {
      const estimates = inputs.estimates
        .filter((e) => e.teamId === team.id && projects.has(e.projectId))
        .sort((x, y) => {
          const p = projects.get(x.projectId)!;
          const q = projects.get(y.projectId)!;
          return (
            p.priority - q.priority ||
            p.deadline.localeCompare(q.deadline) ||
            x.id.localeCompare(y.id)
          );
        });
      const rows: Delivery[] = estimates.map((e) => {
        const p = projects.get(e.projectId)!;
        const zero =
          e.personWeeks === 0 &&
          !dependencies.some((d) => d.projectId === e.projectId && d.teamId === team.id);
        const start = a.statusDate && a.statusDate > p.startDate ? a.statusDate : p.startDate;
        return {
          projectId: p.id,
          teamId: team.id,
          effort: e.personWeeks,
          remaining: e.personWeeks,
          completionDate: zero ? start : null,
          deadline: p.deadline,
          onTime: zero ? start <= p.deadline : false,
        };
      });
      const checkpoints: MilestoneTeamForecast[] = (inputs.milestones ?? []).flatMap((m) => {
        const row = rows.find((r) => r.projectId === m.projectId);
        if (!row || m.status === 'complete' || (m.teamId && m.teamId !== team.id)) return [];
        const requiredPersonWeeks = (row.effort * m.effortPercent) / 100;
        const forecastDate = requiredPersonWeeks === 0 ? row.completionDate : null;
        return [
          {
            milestoneId: m.id,
            projectId: m.projectId,
            teamId: team.id,
            requiredPersonWeeks,
            forecastDate,
            targetDate: m.targetDate,
            onTime: forecastDate ? forecastDate <= m.targetDate : false,
          },
        ];
      });
      return [
        team.id,
        {
          delivery: rows,
          estimates,
          checkpoints,
          usage: new Map<string, ResourceUsageMonth>(),
          usedByMonth: new Map<string, number>(),
        },
      ] as const;
    }),
  );
  const nodes = new Map(
    [...states.values()].flatMap((s) =>
      s.delivery.map((r) => [estimateKey(r.projectId, r.teamId), r] as const),
    ),
  );
  const dependencyIndex = new Map<string, typeof dependencies>();
  const sources = new Map(dependencies.map((d) => [d.id, dependencySources(inputs, d)]));
  const milestones = new Map((inputs.milestones ?? []).map((m) => [m.id, m]));
  const checkpointIndex = new Map(
    [...states].flatMap(([teamId, state]) =>
      state.checkpoints.map(
        (checkpoint) => [estimateKey(checkpoint.milestoneId, teamId), checkpoint] as const,
      ),
    ),
  );
  for (const dependency of dependencies) {
    const key = estimateKey(dependency.projectId, dependency.teamId);
    dependencyIndex.set(key, [...(dependencyIndex.get(key) ?? []), dependency]);
  }
  const release = (key: string): string | null => {
    let date = statusDate;
    for (const d of dependencyIndex.get(key) ?? []) {
      const m = d.predecessorMilestoneId ? milestones.get(d.predecessorMilestoneId) : undefined;
      let finishes: (string | null)[];
      if (m?.status === 'complete') finishes = [m.completedDate];
      else
        finishes = sources
          .get(d.id)!
          .map((e) =>
            d.predecessorMilestoneId
              ? (checkpointIndex.get(estimateKey(d.predecessorMilestoneId, e.teamId))
                  ?.forecastDate ?? null)
              : (nodes.get(estimateKey(e.projectId, e.teamId))?.completionDate ?? null),
          );
      if (!finishes.length || finishes.some((f) => !f)) return null;
      const ready = addDays(finishes.sort().at(-1)!, 1 + d.lagDays);
      if (ready > date) date = ready;
    }
    return date;
  };
  const trial = trialTeamId === undefined ? undefined : states.get(trialTeamId);
  for (const [index, day] of days.entries()) {
    if (!isWorkingDay(day) || day < statusDate) continue;
    // A staffing trial asks only whether this team's in-window targets all succeed.
    // Once one is late, later work cannot change the answer. The recorded plan runs in full.
    if (
      trial &&
      (trial.delivery.some((r) => r.deadline < day && !r.onTime) ||
        trial.checkpoints.some((c) => c.targetDate < day && !c.onTime) ||
        (trial.delivery.every((r) => r.onTime || r.deadline >= end) &&
          trial.checkpoints.every((c) => c.onTime || c.targetDate >= end)))
    )
      break;
    // Freeze readiness before any team works today, avoiding team-order bias.
    const ready = new Set<Delivery>();
    let unfinished = false;
    for (const [key, row] of nodes) {
      if (row.completionDate) continue;
      unfinished = true;
      if (projects.get(row.projectId)!.startDate > day) continue;
      const gate = release(key);
      if (gate !== null && gate <= day) ready.add(row);
    }
    if (!unfinished) break;
    for (const [teamId, state] of states) {
      if (!state.delivery.some((row) => ready.has(row))) continue;
      const resources = dailyResources.get(teamId)?.[index] ?? [];
      const capacity = new Map(resources.map((r) => [r.positionId, r.personWeeks]));
      const roles = new Map(resources.map((r) => [r.positionId, r.role?.trim().toLowerCase()]));
      const pool = new Map(capacity);
      const estimate = (row: Delivery) =>
        state.estimates.find((e) => e.projectId === row.projectId)!;
      const mark = (row: Delivery) => {
        for (const c of state.checkpoints)
          if (
            c.projectId === row.projectId &&
            !c.forecastDate &&
            row.effort - row.remaining + epsilon >= c.requiredPersonWeeks
          ) {
            c.forecastDate = day;
            c.onTime = day <= c.targetDate;
          }
        if (row.remaining <= epsilon && !row.completionDate) {
          row.remaining = 0;
          row.completionDate = day;
          row.onTime = day <= row.deadline;
        }
      };
      for (const row of state.delivery)
        if (row.remaining <= epsilon && !row.completionDate && ready.has(row)) mark(row);
      const consume = (row: Delivery, available: Map<string, number>, extra = 0) => {
        const role = estimate(row).requiredRole?.trim().toLowerCase();
        const eligibleResources = [...available].filter(([id]) => !role || roles.get(id) === role);
        const supplemental = role ? 0 : extra;
        const total = eligibleResources.reduce((n, [, v]) => n + v, supplemental);
        if (total <= epsilon) return 0;
        const used = Math.min(row.remaining, total);
        for (const [id, amount] of eligibleResources) {
          const contribution = (used * amount) / total;
          pool.set(id, Math.max(0, (pool.get(id) ?? 0) - contribution));
          if (record && contribution > 0) {
            const month = monthOf(day);
            const key = JSON.stringify([month, id, row.projectId]);
            state.usage.set(key, {
              month,
              teamId,
              positionId: id,
              projectId: row.projectId,
              personWeeks: (state.usage.get(key)?.personWeeks ?? 0) + contribution,
            });
          }
        }
        row.remaining -= used;
        mark(row);
        if (record)
          state.usedByMonth.set(monthOf(day), (state.usedByMonth.get(monthOf(day)) ?? 0) + used);
        return (used * supplemental) / total;
      };
      for (const row of state.delivery) {
        if (
          estimate(row).allocationMode !== 'manual' ||
          row.remaining <= epsilon ||
          !ready.has(row)
        )
          continue;
        const reserved = new Map<string, number>();
        for (const x of inputs.allocations ?? []) {
          if (
            x.teamId !== teamId ||
            x.projectId !== row.projectId ||
            x.startDate > day ||
            (x.endDate && x.endDate < day)
          )
            continue;
          const amount = (capacity.get(x.positionId) ?? 0) * x.fraction;
          reserved.set(
            x.positionId,
            Math.min(pool.get(x.positionId) ?? 0, (reserved.get(x.positionId) ?? 0) + amount),
          );
        }
        consume(row, reserved);
      }
      let extra =
        day >= earliestStart
          ? ((additional[teamId] ?? 0) *
              calendar.availability(teamId, day) *
              rampOn(earliestStart, day, a.rampDays)) /
            5
          : 0;
      for (const row of state.delivery)
        if (estimate(row).allocationMode !== 'manual' && row.remaining > epsilon && ready.has(row))
          extra -= consume(row, pool, extra);
    }
  }
  return new Map(
    [...states].map(([id, state]) => [
      id,
      {
        delivery: state.delivery.map((r) =>
          !r.completionDate && r.deadline >= end ? { ...r, onTime: null } : r,
        ),
        usage: [...state.usage.values()],
        usedByMonth: state.usedByMonth,
        checkpoints: state.checkpoints.map((c) =>
          !c.forecastDate && c.targetDate >= end ? { ...c, onTime: null } : c,
        ),
      },
    ]),
  );
}
