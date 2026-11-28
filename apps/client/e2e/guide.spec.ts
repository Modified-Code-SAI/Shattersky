/*
 * The guide of a first match: a panel in the corner that says the step in
 * hand, ticked off by what the match shows. The other tests start with the
 * guide put away (`scriptedRivals` in `helpers.ts`); this one switches it on.
 */
import { expect } from '@playwright/test';
import { MIDDLE, clickOnGround, holdClock, test, watchForErrors } from './helpers.ts';

test('walks a first match step by step, can be hidden, and comes back from Settings', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  // The guide is a setting, on for a first visit. Here it is switched on by hand.
  await page.getByTestId('menu-settings').click();
  await page.getByTestId('setting-guide').check();
  await page.getByTestId('close-panel').click();

  await holdClock(page);
  await page.getByTestId('menu-skirmish').click();
  const guide = page.getByTestId('guide');
  const step = page.getByTestId('guide-step');
  await expect(guide).toBeVisible();
  await expect(step).toHaveText('Build a Quarry');
  await expect(page.getByTestId('guide-count')).toHaveText('0 of 8 done');
  await expect(page.getByTestId('guide-how')).toContainText('drawer');

  // Placing the Quarry is the step: nothing on the guide is clicked.
  await page.getByTestId('piece-quarry').click();
  await clickOnGround(page, MIDDLE + 4.5, MIDDLE + 3.5);
  await expect(step).toHaveText('Build an Aether Well');
  await expect(page.getByTestId('guide-count')).toHaveText('1 of 8 done');

  // A step taken out of turn is ticked all the same, and the guide stays where it was.
  await page.getByTestId('tab-army').click();
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 7.5, MIDDLE - 3.5);
  await expect(page.getByTestId('guide-count')).toHaveText('2 of 8 done');
  await expect(step).toHaveText('Build an Aether Well');

  // Hidden, it stays hidden, and the log says where it went.
  await page.getByTestId('guide-hide').click();
  await expect(guide).toHaveCount(0);
  await expect(page.getByTestId('log')).toContainText('Settings brings it back');

  // Settings brings it back, at the step the match is at.
  await page.getByTestId('pause').click();
  await page.getByTestId('pause-settings').click();
  await expect(page.getByTestId('setting-guide')).not.toBeChecked();
  await page.getByTestId('setting-guide').check();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(step).toHaveText('Build an Aether Well');
  expect(errors).toEqual([]);
});
