import { expect } from '@playwright/test';
import { MIDDLE, clickOnGround, openTab, test, watchForErrors } from './helpers.ts';

// The live path of the game, with a match server in the page in place of the
// real one (`?live=loopback`). The player has the second seat, so that
// nothing can get by on the first seat being the player's.
test.beforeEach(async ({ page }) => {
  await page.goto('./?live=loopback&seat=1');
  await expect(page.getByTestId('topbar')).toBeVisible();
});

test('plays a live match from the seat the server gave', async ({ page }) => {
  const errors = watchForErrors(page);
  // The second seat of the skirmish starts with a whole stronghold, and the
  // sky chart lists the first seat as the rival.
  await expect(page.getByTestId('structure-count')).toContainText('9 of 18 buildings');
  await expect(page.getByTestId('phase')).toContainText('Founding');
  await expect(page.getByTestId('rival-0')).toBeVisible();
  await expect(page.getByTestId('rival-1')).toHaveCount(0);

  // A click goes to the server and comes back with a tick: then the Quarry stands.
  await openTab(page, 'economy');
  const quarry = page.getByTestId('piece-quarry');
  await expect(quarry).toContainText('1/2');
  await quarry.click();
  await clickOnGround(page, MIDDLE + 8.5, MIDDLE + 8.5);
  await expect(quarry).toContainText('2/2');
  await expect(page.getByTestId('structure-count')).toContainText('10 of 18 buildings');

  expect(errors).toEqual([]);
});

test('plays on behind the menu, since the other Wardens do', async ({ page }) => {
  const clock = page.getByTestId('match-clock');
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  const shown = await clock.textContent();
  // A match on this machine would stand still here. This one counts on.
  await expect(clock).not.toHaveText(shown ?? '', { timeout: 15_000 });

  // Leaving goes to the menu after the two-step forfeit confirmation.
  await page.getByTestId('pause-quit').click();
  await page.getByTestId('pause-quit').click();
  await expect(page.getByTestId('menu')).toBeVisible();
});
