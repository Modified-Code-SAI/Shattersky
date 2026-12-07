/**
 * Sky-Conquest Archipelago: 20-island, 4-biome solo campaign culminating in
 * four Boss Fortresses with real deterministic mutators, active DefenseBot AI,
 * and 1-3 Sigil ratings.
 */
import { memo } from 'preact/compat';
import { useState } from 'preact/hooks';
import {
  CAMPAIGN_MISSIONS,
  MAX_CAMPAIGN_STARS,
  MUTATOR_LABELS,
  bossesDefeated,
  isMissionUnlocked,
  missionsInBiome,
  totalCampaignStars,
  type CampaignProgress,
} from '../game/campaign.ts';
import { BIOMES, BIOME_LIST, type BiomeId } from '../render/biomes.ts';
import type { UiActions } from './actions.ts';
import { roman } from './format.ts';
import { Modal } from './Menus.tsx';

function Stars({ earned }: { earned: number }) {
  return (
    <span class="campaign-stars" aria-label={`${earned} of 3 Sigils earned`}>
      {[1, 2, 3].map((slot) => (
        <span key={slot} class={slot <= earned ? 'star lit' : 'star'} aria-hidden="true">
          ★
        </span>
      ))}
    </span>
  );
}

export const CampaignModal = memo(function CampaignModal({
  progress,
  actions,
}: {
  progress: CampaignProgress;
  actions: UiActions;
}) {
  // Start on the biome holding the next uncleared unlocked mission.
  const [biome, setBiome] = useState<BiomeId>(() => {
    const nextMission =
      CAMPAIGN_MISSIONS.find(
        (mission) =>
          isMissionUnlocked(mission.id, progress) && (progress.stars[mission.id] ?? 0) === 0,
      ) ?? CAMPAIGN_MISSIONS[0];
    return nextMission?.biome ?? 'highmeadow';
  });

  const stars = totalCampaignStars(progress);
  const bosses = bossesDefeated(progress);
  const missions = missionsInBiome(biome);
  const biomeMeta = BIOMES[biome];

  return (
    <Modal
      title="Sky-Conquest Archipelago"
      testid="campaign"
      kicker="20-Island Solo Campaign"
      wide
      onClose={() => actions.closePanel()}
    >
      <div class="campaign-summary" data-testid="campaign-summary">
        <div class="campaign-stat">
          <span class="dim small">Campaign Sigils</span>
          <strong data-testid="campaign-stars">
            {stars} / {MAX_CAMPAIGN_STARS} ★
          </strong>
        </div>
        <div class="campaign-stat">
          <span class="dim small">Boss Fortresses</span>
          <strong data-testid="campaign-bosses">{bosses} / 4 Cleared</strong>
        </div>
        <div class="campaign-stat campaign-biome-note">
          <span class="dim small">{biomeMeta.name}</span>
          <span>{biomeMeta.subtitle}</span>
        </div>
      </div>

      <div class="codex-tabs campaign-biomes" role="tablist" aria-label="Archipelago biomes">
        {BIOME_LIST.map((entry) => {
          const regionMissions = missionsInBiome(entry.id);
          const regionStars = regionMissions.reduce(
            (sum, m) => sum + (progress.stars[m.id] ?? 0),
            0,
          );
          const regionMax = regionMissions.length * 3;
          const active = entry.id === biome;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={active}
              class={active ? 'on biome-tab' : 'biome-tab'}
              style={{ '--biome-accent': entry.accentHex }}
              onClick={() => setBiome(entry.id)}
              data-testid={`campaign-biome-${entry.id}`}
            >
              <span class="biome-swatch" aria-hidden="true" />
              <span>{entry.shortName}</span>
              <small>
                {regionStars}/{regionMax} ★
              </small>
            </button>
          );
        })}
      </div>

      <div class="scroll campaign-grid" data-testid="campaign-missions">
        {missions.map((mission) => {
          const unlocked = isMissionUnlocked(mission.id, progress);
          const earned = progress.stars[mission.id] ?? 0;
          const squadTotal = mission.squads.reduce((sum, s) => sum + s.count, 0);
          return (
            <article
              key={mission.id}
              class={`campaign-card${mission.isBoss ? ' boss' : ''}${unlocked ? '' : ' locked'}`}
              style={{ '--biome-accent': biomeMeta.accentHex }}
              data-testid={`campaign-mission-${mission.id}`}
            >
              <div class="campaign-card-head">
                <div>
                  <span class="campaign-island-num">
                    Island {mission.index}
                    {mission.isBoss ? ' · BOSS FORTRESS' : ''}
                    {mission.defenderAi !== null ? ` · ${mission.defenderAi.toUpperCase()} AI` : ''}
                  </span>
                  <h3>{mission.name}</h3>
                  <p class="dim small">
                    {mission.commander} · Tier {roman(mission.defenderTier)} Stronghold ·{' '}
                    {squadTotal} squads
                  </p>
                </div>
                <Stars earned={earned} />
              </div>

              <p class="campaign-brief">{mission.subtitle}</p>

              <div class="campaign-mutator">
                <strong>Briefing:</strong> <span>{mission.mutator}</span>
                {mission.mutatorIds.length > 0 ? (
                  <div class="campaign-mutator-tags">
                    {mission.mutatorIds.map((id) => (
                      <span
                        key={id}
                        class="mutator-pill"
                        data-testid={`mutator-${mission.id}-${id}`}
                      >
                        {MUTATOR_LABELS[id]}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              <div class="campaign-card-foot">
                <span class="dim small">+{mission.baseXp} Paragon Mastery XP</span>
                <button
                  type="button"
                  class={mission.isBoss ? 'primary' : unlocked ? 'primary' : undefined}
                  disabled={!unlocked}
                  onClick={() => actions.launchCampaignMission(mission.id)}
                  data-testid={`campaign-launch-${mission.id}`}
                >
                  {unlocked
                    ? earned > 0
                      ? 'Replay Assault'
                      : mission.isBoss
                        ? 'Challenge Boss'
                        : 'Launch Assault'
                    : 'Clear Previous Island'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <div class="row">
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
