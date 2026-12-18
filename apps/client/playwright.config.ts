import { defineConfig, devices } from '@playwright/test';

const onBuildServer = process.env.CI !== undefined;

/**
 * Set SHATTERSKY_URL to run the same tests against a published copy of the
 * game instead of the one built here, for example the play link:
 *
 *   SHATTERSKY_URL=https://modified-code-sai.github.io/Shattersky/ npm run test:e2e
 *
 * The address must end in a slash.
 */
const publishedUrl = process.env.SHATTERSKY_URL;

/**
 * Set E2E_BROWSERS=all to run in Firefox and Safari's engine as well as
 * Chrome's. The nightly check does. Pull requests test Chrome only.
 */
const everyBrowser = process.env.E2E_BROWSERS === 'all';

/**
 * Set E2E_GPU=1 on a machine with a graphics card to let Chrome use it,
 * through the full browser instead of the cut-down test one. That is how
 * WebGPU gets tested. Without it Chrome draws in software, which works
 * anywhere.
 */
const realGpu = process.env.E2E_GPU === '1';

/**
 * Set E2E_FIREFOX_WINDOW=1 to open Firefox in a window instead of out of
 * sight. The nightly check does.
 *
 * On Linux with no graphics card that is the only way Firefox will draw 3D:
 * out of sight it finds no way to draw at all ("Exhausted GL driver
 * options"). Run the tests under `xvfb-run`, which gives it a pretend screen.
 *
 * On a macOS build server Firefox out of sight draws without the graphics
 * card, so slowly that the game takes over half a minute to start and every
 * test runs out of time.
 */
const firefoxInWindow = process.env.E2E_FIREFOX_WINDOW === '1';

const viewport = { width: 1280, height: 800 };

export default defineConfig({
  testDir: './e2e',
  timeout: 150_000,
  expect: { timeout: 30_000 },
  forbidOnly: onBuildServer,
  retries: onBuildServer ? 1 : 0,
  // The list names each test and how long it took, which is what shows a
  // browser that has become too slow.
  reporter: onBuildServer ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: publishedUrl ?? 'http://localhost:4173',
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: realGpu
        ? { ...devices['Desktop Chrome'], viewport, channel: 'chromium' }
        : {
            ...devices['Desktop Chrome'],
            viewport,
            launchOptions: {
              ...(process.env.E2E_CHROMIUM_EXECUTABLE !== undefined
                ? { executablePath: process.env.E2E_CHROMIUM_EXECUTABLE }
                : {}),
              // Machines without a graphics card draw in software, so the 3D
              // view still starts on the build server.
              args: [
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--ignore-gpu-blocklist',
              ],
            },
          },
    },
    ...(everyBrowser
      ? [
          {
            name: 'firefox',
            use: {
              ...devices['Desktop Firefox'],
              viewport,
              headless: !firefoxInWindow,
              launchOptions: {
                // On a machine with no graphics card Firefox refuses WebGL 2
                // ("AllowWebgl2:false restricts context creation on this
                // system"). This tells it to draw in software instead, as the
                // flags above do for Chrome.
                firefoxUserPrefs: { 'webgl.force-enabled': true },
              },
            },
          },
          { name: 'webkit', use: { ...devices['Desktop Safari'], viewport } },
        ]
      : []),
  ],
  // The tests run against the finished build, the same files that go to GitHub Pages.
  ...(publishedUrl === undefined
    ? {
        webServer: {
          // The port is fixed and must be free, which already stops two copies
          // at once. Vite's own guard against a second copy is turned off: it
          // can take a preview that was stopped a moment ago for one still
          // running, and then refuses to start.
          command: 'npx vite preview --port 4173 --strictPort --bypass-lock',
          url: 'http://localhost:4173',
          reuseExistingServer: !onBuildServer,
          timeout: 60_000,
        },
      }
    : {}),
});
