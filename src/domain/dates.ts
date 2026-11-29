import type { Day } from './types';
export const toDate = (day: Day) => new Date(`${day}T00:00:00Z`);
export const dayString = (date: Date): Day => date.toISOString().slice(0, 10);
export function addDays(day: Day, count: number): Day {
  const d = toDate(day);
  d.setUTCDate(d.getUTCDate() + count);
  return dayString(d);
}
export function addMonths(day: Day, count: number): Day {
  const d = toDate(day);
  const original = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + count);
  d.setUTCDate(
    Math.min(original, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()),
  );
  return dayString(d);
}
export const monthOf = (day: Day) => day.slice(0, 7);
export const monthStart = (day: Day) => `${monthOf(day)}-01`;
export const daysInMonth = (day: Day) =>
  new Date(Date.UTC(toDate(day).getUTCFullYear(), toDate(day).getUTCMonth() + 1, 0)).getUTCDate();
export const isWorkingDay = (day: Day) => ![0, 6].includes(toDate(day).getUTCDay());
export const daysBetween = (a: Day, b: Day) =>
  Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000);
export function* eachDay(start: Day, endExclusive: Day) {
  for (let d = start; d < endExclusive; d = addDays(d, 1)) yield d;
}
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const monthsFor = (start: Day, count: number) =>
  Array.from({ length: count }, (_, i) => monthOf(addMonths(monthStart(start), i)));
