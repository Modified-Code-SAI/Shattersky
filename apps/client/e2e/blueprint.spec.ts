/*
 * The saved blueprint in a match: "Build next" builds the next piece of it
 * that the Warden has the means for, and says what it waits for otherwise.
 *
 * The blueprint is put into the browser's storage as the builder would save
 * it. Saving one in the builder is covered by `build.spec.ts`.
 */
import { expect } from '@playwright/test';
import { holdClock, skipTicks, startPracticeMode, test, watchForErrors } from './helpers.ts';

/** What the skirmish starts with, where it stands, and three pieces more. */
const BLUEPRINT = {
  tier: 1,
  layout: [
    { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
    { type: 'musterField', tile: { tx: 14, ty: 20 }, facing: 0, level: 1 },
    { type: 'skyDock', tile: { tx: 28, ty: 20 }, facing: 0, level: 1 },
    { type: 'paragonSanctum', tile: { tx: 25, ty: 13 }, facing: 0, level: 1 },
    { type: 'quarry', tile: { tx: 26, ty: 25 }, facing: 0, level: 1 },
    { type: 'warHall', tile: { tx: 20, ty: 13 }, facing: 0, level: 1 },
    { type: 'boltTurret', tile: { tx: 18, ty: 27 }, facing: 0, level: 1 },
  ],
};

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

test('follows the saved blueprint in a match, one piece at a time', async ({ page }) => {
  const errors = watchForErrors(page);
  // The game reads its blueprint when it starts, so the blueprint is put into
  // the storage before the page's own code runs. Loading the page, saving the
  // blueprint and loading the page again would leave a page that is still
  // fetching its models, and Safari's engine reports every fetch that is cut
  // off that way as an error of the page.
  await page.addInitScript(
    `localStorage.setItem('shattersky.blueprint.v1', ${JSON.stringify(JSON.stringify(BLUEPRINT))})`,
  );
  await page.goto('./');
  await holdClock(page);
  await startPracticeMode(page, 'menu-skirmish');
  await expect(page.getByTestId('phase')).toHaveText('Founding');

  // The Quarry comes first, with its price.
  const next = page.getByTestId('build-next');
  await expect(next).toContainText('Build next: Quarry');
  await expect(next).toContainText('80');
  await next.click();
  await expect(page.getByTestId('work-quarry')).toBeVisible();
  await expect(page.getByTestId('resource-skystone')).toContainText('820');

  // The War Hall, by its key. That takes the second Wisp.
  await expect(next).toContainText('Build next: War Hall');
  await page.keyboard.press('KeyN');
  await expect(page.getByTestId('work-warHall')).toBeVisible();

  // The turret has to wait for a Wisp, and the button says so.
  await expect(next).toContainText('Build next: Bolt Turret');
  await expect(next).toBeDisabled();
  await expect(page.getByTestId('build-next-why')).toContainText('Wisps');

  // Eight seconds later the Quarry is done, and the turret can be built.
  await skipTicks(page, seconds(8) + 2);
  await expect(next).toBeEnabled();
  await next.click();
  await expect(page.getByTestId('work-boltTurret')).toBeVisible();
  // With that the blueprint is built, and the button has nothing more to offer.
  await expect(next).toBeHidden();

  expect(errors).toEqual([]);
});
