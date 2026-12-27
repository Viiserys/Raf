import { defineConfig } from '@playwright/test';

/** Android (.apk) testleri: emülatör/cihazda kurulu Raf'ın WebView'u. */
export default defineConfig({
  testDir: 'e2e',
  testMatch: ['**/android.spec.ts'],
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', trace: 'off' },
  webServer: [
    { command: 'npm run preview', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
  ],
});
