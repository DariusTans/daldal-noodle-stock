// Playwright config used only by tf-kit.
// Run: TF_BASE_URL=http://localhost:3000 npx playwright test -c playwright.tf.config.ts
// Full E2E: TF_RUN_KIND=full (records video, no retries so failures are reported as they are)
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.TF_BASE_URL || 'http://localhost:3000';
const full = process.env.TF_RUN_KIND === 'full';

export default defineConfig({
  testDir: './tests/tf/browser',
  outputDir: './.tf-kit/test-results',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  retries: full ? 0 : 1, // outside full runs, a test that passes on retry is reported as "ผลไม่นิ่ง"
  workers: 2,
  fullyParallel: false,
  reporter: [
    ['list'],
    ['json', { outputFile: './.tf-kit/report-playwright.json' }],
  ],
  use: {
    baseURL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: full ? 'on' : 'off',
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
