import type { Page } from '@playwright/test';

/** Collects anything the page reports as an error. */
export function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

export interface CameraView {
  focusX: number;
  focusZ: number;
  yaw: number;
  distance: number;
  tilt: number;
}

/*
 * The game offers scripts a few questions on `window.shattersky`: see
 * `TestHooks` in `src/game/game.ts`. They are asked here as text, because
 * these tests are checked without the browser's own types.
 */

/** Where a spot on the ground is in the window. `x` and `z` are in tiles. */
export async function screenOf(
  page: Page,
  x: number,
  z: number,
): Promise<{ x: number; y: number }> {
  const spot = await page.evaluate<{ x: number; y: number } | null>(
    `window.shattersky.screenOf(${x}, ${z})`,
  );
  if (spot === null) throw new Error(`The spot ${x}, ${z} is not on screen.`);
  return spot;
}

export function cameraView(page: Page): Promise<CameraView> {
  return page.evaluate<CameraView>('window.shattersky.cameraView()');
}

/** The size of one `rem`, which follows the "Interface size" setting. */
export async function remSize(page: Page): Promise<number> {
  const size = await page.evaluate<string>('getComputedStyle(document.documentElement).fontSize');
  return Number.parseFloat(size);
}

/** The middle of every island, in tiles. */
export const MIDDLE = 22;

/** Presses the mouse at one spot on the ground, moves through the others, and lets go. */
export async function dragOnGround(
  page: Page,
  spots: readonly (readonly [number, number])[],
): Promise<void> {
  const [first, ...rest] = spots;
  if (first === undefined) return;
  const start = await screenOf(page, first[0], first[1]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const [x, z] of rest) {
    const next = await screenOf(page, x, z);
    await page.mouse.move(next.x, next.y, { steps: 8 });
  }
  await page.mouse.up();
}

export async function clickOnGround(
  page: Page,
  x: number,
  z: number,
  button: 'left' | 'right' = 'left',
): Promise<void> {
  const spot = await screenOf(page, x, z);
  await page.mouse.click(spot.x, spot.y, { button });
}
