import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import Decimal from 'decimal.js';
import Excel from 'exceljs';
import { calculateForecast } from '../src/domain/forecast';
import { buildForecastWorkbook } from '../src/domain/transfers';
import { COST_CATEGORIES } from '../src/domain/types';
import { benchmarkFixture } from './benchmark-fixture';

// Run under the supported Node runtime, independently of Metro and the Vitest module loader.
async function verifyWorkbook() {
  const teams = Number(process.argv.find((arg) => arg.startsWith('--teams='))?.split('=')[1] ?? 36);
  assert(Number.isInteger(teams) && teams >= 3 && teams <= 100, 'Use --teams=3..100');
  const inputs = benchmarkFixture({ teams, complex: true });
  inputs.expenses.push({
    id: 'shared',
    name: 'Shared tools',
    amount: 300.07,
    currency: 'USD',
    category: 'Software',
    teamId: null,
    cadence: 'monthly',
    startDate: inputs.assumptions.startDate,
    endDate: null,
  });
  const forecast = calculateForecast(inputs);
  const start = performance.now();
  const buffer = await buildForecastWorkbook(
    {
      id: 'check',
      workspaceId: 'synthetic',
      name: 'Synthetic portfolio',
      revision: 1,
      kind: 'plan',
      createdAt: '',
      updatedAt: '',
      inputs,
    },
    forecast,
  );
  const generated = performance.now();
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(buffer.slice().buffer);
  assert.equal(workbook.getWorksheet('Cost detail')!.rowCount, forecast.costLines.length + 1);
  let periods = 0;
  for (const [title, count] of [
    ['Monthly', 1],
    ['Quarterly', 3],
    ['Annual', 12],
  ] as const) {
    const group = workbook.getWorksheet(title + ' forecast')!;
    const teamsSheet = workbook.getWorksheet(title + ' by team')!;
    const organizationHeaders = group.getRow(1).values as string[];
    const teamHeaders = teamsSheet.getRow(1).values as string[];
    const periodCount = forecast.monthlyCosts.length / count;
    assert.equal(group.rowCount, periodCount + 1);
    assert.equal(teamsSheet.rowCount, periodCount * (teams + 1) + 1);
    for (let i = 0; i < periodCount; i++) {
      const expected = forecast.monthlyCosts.slice(i * count, (i + 1) * count);
      const closing = expected.at(-1)!;
      const row = group.getRow(i + 2);
      const value = (name: string) => row.getCell(organizationHeaders.indexOf(name)).value;
      const entries = Array.from({ length: teams + 1 }, (_, scope) =>
        teamsSheet.getRow(2 + i + scope * periodCount),
      );
      const shared = entries.filter(
        (entry) => entry.getCell(teamHeaders.indexOf('Scope')).value === 'Shared costs',
      );
      assert.equal(shared.length, 1);
      assert.equal(
        shared[0]!.getCell(teamHeaders.indexOf('Software')).value,
        new Decimal('300.07').mul(count).toNumber(),
      );
      assert.equal(value('Month-end headcount'), closing.headcount);
      assert.equal(value('Month-end FTE'), closing.fte);
      assert.equal(value('Last covered month'), closing.month);
      assert.equal(value('Complete'), 'Yes');
      assert.equal(value('Cumulative known USD'), closing.cumulative);
      assert.equal(
        value('Known expense USD'),
        expected.reduce((total, m) => total.add(m.total), new Decimal(0)).toNumber(),
      );
      for (const field of [
        'Known expense USD',
        'Month-end FTE',
        'Month-end headcount',
        ...COST_CATEGORIES,
      ]) {
        const column = teamHeaders.indexOf(field);
        const sum = entries.reduce((total, entry) => {
          assert.equal(entry.getCell(1).value, row.getCell(1).value);
          const cell = entry.getCell(column).value;
          assert(typeof cell === 'number');
          return total.add(cell);
        }, new Decimal(0));
        assert.equal(
          sum.toNumber(),
          value(field),
          `${title} ${row.getCell(1).value}: ${field} does not reconcile`,
        );
      }
      periods++;
    }
  }
  const evidence = {
    teams,
    positions: inputs.positions.length,
    months: inputs.assumptions.horizonMonths,
    periods,
    engine: forecast.version,
    costLines: forecast.costLines.length,
    knownExpenseUSD: forecast.monthlyCosts.at(-1)!.cumulative,
    worksheets: workbook.worksheets.length,
    bytes: buffer.byteLength,
    generationMs: Math.round(generated - start),
    note: 'Synthetic Node workbook, decoded and reconciled. Generation time excludes calculation, file download and verification.',
  };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/workbook.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(evidence);
}
verifyWorkbook().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
