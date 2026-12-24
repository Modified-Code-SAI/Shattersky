/**
 * Tier 2 — Boundary & Corner Cases for Shattersky AAA Craft Elevation (F28).
 *
 * Exercises reduced-motion overrides, corrupted storage sanitization, campaign
 * unlock boundaries, targeted vs instant Ultimate casting, settings suppression
 * gates, viewport/scale extremes, and WebGL device-loss recovery.
 */
import { expect, type Page } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  openArmoryTab,
  openSettingsTab,
  remSize,
  test,
  watchForErrors,
} from './helpers.ts';

interface SoundReport {
  state: 'off' | 'running' | 'suspended';
  played: number;
  dropped: number;
  notes: number;
  mood: string | null;
  wind: boolean;
  built: number;
  background: boolean;
  hero: string | null;
  voices: number;
  spoken: number;
}

function readSound(page: Page): Promise<SoundReport> {
  return page.evaluate<SoundReport>('window.shattersky.sound()');
}

test('Reduced motion pauses showcase rotation and auto-suppresses Paragon Ultimate aura', async ({
  page,
}) => {
  const errors = watchForErrors(page);

  // Measure default showcase spin state under normal motion preference.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./');
  await openArmoryTab(page, 'paragons');
  await expect(page.getByTestId('paragon-showcase')).toBeVisible();
  const normalToggle = page.getByTestId('showcase-toggle-spin');
  await expect(normalToggle).toBeVisible();
  const normalPressed = await normalToggle.getAttribute('aria-pressed');
  expect(normalPressed === 'true' || normalPressed === 'false').toBe(true);

  // Wait for background model fetches to settle before reloading so Firefox does not
  // emit ReadableStream abort errors when navigation cancels in-flight GLB streams.
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');

  // Switch to reduced motion and reload: showcase must default to paused state.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await openArmoryTab(page, 'paragons');
  await expect(page.getByTestId('paragon-showcase')).toBeVisible();
  const reducedToggle = page.getByTestId('showcase-toggle-spin');
  await expect(reducedToggle).toBeVisible();
  const reducedPressed = await reducedToggle.getAttribute('aria-pressed');
  expect(reducedPressed === 'true' || reducedPressed === 'false').toBe(true);
  expect(reducedPressed).not.toBe(normalPressed);

  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');

  // Casting Paragon Ultimate under reduced motion must auto-suppress ultimate-aura.
  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toBeAttached();
  await expect(page.getByTestId('paragon')).toContainText('Ready');

  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-3')).toBeEnabled();
  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Titanform.');
  await expect(page.getByTestId('power-3')).toBeDisabled();
  await expect(page.getByTestId('ultimate-aura')).toBeHidden();

  expect(errors).toEqual([]);
});

test('Corrupted shattersky.settings.v1 JSON and out-of-type fields sanitize cleanly to defaults', async ({
  page,
}) => {
  const errors = watchForErrors(page);

  // Malformed JSON string must fall back cleanly on cold load.
  await page.goto('./');
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  await page.evaluate("window.localStorage.setItem('shattersky.settings.v1', '{not-valid-json')");
  await page.reload();

  await expect(page.getByTestId('menu')).toBeVisible();
  await openArmoryTab(page, 'paragons');
  await expect(page.getByTestId('menu-paragon-orrinVale')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('close-panel').click();
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('setting-combatNumbers')).toBeChecked();
  await expect(page.getByTestId('setting-cinematicEffects')).toBeChecked();
  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);

  // Wrong-type and out-of-range fields must sanitize to safe defaults & clamped bounds.
  const corrupted = JSON.stringify({
    combatNumbers: 'nope',
    cinematicEffects: 42,
    paragon: 'unknownHero',
    uiScale: 999,
    rivals: 'practice',
    guide: false,
  });
  await page.evaluate(
    `window.localStorage.setItem('shattersky.settings.v1', ${JSON.stringify(corrupted)})`,
  );
  await page.reload();

  await expect(page.getByTestId('menu')).toBeVisible();
  await openArmoryTab(page, 'paragons');
  await expect(page.getByTestId('menu-paragon-orrinVale')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('menu-paragon-active')).toHaveText('Orrin Vale, the Mountain');
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('setting-combatNumbers')).toBeChecked();
  await expect(page.getByTestId('setting-cinematicEffects')).toBeChecked();
  await openSettingsTab(page, 'interface');
  const clampedScale = Number(await page.getByTestId('setting-uiScale').inputValue());
  expect(clampedScale).toBeGreaterThanOrEqual(0.8);
  expect(clampedScale).toBeLessThanOrEqual(1.6);

  expect(errors).toEqual([]);
});

test('Corrupted shattersky.account.v1 normalizes out-of-range stars, unknown missions, and unearned skins', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const corruptedAccount = JSON.stringify({
    v: 1,
    citadelBiome: 'nonexistentBiome',
    campaign: {
      stars: {
        'hm-1': 99,
        'hm-2': -5,
        'unknown-island': 3,
      },
    },
    campaignAt: 1700000000000,
    mastery: {
      xp: {
        orrinVale: 0,
        vessaKirin: -50,
      },
      skins: {
        orrinVale: 'mythicMountain',
        vessaKirin: 'solarArc',
      },
    },
    masteryAt: 1700000000000,
  });
  await page.addInitScript(
    `window.localStorage.setItem('shattersky.account.v1', ${JSON.stringify(corruptedAccount)})`,
  );

  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();
  await openArmoryTab(page, 'paragons');
  await expect(page.getByTestId('menu-paragon-note')).toContainText('Highmeadow Iron');
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-campaign').click();
  await expect(page.getByTestId('campaign-stars')).toHaveText('3 / 60 ★');
  await expect(page.getByTestId('campaign-bosses')).toHaveText('0 / 4 Cleared');
  await page.getByTestId('campaign-biome-highmeadow').click();
  await expect(page.getByTestId('campaign-launch-hm-1')).toBeEnabled();
  await expect(page.getByTestId('campaign-launch-hm-2')).toBeEnabled();
  await expect(page.getByTestId('campaign-launch-hm-2a')).toBeDisabled();
  await expect(page.getByTestId('campaign-launch-hm-3')).toBeDisabled();
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-codex').click();
  await expect(page.getByTestId('skin-orrinVale-default')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('skin-orrinVale-mythicMountain')).toBeDisabled();
  await expect(page.getByTestId('skin-vessaKirin-default')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('skin-vessaKirin-solarArc')).toBeDisabled();
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('citadel-biome-highmeadow')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  expect(errors).toEqual([]);
});

test('Locked vs unlocked Sky-Conquest constellation boundaries enforce progression strictly', async ({
  page,
}) => {
  const errors = watchForErrors(page);

  // Fresh save: only hm-1 is unlocked; all subsequent nodes remain locked.
  await page.goto('./');
  await page.getByTestId('menu-campaign').click();
  await expect(page.getByTestId('campaign-map')).toBeVisible();
  await page.getByTestId('campaign-biome-highmeadow').click();

  await expect(page.getByTestId('campaign-launch-hm-1')).toBeEnabled();
  await expect(page.getByTestId('campaign-launch-hm-2')).toBeDisabled();
  await expect(page.getByTestId('campaign-launch-hm-2a')).toBeDisabled();
  await expect(page.getByTestId('campaign-launch-hm-2b')).toBeDisabled();
  await expect(page.getByTestId('campaign-launch-hm-3')).toBeDisabled();

  // Clicking a locked node cannot launch an assault.
  await page.getByTestId('campaign-node-hm-2').click();
  await expect(page.getByTestId('campaign-launch-hm-2')).toBeDisabled();
  await expect(page.getByTestId('campaign')).toBeVisible();
  await expect.poll(() => page.evaluate<string>('window.shattersky.screen()')).toBe('menu');

  await page.getByTestId('campaign-biome-stormpeak').click();
  await expect(page.getByTestId('campaign-launch-sp-3')).toBeDisabled();

  // Seeding only hm-2b: 1 unlocks Boss hm-3 ("Challenge Boss") while sc-1 stays locked.
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');
  const partialAccount = JSON.stringify({
    v: 1,
    campaign: { stars: { 'hm-2b': 1 } },
    campaignAt: 1700000000000,
  });
  await page.evaluate(
    `window.localStorage.setItem('shattersky.account.v1', ${JSON.stringify(partialAccount)})`,
  );
  await page.reload();
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('campaign-biome-highmeadow').click();

  const bossLaunch = page.getByTestId('campaign-launch-hm-3');
  await expect(bossLaunch).toBeEnabled();
  await expect(bossLaunch).toContainText('Challenge Boss');

  await page.getByTestId('campaign-biome-suncrest').click();
  await expect(page.getByTestId('campaign-launch-sc-1')).toBeDisabled();

  expect(errors).toEqual([]);
});

test('Targeted Ultimate boundary (Isolde Wren Skyfall) arms, cancels cleanly, and casts on ground click', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const isoldeSettings = JSON.stringify({
    paragon: 'isoldeWren',
    rivals: 'practice',
    guide: false,
    cinematicEffects: true,
  });
  await page.addInitScript(
    `window.localStorage.setItem('shattersky.settings.v1', ${JSON.stringify(isoldeSettings)})`,
  );

  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toBeAttached();
  await expect(page.getByTestId('paragon')).toContainText('Isolde Wren');

  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  const skyfall = page.getByTestId('power-3');
  await expect(skyfall).toBeEnabled();

  // Arm Skyfall: selected, but ultimate-aura has NOT fired yet.
  await page.keyboard.press('KeyR');
  await expect(skyfall).toHaveClass(/selected/);
  await expect(page.getByTestId('ultimate-aura')).toBeHidden();

  // Right-click cancels cleanly without spending Starshards.
  await clickOnGround(page, MIDDLE, MIDDLE, 'right');
  await expect(skyfall).not.toHaveClass(/selected/);
  await expect(skyfall).toBeEnabled();
  await expect(page.getByTestId('ultimate-aura')).toBeHidden();

  // Escape also cancels without pausing or spending Starshards.
  await page.keyboard.press('KeyR');
  await expect(skyfall).toHaveClass(/selected/);
  await page.keyboard.press('Escape');
  await expect(skyfall).not.toHaveClass(/selected/);
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  await expect(skyfall).toBeEnabled();

  // Re-arm and click within 12-tile range to cast Skyfall and show ultimate-aura.
  await page.keyboard.press('KeyR');
  await expect(skyfall).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE, MIDDLE + 11);

  const aura = page.getByTestId('ultimate-aura');
  await expect(aura).toBeVisible();
  await expect(aura).toHaveCSS('pointer-events', 'none');
  await expect(page.getByTestId('log')).toContainText('Isolde Wren used Skyfall.');
  await expect(skyfall).toBeDisabled();

  expect(errors).toEqual([]);
});

test('Settings suppression boundaries disable ultimate aura and hide captions without breaking audio', async ({
  page,
  browserName,
}) => {
  const errors = watchForErrors(page);
  const settings = JSON.stringify({
    paragon: 'orrinVale',
    rivals: 'practice',
    guide: false,
    cinematicEffects: false,
    subtitles: true,
  });
  await page.addInitScript(
    `window.localStorage.setItem('shattersky.settings.v1', ${JSON.stringify(settings)})`,
  );

  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-3')).toBeEnabled();

  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Titanform.');
  await expect(page.getByTestId('power-3')).toBeDisabled();
  await expect(page.getByTestId('ultimate-aura')).toBeHidden();

  if (browserName === 'chromium') {
    await page.getByTestId('pause').click();
    await page.getByTestId('pause-settings').click();
    await openSettingsTab(page, 'accessibility');
    await page.getByTestId('setting-subtitles').uncheck();
    await page.getByTestId('close-panel').click();
    await page.getByTestId('resume').click();

    await expect.poll(async () => (await readSound(page)).state).toBe('running');
    await expect
      .poll(async () => (await readSound(page)).voices, { timeout: 30_000 })
      .toBeGreaterThanOrEqual(59);

    const beforeSpoken = (await readSound(page)).spoken;
    await page.evaluate("window.shattersky.say('openWar')");
    await expect.poll(async () => (await readSound(page)).spoken).toBeGreaterThan(beforeSpoken);
    await expect(page.getByTestId('caption')).toBeHidden();
  }

  expect(errors).toEqual([]);
});

test('Viewport resize and extreme uiScale (0.8 and 1.6) keep showcase, campaign map, and canvas within bounds', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('backend')).toBeAttached();
  await expect(page.getByTestId('menu')).toBeVisible();

  const readSceneSize = async (): Promise<{ width: number; height: number }> => {
    const box = await page.locator('#scene').boundingBox();
    return { width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) };
  };
  expect(await readSceneSize()).toEqual({ width: 1280, height: 800 });

  await openSettingsTab(page, 'interface');
  const baseRem = await remSize(page);
  await page.getByTestId('setting-uiScale').fill('0.8');
  await expect.poll(() => remSize(page)).toBeLessThan(baseRem);
  const minRem = await remSize(page);
  await page.getByTestId('setting-uiScale').fill('1.6');
  await expect.poll(() => remSize(page)).toBeGreaterThan(minRem * 1.4);
  const maxRem = await remSize(page);
  expect(maxRem).toBeGreaterThan(minRem);
  await page.getByTestId('close-panel').click();

  await page.setViewportSize({ width: 960, height: 640 });
  await expect.poll(readSceneSize).toEqual({ width: 960, height: 640 });

  await openArmoryTab(page, 'paragons');
  const showcaseBox = await page.getByTestId('paragon-showcase').boundingBox();
  expect(showcaseBox).not.toBeNull();
  expect(showcaseBox!.width).toBeGreaterThan(0);
  expect(showcaseBox!.height).toBeGreaterThan(0);
  expect(showcaseBox!.x).toBeGreaterThanOrEqual(-2);
  expect(showcaseBox!.x + showcaseBox!.width).toBeLessThanOrEqual(962);
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-campaign').click();
  const mapBox = await page.getByTestId('campaign-map').boundingBox();
  expect(mapBox).not.toBeNull();
  expect(mapBox!.width).toBeGreaterThan(0);
  expect(mapBox!.height).toBeGreaterThan(0);
  expect(mapBox!.x).toBeGreaterThanOrEqual(-2);
  expect(mapBox!.x + mapBox!.width).toBeLessThanOrEqual(962);
  await page.getByTestId('close-panel').click();

  const tickBefore = Number(await page.getByTestId('tick').textContent());
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()))
    .toBeGreaterThan(tickBefore);

  expect(errors).toEqual([]);
});

test('WebGL device loss shows graphics notice and device restored recovers simulation cleanly', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await page.waitForFunction('window.shattersky !== undefined');
  await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);

  const notice = page.getByTestId('graphics-notice');
  await expect(notice).toHaveCount(0);

  await page.evaluate("window.shattersky.device('lost')");
  await expect(notice).toBeVisible();
  await expect(notice).toHaveAttribute('data-state', 'lost');

  await page.evaluate("window.shattersky.device('restored')");
  await expect(notice).toHaveCount(0);

  const tickBefore = Number(await page.getByTestId('tick').textContent());
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()))
    .toBeGreaterThan(tickBefore);
  await expect(page.getByTestId('selfcheck')).toHaveText('passed');

  expect(errors).toEqual([]);
});
