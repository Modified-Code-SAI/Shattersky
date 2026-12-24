/**
 * War-Forge Arsenal, Warden Talents (3 branches), and Sky-Relics (3 slots).
 * Exports `WarForgeBody` for unified `ArmoryModal` and keeps standalone `WarForgeModal`.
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
import { CheckIcon, CrownSunIcon, DustSparkIcon, LockIcon, StarBadgeIcon } from './Icons.tsx';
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
  vanguard: { title: 'Vanguard', subtitle: 'Squads · Paragons · Bosses', accent: '#e87842' },
  artificer: { title: 'Artificer', subtitle: 'Forge · Invocations · Relics', accent: '#59c7ff' },
  navigator: { title: 'Navigator', subtitle: 'Bounties · Vault · Expeditions', accent: '#f4cd78' },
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
          <StarBadgeIcon filled={idx < rank} />
        </span>
      ))}
    </span>
  );
}

export function WarForgeBody({
  chronicle,
  mastery = emptyMasteryProgress(),
  selectedParagon = DEFAULT_PARAGON,
  actions,
  embedded = false,
}: {
  chronicle: WardenChronicle;
  mastery?: MasteryProgress;
  selectedParagon?: ParagonId;
  actions: UiActions;
  embedded?: boolean;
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
  const bonuses = campaignProgressionBonuses(chronicle);
  const totalStarshards = 10 + bonuses.bonusStarshards + heroPerks.bonusStarshards;
  const totalBonusSquads = bonuses.bonusSquads + heroPerks.bonusSquads;
  const totalExtraInv =
    bonuses.extraStarstrike +
    bonuses.extraMending +
    heroPerks.extraStarstrike +
    heroPerks.extraMending;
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
    <>
      {embedded ? null : (
        <div class="chronicle-currency-strip tnum" data-testid="forge-currencies">
          <div class="currency-chip gold">
            <span class="currency-icon" aria-hidden="true">
              <CrownSunIcon />
            </span>
            <span class="currency-meta">
              <small>Crowns</small>
              <strong data-testid="forge-crowns">{amount(chronicle.crowns)}</strong>
            </span>
          </div>
          <div class="currency-chip aether">
            <span class="currency-icon" aria-hidden="true">
              <DustSparkIcon />
            </span>
            <span class="currency-meta">
              <small>Dust</small>
              <strong data-testid="forge-dust">{amount(chronicle.dust)}</strong>
            </span>
          </div>
          <div class="currency-chip talent-chip">
            <span class="currency-icon" aria-hidden="true">
              <StarBadgeIcon />
            </span>
            <span class="currency-meta">
              <small>Talents</small>
              <strong data-testid="forge-talent-points">{availPoints} Available</strong>
            </span>
          </div>
          <div class="currency-chip xp-chip">
            <span class="currency-meta">
              <small>
                Lv.{levelInfo.level} ({levelInfo.currentLevelXp}/{levelInfo.nextLevelXp})
              </small>
              <div class="warden-xp-track">
                <Bar share={levelInfo.progress} />
              </div>
            </span>
          </div>
        </div>
      )}

      <div class="forge-build-summary tnum" data-testid="forge-build-summary">
        <span class="build-stat-chip">
          <small>Forged</small>
          <strong>
            {forgedCount}/{GAME_DATA.units.length + GAME_DATA.invocations.length}
          </strong>
        </span>
        <span class="build-stat-chip">
          <small>Shards</small>
          <strong>{totalStarshards}</strong>
        </span>
        <span class="build-stat-chip">
          <small>Squads</small>
          <strong>+{totalBonusSquads}</strong>
        </span>
        <span class="build-stat-chip">
          <small>Spells</small>
          <strong>+{totalExtraInv}</strong>
        </span>
        {embedded ? (
          <span class="build-stat-chip">
            <small>Talents</small>
            <strong data-testid="forge-talent-points">{availPoints} Available</strong>
          </span>
        ) : null}
        {activeResonances.length > 0 ? (
          <span class="build-stat-chip resonance">
            <small>Resonance</small>
            <strong>{activeResonances.map((r) => r.name).join(', ')}</strong>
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
          Arsenal
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'talents'}
          class={tab === 'talents' ? 'on' : undefined}
          onClick={() => setTab('talents')}
          data-testid="forge-tab-talents"
        >
          Talents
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
          Relics ({chronicle.equippedRelics.length}/{MAX_EQUIPPED_RELICS} · {ownedRelicCount}/
          {EXPEDITION_RELICS.length})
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
                Solo &amp; Campaign permanent ranks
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
                          <RankStars rank={rank} max={maxRank} />
                        </div>
                      </div>
                      <p class="forge-stat-line small tnum">{currentStats}</p>
                      {deltas.length > 0 ? (
                        <div class="forge-delta-chips" data-testid={`forge-deltas-${unit.id}`}>
                          {deltas.map((chip) => (
                            <span key={chip} class="forge-delta-chip stat-delta gain">
                              {chip} ▲
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div class="forge-card-foot">
                        {cost !== null ? (
                          <button
                            type="button"
                            class={canAfford ? 'primary' : undefined}
                            disabled={!canAfford}
                            onClick={() => actions.upgradeForgeSubject?.(unit.id)}
                            data-testid={`forge-upgrade-${unit.id}`}
                          >
                            R{roman(cost.nextRank)} · {amount(cost.crowns)} <CrownSunIcon />
                            {cost.dust > 0 ? (
                              <>
                                {' '}
                                {cost.dust} <DustSparkIcon />
                              </>
                            ) : null}
                          </button>
                        ) : (
                          <span class="forge-max-badge">MAX</span>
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
                          <RankStars rank={rank} max={maxRank} />
                        </div>
                      </div>
                      <p class="forge-stat-line small tnum">{currentStats}</p>
                      {deltas.length > 0 ? (
                        <div class="forge-delta-chips" data-testid={`forge-deltas-${inv.id}`}>
                          {deltas.map((chip) => (
                            <span key={chip} class="forge-delta-chip stat-delta gain">
                              {chip} ▲
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div class="forge-card-foot">
                        {cost !== null ? (
                          <button
                            type="button"
                            class={canAfford ? 'primary' : undefined}
                            disabled={!canAfford}
                            onClick={() => actions.upgradeForgeSubject?.(inv.id)}
                            data-testid={`forge-upgrade-${inv.id}`}
                          >
                            R{roman(cost.nextRank)} · {amount(cost.crowns)} <CrownSunIcon />
                            {cost.dust > 0 ? (
                              <>
                                {' '}
                                {cost.dust} <DustSparkIcon />
                              </>
                            ) : null}
                          </button>
                        ) : (
                          <span class="forge-max-badge">MAX</span>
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
              <span class="small tnum">
                <strong>{availPoints} Ready</strong> · {spentPoints} Spent
              </span>
              <button
                type="button"
                class="quiet"
                disabled={spentPoints === 0}
                onClick={() => actions.resetTalents?.()}
                data-testid="talent-respec"
              >
                Reset ({spentPoints})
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
                    aria-label={`${meta.title} talents`}
                  >
                    <header class="talent-col-head">
                      <div class="talent-col-head-row">
                        <h4>{meta.title}</h4>
                        <span
                          class={`talent-branch-pts tnum${branchSpent > 0 ? ' active' : ''}`}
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
                              <span class="talent-tier-tag">T{roman(node.tier)}</span>
                              <span
                                class="talent-pips tnum"
                                aria-label={`Rank ${rank} of ${node.maxRank}`}
                              >
                                {rank}/{node.maxRank}
                              </span>
                            </div>
                            <strong class="talent-node-name">{node.name}</strong>
                            <span class="talent-node-effect small">{node.perRankLabel}</span>
                            {!prereqMet && prereqNode !== undefined ? (
                              <span class="talent-prereq-hint">
                                <LockIcon /> {prereqNode.name}
                              </span>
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
            <section class="relic-loadout-bar" aria-label="Active Relics">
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
                          <button
                            type="button"
                            class="quiet relic-unequip-btn"
                            onClick={() => actions.toggleEquipRelic?.(def.id)}
                          >
                            Remove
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
                      <strong>{res.name}:</strong> {res.summary}
                    </span>
                  ))}
                </div>
              ) : null}
              <div
                class="faction-presets-row"
                role="group"
                aria-label="Faction Presets"
                data-testid="relic-faction-presets"
              >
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
                      title={`${preset.label} (${preset.role})`}
                    >
                      <span class="faction-preset-crest" aria-hidden="true">
                        <Portrait id={preset.id} />
                      </span>
                      <span class="faction-preset-copy">
                        <strong>{preset.label}</strong>
                        <small class="tnum">{ownedInFaction} owned</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <div
              class="arsenal-filter-row relic-filter-row"
              role="group"
              aria-label="Filter Relics"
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
                        <span class="relic-star-pill tnum">
                          <StarBadgeIcon /> {ownedStars}
                        </span>
                      ) : canCraft ? (
                        <span class="relic-craft-ready-pill">Craftable</span>
                      ) : (
                        <span class="dim small">Locked</span>
                      )}
                    </div>
                    <div class="relic-card-identity">
                      <span class="relic-faction-crest" aria-hidden="true">
                        <Portrait id={relic.faction} />
                      </span>
                      <div class="relic-card-copy">
                        <h4>{relic.name}</h4>
                        <p class="dim small">
                          {formatRelicModifierTags(relic.modifiers).join(' · ')}
                        </p>
                      </div>
                    </div>
                    <div class="relic-card-foot">
                      {owned ? (
                        <button
                          type="button"
                          class={equipped ? 'quiet' : 'primary'}
                          onClick={() => actions.toggleEquipRelic?.(relic.id)}
                          data-testid={`relic-equip-${relic.id}`}
                        >
                          {equipped ? (
                            <>
                              <CheckIcon /> Equipped
                            </>
                          ) : (
                            'Equip'
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          class={canCraft ? 'primary' : undefined}
                          disabled={!canCraft}
                          onClick={() => actions.craftRelic?.(relic.id)}
                          data-testid={`relic-craft-${relic.id}`}
                        >
                          Craft · {craftCost} <DustSparkIcon />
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
    </>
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
  const levelInfo = wardenLevelSummary(chronicle.xp);
  const heroSummary = masterySummaryFor(mastery, selectedParagon);
  const fleetPower = wardenPowerScore(chronicle, heroSummary.rank);
  return (
    <Modal
      title="War-Forge"
      testid="warforge"
      kicker={`Power ${amount(fleetPower)} · Lv.${levelInfo.level}`}
      wide
      onClose={() => actions.closePanel()}
    >
      <WarForgeBody
        chronicle={chronicle}
        mastery={mastery}
        selectedParagon={selectedParagon}
        actions={actions}
      />
      <div class="row">
        <button
          type="button"
          class="quiet"
          onClick={() => actions.openPanel('vault')}
          data-testid="forge-to-vault"
        >
          Vault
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
