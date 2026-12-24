/**
 * Shattersky 2.0: Roguelite Sky-Expedition HUD strip and gilded 3-Card Relic Draft overlay.
 *
 * - Top-left compact Stage & Relic strip (`data-testid="expedition-hud"`) displaying
 *   Stage X/5, Biome/Topology badge, and active Relic chips.
 * - Gilded 3-Card Relic Draft Overlay (`data-testid="expedition-relic-draft"`) shown
 *   whenever `expedition.pendingChoices.length > 0`, allowing the player to click a
 *   relic (`data-testid="relic-choice-<id>"`) to invoke `actions.draftRelic?.(id)`.
 */
import {
  relicById,
  type ExpeditionRelicDef,
  type ExpeditionRelicModifiers,
} from '@shattersky/data';
import type { ExpeditionStateView } from '@shattersky/protocol';
import { memo } from 'preact/compat';
import { factionResonances } from '../game/chronicle.ts';
import type { UiActions } from './actions.ts';
import { BrassCrest, CornerFiligree } from './Filigree.tsx';
import { roman } from './format.ts';
import type { ExpeditionHudModel } from './model.ts';
import { Portrait } from './Portrait.tsx';

const BIOME_LABELS: Readonly<Record<string, string>> = {
  highmeadow: 'Highmeadow',
  suncrest: 'Suncrest',
  frostspire: 'Frostspire',
  stormpeak: 'Stormpeak',
};

const TOPOLOGY_LABELS: Readonly<Record<string, string>> = {
  plateau: 'Plateau',
  twinBridge: 'Twin-Bridge',
  craterRim: 'Crater Rim',
  terracedOverlook: 'Terraced Overlook',
};

const FACTION_LABELS: Readonly<Record<ExpeditionRelicDef['faction'], string>> = {
  hearthguard: 'Hearthguard',
  foundry: 'Suncrest Foundry',
  observatory: 'Frostspire Observatory',
  corsairs: 'Stormpeak Corsairs',
};

const STAGE_DEFAULTS: readonly {
  readonly biome: string;
  readonly topology: string;
  readonly boss: string;
}[] = [
  { biome: 'highmeadow', topology: 'twinBridge', boss: 'Sylvaron' },
  { biome: 'suncrest', topology: 'craterRim', boss: 'Ignis-Vael' },
  { biome: 'frostspire', topology: 'terracedOverlook', boss: 'Borealis Rex' },
  { biome: 'stormpeak', topology: 'twinBridge', boss: 'Valkyra-Thane' },
  { biome: 'stormpeak', topology: 'terracedOverlook', boss: 'Apex Fortress' },
];

export interface ExpeditionStageDisplay {
  readonly stageLabel: string;
  readonly biomeLabel: string;
  readonly topologyLabel: string;
  readonly bossLabel: string;
  readonly isEndless: boolean;
}

/** Resolves human-readable Stage, Biome, and Topology labels for Standard (1..5) and Endless (6+) stages. */
export function expeditionStageMeta(
  stage: number,
  maxStages = 5,
  biome?: string,
  topology?: string,
): ExpeditionStageDisplay {
  const safeStage = Math.max(1, Math.trunc(stage));
  const isEndless = safeStage > maxStages;
  const clamped = Math.max(1, Math.min(STAGE_DEFAULTS.length, safeStage));
  const fallback = STAGE_DEFAULTS[clamped - 1] ?? STAGE_DEFAULTS[0]!;
  const biomeKey = biome ?? fallback.biome;
  const topoKey = topology ?? fallback.topology;
  return {
    stageLabel: isEndless ? `Endless ${roman(safeStage)}` : `Stage ${safeStage}/${maxStages}`,
    biomeLabel: BIOME_LABELS[biomeKey] ?? biomeKey,
    topologyLabel: TOPOLOGY_LABELS[topoKey] ?? topoKey,
    bossLabel: fallback.boss,
    isEndless,
  };
}

function pctTag(permille: number, suffix: string): string {
  const pct = Math.round(permille / 10);
  return `${pct > 0 ? '+' : ''}${pct}% ${suffix}`;
}

/** Formats deterministic permille & integer relic modifiers into concise HUD stat tags. */
export function formatRelicModifierTags(modifiers: ExpeditionRelicModifiers): string[] {
  const tags: string[] = [];
  if (modifiers.raiderHpPermille) tags.push(pctTag(modifiers.raiderHpPermille, 'Squad HP'));
  if (modifiers.raiderDamagePermille) {
    tags.push(pctTag(modifiers.raiderDamagePermille, 'Raider DMG'));
  }
  if (modifiers.raiderSpeedPermille) tags.push(pctTag(modifiers.raiderSpeedPermille, 'Speed'));
  if (modifiers.knockbackPermille) tags.push(pctTag(modifiers.knockbackPermille, 'Knockback'));
  if (modifiers.paragonCooldownPermille) {
    tags.push(pctTag(modifiers.paragonCooldownPermille, 'Paragon CD'));
  }
  if (modifiers.comboDamagePermille) tags.push(pctTag(modifiers.comboDamagePermille, 'Combo DMG'));
  if (modifiers.bossDamagePermille) tags.push(pctTag(modifiers.bossDamagePermille, 'Boss DMG'));
  if (modifiers.weakPointBonusPermille) {
    tags.push(pctTag(modifiers.weakPointBonusPermille, 'Weak Point'));
  }
  if (modifiers.perfectWardRefundPermille) {
    tags.push(pctTag(modifiers.perfectWardRefundPermille, 'Ward Refund'));
  }
  if (modifiers.bonusSquadCount) {
    tags.push(
      `+${modifiers.bonusSquadCount} ${modifiers.bonusSquadCount === 1 ? 'Squad' : 'Squads'}`,
    );
  }
  if (modifiers.bonusInvocationCharges) {
    tags.push(
      `+${modifiers.bonusInvocationCharges} ${modifiers.bonusInvocationCharges === 1 ? 'Invocation' : 'Invocations'}`,
    );
  }
  if (modifiers.rallyDurationBonusMs) {
    tags.push(`+${Math.round(modifiers.rallyDurationBonusMs / 1000)}s Rally Flare`);
  }
  return tags;
}

/** Looks up valid `ExpeditionRelicDef` entries for a list of relic IDs. */
export function resolveRelicList(ids: readonly string[]): ExpeditionRelicDef[] {
  const list: ExpeditionRelicDef[] = [];
  for (const id of ids) {
    const relic = relicById(id);
    if (relic !== undefined) list.push(relic);
  }
  return list;
}

export const ExpeditionHud = memo(function ExpeditionHud({
  expedition,
  actions,
}: {
  expedition: ExpeditionHudModel | ExpeditionStateView | null | undefined;
  actions: UiActions;
}) {
  if (expedition === null || expedition === undefined) return null;

  const hud = expedition as ExpeditionHudModel;
  const meta = expeditionStageMeta(hud.stage, hud.maxStages, hud.biome, hud.topology);
  const activeRelics = resolveRelicList(hud.activeRelics);
  const activeResonances = factionResonances(hud.activeRelics);
  const choices = resolveRelicList(hud.pendingChoices);
  const canAscendEndless =
    hud.stageCleared === true &&
    hud.stage >= hud.maxStages &&
    choices.length === 0 &&
    actions.ascendEndlessExpedition !== undefined;

  return (
    <>
      <aside
        class="panel expedition-hud"
        aria-label="Sky-Expedition run status"
        data-testid="expedition-hud"
      >
        <div class="expedition-hud-head">
          <span
            class={`expedition-stage-pill${meta.isEndless ? ' endless' : ''}`}
            data-testid="expedition-stage"
          >
            {meta.stageLabel}
          </span>
          {hud.coop === true ? (
            <span class="expedition-coop-pill" data-testid="expedition-coop">
              2P Co-op
            </span>
          ) : null}
          <span class="expedition-location" data-testid="expedition-location">
            {meta.biomeLabel} · {meta.topologyLabel}
          </span>
        </div>
        {activeRelics.length > 0 ? (
          <ul
            class="expedition-relic-chips"
            aria-label="Active Expedition Relics"
            data-testid="expedition-active-relics"
          >
            {activeRelics.map((relic) => (
              <li
                key={relic.id}
                class={`relic-chip rarity-${relic.rarity}`}
                title={`${relic.name} (${relic.rarity}): ${relic.tagline}`}
                data-testid={`active-relic-${relic.id}`}
              >
                <span class="relic-chip-dot" aria-hidden="true" />
                <span>{relic.name}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {activeResonances.length > 0 ? (
          <div class="expedition-resonances" data-testid="expedition-resonances">
            {activeResonances.map((res) => (
              <span key={res.faction} class="expedition-res-chip" title={res.summary}>
                ✦ {res.name}
              </span>
            ))}
          </div>
        ) : null}
        {canAscendEndless ? (
          <button
            type="button"
            class="primary expedition-endless-btn"
            onClick={() => actions.ascendEndlessExpedition?.()}
            data-testid="expedition-ascend-endless"
          >
            Ascend Endless (Stage {hud.stage + 1}) →
          </button>
        ) : null}
      </aside>

      {choices.length > 0 ? (
        <div class="veil expedition-draft-veil">
          <section
            class="panel modal wide expedition-relic-draft"
            role="dialog"
            aria-modal="true"
            aria-label="Draft a Sky-Expedition Relic"
            data-testid="expedition-relic-draft"
          >
            <CornerFiligree variant="ceremony" />
            <span class="modal-kicker">
              {meta.isEndless
                ? `Endless Stage ${roman(hud.stage)} Cleared · Astrolabe Relic Vault`
                : `Stage ${roman(hud.stage)} Cleared · Astrolabe Relic Vault`}
            </span>
            <h2>Draft a Sky-Relic</h2>
            <BrassCrest className="expedition-draft-crest" />
            <p class="dim small expedition-draft-sub">
              {hud.stage >= hud.maxStages
                ? `Choose one gilded relic to empower your sky-fleet for Endless Stage ${roman(hud.stage + 1)}.`
                : `Choose one gilded relic to empower your sky-fleet for Stage ${hud.stage + 1} of ${hud.maxStages}.`}
            </p>
            <div class="expedition-draft-summary" data-testid="expedition-draft-summary">
              <span class="draft-summary-pill">
                {activeRelics.length} {activeRelics.length === 1 ? 'Relic' : 'Relics'} Active
              </span>
              {activeResonances.length > 0 ? (
                activeResonances.map((res) => (
                  <span key={res.faction} class="draft-summary-pill resonance">
                    ✦ {res.name} ({res.tier}pc)
                  </span>
                ))
              ) : (
                <span class="dim small">
                  Pair 2+ Relics from one Sky-Faction to awaken Resonance
                </span>
              )}
            </div>
            <div class="relic-draft-grid" role="group" aria-label="Relic draft choices">
              {choices.map((relic) => {
                const tags = formatRelicModifierTags(relic.modifiers);
                const projected = factionResonances([...hud.activeRelics, relic.id]);
                const awakened = projected.find((next) => {
                  const prev = activeResonances.find((cur) => cur.faction === next.faction);
                  return prev === undefined || next.tier > prev.tier;
                });
                return (
                  <button
                    key={relic.id}
                    type="button"
                    class={`relic-card rarity-${relic.rarity}${awakened !== undefined ? ' awakens-resonance' : ''}`}
                    onClick={() => actions.draftRelic?.(relic.id)}
                    data-testid={`relic-choice-${relic.id}`}
                  >
                    <span class="relic-card-top">
                      <span class={`relic-rarity-badge rarity-${relic.rarity}`}>
                        {relic.rarity}
                      </span>
                      <span class="relic-faction-tag">{FACTION_LABELS[relic.faction]}</span>
                    </span>
                    <span class="relic-draft-identity">
                      <span class="relic-faction-crest" aria-hidden="true">
                        <Portrait id={relic.faction} />
                      </span>
                      <strong class="relic-card-name">{relic.name}</strong>
                    </span>
                    <span class="relic-card-tagline">{relic.tagline}</span>
                    {tags.length > 0 ? (
                      <span class="relic-card-tags">
                        {tags.map((tag) => (
                          <span key={tag} class="relic-mod-tag">
                            {tag}
                          </span>
                        ))}
                      </span>
                    ) : null}
                    {awakened !== undefined ? (
                      <span
                        class="relic-draft-resonance"
                        data-testid={`draft-resonance-${relic.id}`}
                      >
                        ✦ Awakens {awakened.name} ({awakened.tier}pc): {awakened.summary}
                      </span>
                    ) : null}
                    <span class="relic-card-cta">Claim Relic</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
});
