import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e-shared',
  fullyParallel: false,
  workers: 1,
  timeout: 180000,
  retries: 0,
  expect: { timeout: 10000 },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1440, height: 1100 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
  outputDir: 'test-results/shared',
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/shared', open: 'never' }]],
});
