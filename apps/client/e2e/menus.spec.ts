import { expect } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  openHelpTab,
  openPractice,
  openSettingsTab,
  remSize,
  test,
  watchForErrors,
} from './helpers.ts';

test('opens on the main menu and starts a campaign raid in one click', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  await expect(page.getByTestId('menu')).toBeVisible();
  await expect(page.getByTestId('menu')).toContainText('Shattersky');
  // A raid plays behind the menu.
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()))
    .toBeGreaterThan(20);

  // Nothing is saved yet, so Raid Citadel is disabled inside Practice (vs AI).
  await openPractice(page);
  await expect(page.getByTestId('menu-raid-own')).toBeDisabled();
  await page.getByTestId('close-panel').click();

  // Single-player golden path: 1-click Play launches Campaign Island 1.
  await page.getByTestId('menu-play').click();
  await expect(page.getByTestId('menu')).toBeHidden();
  await expect(page.getByTestId('topbar')).toBeVisible();
  await expect(page.getByTestId('objective-pill')).toBeVisible();
  await expect(page.getByTestId('raid-mission')).toContainText('Windmill Watch');
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');
  await expect(page.getByTestId('hint')).toHaveText(
    'Pick a squad, then click the sandy ring to land it.',
  );

  expect(errors).toEqual([]);
});

test('explains the controls', async ({ page }) => {
  await page.goto('./');
  await openHelpTab(page, 'controls');
  const help = page.getByTestId('help');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Shift and left drag');
  await expect(help).toContainText('W or ↑');
  // Escape closes a window.
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(page.getByTestId('menu')).toBeVisible();
});

test('says in its credits that the characters are machine generated', async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('menu-credits').click();
  const credits = page.getByTestId('credits');
  await expect(credits).toBeVisible();
  // The licence of the tool that shaped them asks for both of these, where players see them.
  await expect(page.getByTestId('credits-characters')).toContainText('machine generated');
  await expect(page.getByTestId('credits-characters')).toContainText('Tencent Hunyuan3D-2');
  await expect(page.getByTestId('credits-no-link')).toContainText('has any part in this game');
  await expect(page.getByTestId('credits-voices')).toContainText('machine generated');
  await page.getByTestId('close-panel').click();
  await expect(credits).toBeHidden();
  await expect(page.getByTestId('menu')).toBeVisible();
});

test('pauses a raid, and Escape puts a card down before it opens the menu', async ({ page }) => {
  await page.goto('./?auto=0');
  const kindling = page.getByTestId('squad-kindling');
  await kindling.click();
  await expect(kindling).toHaveClass(/selected/);

  await page.keyboard.press('Escape');
  await expect(kindling).not.toHaveClass(/selected/);
  await expect(page.getByTestId('pause-menu')).toBeHidden();

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  // Time stands still while the game is paused.
  const tick = page.getByTestId('tick');
  const paused = await tick.textContent();
  await page.waitForTimeout(600);
  expect(await tick.textContent()).toBe(paused);

  await page.getByTestId('resume').click();
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  await expect.poll(async () => Number(await tick.textContent())).toBeGreaterThan(Number(paused));

  // The menu button in the top bar opens it too, and leads back to the main menu.
  await page.getByTestId('pause').click();
  await page.getByTestId('pause-quit').click();
  await expect(page.getByTestId('menu')).toBeVisible();
});

test('changes a key, keeps it after a reload, and puts it back', async ({ page }) => {
  await page.goto('./');
  await openSettingsTab(page, 'controls');
  const key = page.getByTestId('bind-panForward-0');
  await expect(key).toHaveText('W');

  await key.click();
  await expect(key).toHaveText('Press a key');
  await page.keyboard.press('KeyI');
  await expect(key).toHaveText('I');

  // Giving an action a key that another one has takes it from the other, and says so.
  await page.getByTestId('bind-rotateLeft-0').click();
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('bind-rotateRight-0')).toHaveText('Not set');
  await expect(page.getByTestId('settings-notice')).toHaveText('E was taken from: Turn right.');

  // Escape leaves a key as it was.
  await page.getByTestId('bind-panBack-0').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('bind-panBack-0')).toHaveText('S');
  await expect(page.getByTestId('settings')).toBeVisible();

  await page.reload();
  await openSettingsTab(page, 'controls');
  await expect(page.getByTestId('bind-panForward-0')).toHaveText('I');

  await page.getByTestId('reset-keys').click();
  await page.getByTestId('reset-keys').click();
  await expect(page.getByTestId('bind-panForward-0')).toHaveText('W');
  await expect(page.getByTestId('bind-rotateRight-0')).toHaveText('E');
});

test('shows the technical readout when asked, and scales the interface', async ({ page }) => {
  await page.goto('./?auto=0');
  const backend = page.getByTestId('backend');
  // The readout is on the page, out of sight, once the game has started. A key
  // pressed before that would reach nothing.
  await expect(backend).toBeAttached();
  await expect(backend).toBeHidden();
  await page.keyboard.press('F3');
  await expect(backend).toBeVisible();
  await expect(page.getByTestId('checksum')).toHaveText(/^[0-9A-F]{8}$/);

  await page.getByTestId('pause').click();
  await page.getByTestId('pause-settings').click();
  await openSettingsTab(page, 'interface');
  const before = await remSize(page);
  await page.getByTestId('setting-uiScale').fill('1.5');
  await expect.poll(() => remSize(page)).toBeGreaterThan(before);
  // Done goes back to the pause menu it was opened from.
  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('pause-menu')).toBeVisible();
});

test('Sunlit Sky-Atlas overhaul: borderless rail, 32:9 safe clamp, and 3D proximity building ring', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  // 32:9 ultrawide viewport clamps HUD/title rail to centered 16:9 safe zone with zero overflow.
  await page.setViewportSize({ width: 5120, height: 1440 });
  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();
  const ultrawide = await page.evaluate(() => {
    const clamp = document.querySelector<HTMLElement>('.title-safe-clamp');
    const r = clamp?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      clampLeft: r?.left ?? 0,
      clampWidth: r?.width ?? 0,
      drawerState: document.querySelector('.menu-shell')?.getAttribute('data-drawer') ?? '',
    };
  });
  expect(ultrawide.overflow).toBeLessThanOrEqual(2);
  expect(ultrawide.clampLeft).toBeGreaterThan(1000);
  expect(ultrawide.clampWidth).toBeLessThanOrEqual(2600);
  expect(ultrawide.drawerState).toBe('closed');

  // Desktop viewport: wait for canvas resize, then verify Citadel builder proximity action ring.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(async () => {
      const box = await page.locator('#scene').boundingBox();
      return { width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) };
    })
    .toEqual({ width: 1280, height: 800 });
  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('objective-pill')).toBeVisible();
  const turret = page.getByTestId('piece-boltTurret');
  await turret.click();
  await expect(turret).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE - 6.5, MIDDLE - 2.5);
  await expect(turret).toContainText('1/2');
  await page.keyboard.press('Escape');
  await expect(turret).not.toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE - 6.5, MIDDLE - 2.5);
  await expect(page.getByTestId('selection')).toContainText('Bolt Turret');

  const ring = page.getByTestId('proximity-ring');
  await expect(ring).toBeVisible();
  await expect(page.getByTestId('prox-rotate')).toBeVisible();
  await page.getByTestId('prox-rotate').click();
  await expect(page.getByTestId('selection')).toContainText('Bolt Turret');
  expect(errors).toEqual([]);
});

test('says why the picture stands still when the graphics card goes away', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction('window.shattersky !== undefined');
  const notice = page.getByTestId('graphics-notice');
  await expect(notice).toHaveCount(0);

  // The stage brings the picture back by itself, and says when it is back.
  await page.evaluate("window.shattersky.device('lost')");
  await expect(notice).toContainText('It comes back by itself');
  await page.evaluate("window.shattersky.device('restored')");
  await expect(notice).toHaveCount(0);

  // When it cannot, only a reload helps, and the notice offers one.
  await page.evaluate("window.shattersky.device('gone')");
  await expect(notice).toContainText('Reload the page to go on.');
  await expect(notice.getByRole('button', { name: 'Reload the page' })).toBeVisible();
});
