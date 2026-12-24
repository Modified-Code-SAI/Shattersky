/**
 * Sky-Conquest Archipelago: 4-Act Story Campaign ("The Shattered Crown Saga")
 * across 20 islands and 4 biomes, featuring portrait-backed story cutscenes,
 * 60 tactical bonus objectives, 12 Biome Star Milestone Treasure Chests,
 * Standard / Heroic / Mythic difficulty tiers, and four Boss Titan Fortresses.
 */
import { GAME_DATA, bossTitanById } from '@shattersky/data';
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
import {
  campaignProgressionBonuses,
  emptyChronicle,
  forgeRankOf,
  hasDailyFirstWin,
  recommendedMissionPower,
  todayKey,
  wardenPowerScore,
  type CampaignDifficulty,
  type WardenChronicle,
} from '../game/chronicle.ts';
import {
  emptyMasteryProgress,
  masterySummaryFor,
  paragonMasteryBonuses,
  type MasteryProgress,
} from '../game/mastery.ts';
import { DEFAULT_PARAGON, PARAGON_THEMES, type ParagonId } from '../game/paragons.ts';
import { STORY_SCENES, actForBiome, storyMetaForMission, type StoryScene } from '../game/story.ts';
import { BIOMES, BIOME_LIST, type BiomeId } from '../render/biomes.ts';
import type { UiActions } from './actions.ts';
import { telegraphBadgeInfo } from './BossBar.tsx';
import { briefingCommanderQuote, defaultSelectedMissionId } from './campaign-map.ts';
import { CampaignMap } from './CampaignMap.tsx';
import { amount, roman } from './format.ts';
import {
  CheckIcon,
  CrownSunIcon,
  DustSparkIcon,
  PlayIcon,
  PowerBoltIcon,
  StarBadgeIcon,
} from './Icons.tsx';
import { Modal } from './Menus.tsx';
import { Portrait } from './Portrait.tsx';
import { portraitOf } from './portraits.ts';

function Stars({ earned }: { earned: number }) {
  return (
    <span class="campaign-stars" aria-label={`${earned} of 3 Sigils earned`}>
      {[1, 2, 3].map((slot) => (
        <span key={slot} class={slot <= earned ? 'star lit' : 'star'} aria-hidden="true">
          <StarBadgeIcon filled={slot <= earned} />
        </span>
      ))}
    </span>
  );
}

const DIFFICULTY_META: Readonly<
  Record<
    CampaignDifficulty,
    { readonly label: string; readonly mult: string; readonly note: string }
  >
> = {
  standard: {
    label: 'Standard',
    mult: '1×',
    note: 'Balanced campaign defenses.',
  },
  heroic: {
    label: 'Heroic',
    mult: '1.4× + Gilded Key',
    note: 'Veteran AI, Overcharged Spires & +40% rewards.',
  },
  mythic: {
    label: 'Mythic',
    mult: '1.85× + Mythic Key',
    note: 'Master AI, Boss Titan & +85% rewards.',
  },
};

export const CampaignModal = memo(function CampaignModal({
  progress,
  chronicle = emptyChronicle(),
  mastery = emptyMasteryProgress(),
  selectedParagon = DEFAULT_PARAGON,
  actions,
}: {
  progress: CampaignProgress;
  chronicle?: WardenChronicle;
  mastery?: MasteryProgress;
  selectedParagon?: ParagonId;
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
  const [difficulty, setDifficulty] = useState<CampaignDifficulty>('standard');

  const stars = totalCampaignStars(progress);
  const bosses = bossesDefeated(progress);
  const missions = missionsInBiome(biome);
  const biomeMeta = BIOMES[biome];
  const act = actForBiome(biome);
  const regionStars = missions.reduce((sum, m) => sum + (progress.stars[m.id] ?? 0), 0);
  const regionHeroicStars = missions.reduce(
    (sum, m) => sum + (chronicle.heroicStars[m.id] ?? 0),
    0,
  );
  const regionMythicStars = missions.reduce(
    (sum, m) => sum + (chronicle.mythicStars[m.id] ?? 0),
    0,
  );
  const regionCleared = missions.filter((m) => (progress.stars[m.id] ?? 0) > 0).length;
  const regionMax = missions.length * 3;
  const actScenes: readonly StoryScene[] = STORY_SCENES.filter((s) => s.act === act.act);

  const selectedMission =
    missions.find((mission) => mission.id === selectedId) ??
    missions.find((mission) => mission.id === defaultSelectedMissionId(missions, progress)) ??
    missions[0];

  const handleBiomeSelect = (nextBiome: BiomeId): void => {
    setBiome(nextBiome);
    setSelectedId(defaultSelectedMissionId(missionsInBiome(nextBiome), progress));
    setDifficulty('standard');
  };

  const handleSelectMission = (missionId: string): void => {
    setSelectedId(missionId);
    setDifficulty('standard');
  };

  const selectedUnlocked =
    selectedMission !== undefined ? isMissionUnlocked(selectedMission.id, progress) : false;
  const selectedEarned =
    selectedMission !== undefined ? (progress.stars[selectedMission.id] ?? 0) : 0;
  const selectedHeroicStars =
    selectedMission !== undefined ? (chronicle.heroicStars[selectedMission.id] ?? 0) : 0;
  const selectedMythicStars =
    selectedMission !== undefined ? (chronicle.mythicStars[selectedMission.id] ?? 0) : 0;
  const heroicUnlocked = selectedEarned > 0;
  const mythicUnlocked = selectedHeroicStars > 0;
  const effectiveDifficulty: CampaignDifficulty =
    difficulty === 'mythic' && mythicUnlocked
      ? 'mythic'
      : difficulty === 'heroic' && heroicUnlocked
        ? 'heroic'
        : 'standard';

  const selectedMeta =
    selectedMission !== undefined ? storyMetaForMission(selectedMission.id) : null;
  const firstCleared =
    selectedMission !== undefined && chronicle.firstCleared.includes(selectedMission.id);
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
  const heroSummary = masterySummaryFor(mastery, selectedParagon);
  const heroPerks = paragonMasteryBonuses(heroSummary.rank);
  const heroDef = GAME_DATA.paragons.find((p) => p.id === selectedParagon);
  const fleetPower = wardenPowerScore(chronicle, heroSummary.rank);
  const bonuses = campaignProgressionBonuses(chronicle);
  const totalBonusSquads = bonuses.bonusSquads + heroPerks.bonusSquads;
  const nextFrontierMission =
    CAMPAIGN_MISSIONS.find(
      (mission) =>
        isMissionUnlocked(mission.id, progress) && (progress.stars[mission.id] ?? 0) === 0,
    ) ?? null;
  const onFrontierNow =
    nextFrontierMission !== null && selectedMission?.id === nextFrontierMission.id;
  const jumpToNextFrontier = (): void => {
    if (nextFrontierMission === null) return;
    setBiome(nextFrontierMission.biome);
    setSelectedId(nextFrontierMission.id);
    setDifficulty('standard');
  };
  const recPower =
    selectedMission !== undefined
      ? recommendedMissionPower(selectedMission.index, selectedMission.isBoss, effectiveDifficulty)
      : 1000;
  const powerTone =
    fleetPower >= recPower * 1.1 ? 'favored' : fleetPower >= recPower * 0.85 ? 'even' : 'tough';
  const powerLabel =
    powerTone === 'favored'
      ? 'Favored'
      : powerTone === 'even'
        ? 'Even Match'
        : 'Dangerous · Upgrade in War-Forge';
  const totalHeroicStars = Object.values(chronicle.heroicStars).reduce((s, n) => s + n, 0);
  const totalMythicStars = Object.values(chronicle.mythicStars).reduce((s, n) => s + n, 0);

  return (
    <Modal
      title="Sky-Conquest Archipelago"
      testid="campaign"
      kicker="The Shattered Crown Saga · 4 Acts · 20 Islands"
      wide
      onClose={() => actions.closePanel()}
    >
      <div class="campaign-summary" data-testid="campaign-summary">
        <div class="campaign-stat">
          <span class="dim small">Campaign Sigils</span>
          <strong data-testid="campaign-stars">
            {stars} / {MAX_CAMPAIGN_STARS} ★
          </strong>
          {totalHeroicStars > 0 || totalMythicStars > 0 ? (
            <span class="campaign-mastery-sub tabular" data-testid="campaign-mastery-sub">
              {totalHeroicStars > 0 ? `${totalHeroicStars} ◆` : ''}
              {totalHeroicStars > 0 && totalMythicStars > 0 ? ' · ' : ''}
              {totalMythicStars > 0 ? `${totalMythicStars} ✦` : ''}
            </span>
          ) : null}
        </div>
        <div class="campaign-stat">
          <span class="dim small">Boss Fortresses</span>
          <strong data-testid="campaign-bosses">{bosses} / 4 Cleared</strong>
        </div>
        <div class="campaign-stat">
          <span class="dim small">Bonus Objectives</span>
          <strong data-testid="campaign-objectives-count">
            {chronicle.objectivesDone.length} / 60
          </strong>
        </div>
        <div class="campaign-stat campaign-biome-note">
          <span class="dim small">
            {act.roman} · {biomeMeta.name}
          </span>
          <span class="campaign-frontier-row">
            <span>
              {act.title}
              {hasDailyFirstWin(chronicle, todayKey()) ? (
                <span class="first-win-pill" style={{ marginLeft: '0.45rem' }}>
                  2× First Win
                </span>
              ) : null}
            </span>
            {nextFrontierMission !== null ? (
              <button
                type="button"
                class={`quiet frontier-jump-btn${onFrontierNow ? ' active' : ''}`}
                disabled={onFrontierNow}
                onClick={jumpToNextFrontier}
                data-testid="campaign-next-frontier"
              >
                {onFrontierNow
                  ? `On Frontier · Island ${nextFrontierMission.index}`
                  : `Next Frontier · #${nextFrontierMission.index} →`}
              </button>
            ) : (
              <span class="first-win-pill" data-testid="campaign-saga-cleared">
                All 20 Islands Conquered
              </span>
            )}
          </span>
        </div>
      </div>

      {bosses >= 4 ? (
        <section class="campaign-grand-saga" data-testid="campaign-grand-saga">
          <div class="grand-saga-copy">
            <span class="modal-kicker">Sovereign of the Four Starhearts · Saga Conquered</span>
            <strong>
              {stars + totalHeroicStars + totalMythicStars} / {MAX_CAMPAIGN_STARS * 3} Total Mastery
              Sigils ★
            </strong>
            <span class="dim small">
              4 Bosses cleared · <PowerBoltIcon /> {amount(fleetPower)}
            </span>
          </div>
          {actions.replayStoryScene !== undefined ? (
            <button
              type="button"
              class="primary grand-saga-btn"
              onClick={() => actions.replayStoryScene?.('act4-boss-win')}
              data-testid="campaign-replay-finale"
            >
              <PlayIcon /> Replay Finale
            </button>
          ) : null}
        </section>
      ) : null}

      <div class="codex-tabs campaign-biomes" role="tablist" aria-label="Archipelago biomes">
        {BIOME_LIST.map((entry) => {
          const regionMissions = missionsInBiome(entry.id);
          const rStars = regionMissions.reduce((sum, m) => sum + (progress.stars[m.id] ?? 0), 0);
          const rMax = regionMissions.length * 3;
          const active = entry.id === biome;
          const entryAct = actForBiome(entry.id);
          const readyChests = entryAct.milestoneChests.filter(
            (chest) =>
              rStars >= chest.starsRequired && !chronicle.claimedMilestones.includes(chest.id),
          ).length;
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
              <span>
                {entryAct.roman} · {entry.shortName}
              </span>
              <small>
                {rStars}/{rMax} ★
              </small>
              {readyChests > 0 ? (
                <span
                  class="biome-chest-badge"
                  title={`${readyChests} Milestone Treasure Chest${readyChests > 1 ? 's' : ''} ready to claim`}
                  data-testid={`biome-ready-chests-${entry.id}`}
                >
                  {readyChests}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div class="scroll campaign-body">
        <section
          class="campaign-act-banner"
          style={{ '--biome-accent': biomeMeta.accentHex }}
          data-testid="campaign-act-banner"
        >
          <div class="act-banner-copy">
            <span class="modal-kicker">
              {act.roman} · {act.subtitle}
            </span>
            <h3>{act.title}</h3>
            <p class="dim small">{act.synopsis}</p>
            <div class="act-mastery-strip" data-testid="campaign-act-mastery">
              <span class="act-mastery-pill">
                Islands {regionCleared}/{missions.length}
              </span>
              <span class="act-mastery-pill standard">
                Standard {regionStars}/{regionMax} ★
              </span>
              <span class="act-mastery-pill heroic">
                Heroic {regionHeroicStars}/{regionMax} ★
              </span>
              <span class="act-mastery-pill mythic">
                Mythic {regionMythicStars}/{regionMax} ★
              </span>
            </div>
          </div>
          {actScenes.length > 0 && actions.replayStoryScene !== undefined ? (
            <div class="act-story-clips" aria-label="Story scenes">
              {actScenes.map((scene) => {
                const seen = chronicle.seenScenes.includes(scene.id);
                return (
                  <button
                    key={scene.id}
                    type="button"
                    class="quiet story-clip-btn"
                    onClick={() => actions.replayStoryScene?.(scene.id)}
                    data-testid={`story-replay-${scene.id}`}
                  >
                    {seen ? '▶' : '✦'} {scene.title}
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>

        <section
          class="campaign-milestones"
          aria-label="Biome Star Milestone Chests"
          data-testid="campaign-milestones"
          style={{ '--biome-accent': biomeMeta.accentHex }}
        >
          <div class="milestones-head">
            <span class="small">
              <strong>{biomeMeta.shortName} Star Treasury</strong> ({regionStars} / {regionMax} ★)
            </span>
            <span class="dim small">
              Earn Sigils across this Act to unlock Vault Keys &amp; Crowns
            </span>
          </div>
          <div class="milestone-chest-row">
            {act.milestoneChests.map((chest) => {
              const claimed = chronicle.claimedMilestones.includes(chest.id);
              const ready = regionStars >= chest.starsRequired && !claimed;
              return (
                <button
                  key={chest.id}
                  type="button"
                  class={`milestone-chest${ready ? ' ready' : ''}${claimed ? ' claimed' : ''}`}
                  disabled={!ready}
                  onClick={() => actions.claimBiomeMilestone?.(chest.id)}
                  data-testid={`milestone-${chest.id}`}
                >
                  <span class="milestone-stars">{chest.starsRequired} ★</span>
                  <span class="milestone-label">
                    <strong>{chest.label}</strong>
                    <small class="tnum">
                      +{amount(chest.crowns)} <CrownSunIcon /> +{chest.dust} <DustSparkIcon /> +1{' '}
                      {chest.chestTier}
                    </small>
                  </span>
                  <span class="milestone-state">
                    {claimed ? (
                      <>
                        <CheckIcon /> Claimed
                      </>
                    ) : ready ? (
                      'Claim'
                    ) : (
                      `${regionStars}/${chest.starsRequired}`
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <CampaignMap
          biome={biomeMeta}
          missions={missions}
          progress={progress}
          heroicStars={chronicle.heroicStars}
          mythicStars={chronicle.mythicStars}
          selectedId={selectedMission?.id ?? ''}
          onSelect={(missionId) => handleSelectMission(missionId)}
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
                  {selectedMission.isBoss ? ' · BOSS TITAN FORTRESS' : ''}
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
                <p
                  class={`small mission-power-line ${powerTone}`}
                  data-testid="mission-power-readout"
                >
                  Fleet Power: <strong>{amount(fleetPower)}</strong> / Rec.{' '}
                  <strong>{amount(recPower)}</strong> · <span>{powerLabel}</span>
                </p>
              </div>
              <div class="campaign-briefing-actions">
                <Stars
                  earned={
                    effectiveDifficulty === 'mythic'
                      ? selectedMythicStars
                      : effectiveDifficulty === 'heroic'
                        ? selectedHeroicStars
                        : selectedEarned
                  }
                />
                <button
                  type="button"
                  class={selectedUnlocked ? 'primary' : undefined}
                  disabled={!selectedUnlocked}
                  onClick={() =>
                    actions.launchCampaignMission(selectedMission.id, effectiveDifficulty)
                  }
                  data-testid="campaign-briefing-launch"
                >
                  {selectedUnlocked
                    ? effectiveDifficulty !== 'standard'
                      ? `Launch ${DIFFICULTY_META[effectiveDifficulty].label}`
                      : selectedEarned > 0
                        ? 'Replay Assault'
                        : selectedMission.isBoss
                          ? 'Challenge Boss'
                          : 'Launch Assault'
                    : 'Locked Island'}
                </button>
              </div>
            </div>

            {selectedUnlocked ? (
              <div
                class="difficulty-row"
                role="group"
                aria-label="Mission difficulty"
                data-testid="campaign-difficulty"
              >
                {(['standard', 'heroic', 'mythic'] as const).map((tier) => {
                  const locked =
                    (tier === 'heroic' && !heroicUnlocked) ||
                    (tier === 'mythic' && !mythicUnlocked);
                  const active = effectiveDifficulty === tier;
                  const earnedHere =
                    tier === 'mythic'
                      ? selectedMythicStars
                      : tier === 'heroic'
                        ? selectedHeroicStars
                        : selectedEarned;
                  const glyph = tier === 'mythic' ? '✦' : tier === 'heroic' ? '◆' : '★';
                  const emptyGlyph = tier === 'mythic' ? '✧' : tier === 'heroic' ? '◇' : '☆';
                  const pipText = glyph.repeat(earnedHere) + emptyGlyph.repeat(3 - earnedHere);
                  return (
                    <button
                      key={tier}
                      type="button"
                      class={`difficulty-btn tier-${tier}${active ? ' on' : ''}`}
                      disabled={locked}
                      aria-pressed={active}
                      onClick={() => setDifficulty(tier)}
                      data-testid={`campaign-diff-${tier}`}
                      title={
                        locked
                          ? tier === 'heroic'
                            ? 'Earn 1★ on Standard to unlock Heroic'
                            : 'Earn 1★ on Heroic to unlock Mythic'
                          : DIFFICULTY_META[tier].note
                      }
                    >
                      <span class="diff-btn-top">
                        <strong>{DIFFICULTY_META[tier].label}</strong>
                        {!locked ? (
                          <span class={`diff-stars tier-${tier}`} aria-hidden="true">
                            {pipText}
                          </span>
                        ) : null}
                      </span>
                      <small>
                        {locked
                          ? tier === 'heroic'
                            ? 'Need 1★ Std'
                            : 'Need 1★ Her'
                          : DIFFICULTY_META[tier].mult}
                      </small>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {selectedMeta !== null ? (
              <p class="story-log-line" data-testid="campaign-story-log">
                <strong>Chronicle:</strong> {selectedMeta.storyLog}
              </p>
            ) : null}

            {selectedQuote !== null ? (
              <blockquote class="briefing-quote">&ldquo;{selectedQuote}&rdquo;</blockquote>
            ) : (
              <p class="campaign-brief">{selectedMission.subtitle}</p>
            )}

            {selectedMeta !== null ? (
              <div class="briefing-objectives" data-testid="campaign-objectives">
                <div class="objectives-head">
                  <span class="small">
                    <strong>Bonus Objectives</strong> (Earn extra Starfire Crowns &amp; Astral Dust)
                  </span>
                  {!firstCleared ? (
                    <span class="first-clear-pill tnum">
                      First Clear: +{selectedMeta.firstClearCrowns} <CrownSunIcon /> +
                      {selectedMeta.firstClearDust} <DustSparkIcon />
                      {selectedMeta.firstClearChest !== null
                        ? ` · +1 ${selectedMeta.firstClearChest}`
                        : ''}
                    </span>
                  ) : (
                    <span class="dim small">First Clear Claimed</span>
                  )}
                </div>
                <ul class="objectives-list">
                  {selectedMeta.objectives.map((obj) => {
                    const done = chronicle.objectivesDone.includes(obj.id);
                    return (
                      <li key={obj.id} class={done ? 'obj-item done' : 'obj-item'}>
                        <span class="obj-check" aria-hidden="true">
                          {done ? <CheckIcon /> : '○'}
                        </span>
                        <span class="obj-label">{obj.label}</span>
                        <span class="obj-reward small tnum">
                          +{obj.crownReward} <CrownSunIcon /> +{obj.dustReward} <DustSparkIcon />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {selectedMission.isBoss || effectiveDifficulty === 'mythic'
              ? (() => {
                  const bossDef = bossTitanById(act.bossTitanId);
                  const trophyEarned = (progress.stars[selectedMission.id] ?? 0) > 0;
                  return (
                    <div
                      class="briefing-boss-dossier"
                      style={{ '--boss-accent': bossDef.accentHex }}
                      data-testid="briefing-boss-dossier"
                    >
                      <div class="boss-dossier-head">
                        <span class="boss-dossier-crest" aria-hidden="true">
                          <Portrait id={bossDef.id} />
                        </span>
                        <span class="boss-dossier-tag">Boss Titan Encounter</span>
                        <strong>
                          {bossDef.name} · <span class="dim">{bossDef.title}</span>
                        </strong>
                        <span class={`boss-trophy-pill${trophyEarned ? ' earned' : ''}`}>
                          {trophyEarned
                            ? '3D Citadel Monument Erected ✓'
                            : 'Victory Unlocks 3D Citadel Trophy Monument'}
                        </span>
                      </div>
                      <div class="boss-dossier-phases">
                        {bossDef.phaseAttacks.map((atk, idx) => {
                          const info = telegraphBadgeInfo(atk.kind);
                          return (
                            <span
                              key={atk.name}
                              class="boss-phase-chip"
                              title={`Phase ${roman(idx + 1)} · ${atk.name}: ${info.counter}`}
                            >
                              <strong>P{roman(idx + 1)}</strong> {info.shape} {atk.name}
                              <small>{info.counter}</small>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              : null}

            <div class="briefing-army-strip" data-testid="briefing-army-roster">
              <div class="briefing-army-head">
                <span class="small">
                  <strong>Deployed Assault Force</strong>
                  {` · ${heroDef?.name ?? 'Paragon'} R${heroSummary.rank}`}
                  {heroPerks.unlockedPerks.length > 0
                    ? ` (${heroPerks.unlockedPerks.map((p) => p.shortLabel).join(', ')})`
                    : ''}
                  {bonuses.relicIds.length > 0
                    ? ` · ${bonuses.relicIds.length} Sky-Relic${bonuses.relicIds.length > 1 ? 's' : ''}`
                    : ''}
                  {bonuses.resonances.length > 0
                    ? ` · ✦ ${bonuses.resonances.map((r) => r.name).join(', ')}`
                    : ''}
                </span>
                <button
                  type="button"
                  class="quiet briefing-tune-btn"
                  onClick={() => actions.openPanel('warforge')}
                  data-testid="briefing-tune-loadout"
                >
                  Tune Loadout →
                </button>
              </div>
              <div class="briefing-squad-chips">
                {selectedMission.squads.map((sq, idx) => {
                  const unitDef = GAME_DATA.units.find((u) => u.id === sq.unitType);
                  const rank = forgeRankOf(chronicle, sq.unitType);
                  const count = sq.count + (idx === 0 ? totalBonusSquads : 0);
                  return (
                    <span
                      key={sq.unitType}
                      class={`briefing-squad-chip${rank > 1 ? ' forged' : ''}`}
                      title={`${unitDef?.name ?? sq.unitType} · War-Forge Rank ${roman(rank)}`}
                    >
                      <Portrait id={sq.unitType} />
                      <span class="briefing-squad-meta">
                        <strong>{unitDef?.name ?? sq.unitType}</strong>
                        <small>
                          ×{count}
                          {rank > 1 ? ` · R${rank}` : ''}
                        </small>
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>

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
            const meta = storyMetaForMission(mission.id);
            const doneObjCount = meta.objectives.filter((o) =>
              chronicle.objectivesDone.includes(o.id),
            ).length;
            return (
              <article
                key={mission.id}
                class={`campaign-card${mission.isBoss ? ' boss' : ''}${unlocked ? '' : ' locked'}${isSelected ? ' selected' : ''}`}
                style={{ '--biome-accent': biomeMeta.accentHex }}
                data-testid={`campaign-mission-${mission.id}`}
                onClick={() => handleSelectMission(mission.id)}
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
                  <span class="dim small">
                    +{mission.baseXp} Mastery XP · {doneObjCount}/3 Objectives
                  </span>
                  <button
                    type="button"
                    class={mission.isBoss ? 'primary' : unlocked ? 'primary' : undefined}
                    disabled={!unlocked}
                    onClick={(event) => {
                      event.stopPropagation();
                      actions.launchCampaignMission(mission.id, 'standard');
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
          class="quiet"
          onClick={() => actions.openPanel('warforge')}
          data-testid="campaign-to-forge"
        >
          War-Forge &amp; Relics
        </button>
        <button
          type="button"
          class="quiet"
          onClick={() => actions.openPanel('vault')}
          data-testid="campaign-to-vault"
        >
          Astrolabe Vault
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
