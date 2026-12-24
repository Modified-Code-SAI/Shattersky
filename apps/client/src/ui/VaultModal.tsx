/**
 * Astrolabe Vault: Chests, 7-Day Tribute, Daily Contracts, and Trophy Hall.
 * Exports `VaultBody` for unified `ArmoryModal` and keeps standalone `VaultModal`.
 */
import { EXPEDITION_RELICS, relicById } from '@shattersky/data';
import { memo } from 'preact/compat';
import { useState } from 'preact/hooks';
import { bossesDefeated, totalCampaignStars, type CampaignProgress } from '../game/campaign.ts';
import {
  CHEST_CATALOG,
  SEVEN_DAY_TRIBUTE,
  VAULT_HARD_PITY_CAP,
  VAULT_SOFT_PITY_START,
  achievementProgress,
  canClaimTribute,
  dailyContractsForDay,
  ensureContractDay,
  todayKey,
  wardenLevelSummary,
  type AchievementDef,
  type ChestTier,
  type VaultOpenResult,
  type WardenChronicle,
} from '../game/chronicle.ts';
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import { amount } from './format.ts';
import { CheckIcon, CrownSunIcon, DustSparkIcon, KeyIcon } from './Icons.tsx';
import { Modal } from './Menus.tsx';
import { Portrait } from './Portrait.tsx';

type VaultTab = 'chests' | 'contracts' | 'trophies';
type TrophyFilter = 'all' | AchievementDef['category'];

const CHEST_TIERS: readonly ChestTier[] = ['ironwood', 'gilded', 'mythic'];

const CHEST_BADGES: Readonly<Record<ChestTier, string>> = {
  ironwood: 'COMMON · RARE',
  gilded: 'RARE+',
  mythic: 'HIGH LEGENDARY',
};

const CHEST_PORTRAITS: Readonly<Record<ChestTier, string>> = {
  ironwood: 'chestIronwood',
  gilded: 'chestGilded',
  mythic: 'chestMythic',
};

const RARITY_LABELS: Readonly<Record<string, string>> = {
  common: 'Common',
  rare: 'Rare',
  legendary: 'Legendary',
};

function utcResetCountdown(): string {
  const now = new Date();
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
  );
  const minsLeft = Math.max(1, Math.floor((nextMidnight - now.getTime()) / 60000));
  return `${Math.floor(minsLeft / 60)}h ${minsLeft % 60}m`;
}

export function VaultBody({
  chronicle,
  campaign,
  reveal = null,
  actions,
}: {
  chronicle: WardenChronicle;
  campaign: CampaignProgress;
  reveal?: VaultOpenResult | null;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<VaultTab>('chests');
  const [trophyFilter, setTrophyFilter] = useState<TrophyFilter>('all');

  const day = todayKey();
  const synced = ensureContractDay(chronicle, day);
  const contracts = dailyContractsForDay(day);
  const tributeReady = canClaimTribute(synced, day);

  const starsTotal = totalCampaignStars(campaign);
  const bossesCleared = bossesDefeated(campaign);
  const islandsCleared = Object.values(campaign.stars).filter((s) => s > 0).length;
  const achievements = achievementProgress(synced, starsTotal, bossesCleared, islandsCleared);

  const totalKeys = synced.keys.ironwood + synced.keys.gilded + synced.keys.mythic;
  const claimableContracts = contracts.filter(
    (c) => !synced.contractClaimed.includes(c.id) && (synced.contractProgress[c.id] ?? 0) >= c.goal,
  ).length;
  const claimableTrophies = achievements.filter((a) => a.completed && !a.claimed).length;
  const totalClaimable = (tributeReady ? 1 : 0) + claimableContracts + claimableTrophies;

  const unlockedTrophies = achievements.filter((a) => a.completed).length;
  const claimedTrophies = achievements.filter((a) => a.claimed).length;
  const trophyCompletionPct = Math.round(
    (unlockedTrophies / Math.max(1, achievements.length)) * 100,
  );
  const filteredAchievements = (
    trophyFilter === 'all' ? achievements : achievements.filter((a) => a.category === trophyFilter)
  )
    .slice()
    .sort((a, b) => {
      const rank = (x: (typeof achievements)[number]) =>
        x.completed && !x.claimed ? 0 : x.claimed ? 2 : 1;
      return rank(a) - rank(b);
    });

  const pityPct = Math.min(1, synced.vaultPity / VAULT_HARD_PITY_CAP);
  const nextTributeDay = (synced.tributeStreak % 7) + 1;
  const ownedRelicCount = Object.values(synced.ownedRelics).filter((s) => s > 0).length;
  const ownedLegendaryCount = EXPEDITION_RELICS.filter(
    (r) => r.rarity === 'legendary' && (synced.ownedRelics[r.id] ?? 0) > 0,
  ).length;
  const totalLegendaryCount = EXPEDITION_RELICS.filter((r) => r.rarity === 'legendary').length;

  return (
    <>
      <div class="codex-tabs vault-tabs" role="tablist" aria-label="Vault sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chests'}
          class={tab === 'chests' ? 'on' : undefined}
          onClick={() => setTab('chests')}
          data-testid="vault-tab-chests"
        >
          Chests
          {totalKeys > 0 ? <span class="tab-pill-badge">{totalKeys}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'contracts'}
          class={tab === 'contracts' ? 'on' : undefined}
          onClick={() => setTab('contracts')}
          data-testid="vault-tab-contracts"
        >
          Daily
          {tributeReady || claimableContracts > 0 ? (
            <span class="tab-pill-badge">{(tributeReady ? 1 : 0) + claimableContracts}</span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'trophies'}
          class={tab === 'trophies' ? 'on' : undefined}
          onClick={() => setTab('trophies')}
          data-testid="vault-tab-trophies"
        >
          Trophies ({unlockedTrophies}/{achievements.length})
          {claimableTrophies > 0 ? <span class="tab-pill-badge">{claimableTrophies}</span> : null}
        </button>
        {totalClaimable > 0 ? (
          <button
            type="button"
            class="primary vault-claim-all-btn"
            onClick={() => actions.claimAllVaultRewards?.()}
            data-testid="vault-claim-all"
          >
            Claim All ({totalClaimable})
          </button>
        ) : null}
      </div>

      <div class="scroll vault-body">
        {tab === 'chests' ? (
          <div class="vault-chests-pane">
            <div
              class={`pity-banner${synced.vaultPity >= VAULT_HARD_PITY_CAP - 1 ? ' hard-pity-next' : synced.vaultPity >= VAULT_SOFT_PITY_START ? ' soft-pity' : ''}`}
              data-testid="vault-pity"
            >
              <div class="pity-banner-head tnum">
                <strong>
                  Legendary Pity {synced.vaultPity}/{VAULT_HARD_PITY_CAP}
                </strong>
                <span class="dim small" data-testid="vault-collection-progress">
                  Relics {ownedRelicCount}/{EXPEDITION_RELICS.length} · Legendaries{' '}
                  {ownedLegendaryCount}/{totalLegendaryCount}
                </span>
              </div>
              <div class="pity-bar">
                <span class="pity-bar-fill" style={{ width: `${Math.round(pityPct * 100)}%` }} />
              </div>
            </div>

            {reveal !== null ? (
              <section
                class={`vault-reveal-stage${reveal.hitLegendary ? ' legendary-hit' : ''}`}
                aria-label="Chest rewards"
                data-testid="vault-reveal"
              >
                <div class="vault-reveal-head">
                  <h3>
                    {reveal.hitLegendary ? 'Legendary Drop!' : CHEST_CATALOG[reveal.tier].name}
                  </h3>
                  <div class="vault-reveal-actions" data-testid="vault-reveal-actions">
                    {synced.keys[reveal.tier] > 0 ? (
                      <button
                        type="button"
                        class="primary"
                        onClick={() => actions.openVaultChest?.(reveal.tier, false)}
                        data-testid="vault-open-another"
                      >
                        Open Next ({synced.keys[reveal.tier]})
                      </button>
                    ) : null}
                    {reveal.cards.some((c) => c.kind === 'relic') ? (
                      <button
                        type="button"
                        class="quiet vault-equip-cta"
                        onClick={() => {
                          actions.dismissVaultReveal?.();
                          actions.openPanel('warforge');
                        }}
                        data-testid="vault-equip-relic-cta"
                      >
                        Equip
                      </button>
                    ) : null}
                    <button
                      type="button"
                      class="quiet"
                      onClick={() => actions.dismissVaultReveal?.()}
                      data-testid="vault-reveal-dismiss"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div class="vault-card-grid">
                  {reveal.cards.map((card, idx) => {
                    const relicDef =
                      card.relicId !== undefined ? relicById(card.relicId) : undefined;
                    return (
                      <article
                        key={`${card.kind}-${idx}`}
                        class={`vault-reward-card rarity-${card.rarity}`}
                        style={{ '--reveal-delay': `${idx * 75}ms` }}
                        data-testid={`vault-card-${idx}`}
                      >
                        <div class="vault-card-head-row">
                          <span class={`rarity-tag rarity-${card.rarity}`}>
                            {RARITY_LABELS[card.rarity] ?? card.rarity}
                          </span>
                          {relicDef !== undefined ? (
                            <span class="vault-card-crest" aria-hidden="true">
                              <Portrait id={relicDef.faction} />
                            </span>
                          ) : (
                            <span
                              class={`vault-card-medallion kind-${card.kind}`}
                              aria-hidden="true"
                            >
                              {card.kind === 'crowns' ? (
                                <CrownSunIcon />
                              ) : card.kind === 'bonusKey' ? (
                                <KeyIcon />
                              ) : (
                                <DustSparkIcon />
                              )}
                            </span>
                          )}
                        </div>
                        <strong class="vault-card-title">{card.title}</strong>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <div class="chest-pedestal-grid" data-testid="vault-chests">
              {CHEST_TIERS.map((tier) => {
                const spec = CHEST_CATALOG[tier];
                const keyCount = synced.keys[tier];
                const canBuy = synced.crowns >= spec.crownCost;
                return (
                  <article
                    key={tier}
                    class={`chest-pedestal tier-${tier}${keyCount > 0 ? ' has-key' : ''}`}
                    data-testid={`chest-pedestal-${tier}`}
                  >
                    <span class="chest-tier-badge">{CHEST_BADGES[tier]}</span>
                    <div class="chest-emblem" aria-hidden="true">
                      <Portrait id={CHEST_PORTRAITS[tier]} />
                    </div>
                    <h3>{spec.name}</h3>
                    <p class="chest-meta small tnum">
                      {spec.cards} Cards · {spec.crownRange[0]}–{spec.crownRange[1]}{' '}
                      <CrownSunIcon /> · {spec.dustRange[0]}–{spec.dustRange[1]} <DustSparkIcon />
                    </p>
                    <div class="chest-actions">
                      <button
                        type="button"
                        class={keyCount > 0 ? 'primary' : undefined}
                        disabled={keyCount <= 0}
                        onClick={() => actions.openVaultChest?.(tier, false)}
                        data-testid={`vault-open-${tier}`}
                      >
                        <KeyIcon /> {keyCount > 0 ? `Open (${keyCount})` : 'No Key'}
                      </button>
                      <button
                        type="button"
                        class={keyCount === 0 && canBuy ? 'primary' : 'quiet'}
                        disabled={!canBuy}
                        onClick={() => actions.openVaultChest?.(tier, true)}
                        data-testid={`vault-buy-${tier}`}
                      >
                        Buy · {amount(spec.crownCost)} <CrownSunIcon />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : null}

        {tab === 'contracts' ? (
          <div class="contracts-pane">
            <section class="tribute-section" aria-label="7-Day Tribute">
              <div class="section-row-head">
                <h3>7-Day Tribute · Day {synced.tributeStreak}/7</h3>
                <button
                  type="button"
                  class={tributeReady ? 'primary' : undefined}
                  disabled={!tributeReady}
                  onClick={() => actions.claimDailyTribute?.()}
                  data-testid="tribute-claim"
                >
                  {tributeReady ? `Claim Day ${nextTributeDay}` : 'Claimed'}
                </button>
              </div>
              <div class="tribute-track tnum" data-testid="tribute-track">
                {SEVEN_DAY_TRIBUTE.map((slot) => {
                  const claimed =
                    synced.tributeStreak >= slot.day && (!tributeReady || synced.tributeStreak < 7);
                  const isToday = tributeReady && slot.day === nextTributeDay;
                  return (
                    <div
                      key={slot.day}
                      class={`tribute-day${claimed ? ' claimed' : ''}${isToday ? ' active-day' : ''}${slot.day === 7 ? ' grand' : ''}`}
                      data-testid={`tribute-day-${slot.day}`}
                    >
                      <span class="tribute-day-num">D{slot.day}</span>
                      <strong>
                        +{slot.crowns} <CrownSunIcon />
                      </strong>
                      <span class="dim small">
                        +{slot.dust} <DustSparkIcon />
                      </span>
                      {slot.keyTier !== null ? (
                        <span class={`tribute-key tier-${slot.keyTier}`}>+1 {slot.keyTier}</span>
                      ) : null}
                      {claimed ? (
                        <span class="tribute-check">
                          <CheckIcon />
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>

            <section class="daily-contracts-section" aria-label="Daily Contracts">
              <div class="section-row-head">
                <h3>Contracts</h3>
                <span class="contracts-status-pill small tnum" data-testid="daily-contracts-status">
                  {contracts.filter((c) => (synced.contractProgress[c.id] ?? 0) >= c.goal).length}/
                  {contracts.length} Complete · {utcResetCountdown()}
                </span>
              </div>
              <div class="contracts-list" data-testid="daily-contracts">
                {contracts.map((contract) => {
                  const cur = Math.min(contract.goal, synced.contractProgress[contract.id] ?? 0);
                  const done = cur >= contract.goal;
                  const claimed = synced.contractClaimed.includes(contract.id);
                  return (
                    <article
                      key={contract.id}
                      class={`contract-card${done && !claimed ? ' ready' : ''}${claimed ? ' claimed' : ''}`}
                      data-testid={`contract-${contract.id}`}
                    >
                      <div class="contract-main">
                        <h4>{contract.title}</h4>
                        <div class="contract-progress-row">
                          <div class="contract-bar">
                            <Bar share={cur / Math.max(1, contract.goal)} />
                          </div>
                          <span class="small tnum">
                            {cur}/{contract.goal}
                          </span>
                        </div>
                      </div>
                      <div class="contract-reward tnum">
                        <span class="small">
                          +{contract.crowns} <CrownSunIcon /> +{contract.dust} <DustSparkIcon />
                        </span>
                        <button
                          type="button"
                          class={done && !claimed ? 'primary' : undefined}
                          disabled={!done || claimed}
                          onClick={() => actions.claimDailyContract?.(contract.id)}
                          data-testid={`contract-claim-${contract.id}`}
                        >
                          {claimed ? 'Claimed' : done ? 'Claim' : `${cur}/${contract.goal}`}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}

        {tab === 'trophies' ? (
          <div class="trophies-pane">
            <div class="trophy-progress-strip" data-testid="trophy-progress-bar">
              <div class="trophy-progress-head tnum">
                <span class="small">
                  <strong>Trophy Hall Mastery</strong> · {unlockedTrophies}/{achievements.length} (
                  {claimedTrophies} Claimed)
                </span>
                <span class="small trophy-pct-pill">{trophyCompletionPct}%</span>
              </div>
              <div class="contract-bar trophy-mastery-bar">
                <Bar share={unlockedTrophies / Math.max(1, achievements.length)} />
              </div>
            </div>
            <div class="trophy-filters" role="group" aria-label="Filter trophies">
              {(['all', 'campaign', 'combat', 'forge', 'collection'] as const).map((cat) => {
                const subset =
                  cat === 'all' ? achievements : achievements.filter((a) => a.category === cat);
                const doneCount = subset.filter((a) => a.completed).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    class={trophyFilter === cat ? 'on' : 'quiet'}
                    onClick={() => setTrophyFilter(cat)}
                    data-testid={`trophy-filter-${cat}`}
                  >
                    {cat === 'all' ? 'All' : cat[0]!.toUpperCase() + cat.slice(1)}{' '}
                    <span class="dim tnum">
                      {doneCount}/{subset.length}
                    </span>
                  </button>
                );
              })}
            </div>
            <div class="trophy-grid" data-testid="trophy-list">
              {filteredAchievements.map((ach) => (
                <article
                  key={ach.id}
                  class={`trophy-card${ach.completed && !ach.claimed ? ' ready' : ''}${ach.claimed ? ' claimed' : ''}`}
                  data-testid={`trophy-${ach.id}`}
                >
                  <div class="trophy-head">
                    <div>
                      <h4>{ach.title}</h4>
                      <p class="dim small">{ach.detail}</p>
                    </div>
                    <span class="small tnum">
                      {ach.current}/{ach.goal}
                    </span>
                  </div>
                  <div class="contract-bar">
                    <Bar share={ach.current / Math.max(1, ach.goal)} />
                  </div>
                  <div class="trophy-foot tnum">
                    <span class="dim small">
                      +{ach.crowns} <CrownSunIcon /> +{ach.dust} <DustSparkIcon />
                    </span>
                    <button
                      type="button"
                      class={ach.completed && !ach.claimed ? 'primary' : undefined}
                      disabled={!ach.completed || ach.claimed}
                      onClick={() => actions.claimAchievement?.(ach.id)}
                      data-testid={`achievement-claim-${ach.id}`}
                    >
                      {ach.claimed ? 'Claimed' : ach.completed ? 'Claim' : 'Locked'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}

export const VaultModal = memo(function VaultModal({
  chronicle,
  campaign,
  reveal = null,
  actions,
}: {
  chronicle: WardenChronicle;
  campaign: CampaignProgress;
  reveal?: VaultOpenResult | null;
  actions: UiActions;
}) {
  const levelInfo = wardenLevelSummary(chronicle.xp);
  return (
    <Modal
      title="Vault"
      testid="vault"
      kicker={`Lv.${levelInfo.level}`}
      wide
      onClose={() => {
        actions.dismissVaultReveal?.();
        actions.closePanel();
      }}
    >
      <div class="chronicle-currency-strip tnum" data-testid="vault-currencies">
        <div class="currency-chip gold">
          <span class="currency-icon" aria-hidden="true">
            <CrownSunIcon />
          </span>
          <span class="currency-meta">
            <small>Crowns</small>
            <strong data-testid="vault-crowns">{amount(chronicle.crowns)}</strong>
          </span>
        </div>
        <div class="currency-chip aether">
          <span class="currency-icon" aria-hidden="true">
            <DustSparkIcon />
          </span>
          <span class="currency-meta">
            <small>Dust</small>
            <strong data-testid="vault-dust">{amount(chronicle.dust)}</strong>
          </span>
        </div>
        <div class="currency-chip mythic">
          <span class="currency-icon" aria-hidden="true">
            <KeyIcon />
          </span>
          <span class="currency-meta">
            <small>Keys</small>
            <strong data-testid="vault-keys">
              {chronicle.keys.ironwood}I · {chronicle.keys.gilded}G · {chronicle.keys.mythic}M
            </strong>
          </span>
        </div>
      </div>

      <VaultBody chronicle={chronicle} campaign={campaign} reveal={reveal} actions={actions} />

      <div class="row">
        <button
          type="button"
          class="quiet"
          onClick={() => actions.openPanel('warforge')}
          data-testid="vault-to-forge"
        >
          War-Forge
        </button>
        <button
          type="button"
          class="primary"
          onClick={() => {
            actions.dismissVaultReveal?.();
            actions.closePanel();
          }}
          data-testid="close-panel"
        >
          Done
        </button>
      </div>
    </Modal>
  );
});
