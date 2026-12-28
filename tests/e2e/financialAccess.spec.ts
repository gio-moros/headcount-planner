import { test, expect } from '@playwright/test';
import { LOCAL_KEY } from '../../src/data/repository';
import { emptyInputs, newPosition } from '../../src/domain/sample';

test('review fractional costs and navigate a 24-month financial table by keyboard', async ({
  page,
}) => {
  const inputs = emptyInputs('2028-01-01');
  inputs.teams = Array.from({ length: 36 }, (_, i) => ({
    id: 'team-' + i,
    name: 'Team ' + (i + 1),
    description: '',
    color: '#347968',
    availability: 0.7,
    archived: false,
  }));
  inputs.positions = inputs.teams.map((t, i) => ({
    ...newPosition(t.id, '2028-01-01'),
    annualSalary: i === 35 ? 120000.32 : 120000,
    fte: i === 35 ? 0.375 : 0.33335,
    status: 'current' as const,
    rampDays: 0,
  }));
  const now = '2027-01-01T00:00:00.000Z';
  const state = {
    workspace: { id: 'financial-review', name: 'Synthetic', role: 'owner' },
    scenarios: [
      {
        id: 'financial',
        name: 'Planning',
        workspaceId: 'financial-review',
        kind: 'plan',
        revision: 1,
        createdAt: now,
        updatedAt: now,
        inputs,
      },
    ],
    audit: [],
  };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), {
    key: LOCAL_KEY,
    value: JSON.stringify(state),
  });
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/forecast');
  const all = page
    .getByRole('table', { name: 'Monthly summary · All teams · USD' })
    .getByRole('row', { name: /2028-01/ });
  await expect(all.getByRole('cell', { name: '12.04225', exact: true })).toBeVisible();
  await expect(all.getByRole('cell', { name: '$120,422.51', exact: true })).toHaveCount(2);
  await all.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/financial-balances.png' });
  const team = page.getByRole('combobox', { name: 'Financial team filter', exact: true });
  await team.selectOption('team-0');
  const first = page
    .getByRole('table', { name: 'Monthly summary · Team 1 · USD' })
    .getByRole('row', { name: /2028-01/ });
  await expect(first.getByRole('cell', { name: '0.33335', exact: true })).toBeVisible();
  await team.selectOption('team-35');
  const summary = page.getByRole('table', { name: 'Monthly summary · Team 36 · USD' });
  const january = summary.getByRole('row', { name: /2028-01/ });
  await expect(january.getByRole('cell', { name: '0.375', exact: true })).toBeVisible();
  await expect(january.getByRole('cell', { name: '$3,750.01', exact: true })).toHaveCount(2);
  const view = page.getByRole('combobox', { name: 'Financial table view', exact: true });
  await view.selectOption('categories');
  const table = page.getByRole('table', { name: 'Monthly cost categories · Team 36 · USD' });
  const area = page.getByRole('region', { name: 'Scroll financial forecast' });
  await expect(table.getByRole('rowheader')).toHaveCount(24);
  for (const [width, height] of [
    [1280, 850],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await view.focus();
    await page.keyboard.press('Tab');
    await expect(area).toBeFocused();
    await area.scrollIntoViewIfNeeded();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => area.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await page.keyboard.press('End');
    await expect
      .poll(() => area.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft))
      .toBeLessThan(2);
    await area.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const bounds = await area.boundingBox();
    const lastMonth = await table.getByRole('rowheader', { name: '2029-12' }).boundingBox();
    const pricing = await table.getByRole('columnheader', { name: /pricing/i }).boundingBox();
    expect(Math.abs(lastMonth!.x - bounds!.x)).toBeLessThan(2);
    expect(Math.abs(pricing!.y - bounds!.y)).toBeLessThan(2);
    expect(pricing!.x + pricing!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
    expect(pricing!.x).toBeGreaterThanOrEqual(lastMonth!.x + lastMonth!.width - 1);
    await page.screenshot({ path: 'test-results/financial-keyboard-' + width + '.png' });
    await page.keyboard.press('Home');
    await expect.poll(() => area.evaluate((el) => el.scrollLeft)).toBe(0);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Add expense', exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(area).toBeFocused();
  }
});
