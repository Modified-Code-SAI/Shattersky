import { defineConfig, devices } from '@playwright/test';

const onBuildServer = process.env.CI !== undefined;

/**
 * The performance and visual checks, run in the real game.
 *
 *   pnpm perf        frame time, draw calls and triangles against the budgets
 *   pnpm visual      still pictures compared with the approved reference
 *
 * Two settings choose where and how they run:
 *
 * - SHATTERSKY_URL: a published copy of the game to test, such as the play
 *   link, instead of the client built here. Must end in a slash.
 * - SHATTERSKY_GPU=1: use the installed Chrome with a window, on this
 *   machine's real graphics card, at 1920 by 1080. Without it the checks use
 *   the test browser and draw in software, which works anywhere.
 */
const publishedUrl = process.env.SHATTERSKY_URL;
const onRealGpu = process.env.SHATTERSKY_GPU === '1';

export default defineConfig({
  testDir: './browser',
  testMatch: ['perf.spec.ts', 'visual.spec.ts'],
  outputDir: './reports/test-results',
  timeout: 300_000,
  expect: { timeout: 30_000 },
  workers: 1,
  forbidOnly: onBuildServer,
  reporter: onBuildServer ? [['github'], ['list']] : 'list',
  // The approved reference pictures. They belong to one machine's graphics
  // card, so they are kept beside the checks on that machine, not committed.
  snapshotPathTemplate: `${process.env.SHATTERSKY_VISUAL_DIR ?? './visual-reference'}/{arg}{ext}`,
  use: {
    baseURL: publishedUrl ?? 'http://localhost:4173',
    trace: 'off',
  },
  projects: [
    onRealGpu
      ? {
          name: 'real-gpu',
          use: {
            ...devices['Desktop Chrome'],
            channel: process.env.SHATTERSKY_BROWSER ?? 'chrome',
            headless: false,
            viewport: { width: 1920, height: 1080 },
          },
        }
      : {
          name: 'software',
          use: {
            ...devices['Desktop Chrome'],
            viewport: { width: 1280, height: 800 },
            launchOptions: {
              args: [
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--ignore-gpu-blocklist',
              ],
            },
          },
        },
  ],
  ...(publishedUrl === undefined
    ? {
        webServer: {
          // Vite's guard against a second preview is off, as in the client's
          // own Playwright configuration, which says why.
          command:
            'npm exec --workspace=@shattersky/client -- vite preview --port 4173 --strictPort --bypass-lock',
          url: 'http://localhost:4173',
          reuseExistingServer: !onBuildServer,
          timeout: 60_000,
        },
      }
    : {}),
});
