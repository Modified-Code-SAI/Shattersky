/**
 * End-to-End Verification for the Shattersky AAA Campaign & RPG Expansion:
 * - 4-Act Story Campaign ("The Shattered Crown Saga"), Story Dialogue Cutscenes,
 *   Biome Star Milestone Chests, and Bonus Objectives
 * - War-Forge permanent troop upgrades, 3-branch Warden Talent Tree & Free Respec,
 *   and 3-slot Sky-Relic Loadout with Faction Resonance
 * - Astrolabe Vault Chest Opening with Flip-Reveal Cards & Pity Meter, 7-Day Tribute,
 *   Daily Sky-Contracts, and 24-Trophy Hall
 * - Live in-raid Campaign Bonus Objectives HUD & Warden Chronicle Conquest Ledger
 * - Multi-viewport zero-overflow layout verification (1920x1080, 1280x800, 390x844)
 */
import { expect } from '@playwright/test';
import { test, watchForErrors } from './helpers.ts';

test('4-Act Story Campaign displays Acts, Milestones, Objectives & playable Story Cutscene', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('first-win-badge')).toBeVisible();
  await expect(page.getByTestId('menu-warden-pill')).toContainText('⚡');

  await page.getByTestId('menu-campaign').click();
  await expect(page.getByTestId('campaign')).toBeVisible();
  await expect(page.getByTestId('campaign-act-banner')).toContainText('The Broken Horizon');
  await expect(page.getByTestId('campaign-milestones')).toBeVisible();
  await expect(page.getByTestId('campaign-objectives')).toBeVisible();
  await expect(page.getByTestId('mission-power-readout')).toBeVisible();
  await expect(page.getByTestId('briefing-army-roster')).toBeVisible();
  await expect(page.getByTestId('campaign-next-frontier')).toBeVisible();
  await expect(page.getByTestId('campaign-story-log')).toBeVisible();
  await expect(page.getByTestId('campaign-diff-heroic')).toContainText('Need 1★ Std');

  // Select Act I Boss Fortress (hm-3) to verify Boss Titan Encounter Dossier renders phase counters & Trophy status.
  await page.getByTestId('campaign-mission-hm-3').click();
  await expect(page.getByTestId('briefing-boss-dossier')).toBeVisible();
  await expect(page.getByTestId('briefing-boss-dossier')).toContainText('Sylvaron');

  // Replay an Act I story scene, advance to line 2, step back, and skip cleanly.
  await page.getByTestId('story-replay-act1-open').click();
  const dialogue = page.getByTestId('story-dialogue');
  await expect(dialogue).toBeVisible();
  await expect(page.getByTestId('story-speaker')).toBeVisible();
  const nextBtn = page.getByTestId('story-next');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (await page.getByTestId('story-back').isVisible()) break;
    await nextBtn.click();
    await page.waitForTimeout(40);
  }
  await expect(page.getByTestId('story-back')).toBeVisible();
  await page.getByTestId('story-back').click();
  await expect(page.getByTestId('story-back')).toBeHidden();
  await page.getByTestId('story-skip').click();
  await expect(dialogue).toBeHidden();

  // Verify 1-click Tune Loadout shortcut transitions from Campaign briefing to War-Forge.
  await page.getByTestId('briefing-tune-loadout').click();
  await expect(page.getByTestId('warforge')).toBeVisible();
  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('warforge')).toBeHidden();
  expect(errors).toEqual([]);
});

test('War-Forge upgrades troops, Warden Talents invest & respec, and Sky-Relics equip cleanly', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  await page.getByTestId('menu-warforge').click();
  await expect(page.getByTestId('warforge')).toBeVisible();
  await expect(page.getByTestId('forge-build-summary')).toBeVisible();
  await expect(page.getByTestId('forge-build-summary')).toContainText('0/21');

  // Starter Crowns (240) can immediately forge Kindling Rank II (120 Crowns) and trigger gilded toast.
  const upgradeKindling = page.getByTestId('forge-upgrade-kindling');
  await expect(upgradeKindling).toBeEnabled();
  await upgradeKindling.click();
  await expect(page.getByTestId('forge-crowns')).toHaveText('120');
  await expect(page.getByTestId('forge-build-summary')).toContainText('1/21');
  await expect(page.getByTestId('reward-toast')).toBeVisible();

  // Switch to Warden Talents tab: invest starter Talent Point then Free Respec.
  await page.getByTestId('forge-tab-talents').click();
  await expect(page.getByTestId('forge-talent-points')).toContainText('1 Available');
  await page.getByTestId('talent-btn-van_comet').click();
  await expect(page.getByTestId('forge-talent-points')).toContainText('0 Available');
  await page.getByTestId('talent-respec').click();
  await expect(page.getByTestId('forge-talent-points')).toContainText('1 Available');

  // Switch to Sky-Relics tab and verify starter relic socket, equip toggle, faction filter & Faction Presets.
  await page.getByTestId('forge-tab-relics').click();
  await expect(page.getByTestId('relic-faction-presets')).toBeVisible();
  await expect(page.getByTestId('relic-filter-row')).toBeVisible();
  await expect(page.getByTestId('relic-slot-0')).toContainText('Hearthguard Banner');
  await page.getByTestId('relic-filter-hearthguard').click();
  await expect(page.getByTestId('relic-equip-meadowSigil')).toBeVisible();
  await page.getByTestId('relic-equip-meadowSigil').click();
  await expect(page.getByTestId('relic-slot-0')).toContainText('Empty Relic Socket 1');
  await page.getByTestId('preset-hearthguard').click();
  await expect(page.getByTestId('relic-slot-0')).toContainText('Hearthguard Banner');

  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('warforge')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Astrolabe Vault opens starter key chest with reward reveal, claims Tribute, and shows Trophies', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  await page.getByTestId('menu-vault').click();
  await expect(page.getByTestId('vault')).toBeVisible();
  await expect(page.getByTestId('vault-pity')).toBeVisible();

  // Starter Ironwood key unlocks a 3-card reward reveal.
  await page.getByTestId('vault-open-ironwood').click();
  await expect(page.getByTestId('vault-reveal')).toBeVisible();
  await expect(page.getByTestId('vault-card-0')).toBeVisible();
  await expect(page.getByTestId('vault-card-1')).toBeVisible();
  await expect(page.getByTestId('vault-card-2')).toBeVisible();

  // Switch to Tribute & Contracts and claim Day 1 Tribute.
  await page.getByTestId('vault-tab-contracts').click();
  const claimTribute = page.getByTestId('tribute-claim');
  await expect(claimTribute).toBeEnabled();
  await claimTribute.click();
  await expect(claimTribute).toBeDisabled();
  await expect(page.getByTestId('daily-contracts')).toBeVisible();
  await expect(page.getByTestId('daily-contracts-status')).toContainText('Complete');

  // Switch to Trophy Hall and verify completion mastery progress bar & achievements list.
  await page.getByTestId('vault-tab-trophies').click();
  await expect(page.getByTestId('trophy-progress-bar')).toBeVisible();
  await expect(page.getByTestId('trophy-progress-bar')).toContainText('Trophy Hall Mastery');
  await expect(page.getByTestId('trophy-list')).toBeVisible();
  await expect(page.getByTestId('trophy-ach_chest_1')).toBeVisible();
  await expect(page.getByTestId('achievement-claim-ach_chest_1')).toBeEnabled();
  await page.getByTestId('achievement-claim-ach_chest_1').click();
  await expect(page.getByTestId('achievement-claim-ach_chest_1')).toBeDisabled();

  await page.getByTestId('close-panel').click();
  await expect(page.getByTestId('vault')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Main menu & expansion overlays respect 1920x1080, 1280x800 Deck, and 390x844 mobile bounds', async ({
  page,
}) => {
  const errors = watchForErrors(page);

  for (const vp of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto('./');
    await expect(page.getByTestId('menu')).toBeVisible();
    await expect(page.getByTestId('menu-warforge')).toBeVisible();
    await expect(page.getByTestId('menu-vault')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `horizontal overflow at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(2);

    if (vp.width >= 1920) {
      const verticalOverflow = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight,
      );
      expect(verticalOverflow).toBeLessThanOrEqual(2);
    }

    // Let background GLB model fetches settle before navigating to the next
    // viewport so Firefox does not log ReadableStream abort errors on unload.
    await expect(page.getByTestId('backend')).toBeAttached();
    await page.waitForLoadState('networkidle');
  }

  expect(errors).toEqual([]);
});

test('Live Campaign raid displays Bonus Objectives tracker and Warden Account displays Conquest Ledger', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  // Verify Warden Chronicle & Conquest Ledger inside Account modal.
  await page.getByTestId('menu-account').click();
  await expect(page.getByTestId('warden-chronicle-ledger')).toBeVisible();
  await expect(page.getByTestId('warden-chronicle-ledger')).toContainText('Warden Chronicle');
  await expect(page.getByTestId('ledger-boss-seals')).toBeVisible();
  await expect(page.getByTestId('ledger-paragon-roster')).toBeVisible();
  await page.getByTestId('close-panel').click();

  // Launch Island 1 (hm-1) and verify live Bonus Objectives & Equipped Sky-Relic strip render cleanly.
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('campaign-launch-hm-1').click();
  await expect(page.getByTestId('raid-objectives')).toBeVisible();
  await expect(page.getByTestId('raid-objectives')).toContainText('Command your Paragon');
  await expect(page.getByTestId('raid-objectives')).toContainText('Total Ruin (3 ★)');
  await expect(page.getByTestId('raid-active-relics')).toBeVisible();
  await expect(page.getByTestId('raid-active-relics')).toContainText('Hearthguard Banner');

  // Retreat to verify post-raid Warden Level XP progress bar renders cleanly inside the receipt.
  await page.getByTestId('retreat').click();
  await expect(page.getByTestId('result-warden-progress')).toBeVisible();
  await page.getByTestId('to-menu').click();

  // Open Home Citadel and verify live Defense Rating, Boss Monuments, and interactive Sky-Light Mood picker.
  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('citadel-defense-rating')).toBeVisible();
  await expect(page.getByTestId('citadel-monument-count')).toContainText('0 / 4');
  await page.getByTestId('citadel-mood-starfall').click();
  await expect(page.getByTestId('citadel-mood-starfall')).toHaveAttribute('aria-pressed', 'true');

  expect(errors).toEqual([]);
});

test('Field Codex Saga & Lore Archive unlocks starter scrolls and plays Cutscene Theater live', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  await page.getByTestId('menu-codex').click();
  await expect(page.getByTestId('codex')).toBeVisible();
  await expect(page.getByTestId('codex-perks-orrinVale')).toBeVisible();
  await page.getByTestId('codex-tab-troops').click();
  await expect(page.getByTestId('codex-forge-rank-kindling')).toContainText('Forge R1');
  await page.getByTestId('codex-tab-bosses').click();
  await expect(page.getByTestId('codex-boss-campaign-verdantWarden')).toBeVisible();
  await page.getByTestId('codex-tab-saga').click();
  await expect(page.getByTestId('codex-saga')).toBeVisible();
  await expect(page.getByTestId('codex-lore-lore_starhearts')).toContainText(
    'The Singing Starhearts',
  );
  await expect(page.getByTestId('codex-theater')).toBeVisible();

  // Launching a scene from the Codex Theater closes Codex and plays the cutscene live.
  await page.getByTestId('codex-watch-act1-open').click();
  await expect(page.getByTestId('codex')).toBeHidden();
  await expect(page.getByTestId('story-dialogue')).toBeVisible();
  await page.getByTestId('story-skip').click();
  await expect(page.getByTestId('story-dialogue')).toBeHidden();

  expect(errors).toEqual([]);
});

test('Daily Rotating Sky-Trial displays bounty card and launches cleanly into a live Trial assault', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  await page.getByTestId('menu-expedition').click();
  await expect(page.getByTestId('daily-trial-card')).toBeVisible();
  await expect(page.getByTestId('daily-trial-card')).toContainText('Bounty Ready');
  await expect(page.getByTestId('expedition-roadmap-endless')).toBeVisible();

  await page.getByTestId('menu-daily-trial').click();
  await expect(page.getByTestId('deck')).toBeVisible();
  await expect(page.getByTestId('retreat')).toBeVisible();

  expect(errors).toEqual([]);
});
