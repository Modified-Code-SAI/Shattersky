/**
 * Astrolabe Vault, Daily Sky-Contracts, 7-Day Tribute Streak & 24-Trophy Hall.
 *
 * Delivers transparent, generous, fair-pity reward loops (Soft Pity at 4+,
 * Guaranteed Legendary at 7) with flip-reveal Vault Reward Cards, 7-Day
 * login tribute track, rotating daily objectives, and lifetime trophies.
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
import { Modal } from './Menus.tsx';
import { Portrait } from './Portrait.tsx';

type VaultTab = 'chests' | 'contracts' | 'trophies';
type TrophyFilter = 'all' | AchievementDef['category'];

const CHEST_TIERS: readonly ChestTier[] = ['ironwood', 'gilded', 'mythic'];

const CHEST_BADGES: Readonly<Record<ChestTier, string>> = {
  ironwood: 'COMMON · RARE',
  gilded: 'GUARANTEED RARE+',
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
  const h = Math.floor(minsLeft / 60);
  const m = minsLeft % 60;
  return `${h}h ${m}m`;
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
  const [tab, setTab] = useState<VaultTab>('chests');
  const [trophyFilter, setTrophyFilter] = useState<TrophyFilter>('all');

  const day = todayKey();
  const synced = ensureContractDay(chronicle, day);
  const levelInfo = wardenLevelSummary(synced.xp);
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
    <Modal
      title="Astrolabe Vault & Treasury"
      testid="vault"
      kicker={`Warden Lv. ${levelInfo.level} · ${levelInfo.title}`}
      wide
      onClose={() => {
        actions.dismissVaultReveal?.();
        actions.closePanel();
      }}
    >
      <div class="chronicle-currency-strip" data-testid="vault-currencies">
        <div class="currency-chip gold">
          <span class="currency-icon" aria-hidden="true">
            ☀
          </span>
          <span class="currency-meta">
            <small>Starfire Crowns</small>
            <strong data-testid="vault-crowns">{amount(synced.crowns)}</strong>
          </span>
        </div>
        <div class="currency-chip aether">
          <span class="currency-icon" aria-hidden="true">
            ✧
          </span>
          <span class="currency-meta">
            <small>Astral Dust</small>
            <strong data-testid="vault-dust">{amount(synced.dust)}</strong>
          </span>
        </div>
        <div class="currency-chip mythic">
          <span class="currency-icon" aria-hidden="true">
            🗝
          </span>
          <span class="currency-meta">
            <small>Vault Keys</small>
            <strong data-testid="vault-keys">
              {synced.keys.ironwood}I · {synced.keys.gilded}G · {synced.keys.mythic}M
            </strong>
          </span>
        </div>
        <div class="currency-chip xp-chip">
          <span class="currency-meta">
            <small>
              Warden Lv. {levelInfo.level} ({levelInfo.currentLevelXp}/{levelInfo.nextLevelXp} XP)
            </small>
            <div class="warden-xp-track">
              <Bar share={levelInfo.progress} />
            </div>
          </span>
        </div>
      </div>

      <div class="codex-tabs vault-tabs" role="tablist" aria-label="Treasury sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chests'}
          class={tab === 'chests' ? 'on' : undefined}
          onClick={() => setTab('chests')}
          data-testid="vault-tab-chests"
        >
          Astrolabe Vault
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
          Tribute &amp; Contracts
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
          Trophy Hall ({achievements.filter((a) => a.completed).length}/{achievements.length})
          {claimableTrophies > 0 ? <span class="tab-pill-badge">{claimableTrophies}</span> : null}
        </button>
        {totalClaimable > 0 ? (
          <button
            type="button"
            class="primary vault-claim-all-btn"
            onClick={() => actions.claimAllVaultRewards?.()}
            data-testid="vault-claim-all"
          >
            ✦ Claim All Ready ({totalClaimable})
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
              <div class="pity-banner-head">
                <strong>
                  Legendary Reliquary Pity: {synced.vaultPity} / {VAULT_HARD_PITY_CAP}
                </strong>
                <span class="dim small">
                  {synced.vaultPity >= VAULT_HARD_PITY_CAP - 1
                    ? '✦ NEXT CHEST GUARANTEED LEGENDARY RELIC!'
                    : synced.vaultPity >= VAULT_SOFT_PITY_START
                      ? 'Soft Pity ACTIVE (+18% Legendary odds per open!)'
                      : `Soft Pity starts at ${VAULT_SOFT_PITY_START} · Guaranteed Legendary on #${VAULT_HARD_PITY_CAP}`}
                </span>
              </div>
              <div class="pity-bar">
                <span class="pity-bar-fill" style={{ width: `${Math.round(pityPct * 100)}%` }} />
              </div>
              <div class="vault-collection-row" data-testid="vault-collection-progress">
                <span class="small">
                  <strong>
                    Sky-Relic Collection: {ownedRelicCount} / {EXPEDITION_RELICS.length}
                  </strong>{' '}
                  · {ownedLegendaryCount} / {totalLegendaryCount} Legendaries
                </span>
                <span class="dim small">Duplicate relics auto-convert into bonus Astral Dust</span>
              </div>
            </div>

            {reveal !== null ? (
              <section
                class={`vault-reveal-stage${reveal.hitLegendary ? ' legendary-hit' : ''}`}
                aria-label="Chest rewards"
                data-testid="vault-reveal"
              >
                <div class="vault-reveal-head">
                  <div>
                    <span class="modal-kicker">
                      {reveal.hitLegendary
                        ? reveal.triggeredPity
                          ? 'PITY LEGENDARY AWAKENED!'
                          : 'LEGENDARY DROP!'
                        : `${CHEST_CATALOG[reveal.tier].name} Unsealed`}
                    </span>
                    <h3>Vault Rewards Claimed</h3>
                  </div>
                  <div class="vault-reveal-actions" data-testid="vault-reveal-actions">
                    {synced.keys[reveal.tier] > 0 ? (
                      <button
                        type="button"
                        class="primary"
                        onClick={() => actions.openVaultChest?.(reveal.tier, false)}
                        data-testid="vault-open-another"
                      >
                        Open Another ({synced.keys[reveal.tier]} left)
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
                        Equip Relic in War-Forge →
                      </button>
                    ) : null}
                    <button
                      type="button"
                      class="quiet"
                      onClick={() => actions.dismissVaultReveal?.()}
                      data-testid="vault-reveal-dismiss"
                    >
                      Clear Stage
                    </button>
                  </div>
                </div>
                <div class="vault-card-grid">
                  {reveal.cards.map((card, idx) => {
                    const relicDef =
                      card.relicId !== undefined ? relicById(card.relicId) : undefined;
                    const glyph =
                      card.kind === 'crowns' ? '☀' : card.kind === 'bonusKey' ? '🗝' : '✧';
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
                              {glyph}
                            </span>
                          )}
                        </div>
                        <strong class="vault-card-title">{card.title}</strong>
                        <p class="dim small">{card.subtitle}</p>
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
                    <p class="dim small">{spec.subtitle}</p>
                    <p class="chest-meta small">
                      {spec.cards} Cards · {spec.crownRange[0]}–{spec.crownRange[1]} ☀ ·{' '}
                      {spec.dustRange[0]}–{spec.dustRange[1]} ✧
                    </p>
                    <div class="chest-actions">
                      <button
                        type="button"
                        class={keyCount > 0 ? 'primary' : undefined}
                        disabled={keyCount <= 0}
                        onClick={() => actions.openVaultChest?.(tier, false)}
                        data-testid={`vault-open-${tier}`}
                      >
                        {keyCount > 0 ? `Open with Key (${keyCount})` : 'No Key Owned'}
                      </button>
                      <button
                        type="button"
                        class={keyCount === 0 && canBuy ? 'primary' : 'quiet'}
                        disabled={!canBuy}
                        onClick={() => actions.openVaultChest?.(tier, true)}
                        data-testid={`vault-buy-${tier}`}
                      >
                        Buy &amp; Open ({amount(spec.crownCost)} ☀)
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
            <section class="tribute-section" aria-label="7-Day Tribute Streak">
              <div class="section-row-head">
                <div>
                  <h3>7-Day Sky-Tribute Calendar</h3>
                  <p class="dim small">
                    Current Streak: <strong>Day {synced.tributeStreak} / 7</strong> · Claim every
                    day for Starfire, Dust &amp; Mythic Keys.
                  </p>
                </div>
                <button
                  type="button"
                  class={tributeReady ? 'primary' : undefined}
                  disabled={!tributeReady}
                  onClick={() => actions.claimDailyTribute?.()}
                  data-testid="tribute-claim"
                >
                  {tributeReady ? `Claim Day ${nextTributeDay} Tribute` : 'Claimed Today ✓'}
                </button>
              </div>
              <div class="tribute-track" data-testid="tribute-track">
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
                      {slot.day === 7 ? <span class="tribute-grand-tag">Grand Mythic</span> : null}
                      <span class="tribute-day-num">Day {slot.day}</span>
                      <strong>+{slot.crowns} ☀</strong>
                      <span class="dim small">+{slot.dust} ✧</span>
                      {slot.keyTier !== null ? (
                        <span class={`tribute-key tier-${slot.keyTier}`}>
                          +1 {slot.keyTier} key
                        </span>
                      ) : null}
                      {claimed ? <span class="tribute-check">✓</span> : null}
                    </div>
                  );
                })}
              </div>
            </section>

            <section class="daily-contracts-section" aria-label="Daily Sky-Contracts">
              <div class="section-row-head">
                <div>
                  <h3>Daily Sky-Contracts</h3>
                  <p class="dim small">
                    Fresh tactical contracts every day ({synced.contractDay}). Complete raids across
                    any mode to advance them.
                  </p>
                </div>
                <span
                  class="contracts-status-pill small tabular"
                  data-testid="daily-contracts-status"
                >
                  {contracts.filter((c) => (synced.contractProgress[c.id] ?? 0) >= c.goal).length} /{' '}
                  {contracts.length} Complete · Resets in {utcResetCountdown()}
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
                        <p class="dim small">{contract.detail}</p>
                        <div class="contract-progress-row">
                          <div class="contract-bar">
                            <Bar share={cur / Math.max(1, contract.goal)} />
                          </div>
                          <span class="small tabular">
                            {cur} / {contract.goal}
                          </span>
                        </div>
                      </div>
                      <div class="contract-reward">
                        <span class="small">
                          +{contract.crowns} ☀ · +{contract.dust} ✧ · +{contract.xp} XP
                          {contract.keyTier !== null ? ` · +1 ${contract.keyTier} key` : ''}
                        </span>
                        <button
                          type="button"
                          class={done && !claimed ? 'primary' : undefined}
                          disabled={!done || claimed}
                          onClick={() => actions.claimDailyContract?.(contract.id)}
                          data-testid={`contract-claim-${contract.id}`}
                        >
                          {claimed ? 'Claimed ✓' : done ? 'Claim Reward' : 'In Progress'}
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
              <div class="trophy-progress-head">
                <span class="small">
                  <strong>Trophy Hall Mastery</strong> · {unlockedTrophies} / {achievements.length}{' '}
                  Unlocked · {claimedTrophies} Claimed
                </span>
                <span class="small tabular trophy-pct-pill">{trophyCompletionPct}%</span>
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
                    {cat === 'all' ? 'All Trophies' : cat[0]!.toUpperCase() + cat.slice(1)}{' '}
                    <span class="dim tabular">
                      ({doneCount}/{subset.length})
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
                      <span class="trophy-cat">{ach.category.toUpperCase()}</span>
                      <h4>{ach.title}</h4>
                      <p class="dim small">{ach.detail}</p>
                    </div>
                    <span class="small tabular">
                      {ach.current} / {ach.goal}
                    </span>
                  </div>
                  <div class="contract-bar">
                    <Bar share={ach.current / Math.max(1, ach.goal)} />
                  </div>
                  <div class="trophy-foot">
                    <span class="dim small">
                      +{ach.crowns} ☀ · +{ach.dust} ✧
                      {ach.keyTier !== null ? ` · +1 ${ach.keyTier} key` : ''}
                    </span>
                    <button
                      type="button"
                      class={ach.completed && !ach.claimed ? 'primary' : undefined}
                      disabled={!ach.completed || ach.claimed}
                      onClick={() => actions.claimAchievement?.(ach.id)}
                      data-testid={`achievement-claim-${ach.id}`}
                    >
                      {ach.claimed ? 'Claimed ✓' : ach.completed ? 'Claim' : 'Locked'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div class="row">
        <button
          type="button"
          class="quiet"
          onClick={() => actions.openPanel('warforge')}
          data-testid="vault-to-forge"
        >
          Open War-Forge &amp; Talents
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
