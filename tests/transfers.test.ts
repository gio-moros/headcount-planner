import { expect, it } from 'vitest';
import { csvString, download, previewImport, templates } from '../src/domain/transfers';
import { emptyInputs, sampleInputs } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';

function importInputs() {
  const inputs = emptyInputs('2027-01-01');
  inputs.assumptions.horizonMonths = 2;
  inputs.assumptions.rampDays = 15;
  inputs.teams = [
    { id: 'api', name: 'API', description: '', color: '#123456', availability: 1, archived: false },
  ];
  return inputs;
}
it('validates all import rows before applying any and does not mutate inputs', () => {
  const s = sampleInputs('2027-01-01');
  const count = s.positions.length;
  const preview = previewImport(
    'team,role,currency,startDate,annualSalary\nPlatform,Engineer,USD,2027-01-01,120000\nMissing,Engineer,USD,2027-01-01,120000',
    'positions',
    s,
  );
  expect(preview.next).toBeUndefined();
  expect(preview.errors[0]).toContain('Row 3');
  expect(s.positions).toHaveLength(count);
});
it('preserves unknown salary as missing and imports values', () => {
  const s = sampleInputs('2027-01-01');
  const p = previewImport(
    'team,role,currency,startDate,annualSalary,fte\nPlatform,Engineer,USD,2027-01-01,,0.5',
    'positions',
    s,
  );
  expect(p.errors).toEqual([]);
  expect(p.next!.positions.at(-1)).toMatchObject({ annualSalary: null, fte: 0.5 });
});
it('rejects duplicate project/team estimates and invalid currency', () => {
  const s = sampleInputs('2027-01-01');
  expect(
    previewImport(
      'project,team,personWeeks\nCore platform modernization,Platform,8',
      'estimates',
      s,
    ).errors.join(''),
  ).toContain('Only one estimate');
  expect(
    previewImport('team,role,currency,startDate\nPlatform,Engineer,usd,2027-01-01', 'positions', s)
      .errors.length,
  ).toBeGreaterThan(0);
});
it('escapes spreadsheet formula injection in CSV', () => {
  expect(csvString([{ name: '=HYPERLINK("https://example.test")', value: 12 }])).toContain(
    "'=HYPERLINK",
  );
});
it('rejects a missing expense amount without treating it as zero or applying valid rows', () => {
  const s = importInputs();
  const preview = previewImport(
    'name,category,amount,currency,cadence,startDate\nSeat,Software,55,USD,monthly,2027-01-01\nLicense,Software,,USD,monthly,2027-01-01',
    'expenses',
    s,
  );
  expect(preview.errors).toEqual(['Row 3: amount is required']);
  expect(preview.next).toBeUndefined();
  expect(s.expenses).toEqual([]);
});
it('explains the web-only download requirement outside a browser', () => {
  expect(() => download('name,amount', 'forecast.csv', 'text/csv')).toThrow('web app');
});
it('reports a malformed CSV row before any positions are imported', () => {
  const inputs = importInputs();
  const preview = previewImport(
    'team,role,currency,startDate\nAPI,Engineer,USD,2027-01-01\nAPI,Analyst,USD',
    'positions',
    inputs,
  );
  expect(preview.errors).toContainEqual(expect.stringMatching(/^Row 3: Too few fields/));
  expect(preview.next).toBeUndefined();
  expect(inputs.positions).toEqual([]);
});

it('imports employee compensation and accrues every entered cost without changing source inputs', () => {
  const inputs = importInputs();
  const source = structuredClone(inputs);
  const preview = previewImport(
    'team,role,currency,startDate,annualSalary,fte,bonusPercent,employerPercent,annualBenefits,recruitingCost,equipmentCost,rampDays\nAPI,Engineer,USD,2027-01-01,120000,0.5,10,20,1200,3000,1000,0',
    'positions',
    inputs,
  );
  expect(preview.errors).toEqual([]);
  const forecast = calculateForecast(preview.next!);
  expect(forecast.monthlyCosts.map((m) => m.total)).toEqual([10550, 6550]);
  expect(forecast.monthlyCosts[0]).toMatchObject({ headcount: 1, fte: 0.5, complete: true });
  expect(inputs).toEqual(source);
});

it('imports hourly and fixed-fee contractors using their paid terms independently from FTE', () => {
  const inputs = importInputs();
  const preview = previewImport(
    'team,role,kind,currency,startDate,fte,contractorMode,hourlyRate,paidHoursPerWeek,monthlyFee\nAPI,Hourly,contractor,USD,2027-01-01,0.5,hourly,100,20,\nAPI,Monthly,contractor,USD,2027-01-16,0.25,monthly,,,3100',
    'positions',
    inputs,
  );
  expect(preview.errors).toEqual([]);
  expect(preview.next!.positions.map((p) => p.kind)).toEqual(['contractor', 'contractor']);
  expect(calculateForecast(preview.next!).monthlyCosts.map((m) => m.total)).toEqual([10000, 11100]);
});

it('keeps unknown contractor rates incomplete and explicit zero rates complete', () => {
  const inputs = importInputs();
  for (const [rate, complete] of [
    ['', false],
    ['0', true],
  ] as const) {
    const preview = previewImport(
      `team,role,kind,currency,startDate,contractorMode,monthlyFee\nAPI,Contractor,contractor,USD,2027-01-01,monthly,${rate}`,
      'positions',
      inputs,
    );
    expect(preview.errors).toEqual([]);
    expect(preview.next!.positions[0]!.monthlyFee).toBe(rate ? 0 : null);
    expect(calculateForecast(preview.next!).monthlyCosts[0]!.complete).toBe(complete);
  }
});

it('uses the scenario ramp-up default when the CSV omits it and respects explicit zero', () => {
  const inputs = importInputs();
  const preview = previewImport(
    'team,role,currency,startDate,rampDays\nAPI,Default,USD,2027-01-01,\nAPI,Ready,USD,2027-01-01,0',
    'positions',
    inputs,
  );
  expect(preview.errors).toEqual([]);
  expect(preview.next!.positions.map((p) => p.rampDays)).toEqual([15, 0]);
});

it.each(['positions', 'estimates', 'expenses'] as const)(
  'rejects unsupported or duplicate %s headers before accepting an import',
  (kind) => {
    const inputs = importInputs();
    const header = templates[kind].trim();
    const first = header.split(',')[0]!;
    for (const [extra, error] of [
      ['employerPrecent', 'Unsupported column'],
      [first, 'Duplicate column'],
    ]) {
      const preview = previewImport(`${header},${extra}\n${header},value`, kind, inputs);
      expect(preview.next).toBeUndefined();
      expect(preview.errors.join(' ')).toContain(`${error}: ${extra}`);
    }
  },
);

it.each([
  ['kind', 'consultant'],
  ['contractorMode', 'weekly'],
  ['employerPercent', '-1'],
  ['hourlyRate', 'unknown'],
  ['paidHoursPerWeek', '169'],
  ['rampDays', '1.5'],
])('rejects invalid %s instead of falling back to a silent default', (column, value) => {
  const preview = previewImport(
    `team,role,currency,startDate,${column}\nAPI,Engineer,USD,2027-01-01,${value}`,
    'positions',
    importInputs(),
  );
  expect(preview.next).toBeUndefined();
  expect(preview.errors.join(' ')).toContain(column);
});
