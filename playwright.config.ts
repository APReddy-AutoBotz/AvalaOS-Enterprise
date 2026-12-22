import { defineConfig, devices } from '@playwright/test';
import { CSP_REPORTS_FILE } from './tests/e2e/cspReports.ts';

// Browser tests for the process journey. They build the app with the in-browser store
// (VITE_JOURNEY_STORE=memory) so they need no server; database rules are tested in supabase/tests.
export default defineConfig({
  testDir: 'tests/e2e',
  // Every page runs under the site's content security policy; the run fails on a breach no test made on
  // purpose (tests/e2e/cspReports.ts, the preview server's reports in vite.config.ts).
  globalSetup: './tests/e2e/cspSetup.ts',
  globalTeardown: './tests/e2e/cspTeardown.ts',
  outputDir: 'test-results/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // In CI the tests run in parts (.github/workflows/ci.yml, domain/site/e2eParts.ts): each part keeps a blob, merged
  // into one HTML report afterwards, and a JSON report of its own, from which the last job proves each test ran once.
  reporter: process.env.CI
    ? process.env.PLAYWRIGHT_PART
      ? [['list'], ['blob'], ['json', { outputFile: `test-results/parts/part-${process.env.PLAYWRIGHT_PART}.json` }]]
      : [['list'], ['html', { open: 'never' }]]
    : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  // Chromium is the browser CI runs on every change (.github/workflows/ci.yml names it). Firefox and WebKit (Safari's
  // engine) run in their own workflow (.github/workflows/other-browsers.yml), not required, so what fails in them is
  // known before it is fixed (the 50-item check's item 48, 19 December 2026). Locally, name the browser:
  // `npx playwright test --project=chromium`.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Their test browsers run the same steps several times slower than Chrome (WebKit's also at twice the pixels, as
    // Safari on a Retina screen), so a test gets 90 seconds there; the run of 20 December 2026 timed out on tests that
    // were still moving.
    { name: 'firefox', timeout: 90_000, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', timeout: 90_000, use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npm run build:e2e && npx vite preview --outDir dist-e2e --host 127.0.0.1 --port 4173 --strictPort',
    env: { VITE_JOURNEY_STORE: 'memory', CSP_REPORTS_FILE },
    url: 'http://127.0.0.1:4173/signin',
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
