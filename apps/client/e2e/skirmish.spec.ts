/*
 * The skirmish: a match with an economy, played alone against a rival whose
 * moves are scripted. Building costs Skystone and takes a Wisp and some time,
 * squads are trained at the War Hall, and the skyship raids the rival.
 *
 * Time is passed with `skipTicks`, twenty ticks to a second, so nothing here
 * waits for a build time or for the truce to end. The match clock is held
 * (`holdClock`), so that is the only way time passes: a test that counted
 * ticks while the wall clock ran too failed on a busy build server, where
 * seconds went by between two of its steps.
 */
import { expect, type Page } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  holdClock,
  openTab,
  skipTicks,
  test,
  watchForErrors,
} from './helpers.ts';

/** How many Wisps are free to build, of how many there are. */
async function expectWisps(page: Page, free: number, total: number): Promise<void> {
  await expect(page.getByTestId('wisps')).toHaveAttribute(
    'title',
    `Wisps: ${free} of ${total} free to build`,
  );
}

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Time is counted in ticks here, so the wall clock is kept out of the match.
  await holdClock(page);
  await page.getByTestId('menu-skirmish').click();
  // A match opens its drawer at the economy: a Quarry is the first thing to build.
  await expect(page.getByTestId('tab-economy')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('piece-quarry')).toBeVisible();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
});

test('builds for Skystone with a Wisp, and shows the work until it is done', async ({ page }) => {
  const errors = watchForErrors(page);
  const skystone = page.getByTestId('resource-skystone');
  await expectWisps(page, 2, 2);
  await expect(skystone).toContainText('900');

  // The card says what it costs and how long it takes.
  const quarry = page.getByTestId('piece-quarry');
  await expect(quarry).toContainText('80');
  await expect(quarry).toContainText('8s');
  await quarry.click();
  await clickOnGround(page, MIDDLE + 4.5, MIDDLE + 3.5);
  await expect(quarry).toContainText('1/2');
  await expect(skystone).toContainText('820');
  await expectWisps(page, 1, 2);
  await expect(page.getByTestId('works')).toContainText('Building the Quarry');
  await expect(page.getByTestId('work-quarry')).toBeVisible();

  // The second Wisp goes to a War Hall. With none left, a turret has to wait.
  await openTab(page, 'army');
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 7.5, MIDDLE - 3.5);
  await expectWisps(page, 0, 2);
  // A wall needs no Wisp.
  await openTab(page, 'walls');
  await expect(page.getByTestId('piece-wall')).toBeEnabled();
  await openTab(page, 'defense');
  await expect(page.getByTestId('piece-boltTurret')).toBeDisabled();

  // Eight seconds later the Quarry is done, and its Wisp is free again.
  await skipTicks(page, seconds(8) + 2);
  await expect(page.getByTestId('log')).toContainText('The Quarry is finished.');
  await expectWisps(page, 1, 2);
  await expect(page.getByTestId('piece-boltTurret')).toBeEnabled();
  await expect(page.getByTestId('work-quarry')).toBeHidden();
  await skipTicks(page, seconds(4));
  await expect(page.getByTestId('log')).toContainText('The War Hall is finished.');
  await expect(page.getByTestId('works')).toBeHidden();

  expect(errors).toEqual([]);
});

test('shows every troop in the army list with its picture and its sign', async ({ page }) => {
  const army = page.getByTestId('army');
  // A whole card, one to a row, for each troop of this tier: no name is cut short.
  await expect(page.getByTestId('train-kindling')).toContainText('Kindling');
  await expect(page.getByTestId('train-glintshot')).toContainText('Glintshot');
  await expect(page.getByTestId('train-glintshot')).toHaveClass(/train-card/);
  // The troops of later tiers are small, a row to a tier, with the rest under the pointer.
  const manta = page.getByTestId('later-tier-3').getByTestId('train-thunderManta');
  await expect(manta).toHaveAttribute('aria-label', 'Thunder Manta. Unlocks at tier III.');
  await expect(manta).toHaveAttribute(
    'aria-description',
    /^Thunder Manta\. Air bomber\. .*Unlocks at tier III\.$/,
  );
  await expect(manta).toHaveClass(/later-troop/);
  // More troops wait than can be trained: the count is the game data's to change.
  expect(await page.getByTestId('later-troops').locator('.later-troop').count()).toBeGreaterThan(
    await army.locator('.train-card').count(),
  );
  const pictures = army.locator('.portrait');
  const count = await pictures.count();
  expect(count).toBeGreaterThanOrEqual(8);
  for (let i = 0; i < count; i++) {
    // A file that did not load has no size of its own: the pictures are saved 192 pixels wide.
    await expect(pictures.nth(i).locator('img')).toHaveJSProperty('naturalWidth', 192);
  }
  await expect(page.getByTestId('sign-tuskram')).toHaveAttribute('data-meaning', 'Breaks walls');
  await expect(page.getByTestId('sign-thunderManta')).toHaveAttribute(
    'data-meaning',
    'Flies over walls',
  );
  await expect(page.getByTestId('train-vaulter')).toHaveAttribute(
    'aria-description',
    /Jumps over walls/,
  );

  // Resting the pointer on a troop opens what it is for, beside the panel and not cut off by it.
  const kindling = page.getByTestId('train-kindling');
  const tip = page.getByTestId('tip');
  await kindling.hover();
  await expect(tip).toContainText('A pack of small, quick fighters');
  await expect(tip).toContainText('Weak against:');
  await expect(tip).toContainText('War Hall');
  const box = await tip.boundingBox();
  const card = await kindling.boundingBox();
  if (box === null || card === null) throw new Error('Nothing to measure.');
  expect(box.x + box.width).toBeLessThanOrEqual(card.x);
  expect(box.x).toBeGreaterThanOrEqual(0);
});

test('raises the Starheart to the next Ascension tier', async ({ page }) => {
  await expect(page.getByTestId('structure-count')).toHaveText('4 of 18 buildings');
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE - 0.5);
  const selection = page.getByTestId('selection');
  await expect(selection).toContainText('Starheart');
  const upgrade = page.getByTestId('upgrade');
  await expect(upgrade).toContainText('Ascend to tier II');
  await expect(upgrade).toContainText('300');
  await expect(upgrade).toContainText('30s');
  await expect(selection).toContainText('the Cragback');

  await upgrade.click();
  await expect(page.getByTestId('selection-work')).toContainText('Ascending');
  await expect(upgrade).toBeHidden();
  await expect(page.getByTestId('resource-skystone')).toContainText('600');
  await expectWisps(page, 1, 2);

  // Until then the Cragback is small, in the row of its tier.
  await expect(page.getByTestId('later-tier-2').getByTestId('train-cragback')).toBeDisabled();

  await skipTicks(page, seconds(30) + 2);
  await expect(page.getByTestId('log')).toContainText('You reached Ascension tier II.');
  // The new tier's troops move up among the whole cards, and their row goes.
  await expect(page.getByTestId('train-cragback')).toContainText('Cragback');
  await expect(page.getByTestId('later-tier-2')).toHaveCount(0);
  await expect(page.getByTestId('later-tier-3')).toBeAttached();
  await expect(page.getByTestId('structure-count')).toHaveText('4 of 28 buildings');
  await expectWisps(page, 3, 3);
  await expect(upgrade).toContainText('Ascend to tier III');
});

test('trains a squad, raids the rival when the truce ends, and flies home', async ({ page }) => {
  const errors = watchForErrors(page);
  const log = page.getByTestId('log');
  const train = page.getByTestId('train-kindling');
  const launch = page.getByTestId('scout-1');

  // No War Hall, no army. And Founding is a truce.
  await expect(train).toBeDisabled();
  await expect(page.getByTestId('army-why')).toContainText('War Hall');
  // The Siege Tortoise waits for tier V. It takes the siege slot, and its panel
  // comes with the first one that stands ready.
  const lastTier = page.getByTestId('later-tier-5');
  await expect(lastTier).toContainText('Tier V');
  const tortoise = lastTier.getByTestId('train-siegeTortoise');
  await expect(tortoise).toBeDisabled();
  await expect(tortoise).toHaveAttribute('aria-description', /the siege slot and no army capacity/);
  await expect(page.getByTestId('siege')).toBeHidden();
  await expect(launch).toBeDisabled();
  await expect(page.getByTestId('scout-why-1')).toContainText('Founding is a truce');
  // The sky chart shows the rival, and what a raid there would carry home.
  const rival = page.getByTestId('rival-1');
  await expect(rival).toContainText('Warden 2');
  await expect(rival).toContainText('Loot');
  await expect(page.getByTestId('rival-shield-1')).toBeHidden();

  await openTab(page, 'army');
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 7.5, MIDDLE - 3.5);
  await expect(page.getByTestId('piece-warHall')).toContainText('1/1');
  await skipTicks(page, seconds(12) + 2);
  await expect(log).toContainText('The War Hall is finished.');

  // A Kindling squad costs 40 Aether, takes five seconds and five of the army's room.
  await expect(train).toBeEnabled();
  await train.click();
  await expect(page.getByTestId('training')).toContainText('Training Kindling');
  await expect(page.getByTestId('army-room')).toHaveText('5 of 20');
  await expect(page.getByTestId('resource-aether')).toContainText('460');
  await skipTicks(page, seconds(5) + 2);
  await expect(page.getByTestId('ready-kindling')).toHaveText('×1');
  await expect(log).toContainText('A Kindling squad is ready.');
  await expect(page.getByTestId('training')).toBeHidden();

  // The drawer is left at the walls. It is found that way again after the raid.
  await openTab(page, 'walls');

  // Founding lasts three minutes. Then the skyship may fly.
  await expect(launch).toBeDisabled();
  await skipTicks(page, seconds(165));
  await expect(page.getByTestId('phase')).toHaveText('Open war');
  await expect(launch).toBeEnabled();
  await launch.click();

  // The raid opens over the rival's island with a scout, then the assault.
  await expect(page.getByTestId('clock')).toHaveText(/^Scout \d:\d\d$/);
  await expect(log).toContainText('Your skyship is over the rival.');
  const squad = page.getByTestId('squad-kindling');
  await expect(squad).toContainText('×1');
  await skipTicks(page, seconds(15) + 2);
  await expect(page.getByTestId('clock')).toHaveText(/^Assault \d:\d\d$/);
  await squad.click();
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(squad).toContainText('×0');
  // It comes down as a comet, which takes a second.
  await skipTicks(page, seconds(2));
  await expect(log).toContainText('A Kindling squad landed.');

  // Retreat, and the only way on is home.
  await page.getByTestId('retreat').click();
  const result = page.getByTestId('result');
  await expect(result).toBeVisible();
  await page.getByTestId('go-home').click();
  await expect(result).toBeHidden();
  await expect(page.getByTestId('structure-count')).toHaveText('5 of 18 buildings');
  // The skyship needs a rest before it flies again, and the raid has left the
  // rival behind its Aegis shield.
  await expect(launch).toBeDisabled();
  await expect(page.getByTestId('scout-why-1')).toContainText('Your skyship is ready again in');
  await expect(page.getByTestId('rival-shield-1')).toHaveText(/^Aegis shield · 0:\d\d$/);

  // The rival raids the stronghold meanwhile, and the defense has the drawer's
  // place until that is over. Then the drawer is back at the walls, as it was left.
  await skipTicks(page, seconds(130));
  await expect(page.getByTestId('defend')).toBeHidden();
  await expect(page.getByTestId('piece-wall')).toBeVisible();

  expect(errors).toEqual([]);
});

test('raids with the Paragon alone, and tells the two Paragons apart', async ({ page }) => {
  const errors = watchForErrors(page);
  const log = page.getByTestId('log');
  const hint = page.getByTestId('hint');
  const paragon = page.getByTestId('paragon');

  // He stands at home from the first tick, and the skyship can take him with no squad.
  await expect(page.getByTestId('home-paragon')).toHaveText('Orrin Vale · At home, ready to raid.');
  await skipTicks(page, seconds(180) + 2);
  await page.getByTestId('scout-1').click();
  await expect(hint).toContainText('Scouting');
  await skipTicks(page, seconds(15) + 2);

  // With no squad to land, the hint points at his card.
  await expect(hint).toHaveText(
    "Pick Orrin Vale's card, then click the sandy ring to land your Paragon.",
  );
  await page.keyboard.press('Digit1');
  await expect(paragon).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await skipTicks(page, seconds(2));
  await expect(log).toContainText('Orrin Vale landed.');
  await expect(paragon).toContainText(/\d+ of \d+/);
  await expect(hint).toContainText('Right click sends Orrin Vale');

  // Meanwhile the rival comes with their own hero, and the log says whose is whose.
  await skipTicks(page, seconds(10));
  await expect(log).toContainText("The rival's Vessa Kirin landed on your stronghold.");

  expect(errors).toEqual([]);
});

test('tells the player when the rival raids, and ends the match with the standings', async ({
  page,
}) => {
  const log = page.getByTestId('log');
  // The rival's skyship comes five seconds into open war, three minutes in.
  await skipTicks(page, seconds(186));
  await expect(log).toContainText('A rival skyship is scouting your stronghold.');
  // Left alone, its squad needs about ninety seconds to bring down the four buildings.
  await skipTicks(page, seconds(100));
  await expect(log).toContainText('The raid on your stronghold is over.');

  // Founding, open war and Starfall are fourteen minutes in all.
  await skipTicks(page, seconds(600));
  const over = page.getByTestId('match-over');
  await expect(over).toBeVisible();
  await expect(over).toContainText('Renown');
  // The scoreboard tells what each Warden did, and who did the most of it.
  await expect(page.getByTestId('standing-1')).toContainText('Warden 2');
  await expect(page.getByTestId('standing-0')).toContainText('You');
  await expect(page.getByTestId('award-sigils')).toContainText('Warden 2, with 3');
  await expect(page.getByTestId('match-chronicle')).toBeVisible();
  await page.getByTestId('match-again').click();
  await expect(over).toBeHidden();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
  await expect(page.getByTestId('resource-skystone')).toContainText('900');
});
