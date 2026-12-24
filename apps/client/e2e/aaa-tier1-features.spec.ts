/**
 * Tier 1 — Core Feature Coverage for Shattersky AAA Craft Elevation (F28).
 *
 * Verifies every user-facing AAA feature independently against its documented
 * DOM, ARIA, CSS, storage, audio, and simulation contracts.
 */
import { expect, type Page } from '@playwright/test';
import {
  MIDDLE,
  cameraView,
  clickOnGround,
  dragOnGround,
  openArmoryTab,
  openSettingsTab,
  remSize,
  skipTicks,
  test,
  watchForErrors,
} from './helpers.ts';

const PORTRAIT_SIDE = 192;
const MAX_FLOATING_TELEMETRY = 36;

interface ParagonSpec {
  readonly id: 'orrinVale' | 'vessaKirin' | 'isoldeWren' | 'solMaren';
  readonly activeText: string;
  readonly shortName: string;
}

const PARAGONS: readonly ParagonSpec[] = [
  { id: 'orrinVale', activeText: 'Orrin Vale, the Mountain', shortName: 'Orrin' },
  { id: 'vessaKirin', activeText: 'Vessa Kirin, Stormstride', shortName: 'Vessa' },
  { id: 'isoldeWren', activeText: 'Isolde Wren, the Weightless', shortName: 'Isolde' },
  { id: 'solMaren', activeText: 'Sol Maren, Daybreak', shortName: 'Sol' },
];

interface BiomeCampaignSpec {
  readonly id: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';
  readonly missions: readonly string[];
}

const BIOME_CAMPAIGNS: readonly BiomeCampaignSpec[] = [
  { id: 'highmeadow', missions: ['hm-1', 'hm-2', 'hm-2a', 'hm-2b', 'hm-3'] },
  { id: 'suncrest', missions: ['sc-1', 'sc-2', 'sc-2a', 'sc-2b', 'sc-3'] },
  { id: 'frostspire', missions: ['fs-1', 'fs-2', 'fs-2a', 'fs-2b', 'fs-3'] },
  { id: 'stormpeak', missions: ['sp-1', 'sp-2', 'sp-2a', 'sp-2b', 'sp-3'] },
];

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

interface RectBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface StoredSettings {
  paragon?: string;
  combatNumbers?: boolean;
  cinematicEffects?: boolean;
}

interface StoredAccount {
  citadelBiome?: string;
}

interface CaptionPortraitProbe {
  readonly hasImg: boolean;
  readonly complete: boolean;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

interface ShowcaseProbe {
  readonly hasMedia: boolean;
  readonly signature: string;
}

function readSound(page: Page): Promise<SoundReport> {
  return page.evaluate<SoundReport>('window.shattersky.sound()');
}

async function readStoredSettings(page: Page): Promise<StoredSettings> {
  const raw = await page.evaluate<string | null>(
    "window.localStorage.getItem('shattersky.settings.v1')",
  );
  return JSON.parse(raw ?? '{}') as StoredSettings;
}

async function readStoredAccount(page: Page): Promise<StoredAccount> {
  const raw = await page.evaluate<string | null>(
    "window.localStorage.getItem('shattersky.account.v1')",
  );
  return JSON.parse(raw ?? '{}') as StoredAccount;
}

function boxesOverlap(a: RectBox, b: RectBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function probeShowcase(page: Page): Promise<ShowcaseProbe> {
  return page.evaluate<ShowcaseProbe>(`(() => {
    const el = document.querySelector('[data-testid="paragon-showcase"]');
    if (!el) return { hasMedia: false, signature: '' };
    const canvas = el.querySelector('canvas');
    const img = el.querySelector('img');
    const canvasReady = canvas !== null && canvas.width > 0 && canvas.height > 0;
    const imgReady = img !== null && img.complete && img.naturalWidth > 0;
    const signature = [
      el.getAttribute('data-paragon') ?? '',
      el.getAttribute('aria-label') ?? '',
      canvas?.getAttribute('aria-label') ?? '',
      img?.getAttribute('src') ?? '',
      (el.textContent ?? '').replace(/\\s+/g, ' ').trim(),
    ].filter(Boolean).join('|');
    return { hasMedia: canvasReady || imgReady, signature };
  })()`);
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

function countVisibleLabelTelemetry(page: Page, numericDamageOnly: boolean): Promise<number> {
  const filterExpr = numericDamageOnly
    ? '/^[-−]?\\d+!?$/'
    : '/[+-]?\\d+|CRIT|SHATTER|KNOCK|DOWN|DESTROYED|BREACH|MEND|LOOT/i';
  return page.evaluate<number>(`(() => {
    const root = document.getElementById('labels');
    if (!root) return 0;
    const pattern = ${filterExpr};
    let count = 0;
    for (const child of Array.from(root.children)) {
      const style = getComputedStyle(child);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (Number.parseFloat(style.opacity) <= 0.01) continue;
      const text = (child.textContent ?? '').trim();
      if (text.length > 0 && pattern.test(text)) count += 1;
    }
    return count;
  })()`);
}

test('all 4 Paragons select cleanly with 192x192 studio portraits and carry into raid', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await openArmoryTab(page, 'paragons');
  await expect(page.getByTestId('menu-paragon-picker')).toBeVisible();

  for (const paragon of PARAGONS) {
    const button = page.getByTestId(`menu-paragon-${paragon.id}`);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    for (const other of PARAGONS) {
      if (other.id !== paragon.id) {
        await expect(page.getByTestId(`menu-paragon-${other.id}`)).toHaveAttribute(
          'aria-pressed',
          'false',
        );
      }
    }
    await expect(page.getByTestId('menu-paragon-active')).toHaveText(paragon.activeText);

    const portraitImg = button.getByTestId(`portrait-${paragon.id}`).locator('img');
    await expect(portraitImg).toBeVisible();
    await expect(portraitImg).toHaveJSProperty('complete', true);
    await expect(portraitImg).toHaveJSProperty('naturalWidth', PORTRAIT_SIDE);
    await expect(portraitImg).toHaveJSProperty('naturalHeight', PORTRAIT_SIDE);

    await expect.poll(async () => (await readStoredSettings(page)).paragon).toBe(paragon.id);
  }

  // Carry Vessa Kirin into raid and confirm active card & portrait.
  await page.getByTestId('menu-paragon-vessaKirin').click();
  await expect(page.getByTestId('menu-paragon-vessaKirin')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('close-panel').click();
  await page.getByTestId('menu-play').click();

  const paragonCard = page.getByTestId('paragon');
  await expect(paragonCard).toBeVisible();
  await expect(paragonCard).toContainText('Vessa Kirin');
  await expect(paragonCard).toContainText('Ready');
  const raidPortrait = paragonCard.getByTestId('portrait-vessaKirin').locator('img');
  await expect(raidPortrait).toBeVisible();
  await expect(raidPortrait).toHaveJSProperty('complete', true);
  await expect(raidPortrait).toHaveJSProperty('naturalWidth', PORTRAIT_SIDE);
  await expect(raidPortrait).toHaveJSProperty('naturalHeight', PORTRAIT_SIDE);

  expect(errors).toEqual([]);
});

test('Hero Showcase pedestal renders visibly, updates on Paragon switch, and toggles spin via WCAG control', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await openArmoryTab(page, 'paragons');

  const showcase = page.getByTestId('paragon-showcase');
  await expect(showcase).toBeVisible();
  const box = await showcase.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(40);
  expect(box!.height).toBeGreaterThan(40);

  await expect.poll(async () => (await probeShowcase(page)).hasMedia).toBe(true);
  const initialProbe = await probeShowcase(page);

  await page.getByTestId('menu-paragon-isoldeWren').click();
  await expect(page.getByTestId('menu-paragon-active')).toHaveText('Isolde Wren, the Weightless');
  await expect.poll(async () => (await probeShowcase(page)).hasMedia).toBe(true);
  await expect
    .poll(async () => (await probeShowcase(page)).signature)
    .not.toBe(initialProbe.signature);

  const spinToggle = page.getByTestId('showcase-toggle-spin');
  await expect(spinToggle).toBeVisible();
  const beforePressed = await spinToggle.getAttribute('aria-pressed');
  expect(beforePressed === 'true' || beforePressed === 'false').toBe(true);
  const flipped = beforePressed === 'true' ? 'false' : 'true';

  await spinToggle.click();
  await expect(spinToggle).toHaveAttribute('aria-pressed', flipped);
  await spinToggle.click();
  await expect(spinToggle).toHaveAttribute('aria-pressed', beforePressed ?? 'false');

  expect(errors).toEqual([]);
});

test('Combat Telemetry and Cinematic Effects settings default on and persist across reload', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('settings')).toBeVisible();

  const combatNumbers = page.getByTestId('setting-combatNumbers');
  const cinematicEffects = page.getByTestId('setting-cinematicEffects');
  await expect(combatNumbers).toBeVisible();
  await expect(cinematicEffects).toBeVisible();
  await expect(combatNumbers).toBeChecked();
  await expect(cinematicEffects).toBeChecked();

  await combatNumbers.uncheck();
  await cinematicEffects.uncheck();
  await expect
    .poll(async () => {
      const saved = await readStoredSettings(page);
      return { combatNumbers: saved.combatNumbers, cinematicEffects: saved.cinematicEffects };
    })
    .toEqual({ combatNumbers: false, cinematicEffects: false });

  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');
  await page.reload();
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('setting-combatNumbers')).not.toBeChecked();
  await expect(page.getByTestId('setting-cinematicEffects')).not.toBeChecked();

  await page.getByTestId('setting-combatNumbers').check();
  await page.getByTestId('setting-cinematicEffects').check();
  await expect
    .poll(async () => {
      const saved = await readStoredSettings(page);
      return { combatNumbers: saved.combatNumbers, cinematicEffects: saved.cinematicEffects };
    })
    .toEqual({ combatNumbers: true, cinematicEffects: true });

  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');
  await page.reload();
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('setting-combatNumbers')).toBeChecked();
  await expect(page.getByTestId('setting-cinematicEffects')).toBeChecked();

  expect(errors).toEqual([]);
});

test('AAA craft visual and accessibility invariants hold across filigree, panels, and UI scale', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();

  // Decorative SVG filigree must be hidden from assistive technologies.
  const filigreeAudit = await page.evaluate<{
    readonly decorativeCount: number;
    readonly unhiddenFiligree: number;
  }>(`(() => {
    const hud = document.getElementById('hud');
    if (!hud) return { decorativeCount: 0, unhiddenFiligree: 0 };
    const svgs = Array.from(hud.querySelectorAll('svg'));
    let decorativeCount = 0;
    let unhiddenFiligree = 0;
    for (const svg of svgs) {
      const hasSemanticLabel =
        svg.getAttribute('role') === 'img' ||
        svg.hasAttribute('aria-label') ||
        svg.hasAttribute('aria-labelledby') ||
        svg.querySelector('title') !== null;
      if (hasSemanticLabel) continue;
      const hidden =
        svg.getAttribute('aria-hidden') === 'true' ||
        svg.closest('[aria-hidden="true"]') !== null;
      if (hidden) decorativeCount += 1;
      else unhiddenFiligree += 1;
    }
    return { decorativeCount, unhiddenFiligree };
  })()`);
  expect(filigreeAudit.decorativeCount).toBeGreaterThan(0);
  expect(filigreeAudit.unhiddenFiligree).toBe(0);

  // Zero visible .panel elements may apply backdrop-filter over the WebGL canvas.
  const panelsWithBackdrop = await page.evaluate<string[]>(`(() => {
    const offenders = [];
    for (const panel of Array.from(document.querySelectorAll('.panel'))) {
      const style = getComputedStyle(panel);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const bf = style.backdropFilter ?? 'none';
      const wbf = style.webkitBackdropFilter ?? 'none';
      if ((bf !== '' && bf !== 'none') || (wbf !== '' && wbf !== 'none')) {
        offenders.push(panel.getAttribute('data-testid') ?? panel.className);
      }
    }
    return offenders;
  })()`);
  expect(panelsWithBackdrop).toEqual([]);

  // rem scaling via setting-uiScale updates root font size smoothly.
  await openSettingsTab(page, 'interface');
  await expect(page.getByTestId('settings')).toBeVisible();
  const baseRem = await remSize(page);
  await page.getByTestId('setting-uiScale').fill('1.4');
  await expect.poll(() => remSize(page)).toBeGreaterThan(baseRem);
  const scaledUp = await remSize(page);
  await page.getByTestId('setting-uiScale').fill('0.85');
  await expect.poll(() => remSize(page)).toBeLessThan(scaledUp);

  expect(errors).toEqual([]);
});

test('Interactive Sky-Conquest constellation map renders all 4 biomes, updates briefings, and preserves legacy testids', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await page.getByTestId('menu-campaign').click();

  await expect(page.getByTestId('campaign')).toBeVisible();
  await expect(page.getByTestId('campaign-summary')).toBeVisible();
  await expect(page.getByTestId('campaign-stars')).toBeVisible();
  await expect(page.getByTestId('campaign-bosses')).toBeVisible();
  await expect(page.getByTestId('campaign-map')).toBeVisible();
  await expect(page.getByTestId('campaign-briefing')).toBeVisible();

  for (const biome of BIOME_CAMPAIGNS) {
    const tab = page.getByTestId(`campaign-biome-${biome.id}`);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('campaign-missions')).toBeVisible();

    for (const missionId of biome.missions) {
      await expect(page.getByTestId(`campaign-node-${missionId}`)).toBeVisible();
      await expect(page.getByTestId(`campaign-mission-${missionId}`)).toBeAttached();
      await expect(page.getByTestId(`campaign-launch-${missionId}`)).toBeAttached();
    }
  }

  // Click unlocked hm-1 node and verify commander briefing & launch button.
  await page.getByTestId('campaign-biome-highmeadow').click();
  await page.getByTestId('campaign-node-hm-1').click();
  const briefing = page.getByTestId('campaign-briefing');
  await expect(briefing).toContainText('Windmill Watch');
  await expect(briefing).toContainText('Captain Rowan');
  await expect(page.getByTestId('campaign-launch-hm-1')).toBeEnabled();

  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('campaign')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Pooled floating combat telemetry spawns bounded items in #labels and respects setting-combatNumbers', async ({
  page,
}) => {
  const errors = watchForErrors(page);

  // Enabled (default): active combat spawns bounded telemetry in #labels.
  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toBeAttached();
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');

  await page.getByTestId('squad-kindling').click();
  await dragOnGround(page, [
    [MIDDLE + 13, MIDDLE + 13],
    [MIDDLE + 6, MIDDLE + 6],
    [MIDDLE - 1.5, MIDDLE + 6.5],
  ]);
  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-1')).toBeEnabled();
  await page.keyboard.press('KeyF');
  await clickOnGround(page, MIDDLE - 1.5, MIDDLE + 6.5);
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Boulder Hurl.');

  let sawTelemetry = false;
  for (let burst = 0; burst < 8; burst += 1) {
    const visibleCount = await countVisibleLabelTelemetry(page, false);
    expect(visibleCount).toBeLessThanOrEqual(MAX_FLOATING_TELEMETRY);
    if (visibleCount > 0) {
      sawTelemetry = true;
      break;
    }
    await skipTicks(page, 12);
  }
  expect(sawTelemetry).toBe(true);

  // Disabled: floating combat damage telemetry must not spawn.
  const disabledSettings = JSON.stringify({
    rivals: 'practice',
    guide: false,
    combatNumbers: false,
  });
  await page.evaluate(
    `window.localStorage.setItem('shattersky.settings.v1', ${JSON.stringify(disabledSettings)})`,
  );
  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toBeAttached();
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');

  await page.getByTestId('squad-kindling').click();
  await dragOnGround(page, [
    [MIDDLE + 13, MIDDLE + 13],
    [MIDDLE + 6, MIDDLE + 6],
    [MIDDLE - 1.5, MIDDLE + 6.5],
  ]);
  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-1')).toBeEnabled();
  await page.keyboard.press('KeyF');
  await clickOnGround(page, MIDDLE - 1.5, MIDDLE + 6.5);
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Boulder Hurl.');

  for (let burst = 0; burst < 6; burst += 1) {
    await skipTicks(page, 12);
    const damageCount = await countVisibleLabelTelemetry(page, true);
    expect(damageCount).toBe(0);
  }

  expect(errors).toEqual([]);
});

test('Non-intrusive Paragon Ultimate displays edge aura with pointer-events none and zero camera hijack', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toBeAttached();
  await expect(page.getByTestId('paragon')).toContainText('Ready');

  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-3')).toBeEnabled();

  const before = await cameraView(page);
  await page.keyboard.press('KeyR');

  const aura = page.getByTestId('ultimate-aura');
  await expect(aura).toBeVisible();
  await expect(aura).toHaveCSS('pointer-events', 'none');
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Titanform.');

  const after = await cameraView(page);
  expect(after.focusX).toBeCloseTo(before.focusX, 2);
  expect(after.focusZ).toBeCloseTo(before.focusZ, 2);
  expect(after.yaw).toBeCloseTo(before.yaw, 2);

  expect(errors).toEqual([]);
});

test('Campaign Boss Fortress displays ceremony banner and compact non-overlapping combat feed', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const accountSeed = JSON.stringify({
    v: 1,
    campaign: { stars: { 'hm-1': 3, 'hm-2': 3, 'hm-2a': 3, 'hm-2b': 3 } },
    campaignAt: 1700000000000,
  });
  await page.addInitScript(
    `window.localStorage.setItem('shattersky.account.v1', ${JSON.stringify(accountSeed)})`,
  );

  await page.goto('./');
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('campaign-biome-highmeadow').click();
  await page.getByTestId('campaign-launch-hm-3').click();

  const banner = page.getByTestId('ceremony-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveCSS('pointer-events', 'none');
  await expect(page.getByTestId('raid-mission')).toContainText('Crown of Highmeadow');
  await expect(page.getByTestId('backend')).toBeAttached();

  await page.keyboard.press('Digit1');
  await clickOnGround(page, MIDDLE + 10, MIDDLE + 16);
  const paragonBtn = page.getByTestId('paragon');
  await paragonBtn.click();
  await expect(paragonBtn).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-3')).toBeEnabled();
  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Titanform.');

  const feed = page.getByTestId('combat-feed');
  await expect(feed).toBeVisible();
  await expect(feed).toHaveCSS('pointer-events', 'none');

  const feedCount = await page.evaluate<number>(`(() => {
    const el = document.querySelector('[data-testid="combat-feed"]');
    if (!el) return 0;
    const items = el.querySelectorAll('li, [role="listitem"]');
    return items.length > 0 ? items.length : el.children.length;
  })()`);
  expect(feedCount).toBeGreaterThanOrEqual(1);
  expect(feedCount).toBeLessThanOrEqual(3);

  const feedBox = await feed.boundingBox();
  const topbarBox = await page.getByTestId('topbar').boundingBox();
  const raidBox = await page.getByRole('region', { name: 'Raid status' }).boundingBox();
  expect(feedBox).not.toBeNull();
  expect(topbarBox).not.toBeNull();
  expect(raidBox).not.toBeNull();
  expect(boxesOverlap(feedBox!, topbarBox!)).toBe(false);
  expect(boxesOverlap(feedBox!, raidBox!)).toBe(false);

  expect(errors).toEqual([]);
});

test('All 4 biomes render cleanly in Home Citadel with passed self-check and persisted citadelBiome', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const badResponses: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
  });

  await page.goto('./');
  await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);
  await expect(page.getByTestId('selfcheck')).toHaveText('passed');

  await page.getByTestId('menu-build').click();

  const tourOrder = ['suncrest', 'frostspire', 'highmeadow', 'stormpeak'] as const;

  for (const biomeId of tourOrder) {
    const button = page.getByTestId(`citadel-biome-${biomeId}`);
    await expect(button).toBeVisible();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');

    const tickBefore = Number(await page.getByTestId('tick').textContent());
    await expect
      .poll(async () => Number(await page.getByTestId('tick').textContent()))
      .toBeGreaterThan(tickBefore);

    await expect.poll(async () => (await readStoredAccount(page)).citadelBiome).toBe(biomeId);
    await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);
    await expect(page.getByTestId('selfcheck')).toHaveText('passed');
  }

  await page.reload();
  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('citadel-biome-stormpeak')).toHaveAttribute('aria-pressed', 'true');

  expect(badResponses).toEqual([]);
  expect(errors).toEqual([]);
});

test('Orchestral audio, 59-voice parity, and portrait-backed Paragon captions work cleanly on Chromium', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Chromium audio output is required for Web Audio checks.');

  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();

  // User gesture unlocks Web Audio cleanly.
  await page.getByTestId('menu-settings').click();
  await expect(page.getByTestId('settings')).toBeVisible();
  await page.getByTestId('close-panel').click();

  await expect.poll(async () => (await readSound(page)).state).toBe('running');
  await expect
    .poll(async () => (await readSound(page)).built, { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect.poll(async () => (await readSound(page)).notes).toBeGreaterThan(0);
  await expect
    .poll(async () => (await readSound(page)).voices, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(59);

  // Announcer line: exact plain text with no Paragon portrait attached.
  await page.evaluate("window.shattersky.say('assault')");
  const caption = page.getByTestId('caption');
  await expect(caption).toHaveText('The assault begins.');
  const announcerProbe = await probeCaptionPortrait(page);
  expect(announcerProbe.hasImg).toBe(false);
  await expect.poll(async () => (await readSound(page)).spoken).toBeGreaterThanOrEqual(1);
  await expect(caption).toBeHidden({ timeout: 15_000 });

  // Paragon line: caption visible with loaded 192x192 studio portrait attached.
  await page.evaluate("window.shattersky.say('orrinLands1')");
  await expect(caption).toBeVisible();
  await expect(caption).toContainText('The mountain has come to you.');
  await expect
    .poll(async () => probeCaptionPortrait(page))
    .toEqual({
      hasImg: true,
      complete: true,
      naturalWidth: PORTRAIT_SIDE,
      naturalHeight: PORTRAIT_SIDE,
    });

  expect(errors).toEqual([]);
});
