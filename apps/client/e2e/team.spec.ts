/*
 * The team match: two against two. The partner and the two rivals raid in
 * rounds by a written plan. The player joins the partner's raid, and the
 * Renown is counted by team.
 */
import { expect } from '@playwright/test';
import { holdClock, skipTicks, test, watchForErrors } from './helpers.ts';

/** Seconds of the match, in ticks. */
const seconds = (count: number): number => count * 20;

test('plays a team match: joins the partner’s raid, and ends on a scoreboard by team', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await holdClock(page);
  await page.getByTestId('menu-team').click();
  await expect(page.getByTestId('phase')).toHaveText('Founding');

  // One Renown for each team in the top bar, with both partners' emblems beside it.
  const sides = page.getByTestId('topbar').locator('.renown .seat');
  await expect(sides).toHaveCount(2);
  await expect(page.getByTestId('renown-0').locator('.emblem')).toHaveCount(2);
  await expect(page.getByTestId('renown-0')).toHaveAttribute(
    'title',
    'You and your partner, together: 0 Renown',
  );
  await expect(page.getByTestId('renown-2')).toHaveAttribute(
    'title',
    'Warden 3 and Warden 4, together: 0 Renown',
  );

  // The sky chart has the partner, with nothing to press, and the two rivals.
  const partner = page.getByTestId('partner-1');
  await expect(partner).toContainText('Your partner');
  await expect(partner.locator('button')).toHaveCount(0);
  await expect(page.getByTestId('partner-doing-1')).toHaveText('At home. No squads ready.');
  for (const seat of [2, 3]) {
    await expect(page.getByTestId(`rival-${seat}`)).toContainText(`Warden ${seat + 1}`);
    await expect(page.getByTestId(`scout-${seat}`)).toHaveText('Raid');
  }

  // Open war. The partner sets out first, and that rival's button offers to join.
  const log = page.getByTestId('log');
  await skipTicks(page, seconds(66));
  await expect(log).toContainText("Your partner's skyship set out for Warden 3's stronghold.");
  await expect(page.getByTestId('partner-doing-1')).toHaveText(
    'Raiding Warden 3. You can join from that card.',
  );
  const join = page.getByTestId('scout-2');
  await expect(join).toHaveText('Join');
  await expect(join).toHaveAccessibleName("Join your partner's raid on Warden 3");
  await expect(page.getByTestId('scout-3')).toHaveText('Raid');

  // Joining is one raid for the two of them. Nobody can call its retreat alone.
  await join.click();
  await expect(page.getByTestId('hint')).toContainText('Scouting');
  await expect(log).toContainText("Your skyship joined your partner's raid on Warden 3.");
  await expect(page.getByTestId('raid-together')).toHaveText('A raid with your partner');
  await expect(page.getByTestId('retreat')).toBeDisabled();

  // Meanwhile the rivals come: one for the player, one for the partner.
  await skipTicks(page, seconds(8));
  await expect(log).toContainText("Warden 3's skyship is scouting your stronghold.");
  await expect(log).toContainText("Warden 4's skyship set out for your partner's stronghold.");

  // Sat out to the end, the scoreboard gives the partners one place and one Renown.
  await skipTicks(page, seconds(12 * 60));
  const over = page.getByTestId('match-over');
  await expect(over).toBeVisible();
  await expect(page.getByTestId('match-outcome')).toHaveText(
    /^(Your team holds the most Renown\. The sky is yours\.|Warden 3 and Warden 4 hold the most Renown between them\.|Neither team pulled ahead\.)$/,
  );
  await expect(page.getByTestId('standing-0')).toContainText('You');
  await expect(page.getByTestId('standing-1')).toContainText('Your partner');
  for (const seat of [2, 3]) {
    await expect(page.getByTestId(`standing-${seat}`)).toContainText(`Warden ${seat + 1}`);
  }
  // The first row of a team carries its Renown for both rows.
  await expect(page.getByTestId('standing-renown-0')).toHaveAttribute('rowspan', '2');
  await expect(page.getByTestId('standing-renown-2')).toHaveAttribute('rowspan', '2');
  await expect(page.getByTestId('standing-renown-1')).toHaveCount(0);
  await expect(page.getByTestId('standing-renown-3')).toHaveCount(0);

  // "Play again" is another team match.
  await page.getByTestId('match-again').click();
  await expect(over).toBeHidden();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
  await expect(page.getByTestId('partner-1')).toBeVisible();

  expect(errors).toEqual([]);
});
