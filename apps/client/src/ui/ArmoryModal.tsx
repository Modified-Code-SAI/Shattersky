/**
 * Unified Armory Hub: combines Paragons (3D showcase & skin picker), War-Forge
 * (troops, talents, relics), and Astrolabe Vault (chests, contracts, trophies)
 * into one clean, low-text 3-tab progression modal.
 */
import { GAME_DATA } from '@shattersky/data';
import { memo } from 'preact/compat';
import { useState } from 'preact/hooks';
import {
  bossesDefeated,
  emptyCampaignProgress,
  totalCampaignStars,
  type CampaignProgress,
} from '../game/campaign.ts';
import {
  availableTalentPoints,
  emptyChronicle,
  todayKey,
  unclaimedRewardCount,
  wardenLevelSummary,
  wardenPowerScore,
  type VaultOpenResult,
  type WardenChronicle,
} from '../game/chronicle.ts';
import {
  emptyMasteryProgress,
  equippedSkinFor,
  masterySummaryFor,
  type MasteryProgress,
} from '../game/mastery.ts';
import { DEFAULT_PARAGON, PARAGON_IDS, PARAGON_THEMES, type ParagonId } from '../game/paragons.ts';
import type { QualityName } from '../game/stage.ts';
import type { UiActions } from './actions.ts';
import { amount } from './format.ts';
import {
  ArmoryIcon,
  CrownSunIcon,
  DustSparkIcon,
  KeyIcon,
  PowerBoltIcon,
  ProfileIcon,
  VaultIcon,
} from './Icons.tsx';
import { Modal } from './Menus.tsx';
import { ParagonShowcase } from './ParagonShowcase.tsx';
import { Portrait } from './Portrait.tsx';
import { VaultBody } from './VaultModal.tsx';
import { WarForgeBody } from './WarForgeModal.tsx';

export type ArmoryTab = 'paragons' | 'forge' | 'vault';

function ParagonsTab({
  paragon,
  mastery,
  software,
  quality,
  actions,
}: {
  paragon: ParagonId;
  mastery: MasteryProgress;
  software: boolean;
  quality: QualityName;
  actions: UiActions;
}) {
  const active = GAME_DATA.paragons.find((entry) => entry.id === paragon) ?? GAME_DATA.paragons[0];
  const summary = masterySummaryFor(mastery, paragon);
  const equippedSkin = equippedSkinFor(mastery, paragon);
  const powers = active === undefined ? '' : active.powers.map((p) => p.name).join(' · ');

  return (
    <div class="paragon-picker armory-paragons" data-testid="menu-paragon-picker">
      <div class="paragon-picker-head">
        <span class="dim small">
          Rank {summary.rank} · {summary.title}
        </span>
        {active === undefined ? null : (
          <strong class="paragon-active-label" data-testid="menu-paragon-active">
            {active.name}, {active.title}
          </strong>
        )}
      </div>

      <ParagonShowcase paragon={paragon} mastery={mastery} software={software} quality={quality} />

      <div class="paragon-row" role="group" aria-label="Choose Paragon">
        {PARAGON_IDS.map((id) => {
          const theme = PARAGON_THEMES[id];
          const selected = id === paragon;
          const rank = masterySummaryFor(mastery, id).rank;
          return (
            <button
              key={id}
              type="button"
              class={selected ? 'paragon-btn on' : 'paragon-btn'}
              aria-pressed={selected}
              style={{ '--paragon-accent': theme.accent }}
              onClick={() => actions.changeSetting('paragon', id)}
              data-testid={`menu-paragon-${id}`}
              title={`${GAME_DATA.paragons.find((p) => p.id === id)?.name ?? theme.shortName} · ${theme.roleTag}`}
            >
              <Portrait id={id} />
              <span class="paragon-btn-name">
                {theme.shortName} <small class="paragon-rank-tag tnum">R{rank}</small>
              </span>
            </button>
          );
        })}
      </div>

      {active === undefined ? null : (
        <p class="dim small" data-testid="menu-paragon-note">
          {active.archetype} · {equippedSkin.name} · {powers}
        </p>
      )}
    </div>
  );
}

export const ArmoryModal = memo(function ArmoryModal({
  initialTab = 'paragons',
  paragon = DEFAULT_PARAGON,
  chronicle = emptyChronicle(),
  campaign = emptyCampaignProgress(),
  mastery = emptyMasteryProgress(),
  reveal = null,
  software = false,
  quality = 'auto',
  actions,
}: {
  initialTab?: ArmoryTab;
  paragon?: ParagonId;
  chronicle?: WardenChronicle;
  campaign?: CampaignProgress;
  mastery?: MasteryProgress;
  reveal?: VaultOpenResult | null;
  software?: boolean;
  quality?: QualityName;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<ArmoryTab>(initialTab);

  const levelInfo = wardenLevelSummary(chronicle.xp);
  const heroSummary = masterySummaryFor(mastery, paragon);
  const fleetPower = wardenPowerScore(chronicle, heroSummary.rank);
  const talentPts = availableTalentPoints(chronicle);
  const totalKeys = chronicle.keys.ironwood + chronicle.keys.gilded + chronicle.keys.mythic;
  const campaignStars = totalCampaignStars(campaign);
  const campaignBosses = bossesDefeated(campaign);
  const campaignIslands = Object.values(campaign.stars).filter((s) => s > 0).length;
  const vaultBadges = Math.max(
    0,
    unclaimedRewardCount(chronicle, todayKey(), campaignStars, campaignBosses, campaignIslands) -
      talentPts,
  );

  const handleClose = (): void => {
    actions.dismissVaultReveal?.();
    actions.closePanel();
  };

  return (
    <Modal
      title="Armory"
      testid={tab === 'forge' ? 'warforge' : tab === 'vault' ? 'vault' : 'armory'}
      wide
      onClose={handleClose}
    >
      <div class="armory-currency-bar tnum" data-testid="armory-currencies">
        <span class="armory-currency-pill" title="Fleet Power">
          <PowerBoltIcon />
          <span>{amount(fleetPower)}</span>
        </span>
        <span class="armory-currency-pill gold" title="Starfire Crowns">
          <CrownSunIcon />
          <span data-testid={tab === 'vault' ? 'vault-crowns' : 'forge-crowns'}>
            {amount(chronicle.crowns)}
          </span>
        </span>
        <span class="armory-currency-pill aether" title="Astral Dust">
          <DustSparkIcon />
          <span data-testid={tab === 'vault' ? 'vault-dust' : 'forge-dust'}>
            {amount(chronicle.dust)}
          </span>
        </span>
        <span class="armory-currency-pill" title="Vault Keys">
          <KeyIcon />
          <span data-testid="vault-keys">
            {chronicle.keys.ironwood}I · {chronicle.keys.gilded}G · {chronicle.keys.mythic}M
          </span>
        </span>
        <span class="dim small" style={{ marginInlineStart: 'auto' }}>
          Lv.{levelInfo.level}
        </span>
      </div>

      <div class="atlas-tabs" role="tablist" aria-label="Armory sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'paragons'}
          class={tab === 'paragons' ? 'atlas-tab on' : 'atlas-tab'}
          onClick={() => setTab('paragons')}
          data-testid="armory-tab-paragons"
        >
          <ProfileIcon />
          <span>Paragons</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'forge'}
          class={tab === 'forge' ? 'atlas-tab on' : 'atlas-tab'}
          onClick={() => setTab('forge')}
          data-testid="armory-tab-forge"
        >
          <ArmoryIcon />
          <span>War-Forge</span>
          {talentPts > 0 ? <span class="tab-pill-badge">+{talentPts}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'vault'}
          class={tab === 'vault' ? 'atlas-tab on' : 'atlas-tab'}
          onClick={() => setTab('vault')}
          data-testid="armory-tab-vault"
        >
          <VaultIcon />
          <span>Vault</span>
          {totalKeys + vaultBadges > 0 ? (
            <span class="tab-pill-badge">{totalKeys + vaultBadges}</span>
          ) : null}
        </button>
      </div>

      {tab === 'paragons' ? (
        <div class="scroll">
          <ParagonsTab
            paragon={paragon}
            mastery={mastery}
            software={software}
            quality={quality}
            actions={actions}
          />
        </div>
      ) : null}

      {tab === 'forge' ? (
        <WarForgeBody
          chronicle={chronicle}
          mastery={mastery}
          selectedParagon={paragon}
          actions={actions}
          embedded
        />
      ) : null}

      {tab === 'vault' ? (
        <VaultBody chronicle={chronicle} campaign={campaign} reveal={reveal} actions={actions} />
      ) : null}

      <div class="row">
        <button type="button" class="primary" onClick={handleClose} data-testid="close-panel">
          Done
        </button>
      </div>
    </Modal>
  );
});
