import type {
  CapacityException,
  Dependency,
  Estimate,
  ScenarioInputs,
  TeamAvailability,
} from '../domain/types';
import { uid } from '../domain/sample';
import { recordProgress } from '../domain/planning';
import { teamLabel } from '../domain/teams';
import type { FormConfig } from './primitives';
type Update = (fn: (s: ScenarioInputs) => void, message?: string) => Promise<void>;
export function progressForm(s: ScenarioInputs, update: Update, e: Estimate): FormConfig {
  return {
    title: 'Update remaining work',
    subtitle:
      'Advances the scenario review date. All remaining work is scheduled from that date; financial costs still cover the full horizon. Changing effort clears its old optimistic/pessimistic range.',
    initial: {
      date: s.assumptions.statusDate ?? s.assumptions.startDate,
      remaining: e.personWeeks,
      note: '',
    },
    fields: [
      { key: 'date', label: 'Review date', type: 'date', required: true },
      { key: 'remaining', label: 'Remaining person-weeks', type: 'number', required: true },
      { key: 'note', label: 'Progress, scope change, or blocker', type: 'textarea' },
    ],
    save: async (v) =>
      update(
        (d) =>
          recordProgress(d, {
            id: uid(),
            estimateId: e.id,
            date: v.date,
            remaining: Number(v.remaining),
            note: v.note ?? '',
          }),
        'Progress recorded. Remaining work reforecast.',
      ),
  };
}
export function dependencyForm(
  s: ScenarioInputs,
  update: Update,
  projectId?: string,
  item?: Dependency,
): FormConfig {
  const estimates = s.estimates.filter(
    (e) => !s.projects.find((p) => p.id === e.projectId)?.archived,
  );
  const options = estimates.map((e) => ({
    label: `${s.projects.find((p) => p.id === e.projectId)!.name} · ${teamLabel(s.teams.find((t) => t.id === e.teamId)!)}`,
    value: e.id,
  }));
  const predecessorOptions = s.projects.flatMap((p) => [
    { label: `${p.name} · all teams complete`, value: JSON.stringify([p.id, null, null]) },
    ...s.estimates
      .filter((e) => e.projectId === p.id)
      .map((e) => ({
        label: `${p.name} · ${s.teams.find((t) => t.id === e.teamId)!.name} complete`,
        value: JSON.stringify([p.id, e.teamId, null]),
      })),
    ...(s.milestones ?? [])
      .filter((m) => m.projectId === p.id)
      .map((m) => ({
        label: `${p.name} · milestone: ${m.name}`,
        value: JSON.stringify([p.id, null, m.id]),
      })),
  ]);
  return {
    title: item ? 'Edit handoff' : 'Add dependency handoff',
    subtitle:
      'Target work starts no earlier than the day after predecessor completion, plus calendar-day lag. Circular handoffs are rejected.',
    initial: {
      target: item
        ? s.estimates.find((e) => e.projectId === item.projectId && e.teamId === item.teamId)?.id
        : (estimates.find((e) => e.projectId === projectId)?.id ?? ''),
      predecessor: item
        ? JSON.stringify([
            item.predecessorProjectId,
            item.predecessorTeamId,
            item.predecessorMilestoneId,
          ])
        : '',
      lagDays: item?.lagDays ?? 0,
    },
    fields: [
      {
        key: 'target',
        label: 'Team work that must wait',
        type: 'select',
        options: [{ label: 'Choose target work', value: '' }, ...options],
        required: true,
      },
      {
        key: 'predecessor',
        label: 'Wait for',
        type: 'select',
        options: [{ label: 'Choose predecessor', value: '' }, ...predecessorOptions],
        required: true,
      },
      { key: 'lagDays', label: 'Additional calendar-day lag', type: 'number', required: true },
    ],
    save: async (v) =>
      update((d) => {
        const target = d.estimates.find((e) => e.id === v.target);
        if (!target) throw new Error('Choose target work');
        const [predecessorProjectId, predecessorTeamId, predecessorMilestoneId] = JSON.parse(
          v.predecessor,
        );
        const value: Dependency = {
          id: item?.id ?? uid(),
          projectId: target.projectId,
          teamId: target.teamId,
          predecessorProjectId,
          predecessorTeamId,
          predecessorMilestoneId,
          lagDays: Number(v.lagDays),
        };
        d.dependencies = [...(d.dependencies ?? []).filter((x) => x.id !== value.id), value];
      }),
  };
}
export function availabilityForm(
  s: ScenarioInputs,
  update: Update,
  item?: TeamAvailability,
): FormConfig {
  return {
    title: item ? 'Edit team availability' : 'Set monthly team availability',
    subtitle:
      'Replaces the team default for this month. Reserve meetings, maintenance and on-call time here; position exceptions multiply the remaining capacity.',
    initial: item ?? {
      teamId: s.teams[0]?.id ?? '',
      month: (s.assumptions.statusDate ?? s.assumptions.startDate).slice(0, 7),
      availability: (s.teams[0]?.availability ?? 0) * 100,
      note: '',
    },
    fields: [
      {
        key: 'teamId',
        label: 'Team',
        type: 'select',
        required: true,
        options: s.teams.map((t) => ({ label: teamLabel(t), value: t.id })),
      },
      { key: 'month', label: 'Month (YYYY-MM)', required: true },
      { key: 'availability', label: 'Project availability (%)', type: 'number', required: true },
      { key: 'note', label: 'Reason', type: 'textarea' },
    ],
    save: async (v) =>
      update((d) => {
        const value: TeamAvailability = {
          id: item?.id ?? uid(),
          teamId: v.teamId,
          month: v.month,
          availability: Number(v.availability) / 100,
          note: v.note ?? '',
        };
        d.teamAvailability = [
          ...(d.teamAvailability ?? []).filter((x) => x.id !== value.id),
          value,
        ];
      }),
    ...(item ? { initial: { ...item, availability: item.availability * 100 } } : {}),
  };
}
export function exceptionForm(
  s: ScenarioInputs,
  update: Update,
  item?: CapacityException,
): FormConfig {
  return {
    title: item ? 'Edit capacity exception' : 'Add leave or capacity exception',
    subtitle:
      'Delivery capacity only; paid compensation remains unchanged. Position exceptions cannot overlap.',
    initial: item
      ? { ...item, factor: item.factor * 100 }
      : {
          positionId: s.positions[0]?.id ?? '',
          startDate: s.assumptions.statusDate ?? s.assumptions.startDate,
          endDate: s.assumptions.statusDate ?? s.assumptions.startDate,
          factor: 0,
          reason: '',
        },
    fields: [
      {
        key: 'positionId',
        label: 'Position',
        type: 'select',
        required: true,
        options: s.positions.map((p) => ({
          label: `${p.name || p.role} · ${s.teams.find((t) => t.id === p.teamId)!.name}`,
          value: p.id,
        })),
      },
      { key: 'startDate', label: 'First day', type: 'date', required: true },
      { key: 'endDate', label: 'Last day (inclusive)', type: 'date', required: true },
      {
        key: 'factor',
        label: 'Remaining capacity (%)',
        type: 'number',
        required: true,
        hint: '0 for leave; 50 for half of normal project availability.',
      },
      { key: 'reason', label: 'Reason', required: true },
    ],
    save: async (v) =>
      update((d) => {
        const value: CapacityException = {
          id: item?.id ?? uid(),
          positionId: v.positionId,
          startDate: v.startDate,
          endDate: v.endDate,
          factor: Number(v.factor) / 100,
          reason: v.reason,
        };
        d.capacityExceptions = [
          ...(d.capacityExceptions ?? []).filter((x) => x.id !== value.id),
          value,
        ];
      }),
  };
}
