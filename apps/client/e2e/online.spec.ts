import { expect } from '@playwright/test';
import { openOnlineTab, test, watchForErrors } from './helpers.ts';

// The "Multiplayer" window, with a stand-in for the match server inside the
// page (`?server=loopback`): a Warden called Brindle takes a seat, and the
// stand-in plays the seats still open once the match starts, as the server does.

test('makes a match, shows its lobby and starts it', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./?server=loopback');
  await openOnlineTab(page, 'lobby');
  const online = page.getByTestId('online');
  await expect(online).toBeVisible();

  // The name is typed like any text: the game's own keys stay out of it.
  await page.getByTestId('online-name').fill('Ash of the Vale');
  await expect(page.getByTestId('online-join')).toBeDisabled();
  await page.getByTestId('online-create-duel').click();

  // The lobby: the code to give out, and the seats.
  await expect(page.getByTestId('online-code')).toHaveText('SKYAB');
  await expect(page.getByTestId('online-kind')).toHaveText('Duel');
  await expect(page.getByTestId('online-seat-0')).toContainText('Ash of the Vale');
  await expect(page.getByTestId('online-seat-0')).toContainText('You');
  // The other Warden sits down a moment later, and then the match can start.
  await expect(page.getByTestId('online-seat-1')).toContainText('Brindle');
  await expect(page.getByTestId('online-waiting')).toHaveText(
    'Everyone is here. Start the match when you are ready.',
  );
  await page.getByTestId('online-start').click();

  // The match is the server's from here, and it plays like any other.
  await expect(online).toHaveCount(0);
  await expect(page.getByTestId('topbar')).toBeVisible();
  await expect(page.getByTestId('phase')).toContainText('Founding');
  // The other Warden goes by the name they gave, on the sky chart and above it.
  await expect(page.getByTestId('rival-1')).toContainText('Brindle');
  await expect(page.getByTestId('scout-1')).toContainText('Raid Brindle');
  await expect(page.getByTestId('renown-1')).toHaveAttribute('title', /^Brindle: /);
  const clock = page.getByTestId('match-clock');
  const shown = await clock.textContent();
  await expect(clock).not.toHaveText(shown ?? '', { timeout: 15_000 });

  // Walking out leads to the menu, and no seat is kept to come back to.
  await page.getByTestId('pause').click();
  // Nobody can hold a match with other people in it, or start it again.
  await expect(page.getByTestId('pause-live')).toBeVisible();
  await expect(page.getByTestId('pause-restart')).toHaveCount(0);
  await expect(page.getByTestId('pause-quit')).toContainText('Leave Match');
  await page.getByTestId('pause-quit').click();
  await expect(page.getByTestId('pause-quit')).toContainText('Confirm Forfeit');
  await page.getByTestId('pause-quit').click();
  await page.getByTestId('menu-online').click();
  await expect(page.getByTestId('online-name')).toHaveValue('Ash of the Vale');
  await expect(page.getByTestId('online-come-back')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('joins a match from a link with its code, in the seat the server gives', async ({ page }) => {
  await page.goto('./?server=loopback&join=qwert');
  // The link opens the window on the Custom Lobby tab with the code filled in.
  await expect(page.getByTestId('online')).toBeVisible();
  await expect(page.getByTestId('online-code-input')).toHaveValue('QWERT');
  await page.getByTestId('online-join').click();

  await expect(page.getByTestId('online-code')).toHaveText('QWERT');
  await expect(page.getByTestId('online-seat-0')).toContainText('Brindle');
  await expect(page.getByTestId('online-seat-0')).toContainText('Host');
  await expect(page.getByTestId('online-seat-1')).toContainText('You');
  // Only the Warden who made the match starts it.
  await expect(page.getByTestId('online-start')).toHaveCount(0);
  await expect(page.getByTestId('online-waiting')).toHaveText(
    'Waiting for Brindle to start the match.',
  );

  // Brindle starts it, and the player has the second seat: the first is the rival.
  await expect(page.getByTestId('topbar')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('rival-0')).toContainText('Brindle');
  await expect(page.getByTestId('rival-1')).toHaveCount(0);
});

test('says why a code led nowhere, changes sides in a team match, and leaves', async ({ page }) => {
  await page.goto('./?server=loopback');
  await openOnlineTab(page, 'lobby');
  // Small letters and other signs are tidied as they are typed.
  const code = page.getByTestId('online-code-input');
  await code.fill('no-one');
  await expect(code).toHaveValue('NOONE');
  await code.press('Enter');
  await expect(page.getByTestId('online-error')).toHaveText(
    'There is no match with that code. Check the code. If it is right, both of you reload the page and make the match again.',
  );

  // A team match: the seats stand on their two sides, and an open one can be taken.
  await page.getByTestId('online-create-teams').click();
  await expect(page.getByTestId('online-kind')).toHaveText('Team match, two against two');
  // Brindle takes one seat. The other two stay open, for the server to play.
  await expect(page.getByTestId('online-seat-1')).toContainText('Brindle');
  await expect(page.getByTestId('online-waiting')).toHaveText(
    'Give the code to the Wardens you want to play. 2 seats are open: start now and the match server plays them.',
  );
  await page.getByTestId('online-take-3').click();
  await expect(page.getByTestId('online-seat-3')).toContainText('You');
  await expect(page.getByTestId('online-seat-0')).not.toContainText('You');

  // Escape leaves the lobby and the window, back to the menu.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('online')).toHaveCount(0);
  await expect(page.getByTestId('menu')).toBeVisible();
});

test('says so when it has no match server to call, and can show the lobby all the same', async ({
  page,
}) => {
  // `?server=off` is no address, which is how a build with no match server looks.
  await page.goto('./?server=off');
  await page.getByTestId('menu-online').click();
  await expect(page.getByTestId('online-off')).toBeVisible();
  await expect(page.getByTestId('online-name')).toHaveCount(0);
  await page.getByTestId('online-try').click();
  await expect(page.getByTestId('online-stand-in')).toBeVisible();
  await page.getByTestId('online-tab-lobby').click();
  await page.getByTestId('online-create-freeForAll3').click();
  await expect(page.getByTestId('online-kind')).toHaveText('Free-for-all, 3 Wardens');
  await expect(page.getByTestId('online-seat-1')).toContainText('Brindle');
  await expect(page.getByTestId('online-waiting')).toContainText('One seat is open');
});
