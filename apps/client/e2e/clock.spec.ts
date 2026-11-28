/*
 * The match keeps real time however slowly the machine draws.
 *
 * These tests hand the page its frames themselves: each one says when a frame
 * is drawn and what time it is told. Nothing here depends on how fast the
 * machine running the test is, and the slow frame modes of `helpers.ts` do
 * not reach these pages, because the frames are taken over after them.
 */
import { expect, type Page } from '@playwright/test';
import { test } from './helpers.ts';

/** Takes the page's frames away from the browser. `drawFrame` then draws one. */
async function takeOverFrames(page: Page): Promise<void> {
  await page.addInitScript(`{
    let waiting = [];
    window.requestAnimationFrame = (callback) => waiting.push(callback);
    window.drawFrame = (time) => {
      const callbacks = waiting;
      waiting = [];
      for (const callback of callbacks) callback(time);
    };
  }`);
}

/** Draws one frame, told that the time is `time` milliseconds. */
async function drawFrame(page: Page, time: number): Promise<void> {
  await page.evaluate(`window.drawFrame(${time})`);
}

async function tick(page: Page): Promise<number> {
  return Number(await page.getByTestId('tick').textContent());
}

test.beforeEach(async ({ page }) => {
  await takeOverFrames(page);
  await page.goto('./?seed=1');
  // The game is ready, and waits for its first frame. Nothing is on the page before it.
  await expect.poll(() => page.evaluate('window.shattersky !== undefined')).toBe(true);
  // The first frame only starts the clock.
  await drawFrame(page, 1000);
  await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);
  expect(await tick(page)).toBe(0);
});

// The build server draws a frame every second or two when it is busy. The
// match once moved on a quarter of a second a frame at most, so there it ran
// at a fraction of its speed, and a raid that brings its first building down
// in eleven seconds had not done so after a minute.
test('runs twenty ticks for every second that passed, however few frames were drawn', async ({
  page,
}) => {
  await drawFrame(page, 3000);
  expect(await tick(page)).toBe(40);
  await drawFrame(page, 3100);
  expect(await tick(page)).toBe(42);
  await drawFrame(page, 4600);
  expect(await tick(page)).toBe(72);
});

test('plays the raid at full speed with one frame a second, until a building falls', async ({
  page,
}) => {
  const destroyed = page.getByTestId('destroyed');
  await expect(destroyed).toHaveText(/^0 of/);
  // The whole raid is over in forty seconds, so something has fallen well before.
  let frames = 0;
  while (frames < 40 && ((await destroyed.textContent()) ?? '').startsWith('0 of')) {
    frames += 1;
    await drawFrame(page, 1000 + frames * 1000);
  }
  expect(frames).toBeLessThan(40);
  expect(await tick(page)).toBe(frames * 20);
});

test('cuts a stall of a minute down to five seconds of the match', async ({ page }) => {
  await drawFrame(page, 61_000);
  expect(await tick(page)).toBe(100);
  await drawFrame(page, 61_050);
  expect(await tick(page)).toBe(101);
});

test('ignores a frame told an earlier time than the frame before', async ({ page }) => {
  await drawFrame(page, 2000);
  expect(await tick(page)).toBe(20);
  await drawFrame(page, 1500);
  expect(await tick(page)).toBe(20);
  await drawFrame(page, 1600);
  expect(await tick(page)).toBe(22);
});
