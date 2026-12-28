import { expect, it } from 'vitest';
import {
  calculateForecast,
  LEGACY_ENGINE_VERSION,
  PREVIOUS_ENGINE_VERSION,
} from '../src/domain/forecast';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { positionOnDay } from '../src/domain/positions';
import { validateInputs } from '../src/domain/validation';
import { changeForm } from '../src/ui/forms';

function fixture() {
  const s = emptyInputs('2027-01-01');
  s.assumptions.horizonMonths = 2;
  s.teams = ['a', 'b'].map((id) => ({
    id,
    name: id,
    description: '',
    color: '#123456',
    availability: 0.5,
    archived: false,
  }));
  s.positions = [
    {
      ...newPosition('a', '2027-01-01'),
      id: 'p',
      status: 'current' as const,
      annualSalary: 120000,
      rampDays: 0,
    },
  ];
  return s;
}

it('prorates bonus, employer and benefit changes by service days and accepts explicit zero', () => {
  const s = fixture();
  Object.assign(s.positions[0]!, { bonusPercent: 10, employerPercent: 20, annualBenefits: 1200 });
  s.changes = [
    {
      id: 'change',
      positionId: 'p',
      effectiveDate: '2027-01-16',
      bonusPercent: 0,
      employerPercent: 10,
      annualBenefits: 2400,
    },
  ];
  const f = calculateForecast(s);
  expect(f.monthlyCosts.map((m) => m.total)).toEqual([12119.35, 11200]);
  expect(f.monthlyCosts[0]!.categories).toMatchObject({
    Salary: 10000,
    Bonus: 483.87,
    'Employer contributions': 1483.87,
    Benefits: 151.61,
  });
  expect(s.positions[0]!.bonusPercent).toBe(10);
});

it('applies hourly rate and paid-hour changes without multiplying committed hours by FTE', () => {
  const s = fixture();
  Object.assign(s.positions[0]!, {
    kind: 'contractor',
    hourlyRate: 100,
    paidHoursPerWeek: 20,
    fte: 0.5,
  });
  s.changes = [
    {
      id: 'change',
      positionId: 'p',
      effectiveDate: '2027-01-18',
      hourlyRate: 150,
      paidHoursPerWeek: 30,
    },
  ];
  expect(calculateForecast(s).monthlyCosts.map((m) => m.total)).toEqual([13400, 18000]);
  expect(positionOnDay(s.positions[0]!, '2027-01-17', s).hourlyRate).toBe(100);
  expect(positionOnDay(s.positions[0]!, '2027-01-18', s).hourlyRate).toBe(150);
});

it('prorates fixed fees and assigns effective transfers/currencies without duplicated expense', () => {
  const s = fixture();
  Object.assign(s.positions[0]!, {
    kind: 'contractor',
    contractorMode: 'monthly',
    monthlyFee: 3100,
    fte: 0.25,
  });
  s.changes = [
    {
      id: 'change',
      positionId: 'p',
      effectiveDate: '2027-01-16',
      monthlyFee: 6200,
      teamId: 'b',
      currency: 'CAD',
    },
  ];
  s.assumptions.fx = { '2027-01': { CAD: 0.75 }, '2027-02': { CAD: 0.75 } };
  const f = calculateForecast(s);
  expect(f.monthlyCosts.map((m) => m.total)).toEqual([3900, 4650]);
  expect(
    f.costLines
      .filter((line) => line.month === '2027-01')
      .map((line) => [line.teamId, line.currency, line.usd]),
  ).toEqual([
    ['a', 'USD', 1500],
    ['b', 'CAD', 2400],
  ]);
  expect(f.monthlyCosts[0]).toMatchObject({ headcount: 1, fte: 0.25 });
});

it('switches from hourly to monthly billing on its effective day while preserving prior accrual', () => {
  const s = fixture();
  Object.assign(s.positions[0]!, { kind: 'contractor', hourlyRate: 100, paidHoursPerWeek: 20 });
  s.changes = [
    {
      id: 'change',
      positionId: 'p',
      effectiveDate: '2027-01-16',
      contractorMode: 'monthly',
      monthlyFee: 3100,
    },
  ];
  expect(calculateForecast(s).monthlyCosts.map((m) => m.total)).toEqual([6000, 3100]);
});

it('retains known fees when an unknown rate becomes known, with incomplete status for the missing period', () => {
  const s = fixture();
  Object.assign(s.positions[0]!, {
    kind: 'contractor',
    contractorMode: 'monthly',
    monthlyFee: null,
  });
  s.changes = [{ id: 'change', positionId: 'p', effectiveDate: '2027-01-16', monthlyFee: 3100 }];
  const f = calculateForecast(s);
  expect(f.monthlyCosts[0]).toMatchObject({ total: 1600, complete: false });
  expect(f.monthlyCosts[1]).toMatchObject({ total: 3100, complete: true });
});

it.each([LEGACY_ENGINE_VERSION, PREVIOUS_ENGINE_VERSION])(
  'preserves %s interpretation of fields it did not recognize',
  (version) => {
    const s = fixture();
    Object.assign(s.positions[0]!, {
      kind: 'contractor',
      contractorMode: 'monthly',
      monthlyFee: 3100,
    });
    s.changes = [{ id: 'change', positionId: 'p', effectiveDate: '2027-01-16', monthlyFee: 6200 }];
    const before = JSON.stringify(s);
    expect(calculateForecast(s, { version }).monthlyCosts.map((m) => m.total)).toEqual([
      3100, 3100,
    ]);
    expect(calculateForecast(s).monthlyCosts.map((m) => m.total)).toEqual([4700, 6200]);
    (s.changes[0] as any).monthlyFee = 'historically ignored';
    expect(calculateForecast(s, { version }).monthlyCosts[0]!.total).toBe(3100);
    expect(() => calculateForecast(s)).toThrow('monthlyFee');
    s.changes[0]!.monthlyFee = 6200;
    expect(JSON.stringify(s)).toBe(before);
    expect(calculateForecast(s, { version: '2.1.0' }).monthlyCosts.map((m) => m.total)).toEqual([
      4700, 6200,
    ]);
  },
);

it.each([
  { hourlyRate: -1 },
  { paidHoursPerWeek: 169 },
  { employerPercent: 1001 },
  { contractorMode: 'weekly' },
  { monthlyFee: '5000' },
])('rejects invalid effective terms %j', (terms) => {
  const s = fixture();
  s.changes = [{ id: 'change', positionId: 'p', effectiveDate: '2027-02-01', ...terms } as any];
  expect(validateInputs(s).length).toBeGreaterThan(0);
});

it('saves only visible billing terms from the form and uses the billing mode effective at the selected date', async () => {
  const s = fixture();
  Object.assign(s.positions[0]!, { kind: 'contractor', hourlyRate: 100 });
  s.changes = [
    {
      id: 'prior',
      positionId: 'p',
      effectiveDate: '2027-01-16',
      contractorMode: 'monthly',
      monthlyFee: 3100,
    },
  ];
  const form = changeForm(
    s,
    async (mutate) => {
      mutate(s);
    },
    s.positions[0]!,
  );
  expect(form.fields.find((f) => f.key === 'annualSalary')!.hide!(form.initial)).toBe(true);
  expect(form.fields.find((f) => f.key === 'monthlyFee')!.hide!(form.initial)).toBe(false);
  await form.save({ ...form.initial, monthlyFee: '0', hourlyRate: '999', annualSalary: '999999' });
  expect(s.changes.at(-1)).toMatchObject({ monthlyFee: 0, effectiveDate: '2027-02-01' });
  expect(s.changes.at(-1)).not.toHaveProperty('hourlyRate');
  expect(s.changes.at(-1)).not.toHaveProperty('annualSalary');
  expect(calculateForecast(s).monthlyCosts[1]!.total).toBe(0);
});

it('retains existing terms for blank employee change fields and rejects an empty change', async () => {
  const s = fixture();
  const form = changeForm(
    s,
    async (mutate) => {
      mutate(s);
    },
    s.positions[0]!,
  );
  await expect(form.save(form.initial)).rejects.toThrow('at least one change');
  await form.save({ ...form.initial, employerPercent: '20' });
  expect(s.changes[0]).toMatchObject({ employerPercent: 20 });
  expect(s.changes[0]).not.toHaveProperty('annualSalary');
  expect(calculateForecast(s).monthlyCosts.map((m) => m.total)).toEqual([10000, 12000]);
});
