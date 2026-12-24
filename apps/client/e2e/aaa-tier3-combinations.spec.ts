/**
 * Tier 3 — Cross-Feature Combinations for Shattersky AAA Craft Elevation (F28).
 *
 * Tests meaningful multi-feature interactions: accessibility stacks across AAA
 * UI, Prestige Rank 8/10 mastery skins through Codex/Showcase/Raid, all 4
 * Biomes x 4 Boss Fortresses x 4 Paragons, mid-raid Settings via Escape/Pause
 * precedence, and keyboard-only modal focus traps.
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

const PORTRAIT_SIDE = 192;

interface RectBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface BossPairing {
  readonly paragon: 'orrinVale' | 'vessaKirin' | 'isoldeWren' | 'solMaren';
  readonly biome: 'highmeadow' | 'suncrest' | 'frostspire' | 'stormpeak';
  readonly missionId: 'hm-3' | 'sc-3' | 'fs-3' | 'sp-3';
  readonly missionName: string;
  readonly commander: string;
  readonly mutatorId: string;
}

interface StoredSettings {
  combatNumbers?: boolean;
  cinematicEffects?: boolean;
}

const BOSS_PAIRINGS: readonly BossPairing[] = [
  {
    paragon: 'orrinVale',
    biome: 'highmeadow',
    missionId: 'hm-3',
    missionName: 'Crown of Highmeadow',
    commander: 'Warden Aurelia',
    mutatorId: 'overchargedSpires',
  },
  {
    paragon: 'vessaKirin',
    biome: 'suncrest',
    missionId: 'sc-3',
    missionName: 'Sunblade Sanctum',
    commander: 'Khalid Sunblade',
    mutatorId: 'highWinds',
  },
  {
    paragon: 'isoldeWren',
    biome: 'frostspire',
    missionId: 'fs-3',
    missionName: 'Glacier Throne',
    commander: 'Jarl Kael of the Glacier',
    mutatorId: 'lowGravity',
  },
  {
    paragon: 'solMaren',
    biome: 'stormpeak',
    missionId: 'sp-3',
    missionName: 'Citadel of the Sovereign',
    commander: 'Obsidian Sovereign Vorn',
    mutatorId: 'bossEnrage',
  },
];

function boxesOverlap(a: RectBox, b: RectBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function focusInsideTestId(page: Page, testId: string): Promise<boolean> {
  return page.evaluate<boolean>(
    `document.querySelector('[data-testid="${testId}"]')?.contains(document.activeElement) ?? false`,
  );
}

function showcaseHasMedia(page: Page): Promise<boolean> {
  return page.evaluate<boolean>(`(() => {
    const el = document.querySelector('[data-testid="paragon-showcase"]');
    if (!el) return false;
    const canvas = el.querySelector('canvas');
    const img = el.querySelector('img');
    return (
      (canvas !== null && canvas.width > 0 && canvas.height > 0) ||
      (img !== null && img.complete && img.naturalWidth > 0)
    );
  })()`);
}

test('High Contrast + Deuteranopia colorblind mode + 1.4 UI scale combine cleanly across showcase, campaign map, and raid', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await openSettingsTab(page, 'accessibility');
  await expect(page.getByTestId('settings')).toBeVisible();

  const beforeRem = await remSize(page);
  await page.getByTestId('setting-highContrast').check();
  await page.getByTestId('setting-colorblindMode').selectOption('deuteranopia');
  await openSettingsTab(page, 'interface');
  await page.getByTestId('setting-uiScale').fill('1.4');
  await expect.poll(() => remSize(page)).toBeGreaterThan(beforeRem);

  const rootAttrs = await page.evaluate<{
    readonly highContrast: string | null;
    readonly colorblind: string | null;
  }>(`({
    highContrast: document.documentElement.getAttribute('data-high-contrast'),
    colorblind: document.documentElement.getAttribute('data-colorblind'),
  })`);
  expect(rootAttrs).toEqual({ highContrast: 'true', colorblind: 'deuteranopia' });

  await page.getByTestId('close-panel').click();
  await openArmoryTab(page, 'paragons');
  await expect(page.getByTestId('paragon-showcase')).toBeVisible();
  await expect.poll(() => showcaseHasMedia(page)).toBe(true);
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-campaign').click();
  await expect(page.getByTestId('campaign-map')).toBeVisible();
  await expect(page.getByTestId('campaign-briefing')).toBeVisible();
  await page.getByTestId('campaign-biome-highmeadow').click();
  await page.getByTestId('campaign-node-hm-1').click();
  await page.getByTestId('campaign-launch-hm-1').click();

  await expect(page.getByTestId('topbar')).toBeVisible();
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.keyboard.press('Digit1');
  await clickOnGround(page, MIDDLE + 10, MIDDLE + 16);
  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE + 10, MIDDLE + 16);
  await expect(page.getByTestId('power-3')).toBeEnabled();
  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Titanform.');

  const feed = page.getByTestId('combat-feed');
  await expect(feed).toBeVisible();
  await expect(feed).toHaveCSS('pointer-events', 'none');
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

test('Prestige Rank 8 and Rank 10 mastery skins equip in Codex, update menu and showcase, and launch raid cleanly', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const masterySeed = JSON.stringify({
    v: 1,
    mastery: {
      xp: {
        vessaKirin: 2000,
        solMaren: 3200,
      },
      skins: {
        vessaKirin: 'default',
        solMaren: 'default',
      },
    },
    masteryAt: 1700000000000,
  });
  await page.addInitScript(
    `window.localStorage.setItem('shattersky.account.v1', ${JSON.stringify(masterySeed)})`,
  );

  await page.goto('./');
  await page.getByTestId('menu-codex').click();
  await expect(page.getByTestId('codex-mastery-vessaKirin')).toContainText('Rank 8');
  await expect(page.getByTestId('codex-mastery-solMaren')).toContainText('Rank 10');

  const vessaSkin = page.getByTestId('skin-vessaKirin-solarArc');
  await expect(vessaSkin).toBeEnabled();
  await vessaSkin.click();
  await expect(vessaSkin).toHaveAttribute('aria-pressed', 'true');

  const solSkin = page.getByTestId('skin-solMaren-mythicDawn');
  await expect(solSkin).toBeEnabled();
  await solSkin.click();
  await expect(solSkin).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('close-panel').click();

  await openArmoryTab(page, 'paragons');
  await page.getByTestId('menu-paragon-vessaKirin').click();
  await expect(page.getByTestId('menu-paragon-note')).toContainText('Solar Arc');
  await expect(page.getByTestId('paragon-showcase')).toBeVisible();
  await expect.poll(() => showcaseHasMedia(page)).toBe(true);

  await page.getByTestId('menu-paragon-solMaren').click();
  await expect(page.getByTestId('menu-paragon-note')).toContainText('Mythic Sovereign');
  await expect(page.getByTestId('paragon-showcase')).toBeVisible();
  await expect.poll(() => showcaseHasMedia(page)).toBe(true);
  await page.getByTestId('close-panel').click();

  await page.getByTestId('menu-play').click();
  const paragonCard = page.getByTestId('paragon');
  await expect(paragonCard).toContainText('Sol Maren');
  const portraitImg = paragonCard.getByTestId('portrait-solMaren').locator('img');
  await expect(portraitImg).toHaveJSProperty('naturalWidth', PORTRAIT_SIDE);
  await expect(portraitImg).toHaveJSProperty('naturalHeight', PORTRAIT_SIDE);

  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-3')).toBeEnabled();
  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('log')).toContainText('Sol Maren used Dawnbreak.');

  expect(errors).toEqual([]);
});

test('All 4 biomes, 4 Boss Fortresses, and 4 Paragons pair cleanly with briefings, boss ceremonies, and retreat', async ({
  page,
}) => {
  test.slow();
  const errors = watchForErrors(page);
  const allBossesSeed = JSON.stringify({
    v: 1,
    campaign: {
      stars: {
        'hm-2b': 1,
        'sc-2b': 1,
        'fs-2b': 1,
        'sp-2b': 1,
      },
    },
    campaignAt: 1700000000000,
  });
  await page.addInitScript(
    `window.localStorage.setItem('shattersky.account.v1', ${JSON.stringify(allBossesSeed)})`,
  );

  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();

  for (const pairing of BOSS_PAIRINGS) {
    await openArmoryTab(page, 'paragons');
    await page.getByTestId(`menu-paragon-${pairing.paragon}`).click();
    await expect(page.getByTestId(`menu-paragon-${pairing.paragon}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('close-panel').click();

    await page.getByTestId('menu-campaign').click();
    await page.getByTestId(`campaign-biome-${pairing.biome}`).click();
    await expect(page.getByTestId(`campaign-biome-${pairing.biome}`)).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await page.getByTestId(`campaign-node-${pairing.missionId}`).click();
    const briefing = page.getByTestId('campaign-briefing');
    await expect(briefing).toContainText(pairing.missionName);
    await expect(briefing).toContainText(pairing.commander);
    await expect(
      page.getByTestId(`mutator-${pairing.missionId}-${pairing.mutatorId}`),
    ).toBeVisible();

    await page.getByTestId(`campaign-launch-${pairing.missionId}`).click();
    const banner = page.getByTestId('ceremony-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveCSS('pointer-events', 'none');
    await expect(page.getByTestId('raid-mission')).toContainText(pairing.missionName);
    await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);

    await page.getByTestId('retreat').click();
    await expect(page.getByTestId('result')).toBeVisible();
    await expect(page.getByTestId('result-mission')).toBeVisible();
    await page.getByTestId('to-menu').click();
    await expect(page.getByTestId('menu')).toBeVisible();
  }

  expect(errors).toEqual([]);
});

test('Mid-raid settings toggles via Escape/Pause precedence take effect immediately without losing raid state', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./?auto=0');
  await expect(page.getByTestId('backend')).toBeAttached();
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');

  // Land Orrin Vale first so raid state is live and non-trivial.
  await page.keyboard.press('Digit4');
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(page.getByTestId('power-3')).toBeEnabled();

  // Select a squad card: 1st Escape deselects without pausing; 2nd Escape opens pause menu.
  const kindling = page.getByTestId('squad-kindling');
  await page.keyboard.press('Digit1');
  await expect(kindling).toHaveClass(/selected/);

  await page.keyboard.press('Escape');
  await expect(kindling).not.toHaveClass(/selected/);
  await expect(page.getByTestId('pause-menu')).toBeHidden();

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-menu')).toBeVisible();

  await page.getByTestId('pause-settings').click();
  await expect(page.getByTestId('settings')).toBeVisible();
  await page.getByTestId('setting-combatNumbers').uncheck();
  await page.getByTestId('setting-cinematicEffects').uncheck();

  await expect
    .poll(async () => {
      const raw = await page.evaluate<string | null>(
        "window.localStorage.getItem('shattersky.settings.v1')",
      );
      const parsed = JSON.parse(raw ?? '{}') as StoredSettings;
      return {
        combatNumbers: parsed.combatNumbers,
        cinematicEffects: parsed.cinematicEffects,
      };
    })
    .toEqual({ combatNumbers: false, cinematicEffects: false });

  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await page.getByTestId('resume').click();
  await expect(page.getByTestId('pause-menu')).toBeHidden();

  // Raid state preserved and updated cinematicEffects setting takes effect immediately.
  await expect(kindling).toContainText('×3');
  await expect(page.getByTestId('paragon')).toBeDisabled();
  await expect(page.getByTestId('power-3')).toBeEnabled();
  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('log')).toContainText('Orrin Vale used Titanform.');
  await expect(page.getByTestId('ultimate-aura')).toBeHidden();

  expect(errors).toEqual([]);
});

test('Keyboard-only navigation and modal focus traps hold in CampaignModal and Settings', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('menu')).toBeVisible();

  // CampaignModal: keyboard open, focus trap under Tab & Shift+Tab, keyboard biome/node interaction, Escape close.
  const campaignBtn = page.getByTestId('menu-campaign');
  await campaignBtn.focus();
  await page.keyboard.press('Enter');
  const campaignDialog = page.getByTestId('campaign');
  await expect(campaignDialog).toBeVisible();
  await expect(campaignDialog).toHaveAttribute('role', 'dialog');
  await expect(campaignDialog).toHaveAttribute('aria-modal', 'true');
  await expect.poll(() => focusInsideTestId(page, 'campaign')).toBe(true);

  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab');
    expect(await focusInsideTestId(page, 'campaign')).toBe(true);
  }
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInsideTestId(page, 'campaign')).toBe(true);
  }

  const suncrestTab = page.getByTestId('campaign-biome-suncrest');
  await suncrestTab.focus();
  await page.keyboard.press('Enter');
  await expect(suncrestTab).toHaveAttribute('aria-selected', 'true');
  const sc1Node = page.getByTestId('campaign-node-sc-1');
  await sc1Node.focus();
  expect(await focusInsideTestId(page, 'campaign')).toBe(true);

  await page.keyboard.press('Escape');
  await expect(campaignDialog).toBeHidden();
  await expect(page.getByTestId('menu')).toBeVisible();

  // Settings: keyboard open, focus trap, Space toggle on AAA checkboxes, Escape close.
  const settingsBtn = page.getByTestId('menu-settings');
  await settingsBtn.focus();
  await page.keyboard.press('Enter');
  const settingsDialog = page.getByTestId('settings');
  await expect(settingsDialog).toBeVisible();
  await expect(settingsDialog).toHaveAttribute('role', 'dialog');
  await expect(settingsDialog).toHaveAttribute('aria-modal', 'true');
  await expect.poll(() => focusInsideTestId(page, 'settings')).toBe(true);

  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab');
    expect(await focusInsideTestId(page, 'settings')).toBe(true);
  }
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInsideTestId(page, 'settings')).toBe(true);
  }

  const combatToggle = page.getByTestId('setting-combatNumbers');
  await combatToggle.focus();
  await page.keyboard.press('Space');
  await expect(combatToggle).not.toBeChecked();

  const cinematicToggle = page.getByTestId('setting-cinematicEffects');
  await cinematicToggle.focus();
  await page.keyboard.press('Space');
  await expect(cinematicToggle).not.toBeChecked();

  await page.keyboard.press('Escape');
  await expect(settingsDialog).toBeHidden();
  await expect(page.getByTestId('menu')).toBeVisible();

  expect(errors).toEqual([]);
});
