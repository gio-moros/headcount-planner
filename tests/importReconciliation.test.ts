import { it } from 'vitest';
import { strict as assert } from 'node:assert';
import { emptyInputs } from '../src/domain/sample';
import { previewImport, importExpenseSummary, forecastRows } from '../src/domain/transfers';
import { calculateForecast } from '../src/domain/forecast';
import { financialPeriods } from '../src/domain/financialPeriods';

// Independent expected amounts use integer cents, basis points and month interval intersections.
it('reconciles a 100-team mixed CSV forecast with independent cent calculations for 24 months', () => {
  const base = emptyInputs('2027-01-01');
  const teamCount = 100;
  base.teams = Array.from({ length: teamCount }, (_, i) => ({
    id: 'T' + i,
    name: 'Team ' + i,
    color: '#123456',
    description: '',
    archived: false,
    availability: (i % 11) / 10,
  }));
  const year = 2027;
  const date = (day: number) => new Date(Date.UTC(year, 0, day + 1)).toISOString().slice(0, 10);
  const index = (m: number) => (Date.UTC(year, m, 1) - Date.UTC(year, 0, 1)) / 86400000;
  const months = Array.from({ length: 24 }, (_, i) => {
    const first = index(i),
      end = index(i + 1),
      key = date(first).slice(0, 7),
      fx = 7201 + ((i * 977) % 1111);
    base.assumptions.fx[key] = { CAD: fx / 10000 };
    return {
      first,
      end,
      key,
      fx,
      known: 0n,
      heads: 0,
      ftePct: 0,
      people: 0n,
      costs: 0n,
      byCategory: {} as Record<string, bigint>,
    };
  });
  base.assumptions.confirmed = true;
  const positions = [
    'team,role,kind,currency,startDate,endDate,status,fte,annualSalary,bonusPercent,employerPercent,annualBenefits,contractorMode,hourlyRate,paidHoursPerWeek,monthlyFee,recruitingCost,equipmentCost,rampDays',
  ];
  const expenses = ['name,team,category,amount,currency,cadence,startDate,endDate'];
  const byRow: bigint[] = [];
  let expectedLines = 0;
  for (let i = 0; i < 1100; i++) {
    const team = 'T' + (i % 100),
      currency = i % 4 === 0 || i % 4 === 1 ? 'USD' : 'CAD',
      start = ((i * 151) % 810) - 45,
      stop = start + ((i * 23) % 495);
    const contracts = ['employee', 'hourly', 'monthly'] as const;
    const type = i < 800 ? contracts[i % 3]! : i % 2 === 0 ? 'subscription' : 'once';
    const fte = 20 + ((i * 13) % 81),
      salary = 6731557 + i * 17713,
      bonus = 707 + (i % 431),
      employer = 1340 + (i % 813),
      benefits = 40855 + i * 987;
    const monthly = 73321 + i * 451,
      hourly = 5005 + i * 4,
      hours = 11 + (i % 38),
      equipment = 30001 + i * 43,
      recruit = 44568 + i * 25;
    const proposed = i < 800 && i % 19 === 0;

    if (i < 800)
      positions.push(
        [
          team,
          'Role ' + i,
          type === 'employee' ? 'employee' : 'contractor',
          currency,
          date(start),
          date(stop),
          proposed ? 'proposal' : 'planned',
          fte / 100,
          type === 'employee' ? salary / 100 : '',
          type === 'employee' ? bonus / 100 : '',
          type === 'employee' ? employer / 100 : '',
          type === 'employee' ? benefits / 100 : '',
          type === 'monthly' ? 'monthly' : 'hourly',
          type === 'hourly' ? hourly / 100 : '',
          type === 'hourly' ? hours : '',
          type === 'monthly' ? monthly / 100 : '',
          recruit / 100,
          equipment / 100,
          i % 75,
        ].join(','),
      );
    else
      expenses.push(
        [
          'Expense ' + i,
          i % 5 === 0 ? '' : team,
          'Software',
          monthly / 100,
          currency,
          type === 'subscription' ? 'monthly' : 'once',
          date(start),
          date(stop),
        ].join(','),
      );
    let item = 0n;
    for (const m of months) {
      if (proposed) break;
      const first = Math.max(m.first, start),
        end = Math.min(m.end, stop + 1);
      if (first >= end) continue;
      const active = end - first,
        days = m.end - m.first;
      // Convert each monthly charge to USD and round half up once using an exact fraction.
      const add = (category: string, cents: number, weight: number, denominator: number) => {
        if (!weight) return;
        const n = BigInt(cents) * BigInt(weight) * BigInt(currency === 'USD' ? 10000 : m.fx);
        const d = 10000n * BigInt(denominator);
        const line = (n * 2n + d) / (2n * d);
        m.byCategory[category] = (m.byCategory[category] ?? 0n) + line;
        item += line;
        m.known += line;
        expectedLines++;
        if (i < 800) m.people += line;
        else m.costs += line;
      };
      if (i < 800) {
        if (stop >= m.end - 1) {
          m.heads++;
          m.ftePct += fte;
        }
        if (start >= m.first) {
          add('Recruiting', recruit, 1, 1);
          add('Equipment', equipment, 1, 1);
        }
      }
      if (type === 'employee') {
        add('Salary', salary, active * fte, days * 12 * 100);
        add('Bonus', salary, active * fte * bonus, days * 12 * 100 * 10000);
        add('Employer contributions', salary, active * fte * employer, days * 12 * 100 * 10000);
        add('Benefits', benefits, active * fte, days * 12 * 100);
      } else if (type === 'hourly') {
        let workdays = 0;
        for (let j = first; j < end; j++) if ((j + 4) % 7 < 5) workdays++; // 1 Jan 2027 was Friday
        add('Contractors', hourly, hours * workdays, 5);
      } else if (type === 'monthly') add('Contractors', monthly, active, days);
      else if (type === 'subscription') add('Software', monthly, active, days);
      else if (start >= m.first) add('Software', monthly, 1, 1);
    }
    byRow.push(item);
  }

  // Exercise parsing, row-level previews and reports on the same inputs.
  const people = previewImport(positions.join('\n'), 'positions', base);
  assert.deepEqual(people.errors, []);
  const full = previewImport(expenses.join('\n'), 'expenses', people.next!);
  assert.deepEqual(full.errors, []);

  const forecast = calculateForecast(full.next!, { staffing: false });

  const summary = [
    importExpenseSummary(forecast, 'positions', full.next!.positions),
    importExpenseSummary(forecast, 'expenses', full.next!.expenses),
  ];
  const usd = (c: bigint) => Number(c) / 100;
  assert.equal(forecast.costLines.length, expectedLines);
  assert.equal(summary[0]!.known, usd(months.reduce((acc, m) => acc + m.people, 0n)));
  assert.equal(summary[1]!.known, usd(months.reduce((acc, m) => acc + m.costs, 0n)));
  assert.equal(summary[0]!.incomplete + summary[1]!.incomplete, 0);
  assert.deepEqual(
    summary.flatMap((s) => [...s.totals.values()].map((r) => r.known.toNumber())),
    byRow.map(usd),
  );
  const exported = forecastRows(forecast);
  let balance = 0n;
  for (const [index, m] of months.entries()) {
    const result = forecast.monthlyCosts[index]!;
    assert.equal(result.month, m.key);
    assert.equal(result.complete, true);
    assert.equal(result.headcount, m.heads);
    assert.equal(result.fte, m.ftePct / 100);
    assert.deepEqual(
      result.categories,
      Object.fromEntries(Object.entries(m.byCategory).map(([name, cents]) => [name, usd(cents)])),
    );
    balance += m.known;
    assert.equal(result.total, usd(m.known));
    assert.equal(result.cumulative, usd(balance));
    assert.equal(exported[index]!['Known expense USD'], usd(m.known));
    assert.equal(exported[index]!['Cumulative known USD'], usd(balance));
  }
  for (const [period, n] of [
    ['quarter', 3],
    ['year', 12],
  ] as const) {
    const groups = financialPeriods(forecast, period);
    assert.equal(groups.length, 24 / n);
    groups.forEach((g, i) => {
      const included = months.slice(n * i, n * (i + 1));
      const close = included.at(-1)!;
      assert.equal(g.total, usd(included.reduce((sum, m) => sum + m.known, 0n)));
      assert.equal(g.headcount, close.heads);
      assert.equal(g.fte, close.ftePct / 100);
    });
  }
});
