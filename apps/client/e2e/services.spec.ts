/*
 * The buildings that do a job for their Warden, and the traps, in a skirmish:
 * re-arming a trap the rival set off, preparing an Invocation at the
 * Invocation Forge and casting it on a raid, a Launch Plate that shows which
 * way it throws, and the Research Spire.
 *
 * Time is passed with `skipTicks`, twenty ticks to a second. The Garrison
 * Hall needs Ascension tier III, which a skirmish's first Skystone does not
 * reach, so its panel is tested against the simulation in
 * `src/ui/services.test.ts` and not here.
 */
import { expect, type Page } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  holdClock,
  openTab,
  skipTicks,
  startPracticeMode,
  test,
  watchForErrors,
} from './helpers.ts';

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

/** Raises the Starheart to tier II, which takes thirty seconds of the match. */
async function ascend(page: Page): Promise<void> {
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE - 0.5);
  await page.getByTestId('upgrade').click();
  await skipTicks(page, seconds(30) + 2);
  await expect(page.getByTestId('log')).toContainText('You reached Ascension tier II.');
  // Let go of the Starheart.
  await clickOnGround(page, MIDDLE + 10.5, MIDDLE - 9.5);
  await expect(page.getByTestId('selection')).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Time is counted in ticks here, so the wall clock is kept out of the match.
  await holdClock(page);
  await startPracticeMode(page, 'menu-skirmish');
  await expect(page.getByTestId('piece-quarry')).toBeVisible();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
});

test('re-arms the traps that the rival set off, for a little Skystone', async ({ page }) => {
  const errors = watchForErrors(page);
  const log = page.getByTestId('log');
  const skystone = page.getByTestId('resource-skystone');

  // Both Snapmines, one behind the other, on the way from where the rival
  // lands to the Starheart. One hurts a squad of Kindlings and the next ends it.
  await openTab(page, 'walls');
  await page.getByTestId('piece-snapmine').click();
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE + 8.5);
  await expect(page.getByTestId('piece-snapmine')).toContainText('1/2');
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE + 7.5);
  await expect(page.getByTestId('piece-snapmine')).toContainText('2/2');
  await expect(skystone).toContainText('820');
  await expect(page.getByTestId('rearm')).toBeHidden();

  // The rival lands 202 seconds in and its squad walks into them.
  await skipTicks(page, seconds(208));
  await expect(log).toContainText('Your Snapmine went off.');
  await expect(page.getByTestId('sprung-count')).toHaveText('2 traps have gone off.');
  // Its Paragon fights on alone. He takes the Starheart, and some Skystone
  // with it, before the player's own Paragon fells him and the raid is over.
  await expect(log).not.toContainText('The raid on your stronghold is over.');
  await skipTicks(page, seconds(112));
  await expect(log).toContainText('The raid on your stronghold is over.');
  await expect(skystone).toContainText('656');
  await expect(page.getByTestId('sprung-snapmine')).toHaveText(['Gone off', 'Gone off']);

  // Clicked, a trap says the same.
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE + 8.5);
  await expect(page.getByTestId('selection')).toContainText('Snapmine');
  await expect(page.getByTestId('selection-weapon')).toContainText('Hidden until a raider comes');
  await expect(page.getByTestId('selection-sprung')).toBeVisible();

  const rearm = page.getByTestId('rearm-traps');
  await expect(rearm).toContainText('Re-arm all 2');
  await expect(rearm).toContainText('30');
  await rearm.click();
  await expect(log).toContainText('2 traps re-armed for 30 Skystone.');
  await expect(skystone).toContainText('626');
  await expect(page.getByTestId('rearm')).toBeHidden();
  await expect(page.getByTestId('sprung-snapmine')).toHaveCount(0);
  await expect(page.getByTestId('selection-sprung')).toBeHidden();

  expect(errors).toEqual([]);
});

test('prepares an Invocation at the Forge and casts it on the next raid', async ({ page }) => {
  const errors = watchForErrors(page);
  const log = page.getByTestId('log');
  const forgeCard = page.getByTestId('piece-invocationForge');
  await openTab(page, 'army');
  await expect(forgeCard).toBeDisabled();

  // A War Hall for a squad to raid with, while the Starheart ascends.
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 7.5, MIDDLE - 3.5);
  await ascend(page);

  await expect(forgeCard).toBeEnabled();
  await forgeCard.click();
  await clickOnGround(page, MIDDLE + 4.5, MIDDLE + 5.5);
  await expect(forgeCard).toContainText('1/1');
  await page.getByTestId('train-kindling').click();
  await skipTicks(page, seconds(15) + 2);
  await expect(log).toContainText(
    'The Invocation Forge is finished. Click it to prepare Invocations.',
  );

  // Its panel comes with the building.
  await clickOnGround(page, MIDDLE + 4.5, MIDDLE + 5.5);
  await expect(page.getByTestId('selection')).toContainText('Invocation Forge');
  const room = page.getByTestId('forge-room');
  await expect(room).toHaveText('0 of 2');
  const starstrike = page.getByTestId('prepare-starstrike');
  await expect(starstrike).toContainText('120');
  await expect(starstrike).toContainText('10s');
  await expect(page.getByTestId('prepared-starstrike')).toHaveText('×0');

  // Paid for at once, and ten seconds in the making.
  await expect(page.getByTestId('resource-aether')).toContainText('160');
  await starstrike.click();
  await expect(page.getByTestId('resource-aether')).toContainText('40');
  await expect(room).toHaveText('1 of 2');
  await expect(page.getByTestId('preparing')).toContainText('Preparing Starstrike');
  await expect(page.getByTestId('making-preparing')).toContainText('Preparing Starstrike');
  // What is left does not pay for another.
  await expect(page.getByTestId('prepare-mendingLight')).toBeDisabled();
  await skipTicks(page, seconds(10) + 2);
  await expect(log).toContainText('Starstrike is prepared.');
  await expect(page.getByTestId('prepared-starstrike')).toHaveText('×1');
  await expect(page.getByTestId('preparing')).toBeHidden();
  await expect(page.getByTestId('works')).toBeHidden();

  // When the truce ends it goes along on the raid.
  await skipTicks(page, seconds(128));
  await expect(page.getByTestId('phase')).toHaveText('Open war');
  await page.getByTestId('scout-1').click();
  await expect(page.getByTestId('clock')).toHaveText(/^Scout \d:\d\d$/);
  const card = page.getByTestId('invocation-starstrike');
  await expect(card).toContainText('×1');
  await skipTicks(page, seconds(15) + 2);
  await expect(page.getByTestId('clock')).toHaveText(/^Assault \d:\d\d$/);
  await card.click();
  await clickOnGround(page, MIDDLE, MIDDLE);
  await expect(log).toContainText('Starstrike was cast.');
  await expect(card).toContainText('×0');

  expect(errors).toEqual([]);
});

test('shows which way a Launch Plate throws, and what the Research Spire could raise', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const hint = page.getByTestId('hint');
  await ascend(page);

  // In hand, the hint says what the arrow on the ground is for.
  await openTab(page, 'walls');
  const plate = page.getByTestId('piece-launchPlate');
  await plate.click();
  await expect(hint).toContainText('It throws raiders the way the arrow points.');
  await page.keyboard.press('KeyR');
  await clickOnGround(page, MIDDLE + 0.5, MIDDLE + 10.5);
  await expect(plate).toContainText('1/2');
  await clickOnGround(page, MIDDLE + 0.5, MIDDLE + 10.5, 'right');

  // Standing, it can still be turned, with the button or the key.
  await clickOnGround(page, MIDDLE + 0.5, MIDDLE + 10.5);
  await expect(page.getByTestId('selection')).toContainText('Launch Plate');
  await expect(page.getByTestId('selection-front')).toContainText('Turn it to aim');
  await expect(hint).toContainText('R to turn it');
  await page.keyboard.press('KeyR');
  await page.getByTestId('rotate').click();
  await expect(page.getByTestId('selection')).toContainText('Launch Plate');

  // The Research Spire lists the troops and the Invocations of the tier.
  await openTab(page, 'army');
  const spire = page.getByTestId('piece-researchSpire');
  await spire.click();
  await clickOnGround(page, MIDDLE - 4.5, MIDDLE + 5.5);
  await expect(spire).toContainText('1/1');
  await skipTicks(page, seconds(15) + 2);
  await expect(page.getByTestId('log')).toContainText(
    'The Research Spire is finished. Click it to research.',
  );
  await clickOnGround(page, MIDDLE - 4.5, MIDDLE + 5.5);
  await expect(page.getByTestId('selection')).toContainText('Research Spire');
  await expect(page.getByTestId('research')).toBeVisible();
  for (const subject of ['kindling', 'glintshot', 'cragback', 'starstrike', 'mendingLight']) {
    await expect(page.getByTestId(`level-${subject}`)).toHaveText('Lv 1');
  }
  // Every troop has a level for each tier, and its card says what the next one costs.
  await expect(page.getByTestId('research-note')).toBeHidden();
  await expect(page.getByTestId('research-kindling')).toContainText('120');
  await expect(page.getByTestId('research-kindling')).toContainText('30s');
  // Invocations also have upgrade levels whose cost and research time are listed.
  await expect(page.getByTestId('research-starstrike')).toContainText('240');
  await expect(page.getByTestId('research-starstrike')).toContainText('30s');

  expect(errors).toEqual([]);
});
