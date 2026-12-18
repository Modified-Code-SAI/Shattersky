/*
 * The team match: two against two. The partner and the two rivals raid in
 * rounds by a written plan. The player joins the partner's raid, and the
 * Renown is counted by team.
 */
import { expect } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  holdClock,
  openTab,
  skipTicks,
  test,
  watchForErrors,
} from './helpers.ts';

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

  // The sky chart has the partner (with Visit / Wisp / Resource aid, and no "Help defend" at peace) and the two rivals.
  const partner = page.getByTestId('partner-1');
  await expect(partner).toContainText('Your partner');
  await expect(page.getByTestId('aid-1')).toHaveCount(0);
  await expect(page.getByTestId('visit-1')).toBeVisible();
  await expect(page.getByTestId('partner-doing-1')).toHaveText('At home. No squads ready.');
  for (const seat of [2, 3]) {
    await expect(page.getByTestId(`rival-${seat}`)).toContainText(`Warden ${seat + 1}`);
    await expect(page.getByTestId(`scout-${seat}`)).toHaveText('Raid');
  }

  // Open war. The partner sets out first, and that rival's button offers to join.
  const log = page.getByTestId('log');
  await skipTicks(page, seconds(186));
  await expect(log).toContainText("Your partner's skyship set out for Warden 3's stronghold.");
  await expect(page.getByTestId('partner-doing-1')).toHaveText(
    'Raiding Warden 3. You can join from that card.',
  );
  const join = page.getByTestId('scout-2');
  await expect(join).toHaveText('Join');
  await expect(join).toHaveAccessibleName("Join your partner's raid on Warden 3");
  await expect(page.getByTestId('scout-3')).toHaveText('Raid');

  // Joining is one raid for the two of them.
  await join.click();
  await expect(page.getByTestId('hint')).toContainText('Scouting');
  await expect(log).toContainText("Your skyship joined your partner's raid on Warden 3.");
  await expect(page.getByTestId('raid-together')).toContainText('A raid with your partner');

  // Meanwhile the rivals come: one for the player, one for the partner.
  await skipTicks(page, seconds(8));
  await expect(log).toContainText("Warden 3's skyship is scouting your stronghold.");
  await expect(log).toContainText("Warden 4's skyship set out for your partner's stronghold.");

  // Retreat takes the player home alone, and the raid goes on for the partner.
  await page.getByTestId('retreat').click();
  await expect(log).toContainText(
    'You left the raid on Warden 3. Your troops fly home, and your partner raids on.',
  );
  await expect(page.getByTestId('retreat')).toHaveCount(0);
  // The partner's raid is still under way: that rival's card offers to join it again.
  await expect(page.getByTestId('scout-2')).toHaveText('Join');

  // Sat out to the end, the scoreboard gives the partners one place and one Renown.
  await skipTicks(page, seconds(14 * 60));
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

test('helps the partner defend with the player’s own Warden powers, and comes home', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await holdClock(page);
  await page.getByTestId('menu-team').click();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
  const log = page.getByTestId('log');
  const help = page.getByTestId('aid-1');

  // At peace the partner's card has nothing to press.
  await expect(help).toHaveCount(0);

  // The second rival comes for the partner eleven seconds into open war.
  await skipTicks(page, seconds(192));
  await expect(log).toContainText(
    "Warden 4's skyship set out for your partner's stronghold. You can help defend it from the sky chart.",
  );
  await expect(page.getByTestId('partner-doing-1')).toHaveText('Under raid by Warden 4.');
  await help.click();

  // The partner's island, with how the raid goes there and the player's own three powers.
  const aid = page.getByTestId('aid');
  await expect(aid).toContainText("Your partner's stronghold");
  await expect(page.getByTestId('aid-clock')).toContainText('Scouted');
  await expect(page.getByTestId('aid-raiders')).toHaveText('By Warden 4');
  await expect(page.getByTestId('hint')).toContainText("scouting your partner's stronghold");
  await expect(page.getByTestId('sky-chart')).toBeHidden();
  for (const power of ['mend', 'ward', 'thunderclap']) {
    await expect(page.getByTestId(`warden-${power}`)).toBeVisible();
  }
  // The player's own stronghold is raided too, and the call home is still there.
  await expect(page.getByTestId('home-call')).toBeVisible();

  // The assault: Ward on the partner's Starheart, paid from the player's own Aether.
  await skipTicks(page, seconds(15));
  await expect(page.getByTestId('aid-clock')).toContainText('Under raid');
  await expect(page.getByTestId('resource-aether')).toContainText('500');
  await page.keyboard.press('KeyY');
  await expect(page.getByTestId('warden-ward')).toHaveClass(/selected/);
  await expect(page.getByTestId('hint')).toHaveText(
    "Click one of your partner's buildings to use Ward on it. Right click puts it away.",
  );
  await clickOnGround(page, MIDDLE, MIDDLE);
  await skipTicks(page, 2);
  await expect(log).toContainText("You used Ward on your partner's Starheart.");
  await expect(page.getByTestId('resource-aether')).toContainText('400');
  await expect(page.getByTestId('warden-ward')).toBeDisabled();

  // The way back is one click, or the key that swaps views.
  await page.getByTestId('aid-home').click();
  await expect(aid).toBeHidden();
  await expect(page.getByTestId('defend')).toBeVisible();

  // Back with the partner until the raid there ends: view transitions to peaceful visiting until returning home.
  await page.getByTestId('aid-1').click();
  await expect(aid).toBeVisible();
  for (let step = 0; step < 14; step++) {
    const clockText = (await page.getByTestId('aid-clock').textContent()) ?? '';
    if (clockText.includes('At peace')) break;
    await skipTicks(page, seconds(15));
  }
  await expect(page.getByTestId('aid-clock')).toContainText('At peace');
  await expect(log).toContainText("Warden 4's raid on your partner is over");
  await page.getByTestId('aid-home').click();
  await expect(aid).toBeHidden();
  await expect(page.getByTestId('sky-chart')).toBeVisible();

  expect(errors).toEqual([]);
});

test('sends squads into the partner’s Garrison Hall, and they come out when it is raided', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await holdClock(page);
  await page.getByTestId('menu-team').click();
  await expect(page.getByTestId('phase')).toHaveText('Founding');
  const log = page.getByTestId('log');

  // The partner's Garrison Hall is on their card. With no squad ready there is nothing to send.
  const hall = page.getByTestId('partner-hall-1');
  const room = page.getByTestId('partner-hall-room-1');
  await expect(hall).toContainText('Their Garrison Hall');
  await expect(room).toHaveText('0 of 10');
  await expect(page.getByTestId('partner-hall-note-1')).toContainText('Train a squad to send in.');
  await expect(hall.locator('button')).toHaveCount(0);
  // The partner has no siege unit, so there is no line for one.
  await expect(page.getByTestId('partner-siege-1')).toBeHidden();

  // A War Hall, and two Kindling squads.
  await openTab(page, 'army');
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 7.5, MIDDLE - 3.5);
  await skipTicks(page, seconds(12) + 2);
  const train = page.getByTestId('train-kindling');
  await train.click();
  await train.click();
  await skipTicks(page, seconds(10) + 2);
  await expect(page.getByTestId('ready-kindling')).toHaveText('×2');
  await expect(page.getByTestId('army-room')).toHaveText('10 of 20');

  // One button for each kind that stands ready: its picture, and how many there are.
  const send = page.getByTestId('send-hall-1-kindling');
  await expect(send).toHaveText('2');
  await expect(send.getByTestId('portrait-kindling')).toBeVisible();
  await expect(send).toHaveAccessibleName(
    /^Send a Kindling squad into your partner's Garrison Hall\./,
  );
  await expect(page.getByTestId('partner-hall-note-1')).toBeHidden();

  // A squad that goes in leaves the player's army for good, and takes the hall's room.
  await send.click();
  await expect(log).toContainText(
    "Your Kindling squad went into your partner's Garrison Hall. It stays there to defend.",
  );
  await expect(room).toHaveText('5 of 10');
  await expect(room).toHaveAttribute('title', /1 of them is yours/);
  await expect(send).toHaveText('1');
  await expect(page.getByTestId('ready-kindling')).toHaveText('×1');
  await expect(page.getByTestId('army-room')).toHaveText('5 of 20');

  // The hall holds two Kindling squads. With the second inside there is nothing left to send.
  await send.click();
  await expect(room).toHaveText('10 of 10');
  await expect(hall.locator('button')).toHaveCount(0);
  await expect(page.getByTestId('army-room')).toHaveText('0 of 20');

  // A rival raids the partner. The squads come out when the raiders come close, and the
  // log says so though the player is at home.
  await skipTicks(page, seconds(170));
  await expect(log).toContainText("Warden 4's skyship set out for your partner's stronghold.");
  await skipTicks(page, seconds(30));
  await expect(log).toContainText("Your partner's garrison came out to fight.");

  // When the raid is over they go back inside, to wait for the next one.
  await skipTicks(page, seconds(110));
  await expect(log).toContainText("Warden 4's raid on your partner is over");
  await expect(room).toHaveText('10 of 10');
  expect(errors).toEqual([]);
});
