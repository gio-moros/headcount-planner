import { expect, it } from 'vitest';
import { calculateForecast } from '../src/domain/forecast';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { projectEconomics } from '../src/domain/planning';

function fixture(start = '2027-01-01') {
  const inputs = emptyInputs(start);
  Object.assign(inputs.assumptions, {
    horizonMonths: 1,
    hiringLeadDays: 0,
    rampDays: 0,
    confirmed: true,
  });
  inputs.teams = [
    { id: 't', name: 'Core', description: '', color: '#112233', availability: 1, archived: false },
  ];
  inputs.positions = [
    { ...newPosition('t', start), id: 'p', annualSalary: 120000.06, rampDays: 0 },
  ];
  return inputs;
}

it.each(['2027-01-01', '2027-02-01', '2028-02-01', '2027-04-01'])(
  'rounds each monthly accrual once, including half-cent ties in %s',
  (start) => {
    const s = fixture(start);
    Object.assign(s.positions[0]!, {
      annualBenefits: 1200.06,
      bonusPercent: 100,
      employerPercent: 100,
    });
    const f = calculateForecast(s);
    expect(f.monthlyCosts[0]!.categories).toEqual({
      Salary: 10000.01,
      Bonus: 10000.01,
      'Employer contributions': 10000.01,
      Benefits: 100.01,
    });
    expect(f.monthlyCosts[0]!.total).toBe(30100.04);
  },
);
it('converts before rounding and distinguishes just below and above a half cent', () => {
  const s = fixture();
  s.positions[0]!.currency = 'CAD';
  s.assumptions.fx = { '2027-01': { CAD: 0.5 } };
  for (const [annual, expected] of [
    [120000.06, 5000],
    [120000.119999, 5000],
    [120000.12, 5000.01],
    [120000.120001, 5000.01],
  ] as const) {
    s.positions[0]!.annualSalary = annual;
    expect(calculateForecast(s).monthlyCosts[0]!.total).toBe(expected);
  }
});
it('applies the same currency boundary to monthly fees, recurring expenses and one-time charges', () => {
  const s = fixture();
  s.assumptions.fx = { '2027-01': { CAD: 0.5 } };
  Object.assign(s.positions[0]!, {
    kind: 'contractor',
    contractorMode: 'monthly',
    monthlyFee: 10000.01,
    currency: 'CAD',
    equipmentCost: 1.01,
    recruitingCost: 3.01,
  });
  s.expenses = [
    {
      id: 'tools',
      teamId: null,
      name: 'Tools',
      category: 'Software',
      cadence: 'monthly',
      amount: 10000.01,
      currency: 'CAD',
      startDate: '2027-01-01',
      endDate: null,
    },
  ];
  expect(calculateForecast(s).monthlyCosts[0]!.categories).toEqual({
    Contractors: 5000.01,
    Equipment: 0.51,
    Recruiting: 1.51,
    Software: 5000.01,
  });
});
it('retains the historical monthly rounding result and recognizes effective terms on 2.1.0', () => {
  const s = fixture();
  s.changes = [{ id: 'bonus', positionId: 'p', effectiveDate: '2027-01-01', bonusPercent: 100 }];
  expect(calculateForecast(s, { version: '2.1.0' }).monthlyCosts[0]!.categories).toEqual({
    Salary: 10000,
    Bonus: 10000,
  });
  expect(calculateForecast(s).monthlyCosts[0]!.categories).toEqual({
    Salary: 10000.01,
    Bonus: 10000.01,
  });
});
function gapFixture(effort: number) {
  const s = fixture();
  s.positions = [];
  s.projects = [
    {
      id: 'work',
      name: 'Ship',
      description: '',
      startDate: '2027-01-04',
      deadline: '2027-01-08',
      priority: 1,
      archived: false,
      budgetUSD: 10000,
    },
  ];
  s.estimates = [{ id: 'e', teamId: 't', projectId: 'work', size: 'custom', personWeeks: effort }];
  return s;
}
it.each([
  [0.1, 0.1],
  [0.3, 0.3],
  [0.7, 0.7],
  [1.1, 1.1],
  [1.10001, 1.2],
  [2.1, 2.1],
  [10.2, 10.2],
  [1024, 1024],
  [1024.1, null],
] as const)(
  'recommends the smallest feasible tenth for %s person-weeks in one working week',
  (effort, required) => {
    const s = gapFixture(effort);
    const gap = calculateForecast(s).staffingGaps[0]!;
    expect(gap.additionalFte).toBe(required);
    expect(gap.roundedHires).toBe(required === null ? null : Math.ceil(required));
  },
);
it('retains the original staffing interpretation for existing reviews', () => {
  expect(
    calculateForecast(gapFixture(0.1), { version: '2.1.0' }).staffingGaps[0]!.additionalFte,
  ).toBe(0.2);
});
it('withholds remaining budget until all allocated labor and direct charges are priced', () => {
  const s = gapFixture(1);
  s.positions = [{ ...newPosition('t', '2027-01-01'), rampDays: 0 }];
  s.expenses = [
    {
      id: 'tools',
      teamId: null,
      projectId: 'work',
      name: 'Tools',
      category: 'Software',
      cadence: 'once',
      amount: 900,
      currency: 'USD',
      startDate: '2027-01-01',
      endDate: null,
    },
  ];
  expect(projectEconomics(s, calculateForecast(s))[0]).toMatchObject({
    cost: 900,
    complete: false,
    variance: null,
  });
  s.positions[0]!.annualSalary = 0;
  expect(projectEconomics(s, calculateForecast(s))[0]).toMatchObject({
    cost: 900,
    complete: true,
    variance: 9100,
  });
  s.expenses[0]!.currency = 'CAD';
  expect(projectEconomics(s, calculateForecast(s))[0]).toMatchObject({
    cost: 0,
    complete: false,
    variance: null,
  });
});
