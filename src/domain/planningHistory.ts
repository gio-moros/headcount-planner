import type { ScenarioInputs } from './types';
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(value);
};
export function assertPlanningHistory(before: ScenarioInputs, after: ScenarioInputs) {
  for (const key of ['baselines', 'progressUpdates'] as const) {
    const old = before[key] ?? [];
    const next = after[key] ?? [];
    if (
      old.length > next.length ||
      old.some((row, index) => canonical(row) !== canonical(next[index]))
    )
      throw new Error(
        `${key === 'baselines' ? 'Captured baselines' : 'Progress history'} are immutable. Add a new record instead.`,
      );
  }
}
