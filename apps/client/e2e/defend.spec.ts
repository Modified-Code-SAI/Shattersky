import { expect } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  holdClock,
  screenOf,
  skipTicks,
  test,
  watchForErrors,
} from './helpers.ts';

/** Ticks in so many seconds of the match. */
const seconds = (count: number) => count * 20;

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Time is counted in ticks here, so the wall clock is kept out of the match.
  await holdClock(page);
  await page.getByTestId('menu-skirmish').click();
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

  // The truce lasts a minute, and the rival's skyship comes five seconds after it.
  await skipTicks(page, seconds(66));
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
  await expect(hint).toContainText('Pick a Warden power, then click where to use it.');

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
