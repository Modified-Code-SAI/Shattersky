import { expect } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  holdClock,
  openTab,
  screenOf,
  skipTicks,
  startPracticeMode,
  test,
  watchForErrors,
} from './helpers.ts';

/** Ticks in so many seconds of the match. */
const seconds = (count: number) => count * 20;

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Time is counted in ticks here, so the wall clock is kept out of the match.
  await holdClock(page);
  await startPracticeMode(page, 'menu-skirmish');
  await expect(page.getByTestId('piece-quarry')).toBeVisible();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
});

test('defends the stronghold with the Warden powers while the rival raids it', async ({ page }) => {
  const errors = watchForErrors(page);
  const log = page.getByTestId('log');
  const hint = page.getByTestId('hint');
  const aether = page.getByTestId('resource-aether');
  const defend = page.getByTestId('defend');
  const mend = page.getByTestId('warden-mend');
  const clap = page.getByTestId('warden-thunderclap');

  // At peace the drawer holds pieces, and the powers sleep.
  await expect(defend).toBeHidden();
  await page.keyboard.press('KeyT');
  await expect(log).toContainText('Warden powers are for defending.');

  // The truce lasts three minutes, and the rival's skyship comes five seconds after it.
  await skipTicks(page, seconds(186));
  await expect(log).toContainText('A rival skyship is scouting your stronghold.');
  await expect(defend).toBeVisible();
  await expect(page.getByTestId('defend-clock')).toContainText('Scouting');
  await expect(page.getByTestId('defend-fallen')).toHaveText('0 of 4 buildings fallen');
  await expect(hint).toContainText('A rival is scouting your stronghold.');
  // Nothing is built during a raid: the pieces and their tabs are put away.
  await expect(page.getByTestId('drawer-tabs')).toBeHidden();
  await expect(page.getByTestId('piece-quarry')).toBeHidden();
  await expect(mend).toContainText('Repairs one building by 40% over 5 seconds.');
  await expect(mend).toContainText('80');
  await expect(aether).toContainText('500');

  // Mend, by its key, on the Starheart in the middle of the island.
  await page.keyboard.press('KeyT');
  await expect(mend).toHaveClass(/selected/);
  await expect(hint).toContainText('Click one of your buildings to use Mend on it.');
  await clickOnGround(page, MIDDLE, MIDDLE);
  await expect(log).toContainText('You used Mend on your Starheart.');
  await expect(aether).toContainText('420');
  // It is put away once used, and its card counts the seconds until it is ready again.
  await expect(mend).not.toHaveClass(/selected/);
  await expect(mend).toBeDisabled();
  await expect(mend).toContainText(/\d+s/);

  // The assault follows the scouting.
  await skipTicks(page, seconds(16));
  await expect(log).toContainText('Your stronghold is under raid.');
  await expect(page.getByTestId('defend-clock')).toContainText('Under raid');
  await expect(hint).toContainText('Pick a power, then click where to use it.');

  // Thunderclap, by a click on its card. A right click puts it away again.
  await clap.click();
  await expect(clap).toHaveClass(/selected/);
  await expect(hint).toContainText('Click where Thunderclap should strike.');
  const spot = await screenOf(page, MIDDLE, MIDDLE + 10);
  await page.mouse.click(spot.x, spot.y, { button: 'right' });
  await expect(clap).not.toHaveClass(/selected/);
  await expect(aether).toContainText('420');

  await clap.click();
  await clickOnGround(page, MIDDLE, MIDDLE + 10);
  await expect(log).toContainText('You used Thunderclap.');
  await expect(aether).toContainText('300');
  await expect(clap).toBeDisabled();

  // When the raid is over the drawer comes back, at the tab it was left on.
  await skipTicks(page, seconds(130));
  await expect(log).toContainText('The raid on your stronghold is over.');
  await expect(defend).toBeHidden();
  await expect(page.getByTestId('tab-economy')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('piece-quarry')).toBeVisible();

  expect(errors).toEqual([]);
});

test('steers the Paragon at home while the rival raids the stronghold', async ({ page }) => {
  const errors = watchForErrors(page);
  const log = page.getByTestId('log');
  const hint = page.getByTestId('hint');
  const card = page.getByTestId('defender-card');
  const hurl = page.getByTestId('defender-power-1');

  // At peace there is no raider to steer the Paragon at, and no card for it in the drawer.
  await expect(page.getByTestId('defender')).toBeHidden();

  // The rival scouts. The Paragon stands guard, with its powers beside the Warden's.
  await skipTicks(page, seconds(186));
  await expect(card).toContainText('Orrin Vale');
  await expect(card).toContainText('800 of 800');
  await expect(hurl).toContainText('Boulder Hurl');
  await expect(hurl).toBeEnabled();
  // The later powers wait for a higher Ascension tier, as on a raid.
  await expect(page.getByTestId('defender-power-2')).toBeDisabled();
  await expect(page.getByTestId('defender-power-2')).toContainText('Tier II');

  // Boulder Hurl by its key. A right click puts it away unspent.
  await page.keyboard.press('KeyF');
  await expect(hurl).toHaveClass(/selected/);
  await expect(hint).toContainText('Click where Boulder Hurl should strike.');
  await clickOnGround(page, MIDDLE, MIDDLE + 10, 'right');
  await expect(hurl).not.toHaveClass(/selected/);
  await expect(log).not.toContainText('Boulder Hurl');

  // The assault: the hint now tells of the right click that sends the Paragon at a raider.
  await skipTicks(page, seconds(16));
  await expect(page.getByTestId('defend-clock')).toContainText('Under raid');
  await expect(hint).toContainText('Right click sends Orrin Vale at a raider.');
  await clickOnGround(page, MIDDLE, MIDDLE + 10, 'right');

  // By a click on its card this time, and thrown at a spot within reach.
  await hurl.click();
  await expect(hurl).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE + 4, MIDDLE - 2);
  await expect(log).toContainText('Orrin Vale used Boulder Hurl.');
  // It is put away once used, and its card counts the seconds until it is ready again.
  await expect(hurl).not.toHaveClass(/selected/);
  await expect(hurl).toBeDisabled();
  await expect(hurl).toContainText(/\d+s/);
  // A Warden power is still there to use beside it.
  await page.keyboard.press('KeyU');
  await expect(page.getByTestId('warden-thunderclap')).toHaveClass(/selected/);

  expect(errors).toEqual([]);
});

test('calls the player home from their own raid when the rival comes', async ({ page }) => {
  const errors = watchForErrors(page);
  const log = page.getByTestId('log');
  const call = page.getByTestId('home-call');
  const defend = page.getByTestId('defend');

  // An army first: a War Hall, and one squad to raid with.
  await openTab(page, 'army');
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 7.5, MIDDLE - 3.5);
  await expect(page.getByTestId('piece-warHall')).toContainText('1/1');
  await skipTicks(page, seconds(12) + 2);
  await page.getByTestId('train-kindling').click();
  await skipTicks(page, seconds(5) + 2);
  await expect(page.getByTestId('ready-kindling')).toHaveText('×1');

  // The skyship leaves as the truce ends, a few seconds before the rival's comes.
  await skipTicks(page, seconds(164));
  await expect(page.getByTestId('phase')).toHaveText('Open war');
  await page.getByTestId('scout-1').click();
  await expect(page.getByTestId('clock')).toHaveText(/^Scout \d:\d\d$/);
  await expect(call).toBeHidden();

  // The rival scouts the stronghold. Away on a raid, the player is told at the screen's edge.
  await skipTicks(page, seconds(5));
  await expect(log).toContainText('A rival skyship is scouting your stronghold.');
  await expect(call).toBeVisible();
  await expect(call).toContainText('A rival is scouting your stronghold');
  await expect(call).toContainText('Space');
  await expect(page.getByTestId('home-call-clock')).toHaveText(/^Assault in \d:\d\d$/);
  // A small live map of home comes with it. Nobody has landed yet.
  await expect(page.getByTestId('home-map')).toBeVisible();
  await expect(page.getByTestId('home-map-raiders')).toHaveText('0 raiders');

  // Its key brings the player home, to the defense.
  await page.keyboard.press('Space');
  await expect(defend).toBeVisible();
  await expect(call).toBeHidden();
  await expect(page.getByTestId('defend-clock')).toContainText('Scouting');

  // Back over the rival, the call is there again. A click on it does the same.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('clock')).toBeVisible();
  await expect(call).toBeVisible();
  await skipTicks(page, seconds(15));
  await expect(call).toContainText('Your stronghold is under raid');
  await expect(page.getByTestId('home-call-clock')).toContainText('buildings fallen');
  await expect(page.getByTestId('home-map-raiders')).toHaveText(/^\d+ raiders?$/);
  await call.click();
  await expect(defend).toBeVisible();
  await expect(page.getByTestId('defend-clock')).toContainText('Under raid');

  expect(errors).toEqual([]);
});
