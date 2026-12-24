/**
 * War-Forge, Warden Talent Tree (3 Branches · 18 Skills) & Sky-Relic Loadout
 * (3 Active Slots across all 18 Relics).
 *
 * All upgrades and equipped relics directly empower Campaign & Solo raids in
 * the deterministic simulation kernel while keeping PvP matches strictly fair.
 */
import { EXPEDITION_RELICS, GAME_DATA, relicById } from '@shattersky/data';
import { memo } from 'preact/compat';
import { useState } from 'preact/hooks';
import {
  MAX_EQUIPPED_RELICS,
  MAX_FORGE_RANK,
  WARDEN_TALENTS,
  availableTalentPoints,
  campaignProgressionBonuses,
  canInvestTalent,
  factionResonances,
  forgeRankOf,
  forgeUpgradeCost,
  relicCraftDustCost,
  spentTalentPoints,
  talentRank,
  wardenLevelSummary,
  wardenPowerScore,
  type RelicFactionId,
  type TalentBranch,
  type WardenChronicle,
} from '../game/chronicle.ts';
import {
  emptyMasteryProgress,
  masterySummaryFor,
  paragonMasteryBonuses,
  type MasteryProgress,
} from '../game/mastery.ts';
import { DEFAULT_PARAGON, type ParagonId } from '../game/paragons.ts';
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import { formatRelicModifierTags } from './ExpeditionHud.tsx';
import {
  invocationDeltaChips,
  invocationRankStats,
  unitDeltaChips,
  unitRankStats,
} from './forge-stats.ts';
import { amount, roman } from './format.ts';
import { Modal } from './Menus.tsx';
import { Portrait } from './Portrait.tsx';
import { signOf } from './signs.ts';

type ForgeTab = 'arsenal' | 'talents' | 'relics';
type ArsenalFilter = 'troops' | 'invocations';

const BRANCH_META: Readonly<
  Record<
    TalentBranch,
    { readonly title: string; readonly subtitle: string; readonly accent: string }
  >
> = {
  vanguard: {
    title: 'Vanguard',
    subtitle: 'Assault squads, Paragons & Boss slaying',
    accent: '#e87842',
  },
  artificer: {
    title: 'Artificer',
    subtitle: 'War-Forge discounts, Invocations & Relic crafting',
    accent: '#59c7ff',
  },
  navigator: {
    title: 'Navigator',
    subtitle: 'Bounties, Astrolabe Vault luck & Expeditions',
    accent: '#f4cd78',
  },
};

const BRANCHES: readonly TalentBranch[] = ['vanguard', 'artificer', 'navigator'];

const FACTION_PRESETS: readonly {
  readonly id: RelicFactionId;
  readonly label: string;
  readonly role: string;
  readonly accent: string;
}[] = [
  { id: 'hearthguard', label: 'Hearthguard', role: 'Vanguard & Regen', accent: '#62cf8b' },
  { id: 'foundry', label: 'Foundry', role: 'Siege & Boss DMG', accent: '#f0a64b' },
  { id: 'observatory', label: 'Observatory', role: 'Paragon CDR', accent: '#68c8ff' },
  { id: 'corsairs', label: 'Corsairs', role: 'Speed & Crowns', accent: '#c98aff' },
];

function RankStars({ rank, max = MAX_FORGE_RANK }: { rank: number; max?: number }) {
  return (
    <span class="forge-stars" aria-label={`Rank ${rank} of ${max}`}>
      {Array.from({ length: max }, (_, idx) => (
        <span key={idx} class={idx < rank ? 'star lit' : 'star'} aria-hidden="true">
          ★
        </span>
      ))}
    </span>
  );
}

export const WarForgeModal = memo(function WarForgeModal({
  chronicle,
  mastery = emptyMasteryProgress(),
  selectedParagon = DEFAULT_PARAGON,
  actions,
}: {
  chronicle: WardenChronicle;
  mastery?: MasteryProgress;
  selectedParagon?: ParagonId;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<ForgeTab>('arsenal');
  const [arsenalFilter, setArsenalFilter] = useState<ArsenalFilter>('troops');
  const [relicFilter, setRelicFilter] = useState<'all' | 'owned' | RelicFactionId>('all');

  const levelInfo = wardenLevelSummary(chronicle.xp);
  const availPoints = availableTalentPoints(chronicle);
  const spentPoints = spentTalentPoints(chronicle);
  const ownedRelicCount = Object.keys(chronicle.ownedRelics).length;
  const activeResonances = factionResonances(chronicle.equippedRelics);
  const heroSummary = masterySummaryFor(mastery, selectedParagon);
  const heroPerks = paragonMasteryBonuses(heroSummary.rank);
  const heroDef = GAME_DATA.paragons.find((p) => p.id === selectedParagon);
  const fleetPower = wardenPowerScore(chronicle, heroSummary.rank);
  const bonuses = campaignProgressionBonuses(chronicle);
  const totalStarshards = 10 + bonuses.bonusStarshards + heroPerks.bonusStarshards;
  const totalBonusSquads = bonuses.bonusSquads + heroPerks.bonusSquads;
  const totalExtraInv =
    bonuses.extraStarstrike +
    bonuses.extraMending +
    heroPerks.extraStarstrike +
    heroPerks.extraMending;
  const resonanceLoot = activeResonances.reduce((s, r) => s + r.lootMultiplierDelta, 0);
  const resonanceXp = activeResonances.reduce((s, r) => s + r.xpMultiplierDelta, 0);
  const crownBonusPct = Math.round(
    (talentRank(chronicle, 'nav_bounty') * 0.1 + resonanceLoot + heroPerks.lootMultiplierDelta) *
      100,
  );
  const xpBonusPct = Math.round(
    (talentRank(chronicle, 'nav_bounty') * 0.1 + resonanceXp + heroPerks.xpMultiplierDelta) * 100,
  );
  const forgedCount = Object.values(chronicle.forgeRanks).filter((r) => r >= 2).length;
  const readyTroopUpgrades = GAME_DATA.units.filter((unit) => {
    const r = forgeRankOf(chronicle, unit.id);
    const maxR = Math.min(MAX_FORGE_RANK, unit.levels.length);
    if (r >= maxR) return false;
    const c = forgeUpgradeCost(chronicle, unit.id);
    return c !== null && chronicle.crowns >= c.crowns && chronicle.dust >= c.dust;
  }).length;
  const readyInvUpgrades = GAME_DATA.invocations.filter((inv) => {
    const r = forgeRankOf(chronicle, inv.id);
    const maxR = Math.min(MAX_FORGE_RANK, 1 + (inv.upgrades?.length ?? 0));
    if (r >= maxR) return false;
    const c = forgeUpgradeCost(chronicle, inv.id);
    return c !== null && chronicle.crowns >= c.crowns && chronicle.dust >= c.dust;
  }).length;

  return (
    <Modal
      title="War-Forge & Warden Talents"
      testid="warforge"
      kicker={`Fleet Power ${amount(fleetPower)} · Warden Lv. ${levelInfo.level} · ${heroDef?.name ?? 'Paragon'} R${heroSummary.rank}`}
      wide
      onClose={() => actions.closePanel()}
    >
      <div class="chronicle-currency-strip" data-testid="forge-currencies">
        <div class="currency-chip gold">
          <span class="currency-icon" aria-hidden="true">
            ☀
          </span>
          <span class="currency-meta">
            <small>Starfire Crowns</small>
            <strong data-testid="forge-crowns">{amount(chronicle.crowns)}</strong>
          </span>
        </div>
        <div class="currency-chip aether">
          <span class="currency-icon" aria-hidden="true">
            ✧
          </span>
          <span class="currency-meta">
            <small>Astral Dust</small>
            <strong data-testid="forge-dust">{amount(chronicle.dust)}</strong>
          </span>
        </div>
        <div class="currency-chip talent-chip">
          <span class="currency-icon" aria-hidden="true">
            ✦
          </span>
          <span class="currency-meta">
            <small>Talent Points</small>
            <strong data-testid="forge-talent-points">{availPoints} Available</strong>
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

      <div class="forge-build-summary" data-testid="forge-build-summary">
        <span class="build-stat-chip">
          <small>Start Starshards</small>
          <strong>{totalStarshards}</strong>
        </span>
        <span class="build-stat-chip">
          <small>Forged Arsenal</small>
          <strong>
            {forgedCount}/{GAME_DATA.units.length + GAME_DATA.invocations.length}
          </strong>
        </span>
        <span class="build-stat-chip">
          <small>Bonus Squads</small>
          <strong>+{totalBonusSquads}</strong>
        </span>
        <span class="build-stat-chip">
          <small>Extra Invocations</small>
          <strong>+{totalExtraInv}</strong>
        </span>
        <span class="build-stat-chip">
          <small>Crowns / XP Bonus</small>
          <strong>
            +{crownBonusPct}% / +{xpBonusPct}%
          </strong>
        </span>
        {activeResonances.length > 0 ? (
          <span class="build-stat-chip resonance">
            <small>Active Resonance</small>
            <strong>✦ {activeResonances.map((r) => r.name).join(', ')}</strong>
          </span>
        ) : null}
      </div>

      <div class="codex-tabs forge-tabs" role="tablist" aria-label="War-Forge sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'arsenal'}
          class={tab === 'arsenal' ? 'on' : undefined}
          onClick={() => setTab('arsenal')}
          data-testid="forge-tab-arsenal"
        >
          War-Forge Arsenal
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'talents'}
          class={tab === 'talents' ? 'on' : undefined}
          onClick={() => setTab('talents')}
          data-testid="forge-tab-talents"
        >
          Warden Talents
          {availPoints > 0 ? <span class="tab-pill-badge">{availPoints}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'relics'}
          class={tab === 'relics' ? 'on' : undefined}
          onClick={() => setTab('relics')}
          data-testid="forge-tab-relics"
        >
          Sky-Relics ({chronicle.equippedRelics.length}/{MAX_EQUIPPED_RELICS} Equipped ·{' '}
          {ownedRelicCount}/{EXPEDITION_RELICS.length})
        </button>
      </div>

      <div class="scroll forge-body">
        {tab === 'arsenal' ? (
          <div class="arsenal-pane">
            <div class="section-row-head">
              <div class="arsenal-filter-row" role="group" aria-label="Arsenal category">
                <button
                  type="button"
                  class={arsenalFilter === 'troops' ? 'on' : 'quiet'}
                  onClick={() => setArsenalFilter('troops')}
                  data-testid="forge-filter-troops"
                >
                  Troops ({GAME_DATA.units.length})
                  {readyTroopUpgrades > 0 ? (
                    <span class="tab-pill-badge">{readyTroopUpgrades}</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  class={arsenalFilter === 'invocations' ? 'on' : 'quiet'}
                  onClick={() => setArsenalFilter('invocations')}
                  data-testid="forge-filter-invocations"
                >
                  Invocations ({GAME_DATA.invocations.length})
                  {readyInvUpgrades > 0 ? (
                    <span class="tab-pill-badge">{readyInvUpgrades}</span>
                  ) : null}
                </button>
              </div>
              <span class="dim small" data-testid="forge-mastery-perks">
                Permanent War-Forge Ranks power up Campaign &amp; Solo sorties
                {heroPerks.unlockedPerks.length > 0
                  ? ` · ${heroDef?.name ?? 'Paragon'} R${heroSummary.rank}: ${heroPerks.unlockedPerks.map((p) => p.shortLabel).join(', ')}`
                  : ` · Reach ${heroDef?.name ?? 'Paragon'} Mastery R2 for passive perks`}
                .
              </span>
            </div>

            {arsenalFilter === 'troops' ? (
              <div class="forge-grid" data-testid="forge-troops-grid">
                {GAME_DATA.units.map((unit) => {
                  const rank = forgeRankOf(chronicle, unit.id);
                  const maxRank = Math.min(MAX_FORGE_RANK, unit.levels.length);
                  const cost = rank < maxRank ? forgeUpgradeCost(chronicle, unit.id) : null;
                  const canAfford =
                    cost !== null && chronicle.crowns >= cost.crowns && chronicle.dust >= cost.dust;
                  const currentStats = unitRankStats(unit, rank);
                  const nextStats = cost !== null ? unitRankStats(unit, cost.nextRank) : null;
                  const deltas = cost !== null ? unitDeltaChips(unit, rank, cost.nextRank) : [];
                  return (
                    <article
                      key={unit.id}
                      class={`forge-card${rank >= maxRank ? ' maxed' : canAfford ? ' affordable' : ''}`}
                      data-testid={`forge-card-${unit.id}`}
                    >
                      <div class="forge-card-head">
                        <Portrait id={unit.id} sign={signOf(unit)} />
                        <div class="forge-card-title">
                          <h3>{unit.name}</h3>
                          <p class="dim small">{unit.role}</p>
                          <RankStars rank={rank} max={maxRank} />
                        </div>
                      </div>
                      <p class="forge-stat-line small">
                        <strong>Rank {roman(rank)}:</strong> {currentStats}
                      </p>
                      {nextStats !== null && cost !== null ? (
                        <div class="forge-delta-block">
                          <p class="forge-next-line small">
                            Next (Rank {roman(cost.nextRank)}): {nextStats}
                          </p>
                          {deltas.length > 0 ? (
                            <div class="forge-delta-chips" data-testid={`forge-deltas-${unit.id}`}>
                              {deltas.map((chip) => (
                                <span key={chip} class="forge-delta-chip">
                                  {chip}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <p class="forge-max-line small">Masterwork Rank Achieved</p>
                      )}
                      <div class="forge-card-foot">
                        {cost !== null ? (
                          <button
                            type="button"
                            class={canAfford ? 'primary' : undefined}
                            disabled={!canAfford}
                            onClick={() => actions.upgradeForgeSubject?.(unit.id)}
                            data-testid={`forge-upgrade-${unit.id}`}
                          >
                            Forge Rank {roman(cost.nextRank)} ({amount(cost.crowns)} ☀
                            {cost.dust > 0 ? ` · ${cost.dust} ✧` : ''})
                          </button>
                        ) : (
                          <span class="forge-max-badge">MAXED ★</span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div class="forge-grid" data-testid="forge-invocations-grid">
                {GAME_DATA.invocations.map((inv) => {
                  const rank = forgeRankOf(chronicle, inv.id);
                  const maxRank = Math.min(MAX_FORGE_RANK, 1 + (inv.upgrades?.length ?? 0));
                  const cost = rank < maxRank ? forgeUpgradeCost(chronicle, inv.id) : null;
                  const canAfford =
                    cost !== null && chronicle.crowns >= cost.crowns && chronicle.dust >= cost.dust;
                  const currentStats = invocationRankStats(inv, rank);
                  const nextStats = cost !== null ? invocationRankStats(inv, cost.nextRank) : null;
                  const deltas =
                    cost !== null ? invocationDeltaChips(inv, rank, cost.nextRank) : [];
                  return (
                    <article
                      key={inv.id}
                      class={`forge-card${rank >= maxRank ? ' maxed' : canAfford ? ' affordable' : ''}`}
                      data-testid={`forge-card-${inv.id}`}
                    >
                      <div class="forge-card-head">
                        <Portrait id={inv.id} />
                        <div class="forge-card-title">
                          <h3>{inv.name}</h3>
                          <p class="dim small">Tier {roman(inv.unlockTier)} Invocation</p>
                          <RankStars rank={rank} max={maxRank} />
                        </div>
                      </div>
                      <p class="forge-stat-line small">
                        <strong>Rank {roman(rank)}:</strong> {currentStats}
                      </p>
                      {nextStats !== null && cost !== null ? (
                        <div class="forge-delta-block">
                          <p class="forge-next-line small">
                            Next (Rank {roman(cost.nextRank)}): {nextStats}
                          </p>
                          {deltas.length > 0 ? (
                            <div class="forge-delta-chips" data-testid={`forge-deltas-${inv.id}`}>
                              {deltas.map((chip) => (
                                <span key={chip} class="forge-delta-chip">
                                  {chip}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <p class="forge-max-line small">Masterwork Rank Achieved</p>
                      )}
                      <div class="forge-card-foot">
                        {cost !== null ? (
                          <button
                            type="button"
                            class={canAfford ? 'primary' : undefined}
                            disabled={!canAfford}
                            onClick={() => actions.upgradeForgeSubject?.(inv.id)}
                            data-testid={`forge-upgrade-${inv.id}`}
                          >
                            Forge Rank {roman(cost.nextRank)} ({amount(cost.crowns)} ☀
                            {cost.dust > 0 ? ` · ${cost.dust} ✧` : ''})
                          </button>
                        ) : (
                          <span class="forge-max-badge">MAXED ★</span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'talents' ? (
          <div class="talents-pane">
            <div class="section-row-head">
              <div>
                <h3>Warden Astrolabe Talent Tree</h3>
                <p class="dim small">
                  Earn +1 Talent Point &amp; +1 Gilded Vault Key on every Warden Level-Up.{' '}
                  <strong>{availPoints} points ready</strong> ({spentPoints} invested).
                </p>
              </div>
              <button
                type="button"
                class="quiet"
                disabled={spentPoints === 0}
                onClick={() => actions.resetTalents?.()}
                data-testid="talent-respec"
              >
                Free Respec ({spentPoints})
              </button>
            </div>

            <div class="talent-branches" data-testid="talent-tree">
              {BRANCHES.map((branch) => {
                const meta = BRANCH_META[branch];
                const nodes = WARDEN_TALENTS.filter((t) => t.branch === branch);
                const branchSpent = nodes.reduce((sum, n) => sum + talentRank(chronicle, n.id), 0);
                const branchMax = nodes.reduce((sum, n) => sum + n.maxRank, 0);
                return (
                  <section
                    key={branch}
                    class="talent-column"
                    style={{ '--branch-accent': meta.accent }}
                    aria-label={`${meta.title} talent branch`}
                  >
                    <header class="talent-col-head">
                      <div class="talent-col-head-row">
                        <h4>{meta.title}</h4>
                        <span
                          class={`talent-branch-pts tabular${branchSpent > 0 ? ' active' : ''}`}
                          data-testid={`talent-branch-pts-${branch}`}
                        >
                          {branchSpent}/{branchMax}
                        </span>
                      </div>
                      <small class="dim">{meta.subtitle}</small>
                    </header>
                    <div class="talent-nodes">
                      {nodes.map((node) => {
                        const rank = talentRank(chronicle, node.id);
                        const maxed = rank >= node.maxRank;
                        const eligible = canInvestTalent(chronicle, node.id);
                        const prereqNode =
                          node.requires !== undefined
                            ? WARDEN_TALENTS.find((t) => t.id === node.requires)
                            : undefined;
                        const prereqMet =
                          node.requires === undefined || talentRank(chronicle, node.requires) >= 1;
                        return (
                          <button
                            key={node.id}
                            type="button"
                            class={`talent-node tier-${node.tier}${rank > 0 ? ' invested' : ''}${maxed ? ' maxed' : ''}${eligible ? ' available' : ''}${!prereqMet ? ' locked' : ''}`}
                            disabled={!eligible}
                            onClick={() => actions.investTalent?.(node.id)}
                            data-testid={`talent-btn-${node.id}`}
                          >
                            <div class="talent-node-head">
                              <span class="talent-tier-tag">Tier {roman(node.tier)}</span>
                              <span
                                class="talent-pips"
                                aria-label={`Rank ${rank} of ${node.maxRank}`}
                              >
                                {rank}/{node.maxRank}
                              </span>
                            </div>
                            <strong class="talent-node-name">{node.name}</strong>
                            <span class="talent-node-effect small">{node.perRankLabel}</span>
                            {!prereqMet && prereqNode !== undefined ? (
                              <span class="talent-prereq-hint">🔒 Requires {prereqNode.name}</span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        ) : null}

        {tab === 'relics' ? (
          <div class="relics-pane">
            <section class="relic-loadout-bar" aria-label="Active Sky-Relic Loadout">
              <div class="section-row-head">
                <div>
                  <h3>
                    Active Sky-Relic Loadout ({chronicle.equippedRelics.length}/
                    {MAX_EQUIPPED_RELICS})
                  </h3>
                  <p class="dim small">
                    Equipped relics actively empower your troops, Paragons &amp; Boss damage in
                    every Campaign raid!
                  </p>
                </div>
              </div>
              <div class="relic-slots-row" data-testid="relic-slots">
                {[0, 1, 2].map((slotIdx) => {
                  const id = chronicle.equippedRelics[slotIdx];
                  const def = id !== undefined ? relicById(id) : undefined;
                  return (
                    <div
                      key={slotIdx}
                      class={`relic-slot${def !== undefined ? ` filled rarity-${def.rarity}` : ' empty'}`}
                      data-testid={`relic-slot-${slotIdx}`}
                    >
                      {def !== undefined ? (
                        <>
                          <div class="relic-slot-head">
                            <span class="relic-faction-crest" aria-hidden="true">
                              <Portrait id={def.faction} />
                            </span>
                            <span class={`rarity-tag rarity-${def.rarity}`}>{def.rarity}</span>
                          </div>
                          <strong>{def.name}</strong>
                          <small class="dim">{def.tagline}</small>
                          <button
                            type="button"
                            class="quiet relic-unequip-btn"
                            onClick={() => actions.toggleEquipRelic?.(def.id)}
                          >
                            Unequip
                          </button>
                        </>
                      ) : (
                        <span class="dim small">Empty Relic Socket {slotIdx + 1}</span>
                      )}
                    </div>
                  );
                })}
              </div>
              {activeResonances.length > 0 ? (
                <div class="resonance-strip" data-testid="relic-resonances">
                  {activeResonances.map((res) => (
                    <span key={res.faction} class="resonance-pill">
                      ✦ <strong>{res.name}:</strong> {res.summary}
                    </span>
                  ))}
                </div>
              ) : (
                <p class="dim small resonance-hint">
                  Tip: Equip 2 or 3 Sky-Relics from the same Sky-Faction to awaken a Faction
                  Resonance set bonus!
                </p>
              )}
              <div
                class="faction-presets-row"
                role="group"
                aria-label="Quick Faction Synergy Loadouts"
                data-testid="relic-faction-presets"
              >
                <span class="dim small faction-presets-label">Quick Synergy Presets:</span>
                {FACTION_PRESETS.map((preset) => {
                  const ownedInFaction = EXPEDITION_RELICS.filter(
                    (r) => r.faction === preset.id && (chronicle.ownedRelics[r.id] ?? 0) > 0,
                  ).length;
                  const canResonate = ownedInFaction >= 2;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      class={`faction-preset-btn${canResonate ? ' resonates' : ''}`}
                      style={{ '--preset-accent': preset.accent }}
                      disabled={ownedInFaction === 0}
                      onClick={() => actions.equipFactionLoadout?.(preset.id)}
                      data-testid={`preset-${preset.id}`}
                      title={`Auto-equip your strongest ${preset.label} Sky-Relics (${preset.role})`}
                    >
                      <span class="faction-preset-crest" aria-hidden="true">
                        <Portrait id={preset.id} />
                      </span>
                      <span class="faction-preset-copy">
                        <strong>{preset.label}</strong>
                        <small>
                          {ownedInFaction === 0
                            ? '0 owned'
                            : canResonate
                              ? `${ownedInFaction} owned · Resonance!`
                              : '1 owned'}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <div
              class="arsenal-filter-row relic-filter-row"
              role="group"
              aria-label="Filter Sky-Relics"
              data-testid="relic-filter-row"
            >
              {(
                [
                  { id: 'all', label: `All (${EXPEDITION_RELICS.length})` },
                  {
                    id: 'owned',
                    label: `Owned (${Object.values(chronicle.ownedRelics).filter((v) => v > 0).length})`,
                  },
                  ...FACTION_PRESETS.map((p) => ({ id: p.id, label: p.label })),
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  class={relicFilter === opt.id ? 'on' : 'quiet'}
                  onClick={() => setRelicFilter(opt.id)}
                  data-testid={`relic-filter-${opt.id}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div class="relic-catalog-grid" data-testid="relic-catalog">
              {EXPEDITION_RELICS.filter((relic) => {
                if (relicFilter === 'all') return true;
                if (relicFilter === 'owned') return (chronicle.ownedRelics[relic.id] ?? 0) > 0;
                return relic.faction === relicFilter;
              }).map((relic) => {
                const ownedStars = chronicle.ownedRelics[relic.id] ?? 0;
                const owned = ownedStars > 0;
                const equipped = chronicle.equippedRelics.includes(relic.id);
                const craftCost = relicCraftDustCost(chronicle, relic);
                const canCraft = !owned && chronicle.dust >= craftCost;
                return (
                  <article
                    key={relic.id}
                    class={`relic-card rarity-${relic.rarity}${owned ? ' owned' : ' unowned'}${equipped ? ' equipped' : ''}${canCraft ? ' craftable' : ''}`}
                    data-testid={`relic-card-${relic.id}`}
                  >
                    <div class="relic-card-head">
                      <span class={`rarity-tag rarity-${relic.rarity}`}>{relic.rarity}</span>
                      {owned ? (
                        <span class="relic-star-pill">★{ownedStars}</span>
                      ) : canCraft ? (
                        <span class="relic-craft-ready-pill">Craft Ready</span>
                      ) : (
                        <span class="dim small">Unowned</span>
                      )}
                    </div>
                    <div class="relic-card-identity">
                      <span class="relic-faction-crest" aria-hidden="true">
                        <Portrait id={relic.faction} />
                      </span>
                      <div class="relic-card-copy">
                        <h4>{relic.name}</h4>
                        <p class="relic-tagline small">{relic.tagline}</p>
                      </div>
                    </div>
                    <p class="dim small">{formatRelicModifierTags(relic.modifiers).join(' · ')}</p>
                    <div class="relic-card-foot">
                      {owned ? (
                        <button
                          type="button"
                          class={equipped ? 'quiet' : 'primary'}
                          onClick={() => actions.toggleEquipRelic?.(relic.id)}
                          data-testid={`relic-equip-${relic.id}`}
                        >
                          {equipped ? 'Equipped ✓' : 'Equip Relic'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          class={canCraft ? 'primary' : undefined}
                          disabled={!canCraft}
                          onClick={() => actions.craftRelic?.(relic.id)}
                          data-testid={`relic-craft-${relic.id}`}
                        >
                          Forge ({craftCost} ✧)
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div class="row">
        <button
          type="button"
          class="quiet"
          onClick={() => actions.openPanel('vault')}
          data-testid="forge-to-vault"
        >
          Open Astrolabe Vault
        </button>
        <button
          type="button"
          class="primary"
          onClick={() => actions.closePanel()}
          data-testid="close-panel"
        >
          Done
        </button>
      </div>
    </Modal>
  );
});
