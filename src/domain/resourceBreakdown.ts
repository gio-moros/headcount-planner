import Decimal from 'decimal.js';
import { positionCanJoinTeam } from './positions';
import type { Forecast, ScenarioInputs } from './types';

export function resourceBreakdown(
  inputs: ScenarioInputs,
  forecast: Forecast,
  projectId: string,
  teamId: string,
  month: string,
) {
  return inputs.positions
    .filter((p) => positionCanJoinTeam(p, teamId, inputs))
    .map((position) => {
      const available = forecast.resourceCapacity
        .filter((r) => r.positionId === position.id && r.teamId === teamId && r.month === month)
        .reduce((sum, r) => sum + r.personWeeks, 0);
      const usage = forecast.resourceUsage.filter(
        (r) => r.positionId === position.id && r.teamId === teamId && r.month === month,
      );
      const projectWork = usage
        .filter((r) => r.projectId === projectId)
        .reduce((sum, r) => sum + r.personWeeks, 0);
      const otherWork = usage
        .filter((r) => r.projectId !== projectId)
        .reduce((sum, r) => sum + r.personWeeks, 0);
      const costs = forecast.costLines.filter(
        (c) =>
          c.sourceType === 'position' &&
          c.sourceId === position.id &&
          c.teamId === teamId &&
          c.month === month,
      );
      return {
        position,
        available,
        projectWork,
        otherWork,
        unallocated: Math.max(0, available - projectWork - otherWork),
        otherProjects: usage.filter((r) => r.projectId !== projectId),
        costUsd: costs.reduce((sum, line) => sum.add(line.usd ?? 0), new Decimal(0)).toNumber(),
        costComplete: costs.every((c) => c.usd !== null),
      };
    });
}
