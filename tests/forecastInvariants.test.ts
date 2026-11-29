import { describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { calculateForecast } from '../src/domain/forecast';
import { createPositionResolver, positionOnDay } from '../src/domain/positions';
import { createCapacityCalendar, availabilityOn, capacityFactorOn } from '../src/domain/scheduling';
import { attributeCosts } from '../src/domain/planning';
import { financialPeriods } from '../src/domain/financialPeriods';
import { validateInputs } from '../src/domain/validation';
import { benchmarkFixture } from '../scripts/benchmark-fixture';

const sum = (values: number[]) =>
  values.reduce((total, value) => total.add(value), new Decimal(0)).toNumber();

describe('forecast audit invariants', () => {
  it('resolves indexed terms and calendars on boundaries and out-of-order dates without mutating inputs', () => {
    const s = benchmarkFixture({ teams: 3, complex: true });
    s.changes.reverse();
    const original = structuredClone(s);
    const positionAt = createPositionResolver(s);
    const calendar = createCapacityCalendar(s);
    for (const day of [
      '2028-12-31',
      '2027-01-01',
      '2027-04-01',
      '2027-03-31',
      '2027-02-03',
      '2028-02-29',
    ]) {
      for (const position of s.positions) {
        expect(positionAt(position, day)).toEqual(positionOnDay(position, day, s));
        expect(calendar.factor(position.id, day)).toBe(capacityFactorOn(s, position.id, day));
      }
      for (const team of s.teams)
        expect(calendar.availability(team.id, day)).toBe(availabilityOn(s, team.id, day));
    }
    expect(s).toEqual(original);
  });

  it.each(Array.from({ length: 12 }, (_, seed) => seed))(
    'reconciles money, workforce and shared capacity for scenario %i',
    (seed) => {
      const s = benchmarkFixture({ teams: 3, complex: true });
      s.positions.forEach((position, index) => {
        position.fte = [0.25, 0.5, 0.8, 1][(index + seed) % 4]!;
        position.startDate = index % 3 ? '2026-01-01' : '2027-01-17';
        position.annualSalary = (index + seed) % 7 === 0 ? null : 90000 + seed * 321 + index * 997;
        position.currency = index % 2 ? 'CAD' : 'USD';
        position.status = index === seed ? 'proposal' : 'current';
        position.rampDays = index % 3 ? 0 : 30;
      });
      s.assumptions.fx = Object.fromEntries(
        Array.from({ length: 24 }, (_, index) => [
          `${2027 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`,
          index === seed ? ({} as Record<string, number>) : { CAD: 0.73 },
        ]),
      );
      s.expenses = [
        {
          id: 'shared',
          name: 'Shared software',
          teamId: null,
          category: 'Software',
          amount: 123.45,
          currency: 'USD',
          cadence: 'monthly',
          startDate: '2027-01-01',
          endDate: null,
        },
      ];
      expect(validateInputs(s)).toEqual([]);
      const original = structuredClone(s);
      const f = calculateForecast(s, { staffing: false });
      const attributed = attributeCosts(s, f);
      let cumulative = 0;
      for (const month of f.monthlyCosts) {
        const lines = f.costLines.filter((line) => line.month === month.month);
        const capacity = f.capacity.filter((row) => row.month === month.month);
        expect(month.total).toBe(sum(lines.map((line) => line.usd ?? 0)));
        expect(month.total).toBe(sum(Object.values(month.categories)));
        expect(month.total).toBe(
          sum(attributed.filter((line) => line.month === month.month).map((line) => line.usd)),
        );
        expect(month.complete).toBe(lines.every((line) => line.usd !== null));
        expect(month.headcount).toBe(sum(capacity.map((row) => row.headcount)));
        expect(month.fte).toBeCloseTo(sum(capacity.map((row) => row.fte)), 4);
        cumulative = sum([cumulative, month.total]);
        expect(month.cumulative).toBe(cumulative);
      }
      for (const row of f.resourceCapacity) {
        const used = f.resourceUsage.filter(
          (usage) =>
            usage.month === row.month &&
            usage.positionId === row.positionId &&
            usage.teamId === row.teamId,
        );
        expect(sum(used.map((usage) => usage.personWeeks))).toBeLessThanOrEqual(
          row.personWeeks + 0.001,
        );
      }
      for (const period of ['quarter', 'year']) {
        const rows = financialPeriods(f, period);
        expect(sum(rows.map((row) => row.total))).toBe(cumulative);
        expect(rows.at(-1)!.headcount).toBe(f.monthlyCosts.at(-1)!.headcount);
        expect(rows.at(-1)!.fte).toBeCloseTo(f.monthlyCosts.at(-1)!.fte, 4);
      }
      expect(f.capacity.every((row) => row.usedPersonWeeks <= row.personWeeks + 0.001)).toBe(true);
      expect(s).toEqual(original);
    },
  );
});
