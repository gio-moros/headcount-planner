import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { calculateForecast } from '../../src/domain/forecast';
import { LOCAL_KEY } from '../../src/data/repository';
async function navigate(page: Page, label: string) {
  await page.getByRole('link', { name: label, exact: true }).click();
}
async function saveDialog(page: Page, button = 'Save changes') {
  await page.getByRole('dialog').getByRole('button', { name: button, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Close dialog' })).toHaveCount(0);
}

test('dashboard, deep links, exports and browser health', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Plan with confidence.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/overview-desktop.png', fullPage: true });
  await navigate(page, 'Financial forecast');
  await expect(page.getByRole('heading', { name: 'Every seat. Every dollar.' })).toBeVisible();
  const state = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), LOCAL_KEY);
  const expected = calculateForecast(state.scenarios[0].inputs);
  const csvDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export table CSV' }).click();
  const csv = await readFile(await (await csvDownload).path(), 'utf8');
  expect(csv).toContain(expected.monthlyCosts[0]!.total.toString());
  expect(csv).toContain('Cumulative known USD');
  const workbookDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export full workbook' }).click();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await (await workbookDownload).path());
  expect(workbook.getWorksheet('Monthly forecast')!.getCell('D2').value).toBe(
    expected.monthlyCosts[0]!.total,
  );
  expect(workbook.getWorksheet('Assumptions')).toBeDefined();
  expect(workbook.getWorksheet('Team capacity')).toBeDefined();
  await page.goto('/projects');
  await expect(page.getByRole('heading', { name: 'Turn ambition into a plan.' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('build a plan, size work, convert a hire and preserve a snapshot', async ({ page }) => {
  await page.goto('/scenarios');
  await expect(
    page.getByRole('heading', { name: 'Different paths. Clear tradeoffs.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Blank plan', exact: true }).click();
  await page.getByRole('textbox', { name: 'Scenario name', exact: true }).fill('QA baseline');
  await page.getByRole('button', { name: 'Create blank plan', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'Check the required confirmation',
  );
  await page.getByRole('textbox', { name: 'Forecast start date', exact: true }).fill('2027-01-01');
  await page.getByRole('textbox', { name: 'Forecast horizon (months)', exact: true }).fill('12');
  await page
    .getByRole('textbox', { name: 'Hiring lead time (calendar days)', exact: true })
    .fill('0');
  await page
    .getByRole('textbox', { name: 'Default new-hire ramp-up (calendar days)', exact: true })
    .fill('0');
  await page.getByRole('checkbox').check();
  await saveDialog(page, 'Create blank plan');
  await navigate(page, 'Teams & positions');
  await page.getByRole('button', { name: 'New team', exact: true }).click();
  await page.getByRole('textbox', { name: 'Team name', exact: true }).fill('Delivery');
  await page.getByRole('textbox', { name: 'Project availability (%)', exact: true }).fill('100');
  await saveDialog(page);
  await page.getByRole('button', { name: 'Add position', exact: true }).click();
  await page.getByRole('textbox', { name: 'Person’s name (optional)', exact: true }).fill('Ada');
  await page
    .getByRole('combobox', { name: 'Planning status', exact: true })
    .selectOption('current');
  await page.getByRole('textbox', { name: 'Start date', exact: true }).fill('2027-01-01');
  await page.getByRole('textbox', { name: 'Annual full-time salary', exact: true }).fill('120000');
  await page
    .getByRole('textbox', { name: 'Employer contributions (% of salary)', exact: true })
    .fill('20');
  await saveDialog(page);
  await navigate(page, 'Projects');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('textbox', { name: 'Project name', exact: true }).fill('Customer launch');
  await page.getByRole('textbox', { name: 'Start date', exact: true }).fill('2027-01-04');
  await page.getByRole('textbox', { name: 'Target deadline', exact: true }).fill('2027-01-29');
  await page.getByRole('combobox', { name: 'Delivery sizing', exact: true }).selectOption('custom');
  await page.getByRole('textbox', { name: 'Delivery person-weeks', exact: true }).fill('8');
  await saveDialog(page);
  await expect(page.getByText('Needs capacity', { exact: true })).toBeVisible();
  await navigate(page, 'Hiring plan');
  await page.getByRole('button', { name: 'Build proposal', exact: true }).click();
  await page.getByRole('textbox', { name: 'Role', exact: true }).fill('Software engineer');
  await page.getByRole('textbox', { name: 'Annual full-time salary', exact: true }).fill('120000');
  await saveDialog(page, 'Create proposals');
  await page.getByRole('button', { name: 'Plan hire', exact: true }).click();
  await expect(
    page.getByText('Current capacity covers all in-horizon deadlines.', { exact: true }),
  ).toBeVisible();
  await navigate(page, 'Projects');
  await expect(page.getByText('On track', { exact: true }).first()).toBeVisible();
  await navigate(page, 'Financial forecast');
  await expect(page.getByText('$22,000', { exact: true }).first()).toBeVisible();
  await navigate(page, 'Scenarios');
  await page.getByRole('button', { name: 'Create snapshot', exact: true }).click();
  await page.getByRole('textbox', { name: 'Scenario name', exact: true }).fill('Board review');
  await saveDialog(page, 'Create snapshot');
  await navigate(page, 'Teams & positions');
  await expect(page.getByRole('button', { name: 'Add position', exact: true })).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Build the team for what’s next.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add position', exact: true })).toBeDisabled();
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), LOCAL_KEY);
  expect(saved.scenarios.find((s: any) => s.name === 'Board review').kind).toBe('snapshot');
});

test('validated import, errors, and snapshot independence', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Import & export', exact: true }).click();
  const csv = page.getByRole('textbox', { name: 'CSV content', exact: true });
  await csv.fill(
    'team,role,currency,startDate,annualSalary\nMissing,Engineer,USD,2027-01-01,120000',
  );
  await page.getByRole('button', { name: 'Validate and preview' }).click();
  await expect(page.getByText('Row 2: Unknown or ambiguous team: Missing')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import validated rows' })).toHaveCount(0);
  await csv.fill(
    'team,role,currency,startDate,annualSalary,monthlyFee\nPlatform,Engineer,USD,2027-01-01,120000,5000',
  );
  await page.getByRole('button', { name: 'Validate and preview' }).click();
  await expect(
    page.getByText(/Row 2: Unused pay fields for this employee: monthlyFee/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import validated rows' })).toHaveCount(0);
  const state = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), LOCAL_KEY);
  const start = state.scenarios[0].inputs.assumptions.startDate;
  const months = state.scenarios[0].inputs.assumptions.horizonMonths;
  await csv.fill(
    'team,role,currency,startDate,annualSalary\n' +
      `Platform,Preview,USD,${start},120000\n`.repeat(50) +
      `Platform,Unpriced,USD,${start},`,
  );
  await page.getByRole('button', { name: 'Validate and preview' }).click();
  await expect(
    page.getByText(
      `Known expense from new rows · $${(500000 * months).toLocaleString('en-US')} USD`,
    ),
  ).toBeVisible();
  await expect(page.getByText(/Incomplete total · 1 of 51/)).toBeVisible();
  await page.getByRole('button', { name: 'Last', exact: true }).click();
  // Scroll the page vertically without automatically revealing a clipped table column.
  await page.getByRole('button', { name: 'Import validated rows' }).scrollIntoViewIfNeeded();
  await expect(page.getByText('— · Missing pay')).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole('columnheader', { name: 'KNOWN USD' })).toBeInViewport({
    ratio: 0.99,
  });
  const reviewTable = page.getByRole('table').filter({ hasText: 'Unpriced' });
  const bounds = await reviewTable.boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: 'test-results/import-preview.png', fullPage: true });
  await csv.fill(
    'team,role,currency,startDate,annualSalary\nPlatform,Imported engineer,USD,2027-01-01,120000',
  );
  await page.getByRole('button', { name: 'Validate and preview' }).click();
  await expect(page.getByText('1 row ready to import')).toBeVisible();
  await page.getByRole('button', { name: 'Import validated rows' }).click();
  await navigate(page, 'Teams & positions');
  await expect(page.getByText('Imported engineer', { exact: true })).toBeVisible();
});

test('mobile navigation and keyboard-accessible controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Plan with confidence.' })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Turn ambition into a plan.' })).toBeVisible();
  const firstProject = page.getByRole('heading', {
    name: 'Core platform modernization',
    exact: true,
  });
  await expect(firstProject).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const title = await firstProject.boundingBox();
        if (!title || title.x < 0 || title.x + title.width > width) return false;
        for (const name of ['Open plan', 'Edit project', 'Archive']) {
          const action = await page
            .getByRole('button', { name, exact: true })
            .first()
            .boundingBox();
          if (
            !action ||
            action.y < title.y + title.height ||
            action.x < 0 ||
            action.x + action.width > width
          )
            return false;
        }
        return true;
      })
      .toBe(true);
  }
  await page.screenshot({ path: 'test-results/projects-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Open navigation' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
});

test('keyboard form editing restores focus and exposes the assumptions checkbox state', async ({
  page,
}) => {
  await page.goto('/settings');
  const opener = page.getByRole('button', { name: 'Review and edit assumptions' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Planning assumptions' });
  await expect(page.getByRole('dialog')).toHaveCount(1);
  const start = dialog.getByRole('textbox', { name: 'Forecast start date', exact: true });
  await expect(start).toBeFocused();
  const original = await start.inputValue();
  const save = dialog.getByRole('button', { name: 'Save changes' });
  const close = dialog.getByRole('button', { name: 'Close dialog' });
  await save.focus();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(save).toBeFocused();
  await start.fill('');
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Forecast start date is required.');
  await start.fill(original);
  const checkbox = dialog.getByRole('checkbox', {
    name: 'I have reviewed capacity, compensation, hiring timing, and exchange rates',
  });
  const originalChecked = await checkbox.isChecked();
  await checkbox.focus();
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked({ checked: !originalChecked });
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked({ checked: originalChecked });
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('conflicting browser edits are rejected without overwriting the saved plan', async ({
  page,
  context,
}) => {
  await page.goto('/teams');
  const second = await context.newPage();
  await second.goto('/teams');
  await expect(
    second.getByRole('heading', { name: 'Build the team for what’s next.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await second.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Team name', exact: true }).fill('Platform saved');
  await saveDialog(page);
  await second.getByRole('textbox', { name: 'Team name', exact: true }).fill('Conflicting name');
  await second
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(second.getByRole('dialog').getByText(/REVISION_CONFLICT/)).toBeVisible();
  await second.getByRole('button', { name: 'Close dialog' }).click();
  await second.getByRole('button', { name: 'Reload latest plan' }).click();
  await expect(second.getByText('Platform saved', { exact: true }).first()).toBeVisible();
  await expect(second.getByText('Conflicting name', { exact: true })).toHaveCount(0);
});
