import { expect, type Page } from '@playwright/test';
import { openSettingsTab, test, watchForErrors } from './helpers.ts';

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

function sound(page: Page): Promise<SoundReport> {
  return page.evaluate<SoundReport>('window.shattersky.sound()');
}

test('is silent until the first click, then plays the click and the music', async ({
  page,
  browserName,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();
  // A raid plays behind the menu. Until the player clicks, a browser allows no
  // sound: the game must not try, must not complain, and must run all the same.
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()))
    .toBeGreaterThan(20);
  const before = await sound(page);
  expect(before.state).toBe('off');
  expect(before.played).toBe(0);
  expect(before.notes).toBe(0);

  await openSettingsTab(page, 'audio');
  await expect(page.getByTestId('settings')).toBeVisible();
  for (const name of ['volume', 'musicVolume', 'effectsVolume', 'muted']) {
    await expect(page.getByTestId(`setting-${name}`)).toBeVisible();
  }

  // Chrome's test browser always has somewhere to play to. The others may not
  // on a build server, and then the game stays silent, which is right.
  if (browserName === 'chromium') {
    await expect.poll(async () => (await sound(page)).state).toBe('running');
    // The click itself, or the window opening.
    await expect.poll(async () => (await sound(page)).played).toBeGreaterThan(0);
    // The menu's music.
    await expect.poll(async () => (await sound(page)).notes).toBeGreaterThan(4);
    expect((await sound(page)).mood).toBe('menu');
    // The sounds are built on a thread of their own, so that no frame waits for them.
    await expect.poll(async () => (await sound(page)).background).toBe(true);
    await expect
      .poll(async () => (await sound(page)).built, { timeout: 30_000 })
      .toBeGreaterThan(80);
    // And the wind over the island.
    await expect.poll(async () => (await sound(page)).wind).toBe(true);
    // The voice lines are fetched and made ready: all 59 of them.
    await expect.poll(async () => (await sound(page)).voices, { timeout: 30_000 }).toBe(59);
    // A line that is spoken has its words on screen while it lasts, and no longer.
    await page.evaluate("window.shattersky.say('assault')");
    await expect(page.getByTestId('caption')).toHaveText('The assault begins.');
    await expect.poll(async () => (await sound(page)).spoken).toBe(1);
    await expect(page.getByTestId('caption')).toBeHidden({ timeout: 15_000 });
    // With the words turned off, the line is spoken and nothing is shown.
    await openSettingsTab(page, 'accessibility');
    await page.getByTestId('setting-subtitles').uncheck();
    await page.evaluate("window.shattersky.say('openWar')");
    await expect.poll(async () => (await sound(page)).spoken).toBe(2);
    await expect(page.getByTestId('caption')).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('keeps the volume and the mute where the player put them', async ({ page, browserName }) => {
  const errors = watchForErrors(page);
  const saved = JSON.stringify({ quality: 'low', volume: 0.4, muted: false });
  await page.addInitScript(
    `localStorage.setItem('shattersky.settings.v1', ${JSON.stringify(saved)})`,
  );
  await page.goto('./');
  await openSettingsTab(page, 'audio');
  await expect(page.getByTestId('setting-volume')).toHaveValue('0.4');
  await expect(page.getByTestId('setting-muted')).not.toBeChecked();

  await page.getByTestId('setting-muted').check();
  const kept = await page.evaluate<string | null>(
    "window.localStorage.getItem('shattersky.settings.v1')",
  );
  expect(JSON.parse(kept ?? '{}')).toMatchObject({ volume: 0.4, muted: true });

  if (browserName === 'chromium') {
    // Muted, the music rests: no new notes are asked for.
    await expect.poll(async () => (await sound(page)).mood).toBeNull();
    const resting = (await sound(page)).notes;
    await page.waitForTimeout(700);
    expect((await sound(page)).notes).toBe(resting);
    await page.getByTestId('setting-muted').uncheck();
    await expect.poll(async () => (await sound(page)).notes).toBeGreaterThan(resting);
  }
  expect(errors).toEqual([]);
});

test('turns the sound off and back on with a key', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./?auto=0');
  // A key pressed before the game has started would reach nothing.
  await expect(page.getByTestId('backend')).toBeAttached();
  const muted = async (): Promise<unknown> => {
    const kept = await page.evaluate<string | null>(
      "window.localStorage.getItem('shattersky.settings.v1')",
    );
    return (JSON.parse(kept ?? '{}') as { muted?: unknown }).muted;
  };
  await page.keyboard.press('KeyM');
  await expect.poll(muted).toBe(true);
  await page.keyboard.press('KeyM');
  await expect.poll(muted).toBe(false);
  expect(errors).toEqual([]);
});

test('plays the sounds of a raid, and loses none of the game to them', async ({
  page,
  browserName,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./?seed=7');
  // An address with a seed goes straight to the raid, which plays itself.
  await expect(page.getByTestId('topbar')).toBeVisible();
  await page.getByTestId('topbar').click();
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()), { timeout: 60_000 })
    .toBeGreaterThan(200);
  if (browserName === 'chromium') {
    // Landings, blows and shots have been heard by now.
    expect((await sound(page)).played).toBeGreaterThan(5);
  }
  await expect(page.getByTestId('selfcheck')).toHaveText('passed');
  expect(errors).toEqual([]);
});
