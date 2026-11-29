import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e-docker',
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:8081',
    viewport: { width: 1440, height: 1100 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'docker compose up --no-build app',
    url: 'http://127.0.0.1:8081',
    timeout: 300000,
    reuseExistingServer: false,
  },
  outputDir: 'test-results/docker',
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/docker', open: 'never' }]],
});
