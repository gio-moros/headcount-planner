import { addDays } from './dates';
import { activeOn, positionOnDay } from './positions';
import type { ResourceAllocation, ScenarioInputs } from './types';

export const isManual = (inputs: ScenarioInputs, projectId: string, teamId: string) =>
  inputs.estimates.some(
    (e) => e.projectId === projectId && e.teamId === teamId && e.allocationMode === 'manual',
  );

/** Check reservation boundaries, including transfers, without iterating an unbounded date range. */
export function allocationConflicts(inputs: ScenarioInputs): string[] {
  const errors: string[] = [];
  const projects = new Map(inputs.projects.filter((p) => !p.archived).map((p) => [p.id, p]));
  const byPosition = new Map<string, ResourceAllocation[]>();
  for (const a of inputs.allocations ?? []) {
    if (!projects.has(a.projectId) || !isManual(inputs, a.projectId, a.teamId)) continue;
    byPosition.set(a.positionId, [...(byPosition.get(a.positionId) ?? []), a]);
  }
  for (const position of inputs.positions) {
    const allocations = byPosition.get(position.id) ?? [];
    const boundaries = new Set<string>([position.startDate]);
    for (const a of allocations) {
      boundaries.add(a.startDate);
      boundaries.add(projects.get(a.projectId)!.startDate);
      if (a.endDate && a.endDate < '9999-12-31') boundaries.add(addDays(a.endDate, 1));
    }
    inputs.changes
      .filter((c) => c.positionId === position.id)
      .forEach((c) => boundaries.add(c.effectiveDate));
    for (const day of [...boundaries].sort()) {
      if (!activeOn(position, day)) continue;
      const current = positionOnDay(position, day, inputs);
      const fraction = allocations
        .filter(
          (a) =>
            a.teamId === current.teamId &&
            a.startDate <= day &&
            (!a.endDate || a.endDate >= day) &&
            projects.get(a.projectId)!.startDate <= day,
        )
        .reduce((sum, a) => sum + a.fraction, 0);
      if (fraction > 1 + 1e-8) {
        errors.push(
          `${position.name || position.role} is reserved at ${Number((fraction * 100).toFixed(2))}% on ${day}. Keep overlapping reservations at or below 100% of project capacity.`,
        );
        break;
      }
    }
  }
  return errors;
}
