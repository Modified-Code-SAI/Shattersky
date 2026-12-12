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
import { PARAGON_THEMES } from '../game/paragons.ts';
import { BIOMES, BIOME_LIST, type BiomeId } from '../render/biomes.ts';
import type { UiActions } from './actions.ts';
import { briefingCommanderQuote, defaultSelectedMissionId } from './campaign-map.ts';
import { CampaignMap } from './CampaignMap.tsx';
import { roman } from './format.ts';
import { Modal } from './Menus.tsx';
import { portraitOf } from './portraits.ts';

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

  const [selectedId, setSelectedId] = useState<string>(() =>
    defaultSelectedMissionId(missionsInBiome(biome), progress),
  );

  const stars = totalCampaignStars(progress);
  const bosses = bossesDefeated(progress);
  const missions = missionsInBiome(biome);
  const biomeMeta = BIOMES[biome];
  const selectedMission =
    missions.find((mission) => mission.id === selectedId) ??
    missions.find((mission) => mission.id === defaultSelectedMissionId(missions, progress)) ??
    missions[0];

  const handleBiomeSelect = (nextBiome: BiomeId): void => {
    setBiome(nextBiome);
    setSelectedId(defaultSelectedMissionId(missionsInBiome(nextBiome), progress));
  };

  const selectedUnlocked =
    selectedMission !== undefined ? isMissionUnlocked(selectedMission.id, progress) : false;
  const selectedEarned =
    selectedMission !== undefined ? (progress.stars[selectedMission.id] ?? 0) : 0;
  const selectedSquads =
    selectedMission !== undefined ? selectedMission.squads.reduce((sum, s) => sum + s.count, 0) : 0;
  const selectedQuote =
    selectedMission !== undefined ? briefingCommanderQuote(selectedMission) : null;
  const selectedDefenderPortrait =
    selectedMission !== undefined && selectedMission.defenderParagon !== null
      ? portraitOf(selectedMission.defenderParagon)
      : null;
  const selectedParagonTheme =
    selectedMission !== undefined && selectedMission.defenderParagon !== null
      ? PARAGON_THEMES[selectedMission.defenderParagon]
      : null;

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
              onClick={() => handleBiomeSelect(entry.id)}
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

      <div class="scroll campaign-body">
        <CampaignMap
          biome={biomeMeta}
          missions={missions}
          progress={progress}
          selectedId={selectedMission?.id ?? ''}
          onSelect={(missionId) => setSelectedId(missionId)}
        />

        {selectedMission === undefined ? null : (
          <section
            class={`campaign-briefing${selectedMission.isBoss ? ' boss' : ''}${selectedUnlocked ? '' : ' locked'}`}
            style={{
              '--biome-accent': biomeMeta.accentHex,
              '--briefing-paragon': selectedParagonTheme?.accent ?? biomeMeta.accentHex,
            }}
            aria-label="Commander briefing"
            data-testid="campaign-briefing"
          >
            <div class="campaign-briefing-head">
              {selectedDefenderPortrait !== null ? (
                <div class="briefing-avatar" aria-hidden="true">
                  <img
                    src={selectedDefenderPortrait}
                    alt=""
                    width="192"
                    height="192"
                    draggable={false}
                    class="briefing-avatar-img"
                  />
                </div>
              ) : null}
              <div class="campaign-briefing-title">
                <span class="campaign-island-num">
                  Island {selectedMission.index}
                  {selectedMission.isBoss ? ' · BOSS FORTRESS' : ''}
                  {selectedMission.defenderAi !== null
                    ? ` · ${selectedMission.defenderAi.toUpperCase()} AI`
                    : ''}
                  {!selectedUnlocked ? ' · LOCKED' : ''}
                </span>
                <h3>{selectedMission.name}</h3>
                <p class="dim small">
                  Commander: <strong>{selectedMission.commander}</strong> · Tier{' '}
                  {roman(selectedMission.defenderTier)} Stronghold · {selectedSquads} squads
                </p>
              </div>
              <div class="campaign-briefing-actions">
                <Stars earned={selectedEarned} />
                <button
                  type="button"
                  class={selectedUnlocked ? 'primary' : undefined}
                  disabled={!selectedUnlocked}
                  onClick={() => actions.launchCampaignMission(selectedMission.id)}
                  data-testid="campaign-briefing-launch"
                >
                  {selectedUnlocked
                    ? selectedEarned > 0
                      ? 'Replay Assault'
                      : selectedMission.isBoss
                        ? 'Challenge Boss'
                        : 'Launch Assault'
                    : 'Locked Island'}
                </button>
              </div>
            </div>

            {selectedQuote !== null ? (
              <blockquote class="briefing-quote">&ldquo;{selectedQuote}&rdquo;</blockquote>
            ) : (
              <p class="campaign-brief">{selectedMission.subtitle}</p>
            )}

            <div class="briefing-mutators">
              <span class="dim small">{selectedMission.mutator}</span>
              {selectedMission.mutatorIds.length > 0 ? (
                <div class="briefing-mutator-tags">
                  {selectedMission.mutatorIds.map((id) => (
                    <span key={id} class="briefing-mutator">
                      {MUTATOR_LABELS[id]}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        )}

        <div class="campaign-grid" data-testid="campaign-missions">
          {missions.map((mission) => {
            const unlocked = isMissionUnlocked(mission.id, progress);
            const earned = progress.stars[mission.id] ?? 0;
            const squadTotal = mission.squads.reduce((sum, s) => sum + s.count, 0);
            const isSelected = selectedMission?.id === mission.id;
            return (
              <article
                key={mission.id}
                class={`campaign-card${mission.isBoss ? ' boss' : ''}${unlocked ? '' : ' locked'}${isSelected ? ' selected' : ''}`}
                style={{ '--biome-accent': biomeMeta.accentHex }}
                data-testid={`campaign-mission-${mission.id}`}
                onClick={() => setSelectedId(mission.id)}
              >
                <div class="campaign-card-head">
                  <div>
                    <span class="campaign-island-num">
                      Island {mission.index}
                      {mission.isBoss ? ' · BOSS FORTRESS' : ''}
                      {mission.defenderAi !== null
                        ? ` · ${mission.defenderAi.toUpperCase()} AI`
                        : ''}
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
                    onClick={(event) => {
                      event.stopPropagation();
                      actions.launchCampaignMission(mission.id);
                    }}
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
