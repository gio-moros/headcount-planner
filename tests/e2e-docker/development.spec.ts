import { test, expect } from '@playwright/test';
import { benchmarkFixture } from '../../scripts/benchmark-fixture';
import { LOCAL_KEY } from '../../src/data/repository';
import { readFile, writeFile } from 'node:fs/promises';

// Run only against the disposable CI/development checkout, never a shared deployed application.
test('container serves deep links and refreshes mounted source changes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/teams');
  await expect(
    page.getByRole('heading', { name: 'Build the team for what’s next.' }),
  ).toBeVisible();
  await expect(page.getByText('PLANNING WORKSPACE', { exact: true })).toBeVisible();
  const path = 'src/ui/AppShell.tsx';
  const original = await readFile(path, 'utf8');
  expect(original).toContain('PLANNING WORKSPACE');
  try {
    await writeFile(path, original.replace('PLANNING WORKSPACE', 'DOCKER WATCH CHECK'));
    await expect(page.getByText('DOCKER WATCH CHECK', { exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(
      page.getByRole('heading', { name: 'Build the team for what’s next.' }),
    ).toBeVisible();
  } finally {
    await writeFile(path, original);
  }
  await expect(page.getByText('PLANNING WORKSPACE', { exact: true })).toBeVisible({
    timeout: 30000,
  });
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Build the team for what’s next.' }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('container calculates and compares portfolio inputs in background workers', async ({
  page,
}) => {
  const inputs = benchmarkFixture({ teams: 6 });
  const alternative = structuredClone(inputs);
  alternative.positions[0]!.annualSalary = 60000;
  const workspace = { id: 'review', name: 'Review', role: 'owner' };
  const plan = {
    workspaceId: workspace.id,
    revision: 1,
    kind: 'plan',
    createdAt: '',
    updatedAt: '',
  };
  const state = {
    workspace,
    scenarios: [
      { ...plan, id: 'baseline', name: 'Baseline', inputs },
      { ...plan, id: 'scenario', name: 'Alternative', inputs: alternative },
    ],
    audit: [],
  };
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), {
    key: LOCAL_KEY,
    value: JSON.stringify(state),
  });
  let workers = 0;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('worker', () => {
    workers++;
  });
  await page.goto('/scenarios');
  await expect(page.getByRole('cell', { name: '-$144,000', exact: true })).toBeVisible({
    timeout: 60000,
  });
  expect(workers).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});
