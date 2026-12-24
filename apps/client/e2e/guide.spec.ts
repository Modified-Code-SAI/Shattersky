/*
 * The guide: a panel in the corner of every match that says the step in
 * hand, ticked off by what the match shows. The other tests start with the
 * guide put away (`scriptedRivals` in `helpers.ts`); this one switches it on.
 */
import { expect } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  holdClock,
  openPractice,
  openSettingsTab,
  skipTicks,
  startPracticeMode,
  test,
  watchForErrors,
} from './helpers.ts';

test('walks a match step by step, can be hidden, and comes back from Settings', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  // The guide is a setting, on for a first visit. Here it is switched on by hand.
  await openSettingsTab(page, 'gameplay');
  await page.getByTestId('setting-guide').check();
  await page.getByTestId('close-panel').click();

  await holdClock(page);
  await startPracticeMode(page, 'menu-skirmish');
  const guide = page.getByTestId('guide');
  const step = page.getByTestId('guide-step');
  await expect(guide).toBeVisible();
  await expect(step).toHaveText('Build a Quarry');
  await expect(page.getByTestId('guide-count')).toHaveText('0/8');
  await page.getByTestId('guide-details').click();
  await expect(page.getByTestId('guide-how')).toContainText('drawer');
  // The card the guide asks for glows in the drawer, until it is in hand.
  await expect(page.getByTestId('piece-quarry')).toHaveClass(/guided/);

  // Placing the Quarry is the step: nothing on the guide is clicked.
  await page.getByTestId('piece-quarry').click();
  await expect(page.getByTestId('piece-quarry')).not.toHaveClass(/guided/);
  await clickOnGround(page, MIDDLE + 4.5, MIDDLE + 3.5);
  await expect(step).toHaveText('Build an Aether Well');
  await expect(page.getByTestId('guide-count')).toHaveText('1/8');
  await expect(page.getByTestId('piece-aetherWell')).toHaveClass(/guided/);

  // A step taken out of turn is ticked all the same, and the guide stays where it was.
  await page.getByTestId('tab-army').click();
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 7.5, MIDDLE - 3.5);
  await expect(page.getByTestId('guide-count')).toHaveText('2/8');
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

test('selects a custom match time limit, shows pointing arrows, screen tour, and works in all modes', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  // Turn on the Live Coach in Settings and pick a 5-minute time limit in Practice.
  await openSettingsTab(page, 'gameplay');
  await page.getByTestId('setting-guide').check();
  await page.getByTestId('close-panel').click();

  await openPractice(page);
  await page.getByTestId('menu-time-5').click();
  await expect(page.getByTestId('menu-time-note')).toContainText('5m · 8 Renown');

  // Start a skirmish and verify the 5-minute total clock, Renown goal, War Order card, and big pointing arrow!
  await holdClock(page);
  await page.getByTestId('menu-skirmish').click();
  await expect(page.getByTestId('match-total-clock')).toContainText('5:00');
  await expect(page.getByTestId('renown-goal')).toHaveText('/8');
  await expect(page.getByTestId('war-order')).toBeVisible();
  await expect(page.getByTestId('war-order-title')).toHaveText('Muster for War');
  await expect(page.getByTestId('guide-arrow')).toBeVisible();
  await expect(page.getByTestId('guide-ring')).toBeVisible();

  // Open and close the "What is everything?" interactive screen tour overlay (now labeling War Orders too!).
  await page.getByTestId('guide-tour').click();
  await expect(page.getByTestId('tutorial-tour')).toBeVisible();
  await expect(page.getByTestId('tour-warOrder')).toBeVisible();
  await page.getByTestId('tour-close').click();
  await expect(page.getByTestId('tutorial-tour')).toHaveCount(0);

  // Advance 15 seconds (300 ticks) so the first Sky-Drop lands on our island, then click to claim it!
  await skipTicks(page, 300);
  const dropOrb = page.locator('[data-testid^="skydrop-"]').first();
  await expect(dropOrb).toBeVisible();
  await dropOrb.click();
  await expect(page.getByTestId('log')).toContainText('Sky-Drop claimed:');

  // Toggle Tutorial off and back on right from the Top Bar.
  await page.getByTestId('topbar-guide').click();
  await expect(page.getByTestId('guide')).toHaveCount(0);
  await page.getByTestId('topbar-guide').click();
  await expect(page.getByTestId('guide')).toBeVisible();

  // Return to menu and verify the live tutorial also runs in Proving Ground and Stronghold Builder!
  await page.getByTestId('pause').click();
  await page.getByTestId('pause-quit').click();
  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('guide-step')).toHaveText('Place a defense turret');
  await expect(page.getByTestId('guide-arrow')).toBeVisible();

  expect(errors).toEqual([]);
});
