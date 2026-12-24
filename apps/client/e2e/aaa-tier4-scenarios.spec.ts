/**
 * Tier 4 — Real-World End-to-End Application Scenarios (F28).
 *
 * Exercises full player sessions from cold boot through Hero Select, Home
 * Citadel biome tours, Campaign Boss assaults, accessibility-first competitive
 * play, and full Chromium orchestral audio + 59-voice caption flows.
 */
import { expect, type Page, type Request } from '@playwright/test';
import {
  MIDDLE,
  cameraView,
  clickOnGround,
  dragOnGround,
  openArmoryTab,
  openSettingsTab,
  skipTicks,
  test,
  watchForErrors,
} from './helpers.ts';

const MB = 1024 * 1024;
const FIRST_DOWNLOAD_BUDGET = 60 * MB;
const NETWORK_QUIET_MS = 750;
const PORTRAIT_SIDE = 192;
const MAX_FLOATING_TELEMETRY = 36;
const MAX_WORLD_POPUPS = 14;

interface NetworkWatch {
  readonly problems: string[];
  readonly finished: Request[];
  readonly pending: Set<Request>;
  quietFor(): number;
}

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

interface CaptionPortraitProbe {
  readonly hasImg: boolean;
  readonly complete: boolean;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

interface StoredAccount {
  citadelBiome?: string;
}

const ALL_PARAGONS = ['orrinVale', 'vessaKirin', 'isoldeWren', 'solMaren'] as const;
const ALL_BIOMES = ['highmeadow', 'suncrest', 'frostspire', 'stormpeak'] as const;

function watchSession(page: Page): NetworkWatch {
  const problems: string[] = [];
  const finished: Request[] = [];
  const pending = new Set<Request>();
  let lastActivity = Date.now();

  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  page.on('request', (request) => {
    pending.add(request);
    lastActivity = Date.now();
  });
  page.on('requestfinished', (request) => {
    pending.delete(request);
    finished.push(request);
    lastActivity = Date.now();
  });
  page.on('requestfailed', (request) => {
    pending.delete(request);
    lastActivity = Date.now();
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText ?? '?'})`);
  });
  page.on('response', (response) => {
    const url = response.url();
    if (response.status() >= 400) problems.push(`${response.status()} for ${url}`);
    const contentType = response.headers()['content-type'] ?? '';
    const pathname = new URL(url).pathname;
    if (
      contentType.includes('text/html') &&
      /\.[a-z0-9]+$/i.test(pathname) &&
      !pathname.endsWith('.html')
    ) {
      problems.push(`${url} returned text/html instead of an asset`);
    }
  });

  return { problems, finished, pending, quietFor: () => Date.now() - lastActivity };
}

async function waitForNetworkSettled(page: Page, seen: NetworkWatch): Promise<void> {
  const icons = new Set(
    await page.evaluate<string[]>(
      'Array.from(document.querySelectorAll(\'link[rel~="icon"]\'), (link) => link.href)',
    ),
  );
  await expect
    .poll(
      () => {
        const active = [...seen.pending]
          .map((request) => request.url())
          .filter((url) => !icons.has(url));
        return active.length === 0 && seen.quietFor() >= NETWORK_QUIET_MS;
      },
      { timeout: 30_000, intervals: [150, 250, 400] },
    )
    .toBe(true);
}

function readSound(page: Page): Promise<SoundReport> {
  return page.evaluate<SoundReport>('window.shattersky.sound()');
}

function probeCaptionPortrait(page: Page): Promise<CaptionPortraitProbe> {
  return page.evaluate<CaptionPortraitProbe>(`(() => {
    const el = document.querySelector('[data-testid="caption"]');
    if (!el) return { hasImg: false, complete: false, naturalWidth: 0, naturalHeight: 0 };
    const parent = el.parentElement;
    const dedicatedParent =
      parent !== null && parent.id !== 'hud' && parent !== document.body ? parent : null;
    const img = el.querySelector('img') ?? dedicatedParent?.querySelector('img') ?? null;
    if (!img) return { hasImg: false, complete: false, naturalWidth: 0, naturalHeight: 0 };
    return {
      hasImg: true,
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    };
  })()`);
}

test('Scenario 1 — New Warden cold-boot session stays under 60 MB budget through Hero Select and hm-1 assault', async ({
  page,
}, testInfo) => {
  const seen = watchSession(page);
  await page.goto('./');

  await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);
  await expect(page.getByTestId('selfcheck')).toHaveText('passed');
  await expect(page.getByTestId('menu')).toBeVisible();
  await waitForNetworkSettled(page, seen);

  let totalBytes = 0;
  for (const request of seen.finished) {
    const sizes = await request.sizes().catch(() => null);
    totalBytes += sizes?.responseBodySize ?? 0;
  }
  testInfo.annotations.push({
    type: 'cold-boot transfer',
    description: `${(totalBytes / MB).toFixed(2)} MB across ${seen.finished.length} requests`,
  });
  expect(totalBytes).toBeGreaterThan(0);
  expect(totalBytes).toBeLessThan(FIRST_DOWNLOAD_BUDGET);
  expect(seen.problems).toEqual([]);

  // Inspect all 4 Paragons in Armory, verify 192x192 portraits & showcase spin control, then pick Vessa Kirin.
  await openArmoryTab(page, 'paragons');
  for (const id of ALL_PARAGONS) {
    const btn = page.getByTestId(`menu-paragon-${id}`);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    const portrait = btn.getByTestId(`portrait-${id}`).locator('img');
    await expect(portrait).toHaveJSProperty('complete', true);
    await expect(portrait).toHaveJSProperty('naturalWidth', PORTRAIT_SIDE);
    await expect(portrait).toHaveJSProperty('naturalHeight', PORTRAIT_SIDE);
    await expect(page.getByTestId('paragon-showcase')).toBeVisible();
  }

  const spinToggle = page.getByTestId('showcase-toggle-spin');
  const beforeSpin = await spinToggle.getAttribute('aria-pressed');
  await spinToggle.click();
  await expect(spinToggle).toHaveAttribute(
    'aria-pressed',
    beforeSpin === 'true' ? 'false' : 'true',
  );

  await page.getByTestId('menu-paragon-vessaKirin').click();
  await page.getByTestId('close-panel').click();
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('campaign-biome-highmeadow').click();
  await page.getByTestId('campaign-node-hm-1').click();
  await expect(page.getByTestId('campaign-briefing')).toContainText('Windmill Watch');
  await expect(page.getByTestId('campaign-briefing')).toContainText('Captain Rowan');
  await page.getByTestId('campaign-launch-hm-1').click();

  await expect(page.getByTestId('raid-mission')).toContainText('Windmill Watch');
  await expect(page.getByTestId('backend')).toBeAttached();

  // Land squads and Vessa Kirin, then cast Lightning Dash (power-1) and Tempest Run (power-3).
  await page.getByTestId('squad-kindling').click();
  await dragOnGround(page, [
    [MIDDLE + 13, MIDDLE + 13],
    [MIDDLE + 6, MIDDLE + 6],
    [MIDDLE + 1, MIDDLE + 1],
  ]);
  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-1')).toBeEnabled();
  await expect(page.getByTestId('power-3')).toBeEnabled();

  await page.keyboard.press('KeyF');
  await clickOnGround(page, MIDDLE, MIDDLE + 12);
  await expect(page.getByTestId('log')).toContainText('Vessa Kirin used Lightning Dash.');
  await skipTicks(page, 6);
  await expect(page.getByTestId('power-3')).toBeEnabled();

  const camBeforeUlt = await cameraView(page);
  await page.keyboard.press('KeyR');

  const aura = page.getByTestId('ultimate-aura');
  await expect(aura).toBeVisible();
  await expect(aura).toHaveCSS('pointer-events', 'none');

  const feed = page.getByTestId('combat-feed');
  await expect(feed).toBeVisible();
  await expect(feed).toHaveCSS('pointer-events', 'none');

  await expect(page.getByTestId('log')).toContainText('Vessa Kirin used Tempest Run.');

  const camAfterUlt = await cameraView(page);
  expect(camAfterUlt.focusX).toBeCloseTo(camBeforeUlt.focusX, 2);
  expect(camAfterUlt.focusZ).toBeCloseTo(camBeforeUlt.focusZ, 2);
  expect(camAfterUlt.yaw).toBeCloseTo(camBeforeUlt.yaw, 2);

  await skipTicks(page, 25);
  const labelCounts = await page.evaluate<{
    readonly totalVisible: number;
    readonly numericCombat: number;
  }>(`(() => {
    const root = document.getElementById('labels');
    if (!root) return { totalVisible: 0, numericCombat: 0 };
    const numericPattern = /^[-−+]?\\d+!?$/;
    let totalVisible = 0;
    let numericCombat = 0;
    for (const child of Array.from(root.children)) {
      const style = getComputedStyle(child);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (Number.parseFloat(style.opacity) <= 0.01) continue;
      totalVisible += 1;
      const text = (child.textContent ?? '').trim();
      if (numericPattern.test(text)) numericCombat += 1;
    }
    return { totalVisible, numericCombat };
  })()`);
  expect(labelCounts.numericCombat).toBeLessThanOrEqual(MAX_FLOATING_TELEMETRY);
  expect(labelCounts.totalVisible).toBeLessThanOrEqual(MAX_FLOATING_TELEMETRY + MAX_WORLD_POPUPS);

  await page.getByTestId('retreat').click();
  await expect(page.getByTestId('result')).toBeVisible();
  await expect(page.getByTestId('result-mission')).toBeVisible();
  await page.getByTestId('to-menu').click();
  await expect(page.getByTestId('menu')).toBeVisible();

  expect(seen.problems).toEqual([]);
});

test('Scenario 2 — Veteran Warden tours all 4 Home Citadel biomes and assaults Obsidian Sovereign Vorn (sp-3)', async ({
  page,
}) => {
  test.slow();
  const errors = watchForErrors(page);
  const veteranAccount = JSON.stringify({
    v: 1,
    citadelBiome: 'highmeadow',
    citadelBiomeAt: 1700000000000,
    campaign: {
      stars: {
        'hm-2b': 3,
        'sc-2b': 3,
        'fs-2b': 3,
        'sp-2b': 3,
      },
    },
    campaignAt: 1700000000000,
    mastery: {
      xp: {
        orrinVale: 3200,
        vessaKirin: 3200,
        isoldeWren: 3200,
        solMaren: 3200,
      },
      skins: {
        orrinVale: 'mythicMountain',
        vessaKirin: 'mythicTempest',
        isoldeWren: 'mythicGravity',
        solMaren: 'mythicDawn',
      },
    },
    masteryAt: 1700000000000,
  });
  await page.addInitScript(
    `window.localStorage.setItem('shattersky.account.v1', ${JSON.stringify(veteranAccount)})`,
  );

  await page.goto('./');
  await page.getByTestId('menu-build').click();

  for (const biome of ALL_BIOMES) {
    const btn = page.getByTestId(`citadel-biome-${biome}`);
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    const tickBefore = Number(await page.getByTestId('tick').textContent());
    await expect
      .poll(async () => Number(await page.getByTestId('tick').textContent()))
      .toBeGreaterThan(tickBefore);
    await expect
      .poll(async () => {
        const raw = await page.evaluate<string | null>(
          "window.localStorage.getItem('shattersky.account.v1')",
        );
        return (JSON.parse(raw ?? '{}') as StoredAccount).citadelBiome;
      })
      .toBe(biome);
    await expect(page.getByTestId('selfcheck')).toHaveText('passed');
  }

  // Return to menu, select Sol Maren, and challenge Stormpeak Boss sp-3.
  await page.getByTestId('pause').click();
  await page.getByTestId('pause-quit').click();
  await expect(page.getByTestId('menu')).toBeVisible();

  await openArmoryTab(page, 'paragons');
  await page.getByTestId('menu-paragon-solMaren').click();
  await expect(page.getByTestId('menu-paragon-note')).toContainText('Mythic Sovereign');
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('campaign-biome-stormpeak').click();
  await page.getByTestId('campaign-node-sp-3').click();
  const briefing = page.getByTestId('campaign-briefing');
  await expect(briefing).toContainText('Citadel of the Sovereign');
  await expect(briefing).toContainText('Obsidian Sovereign Vorn');
  await expect(page.getByTestId('mutator-sp-3-bossEnrage')).toBeVisible();

  await page.getByTestId('campaign-launch-sp-3').click();
  const banner = page.getByTestId('ceremony-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveCSS('pointer-events', 'none');
  await expect(page.getByTestId('raid-mission')).toContainText('Citadel of the Sovereign');

  await page.keyboard.press('Digit1');
  await dragOnGround(page, [
    [MIDDLE + 13, MIDDLE + 13],
    [MIDDLE + 6, MIDDLE + 6],
    [MIDDLE, MIDDLE],
  ]);
  const paragonBtn = page.getByTestId('paragon');
  await paragonBtn.click();
  await expect(paragonBtn).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-3')).toBeEnabled();
  await page.keyboard.press('KeyR');

  const aura = page.getByTestId('ultimate-aura');
  await expect(aura).toBeVisible();
  await expect(aura).toHaveCSS('pointer-events', 'none');
  await expect(page.getByTestId('log')).toContainText('Sol Maren used Dawnbreak.');

  // Step combat forward so vanguard and citadel defenses exchange damage before retreating.
  await skipTicks(page, 60);

  await page.getByTestId('retreat').click();
  await expect(page.getByTestId('result')).toBeVisible();
  await expect(page.getByTestId('result-mission')).toBeVisible();
  await expect(page.getByTestId('raid-breakdown')).toBeVisible();
  await expect(page.getByTestId('restart')).toBeVisible();
  await page.getByTestId('to-menu').click();
  await expect(page.getByTestId('menu')).toBeVisible();

  expect(errors).toEqual([]);
});

test('Scenario 3 — Accessibility-first competitive session persists preferences and enforces clean restart', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('./');
  await openSettingsTab(page, 'accessibility');
  await page.getByTestId('setting-highContrast').check();
  await page.getByTestId('setting-colorblindMode').selectOption('protanopia');
  await page.getByTestId('setting-subtitles').check();
  await openSettingsTab(page, 'gameplay');
  await page.getByTestId('setting-combatNumbers').check();
  await page.getByTestId('setting-cinematicEffects').uncheck();
  await page.getByTestId('close-panel').click();

  await page.reload();
  await expect(page.getByTestId('menu')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate<{
        readonly highContrast: string | null;
        readonly colorblind: string | null;
      }>(`({
        highContrast: document.documentElement.getAttribute('data-high-contrast'),
        colorblind: document.documentElement.getAttribute('data-colorblind'),
      })`),
    )
    .toEqual({ highContrast: 'true', colorblind: 'protanopia' });

  await openSettingsTab(page, 'accessibility');
  await expect(page.getByTestId('setting-highContrast')).toBeChecked();
  await expect(page.getByTestId('setting-colorblindMode')).toHaveValue('protanopia');
  await expect(page.getByTestId('setting-subtitles')).toBeChecked();
  await openSettingsTab(page, 'gameplay');
  await expect(page.getByTestId('setting-combatNumbers')).toBeChecked();
  await expect(page.getByTestId('setting-cinematicEffects')).not.toBeChecked();
  await page.getByTestId('close-panel').click();

  await openArmoryTab(page, 'paragons');
  await page.getByTestId('menu-paragon-isoldeWren').click();
  await page.getByTestId('close-panel').click();
  await page.getByTestId('menu-play').click();
  await expect(page.getByTestId('backend')).toBeAttached();

  await page.keyboard.press('Digit1');
  await clickOnGround(page, MIDDLE + 10, MIDDLE + 16);
  await page.keyboard.press('Digit4');
  await expect(page.getByTestId('paragon')).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE + 10, MIDDLE + 16);
  await expect(page.getByTestId('power-1')).toBeEnabled();
  await expect(page.getByTestId('power-3')).toBeEnabled();

  await page.keyboard.press('KeyF');
  await clickOnGround(page, MIDDLE, MIDDLE + 13);
  await expect(page.getByTestId('log')).toContainText('Isolde Wren used Gravity Well.');
  await skipTicks(page, 12);
  await expect(page.getByTestId('power-3')).toBeEnabled();

  const camBefore = await cameraView(page);
  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('power-3')).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE, MIDDLE + 11);
  await expect(page.getByTestId('log')).toContainText('Isolde Wren used Skyfall.');
  await expect(page.getByTestId('ultimate-aura')).toBeHidden();

  const camAfter = await cameraView(page);
  expect(camAfter.focusX).toBeCloseTo(camBefore.focusX, 2);
  expect(camAfter.focusZ).toBeCloseTo(camBefore.focusZ, 2);
  expect(camAfter.yaw).toBeCloseTo(camBefore.yaw, 2);

  await page.getByTestId('retreat').click();
  await expect(page.getByTestId('result')).toBeVisible();
  await page.getByTestId('restart').click();
  await expect(page.getByTestId('result')).toBeHidden();
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');
  await expect(page.getByTestId('paragon')).toContainText('Ready');
  await expect(page.getByTestId('clock')).toHaveText(/^Assault \d:\d\d$/);

  expect(errors).toEqual([]);
});

test('Scenario 4 — Full orchestral audio, 59-voice bank, and live Paragon caption flow on Chromium', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Chromium audio output is required for voice bank checks.');

  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();

  // Select Vessa Kirin in Armory (user gesture unlocks Web Audio).
  await openArmoryTab(page, 'paragons');
  await page.getByTestId('menu-paragon-vessaKirin').click();
  await page.getByTestId('close-panel').click();

  await expect.poll(async () => (await readSound(page)).state).toBe('running');
  await expect
    .poll(async () => (await readSound(page)).built, { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect.poll(async () => (await readSound(page)).notes).toBeGreaterThan(0);
  await expect
    .poll(async () => (await readSound(page)).voices, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(59);

  // Announcer line: exact plain text, no portrait attached.
  const caption = page.getByTestId('caption');
  await page.evaluate("window.shattersky.say('assault')");
  await expect(caption).toHaveText('The assault begins.');
  expect((await probeCaptionPortrait(page)).hasImg).toBe(false);
  await expect(caption).toBeHidden({ timeout: 15_000 });

  // Orrin Vale voice line: portrait badge attached.
  await page.evaluate("window.shattersky.say('orrinLands1')");
  await expect(caption).toBeVisible();
  await expect(caption).toContainText('The mountain has come to you.');
  await expect
    .poll(() => probeCaptionPortrait(page))
    .toEqual({
      hasImg: true,
      complete: true,
      naturalWidth: PORTRAIT_SIDE,
      naturalHeight: PORTRAIT_SIDE,
    });
  await expect(caption).toBeHidden({ timeout: 15_000 });

  // Launch Proving Ground with Vessa Kirin and verify live landing speech & portrait flow.
  await page.getByTestId('menu-play').click();
  const paragonBtn = page.getByTestId('paragon');
  await expect(paragonBtn).toContainText('Vessa Kirin');
  const spokenBeforeLand = (await readSound(page)).spoken;
  await paragonBtn.click();
  await expect(paragonBtn).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('log')).toContainText('Vessa Kirin landed.');
  await expect.poll(async () => (await readSound(page)).spoken).toBeGreaterThan(spokenBeforeLand);

  // Mute/unmute via TopBar control without losing running audio engine state.
  const muteBtn = page.getByTestId('topbar-mute');
  await muteBtn.click();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
  await muteBtn.click();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');

  // Subtitles off silences caption bar while spoken counter still increments; subtitles on restores it.
  await page.getByTestId('pause').click();
  await page.getByTestId('pause-settings').click();
  await openSettingsTab(page, 'accessibility');
  await page.getByTestId('setting-subtitles').uncheck();
  await page.getByTestId('close-panel').click();
  await page.getByTestId('resume').click();

  const spokenMutedCaps = (await readSound(page)).spoken;
  await page.evaluate("window.shattersky.say('openWar')");
  await expect.poll(async () => (await readSound(page)).spoken).toBeGreaterThan(spokenMutedCaps);
  await expect(caption).toBeHidden();

  await page.getByTestId('pause').click();
  await page.getByTestId('pause-settings').click();
  await openSettingsTab(page, 'accessibility');
  await page.getByTestId('setting-subtitles').check();
  await page.getByTestId('close-panel').click();
  await page.getByTestId('resume').click();

  await page.evaluate("window.shattersky.say('victory')");
  await expect(caption).toHaveText('Victory. The raid is won.');
  await expect.poll(async () => (await readSound(page)).state).toBe('running');

  expect(errors).toEqual([]);
});
