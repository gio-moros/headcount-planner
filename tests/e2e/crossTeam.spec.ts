import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import Papa from 'papaparse';
import { LOCAL_KEY } from '../../src/data/repository';
import { emptyInputs, newPosition } from '../../src/domain/sample';

test('dependency staffing moves a shared checkpoint without changing payroll or hiding missing FX', async ({
  page,
}) => {
  const start = '2027-01-01';
  const inputs = emptyInputs(start);
  Object.assign(inputs.assumptions, {
    confirmed: true,
    horizonMonths: 2,
    hiringLeadDays: 0,
    rampDays: 0,
  });
  inputs.teams = ['Core', 'Data'].map((name) => ({
    id: name,
    name,
    color: '#237356',
    description: '',
    availability: 1,
    archived: false,
  }));
  inputs.positions = inputs.teams.map(({ id }, index) => ({
    ...newPosition(id, start),
    id: 'seat-' + id,
    name: index ? 'Taylor' : 'Jordan',
    status: 'current',
    annualSalary: index ? 120000.06 : 120000,
    rampDays: 0,
  }));
  inputs.projects = [
    {
      id: 'launch',
      name: 'Customer launch',
      description: 'Enable reporting',
      primaryTeamId: 'Core',
      engineeringOwner: 'Jordan',
      productOwner: 'Riley',
      startDate: '2027-01-04',
      deadline: '2027-01-29',
      priority: 1,
      archived: false,
    },
  ];
  inputs.estimates = inputs.teams.map(({ id }) => ({
    id: 'work-' + id,
    teamId: id,
    projectId: 'launch',
    size: 'custom',
    personWeeks: 1,
  }));
  inputs.expenses = [
    {
      id: 'tools',
      name: 'Setup',
      teamId: null,
      category: 'Software',
      currency: 'CAD',
      amount: 150,
      cadence: 'once',
      startDate: start,
      endDate: null,
    },
  ];
  const now = '2027-01-01T00:00:00.000Z';
  const state = {
    workspace: { id: 'fixture', name: 'Launch', role: 'owner' },
    scenarios: [
      {
        id: 'plan',
        workspaceId: 'fixture',
        name: 'Baseline',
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
  page.on('pageerror', (error) => errors.push(error.message));
  const dialog = page.getByRole('dialog');
  const save = async (name = 'Save changes') => {
    await dialog.getByRole('button', { name, exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await page.goto('/projects');
  await page.getByRole('combobox', { name: 'Group projects by' }).selectOption('team');
  const primary = page.getByRole('region', { name: 'Core projects' });
  const dependency = page.getByRole('region', { name: 'Data projects' });
  await expect(primary).toContainText('Primary team');
  await expect(dependency).toContainText('Dependency team');
  await dependency.getByRole('button', { name: 'Edit effort' }).click();
  await dialog.getByRole('textbox', { name: 'Team person-weeks', exact: true }).fill('2');
  await save();
  await expect(primary).toContainText('1 person-wks');
  await expect(dependency).toContainText('2 person-wks');
  await dependency.getByRole('button', { name: 'Resources' }).click();
  await expect(page.getByRole('combobox', { name: 'Resource team' })).toHaveValue('Data');
  await expect(page.getByText('2027-01-15', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Assign resource', exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: 'Position', exact: true })).toHaveValue(
    'seat-Data',
  );
  await dialog
    .getByRole('textbox', { name: 'Allocation (% of project capacity)', exact: true })
    .fill('50');
  await save('Assign resource');
  await expect(page.getByRole('combobox', { name: 'Resource allocation mode' })).toHaveValue(
    'manual',
  );
  await expect(page.getByText('2027-01-29', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open plan', exact: true }).click();
  await page.getByRole('button', { name: 'Add milestone' }).click();
  await dialog.getByRole('textbox', { name: 'Milestone name' }).fill('Reporting checkpoint');
  await dialog.getByRole('textbox', { name: 'Milestone target date' }).fill('2027-01-08');
  await dialog.getByRole('textbox', { name: 'Remaining effort required (%)' }).fill('50');
  await save();
  await expect(page.getByText('After target', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/projectId=launch/);
  await page.reload();
  for (const text of [
    'Reporting checkpoint',
    '50% · All participating teams',
    'Core: 0.5 person-wks',
    'Data: 1 person-wks',
    'After target',
    '2027-01-15',
  ]) {
    await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
  }
  await page.getByRole('link', { name: 'Financial forecast', exact: true }).click();
  await expect(page.getByText(/Missing CAD → USD rate for 2027-01/)).toBeVisible();
  await expect(page.getByText('$40,000.02 · partial', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/financial-partial.png' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export table CSV', exact: true }).click();
  const { data, errors: parseErrors } = Papa.parse<Record<string, string>>(
    await readFile(await (await download).path(), 'utf8'),
    { header: true, skipEmptyLines: true },
  );
  expect(parseErrors).toEqual([]);
  expect(data).toHaveLength(2);
  expect(data[0]).toMatchObject({
    'Known expense USD': '20000.01',
    Complete: 'No',
    'Cumulative complete': 'No',
  });
  expect(data[1]).toMatchObject({
    'Known expense USD': '20000.01',
    'Cumulative known USD': '40000.02',
    Complete: 'Yes',
    'Cumulative complete': 'No',
  });
  await page.getByRole('combobox', { name: 'Financial period' }).selectOption('year');
  await expect(page.getByText('2 of 12 months', { exact: true })).toBeVisible();
  await expect(page.getByText('2027-01 – 2027-02', { exact: true })).toBeVisible();
  await expect(page.getByText('Known costs only', { exact: true })).toBeInViewport();
  await page.screenshot({ path: 'test-results/financial-annual-coverage.png' });
  const annualDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export table CSV', exact: true }).click();
  const annual = Papa.parse<Record<string, string>>(
    await readFile(await (await annualDownload).path(), 'utf8'),
    { header: true, skipEmptyLines: true },
  ).data;
  expect(annual).toHaveLength(1);
  expect(annual[0]).toMatchObject({
    Period: '2027',
    'Months included': '2',
    'Full calendar period': 'No',
    Complete: 'No',
    'Incomplete categories': 'Software',
    Software: '',
    'Known expense USD': '40000.02',
  });
  await page.getByRole('combobox', { name: 'Financial table view' }).selectOption('categories');
  await expect(page.getByText('Unpriced', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click();
  await page.getByRole('combobox', { name: 'Roadmap start month' }).selectOption('2027-02');
  await page.getByRole('combobox', { name: 'Roadmap spending chart' }).selectOption('cumulative');
  await expect(page.getByText(/Cumulative spend is incomplete/)).toBeVisible();
  await page.getByRole('button', { name: 'Show monthly projection table' }).click();
  await expect(page.getByText('$40,000.02 · partial', { exact: true })).toBeVisible();
  await expect(page.getByText('Incomplete', { exact: true })).toBeVisible();
  await page.getByText('Cumulative known expense', { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/roadmap-cumulative-pricing.png' });
  const projections = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export projections CSV' }).click();
  const visibleMonths = Papa.parse<Record<string, string>>(
    await readFile(await (await projections).path(), 'utf8'),
    { header: true, skipEmptyLines: true },
  ).data;
  expect(visibleMonths).toEqual([
    expect.objectContaining({
      Month: '2027-02',
      Complete: 'Yes',
      'Cumulative complete': 'No',
      'Known cost USD': data[1]!['Known expense USD'],
      'Cumulative known USD since forecast start': data[1]!['Cumulative known USD'],
    }),
  ]);
  await page.getByRole('combobox', { name: 'Roadmap team' }).selectOption('Data');
  await expect(page.getByText(/Cumulative spend is incomplete/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
