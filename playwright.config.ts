import { defineConfig, devices } from '@playwright/test';

/** Kabul testleri üretim derlemesine karşı çalışır (CSP + service worker etkin). Önce: npm run build */
export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['**/electron.spec.ts', '**/android.spec.ts'],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    acceptDownloads: true,
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run preview',
      url: 'http://localhost:4173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
