/*
 * The replay of the best raid, watched from the scoreboard when a match ends.
 *
 * The player sits the skirmish out. The rival raids once and brings the
 * stronghold down, so that raid is the best one, and it is played again.
 */
import { expect } from '@playwright/test';
import { holdClock, skipTicks, startPracticeMode, test, watchForErrors } from './helpers.ts';

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

test('plays the best raid of a match again from the scoreboard', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await holdClock(page);
  await startPracticeMode(page, 'menu-skirmish');
  await expect(page.getByTestId('phase')).toHaveText('Founding');

  // Founding, open war and Starfall are fourteen minutes in all.
  await skipTicks(page, seconds(14 * 60) + 5);
  const over = page.getByTestId('match-over');
  await expect(over).toBeVisible();
  await expect(page.getByTestId('best-raid')).toHaveText(
    'Best raid: Warden 2 raided your stronghold and earned 3 Sigils.',
  );

  // The replay starts three seconds before the assault, on the island that was raided.
  await page.getByTestId('watch-best').click();
  await expect(over).toBeHidden();
  const replay = page.getByTestId('replay');
  await expect(replay).toBeVisible();
  await expect(page.getByTestId('replay-what')).toContainText('Warden 2 raided your stronghold');
  await expect(page.getByTestId('replay-clock')).toHaveText('Scout 0:03');
  await expect(page.getByTestId('replay-destroyed')).toHaveText('0 of 4 destroyed');
  // It is only watched: no top bar, no drawer, no deck.
  await expect(page.getByTestId('topbar')).toBeHidden();
  await expect(page.getByTestId('drawer-tabs')).toBeHidden();
  expect(await page.evaluate('window.shattersky.screen()')).toBe('replay');

  // The raid is fought again as it was.
  await skipTicks(page, seconds(4));
  await expect(page.getByTestId('replay-clock')).toContainText('Assault');
  await expect(page.getByTestId('log')).toContainText('The assault begins.');
  await skipTicks(page, seconds(20));
  await expect(page.getByTestId('log')).toContainText(
    'A Kindling squad landed on your stronghold.',
  );

  // It can be stopped and let run on.
  const pause = page.getByTestId('replay-pause');
  await expect(pause).toHaveText('Pause');
  await pause.click();
  await expect(pause).toHaveText('Play');
  await pause.click();
  await expect(pause).toHaveText('Pause');
  // And played faster: twice, four times, and at the match's own speed again.
  const speed = page.getByTestId('replay-speed');
  await expect(speed).toHaveText('Speed ×1');
  await speed.click();
  await expect(speed).toHaveText('Speed ×2');
  await speed.click();
  await speed.click();
  await expect(speed).toHaveText('Speed ×1');

  // Escape opens the menu, which knows it is a replay.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('resume')).toHaveText('Resume');
  await expect(page.getByTestId('pause-leave')).toHaveText('Scoreboard');
  await page.getByTestId('resume').click();

  // To the end: the same Ruin as in the match.
  await skipTicks(page, seconds(120));
  const result = page.getByTestId('replay-result');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Ruin!');
  await expect(page.getByTestId('replay-destroyed')).toHaveText('4 of 4 destroyed');

  // Once more from the start.
  await page.getByTestId('replay-again').click();
  await expect(result).toBeHidden();
  await expect(page.getByTestId('replay-clock')).toHaveText('Scout 0:03');

  // And back to the scoreboard, which is as it was.
  await page.getByTestId('replay-leave').click();
  await expect(replay).toBeHidden();
  await expect(over).toBeVisible();
  await expect(page.getByTestId('award-sigils')).toContainText('Warden 2 · 3');
  await page.getByTestId('match-again').click();
  await expect(over).toBeHidden();
  await expect(page.getByTestId('phase')).toHaveText('Founding');

  expect(errors).toEqual([]);
});
