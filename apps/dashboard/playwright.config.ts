import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173/byetevinn/',
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'pnpm --filter @byetevinn/dashboard preview:app -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173/byetevinn/',
    reuseExistingServer: !process.env['CI'],
    timeout: 30_000,
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
});
