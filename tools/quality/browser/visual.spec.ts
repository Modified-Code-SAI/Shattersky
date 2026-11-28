/**
 * The visual check: still pictures of the game at fixed moments, compared
 * with the reference pictures taken when the look was approved.
 *
 *   pnpm visual             compare with the reference
 *   pnpm visual:approve     make what the game looks like now the reference
 *
 * The pictures only mean something on the machine whose graphics card took
 * the reference, so this runs on the owner's PC with SHATTERSKY_GPU=1. See
 * "Visual review" in docs/testing.md. Without a graphics card it still runs,
 * drawing in software, which is enough to prove the check itself works.
 *
 * To get the same picture every time, the test takes over the page's clock
 * and moves it forward by hand. The game's frame loop then draws exactly the
 * same frames on every run, whatever the speed of the machine.
 */
import { expect, test, type Page } from '@playwright/test';
import { ON_REAL_GPU, graphicsOf, openGame, qualityOr, reportPath } from './game.ts';

/**
 * The quality the pictures are taken at. On a real graphics card it is High,
 * the preset the look is approved at. A machine that draws in software would
 * take a second over each High frame, and it is only there to prove the check
 * works, so it draws at Low. SHATTERSKY_QUALITY chooses another. The reference
 * pictures and the run compared with them must be taken at the same one.
 */
const QUALITY = qualityOr(ON_REAL_GPU ? 'high' : 'low');

interface Shot {
  readonly name: string;
  /** How far into the scene the picture is taken. */
  readonly atMs: number;
}

/** The moments pictured, in order. One scene is played through once. */
const SCENE = './?seed=1';
const SHOTS: readonly Shot[] = [
  { name: 'raid-opening', atMs: 1500 },
  { name: 'raid-landings', atMs: 6000 },
  { name: 'raid-battle', atMs: 13_000 },
];

/** Moves the page's clock on, a little at a time so no single step runs long. */
async function runFor(page: Page, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 500) await page.clock.runFor(Math.min(500, left));
}

test('the game looks like the approved reference', async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  // The same date every run, in case anything on the page shows it.
  await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
  await openGame(page, SCENE, QUALITY);

  // The interface changes far more often than the look of the world, and has
  // its own tests. The pictures are of the 3D view alone.
  await page.addStyleTag({ content: '#hud { visibility: hidden !important; }' });

  let clock = 0;
  for (const shot of SHOTS) {
    await runFor(page, shot.atMs - clock);
    clock = shot.atMs;
    // Always kept, so the pictures can be looked at whether or not they match.
    await page.screenshot({ path: reportPath('visual', `${shot.name}.png`) });
    await expect
      .soft(page, `${shot.name}, ${shot.atMs / 1000} s into the scene`)
      .toHaveScreenshot(`${shot.name}.png`, { maxDiffPixelRatio: 0.005 });
  }

  const graphics = await graphicsOf(page);
  testInfo.annotations.push({
    type: 'drawn with',
    description: `the ${QUALITY} preset, ${graphics.backend} on ${graphics.renderer}`,
  });
});
