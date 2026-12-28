import { emptyInputs } from '../domain/sample';
import { SIZES, type Assumptions } from '../domain/types';
import { assertInputs } from '../domain/validation';
import type { FormConfig } from './primitives';

type Setup =
  | { mode: 'workspace'; save: (assumptions: Assumptions) => Promise<void> }
  | { mode: 'plan'; save: (name: string, assumptions: Assumptions) => Promise<void> }
  | { mode: 'edit'; current: Assumptions; save: (assumptions: Assumptions) => Promise<void> };

export function planningAssumptionsForm(setup: Setup): FormConfig {
  const a = setup.mode === 'edit' ? setup.current : emptyInputs().assumptions;
  const isNew = setup.mode !== 'edit';
  return {
    title:
      setup.mode === 'workspace'
        ? 'Review baseline assumptions'
        : setup.mode === 'plan'
          ? 'Create a blank plan'
          : 'Planning assumptions',
    subtitle: isNew
      ? 'Start with empty teams, projects and costs. Enter your own compensation and monthly exchange rates as you add people and expenses.'
      : 'These assumptions belong to this scenario. Existing stored effort and position ramp-up values do not change.',
    initial: { ...a, ...a.sizing, ...(setup.mode === 'plan' ? { name: 'New plan' } : {}) },
    fields: [
      ...(setup.mode === 'plan' ? [{ key: 'name', label: 'Scenario name', required: true }] : []),
      {
        key: 'startDate',
        label: 'Forecast start date',
        type: 'date',
        required: true,
        hint: 'First day of a month (YYYY-MM-01).',
      },
      {
        key: 'statusDate',
        label: 'Review date (optional)',
        type: 'date',
        hint: 'Remaining work starts on this date. Leave blank to use forecast start. Must not precede existing estimate check-ins.',
      },
      {
        key: 'horizonMonths',
        label: 'Forecast horizon (months)',
        type: 'number',
        required: true,
        hint: '1–60 months.',
      },
      {
        key: 'hiringLeadDays',
        label: 'Hiring lead time (calendar days)',
        section: 'Hiring',
        hint: 'Time before a recommended hire can start. Existing position dates stay fixed.',
        type: 'number',
        required: true,
      },
      {
        key: 'rampDays',
        label: 'Default new-hire ramp-up (calendar days)',
        hint: 'Delivery capacity increases linearly during ramp-up. Pay starts on the hire date.',
        type: 'number',
        required: true,
      },
      ...SIZES.map((size) => ({
        key: size,
        label: `${size} person-weeks`,
        type: 'number' as const,
        required: true,
        section: size === 'XS' ? 'Sizing defaults' : undefined,
      })),
      {
        key: 'confirmed',
        section: 'Review before using the forecast',
        label: 'I have reviewed capacity, compensation, hiring timing, and exchange rates',
        type: 'checkbox',
        required: isNew,
        hint: 'Capacity uses weekdays, FTE and team availability. Employee costs accrue by active calendar days at contracted FTE, plus the benefits, bonus and employer costs you enter. Supply monthly USD rates for other currencies. Missing base pay or exchange rates leave costs incomplete.',
      },
    ],
    submitLabel:
      setup.mode === 'workspace'
        ? 'Confirm and create workspace'
        : setup.mode === 'plan'
          ? 'Create blank plan'
          : undefined,
    save: async (v) => {
      const assumptions: Assumptions = {
        ...a,
        startDate: v.startDate,
        statusDate: v.statusDate || undefined,
        horizonMonths: Number(v.horizonMonths),
        hiringLeadDays: Number(v.hiringLeadDays),
        rampDays: Number(v.rampDays),
        sizing: Object.fromEntries(
          SIZES.map((size) => [size, Number(v[size])]),
        ) as Assumptions['sizing'],
        confirmed: v.confirmed === true,
      };
      if (isNew) assertInputs({ ...emptyInputs(), assumptions });
      if (setup.mode === 'plan') await setup.save(v.name.trim(), assumptions);
      else await setup.save(assumptions);
    },
  };
}
