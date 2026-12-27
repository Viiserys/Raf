import { defineConfig } from '@playwright/test';

/** Masaüstü (.exe) testleri: paketlenmiş Electron uygulaması. */
export default defineConfig({
  testDir: 'e2e',
  testMatch: ['**/electron.spec.ts'],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: [
    { command: 'npm run preview', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
  ],
});
