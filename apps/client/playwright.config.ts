import { defineConfig, devices } from '@playwright/test';

const onBuildServer = process.env.CI !== undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  forbidOnly: onBuildServer,
  retries: onBuildServer ? 1 : 0,
  reporter: onBuildServer ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions: {
          // Machines without a graphics card draw in software, so the 3D view
          // still starts on the build server.
          args: [
            '--enable-unsafe-swiftshader',
            '--use-angle=swiftshader',
            '--ignore-gpu-blocklist',
          ],
        },
      },
    },
  ],
  // The tests run against the finished build, the same files that go to GitHub Pages.
  webServer: {
    command: 'pnpm exec vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !onBuildServer,
    timeout: 60_000,
  },
});
