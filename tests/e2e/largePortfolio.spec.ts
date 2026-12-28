import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { benchmarkFixture } from '../../scripts/benchmark-fixture';
import { LOCAL_KEY } from '../../src/data/repository';
import { calculateForecast } from '../../src/domain/forecast';
import Papa from 'papaparse';

test('36-team portfolio renders, filters and exports matching financial totals', async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const inputs = benchmarkFixture({ complex: true });
  const expected = calculateForecast(inputs);
  const now = '2026-11-29T00:00:00.000Z';
  const state = {
    workspace: { id: 'large-audit', name: 'Synthetic portfolio', role: 'owner' },
    scenarios: [
      {
        id: 'large-plan',
        workspaceId: 'large-audit',
        name: 'Large portfolio',
        kind: 'plan',
        revision: 1,
        createdAt: now,
        updatedAt: now,
        inputs,
      },
    ],
    audit: [],
  };
  await page.addInitScript(
    ({ key, state }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
    },
    { key: LOCAL_KEY, state },
  );
  const errors: string[] = [];
  const timings: Record<string, number> = {};
  page.on('pageerror', (error) => errors.push(error.message));
  let started = performance.now();
  await page.goto('/teams');
  await expect(page.getByRole('heading', { name: 'Build the team for what’s next.' })).toBeVisible({
    timeout: 60000,
  });
  timings.initialTeamsMs = Math.round(performance.now() - started);
  for (const [label, heading] of [
    ['Roadmap', 'See the path to delivery.'],
    ['Efficiency & tradeoffs', 'Find room to deliver more.'],
  ]) {
    started = performance.now();
    await page.getByRole('link', { name: label!, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading! })).toBeVisible({ timeout: 30000 });
    timings[label!] = Math.round(performance.now() - started);
  }
  started = performance.now();
  await page
    .getByRole('combobox', { name: 'Efficiency team', exact: true })
    .selectOption('team-35');
  await expect(page.getByRole('combobox', { name: 'Efficiency team', exact: true })).toHaveValue(
    'team-35',
  );
  timings.filterMs = Math.round(performance.now() - started);
  await page.getByRole('link', { name: 'Financial forecast', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Every seat. Every dollar.' })).toBeVisible();
  const downloadCsv = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export table CSV', exact: true }).click();
  const csv = Papa.parse<Record<string, string>>(
    await readFile(await (await downloadCsv).path(), 'utf8'),
    { header: true, skipEmptyLines: true },
  );
  expect(csv.errors).toEqual([]);
  expect(csv.data).toHaveLength(24);
  expected.monthlyCosts.forEach((row, index) => {
    expect(Number(csv.data[index]!['Known expense USD'])).toBe(row.total);
    expect(Number(csv.data[index]!['Cumulative known USD'])).toBe(row.cumulative);
  });
  started = performance.now();
  const downloadXlsx = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: 'Export full workbook', exact: true }).click();
  const file = await (await downloadXlsx).path();
  timings.workbookDownloadMs = Math.round(performance.now() - started);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = workbook.getWorksheet('Monthly forecast')!;
  expect(sheet.rowCount).toBe(25);
  expected.monthlyCosts.forEach((row, index) =>
    expect(sheet.getCell(`D${index + 2}`).value).toBe(row.total),
  );
  expect(workbook.getWorksheet('Assumptions')).toBeDefined();
  expect(errors).toEqual([]);
  await info.attach('large-portfolio-timings', {
    body: JSON.stringify(
      {
        teams: 36,
        positions: 288,
        months: 24,
        timings,
        note: 'Single CI browser sample, not a latency SLA.',
      },
      null,
      2,
    ),
    contentType: 'application/json',
  });
});
