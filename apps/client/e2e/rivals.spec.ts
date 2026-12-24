/*
 * Rivals that think: the computer's Wardens as bots that play a whole match,
 * at the level picked on the main menu. The other tests keep the rivals that
 * follow a script (`scriptedRivals` in `helpers.ts`), since they count on what
 * the rival does and when. This one picks a level.
 */
import { expect } from '@playwright/test';
import { holdClock, openPractice, skipTicks, test, watchForErrors } from './helpers.ts';

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

test('picks how well the rivals play, keeps the choice, and is raided by one that thinks', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await openPractice(page);
  const note = page.getByTestId('menu-rivals-note');
  await expect(page.getByTestId('menu-rivals-practice')).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toContainText('follow a script');

  await page.getByTestId('menu-rivals-novice').click();
  await expect(page.getByTestId('menu-rivals-novice')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('menu-rivals-practice')).toHaveAttribute('aria-pressed', 'false');
  await expect(note).toContainText('build, train and raid');

  // The choice is a setting: it is there on the next visit.
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');
  await page.reload();
  await openPractice(page);
  await expect(page.getByTestId('menu-rivals-novice')).toHaveAttribute('aria-pressed', 'true');

  await holdClock(page);
  await page.getByTestId('menu-skirmish').click();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
  // The rival starts as the player does, at the first tier, and not with a stronghold ready made.
  await expect(page.getByTestId('rival-1')).toContainText('Tier I');
  await expect(page.getByTestId('rival-1')).toContainText('No squads ready to raid.');

  // Nobody scripted this rival. It builds and trains by itself, and some time
  // after the truce its skyship comes: when exactly is the bot's own business.
  const log = page.getByTestId('log');
  let came = false;
  for (let step = 0; step < 48 && !came; step++) {
    await skipTicks(page, seconds(10));
    came = ((await log.textContent()) ?? '').includes('skyship is scouting your stronghold');
  }
  expect(came).toBe(true);
  expect(errors).toEqual([]);
});
