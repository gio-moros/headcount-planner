import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { benchmarkFixture } from '../../scripts/benchmark-fixture';
import { LOCAL_KEY } from '../../src/data/repository';
import { emptyInputs } from '../../src/domain/sample';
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
  const workerStarted = page.waitForEvent('worker', { timeout: 60000 });
  let started = performance.now();
  await page.goto('/teams');
  await expect(page.getByRole('heading', { name: 'Build the team for what’s next.' })).toBeVisible({
    timeout: 60000,
  });
  timings.initialTeamsMs = Math.round(performance.now() - started);
  await workerStarted;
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

test('100-team forecast can be interrupted and only the selected plan can be exported', async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const inputs = benchmarkFixture({ teams: 100, complex: true });
  const expected = calculateForecast(inputs);
  const small = emptyInputs('2031-01-01');
  small.assumptions.confirmed = true;
  small.assumptions.horizonMonths = 1;
  small.expenses.push({
    id: 'fee',
    name: 'Fee',
    teamId: null,
    amount: 111.11,
    currency: 'USD',
    category: 'Software',
    cadence: 'once',
    startDate: '2031-01-01',
    endDate: null,
  });
  const workspace = { id: 'switch', name: 'Synthetic review', role: 'owner' };
  const metadata = {
    workspaceId: workspace.id,
    kind: 'plan',
    revision: 1,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
  const state = {
    workspace,
    audit: [],
    scenarios: [
      { ...metadata, id: 'large', name: '100 teams', inputs },
      { ...metadata, id: 'one', name: 'One expense', inputs: small },
    ],
  };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), {
    key: LOCAL_KEY,
    value: JSON.stringify(state),
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let workers = 0;
  let closed = 0;
  page.on('worker', (worker) => {
    workers++;
    worker.on('close', () => {
      closed++;
    });
  });
  const selector = page.getByRole('combobox', { name: 'Active scenario', exact: true });
  const calculating = page.getByText('Calculating forecast…', { exact: true });
  const exportButton = page.getByRole('button', { name: 'Export table CSV', exact: true });
  const readCsv = async () => {
    const download = page.waitForEvent('download');
    await exportButton.click();
    const path = await (await download).path();
    return Papa.parse<Record<string, string>>(await readFile(path!, 'utf8'), {
      header: true,
      skipEmptyLines: true,
    }).data;
  };
  await page.goto('/forecast');
  await expect(calculating).toBeVisible({ timeout: 30000 });
  await expect.poll(() => workers).toBe(1);
  await expect(exportButton).toHaveCount(0);
  const first = performance.now();
  await selector.selectOption('one');
  await expect(exportButton).toBeVisible();
  const switchMs = Math.round(performance.now() - first);
  await expect.poll(() => closed).toBe(1);
  const smallRows = await readCsv();
  expect(smallRows).toHaveLength(1);
  expect(smallRows[0]).toMatchObject({ 'Scenario ID': 'one', 'Known expense USD': '111.11' });
  const second = performance.now();
  await selector.selectOption('large');
  await expect(calculating).toBeVisible();
  await expect(exportButton).toHaveCount(0);
  await expect(exportButton).toBeVisible({ timeout: 120000 });
  const readyMs = Math.round(performance.now() - second);
  const rows = await readCsv();
  expect(rows).toHaveLength(24);
  rows.forEach((row, i) => {
    const month = expected.monthlyCosts[i]!;
    expect(row['Scenario ID']).toBe('large');
    expect(Number(row['Known expense USD'])).toBe(month.total);
    expect(Number(row['Cumulative known USD'])).toBe(month.cumulative);
    expect(Number(row['Month-end headcount'])).toBe(month.headcount);
    expect(Number(row['Month-end FTE'])).toBe(month.fte);
  });
  await expect.poll(() => closed).toBe(2);
  expect(workers).toBe(2);
  expect(errors).toEqual([]);
  await info.attach('forecast-switch-timings', {
    body: JSON.stringify({ teams: 100, positions: 800, switchMs, readyMs, workers, closed }),
    contentType: 'application/json',
  });
});
