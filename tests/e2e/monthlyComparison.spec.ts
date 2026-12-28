import { test, expect } from '@playwright/test';
import Excel from 'exceljs';
import Papa from 'papaparse';
import { readFile } from 'node:fs/promises';
import { LOCAL_KEY } from '../../src/data/repository';
import { emptyInputs, newPosition } from '../../src/domain/sample';
import type { Scenario } from '../../src/domain/types';

function plan(id: string, name: string, start: string, months: number): Scenario {
  const inputs = emptyInputs(start);
  inputs.assumptions.confirmed = true;
  inputs.assumptions.horizonMonths = months;
  inputs.teams = [
    { id: 'api', name: 'API', availability: 1, description: '', archived: false, color: '#347968' },
  ];
  inputs.positions = [
    { ...newPosition('api', '2026-01-01'), id: 'current', annualSalary: 120000, fte: 0.5 },
  ];
  return {
    id,
    name,
    inputs,
    kind: 'plan',
    workspaceId: 'workspace',
    revision: 1,
    createdAt: '',
    updatedAt: '',
  };
}

test('a prior review outside the shared horizon cannot prevent comparing two selected plans', async ({
  page,
}) => {
  const baseline = plan('base', 'Operating plan', '2027-01-01', 4);
  const option = plan('option', 'Spring hiring', '2027-02-01', 4);
  option.inputs.positions.push({
    ...newPosition('api', '2027-03-01'),
    id: 'hire',
    annualSalary: 120000,
    fte: 0.25,
    endDate: '2027-04-30',
  });
  const review = plan('old', 'Previous year', '2026-01-01', 6);
  review.kind = 'snapshot';
  const state = {
    workspace: { id: 'workspace', name: 'Example', role: 'owner' },
    scenarios: [baseline, option, review],
    audit: [],
  };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), {
    key: LOCAL_KEY,
    value: JSON.stringify(state),
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1360 });
  await page.goto('/scenarios');
  await expect(page.getByText(/No shared months/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Compare with', exact: true }).selectOption('option');
  await expect(page.getByText(/2027-02 to 2027-04 · 3 shared months/)).toBeVisible();
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'Spring hiring' })
      .getByRole('cell', { name: '0.75', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Full plan · 2027-02 to 2027-05 · USD', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('At plan end · Headcount 1 · 0.5 FTE', { exact: true })).toHaveCount(
    2,
  );
  const view = page.getByRole('combobox', { name: 'Comparison view' });
  await view.selectOption('monthly');
  const april = page
    .getByRole('row')
    .filter({ hasText: '2027-04' })
    .filter({ hasText: 'Spring hiring' });
  await expect(april.getByRole('cell')).toHaveText([
    '2027-04',
    'Spring hiring',
    '$7,500',
    '$2,500',
    '$5,000',
    '2',
    '1',
    '0.75',
    '0.25',
    'Comparable',
  ]);
  await page.screenshot({ path: 'test-results/monthly-comparison.png', fullPage: true });
  const csvFile = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export comparison CSV' }).click();
  const csv = Papa.parse<Record<string, string>>(
    await readFile(await (await csvFile).path(), 'utf8'),
    { header: true },
  );
  expect(csv.errors).toEqual([]);
  expect(csv.data).toHaveLength(6);
  expect(csv.data[5]).toMatchObject({
    'Scenario ID': 'option',
    'Active scenario ID': 'base',
    Month: '2027-04',
    'Month-end FTE': '0.75',
    'FTE delta vs active': '0.25',
    'Cumulative comparable delta vs active USD': '5000',
  });
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export comparison XLSX' }).click();
  const book = new Excel.Workbook();
  await book.xlsx.readFile(await (await file).path());
  const sheet = book.getWorksheet('Monthly comparison')!;
  expect(sheet.rowCount).toBe(7);
  const headers = sheet.getRow(1).values as string[];
  for (const [index, row] of csv.data.entries()) {
    for (const [key, value] of Object.entries(row)) {
      expect(String(sheet.getRow(index + 2).getCell(headers.indexOf(key)).value ?? '')).toBe(value);
    }
  }
  expect(book.getWorksheet('Comparison summary')!.rowCount).toBe(3);
  await page
    .getByRole('combobox', { name: 'Compare with', exact: true })
    .selectOption({ value: '' });
  await expect(page.getByText(/Monthly spending and staffing require/)).toBeVisible();
  expect(errors).toEqual([]);
});
