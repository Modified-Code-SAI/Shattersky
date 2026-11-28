import { defineConfig, devices } from '@playwright/test';

const onBuildServer = process.env.CI !== undefined;

/**
 * The engine check: the simulation in Chrome's, Firefox's and Safari's own
 * JavaScript engines, compared with Node. It draws nothing, so it needs no
 * graphics card.
 *
 *   pnpm engines                      all three browsers
 *   pnpm engines --project chromium   one of them
 */
export default defineConfig({
  testDir: './browser',
  testMatch: 'engines.spec.ts',
  timeout: 600_000,
  forbidOnly: onBuildServer,
  reporter: onBuildServer ? [['github'], ['list']] : 'list',
  use: { baseURL: 'http://localhost:4174', trace: 'off' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    // Vite's guard against a second preview is off, as in the client's own
    // Playwright configuration, which says why.
    command:
      'pnpm exec vite build && pnpm exec vite preview --port 4174 --strictPort --bypass-lock',
    url: 'http://localhost:4174',
    reuseExistingServer: !onBuildServer,
    timeout: 120_000,
  },
});
