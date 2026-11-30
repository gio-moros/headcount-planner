import { test, expect } from '@playwright/test';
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
