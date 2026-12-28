import { expect, test, type Page } from '@playwright/test';
import { LOCAL_KEY } from '../../src/data/repository';

async function stageRename(page: Page, name: string) {
  await page.getByRole('button', { name: 'Rename current plan' }).click();
  await page.getByRole('textbox', { name: 'Scenario name' }).fill(name);
}

test('two open demo tabs serialize saves, show the stale revision and recover the stored result', async ({
  page,
  context,
}) => {
  await page.goto('/scenarios');
  await stageRename(page, 'Accepted revision');
  const second = await context.newPage();
  await second.goto('/scenarios');
  await stageRename(second, 'Stale revision');

  // Hold the shared lock until both pages have submitted. This makes the race deterministic.
  const hold = page.evaluate(
    (key) =>
      navigator.locks.request(
        key,
        () =>
          new Promise<void>((resolve) => {
            window.addEventListener('release-demo-test', () => resolve(), { once: true });
          }),
      ),
    LOCAL_KEY,
  );
  const count = (kind: 'pending' | 'held') =>
    page.evaluate(
      async ({ key, kind }) =>
        (await navigator.locks.query())[kind]?.filter((lock) => lock.name === key).length,
      { key: LOCAL_KEY, kind },
    );
  try {
    await expect.poll(() => count('held')).toBe(1);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(() => count('pending')).toBe(1);
    await second.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(() => count('pending')).toBe(2);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(second.getByRole('dialog')).toBeVisible();
  } finally {
    await page.evaluate(() => {
      window.dispatchEvent(new Event('release-demo-test'));
    });
    await hold;
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(second.getByRole('dialog').getByRole('alert')).toContainText('REVISION_CONFLICT');
  await second.getByRole('button', { name: 'Close dialog' }).click();
  await expect(second.getByText('Save not confirmed', { exact: true })).toBeVisible();
  await expect(second.getByText('Saved locally', { exact: true })).toHaveCount(0);
  await second.getByRole('button', { name: 'Reload latest plan' }).click();
  await expect(second.getByText('Saved locally', { exact: true })).toBeVisible();
  await expect(
    second.getByRole('combobox', { name: 'Active scenario' }).locator('option:checked'),
  ).toHaveText('Accepted revision');
  const saved = await second.evaluate((key) => JSON.parse(localStorage.getItem(key)!), LOCAL_KEY);
  expect(saved.scenarios[0]).toMatchObject({ name: 'Accepted revision', revision: 2 });
  expect(saved.audit).toHaveLength(1);
  expect(saved.audit[0]).toMatchObject({ scenarioId: saved.scenarios[0].id, revision: 2 });
});
