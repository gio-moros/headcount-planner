import { describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { calculateForecast } from '../src/domain/forecast';
import { financialPeriods } from '../src/domain/financialPeriods';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { attributeCosts } from '../src/domain/planning';

const sum = (values: number[]) =>
  values.reduce((n, value) => n.add(value), new Decimal(0)).toNumber();
function fixture() {
  const s = emptyInputs('2028-01-01');
  s.assumptions.horizonMonths = 12;
  s.teams = ['a', 'b'].map((id) => ({
    id,
    name: id,
    description: '',
    color: '#123456',
    archived: false,
    availability: 0.5,
  }));
  s.positions = [
    {
      ...newPosition('a', '2028-01-01'),
      id: 'person',
      status: 'current',
      annualSalary: 120000,
      employerPercent: 20,
      rampDays: 0,
    },
  ];
  return s;
}
describe('financial reporting and reconciliation', () => {
  it('matches the exported closing FTE exactly across fractional positions on distinct teams', () => {
    const s = fixture();
    s.positions[0]!.fte = 0.1;
    s.positions.push({ ...s.positions[0]!, id: 'second', teamId: 'b', fte: 0.2 });
    const forecast = calculateForecast(s);
    for (const period of ['month', 'quarter', 'year']) {
      const closing = financialPeriods(forecast, period).at(-1)!;
      expect(closing.fte).toBe(0.3);
      expect(closing.fte).toBe(forecast.monthlyCosts.at(-1)!.fte);
      expect(closing.headcount).toBe(2);
      expect(financialPeriods(forecast, period, 'shared').at(-1)!.fte).toBe(0);
    }
  });
  it('sums expense flows but uses the closing headcount and FTE for quarters and years', () => {
    const s = fixture();
    s.positions[0]!.endDate = '2028-01-31';
    const forecast = calculateForecast(s);
    expect(financialPeriods(forecast, 'month')[0]).toMatchObject({
      total: 12000,
      headcount: 1,
      fte: 1,
    });
    expect(financialPeriods(forecast, 'quarter')[0]).toMatchObject({
      total: 12000,
      headcount: 0,
      fte: 0,
    });
    expect(financialPeriods(forecast, 'year')[0]).toMatchObject({
      total: 12000,
      headcount: 0,
      fte: 0,
    });
  });
  it('prorates a leap-month transfer, FTE, salary and currency change using calendar days', () => {
    const s = fixture();
    s.assumptions.startDate = '2028-02-01';
    s.assumptions.horizonMonths = 1;
    s.positions[0]!.fte = 0.5;
    s.positions[0]!.bonusPercent = 10;
    s.positions[0]!.annualBenefits = 1200;
    s.changes = [
      {
        id: 'change',
        positionId: 'person',
        effectiveDate: '2028-02-11',
        teamId: 'b',
        annualSalary: 144000,
        fte: 1,
        currency: 'CAD',
      },
    ];
    s.assumptions.fx = { '2028-02': { CAD: 0.75 } };
    const forecast = calculateForecast(s);
    // Ten days on the old contract and nineteen on the new one; round each cost line once.
    const accrue = (monthly: number, days: number, rate: number) =>
      new Decimal(monthly).mul(days).div(29).mul(rate).toDecimalPlaces(2).toNumber();
    const a = sum([5000, 500, 1000, 50].map((monthly) => accrue(monthly, 10, 1)));
    const b = sum([12000, 1200, 2400, 100].map((monthly) => accrue(monthly, 19, 0.75)));
    expect(financialPeriods(forecast, 'month', 'a')[0]).toMatchObject({
      total: a,
      headcount: 0,
      fte: 0,
    });
    expect(financialPeriods(forecast, 'month', 'b')[0]).toMatchObject({
      total: b,
      headcount: 1,
      fte: 1,
    });
    expect(forecast.monthlyCosts[0]!.total).toBe(sum([a, b]));
  });
  it('propagates missing costs into quarters and annual totals while retaining known costs', () => {
    const s = fixture();
    s.positions[0]!.currency = 'CAD';
    s.assumptions.fx = { '2028-01': { CAD: 0.75 } };
    const forecast = calculateForecast(s);
    expect(financialPeriods(forecast, 'year')[0]).toMatchObject({ total: 9000, complete: false });
    expect(financialPeriods(forecast, 'quarter')[0]).toMatchObject({
      total: 9000,
      complete: false,
    });
    expect(financialPeriods(forecast, 'month')[0]!.complete).toBe(true);
    expect(financialPeriods(forecast, 'month')[1]!.complete).toBe(false);
  });
  it('retains known salary accrual after an unknown opening portion of the month', () => {
    const s = fixture();
    s.assumptions.horizonMonths = 3;
    s.positions[0]!.annualSalary = null;
    s.changes = [
      { id: 'known', positionId: 'person', effectiveDate: '2028-01-16', annualSalary: 120000 },
    ];
    const forecast = calculateForecast(s);
    const known = sum(
      [10000, 2000].map((monthly) =>
        new Decimal(monthly).mul(16).div(31).toDecimalPlaces(2).toNumber(),
      ),
    );
    expect(forecast.monthlyCosts[0]).toMatchObject({ total: known, complete: false });
    expect(financialPeriods(forecast, 'quarter')[0]).toMatchObject({
      total: sum([known, 24000]),
      complete: false,
    });
    expect(sum(attributeCosts(s, forecast).map((line) => line.usd))).toBe(sum([known, 24000]));
  });
  it.each(Array.from({ length: 16 }, (_, index) => index + 1))(
    'reconciles categories, teams, shared expenses and periods for deterministic case %i',
    (seed) => {
      const s = fixture();
      s.positions[0]!.annualSalary = 93000 + seed * 137.13;
      s.positions[0]!.fte = ((seed % 4) + 1) / 4;
      s.positions[0]!.bonusPercent = seed / 2;
      s.positions[0]!.annualBenefits = 1100.17;
      s.positions.push({
        ...s.positions[0]!,
        id: 'second',
        teamId: 'b',
        currency: 'CAD',
        annualSalary: 123456.78,
      });
      s.assumptions.fx = Object.fromEntries(
        Array.from({ length: 12 }, (_, month) => [
          `2028-${String(month + 1).padStart(2, '0')}`,
          { CAD: 0.7 + month / 1000 },
        ]),
      );
      s.expenses = [
        {
          id: 'person',
          name: 'Shared tools',
          teamId: null,
          category: 'Software',
          amount: 150.31 + seed,
          currency: 'USD',
          cadence: 'monthly',
          startDate: '2028-01-01',
          endDate: null,
        },
      ];
      const forecast = calculateForecast(s);
      const monthly = financialPeriods(forecast);
      const quarterly = financialPeriods(forecast, 'quarter');
      const annual = financialPeriods(forecast, 'year');
      const expected = sum(forecast.costLines.map((line) => line.usd ?? 0));
      expect(sum(monthly.map((row) => row.total))).toBe(expected);
      expect(sum(quarterly.map((row) => row.total))).toBe(expected);
      expect(annual[0]!.total).toBe(expected);
      expect(annual[0]!.cumulative).toBe(expected);
      expect(
        sum(['a', 'b', 'shared'].map((team) => financialPeriods(forecast, 'year', team)[0]!.total)),
      ).toBe(expected);
      for (const row of monthly) expect(sum(Object.values(row.categories))).toBe(row.total);
      const attributed = attributeCosts(s, forecast);
      expect(sum(attributed.map((line) => line.usd))).toBe(expected);
      s.teams.forEach((team) => {
        team.availability = 0;
      });
      s.positions.forEach((position) => {
        position.rampDays = 730;
      });
      expect(calculateForecast(s).monthlyCosts.map((row) => row.total)).toEqual(
        monthly.map((row) => row.total),
      );
    },
  );
});
