import { daysBetween } from './dates';
import type { Position, ScenarioInputs } from './types';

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
  return changes.reduce(
    (p, c) => ({
      ...p,
      ...(c.teamId !== undefined ? { teamId: c.teamId } : {}),
      ...(c.annualSalary !== undefined ? { annualSalary: c.annualSalary } : {}),
      ...(c.currency !== undefined ? { currency: c.currency } : {}),
      ...(c.fte !== undefined ? { fte: c.fte } : {}),
      ...Object.fromEntries(
        COMPENSATION_CHANGE_KEYS.filter((key) => c[key] !== undefined).map((key) => [key, c[key]]),
      ),
    }),
    position,
  );
}
export const activeOn = (p: Position, day: string) =>
  p.status !== 'proposal' && p.startDate <= day && (!p.endDate || p.endDate >= day);
export const rampOn = (start: string, day: string, rampDays: number) =>
  rampDays === 0 ? 1 : Math.min(1, Math.max(0, (daysBetween(start, day) + 1) / rampDays));
export const positionCanJoinTeam = (p: Position, teamId: string, inputs: ScenarioInputs) =>
  p.teamId === teamId || inputs.changes.some((c) => c.positionId === p.id && c.teamId === teamId);
