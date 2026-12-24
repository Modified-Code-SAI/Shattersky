/**
 * The main menu, the pause menu and the "how to play" page.
 */
import { Fragment, type ComponentChildren } from 'preact';
import { memo } from 'preact/compat';
import { useContext, useEffect, useId, useRef, useState } from 'preact/hooks';
import { BOSS_TITANS, GAME_DATA } from '@shattersky/data';
import {
  MATCH_TIME_PRESETS,
  MAX_MATCH_MINUTES,
  MIN_MATCH_MINUTES,
  MS_PER_MINUTE,
  clampMatchMinutes,
  renownTargetFor,
} from '@shattersky/protocol';
import {
  ACTIONS,
  keyLabel,
  keysOf,
  type ActionGroup,
  type Bindings,
} from '../game/input/bindings.ts';
import type { AccountModel } from '../account/account.ts';
import {
  MAX_CAMPAIGN_STARS,
  bossesDefeated,
  emptyCampaignProgress,
  missionsInBiome,
  totalCampaignStars,
  type CampaignProgress,
} from '../game/campaign.ts';
import {
  availableTalentPoints,
  emptyChronicle,
  hasDailyFirstWin,
  hasDailyTrialBounty,
  todayKey,
  unclaimedRewardCount,
  wardenLevelSummary,
  wardenPowerScore,
  type MatchRewardReceipt,
  type WardenChronicle,
} from '../game/chronicle.ts';
import { CAMPAIGN_ACTS } from '../game/story.ts';
import { dailySkyTrialForDay } from '../game/sky-trials.ts';
import { BIOMES } from '../render/biomes.ts';
import {
  emptyMasteryProgress,
  equippedSkinFor,
  masterySummaryFor,
  type MasteryProgress,
} from '../game/mastery.ts';
import { keepingInShort } from './account-words.ts';
import { Bar } from './Bar.tsx';
import { PARAGON_IDS, PARAGON_THEMES, type ParagonId } from '../game/paragons.ts';
import { RIVAL_NAMES } from '../game/rivals.ts';
import {
  RIVAL_LEVELS,
  RIVAL_PERSONALITY_CHOICES,
  type RivalLevel,
  type RivalPersonalityChoice,
} from '../game/settings.ts';
import type { QualityName } from '../game/stage.ts';
import type { UiActions } from './actions.ts';
import { winningChoices } from './advice.ts';
import { BrassCrest, CornerFiligree } from './Filigree.tsx';
import { amount, roman } from './format.ts';
import { RoleSignIcon, SeatEmblem } from './Icons.tsx';
import type { AwardKind, MatchOverModel } from './match-over.ts';
import { Names, seatName, type SeatNames } from './names.ts';
import { ParagonShowcase } from './ParagonShowcase.tsx';
import { Portrait } from './Portrait.tsx';
import { bestRaidInWords } from './replay.ts';
import { ROLE_SIGNS, SIGN_MEANINGS } from './signs.ts';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A window that sits over the game and takes the keyboard. */
export function Modal({
  title,
  testid,
  wide,
  tone,
  kicker,
  onClose,
  children,
}: {
  title: string;
  testid: string;
  wide?: boolean;
  tone?: 'won' | 'lost' | 'drawn';
  kicker?: string;
  onClose?: () => void;
  children: ComponentChildren;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel !== null && !panel.contains(document.activeElement)) {
      const first = panel.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel).focus();
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' || panel === null) return;
      const modals = document.querySelectorAll('.panel.modal');
      if (modals.length > 0 && modals[modals.length - 1] !== panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getClientRects().length > 0,
      );
      if (items.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) return;
      // Explicitly cycle modal controls so macOS Safari/WebKit (which skips
      // <button> elements on plain Tab by default) keeps focus trapped inside.
      event.preventDefault();
      const active = document.activeElement;
      const index = active instanceof HTMLElement ? items.indexOf(active) : -1;
      if (index === -1) {
        (event.shiftKey ? last : first).focus();
        return;
      }
      const next = (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next]?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previous !== null && document.contains(previous)) previous.focus();
    };
  }, []);

  const toneClass = tone === undefined ? '' : ` modal-${tone}`;
  return (
    <div
      class="veil"
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
      }}
      onPointerUp={(event) => {
        if (pressedBackdrop.current && event.target === event.currentTarget) onClose?.();
        pressedBackdrop.current = false;
      }}
    >
      <section
        ref={panelRef}
        tabIndex={-1}
        class={`${wide === true ? 'panel modal wide' : 'panel modal'}${toneClass}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testid}
      >
        <CornerFiligree variant="modal" />
        {onClose === undefined ? null : (
          <button
            type="button"
            class="quiet modal-close"
            onClick={onClose}
            aria-label={`Close ${title}`}
            title="Close"
            data-testid="modal-close"
          >
            ×
          </button>
        )}
        {kicker === undefined ? null : <span class="modal-kicker">{kicker}</span>}
        <h2>{title}</h2>
        {children}
      </section>
    </div>
  );
}

/** Selects which of the four Paragon heroes leads your raids and defends your stronghold. */
function ParagonPicker({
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
  const powers = active === undefined ? '' : active.powers.map((p) => p.name).join(' · ');
  const summary = masterySummaryFor(mastery, paragon);
  const equippedSkin = equippedSkinFor(mastery, paragon);
  return (
    <div class="paragon-picker" data-testid="menu-paragon-picker">
      <div class="paragon-picker-head">
        <span class="dim">
          Paragon Champion · Rank {summary.rank} ({summary.title})
        </span>
        {active === undefined ? null : (
          <span class="paragon-active-label" data-testid="menu-paragon-active">
            {active.name}, {active.title}
          </span>
        )}
      </div>
      <ParagonShowcase paragon={paragon} mastery={mastery} software={software} quality={quality} />
      <div class="paragon-row" role="group" aria-label="Choose your Paragon hero">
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
              title={`${GAME_DATA.paragons.find((p) => p.id === id)?.name ?? theme.shortName} — ${theme.roleTag} (Mastery Rank ${rank})`}
            >
              <Portrait id={id} />
              <span class="paragon-btn-name">
                {theme.shortName} <small class="paragon-rank-tag">R{rank}</small>
              </span>
            </button>
          );
        })}
      </div>
      {active === undefined ? null : (
        <p class="dim small" data-testid="menu-paragon-note">
          {active.archetype} · Skin: {equippedSkin.name} · Powers: {powers}
        </p>
      )}
    </div>
  );
}

/** How well the computer's Wardens play, picked on the main menu for the matches under it. */
function RivalPicker({ rivals, actions }: { rivals: RivalLevel; actions: UiActions }) {
  return (
    <div class="rivals">
      <div role="group" aria-label="How well the computer's Wardens play">
        <span class="dim">Rivals</span>
        {RIVAL_LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            class={level === rivals ? 'on' : undefined}
            aria-pressed={level === rivals}
            onClick={() => actions.changeSetting('rivals', level)}
            data-testid={`menu-rivals-${level}`}
          >
            {RIVAL_NAMES[level].name}
          </button>
        ))}
      </div>
      <p class="dim small" data-testid="menu-rivals-note">
        {RIVAL_NAMES[rivals].note}
      </p>
    </div>
  );
}

/**
 * Match time limit selector: quick presets (5, 10, 14, 21, 30 min) plus a
 * custom minutes box (3–60). Shared by the Main Menu and "Play online".
 */
export function TimeLimitPicker({
  minutes,
  actions,
  prefix = 'menu',
}: {
  minutes: number;
  actions: UiActions;
  prefix?: string;
}) {
  const [draft, setDraft] = useState(String(minutes));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(String(minutes));
  }, [minutes, editing]);

  const commit = (raw: string): void => {
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(parsed)) {
      const clamped = clampMatchMinutes(parsed);
      actions.changeSetting('matchMinutes', clamped);
      setDraft(String(clamped));
    } else {
      setDraft(String(minutes));
    }
  };

  const soloGoal = renownTargetFor('duel', minutes * MS_PER_MINUTE);
  const teamGoal = renownTargetFor('teams', minutes * MS_PER_MINUTE);
  return (
    <div class="rivals time-limit" data-testid={`${prefix}-time-limit`}>
      <div role="group" aria-label="Match time limit">
        <span class="dim">Time limit</span>
        {MATCH_TIME_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            class={minutes === preset ? 'on' : undefined}
            aria-pressed={minutes === preset}
            onClick={() => {
              setEditing(false);
              setDraft(String(preset));
              actions.changeSetting('matchMinutes', preset);
            }}
            data-testid={`${prefix}-time-${preset}`}
          >
            {preset}m
          </button>
        ))}
        <label
          class="custom-mins"
          title={`Custom time limit (${MIN_MATCH_MINUTES}–${MAX_MATCH_MINUTES} min)`}
        >
          <input
            type="number"
            min={MIN_MATCH_MINUTES}
            max={MAX_MATCH_MINUTES}
            step={1}
            value={draft}
            aria-label="Custom time limit in minutes"
            onFocus={() => setEditing(true)}
            onInput={(event) => {
              const raw = event.currentTarget.value;
              setDraft(raw);
              const parsed = Number(raw);
              if (
                raw.trim() !== '' &&
                Number.isFinite(parsed) &&
                parsed >= MIN_MATCH_MINUTES &&
                parsed <= MAX_MATCH_MINUTES
              ) {
                actions.changeSetting('matchMinutes', clampMatchMinutes(parsed));
              }
            }}
            onChange={(event) => commit(event.currentTarget.value)}
            onBlur={(event) => {
              setEditing(false);
              commit(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                setEditing(false);
                commit(event.currentTarget.value);
              }
            }}
            data-testid={`${prefix}-time-custom`}
          />
          <span class="dim small">min</span>
        </label>
      </div>
      <p class="dim small" data-testid={`${prefix}-time-note`}>
        {minutes} min limit · First to {soloGoal} Renown ({teamGoal} in teams) wins early, or most
        Renown when time runs out.
      </p>
    </div>
  );
}

/** Prominent On/Off switch for the live in-game tutorial right on the Main Menu. */
function TutorialSwitch({ guide, actions }: { guide: boolean; actions: UiActions }) {
  return (
    <div class="rivals tutorial-switch">
      <div role="group" aria-label="Live in-game tutorial">
        <span class="dim">Live Tutorial</span>
        <button
          type="button"
          class={guide ? 'on' : undefined}
          aria-pressed={guide}
          onClick={() => actions.changeSetting('guide', true)}
          data-testid="menu-tutorial-on"
        >
          On
        </button>
        <button
          type="button"
          class={!guide ? 'on' : undefined}
          aria-pressed={!guide}
          onClick={() => actions.changeSetting('guide', false)}
          data-testid="menu-tutorial-off"
        >
          Off
        </button>
      </div>
      <p class="dim small" data-testid="menu-tutorial-note">
        {guide
          ? 'Arrows, glowing highlights & simple step-by-step coaching in every game mode.'
          : 'Tutorial is off. Turn it back on anytime from the top bar or Settings.'}
      </p>
    </div>
  );
}

const RIVAL_PERSONALITY_LABELS: Record<RivalPersonalityChoice, string> = {
  auto: 'Auto',
  rusher: 'Rusher',
  architect: 'Architect',
  combo: 'Combo',
};

/** Selects preferred AI rival personality for local matches on the staging drawer. */
function RivalPersonalityPicker({
  personality,
  actions,
}: {
  personality: RivalPersonalityChoice;
  actions: UiActions;
}) {
  return (
    <div class="rivals" data-testid="menu-personality-picker">
      <div role="group" aria-label="Rival AI personality">
        <span class="dim">AI Style</span>
        {RIVAL_PERSONALITY_CHOICES.map((choice) => (
          <button
            key={choice}
            type="button"
            class={choice === personality ? 'on' : undefined}
            aria-pressed={choice === personality}
            onClick={() => actions.changeSetting('rivalPersonality', choice)}
            data-testid={`menu-personality-${choice}`}
          >
            {RIVAL_PERSONALITY_LABELS[choice]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Inline gilded Brass Astrolabe & Starheart crest for the title screen lockup. */
function ShatterskyCrest() {
  const uid = useId();
  const goldId = `crest-gold-${uid}`;
  const coreId = `crest-core-${uid}`;
  return (
    <svg class="menu-crest" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={goldId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fff0be" />
          <stop offset="52%" stop-color="#e8c070" />
          <stop offset="100%" stop-color="#8f6621" />
        </linearGradient>
        <linearGradient id={coreId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ccf6ff" />
          <stop offset="100%" stop-color="#38bdf8" />
        </linearGradient>
      </defs>
      {/* Outer graduated astrolabe ring */}
      <circle
        cx="28"
        cy="28"
        r="25"
        fill="none"
        stroke={`url(#${goldId})`}
        stroke-width="1.35"
        stroke-opacity="0.82"
      />
      <circle
        cx="28"
        cy="28"
        r="20.5"
        fill="none"
        stroke={`url(#${goldId})`}
        stroke-width="0.9"
        stroke-dasharray="3.2 2.6"
        stroke-opacity="0.65"
      />
      {/* Astrolabe ecliptic arc & cardinal compass ticks */}
      <ellipse
        cx="28"
        cy="28"
        rx="22"
        ry="9.5"
        transform="rotate(-24 28 28)"
        fill="none"
        stroke={`url(#${goldId})`}
        stroke-width="0.95"
        stroke-opacity="0.72"
      />
      <path
        d="M28 1.5V6 M28 50V54.5 M1.5 28H6 M50 28H54.5"
        stroke={`url(#${goldId})`}
        stroke-width="1.35"
        stroke-linecap="round"
      />
      {/* Starheart diamond core */}
      <path
        d="M28 9L35 23.5L28 36L21 23.5Z"
        fill={`url(#${coreId})`}
        stroke="#fff3d2"
        stroke-width="1.15"
      />
      <path d="M28 9L31.5 23.5L28 36L24.5 23.5Z" fill="#ffffff" fill-opacity="0.34" />
      {/* Gilded floating sky-island pedestal */}
      <path
        d="M11 34L21 29.5L28 39L35 29.5L45 34L36.5 40.5L28 48.5L19.5 40.5Z"
        fill={`url(#${goldId})`}
        stroke="#151b24"
        stroke-width="0.9"
      />
    </svg>
  );
}

type StagingTab = 'play' | 'expedition';

const EXPEDITION_STAGES = [
  { stage: 1, biome: 'Highmeadow', topology: 'Twin-Bridge', bossId: 'verdantWarden' as const },
  { stage: 2, biome: 'Suncrest', topology: 'Crater Rim', bossId: 'solarWyrm' as const },
  {
    stage: 3,
    biome: 'Frostspire',
    topology: 'Terraced Overlook',
    bossId: 'glacialSovereign' as const,
  },
  { stage: 4, biome: 'Stormpeak', topology: 'Twin-Bridge', bossId: 'tempestLeviathan' as const },
  {
    stage: 5,
    biome: 'Apex Fortress',
    topology: 'Tier V Climax',
    bossId: 'tempestLeviathan' as const,
  },
];

function ExpeditionStagingPanel({
  paragon,
  bestStage,
  chronicle,
  actions,
}: {
  paragon: ParagonId;
  bestStage: number;
  chronicle: WardenChronicle;
  actions: UiActions;
}) {
  const hero = GAME_DATA.paragons.find((entry) => entry.id === paragon) ?? GAME_DATA.paragons[0];
  const day = todayKey();
  const dailyTrial = dailySkyTrialForDay(day);
  const trialBiome = BIOMES[dailyTrial.biome];
  const trialReady = hasDailyTrialBounty(chronicle, day);
  const launchSolo = (): void => {
    if (actions.playExpedition !== undefined) actions.playExpedition(false);
    else actions.playSkirmish();
  };
  const launchCoop = (): void => {
    if (actions.playExpedition !== undefined) actions.playExpedition(true);
    else actions.openPanel('online');
  };
  return (
    <div class="expedition-staging" data-testid="menu-expedition-panel">
      <section
        class={`daily-trial-card${trialReady ? ' ready' : ' claimed'}`}
        style={{ '--biome-accent': trialBiome.accentHex }}
        data-testid="daily-trial-card"
      >
        <div class="daily-trial-head">
          <span class="modal-kicker">Daily Sky-Trial · {trialBiome.shortName}</span>
          <span class={`daily-trial-status${trialReady ? ' ready' : ''}`}>
            {trialReady ? 'Bounty Ready' : 'Cleared Today ✓'}
          </span>
        </div>
        <h4>{dailyTrial.name}</h4>
        <p class="dim small">{dailyTrial.subtitle}</p>
        <div class="daily-trial-foot">
          <span class="small daily-trial-loot">
            +{dailyTrial.bountyCrowns} ☀ · +{dailyTrial.bountyDust} ✧ · 1 Gilded Key
          </span>
          <button
            type="button"
            class={trialReady ? 'primary daily-trial-btn' : 'quiet daily-trial-btn'}
            onClick={() => actions.playDailyTrial?.()}
            data-testid="menu-daily-trial"
          >
            {trialReady ? 'Launch Trial →' : 'Replay Trial'}
          </button>
        </div>
      </section>

      <div class="expedition-staging-head">
        <span class="modal-kicker">5-Stage Roguelite Ascent + Endless</span>
        <h3>Sky-Expedition</h3>
        <p class="dim small">
          Conquer five escalating Biome Boss Titans across tactical islands. Draft a gilded Relic
          after every clear to supercharge your sky-fleet.
        </p>
        {bestStage > 0 ? (
          <p class="expedition-best-pill" data-testid="menu-expedition-best">
            {bestStage > 5
              ? `Personal Best: Endless Ascension · Stage ${bestStage}`
              : `Personal Best: Stage ${bestStage} / 5`}
          </p>
        ) : null}
      </div>
      <div class="stack expedition-ctas">
        <button
          type="button"
          class="primary menu-hero-cta"
          onClick={launchSolo}
          data-testid="menu-expedition-solo"
        >
          Launch Solo Expedition
          <small>Lead {hero?.name ?? 'your Paragon'} through all 5 stages &amp; Relic vaults</small>
        </button>
        <button
          type="button"
          class="menu-hero-cta"
          onClick={launchCoop}
          data-testid="menu-expedition-coop"
        >
          2P Co-op Expedition
          <small>Share the assault with an allied Warden &amp; Boss Titans</small>
        </button>
      </div>
      <ol class="expedition-roadmap" aria-label="Five Expedition stages">
        {EXPEDITION_STAGES.map((entry) => {
          const boss = BOSS_TITANS.find((b) => b.id === entry.bossId);
          const cleared = bestStage >= entry.stage;
          return (
            <li key={entry.stage} class={`expedition-roadmap-item${cleared ? ' cleared' : ''}`}>
              <span class="roadmap-num">{cleared ? '✓' : roman(entry.stage)}</span>
              <span class="roadmap-body">
                <strong>{entry.biome}</strong>
                <small>
                  {entry.topology} · {boss?.name ?? 'Boss Titan'}
                </small>
              </span>
            </li>
          );
        })}
        <li
          class={`expedition-roadmap-item endless${bestStage > 5 ? ' cleared' : ''}`}
          data-testid="expedition-roadmap-endless"
        >
          <span class="roadmap-num">∞</span>
          <span class="roadmap-body">
            <strong>Endless Sky-Ascension (Stage VI+)</strong>
            <small>Apex mutators · +1 Mythic Vault Key every 3 Stages</small>
          </span>
        </li>
      </ol>
    </div>
  );
}

export const MainMenu = memo(function MainMenu({
  hasBlueprint,
  paragon,
  rivals,
  rivalPersonality = 'auto',
  matchMinutes,
  guide,
  account,
  campaign = emptyCampaignProgress(),
  mastery = emptyMasteryProgress(),
  chronicle = emptyChronicle(),
  expeditionBestStage = 0,
  software = false,
  quality = 'auto',
  actions,
}: {
  hasBlueprint: boolean;
  /** Chosen Paragon hero for raids and matches. */
  paragon: ParagonId;
  /** How well the computer's Wardens play in the matches of this machine. */
  rivals: RivalLevel;
  /** Preferred AI Rival personality for local matches. */
  rivalPersonality?: RivalPersonalityChoice;
  /** Selected match time limit in whole minutes. */
  matchMinutes: number;
  /** True while the live tutorial is switched on for all game modes. */
  guide: boolean;
  account: AccountModel;
  campaign?: CampaignProgress;
  mastery?: MasteryProgress;
  chronicle?: WardenChronicle;
  /** Highest Sky-Expedition stage cleared locally (0..5). */
  expeditionBestStage?: number;
  software?: boolean;
  quality?: QualityName;
  actions: UiActions;
}) {
  // Default open on 'play' so Quick Launch & Paragon Showcase stay 1-click accessible
  // while leaving >=68% of the right 3D sky-island canvas completely unobstructed.
  const [drawerTab, setDrawerTab] = useState<StagingTab | null>('play');
  const campaignStars = totalCampaignStars(campaign);
  const campaignBosses = bossesDefeated(campaign);
  const campaignIslands = Object.values(campaign.stars).filter((s) => s > 0).length;
  const paragonTheme = PARAGON_THEMES[paragon];
  const paragonRank = masterySummaryFor(mastery, paragon).rank;
  const fleetPower = wardenPowerScore(chronicle, paragonRank);
  const wardenLevel = wardenLevelSummary(chronicle.xp);
  const talentPts = availableTalentPoints(chronicle);
  const firstWinReady = hasDailyFirstWin(chronicle, todayKey());
  const readyMilestones = CAMPAIGN_ACTS.reduce((count, act) => {
    const rStars = missionsInBiome(act.biome).reduce(
      (sum, m) => sum + (campaign.stars[m.id] ?? 0),
      0,
    );
    return (
      count +
      act.milestoneChests.filter(
        (chest) => rStars >= chest.starsRequired && !chronicle.claimedMilestones.includes(chest.id),
      ).length
    );
  }, 0);
  const vaultBadges = Math.max(
    0,
    unclaimedRewardCount(chronicle, todayKey(), campaignStars, campaignBosses, campaignIslands) -
      talentPts,
  );

  const toggleTab = (tab: StagingTab): void => {
    setDrawerTab((current) => (current === tab ? null : tab));
  };

  return (
    <div class="menu-shell" data-drawer={drawerTab ?? 'closed'}>
      {/* Region A: Asymmetric Left-Blade Rail (~28% max width, 100dvh, zero vertical scroll) */}
      <nav class="panel menu menu-blade" aria-label="Main menu" data-testid="menu">
        <CornerFiligree variant="panel" />
        <div class="blade-top">
          <div class="menu-head">
            <ShatterskyCrest />
            <div class="menu-brand">
              <h1>Shattersky</h1>
              <p class="tagline">Gilded Sky-Stronghold Tactics</p>
            </div>
          </div>
          <BrassCrest className="menu-crest-divider" />
        </div>

        <div class="blade-nav" role="group" aria-label="Primary modes">
          <button
            type="button"
            class={`blade-item blade-primary${drawerTab === 'play' ? ' active' : ''}`}
            aria-expanded={drawerTab === 'play'}
            onClick={() => toggleTab('play')}
            data-testid="menu-nav-play"
          >
            <span class="blade-title">
              Play
              {firstWinReady ? (
                <span class="blade-badge first-win-badge" data-testid="first-win-badge">
                  2× First Win
                </span>
              ) : null}
            </span>
            <small>Quick Raid, Skirmish, FFA &amp; 2v2</small>
          </button>
          <button
            type="button"
            class={`blade-item${drawerTab === 'expedition' ? ' active' : ''}`}
            aria-expanded={drawerTab === 'expedition'}
            onClick={() => toggleTab('expedition')}
            data-testid="menu-expedition"
          >
            <span class="blade-title">
              Sky-Expedition
              {expeditionBestStage > 0 ? (
                <span class="blade-badge">
                  {expeditionBestStage > 5
                    ? `Endless S${expeditionBestStage}`
                    : `Stage ${expeditionBestStage}/5`}
                </span>
              ) : null}
            </span>
            <small>5-Stage Solo &amp; 2P Co-op Roguelite</small>
          </button>
          <button
            type="button"
            class="blade-item"
            onClick={() => actions.openPanel('campaign')}
            data-testid="menu-campaign"
          >
            <span class="blade-title">
              Sky-Conquest
              <span class="blade-badge">
                {campaignStars}/{MAX_CAMPAIGN_STARS} ★
              </span>
              {readyMilestones > 0 ? (
                <span
                  class="blade-badge reward-ping"
                  title={`${readyMilestones} Biome Star Milestone Chest${readyMilestones > 1 ? 's' : ''} ready to claim`}
                  data-testid="menu-campaign-chests"
                >
                  ✦ {readyMilestones}
                </span>
              ) : null}
            </span>
            <small>4-Act Saga · 20 islands &amp; Boss Titans</small>
          </button>
          <div class="blade-twin-row">
            <button
              type="button"
              class="blade-item blade-compact"
              onClick={() => actions.openPanel('warforge')}
              data-testid="menu-warforge"
            >
              <span class="blade-title">
                War-Forge
                {talentPts > 0 ? <span class="blade-badge reward-ping">+{talentPts}</span> : null}
              </span>
              <small>Upgrades &amp; Relics</small>
            </button>
            <button
              type="button"
              class="blade-item blade-compact"
              onClick={() => actions.openPanel('vault')}
              data-testid="menu-vault"
            >
              <span class="blade-title">
                Vault
                {vaultBadges > 0 ? (
                  <span class="blade-badge reward-ping">{vaultBadges}</span>
                ) : null}
              </span>
              <small>Chests &amp; Trophies</small>
            </button>
          </div>
          <button
            type="button"
            class="blade-item"
            onClick={() => actions.openBuilder()}
            data-testid="menu-build"
          >
            <span class="blade-title">Home Citadel</span>
            <small>4 biomes, synergies &amp; blueprint</small>
          </button>
          <button
            type="button"
            class="blade-item"
            onClick={() => actions.openPanel('online')}
            data-testid="menu-online"
          >
            <span class="blade-title">Multiplayer</span>
            <small>Live matches, Co-op &amp; Spectate</small>
          </button>
          <button
            type="button"
            class="blade-item"
            onClick={() => actions.openPanel('codex')}
            data-testid="menu-codex"
          >
            <span class="blade-title">Codex</span>
            <small>Paragons, Factions &amp; Boss Titans</small>
          </button>
          <button
            type="button"
            class="blade-item"
            onClick={() => actions.openPanel('settings')}
            data-testid="menu-settings"
          >
            <span class="blade-title">Settings</span>
            <small>FOV, comfort, audio &amp; keys</small>
          </button>
        </div>

        <div class="blade-foot">
          <div class="blade-util-row">
            <button
              type="button"
              class="quiet"
              onClick={() => actions.openPanel('community')}
              data-testid="menu-community"
            >
              Community
            </button>
            <button
              type="button"
              class="quiet"
              onClick={() => actions.openPanel('help')}
              data-testid="menu-help"
            >
              How to play
            </button>
            <button
              type="button"
              class="quiet"
              onClick={() => actions.openPanel('credits')}
              data-testid="menu-credits"
            >
              Credits
            </button>
            <button
              type="button"
              class="quiet"
              onClick={() => actions.openPanel('legal')}
              data-testid="menu-legal"
            >
              Privacy
            </button>
          </div>
          <p class="dim small menu-note">
            WASD / Edge Pan · Drag Turn · Scroll Zoom · Gamepad · Esc Pause
          </p>
        </div>
      </nav>

      {/* Region B: Slide-In Match Staging Drawer beside the Left Blade */}
      {drawerTab === null ? null : (
        <aside
          class="panel staging-drawer"
          aria-label={
            drawerTab === 'expedition' ? 'Sky-Expedition staging' : 'Match staging and loadout'
          }
          data-testid="menu-staging-drawer"
          data-tab={drawerTab}
        >
          <CornerFiligree variant="panel" />
          <div class="staging-head">
            <div class="staging-tabs" role="tablist" aria-label="Staging view">
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === 'play'}
                class={drawerTab === 'play' ? 'staging-tab on' : 'staging-tab'}
                onClick={() => setDrawerTab('play')}
                data-testid="staging-tab-play"
              >
                Modes &amp; Loadout
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === 'expedition'}
                class={drawerTab === 'expedition' ? 'staging-tab on' : 'staging-tab'}
                onClick={() => setDrawerTab('expedition')}
                data-testid="staging-tab-expedition"
              >
                Sky-Expedition
              </button>
            </div>
            <button
              type="button"
              class="quiet staging-close"
              onClick={() => setDrawerTab(null)}
              aria-label="Hide staging drawer"
              title="Hide staging drawer to view the 3D stronghold"
              data-testid="menu-staging-close"
            >
              ×
            </button>
          </div>

          <div class="staging-body">
            {drawerTab === 'expedition' ? (
              <ExpeditionStagingPanel
                paragon={paragon}
                bestStage={expeditionBestStage}
                chronicle={chronicle}
                actions={actions}
              />
            ) : (
              <>
                <div class="menu-grid staging-modes">
                  <button
                    type="button"
                    class="primary menu-hero-cta"
                    onClick={() => actions.playProvingGround()}
                    data-testid="menu-play"
                    data-start="true"
                  >
                    Quick Raid
                    <small>Assault Proving ground</small>
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.playSkirmish()}
                    data-testid="menu-skirmish"
                  >
                    Skirmish
                    <small>1v1 build &amp; raid</small>
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.playFreeForAll()}
                    data-testid="menu-free-for-all"
                  >
                    Free-for-All
                    <small>4 Wardens · every ship</small>
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.playTeamMatch()}
                    data-testid="menu-team"
                  >
                    2v2 Team Match
                    <small>Two against two</small>
                  </button>
                </div>

                {hasBlueprint ? (
                  <button
                    type="button"
                    class="quiet staging-raid-own"
                    onClick={() => actions.raidBlueprint()}
                    data-testid="menu-raid-own"
                  >
                    Raid your own Home Citadel
                  </button>
                ) : (
                  <button
                    type="button"
                    class="quiet staging-raid-own"
                    disabled
                    data-testid="menu-raid-own"
                  >
                    Raid your own Home Citadel (save a blueprint first)
                  </button>
                )}

                <div class="menu-setup">
                  <ParagonPicker
                    paragon={paragon}
                    mastery={mastery}
                    software={software}
                    quality={quality}
                    actions={actions}
                  />
                  <RivalPicker rivals={rivals} actions={actions} />
                  <RivalPersonalityPicker personality={rivalPersonality} actions={actions} />
                  <TimeLimitPicker minutes={matchMinutes} actions={actions} prefix="menu" />
                  <TutorialSwitch guide={guide} actions={actions} />
                </div>
              </>
            )}
          </div>
        </aside>
      )}

      {/* Region C: Top-Right Compact Warden Crest Pill over open 3D canvas */}
      <div class="panel warden-crest-pill" data-testid="menu-warden-pill">
        <button
          type="button"
          class="quiet warden-pill-account"
          onClick={() => actions.openPanel('account')}
          title="Your Warden profile, account and match record"
          data-testid="menu-account"
          style={{ '--paragon-accent': paragonTheme.accent }}
        >
          <Portrait id={paragon} />
          <span class="warden-pill-info">
            <span class="warden-pill-row">
              <strong data-testid="menu-warden">{account.name}</strong>
              <span class="warden-paragon-chip">
                Lv.{wardenLevel.level} · {paragonTheme.shortName} R{paragonRank}
              </span>
            </span>
            <small>
              ⚡ {amount(fleetPower)} · {amount(chronicle.crowns)} ☀ · {amount(chronicle.dust)} ✧ ·{' '}
              {keepingInShort(account)}
            </small>
          </span>
        </button>
        <button
          type="button"
          class={drawerTab !== null ? 'quiet warden-pill-toggle on' : 'quiet warden-pill-toggle'}
          aria-expanded={drawerTab !== null}
          onClick={() => setDrawerTab((current) => (current === null ? 'play' : null))}
          data-testid="menu-staging-toggle"
        >
          {drawerTab === null ? 'Loadout & Modes' : 'Hide Staging'}
        </button>
      </div>
    </div>
  );
});

/**
 * Who and what the game is made with. The licence of the tool that shaped the
 * characters asks that what it made is said to be machine generated wherever
 * the public sees it, and that no link with its maker is implied. The whole
 * list, with every licence, is `docs/licences.md`.
 */
export const CreditsPanel = memo(function CreditsPanel({ actions }: { actions: UiActions }) {
  return (
    <Modal title="Credits" testid="credits" wide onClose={() => actions.closePanel()}>
      <div class="scroll">
        <h3>The characters</h3>
        <p data-testid="credits-characters">
          The bodies of the troops and of the Paragon are machine generated. They were made with
          Tencent Hunyuan3D-2 from our own concept images, which were made with Stable Diffusion XL,
          and then cleaned, painted, rigged and animated by our own tools. The pictures on the cards
          are drawn from the same models.
        </p>
        <p data-testid="credits-no-link">
          Neither Tencent nor Stability AI has any part in this game, and neither endorses it.
        </p>
        <h3>The world</h3>
        <p>
          The islands, the buildings and the walls are built by our own tools. The grain of the
          ground, the stone, the timber and the roofs comes from public domain (CC0) textures by
          Poly Haven and ambientCG.
        </p>
        <h3>The sound and the music</h3>
        <p data-testid="credits-sound">
          Every sound and every note is made by the game itself as it plays, from our own recipes
          and our own score. Nothing is recorded and nothing is borrowed.
        </p>
        <p data-testid="credits-voices">
          The voices of the announcer and of Orrin Vale are machine generated. Their words are our
          own. They were spoken by Kokoro, an open voice model, in voices blended for this game. No
          person's voice was recorded or copied.
        </p>
        <h3>Everything else</h3>
        <p>
          The rules, the names, the interface and the effects are our own work. The full list, with
          every licence, is kept with the game's source in docs/licences.md.
        </p>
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

const OUTCOMES: Record<MatchOverModel['outcome'], readonly [string, string]> = {
  won: ['Victory', 'You hold the most Renown. The sky is yours.'],
  lost: ['Defeat', 'Your rival holds the most Renown.'],
  drawn: ['A draw', 'Nobody pulled ahead.'],
};

/** What each award is for, as the scoreboard names it. */
const AWARD_NAMES: Record<AwardKind, string> = {
  sigils: 'Most Sigils',
  destroyed: 'Most buildings brought down',
  loot: 'Most loot carried home',
  cleanDefenses: 'Most clean defenses',
};

/** The same for a match in teams, where a side is two Wardens. */
const TEAM_OUTCOMES: Record<MatchOverModel['outcome'], string> = {
  won: 'Your team holds the most Renown. The sky is yours.',
  lost: 'The other team holds the most Renown.',
  drawn: 'Neither team pulled ahead.',
};

function wardenName(
  entry: { readonly seat: number; readonly local: boolean; readonly partner?: boolean },
  names: SeatNames,
): string {
  if (entry.local) return 'You';
  if (entry.partner !== true) return seatName(entry.seat, names);
  // In a match with other people the partner is a person with a name.
  return names === null ? 'Your partner' : `${seatName(entry.seat, names)}, your partner`;
}

/** The sentence under the title: who came out ahead, named when it was not the player. */
function outcomeLine(model: MatchOverModel, names: SeatNames): string {
  const leader = model.standings[0];
  if (model.outcome !== 'lost' || leader === undefined) {
    return model.teams ? TEAM_OUTCOMES[model.outcome] : OUTCOMES[model.outcome][1];
  }
  // Whoever won has a name: a team by its Wardens, one among several by theirs.
  const winners = model.standings.slice(0, Math.max(1, leader.teamRows));
  if (winners.length > 1) {
    return `${winners.map((entry) => wardenName(entry, names)).join(' and ')} hold the most Renown between them.`;
  }
  if (model.teams) return TEAM_OUTCOMES.lost;
  // In a duel against the computer the one other Warden is just "your rival".
  return model.standings.length > 2 || names !== null
    ? `${wardenName(leader, names)} holds the most Renown.`
    : OUTCOMES.lost[1];
}

/** A short note explaining whether the match ended early by Renown goal or at the time limit. */
function endReasonLine(model: MatchOverModel): string | null {
  if (model.endReason === 'renownTarget' && model.renownTarget !== null) {
    return `Renown goal (${model.renownTarget}) reached!`;
  }
  if (model.endReason === 'timeUp') {
    return 'Time limit reached — winner decided by Renown.';
  }
  return null;
}

/** A row of the scoreboard: the player's own stands out, and a team's rows hold together. */
function standingClass(
  entry: MatchOverModel['standings'][number],
  teams: boolean,
): string | undefined {
  // Where Wardens fight alone the player's row is lit. In teams it is their team's two rows.
  if (!teams) return entry.local ? 'local' : undefined;
  const names = [
    entry.local || entry.partner ? 'own-team' : '',
    entry.local ? 'you' : '',
    entry.teamRows > 1 ? 'team-first' : '',
    entry.teamRows === 0 ? 'team-next' : '',
  ].filter((name) => name !== '');
  return names.length === 0 ? undefined : names.join(' ');
}

/** How a match ended: the scoreboard, the awards and the way on. */
export function MatchOver({
  model,
  live,
  chronicle = emptyChronicle(),
  receipt = null,
  actions,
}: {
  model: MatchOverModel;
  /** True after a match with other people: another one starts in the "Play online" window. */
  live: boolean;
  chronicle?: WardenChronicle;
  receipt?: MatchRewardReceipt | null;
  actions: UiActions;
}) {
  const [title] = OUTCOMES[model.outcome];
  const names = useContext(Names);
  const line = outcomeLine(model, names);
  const reason = endReasonLine(model);
  const kicker =
    model.outcome === 'won'
      ? 'Sky Sovereignty'
      : model.outcome === 'lost'
        ? 'Match Concluded'
        : 'Stalemate';
  return (
    <Modal title={title} testid="match-over" tone={model.outcome} kicker={kicker}>
      <BrassCrest className="match-over-crest" />
      <p data-testid="match-outcome">{line}</p>
      {reason === null ? null : (
        <p class="dim small" data-testid="match-end-reason">
          {reason}
        </p>
      )}
      <table class="standings" data-testid="standings">
        <thead>
          <tr>
            <th scope="col" class="who" colSpan={2}>
              Warden
            </th>
            <th
              scope="col"
              title={
                model.teams
                  ? 'The match score. Partners share theirs: the number is what their team holds.'
                  : 'The match score'
              }
            >
              Renown
            </th>
            <th scope="col" title="Raids their skyship flew">
              Raids
            </th>
            <th scope="col" title="Sigils their raids earned">
              Sigils
            </th>
            <th scope="col" title="Buildings their raids brought down">
              Buildings
            </th>
            <th
              scope="col"
              title="Skystone, Aether and Starshards their raids took, added together"
            >
              Loot
            </th>
            <th scope="col" title="Raids on their stronghold that earned no Sigil">
              Defended
            </th>
          </tr>
        </thead>
        <tbody>
          {model.standings.map((entry) => (
            <tr
              key={entry.seat}
              class={standingClass(entry, model.teams)}
              data-testid={`standing-${entry.seat}`}
            >
              {entry.teamRows === 0 ? null : (
                <td
                  class={`place${entry.place <= 3 ? ` place-${entry.place}` : ''}`}
                  rowSpan={entry.teamRows}
                >
                  {entry.place}
                </td>
              )}
              <th scope="row" class="who">
                <span>
                  <SeatEmblem seat={entry.seat} />
                  {wardenName(entry, names)}
                </span>
              </th>
              {entry.teamRows === 0 ? null : (
                <td
                  class="renown"
                  rowSpan={entry.teamRows}
                  title={
                    entry.teamRows > 1 ? 'What the two partners earned, added together' : undefined
                  }
                  data-testid={`standing-renown-${entry.seat}`}
                >
                  {entry.teamRenown}
                </td>
              )}
              <td>{entry.raids}</td>
              <td>{entry.sigils}</td>
              <td>{entry.destroyed}</td>
              <td>{amount(entry.loot)}</td>
              <td>{entry.cleanDefenses}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {model.awards.length === 0 ? null : (
        <ul class="awards" aria-label="Awards" data-testid="awards">
          {model.awards.map((award) => (
            <li key={award.kind} data-testid={`award-${award.kind}`}>
              <span class="star" aria-hidden="true">
                ★
              </span>
              <strong>{AWARD_NAMES[award.kind]}</strong>
              <span class="dim">
                {wardenName(award, names)}, with {amount(award.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {receipt === null ? null : (
        <div class="result-chronicle match-chronicle" data-testid="match-chronicle">
          {receipt.leveledUp ? (
            <div class="result-levelup" data-testid="match-levelup">
              ★ WARDEN LEVEL UP! Lv. {receipt.oldLevel} → Lv. {receipt.newLevel} (+1 Talent Point ·
              +1 Gilded Key!)
            </div>
          ) : null}
          <div class="result-loot-pills">
            <span class="loot-pill xp">+{amount(receipt.xpGained)} Warden XP</span>
            <span class="loot-pill gold">+{amount(receipt.crownsGained)} ☀ Crowns</span>
            <span class="loot-pill aether">+{amount(receipt.dustGained)} ✧ Dust</span>
            {receipt.keysGained.ironwood > 0 ? (
              <span class="loot-pill key">+{receipt.keysGained.ironwood} Ironwood Key</span>
            ) : null}
            {receipt.keysGained.gilded > 0 ? (
              <span class="loot-pill key gilded">+{receipt.keysGained.gilded} Gilded Key</span>
            ) : null}
            {receipt.keysGained.mythic > 0 ? (
              <span class="loot-pill key mythic">+{receipt.keysGained.mythic} Mythic Key</span>
            ) : null}
          </div>
          {receipt.firstWinBonus ? (
            <p class="small result-bonus-note" data-testid="match-first-win">
              ★ Daily First-Victory 2× Starfire &amp; XP Bonus Applied!
            </p>
          ) : null}
          {(() => {
            const lv = wardenLevelSummary(chronicle.xp);
            return (
              <div class="result-warden-progress">
                <div class="result-warden-head">
                  <strong>
                    Warden Lv. {lv.level} · {lv.title}
                  </strong>
                  <span class="dim small">
                    {lv.nextLevelXp > 0
                      ? `${amount(lv.currentLevelXp)} / ${amount(lv.nextLevelXp)} XP`
                      : `${amount(lv.xp)} XP · Max Warden Level`}
                  </span>
                </div>
                <div class="warden-xp-track">
                  <Bar share={lv.progress} />
                </div>
              </div>
            );
          })()}
        </div>
      )}
      {model.bestRaid === null ? null : (
        <p class="dim best" data-testid="best-raid">
          The best raid: {bestRaidInWords(model.bestRaid, names)}
        </p>
      )}
      <div class="row">
        <button
          type="button"
          class="primary"
          onClick={() => actions.restart()}
          data-testid="match-again"
          data-start="true"
        >
          {live ? 'Play online again' : 'Play again'}
        </button>
        {receipt !== null &&
        receipt.keysGained.ironwood + receipt.keysGained.gilded + receipt.keysGained.mythic > 0 ? (
          <button
            type="button"
            onClick={() => actions.openPanel('vault')}
            data-testid="match-open-vault"
          >
            Open Vault Chest
          </button>
        ) : null}
        {model.bestRaid === null ? null : (
          <button
            type="button"
            onClick={() => actions.watchBestRaid()}
            data-testid="watch-best"
            title="Plays that raid again from its start. You move the camera."
          >
            Watch the best raid
          </button>
        )}
        <button type="button" onClick={() => actions.toMenu()} data-testid="match-menu">
          Main menu
        </button>
      </div>
    </Modal>
  );
}

export function PauseMenu({
  building,
  match,
  live,
  replay,
  actions,
}: {
  /** True on the build screen. */
  building: boolean;
  /** True in a match, which is started again as a whole. */
  match: boolean;
  /** True in a match with other people, which nobody can hold or start again. */
  live: boolean;
  /** True while the replay of a raid plays. */
  replay: boolean;
  actions: UiActions;
}) {
  return (
    <Modal
      title={live && !replay ? 'Menu' : 'Paused'}
      testid="pause-menu"
      onClose={() => actions.closePanel()}
    >
      {live && !replay ? (
        <p class="dim" data-testid="pause-live">
          The match goes on while this window is open.
        </p>
      ) : null}
      <div class="stack">
        <button
          type="button"
          class="primary"
          onClick={() => actions.closePanel()}
          data-testid="resume"
        >
          {replay ? 'Back to the replay' : 'Back to the game'}
        </button>
        {replay ? (
          <button type="button" onClick={() => actions.leaveReplay()} data-testid="pause-leave">
            Back to the scoreboard
          </button>
        ) : live ? null : match ? (
          <button type="button" onClick={() => actions.restart()} data-testid="pause-restart">
            Start the match again
          </button>
        ) : building ? null : (
          <button type="button" onClick={() => actions.restart()} data-testid="pause-restart">
            Start the raid again
          </button>
        )}
        <button type="button" onClick={() => actions.openPanel('codex')} data-testid="pause-codex">
          Field Codex
        </button>
        <button type="button" onClick={() => actions.openPanel('help')}>
          How to play
        </button>
        <button
          type="button"
          onClick={() => actions.openPanel('settings')}
          data-testid="pause-settings"
        >
          Settings
        </button>
        <PauseQuitButton live={live && !replay} onQuit={() => actions.toMenu()} />
      </div>
    </Modal>
  );
}

function PauseQuitButton({ live, onQuit }: { live: boolean; onQuit: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);
  useEffect(() => {
    confirmingRef.current = confirming;
    if (!confirming) return;
    const timer = window.setTimeout(() => {
      confirmingRef.current = false;
      setConfirming(false);
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [confirming]);
  return (
    <button
      type="button"
      class={confirming ? 'danger' : undefined}
      onClick={() => {
        if (!live || confirmingRef.current) {
          confirmingRef.current = false;
          setConfirming(false);
          onQuit();
        } else {
          confirmingRef.current = true;
          setConfirming(true);
        }
      }}
      data-testid="pause-quit"
    >
      {live ? (confirming ? 'Confirm: Leave the match now?' : 'Leave the match') : 'Main menu'}
      {live ? (
        <small>
          {confirming
            ? 'Click again to confirm — leaving early counts as a forfeit'
            : 'The match server plays your seat from there'}
        </small>
      ) : null}
    </button>
  );
}

const MOUSE: readonly (readonly [string, string])[] = [
  ['Left click', 'Place, land or cast'],
  ['Left drag', 'Paint walls. From a landing spot, point the squad at its first target'],
  ['Shift and left drag', 'Land several squads in a line'],
  ['Right click', 'Order your Paragon, or put away what is in hand'],
  ['Middle drag, or Alt and left drag', 'Turn and tilt the camera'],
  ['Left drag on open ground', 'Turn and tilt the camera, when nothing is in hand'],
  ['Wheel', 'Zoom toward the pointer'],
  ['Screen edges', 'Pan'],
];

/** The groups of the controls list, in the order they are shown. */
export const ACTION_GROUPS: readonly ActionGroup[] = [
  'Camera',
  'Picking',
  'Building',
  'Paragon',
  'Invocations',
  'Warden powers',
  'Getting around',
];

/** The keys of an action, written out: `W or ↑`. */
export function keysText(bindings: Bindings, action: string): string {
  const keys = keysOf(bindings, action);
  return keys.length === 0 ? 'Not set' : keys.map(keyLabel).join(' or ');
}

/** The choices that win raids, from the game data: they do not change during a match. */
const CHOICES = winningChoices(GAME_DATA);

export const HelpPanel = memo(function HelpPanel({
  bindings,
  actions,
}: {
  bindings: Bindings;
  actions: UiActions;
}) {
  return (
    <Modal title="How to play" testid="help" wide onClose={() => actions.closePanel()}>
      <div class="scroll">
        <h3>The match in short</h3>
        <p data-testid="help-short">
          Every Warden has an island. Build it up, train troops, and raid the other Wardens to bring
          down their buildings and carry off their loot. Raids earn Renown. When the clock at the
          top runs out, whoever holds the most Renown wins. The guide in the corner says what to do
          next, one step at a time. Settings turns it on and off.
        </p>
        <ul>
          <li>
            <strong>Founding</strong> is a three minute truce at the start: nobody can raid. Build a
            Quarry, an Aether Well and a War Hall, put up defenses and walls, then train troops.
          </li>
          <li>
            <strong>Open war</strong>: raids are open. Raid when your army is ready, and defend when
            a rival comes. Your defenses shoot by themselves, and your Warden powers help them.
          </li>
          <li>
            <strong>Starfall</strong> is the last part of the match: every Renown earned counts
            double.
          </li>
        </ul>
        <p>
          Skystone pays for buildings, and Aether pays for troops. Quarries and Aether Wells make
          them, and Vaults and Cisterns hold more. Click a troop in the Army list to train a squad
          at the War Hall. Raise your Starheart, the crystal in the middle of your island, to the
          next tier for new buildings and troops.
        </p>
        <h3>Choices that win</h3>
        <p>
          The guide gives a tip when one of these fits the moment: which troops to train for a
          rival, which to land first, and what your stronghold lacks.
        </p>
        <ul data-testid="help-choices">
          {CHOICES.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <h3>The raid</h3>
        <p>
          Pick a squad card, then click the sandy ring around the island to drop it. The squad falls
          as a comet and fights on its own: each kind of troop goes for what it is best against. To
          steer a landing, drag from the landing spot to a building, and the squad goes there first.
          A troop that only mends, such as the Mendwing, fights nothing: it keeps by your wounded
          troops, takes a spot and not a building as its first target, and cannot keep a raid going
          by itself.
        </p>
        <p>
          Every card shows its troop. The small sign on the corner of the picture says what that
          kind of troop does:
        </p>
        <ul class="legend" data-testid="sign-legend">
          {ROLE_SIGNS.map((sign) => (
            <li key={sign}>
              <span class="sign">
                <RoleSignIcon sign={sign} />
              </span>
              {SIGN_MEANINGS[sign]}
            </li>
          ))}
        </ul>
        <p>
          Your Paragon lands the same way, once in a raid. Right click the ground to send the
          Paragon there, or right click a building to attack it. Each of the Paragon's powers has a
          key of its own. A power that needs a target waits for a click, and reaches only as far as
          the ring drawn around the Paragon. An Invocation is cast from the skyship: pick its card,
          then click where it should fall.
        </p>
        <p>
          A raid earns up to three Sigils. Breach: half the structures destroyed. Heartfall: the
          Starheart destroyed. Ruin: everything destroyed. A stronghold with fewer than half the
          buildings its tier allows is barely built: a raid there earns Renown for two Sigils at
          most, or for one if it has fewer than a quarter. The sky chart says so on its card.
        </p>
        <h3>The stronghold</h3>
        <p>
          Pick a piece from the drawer and click the grid to place it. Walls are painted: press and
          drag. Click a structure to select it, drag it to move it, and use Remove to take it off
          the island. Save the layout as a blueprint, then raid it yourself to find its weak side.
        </p>
        <p>
          The drawer shows one kind of piece at a time. Click a tab along its bottom edge to see
          another kind, or step through them with {keysText(bindings, 'prevDrawerTab')} and{' '}
          {keysText(bindings, 'nextDrawerTab')}. The number keys pick from the tab that is open.
        </p>
        <h3>The skirmish</h3>
        <p>
          A skirmish is a short match against one rival, played for Renown. Everything costs
          Skystone or Aether, shown on its card, and a building takes one of your Wisps until it is
          finished. A Quarry gathers Skystone and an Aether Well gathers Aether, and a Stone Vault
          or an Aether Cistern lets you hold more. Click the Starheart and choose Ascend to reach
          the next tier, which brings a bigger army, more buildings and new troops.
        </p>
        <p>
          If you saved a blueprint in the builder, the match follows it: Build next, or{' '}
          {keysText(bindings, 'buildNext')}, builds the next piece of it that you can pay for and
          have a Wisp for, where the blueprint has it. A building you started the match with is
          moved to its place instead. You can still place and move anything by hand.
        </p>
        <p>
          Build a War Hall, then train squads from the Army list. The sky chart under it shows your
          rival: its Renown, the squads it has ready, and the loot a raid would carry home. When the
          Founding truce ends, its Raid button sends your skyship: it scouts first, then your squads
          can land. Your Paragon lives at your Paragon Sanctum and guards your stronghold. The
          skyship takes your Paragon along, with your squads or alone, and a Paragon that falls is
          back at the Sanctum after a while. A stronghold that has just been raided is behind its
          Aegis shield for a while. Every Sigil a raid earns is one Renown, unless the stronghold
          was barely built. Survivors fly home and are ready again after a rest.{' '}
          {keysText(bindings, 'swapView')} swaps between your stronghold and your raid. Whoever
          holds the most Renown when the clock runs out wins. The scoreboard at the end offers the
          best raid of the match to watch again.
        </p>
        <p>
          A free-for-all is the same match among four Wardens, each for themselves. The sky chart
          has a card for each of the others, and your skyship goes to whichever you choose. A
          stronghold can be under one raid at a time, and the log tells you who raids whom.
        </p>
        <p>
          A team match is two against two. You and your partner share your Renown: the top bar and
          the scoreboard show one number for each team. The sky chart has a card for your partner
          that says what they are doing. While your partner is raiding a rival, the button on that
          rival's card reads Join: your skyship lands on the same stronghold, the loot is split
          evenly and each Sigil counts for both of you. In a raid you share, each of you can land up
          to half your army, and Retreat takes only you home: the raid goes on for your partner.
          While a rival raids your partner, your partner's card has a button, Help defend it. It
          shows you their stronghold, where your own three Warden powers work as they do at home,
          for your own Aether. {keysText(bindings, 'swapView')} takes you home again, and so does
          the end of the raid. Your partner's card also shows their Garrison Hall, and their siege
          unit when they have one. The small pictures under each are your ready squads: click one to
          send that squad over. It leaves your army for good. In the hall it comes out to fight when
          raiders come close, and in the siege unit it rides along on your partner's next raid.
        </p>
        <p>
          Traps stay hidden until a raider steps on them. One that has gone off waits for you to
          re-arm it, for a little Skystone, once the raid is over. A Launch Plate throws raiders the
          way its arrow points: {keysText(bindings, 'rotatePiece')} turns it. From tier II, click
          your Invocation Forge to prepare Invocations for your next raid, and your Research Spire
          to raise your troops and Invocations a level. From tier III, click your Garrison Hall to
          send ready squads inside: they stay to defend, and come out when raiders come close. From
          tier V you can train a Siege Tortoise. It takes no room in your army, and you can have one
          at a time. Once it stands ready, send one squad aboard from the stronghold panel: that
          squad rides along on the raid, and comes out to fight where the Siege Tortoise falls.
        </p>
        <p>
          When the rival raids you, nothing can be built until the raid is over, and the drawer
          holds your three Warden powers instead. Each costs Aether and then needs a rest.{' '}
          {keysText(bindings, 'wardenPower1')} is Mend, which repairs a building.{' '}
          {keysText(bindings, 'wardenPower2')} is Ward, which keeps a building from harm for a
          moment. {keysText(bindings, 'wardenPower3')} is Thunderclap, which stuns the raiders in a
          small circle. Pick one, then click the building or the spot. Your Paragon fights beside
          them if it is at home: right click a raider to send it there, or open ground to move it,
          and aim its powers with their cards or keys, as on a raid. If you are away on a raid of
          your own when the rival comes, a marker at the edge of the screen says so:{' '}
          {keysText(bindings, 'jumpToAlert')} or a click on it brings you home.
        </p>
        <h3>Mouse</h3>
        <dl class="keys">
          {MOUSE.map(([input, meaning]) => (
            <Fragment key={input}>
              <dt>{input}</dt>
              <dd>{meaning}</dd>
            </Fragment>
          ))}
        </dl>
        {ACTION_GROUPS.map((group) => (
          <Fragment key={group}>
            <h3>{group}</h3>
            <dl class="keys">
              {ACTIONS.filter((entry) => entry.group === group).map((entry) => (
                <Fragment key={entry.id}>
                  <dt>{keysText(bindings, entry.id)}</dt>
                  <dd>{entry.label}</dd>
                </Fragment>
              ))}
            </dl>
          </Fragment>
        ))}
        <p class="dim">Every key can be changed in Settings.</p>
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
