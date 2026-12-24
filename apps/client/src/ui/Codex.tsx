/**
 * The Field Codex: an interactive encyclopedia of every Paragon hero, troop,
 * stronghold structure, and Invocation in Shattersky, drawn live from
 * `GAME_DATA` and `about.ts`, with live search and Ascension Tier filtering.
 */
import { memo } from 'preact/compat';
import { useState } from 'preact/hooks';
import {
  BOSS_TITANS,
  GAME_DATA,
  SKY_FACTIONS,
  bossTitanById,
  type AscensionTier,
  type BossTitanDef,
  type ParagonDef,
  type SkyFactionDef,
  type StructureCategory,
  type StructureDef,
  type UnitDef,
} from '@shattersky/data';
import { emptyCampaignProgress, type CampaignProgress } from '../game/campaign.ts';
import {
  MAX_FORGE_RANK,
  emptyChronicle,
  forgeRankOf,
  type WardenChronicle,
} from '../game/chronicle.ts';
import {
  PARAGON_MASTERY_PERKS,
  emptyMasteryProgress,
  masterySummaryFor,
  type MasteryProgress,
} from '../game/mastery.ts';
import { PARAGON_THEMES, isParagonId, type ParagonId } from '../game/paragons.ts';
import {
  CAMPAIGN_ACTS,
  LORE_CODICES,
  STORY_SCENES,
  STORY_SPEAKERS,
  isLoreUnlocked,
} from '../game/story.ts';
import { BIOMES } from '../render/biomes.ts';
import type { UiActions } from './actions.ts';
import { aboutParagon, aboutStructure, aboutUnit } from './about.ts';
import { telegraphBadgeInfo } from './BossBar.tsx';
import {
  INVOCATION_NOTES,
  WARDEN_NOTES,
  matchesCodexQuery,
  matchesCodexTier,
} from './codex-filter.ts';
import { invocationRankStats } from './forge-stats.ts';
import { roman } from './format.ts';
import { LockIcon, TrophyIcon } from './Icons.tsx';
import { Modal } from './Menus.tsx';
import { Portrait } from './Portrait.tsx';
import { signOf } from './signs.ts';

type CodexTab =
  'paragons' | 'troops' | 'structures' | 'invocations' | 'factions' | 'bosses' | 'saga';

const TABS: readonly { readonly id: CodexTab; readonly label: string }[] = [
  { id: 'paragons', label: 'Paragons' },
  { id: 'troops', label: 'Troops' },
  { id: 'structures', label: 'Structures' },
  { id: 'invocations', label: 'Invocations' },
  { id: 'factions', label: 'Sky-Factions' },
  { id: 'bosses', label: 'Boss Titans' },
  { id: 'saga', label: 'Saga & Lore' },
];

const TIER_CHOICES: readonly AscensionTier[] = [1, 2, 3, 4, 5];

const STRUCTURE_GROUPS: readonly {
  readonly id: StructureCategory;
  readonly label: string;
}[] = [
  { id: 'defense', label: 'Defenses' },
  { id: 'resource', label: 'Economy' },
  { id: 'army', label: 'Army & Utility' },
  { id: 'trap', label: 'Hidden Traps' },
  { id: 'wall', label: 'Walls & Gates' },
  { id: 'core', label: 'Core' },
];

function formatDps(damage: number, cooldownMs: number): string {
  if (damage <= 0 || cooldownMs <= 0) return '—';
  const dps = Math.round((damage * 1000) / cooldownMs);
  return `${dps} DPS`;
}

function tierBadge(tier: AscensionTier): string {
  return `Tier ${roman(tier)}`;
}

function costLine(cost: {
  readonly skystone?: number;
  readonly aether?: number;
  readonly starshards?: number;
}): string {
  const parts: string[] = [];
  if ((cost.skystone ?? 0) > 0) parts.push(`${cost.skystone} Skystone`);
  if ((cost.aether ?? 0) > 0) parts.push(`${cost.aether} Aether`);
  if ((cost.starshards ?? 0) > 0) parts.push(`${cost.starshards} Starshards`);
  return parts.length === 0 ? 'Free' : parts.join(' · ');
}

function EmptyCodex({ onReset }: { onReset: () => void }) {
  return (
    <div class="codex-empty" data-testid="codex-empty">
      <p>No entries match the current filter.</p>
      <button type="button" onClick={onReset} data-testid="codex-reset">
        Reset filters
      </button>
    </div>
  );
}

function ParagonsTab({
  selectedParagon,
  mastery,
  query,
  onReset,
  actions,
}: {
  selectedParagon: ParagonId;
  mastery: MasteryProgress;
  query: string;
  onReset: () => void;
  actions: UiActions;
}) {
  const items = GAME_DATA.paragons.filter((paragon: ParagonDef) => {
    const about = aboutParagon(paragon.id);
    return matchesCodexQuery(
      [
        paragon.name,
        paragon.title,
        paragon.archetype,
        about?.does,
        about?.use,
        ...paragon.powers.map((power) => power.name),
      ],
      query,
    );
  });
  if (items.length === 0) return <EmptyCodex onReset={onReset} />;
  return (
    <div class="codex-grid codex-paragons" data-testid="codex-paragons">
      {items.map((paragon: ParagonDef) => {
        const about = aboutParagon(paragon.id);
        const lv1 = paragon.levels[0];
        const chosen = paragon.id === selectedParagon;
        const theme = isParagonId(paragon.id) ? PARAGON_THEMES[paragon.id] : null;
        return (
          <article
            key={paragon.id}
            class={chosen ? 'codex-card paragon-entry active' : 'codex-card paragon-entry'}
            style={theme === null ? undefined : { '--paragon-accent': theme.accent }}
            data-testid={`codex-paragon-${paragon.id}`}
          >
            <div class="codex-head">
              <Portrait id={paragon.id} />
              <div class="codex-title">
                <h3>{paragon.name}</h3>
                <p class="codex-meta">
                  {paragon.title} · {paragon.archetype}
                </p>
                <p class="codex-stats">
                  {paragon.layer === 'air' ? 'Flying' : 'Ground'}
                  {lv1 === undefined
                    ? ''
                    : ` · ${lv1.hp} HP · ${formatDps(lv1.damage, paragon.attack.cooldownMs)}`}
                </p>
              </div>
              {isParagonId(paragon.id) ? (
                <button
                  type="button"
                  class={chosen ? 'on codex-pick' : 'codex-pick'}
                  aria-pressed={chosen}
                  onClick={() => actions.changeSetting('paragon', paragon.id as ParagonId)}
                  data-testid={`codex-select-${paragon.id}`}
                >
                  {chosen ? 'Active' : 'Select'}
                </button>
              ) : null}
            </div>
            {about === null ? null : (
              <div class="codex-copy">
                <p>{about.does}</p>
                <p class="dim small">{about.use}</p>
              </div>
            )}
            <ul class="codex-powers">
              {paragon.powers.map((power) => (
                <li key={power.id}>
                  <strong>{power.name}</strong>
                  <span class="dim small">
                    {tierBadge(power.unlockTier)} · {Math.round(power.cooldownMs / 1000)}s CD
                    {costLine(power.cost) === 'Free' ? '' : ` · ${costLine(power.cost)}`}
                  </span>
                </li>
              ))}
            </ul>
            {isParagonId(paragon.id)
              ? (() => {
                  const id = paragon.id;
                  const summary = masterySummaryFor(mastery, id);
                  const pct = Math.round(summary.progress * 100);
                  return (
                    <div class="mastery-box" data-testid={`codex-mastery-${id}`}>
                      <div class="mastery-head">
                        <strong>
                          Rank {summary.rank} · {summary.title}
                        </strong>
                        <span class="dim small">
                          {summary.nextRankXp === 0
                            ? `${summary.xp} XP (Max)`
                            : `${summary.currentRankXp} / ${summary.nextRankXp} XP`}
                        </span>
                      </div>
                      <div class="mastery-bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                      <div
                        class="mastery-perks-row"
                        aria-label={`${paragon.name} Campaign & Solo Mastery Perks`}
                        data-testid={`codex-perks-${id}`}
                      >
                        {PARAGON_MASTERY_PERKS.map((perk) => {
                          const unlocked = summary.rank >= perk.rank;
                          return (
                            <span
                              key={perk.rank}
                              class={`mastery-perk-pill${unlocked ? ' unlocked' : ''}`}
                              title={`Rank ${perk.rank}: ${perk.detail}`}
                            >
                              <strong>R{perk.rank}</strong> {perk.shortLabel}
                            </span>
                          );
                        })}
                      </div>
                      <div
                        class="skin-row"
                        role="group"
                        aria-label={`${paragon.name} 3D Crest Skins`}
                      >
                        {summary.skins.map((skin) => {
                          const unlocked = skin.unlocked;
                          const equipped = summary.equippedSkinId === skin.id;
                          return (
                            <button
                              key={skin.id}
                              type="button"
                              class={`skin-btn${equipped ? ' on' : ''}`}
                              disabled={!unlocked}
                              aria-pressed={equipped}
                              onClick={() => actions.equipParagonSkin(id, skin.id)}
                              data-testid={`skin-${id}-${skin.id}`}
                              title={
                                unlocked
                                  ? `${skin.name}: ${skin.flavor}`
                                  : `${skin.name} — Unlocks at Mastery Rank ${skin.unlockRank}`
                              }
                            >
                              <span
                                class="skin-swatch"
                                style={{ backgroundColor: skin.swatchHex }}
                                aria-hidden="true"
                              />
                              <span class="skin-label">
                                {skin.name}
                                {!unlocked ? ` (R${skin.unlockRank})` : ''}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              : null}
          </article>
        );
      })}
    </div>
  );
}

function TroopsTab({
  chronicle,
  query,
  tier,
  onReset,
}: {
  chronicle: WardenChronicle;
  query: string;
  tier: AscensionTier | null;
  onReset: () => void;
}) {
  const items = GAME_DATA.units.filter((unit: UnitDef) => {
    if (!matchesCodexTier(unit.unlockTier, tier)) return false;
    const about = aboutUnit(unit.id);
    return matchesCodexQuery(
      [
        unit.name,
        unit.role,
        unit.layer === 'air' ? 'flying air' : 'ground',
        about?.does,
        about?.weak,
      ],
      query,
    );
  });
  if (items.length === 0) return <EmptyCodex onReset={onReset} />;
  return (
    <div class="codex-grid codex-troops" data-testid="codex-troops">
      {items.map((unit: UnitDef) => {
        const about = aboutUnit(unit.id);
        const rank = forgeRankOf(chronicle, unit.id);
        const maxRank = Math.min(MAX_FORGE_RANK, unit.levels.length);
        const curLv = unit.levels[Math.min(rank - 1, unit.levels.length - 1)] ?? unit.levels[0];
        const lv1 = unit.levels[0];
        const sign = signOf(unit);
        const statLine =
          curLv === undefined
            ? ''
            : unit.attack !== undefined
              ? `${curLv.hp} HP · ${formatDps(curLv.damage, unit.attack.cooldownMs)}`
              : curLv.heal !== undefined
                ? `${curLv.hp} HP · Heals ${curLv.heal}`
                : `${curLv.hp} HP`;
        return (
          <article key={unit.id} class="codex-card" data-testid={`codex-unit-${unit.id}`}>
            <div class="codex-head">
              <Portrait id={unit.id} sign={sign} />
              <div class="codex-title">
                <h3>
                  {unit.name} <span class="codex-tier">{tierBadge(unit.unlockTier)}</span>{' '}
                  <span
                    class={`codex-forge-pill${rank >= maxRank ? ' maxed' : rank > 1 ? ' forged' : ''}`}
                    data-testid={`codex-forge-rank-${unit.id}`}
                  >
                    Forge R{rank}
                  </span>
                </h3>
                <p class="codex-meta">
                  {unit.role} · Squad of {unit.squadSize} ·{' '}
                  {unit.slot === 'siege' ? 'Siege slot' : `${unit.capacity} cap`}
                </p>
                <p class="codex-stats">
                  {statLine} · {unit.layer === 'air' ? 'Flying' : 'Ground'}
                  {lv1 === undefined ? '' : ` · ${costLine(lv1.cost)}`}
                </p>
              </div>
            </div>
            {about === null ? null : (
              <div class="codex-copy">
                <p>{about.does}</p>
                {about.weak === null ? null : (
                  <p class="codex-weak small">
                    <strong>Countered by:</strong> {about.weak}
                  </p>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function StructuresTab({
  query,
  tier,
  onReset,
}: {
  query: string;
  tier: AscensionTier | null;
  onReset: () => void;
}) {
  const groups = STRUCTURE_GROUPS.map((group) => ({
    group,
    items: GAME_DATA.structures.filter((structure: StructureDef) => {
      if (structure.category !== group.id) return false;
      if (!matchesCodexTier(structure.unlockTier, tier)) return false;
      const about = aboutStructure(structure.id);
      return matchesCodexQuery(
        [structure.name, group.label, structure.produces, structure.weapon?.hits, about?.does],
        query,
      );
    }),
  })).filter((entry) => entry.items.length > 0);

  if (groups.length === 0) return <EmptyCodex onReset={onReset} />;

  return (
    <div class="codex-sections" data-testid="codex-structures">
      {groups.map(({ group, items }) => (
        <section key={group.id} class="codex-group">
          <h3>{group.label}</h3>
          <div class="codex-grid codex-structures-grid">
            {items.map((structure: StructureDef) => {
              const about = aboutStructure(structure.id);
              const lv1 = structure.levels[0];
              const weaponStat =
                structure.weapon !== undefined && lv1?.damage !== undefined && lv1.damage > 0
                  ? ` · ${formatDps(lv1.damage, structure.weapon.cooldownMs)} (${structure.weapon.hits})`
                  : '';
              const prodStat =
                structure.produces !== undefined && (lv1?.producedPerMinute ?? 0) > 0
                  ? ` · +${lv1?.producedPerMinute}/m ${structure.produces}`
                  : '';
              return (
                <article
                  key={structure.id}
                  class="codex-card compact"
                  data-testid={`codex-structure-${structure.id}`}
                >
                  <div class="codex-head">
                    <Portrait id={structure.id} />
                    <div class="codex-title">
                      <h4>
                        {structure.name}{' '}
                        <span class="codex-tier">{tierBadge(structure.unlockTier)}</span>
                      </h4>
                      <p class="codex-stats">
                        {lv1 === undefined ? '' : `${lv1.hp} HP`}
                        {weaponStat}
                        {prodStat}
                        {lv1 === undefined ? '' : ` · ${costLine(lv1.cost)}`}
                      </p>
                    </div>
                  </div>
                  {about === null ? null : <p class="small">{about.does}</p>}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function InvocationsTab({
  chronicle,
  query,
  tier,
  onReset,
}: {
  chronicle: WardenChronicle;
  query: string;
  tier: AscensionTier | null;
  onReset: () => void;
}) {
  const invocations = GAME_DATA.invocations.filter(
    (inv) =>
      matchesCodexTier(inv.unlockTier, tier) &&
      matchesCodexQuery([inv.name, INVOCATION_NOTES[inv.id]], query),
  );
  const wardens =
    tier !== null
      ? []
      : GAME_DATA.wardenPowers.filter((power) =>
          matchesCodexQuery([power.name, WARDEN_NOTES[power.id]], query),
        );

  if (invocations.length === 0 && wardens.length === 0) return <EmptyCodex onReset={onReset} />;

  return (
    <div class="codex-sections" data-testid="codex-invocations">
      {invocations.length === 0 ? null : (
        <section class="codex-group">
          <h3>Raid Invocations</h3>
          <div class="codex-grid codex-structures-grid">
            {invocations.map((inv) => {
              const rank = forgeRankOf(chronicle, inv.id);
              const maxRank = Math.min(MAX_FORGE_RANK, 1 + (inv.upgrades?.length ?? 0));
              const scaledStats = invocationRankStats(inv, rank);
              return (
                <article
                  key={inv.id}
                  class="codex-card compact"
                  data-testid={`codex-invocation-${inv.id}`}
                >
                  <div class="codex-head">
                    <Portrait id={inv.id} />
                    <div class="codex-title">
                      <h4>
                        {inv.name} <span class="codex-tier">{tierBadge(inv.unlockTier)}</span>{' '}
                        <span
                          class={`codex-forge-pill${rank >= maxRank ? ' maxed' : rank > 1 ? ' forged' : ''}`}
                          data-testid={`codex-forge-rank-${inv.id}`}
                        >
                          Forge R{rank}
                        </span>
                      </h4>
                      <p class="codex-stats">
                        {scaledStats} · {costLine(inv.cost)} · {Math.round(inv.prepareMs / 1000)}s
                        prep
                      </p>
                    </div>
                  </div>
                  <p class="small">
                    {INVOCATION_NOTES[inv.id] ?? 'Cast from your skyship during an active raid.'}
                  </p>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {wardens.length === 0 ? null : (
        <section class="codex-group">
          <h3>Warden Defense Powers</h3>
          <div class="codex-grid codex-structures-grid">
            {wardens.map((power) => (
              <article
                key={power.id}
                class="codex-card compact"
                data-testid={`codex-warden-${power.id}`}
              >
                <div class="codex-head">
                  <Portrait id={power.id} />
                  <div class="codex-title">
                    <h4>{power.name}</h4>
                    <p class="codex-stats">
                      {costLine(power.cost)} · {Math.round(power.cooldownMs / 1000)}s cooldown
                      {power.durationMs === undefined
                        ? ''
                        : ` · ${Math.round(power.durationMs / 1000)}s`}
                    </p>
                  </div>
                </div>
                <p class="small">
                  {WARDEN_NOTES[power.id] ?? 'Used while defending your island from a raid.'}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const BIOME_NAMES: Readonly<Record<string, string>> = {
  highmeadow: 'Highmeadow',
  suncrest: 'Suncrest',
  frostspire: 'Frostspire',
  stormpeak: 'Stormpeak',
};

const TOPOLOGY_NAMES: Readonly<Record<string, string>> = {
  plateau: 'Plateau',
  twinBridge: 'Twin-Bridge',
  craterRim: 'Crater Rim',
  terracedOverlook: 'Terraced Overlook',
};

function FactionsTab({ query, onReset }: { query: string; onReset: () => void }) {
  const items = SKY_FACTIONS.filter((faction: SkyFactionDef) =>
    matchesCodexQuery(
      [
        faction.name,
        faction.biome,
        faction.motto,
        faction.hazardName,
        faction.hazardSummary,
        faction.landmarkNote,
        faction.codexLore,
      ],
      query,
    ),
  );
  if (items.length === 0) return <EmptyCodex onReset={onReset} />;
  return (
    <div class="codex-grid codex-factions" data-testid="codex-factions">
      {items.map((faction: SkyFactionDef) => {
        const patron = GAME_DATA.paragons.find((p) => p.id === faction.patronParagon);
        const guardian = bossTitanById(faction.bossTitanId);
        return (
          <article
            key={faction.id}
            class="codex-card faction-entry"
            style={{ '--faction-accent': faction.heraldryHex }}
            data-testid={`codex-faction-${faction.id}`}
          >
            <div class="codex-head">
              <Portrait id={faction.id} />
              <div class="codex-title">
                <h3>
                  {faction.name}{' '}
                  <span class="codex-tier">{BIOME_NAMES[faction.biome] ?? faction.biome}</span>
                </h3>
                <p class="codex-meta faction-motto">“{faction.motto}”</p>
                <p class="codex-stats">
                  Patron: {patron?.name ?? faction.patronParagon} · Titan: {guardian.name}
                </p>
              </div>
            </div>
            <div class="codex-copy">
              <p>{faction.codexLore}</p>
              <p class="small faction-hazard">
                <strong>Biome Hazard — {faction.hazardName}:</strong> {faction.hazardSummary}
              </p>
              <p class="dim small">
                <strong>Landmarks:</strong> {faction.landmarkNote}
              </p>
            </div>
          </article>
        );
      })}
    </div>
  );
}

const BOSS_MISSION_MAP: Readonly<
  Record<string, { readonly missionId: string; readonly actLabel: string }>
> = {
  verdantWarden: { missionId: 'hm-3', actLabel: 'Act I Boss' },
  solarWyrm: { missionId: 'sc-3', actLabel: 'Act II Boss' },
  glacialSovereign: { missionId: 'fs-3', actLabel: 'Act III Boss' },
  tempestLeviathan: { missionId: 'sp-3', actLabel: 'Act IV Boss' },
};

function BossesTab({
  campaign,
  query,
  onReset,
  actions,
}: {
  campaign: CampaignProgress;
  query: string;
  onReset: () => void;
  actions: UiActions;
}) {
  const items = BOSS_TITANS.filter((boss: BossTitanDef) =>
    matchesCodexQuery(
      [
        boss.name,
        boss.title,
        boss.biome,
        boss.recommendedTopology,
        boss.lore,
        ...boss.phaseAttacks.map((attack) => attack.name),
      ],
      query,
    ),
  );
  if (items.length === 0) return <EmptyCodex onReset={onReset} />;
  return (
    <div class="codex-grid codex-bosses" data-testid="codex-bosses">
      {items.map((boss: BossTitanDef) => {
        const weakPct = Math.round((boss.weakPointBonusPermille - 1000) / 10);
        const p2 = Math.round(boss.phase2ThresholdPermille / 10);
        const p3 = Math.round(boss.phase3ThresholdPermille / 10);
        const meta = BOSS_MISSION_MAP[boss.id];
        const stars = meta !== undefined ? (campaign.stars[meta.missionId] ?? 0) : 0;
        const vanquished = stars > 0;
        return (
          <article
            key={boss.id}
            class={`codex-card boss-entry${vanquished ? ' vanquished' : ''}`}
            style={{ '--boss-accent': boss.accentHex }}
            data-testid={`codex-boss-${boss.id}`}
          >
            <div class="codex-head">
              <Portrait id={boss.id} />
              <div class="codex-title">
                <h3>
                  {boss.name}{' '}
                  <span class="codex-tier">{BIOME_NAMES[boss.biome] ?? boss.biome}</span>{' '}
                  <span class={`boss-status-pill${vanquished ? ' vanquished' : ''}`}>
                    {vanquished ? `Vanquished ${'★'.repeat(stars)}` : (meta?.actLabel ?? 'Boss')}
                  </span>
                </h3>
                <p class="codex-meta">
                  {boss.title} ·{' '}
                  {TOPOLOGY_NAMES[boss.recommendedTopology] ?? boss.recommendedTopology}
                </p>
                <p class="codex-stats">
                  {boss.baseHp} Base HP · Phases at {p2}% / {p3}% · +{weakPct}% Weak-Point Bonus
                </p>
              </div>
            </div>
            <div class="codex-copy">
              <p>{boss.lore}</p>
            </div>
            <ul class="codex-powers">
              {boss.phaseAttacks.map((attack, idx) => {
                const info = telegraphBadgeInfo(attack.kind);
                return (
                  <li key={`${boss.id}-${idx}`}>
                    <strong>
                      Phase {roman(idx + 1)} · {info.shape} {attack.name}
                    </strong>
                    <span class="dim small">
                      {attack.damage} dmg · {(attack.windupMs / 1000).toFixed(1)}s telegraph ·{' '}
                      {(attack.weakPointMs / 1000).toFixed(1)}s punish
                    </span>
                  </li>
                );
              })}
            </ul>
            <div class="boss-codex-foot">
              <button
                type="button"
                class="quiet"
                onClick={() => actions.openPanel('campaign')}
                data-testid={`codex-boss-campaign-${boss.id}`}
              >
                {vanquished ? 'Replay in Sky-Conquest →' : 'Challenge in Sky-Conquest →'}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function SagaLoreTab({
  campaign,
  chronicle,
  query,
  onReset,
  actions,
}: {
  campaign: CampaignProgress;
  chronicle: WardenChronicle;
  query: string;
  onReset: () => void;
  actions: UiActions;
}) {
  const loreItems = LORE_CODICES.filter((entry) =>
    matchesCodexQuery([entry.title, entry.subtitle, entry.body, entry.unlockHint], query),
  );
  const scenes = STORY_SCENES.filter((scene) =>
    matchesCodexQuery(
      [
        scene.title,
        scene.kicker,
        ...scene.lines.map((l) => `${STORY_SPEAKERS[l.speaker].name} ${l.text}`),
      ],
      query,
    ),
  );
  if (loreItems.length === 0 && scenes.length === 0) return <EmptyCodex onReset={onReset} />;

  const unlockedLoreCount = LORE_CODICES.filter((e) => isLoreUnlocked(e, campaign.stars)).length;
  const trophyMonuments = [
    { id: 'hm-3', title: 'Act I · Emerald Spire of Highmeadow' },
    { id: 'sc-3', title: 'Act II · Solar Armillary of Suncrest' },
    { id: 'fs-3', title: 'Act III · Glacial Prism of Frostspire' },
    { id: 'sp-3', title: 'Act IV · Shattered Crown Reliquary' },
  ] as const;

  return (
    <div class="codex-sections codex-saga" data-testid="codex-saga">
      <section class="codex-group">
        <h3>
          Sky-Archipelago Lore Archive ({unlockedLoreCount} / {LORE_CODICES.length} Unlocked)
        </h3>
        <div class="codex-grid codex-lore-grid">
          {loreItems.map((entry) => {
            const unlocked = isLoreUnlocked(entry, campaign.stars);
            const biome = BIOMES[entry.biome];
            return (
              <article
                key={entry.id}
                class={`codex-card lore-card${unlocked ? ' unlocked' : ' locked'}`}
                style={{ '--biome-accent': biome.accentHex }}
                data-testid={`codex-lore-${entry.id}`}
              >
                <div class="lore-card-head">
                  <span class="lore-biome-pill">
                    Act {roman(entry.act)} · {biome.shortName}
                  </span>
                  <span class="dim small">{entry.subtitle}</span>
                </div>
                <h4>{unlocked ? entry.title : 'Sealed Astrolabe Scroll'}</h4>
                {unlocked ? (
                  <p class="small lore-body">{entry.body}</p>
                ) : (
                  <p class="dim small lore-locked-hint">
                    <LockIcon /> {entry.unlockHint}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section class="codex-group">
        <h3>Story Cutscene Theater ({scenes.length} Scenes)</h3>
        <div class="saga-theater-grid" data-testid="codex-theater">
          {scenes.map((scene) => {
            const act = CAMPAIGN_ACTS.find((a) => a.act === scene.act);
            const seen = chronicle.seenScenes.includes(scene.id);
            const leadSpeaker = STORY_SPEAKERS[scene.lines[0]?.speaker ?? 'narrator'];
            return (
              <div key={scene.id} class="theater-card" data-testid={`theater-scene-${scene.id}`}>
                <div class="theater-copy">
                  <span class="dim small">
                    {act?.roman ?? `Act ${roman(scene.act)}`} · {scene.kicker}
                    {seen ? ' · Viewed ✓' : ''}
                  </span>
                  <strong>{scene.title}</strong>
                  <small class="dim">
                    {leadSpeaker.name} · {scene.lines.length} dialogue beats
                  </small>
                </div>
                <button
                  type="button"
                  class="quiet theater-watch-btn"
                  onClick={() => {
                    actions.closePanel();
                    actions.replayStoryScene?.(scene.id);
                  }}
                  data-testid={`codex-watch-${scene.id}`}
                >
                  Watch Scene ▶
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section class="codex-group">
        <h3>Home Citadel 3D Boss Trophy Monuments</h3>
        <div class="trophy-monument-grid">
          {trophyMonuments.map((spec) => {
            const erected = (campaign.stars[spec.id] ?? 0) > 0;
            return (
              <div
                key={spec.id}
                class={`monument-status-card${erected ? ' erected' : ''}`}
                data-testid={`codex-monument-${spec.id}`}
              >
                <span class="monument-status-icon" aria-hidden="true">
                  {erected ? <TrophyIcon /> : '◇'}
                </span>
                <div>
                  <strong>{spec.title}</strong>
                  <p class="dim small">
                    {erected
                      ? 'Erected on your 3D Home Citadel terrace!'
                      : 'Conquer this Act Boss Fortress to raise this monument.'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export const CodexPanel = memo(function CodexPanel({
  selectedParagon,
  mastery = emptyMasteryProgress(),
  campaign = emptyCampaignProgress(),
  chronicle = emptyChronicle(),
  actions,
}: {
  selectedParagon: ParagonId;
  mastery?: MasteryProgress;
  campaign?: CampaignProgress;
  chronicle?: WardenChronicle;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<CodexTab>('paragons');
  const [query, setQuery] = useState('');
  const [tier, setTier] = useState<AscensionTier | null>(null);

  const resetFilters = (): void => {
    setQuery('');
    setTier(null);
  };

  const showTierFilter = tab === 'troops' || tab === 'structures' || tab === 'invocations';

  return (
    <Modal
      title="Field Codex"
      testid="codex"
      kicker="Shattersky Reference"
      wide
      onClose={() => actions.closePanel()}
    >
      <div class="codex-tabs" role="tablist" aria-label="Codex sections">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            class={tab === entry.id ? 'on' : ''}
            onClick={() => setTab(entry.id)}
            data-testid={`codex-tab-${entry.id}`}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div class="codex-toolbar">
        <input
          type="search"
          class="codex-search"
          value={query}
          onInput={(event) => setQuery(event.currentTarget.value)}
          placeholder="Search name, faction, boss, or ability…"
          aria-label="Search Field Codex"
          data-testid="codex-search"
        />
        {!showTierFilter ? null : (
          <div class="codex-tiers" role="group" aria-label="Filter by Ascension tier">
            <button
              type="button"
              class={tier === null ? 'on' : ''}
              aria-pressed={tier === null}
              onClick={() => setTier(null)}
              data-testid="codex-tier-all"
            >
              All
            </button>
            {TIER_CHOICES.map((value) => (
              <button
                key={value}
                type="button"
                class={tier === value ? 'on' : ''}
                aria-pressed={tier === value}
                onClick={() => setTier(tier === value ? null : value)}
                data-testid={`codex-tier-${value}`}
              >
                {roman(value)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div class="scroll codex-body">
        {tab === 'paragons' ? (
          <ParagonsTab
            selectedParagon={selectedParagon}
            mastery={mastery}
            query={query}
            onReset={resetFilters}
            actions={actions}
          />
        ) : tab === 'troops' ? (
          <TroopsTab chronicle={chronicle} query={query} tier={tier} onReset={resetFilters} />
        ) : tab === 'structures' ? (
          <StructuresTab query={query} tier={tier} onReset={resetFilters} />
        ) : tab === 'invocations' ? (
          <InvocationsTab chronicle={chronicle} query={query} tier={tier} onReset={resetFilters} />
        ) : tab === 'factions' ? (
          <FactionsTab query={query} onReset={resetFilters} />
        ) : tab === 'bosses' ? (
          <BossesTab campaign={campaign} query={query} onReset={resetFilters} actions={actions} />
        ) : (
          <SagaLoreTab
            campaign={campaign}
            chronicle={chronicle}
            query={query}
            onReset={resetFilters}
            actions={actions}
          />
        )}
      </div>
      <div class="row">
        <button
          type="button"
          class="quiet"
          onClick={() => actions.openPanel('warforge')}
          data-testid="codex-to-forge"
        >
          Open War-Forge →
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
