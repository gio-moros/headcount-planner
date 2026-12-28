import { test as base, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import Excel from 'exceljs';
import Papa from 'papaparse';
import { calculateForecast, ENGINE_VERSION } from '../../src/domain/forecast';
import { createSharedBrowserFixture, success } from '../support/sharedBrowserFixture';
import { localSignInLink } from '../support/localMail';

const test = base.extend<{ shared: Awaited<ReturnType<typeof createSharedBrowserFixture>> }>({
  shared: async ({}, use) => {
    const shared = await createSharedBrowserFixture();
    try {
      await use(shared);
    } finally {
      await shared.dispose();
    }
  },
});
const appOrigin = 'http://127.0.0.1:4173';
const destinations = {
  Settings: '/settings',
  'Teams & positions': '/teams',
  'Financial forecast': '/forecast',
  Projects: '/projects',
  Scenarios: '/scenarios',
  'Hiring plan': '/hiring',
} as const;
async function navigate(page: Page, name: keyof typeof destinations) {
  await page.getByRole('link', { name, exact: true }).click();
  // Expo navigation commits asynchronously; a subsequent reload must use the destination URL.
  await expect(page).toHaveURL(new URL(destinations[name], appOrigin).href);
}
const fill = (page: Page, name: string, value: string) =>
  page.getByRole('textbox', { name, exact: true }).fill(value);
async function save(page: Page, name = 'Save changes') {
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function csvDownload(page: Page, button: string) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: button, exact: true }).click();
  const file = await (await downloading).path();
  if (!file) throw new Error('The browser did not produce the CSV download.');
  const parsed = Papa.parse<Record<string, string>>(await readFile(file, 'utf8'), {
    header: true,
    skipEmptyLines: true,
  });
  expect(parsed.errors).toEqual([]);
  return parsed.data;
}
async function signIn(
  page: Page,
  shared: Awaited<ReturnType<typeof createSharedBrowserFixture>>,
  email: string,
) {
  const response = await page.goto(appOrigin);
  expect(response?.status()).toBe(200);
  expect(response?.headers()['x-content-type-options']).toBe('nosniff');
  await fill(page, 'Work email', email);
  await page.getByRole('button', { name: 'Email sign-in link', exact: true }).click();
  await expect(
    page.getByText('Check your email for a sign-in link.', { exact: true }),
  ).toBeVisible();
  // Follow the actual delivered Auth URL and browser redirect. No session injection or routing mocks.
  await page.goto(await localSignInLink(shared.config, email, appOrigin));
  await expect(page.getByRole('textbox', { name: 'Workspace name', exact: true })).toBeVisible();
}

async function createWorkspace(page: Page, name: string) {
  await fill(page, 'Workspace name', name);
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await fill(page, 'Forecast start date', '2027-01-01');
  await fill(page, 'Forecast horizon (months)', '3');
  await fill(page, 'Hiring lead time (calendar days)', '0');
  await fill(page, 'Default new-hire ramp-up (calendar days)', '0');
  await page
    .getByRole('checkbox', {
      name: 'I have reviewed capacity, compensation, hiring timing, and exchange rates',
    })
    .check();
  await save(page, 'Confirm and create workspace');
  const selector = page.getByRole('combobox', { name: 'Active scenario', exact: true });
  await expect(selector).toBeVisible();
  const baselineId = await selector.inputValue();
  return { selector, baselineId };
}

test('shared sign-in, staffing, financial exports, conflicts, snapshots and viewer access', async ({
  page,
  context,
  browser,
  shared,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await signIn(page, shared, shared.owner.email);
  const { selector, baselineId } = await createWorkspace(page, 'Shared browser verification');
  const baseline = await success(
    shared.client.from('scenarios').select('workspace_id,inputs').eq('id', baselineId).single(),
  );
  const workspaceId = baseline!.workspace_id;
  expect(baseline!.inputs.assumptions).toMatchObject({
    confirmed: true,
    horizonMonths: 3,
    startDate: '2027-01-01',
    hiringLeadDays: 0,
    rampDays: 0,
  });
  await navigate(page, 'Teams & positions');
  await page.getByRole('button', { name: 'New team', exact: true }).click();
  await fill(page, 'Team name', 'API');
  await fill(page, 'Project availability (%)', '100');
  await save(page);
  await page.getByRole('button', { name: 'Add position', exact: true }).click();
  await fill(page, 'Person’s name (optional)', 'Ada');
  await page
    .getByRole('combobox', { name: 'Planning status', exact: true })
    .selectOption('current');
  await fill(page, 'Start date', '2027-01-01');
  await fill(page, 'Annual full-time salary', '120000');
  await fill(page, 'Employer contributions (% of salary)', '20');
  await save(page);
  await navigate(page, 'Financial forecast');
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await fill(page, 'Expense name', 'Shared software');
  await fill(page, 'Amount', '300');
  await fill(page, 'Start date', '2027-01-01');
  await save(page);
  expect(
    (await csvDownload(page, 'Export table CSV')).map((row) => Number(row['Known expense USD'])),
  ).toEqual([12300, 12300, 12300]);

  await navigate(page, 'Projects');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await fill(page, 'Project name', 'Customer launch');
  await fill(page, 'Start date', '2027-01-04');
  await fill(page, 'Target deadline', '2027-01-29');
  await page.getByRole('combobox', { name: 'API sizing', exact: true }).selectOption('custom');
  await fill(page, 'API person-weeks', '8');
  await save(page);
  await expect(page.getByText('Needs capacity', { exact: true })).toBeVisible();
  await navigate(page, 'Scenarios');
  await page.getByRole('button', { name: 'Duplicate scenario', exact: true }).click();
  await fill(page, 'Scenario name', 'Staffed alternative');
  await save(page, 'Duplicate scenario');
  const alternativeId = await selector.inputValue();
  expect(alternativeId).not.toBe(baselineId);
  await navigate(page, 'Hiring plan');
  await page.getByRole('button', { name: 'Build proposal', exact: true }).click();
  await fill(page, 'Role', 'Software engineer');
  await fill(page, 'Annual full-time salary', '120000');
  await save(page, 'Create proposals');
  await navigate(page, 'Financial forecast');
  expect(
    (await csvDownload(page, 'Export table CSV')).map((row) => Number(row['Known expense USD'])),
  ).toEqual([12300, 12300, 12300]);
  await navigate(page, 'Hiring plan');
  await page.getByRole('button', { name: 'Plan hire', exact: true }).click();
  await expect(
    page.getByText('Current capacity covers all in-horizon deadlines.', { exact: true }),
  ).toBeVisible();
  await navigate(page, 'Projects');
  await expect(page.getByText('On track', { exact: true }).first()).toBeVisible();
  await navigate(page, 'Financial forecast');
  expect(
    (await csvDownload(page, 'Export table CSV')).map((row) => Number(row['Known expense USD'])),
  ).toEqual([22300, 22300, 22300]);
  const saved = await success(
    shared.client.from('scenarios').select('inputs').eq('id', alternativeId).single(),
  );
  expect(calculateForecast(saved!.inputs).monthlyCosts.at(-1)!.cumulative).toBe(66900);

  await navigate(page, 'Teams & positions');
  const second = await context.newPage();
  second.on('pageerror', (error) => errors.push(error.message));
  await second.goto('/teams');
  await expect(second.getByRole('combobox', { name: 'Active scenario' })).toHaveValue(
    alternativeId,
  );
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await second.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await fill(page, 'Team name', 'API saved');
  await save(page);
  await fill(second, 'Team name', 'Stale edit');
  await second
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(second.getByRole('dialog').getByText(/REVISION_CONFLICT/)).toBeVisible();
  await second.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(second.getByText('Save not confirmed', { exact: true })).toBeVisible();
  await expect(second.getByText('Saved to workspace', { exact: true })).toHaveCount(0);
  await second.getByRole('button', { name: 'Reload latest plan', exact: true }).click();
  await expect(second.getByText('Saved to workspace', { exact: true })).toBeVisible();
  await expect(second.getByText('API saved', { exact: true }).first()).toBeVisible();
  await expect(second.getByText('Stale edit', { exact: true })).toHaveCount(0);
  await second.close();
  await navigate(page, 'Scenarios');
  await page.getByRole('button', { name: 'Create snapshot', exact: true }).click();
  await fill(page, 'Scenario name', 'Leadership review');
  await save(page, 'Create snapshot');
  const snapshotId = await selector.inputValue();
  await navigate(page, 'Teams & positions');
  await expect(page.getByRole('button', { name: 'Add position', exact: true })).toBeDisabled();
  await page.reload();
  await expect(selector).toHaveValue(snapshotId);
  await expect(page.getByRole('button', { name: 'Add position', exact: true })).toBeDisabled();
  const snapshot = await success(
    shared.client
      .from('scenarios')
      .select('kind,snapshot_engine_version')
      .eq('id', snapshotId)
      .single(),
  );
  expect(snapshot).toEqual({ kind: 'snapshot', snapshot_engine_version: ENGINE_VERSION });
  await selector.selectOption(baselineId);

  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Members', exact: true }).click();
  await page.getByRole('button', { name: 'Invite member', exact: true }).click();
  await fill(page, 'Email address', shared.viewer.email);
  await page.getByRole('combobox', { name: 'Access', exact: true }).selectOption('viewer');
  await save(page, 'Create invitation');
  const viewerContext = await browser.newContext({
    baseURL: appOrigin,
    viewport: { width: 1440, height: 1100 },
  });
  try {
    const viewer = await viewerContext.newPage();
    viewer.on('pageerror', (error) => errors.push(error.message));
    await signIn(viewer, shared, shared.viewer.email);
    await expect(
      viewer.getByText('Shared browser verification · viewer', { exact: true }),
    ).toBeVisible();
    await viewer.getByRole('button', { name: 'Accept invitation', exact: true }).click();
    await expect(viewer.getByRole('combobox', { name: 'Active scenario' })).toHaveValue(baselineId);
    await viewer.goto('/forecast');
    await expect(viewer.getByRole('button', { name: 'Add expense', exact: true })).toBeDisabled();
    const detail = await csvDownload(viewer, 'Export monthly detail CSV');
    expect(detail.reduce((sum, row) => sum + Number(row['Known expense USD']), 0)).toBe(36900);
    expect(detail.every((row) => row['Scenario ID'] === baselineId)).toBe(true);
    await viewer.getByRole('combobox', { name: 'Financial period' }).selectOption('year');
    await expect(viewer.getByText('3 of 12 months', { exact: true })).toBeVisible();
    const annual = (await csvDownload(viewer, 'Export table CSV'))[0]!;
    expect(annual).toMatchObject({
      'Full calendar period': 'No',
      Complete: 'Yes',
      'Known expense USD': '36900',
      'Month-end headcount': '1',
    });
    const downloading = viewer.waitForEvent('download');
    await viewer.getByRole('button', { name: 'Export full workbook', exact: true }).click();
    const file = await (await downloading).path();
    if (!file) throw new Error('The browser did not produce the workbook download.');
    const workbook = new Excel.Workbook();
    await workbook.xlsx.readFile(file);
    expect(workbook.getWorksheet('Monthly forecast')!.getCell('D2').value).toBe(12300);
    expect(workbook.getWorksheet('Monthly forecast')!.getCell('E4').value).toBe(36900);
    expect(workbook.getWorksheet('Annual forecast')!.getCell('D2').value).toBe(
      Number(annual['Known expense USD']),
    );
    expect(workbook.getWorksheet('Quarterly forecast')!.getCell('D2').value).toBe(36900);
    const byTeam = workbook.getWorksheet('Annual by team')!;
    expect(byTeam.rowCount).toBe(3);
    expect([byTeam.getCell('G2').value, byTeam.getCell('G3').value]).toEqual([36000, 900]);
    await navigate(viewer, 'Scenarios');
    const comparisons = await csvDownload(viewer, 'Export comparison CSV');
    expect(
      comparisons
        .map((row) => Number(row['Shared-period known expense USD']))
        .sort((a, b) => a - b),
    ).toEqual([36900, 66900, 66900]);
    expect(comparisons.every((row) => row['Comparison status'] === 'Comparable')).toBe(true);
    expect(
      comparisons
        .map((row) => Number(row['Comparable expense delta vs active USD']))
        .sort((a, b) => a - b),
    ).toEqual([0, 30000, 30000]);
    await viewer
      .getByRole('combobox', { name: 'Compare with', exact: true })
      .selectOption(alternativeId);
    await viewer.getByRole('combobox', { name: 'Comparison view' }).selectOption('monthly');
    const byMonth = await csvDownload(viewer, 'Export comparison CSV');
    expect(byMonth).toHaveLength(6);
    expect(byMonth.some((row) => row['Scenario ID'] === snapshotId)).toBe(false);
    expect(
      byMonth
        .filter((row) => row['Scenario ID'] === alternativeId)
        .map((row) => [
          row.Month,
          row['Comparable expense delta vs active USD'],
          row['Cumulative comparable delta vs active USD'],
          row['Headcount delta vs active'],
          row['FTE delta vs active'],
        ]),
    ).toEqual([
      ['2027-01', '10000', '10000', '1', '1'],
      ['2027-02', '10000', '20000', '1', '1'],
      ['2027-03', '10000', '30000', '1', '1'],
    ]);
    await viewer.goBack();
    await expect(viewer.getByRole('heading', { name: 'Every seat. Every dollar.' })).toBeVisible();
    await viewer.goForward();
    await expect(
      viewer.getByRole('heading', { name: 'Different paths. Clear tradeoffs.' }),
    ).toBeVisible();

    await page.reload();
    await page.getByRole('button', { name: 'Members', exact: true }).click();
    await page
      .getByRole('row')
      .filter({ hasText: shared.viewer.email })
      .getByRole('button', { name: 'Manage access', exact: true })
      .click();
    await page
      .getByRole('combobox', { name: 'Workspace access', exact: true })
      .selectOption('remove');
    await save(page);
    // The open tab must stop offering compensation exports without a manual refresh.
    await viewer.bringToFront();
    await expect(viewer.getByRole('textbox', { name: 'Workspace name', exact: true })).toBeVisible({
      timeout: 45000,
    });
    await expect(viewer.getByRole('combobox', { name: 'Active scenario' })).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: 'Export comparison CSV' })).toHaveCount(0);
  } finally {
    await viewerContext.close();
  }
  const scenarios = await success(
    shared.client.from('scenarios').select('id,inputs').eq('workspace_id', workspaceId),
  );
  expect(scenarios).toHaveLength(3);
  expect(
    calculateForecast(scenarios!.find((row) => row.id === baselineId)!.inputs).monthlyCosts.at(-1)!
      .cumulative,
  ).toBe(36900);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Work email', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Active scenario' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('lost acknowledgement stays with the right scenario until a reload recovers the single charge', async ({
  page,
  shared,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await signIn(page, shared, shared.owner.email);
  const { selector, baselineId } = await createWorkspace(page, 'Budget confirmation check');
  await navigate(page, 'Scenarios');
  await page.getByRole('button', { name: 'Duplicate scenario', exact: true }).click();
  await fill(page, 'Scenario name', 'Other plan');
  await save(page, 'Duplicate scenario');
  const other = await selector.inputValue();
  expect(other).not.toBe(baselineId);
  await selector.selectOption(baselineId);
  await navigate(page, 'Financial forecast');
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await fill(page, 'Expense name', 'Platform license');
  await fill(page, 'Amount', '240.03');
  await fill(page, 'Start date', '2027-01-01');
  const saveRoute = '**/rest/v1/rpc/save_scenario*';
  const statuses: number[] = [];
  // Let the actual transaction commit, then discard only its acknowledgement.
  await page.route(saveRoute, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    statuses.push(response.status());
    await route.abort('failed');
  });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Reload the latest plan before retrying');
  await page.unroute(saveRoute);
  expect(statuses).toEqual([200]);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(page.getByText('Save not confirmed', { exact: true })).toBeVisible();
  await selector.selectOption(other);
  await expect(page.getByText('Saved to workspace', { exact: true })).toBeVisible();
  await navigate(page, 'Scenarios');
  await expect(
    page.getByText(/Comparisons and downloads still use the last loaded revisions/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Rename current plan', exact: true }).click();
  await fill(page, 'Scenario name', 'Confirmed alternative');
  await save(page);
  await expect(page.getByRole('button', { name: 'Reload comparisons' })).toBeVisible();
  await selector.selectOption(baselineId);
  await expect(page.getByText('Save not confirmed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await page.getByRole('button', { name: 'Reload latest plan', exact: true }).click();
  await expect(page.getByText('Saved to workspace', { exact: true })).toBeVisible();
  await expect(selector).toHaveValue(baselineId);
  await expect(selector.locator('option:checked')).toHaveText('Baseline');
  await expect(page.getByText(/Comparisons and downloads still use/)).toHaveCount(0);
  await navigate(page, 'Financial forecast');
  await expect(page.getByText('Platform license', { exact: true })).toHaveCount(1);
  expect(
    (await csvDownload(page, 'Export table CSV')).map((row) => Number(row['Known expense USD'])),
  ).toEqual([240.03, 240.03, 240.03]);
  const stored = await success(
    shared.client.from('scenarios').select('inputs,revision').eq('id', baselineId).single(),
  );
  expect(stored!.revision).toBe(2);
  expect(stored!.inputs.expenses).toHaveLength(1);
  expect(errors).toEqual([]);
});
