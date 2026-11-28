import { expect } from '@playwright/test';
import { test, watchForErrors } from './helpers.ts';

test('shows the placeholder island and plays a raid', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./?seed=1');

  // The 3D view started, on WebGPU or on the WebGL 2 fallback.
  await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);
  // This browser reaches the same checksum as every other machine.
  await expect(page.getByTestId('selfcheck')).toHaveText('passed');

  // The simulation is running, squads land, and something falls.
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()))
    .toBeGreaterThan(40);
  await expect
    .poll(async () => Number(await page.getByTestId('units').textContent()))
    .toBeGreaterThan(0);
  await expect(page.getByTestId('destroyed')).not.toHaveText(/^0 of/, { timeout: 60_000 });

  expect(errors).toEqual([]);
});

test('lets the player land a squad on the landing ring', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);

  const kindling = page.getByTestId('squad-kindling');
  await expect(kindling).toContainText('×3');
  await kindling.click();
  await expect(kindling).toHaveClass(/selected/);

  // The near side of the sandy ring, below the middle of the view. The camera
  // only turns about the island's middle, so this spot is always on the ring.
  await page.locator('#scene').click({ position: { x: 640, y: 612 } });
  await expect(kindling).toContainText('×2');
  await expect(page.getByTestId('log')).toContainText('A Kindling squad landed.');
  // Five Kindlings to a squad. The defender's Paragon is on the island too.
  await expect
    .poll(async () => Number(await page.getByTestId('units').textContent()))
    .toBeGreaterThanOrEqual(5);

  // A click in the middle of the island is not on the ring, so nothing lands.
  await page.locator('#scene').click({ position: { x: 640, y: 430 } });
  await expect(page.getByTestId('log')).toContainText('Squads can only land on the sandy ring.');
  await expect(kindling).toContainText('×2');

  expect(errors).toEqual([]);
});

test('falls back to WebGL 2 when asked to', async ({ page, browserName }) => {
  // Known, and put up with for now: Firefox on a Mac takes 60 to 90 seconds to
  // start on WebGL 2, where every other browser takes a few. It plays the game
  // on WebGPU there, so few players meet this. It still has to start, so the
  // test waits longer for it instead of leaving it out. See "Known slow
  // start" in docs/testing.md.
  const slowToStart = browserName === 'firefox' && process.platform === 'darwin';
  if (slowToStart) test.setTimeout(300_000);

  await page.goto('./?webgl');
  await expect(page.getByTestId('backend')).toHaveText(
    'WebGL 2',
    slowToStart ? { timeout: 180_000 } : undefined,
  );
  await expect(page.getByTestId('selfcheck')).toHaveText('passed');
});
