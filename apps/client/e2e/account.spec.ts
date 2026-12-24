/*
 * The Warden's account: a name, a stronghold and a record that are kept in the
 * browser, and in the cloud once the player signs in.
 *
 * The published game has no online service yet, so the first test is what a
 * player sees today. The second signs in to a stand-in for the service, which
 * the page uses when its address has `?cloud=stand-in`: it keeps its accounts
 * in the browser's own storage, where a test can put one and look at it.
 */
import { expect } from '@playwright/test';
import { openPractice, test, watchForErrors } from './helpers.ts';

/** A stronghold saved to an account, on another computer, some time ago. */
const AT_HOME = {
  v: 1,
  name: 'Skyward',
  nameAt: 1_000,
  blueprint: {
    tier: 1,
    layout: [
      { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
      { type: 'boltTurret', tile: { tx: 14, ty: 14 }, facing: 1, level: 1 },
    ],
  },
  blueprintAt: 1_000,
  record: { matches: 4, won: 3, raids: 9, sigils: 17, destroyed: 60, cleanDefenses: 2 },
  recordAt: 1_000,
};

test('keeps the Warden in the browser while nobody is signed in', async ({ page }) => {
  const errors = watchForErrors(page);
  // What an earlier visit left behind. See blueprint.spec.ts for why it is put
  // in before the page loads, and not by loading the page twice.
  const earlier = {
    v: 1,
    name: 'Old Hand',
    nameAt: 5,
    record: { matches: 2, won: 1 },
    recordAt: 5,
  };
  await page.addInitScript(
    `localStorage.setItem('shattersky.account.v1', ${JSON.stringify(JSON.stringify(earlier))})`,
  );
  // The stand-in for the match server, for the look at "Play online" at the end.
  await page.goto('./?server=loopback');

  const chip = page.getByTestId('menu-account');
  await expect(page.getByTestId('menu-warden')).toHaveText('Old Hand');
  await chip.click();

  const account = page.getByTestId('account');
  await expect(account).toBeVisible();
  await expect(page.getByTestId('record-matches')).toHaveText('2');
  await expect(page.getByTestId('record-won')).toHaveText('1');
  // Nobody is signed in: the window says where the save is, and offers to sign in.
  // The button is left alone here, because it would call the real online service.
  await expect(page.getByTestId('account-keeping')).toContainText('Saved in this browser');
  await expect(page.getByTestId('account-sign-in')).toBeVisible();

  // A new name. Typing it does not reach the game's keys: W and S would pan the camera.
  const name = page.getByTestId('account-name');
  await name.fill('  Wren  of West ');
  await name.press('Enter');
  await expect(name).toHaveValue('Wren of West');
  // A name with nothing in it is refused, and the old one stays.
  // It is typed straight after the first one, into the same field: a field that was
  // swapped for a new one when the name changed would lose it.
  await name.fill('   ');
  await expect(name).toHaveValue('   ');
  await name.press('Enter');
  await expect(page.getByTestId('account-notice')).toContainText('at least one letter');
  await expect(name).toHaveValue('Wren of West');

  await page.keyboard.press('Escape');
  await expect(account).toBeHidden();
  await expect(page.getByTestId('menu-warden')).toHaveText('Wren of West');
  const kept = await page.evaluate(
    () => JSON.parse(localStorage.getItem('shattersky.account.v1') ?? '{}') as { name?: string },
  );
  expect(kept.name).toBe('Wren of West');

  // A player has one name: "Play online" starts from the Warden's own.
  await page.getByTestId('menu-online').click();
  await expect(page.getByTestId('online-name')).toHaveValue('Wren of West');

  expect(errors).toEqual([]);
});

test('signs in and finds the stronghold saved on another computer', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.addInitScript(
    `localStorage.setItem('shattersky.stand-in.wardens', ${JSON.stringify(
      JSON.stringify({ 'stand-in-warden': AT_HOME }),
    )})`,
  );
  await page.goto('./?cloud=stand-in');

  // This browser has never seen the game: no name, no stronghold.
  await expect(page.getByTestId('menu-warden')).toHaveText('Warden');
  await openPractice(page);
  await expect(page.getByTestId('menu-raid-own')).toBeDisabled();
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-account').click();
  await expect(page.getByTestId('account-keeping')).toContainText('Saved in this browser');
  await page.getByTestId('account-sign-in').click();

  await expect(page.getByTestId('account-who')).toHaveText('Signed in as Stand-in Warden.');
  await expect(page.getByTestId('account-keeping')).toHaveAttribute('data-keeping', 'account');
  await expect(page.getByTestId('account-name')).toHaveValue('Skyward');
  await expect(page.getByTestId('record-sigils')).toHaveText('17');
  await expect(page.getByTestId('account-sign-in')).toHaveCount(0);

  // A change made here goes to the account.
  const name = page.getByTestId('account-name');
  await name.fill('Skyward Second');
  await name.press('Enter');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const wardens = JSON.parse(
          localStorage.getItem('shattersky.stand-in.wardens') ?? '{}',
        ) as Record<string, { name?: string }>;
        return wardens['stand-in-warden']?.name;
      }),
    )
    .toBe('Skyward Second');

  // The stronghold came with the account, and can be raided at once.
  await page.getByTestId('close-panel').click();
  await openPractice(page);
  await expect(page.getByTestId('menu-raid-own')).toBeEnabled();
  await page.getByTestId('close-panel').click();

  // Signed out, it all stays in this browser.
  await page.getByTestId('menu-account').click();
  await page.getByTestId('account-sign-out').click();
  await expect(page.getByTestId('account-notice')).toContainText('Signed out');
  await expect(page.getByTestId('account-sign-in')).toBeVisible();
  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('menu-warden')).toHaveText('Skyward Second');
  await openPractice(page);
  await expect(page.getByTestId('menu-raid-own')).toBeEnabled();

  expect(errors).toEqual([]);
});
