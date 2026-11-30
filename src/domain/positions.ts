import { daysBetween } from './dates';
import type { Position, PositionChange, ScenarioInputs } from './types';

export const COMPENSATION_CHANGE_KEYS = [
  'bonusPercent',
  'employerPercent',
  'annualBenefits',
  'contractorMode',
  'hourlyRate',
  'paidHoursPerWeek',
  'monthlyFee',
] as const;

export function positionOnDay(position: Position, day: string, inputs: ScenarioInputs): Position {
  const changes = inputs.changes
    .filter((c) => c.positionId === position.id && c.effectiveDate <= day)
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  return changes.reduce(applyPositionChange, position);
}
function applyPositionChange(p: Position, c: PositionChange): Position {
  return {
    ...p,
    ...(c.teamId !== undefined ? { teamId: c.teamId } : {}),
    ...(c.annualSalary !== undefined ? { annualSalary: c.annualSalary } : {}),
    ...(c.currency !== undefined ? { currency: c.currency } : {}),
    ...(c.fte !== undefined ? { fte: c.fte } : {}),
    ...Object.fromEntries(
      COMPENSATION_CHANGE_KEYS.filter((key) => c[key] !== undefined).map((key) => [key, c[key]]),
    ),
  };
}
/** Index immutable effective terms once per calculation; dates may be queried in any order. */
export function createPositionResolver(inputs: ScenarioInputs) {
  const changes = new Map<string, PositionChange[]>();
  for (const change of inputs.changes) {
    const rows = changes.get(change.positionId) ?? [];
    rows.push(change);
    changes.set(change.positionId, rows);
  }
  for (const rows of changes.values())
    rows.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  const timelines = new WeakMap<Position, { date: string; position: Position }[]>();
  return (position: Position, day: string): Position => {
    let timeline = timelines.get(position);
    if (!timeline) {
      let current = position;
      timeline = (changes.get(position.id) ?? []).map((change) => {
        current = applyPositionChange(current, change);
        return { date: change.effectiveDate, position: current };
      });
      timelines.set(position, timeline);
    }
    let low = 0;
    let high = timeline.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (timeline[mid]!.date <= day) low = mid + 1;
      else high = mid;
    }
    return low ? timeline[low - 1]!.position : position;
  };
}
export const activeOn = (p: Position, day: string) =>
  p.status !== 'proposal' && p.startDate <= day && (!p.endDate || p.endDate >= day);
export const rampOn = (start: string, day: string, rampDays: number) =>
  rampDays === 0 ? 1 : Math.min(1, Math.max(0, (daysBetween(start, day) + 1) / rampDays));
export const positionCanJoinTeam = (p: Position, teamId: string, inputs: ScenarioInputs) =>
  p.teamId === teamId || inputs.changes.some((c) => c.positionId === p.id && c.teamId === teamId);
