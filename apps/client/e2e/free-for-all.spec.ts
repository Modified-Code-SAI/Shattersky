/*
 * The free-for-all: four Wardens, each for themselves. The three rivals raid
 * in rounds by a written plan, and the player is told who does what.
 */
import { expect } from '@playwright/test';
import { holdClock, skipTicks, test, watchForErrors } from './helpers.ts';

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

test('plays a free-for-all among four Wardens to its scoreboard', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await holdClock(page);
  await page.getByTestId('menu-free-for-all').click();
  await expect(page.getByTestId('phase')).toHaveText('Founding');

  // Four Wardens in the top bar, and the three others on the sky chart.
  await expect(page.getByTestId('topbar').locator('.renown .seat')).toHaveCount(4);
  for (const seat of [1, 2, 3]) {
    await expect(page.getByTestId(`rival-${seat}`)).toContainText(`Warden ${seat + 1}`);
    await expect(page.getByTestId(`scout-${seat}`)).toBeDisabled();
  }

  // Open war. The rivals set out one after another, and the log names them.
  const log = page.getByTestId('log');
  await skipTicks(page, seconds(186));
  await expect(log).toContainText("Warden 2's skyship set out for Warden 3's stronghold.");
  await skipTicks(page, seconds(6));
  await expect(log).toContainText("Warden 4's skyship is scouting your stronghold.");
  // A stronghold that is being raided cannot be raided, and its card says so.
  await expect(page.getByTestId('scout-why-2')).toHaveText(
    'Someone else is raiding that stronghold.',
  );

  // Sat out to the end, the scoreboard has all four and names the leader.
  await skipTicks(page, seconds(14 * 60));
  const over = page.getByTestId('match-over');
  await expect(over).toBeVisible();
  await expect(page.getByTestId('match-outcome')).toHaveText(
    /^Warden [234] holds the most Renown\.$/,
  );
  for (const seat of [0, 1, 2, 3]) {
    await expect(page.getByTestId(`standing-${seat}`)).toBeVisible();
  }
  await expect(page.getByTestId('watch-best')).toBeVisible();

  // "Play again" is another free-for-all, not a duel.
  await page.getByTestId('match-again').click();
  await expect(over).toBeHidden();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
  await expect(page.getByTestId('rival-3')).toBeVisible();

  expect(errors).toEqual([]);
});
