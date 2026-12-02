// Playwright config used only by App Test Kit (DALDAL v2, cloud mode on `npm run dev` + local Supabase).
// Run: APP_TEST_KIT_BASE_URL=http://localhost:5173 npx playwright test -c playwright.app-test-kit.config.ts
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.APP_TEST_KIT_BASE_URL || 'http://localhost:5173';

export default defineConfig({
  testDir: './tests/app-test-kit',
  outputDir: './.app-test-kit/test-results',
  timeout: 60_000,
  // creates atk-*@example.com users + shops in the LOCAL Supabase only (see _setup.ts)
  globalSetup: './tests/app-test-kit/_setup.ts',
  expect: { timeout: 10_000 },
  retries: 1, // a test that passes on retry is reported as "flaky"
  workers: 1, // shared shop A document (revision CAS); keep serial
  fullyParallel: false,
  reporter: [
    ['list'],
    ['json', { outputFile: './.app-test-kit/report.json' }],
  ],
  use: {
    baseURL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
    acceptDownloads: true,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Uncomment to also test on a phone-sized screen:
    // { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
