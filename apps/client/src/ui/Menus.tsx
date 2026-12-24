/**
 * Sunlit Sky-Atlas menus:
 * - `Modal`: focus-trapped dialog with Law 2 pointer-vs-keyboard focus return
 * - `MainMenu`: borderless live-canvas 4-item rail (zero open drawer on frame 1)
 * - `PauseMenu`: crisp 1–2 word imperative actions
 * - `HelpPanel`: 3-tab visual Quick Guide (Basics · Icons · Controls)
 * - `MatchOver` & `CreditsPanel`
 */
import { Fragment, type ComponentChildren } from 'preact';
import { memo } from 'preact/compat';
import { useContext, useEffect, useId, useRef, useState } from 'preact/hooks';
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
  CAMPAIGN_MISSIONS,
  bossesDefeated,
  emptyCampaignProgress,
  isMissionUnlocked,
  missionsInBiome,
  totalCampaignStars,
  type CampaignProgress,
} from '../game/campaign.ts';
import {
  availableTalentPoints,
  emptyChronicle,
  hasDailyFirstWin,
  todayKey,
  unclaimedRewardCount,
  wardenLevelSummary,
  wardenPowerScore,
  type MatchRewardReceipt,
  type WardenChronicle,
} from '../game/chronicle.ts';
import { CAMPAIGN_ACTS } from '../game/story.ts';
import { emptyMasteryProgress, masterySummaryFor, type MasteryProgress } from '../game/mastery.ts';
import { PARAGON_THEMES, type ParagonId } from '../game/paragons.ts';
import { RIVAL_NAMES } from '../game/rivals.ts';
import {
  RIVAL_LEVELS,
  RIVAL_PERSONALITY_CHOICES,
  type RivalLevel,
  type RivalPersonalityChoice,
} from '../game/settings.ts';
import type { QualityName } from '../game/stage.ts';
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import { BrassCrest, CornerFiligree } from './Filigree.tsx';
import { amount } from './format.ts';
import {
  ArmoryIcon,
  ChevronRightIcon,
  CitadelIcon,
  ClockIcon,
  CodexIcon,
  CrownSunIcon,
  DustSparkIcon,
  HelpIcon,
  KeyIcon,
  MapIcon,
  MultiplayerIcon,
  PlayIcon,
  PowerBoltIcon,
  RoleSignIcon,
  SeatEmblem,
  SettingsIcon,
  SigilIcon,
  StarBadgeIcon,
  TargetIcon,
} from './Icons.tsx';
import type { AwardKind, MatchOverModel } from './match-over.ts';
import { Names, seatName, type SeatNames } from './names.ts';
import { Portrait } from './Portrait.tsx';
import { bestRaidInWords } from './replay.ts';
import { ROLE_SIGNS, SIGN_MEANINGS } from './signs.ts';
import { getSharedInputTracker, isNativeArrowKeyTarget, type InputGlyphKind } from './ui-kit.ts';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A focus-trapped dialog with Law 2 pointer-vs-keyboard focus return. */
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
    const tracker = getSharedInputTracker();
    const openedByPointer = tracker.getLastModality() === 'pointer';
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel !== null && !panel.contains(document.activeElement)) {
      const first = panel.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel).focus({ preventScroll: true });
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (panel === null) return;
      if (isNativeArrowKeyTarget(event.target, event.key)) return;
      if (event.key !== 'Tab') return;
      const modals = document.querySelectorAll('.panel.modal');
      if (modals.length > 0 && modals[modals.length - 1] !== panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getClientRects().length > 0,
      );
      if (items.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) return;
      event.preventDefault();
      const active = document.activeElement;
      const index = active instanceof HTMLElement ? items.indexOf(active) : -1;
      if (index === -1) {
        (event.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }
      const next = (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next]?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      // Law 2: Pointer-opened overlays blur back to the live world unless another menu sits beneath.
      const remainingModal = document.querySelector('.panel.modal');
      if (openedByPointer && remainingModal === null) {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        return;
      }
      if (previous !== null && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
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

/** Compact rival difficulty selector (used in Multiplayer Practice tab). */
export function RivalPicker({ rivals, actions }: { rivals: RivalLevel; actions: UiActions }) {
  return (
    <div class="rivals">
      <div role="group" aria-label="Rival difficulty">
        <span class="dim">Rivals</span>
        {RIVAL_LEVELS.map((level) => (
          <button
            key={level}
            type="button"
            class={level === rivals ? 'on' : undefined}
            aria-pressed={level === rivals}
            onClick={() => actions.changeSetting('rivals', level)}
            title={RIVAL_NAMES[level].note}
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

/** Compact match time limit picker (used in Multiplayer Lobby & Practice). */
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
        <span class="dim">
          <ClockIcon /> Time
        </span>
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
        <label class="custom-mins" title={`${MIN_MATCH_MINUTES}–${MAX_MATCH_MINUTES} min`}>
          <input
            type="number"
            min={MIN_MATCH_MINUTES}
            max={MAX_MATCH_MINUTES}
            step={1}
            value={draft}
            aria-label="Custom minutes"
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
          <span class="dim small">m</span>
        </label>
      </div>
      <p class="dim small tnum" data-testid={`${prefix}-time-note`}>
        {minutes}m · {soloGoal} Renown ({teamGoal} in 2v2)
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

export function RivalPersonalityPicker({
  personality,
  actions,
}: {
  personality: RivalPersonalityChoice;
  actions: UiActions;
}) {
  return (
    <div class="rivals" data-testid="menu-personality-picker">
      <div role="group" aria-label="AI Style">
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

/** Inline gilded Brass Astrolabe & Starheart crest for the title lockup. */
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
      <circle
        cx="28"
        cy="28"
        r="25"
        fill="none"
        stroke={`url(#${goldId})`}
        stroke-width="1.35"
        stroke-opacity="0.86"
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
      <path
        d="M28 9L35 23.5L28 36L21 23.5Z"
        fill={`url(#${coreId})`}
        stroke="#fff3d2"
        stroke-width="1.15"
      />
      <path
        d="M11 34L21 29.5L28 39L35 29.5L45 34L36.5 40.5L28 48.5L19.5 40.5Z"
        fill={`url(#${goldId})`}
        stroke="#151b24"
        stroke-width="0.9"
      />
    </svg>
  );
}

const GLYPH_PROMPTS: Record<
  InputGlyphKind,
  { readonly move: string; readonly ok: string; readonly back: string }
> = {
  kbm: { move: 'W/S', ok: 'Enter', back: 'Esc' },
  xbox: { move: 'LS', ok: 'A', back: 'B' },
  dualsense: { move: 'LS', ok: 'Cross', back: 'Circle' },
  switch: { move: 'LS', ok: 'A', back: 'B' },
  touch: { move: 'Tap', ok: 'Select', back: 'Close' },
};

export const MainMenu = memo(function MainMenu({
  paragon,
  account,
  campaign = emptyCampaignProgress(),
  mastery = emptyMasteryProgress(),
  chronicle = emptyChronicle(),
  actions,
}: {
  hasBlueprint?: boolean;
  paragon: ParagonId;
  rivals?: RivalLevel;
  rivalPersonality?: RivalPersonalityChoice;
  matchMinutes?: number;
  guide?: boolean;
  account: AccountModel;
  campaign?: CampaignProgress;
  mastery?: MasteryProgress;
  chronicle?: WardenChronicle;
  expeditionBestStage?: number;
  software?: boolean;
  quality?: QualityName;
  actions: UiActions;
}) {
  const [glyph, setGlyph] = useState<InputGlyphKind>(() => getSharedInputTracker().getGlyph());

  useEffect(() => getSharedInputTracker().subscribe(setGlyph), []);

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
  const armoryBadges = talentPts + vaultBadges;

  // Golden-path single-player mission: next unlocked uncleared island (or Island 1).
  const frontierMission =
    CAMPAIGN_MISSIONS.find(
      (mission) =>
        isMissionUnlocked(mission.id, campaign) && (campaign.stars[mission.id] ?? 0) === 0,
    ) ?? CAMPAIGN_MISSIONS[0];
  const hasProgress = campaignStars > 0;
  const playLabel = hasProgress ? 'Continue' : 'Play';
  const playMeta =
    frontierMission === undefined
      ? 'Campaign'
      : `Island ${frontierMission.index} · ${frontierMission.name}`;
  const prompts = GLYPH_PROMPTS[glyph];

  return (
    <div class="menu-shell" data-drawer="closed">
      <div class="title-scrim-left" aria-hidden="true" />

      <div class="title-safe-clamp">
        <div class="title-top-row">
          <div class="panel warden-crest-pill atlas-profile-chip" data-testid="menu-warden-pill">
            <button
              type="button"
              class="quiet warden-pill-account"
              onClick={() => actions.openPanel('account')}
              title="Warden Profile"
              data-testid="menu-account"
              style={{ '--paragon-accent': paragonTheme.accent }}
            >
              <Portrait id={paragon} />
              <span class="warden-pill-info">
                <span class="warden-pill-row">
                  <strong data-testid="menu-warden">{account.name}</strong>
                  <span class="warden-paragon-chip tnum">Lv.{wardenLevel.level}</span>
                </span>
                <span class="atlas-profile-stats tnum">
                  <span class="atlas-stat-chip" title="Fleet Power">
                    <PowerBoltIcon />
                    {amount(fleetPower)}
                  </span>
                  <span class="atlas-stat-chip gold" title="Starfire Crowns">
                    <CrownSunIcon />
                    {amount(chronicle.crowns)}
                  </span>
                  <span class="atlas-stat-chip aether" title="Astral Dust">
                    <DustSparkIcon />
                    {amount(chronicle.dust)}
                  </span>
                </span>
              </span>
            </button>
          </div>
        </div>

        <nav class="panel menu menu-blade atlas-rail" aria-label="Main menu" data-testid="menu">
          <div class="atlas-lockup">
            <div class="atlas-lockup-row">
              <ShatterskyCrest />
              <h1 class="atlas-wordmark">Shattersky</h1>
            </div>
            <div class="atlas-rule" aria-hidden="true">
              <span />
              <i />
              <span />
            </div>
          </div>

          <div class="atlas-nav" role="group" aria-label="Primary destinations">
            <div class="atlas-play-row">
              <button
                type="button"
                class="atlas-cmd atlas-cmd--hero"
                onClick={() => {
                  if (frontierMission !== undefined) {
                    actions.launchCampaignMission(frontierMission.id, 'standard');
                  } else {
                    actions.playProvingGround();
                  }
                }}
                data-testid="menu-play"
                data-start="true"
              >
                <PlayIcon />
                <span class="atlas-cmd-stack">
                  <span>{playLabel}</span>
                  <span class="atlas-cmd-meta">{playMeta}</span>
                </span>
                {firstWinReady ? (
                  <span class="atlas-badge-pip hot" data-testid="first-win-badge">
                    2×
                  </span>
                ) : (
                  <ChevronRightIcon className="atlas-cmd-chevron" />
                )}
              </button>
              <button
                type="button"
                class="atlas-map-btn"
                onClick={() => actions.openPanel('campaign')}
                title="Campaign Archipelago Map"
                aria-label="Campaign Map"
                data-testid="menu-campaign"
              >
                <MapIcon />
                <span>Map</span>
                {readyMilestones > 0 ? (
                  <span class="atlas-badge-pip hot" data-testid="menu-campaign-chests">
                    {readyMilestones}
                  </span>
                ) : null}
              </button>
            </div>

            <button
              type="button"
              class="atlas-cmd"
              onClick={() => actions.openPanel('online')}
              data-testid="menu-online"
            >
              <MultiplayerIcon />
              <span>Multiplayer</span>
              <ChevronRightIcon className="atlas-cmd-chevron" />
            </button>

            <button
              type="button"
              class="atlas-cmd"
              onClick={() => actions.openBuilder()}
              data-testid="menu-build"
            >
              <CitadelIcon />
              <span>Citadel</span>
              <ChevronRightIcon className="atlas-cmd-chevron" />
            </button>

            <button
              type="button"
              class="atlas-cmd"
              onClick={() => actions.openPanel('armory')}
              data-testid="menu-armory"
            >
              <ArmoryIcon />
              <span>Armory</span>
              {armoryBadges > 0 ? (
                <span class="atlas-badge-pip">{armoryBadges}</span>
              ) : (
                <ChevronRightIcon className="atlas-cmd-chevron" />
              )}
            </button>
          </div>

          <div class="atlas-util-bar" role="group" aria-label="Utilities">
            <button
              type="button"
              class="atlas-util-btn"
              onClick={() => actions.openPanel('codex')}
              data-testid="menu-codex"
            >
              <CodexIcon />
              <span>Codex</span>
            </button>
            <button
              type="button"
              class="atlas-util-btn"
              onClick={() => actions.openPanel('settings')}
              data-testid="menu-settings"
            >
              <SettingsIcon />
              <span>Settings</span>
            </button>
            <button
              type="button"
              class="atlas-util-btn"
              onClick={() => actions.openPanel('help')}
              data-testid="menu-help"
            >
              <HelpIcon />
              <span>Guide</span>
            </button>
            <button
              type="button"
              class="atlas-util-btn"
              onClick={() => actions.openPanel('credits')}
              data-testid="menu-credits"
            >
              <span>Credits</span>
            </button>
            <button
              type="button"
              class="atlas-util-btn"
              onClick={() => actions.openPanel('legal')}
              data-testid="menu-legal"
            >
              <span>Privacy</span>
            </button>
          </div>
        </nav>

        <footer class="atlas-glyph-bar" aria-label="Menu controls">
          <span class="atlas-glyph-item">
            <span class="atlas-keycap" aria-hidden="true">
              {prompts.move}
            </span>
            <span>Navigate</span>
          </span>
          <span class="atlas-glyph-item">
            <span class="atlas-keycap" aria-hidden="true">
              {prompts.ok}
            </span>
            <span>Select</span>
          </span>
          <span class="atlas-glyph-item">
            <span class="atlas-keycap" aria-hidden="true">
              {prompts.back}
            </span>
            <span>Back</span>
          </span>
        </footer>
      </div>
    </div>
  );
});

/** Licence-required attribution for machine-generated assets and voices. */
export const CreditsPanel = memo(function CreditsPanel({ actions }: { actions: UiActions }) {
  return (
    <Modal title="Credits" testid="credits" wide onClose={() => actions.closePanel()}>
      <div class="scroll">
        <h3>Characters</h3>
        <p data-testid="credits-characters">
          The bodies of the troops and of the Paragon are machine generated. They were made with
          Tencent Hunyuan3D-2 from our own concept images, which were made with Stable Diffusion XL,
          and then cleaned, painted, rigged and animated by our own tools. The pictures on the cards
          are drawn from the same models.
        </p>
        <p data-testid="credits-no-link">
          Neither Tencent nor Stability AI has any part in this game, and neither endorses it.
        </p>
        <h3>World</h3>
        <p>
          Islands, buildings and walls are built with our own tools. Surface grain uses public
          domain (CC0) textures by Poly Haven and ambientCG.
        </p>
        <h3>Sound &amp; Voices</h3>
        <p data-testid="credits-sound">
          Sound effects and music are synthesized live by the game engine.
        </p>
        <p data-testid="credits-voices">
          The voices of the announcer and of Orrin Vale are machine generated with Kokoro, an open
          voice model. No person's voice was recorded or copied.
        </p>
        <h3>Source &amp; Licences</h3>
        <p>Full licence list is in docs/licences.md.</p>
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
  won: ['Victory', 'Most Renown'],
  lost: ['Defeat', 'Rival led in Renown'],
  drawn: ['Draw', 'Tied Renown'],
};

const AWARD_NAMES: Record<AwardKind, string> = {
  sigils: 'Most Sigils',
  destroyed: 'Most Destroyed',
  loot: 'Most Loot',
  cleanDefenses: 'Clean Defenses',
};

const TEAM_OUTCOMES: Record<MatchOverModel['outcome'], string> = {
  won: 'Your team led in Renown',
  lost: 'Rival team led in Renown',
  drawn: 'Tied Renown',
};

function wardenName(
  entry: { readonly seat: number; readonly local: boolean; readonly partner?: boolean },
  names: SeatNames,
): string {
  if (entry.local) return 'You';
  if (entry.partner !== true) return seatName(entry.seat, names);
  return names === null ? 'Partner' : `${seatName(entry.seat, names)} (Ally)`;
}

function outcomeLine(model: MatchOverModel, names: SeatNames): string {
  const leader = model.standings[0];
  if (model.outcome !== 'lost' || leader === undefined) {
    return model.teams ? TEAM_OUTCOMES[model.outcome] : OUTCOMES[model.outcome][1];
  }
  const winners = model.standings.slice(0, Math.max(1, leader.teamRows));
  if (winners.length > 1) {
    return `${winners.map((entry) => wardenName(entry, names)).join(' & ')} won`;
  }
  if (model.teams) return TEAM_OUTCOMES.lost;
  return model.standings.length > 2 || names !== null
    ? `${wardenName(leader, names)} won`
    : OUTCOMES.lost[1];
}

function endReasonLine(model: MatchOverModel): string | null {
  if (model.endReason === 'renownTarget' && model.renownTarget !== null) {
    return `Target reached (${model.renownTarget} Renown)`;
  }
  if (model.endReason === 'timeUp') return 'Time expired';
  return null;
}

function standingClass(
  entry: MatchOverModel['standings'][number],
  teams: boolean,
): string | undefined {
  if (!teams) return entry.local ? 'local' : undefined;
  const names = [
    entry.local || entry.partner ? 'own-team' : '',
    entry.local ? 'you' : '',
    entry.teamRows > 1 ? 'team-first' : '',
    entry.teamRows === 0 ? 'team-next' : '',
  ].filter((name) => name !== '');
  return names.length === 0 ? undefined : names.join(' ');
}

export function MatchOver({
  model,
  live,
  chronicle = emptyChronicle(),
  receipt = null,
  actions,
}: {
  model: MatchOverModel;
  live: boolean;
  chronicle?: WardenChronicle;
  receipt?: MatchRewardReceipt | null;
  actions: UiActions;
}) {
  const [title] = OUTCOMES[model.outcome];
  const names = useContext(Names);
  const line = outcomeLine(model, names);
  const reason = endReasonLine(model);
  return (
    <Modal title={title} testid="match-over" tone={model.outcome}>
      <BrassCrest className="match-over-crest" />
      <p data-testid="match-outcome">{line}</p>
      {reason === null ? null : (
        <p class="dim small" data-testid="match-end-reason">
          {reason}
        </p>
      )}
      <table class="standings tnum" data-testid="standings">
        <thead>
          <tr>
            <th scope="col" class="who" colSpan={2}>
              Warden
            </th>
            <th scope="col">Renown</th>
            <th scope="col">Raids</th>
            <th scope="col">Sigils</th>
            <th scope="col">Razed</th>
            <th scope="col">Loot</th>
            <th scope="col">Held</th>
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
                <StarBadgeIcon />
              </span>
              <strong>{AWARD_NAMES[award.kind]}</strong>
              <span class="dim tnum">
                {wardenName(award, names)} · {amount(award.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {receipt === null ? null : (
        <div class="result-chronicle match-chronicle" data-testid="match-chronicle">
          {receipt.leveledUp ? (
            <div class="result-levelup" data-testid="match-levelup">
              <StarBadgeIcon /> Lv.{receipt.oldLevel} → Lv.{receipt.newLevel} (+1 Talent · +1 Gilded
              Key)
            </div>
          ) : null}
          <div class="result-loot-pills tnum">
            <span class="loot-pill xp">+{amount(receipt.xpGained)} XP</span>
            <span class="loot-pill gold">
              <CrownSunIcon /> +{amount(receipt.crownsGained)}
            </span>
            <span class="loot-pill aether">
              <DustSparkIcon /> +{amount(receipt.dustGained)}
            </span>
            {receipt.keysGained.ironwood > 0 ? (
              <span class="loot-pill key">
                <KeyIcon /> +{receipt.keysGained.ironwood} Ironwood
              </span>
            ) : null}
            {receipt.keysGained.gilded > 0 ? (
              <span class="loot-pill key gilded">
                <KeyIcon /> +{receipt.keysGained.gilded} Gilded
              </span>
            ) : null}
            {receipt.keysGained.mythic > 0 ? (
              <span class="loot-pill key mythic">
                <KeyIcon /> +{receipt.keysGained.mythic} Mythic
              </span>
            ) : null}
          </div>
          {receipt.firstWinBonus ? (
            <p class="small result-bonus-note" data-testid="match-first-win">
              <StarBadgeIcon /> 2× First Win Bonus
            </p>
          ) : null}
          {(() => {
            const lv = wardenLevelSummary(chronicle.xp);
            return (
              <div class="result-warden-progress">
                <div class="result-warden-head tnum">
                  <strong>Lv.{lv.level}</strong>
                  <span class="dim small">
                    {lv.nextLevelXp > 0
                      ? `${amount(lv.currentLevelXp)} / ${amount(lv.nextLevelXp)} XP`
                      : `${amount(lv.xp)} XP · MAX`}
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
          Best raid: {bestRaidInWords(model.bestRaid, names)}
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
          {live ? 'Play Again' : 'Rematch'}
        </button>
        {receipt !== null &&
        receipt.keysGained.ironwood + receipt.keysGained.gilded + receipt.keysGained.mythic > 0 ? (
          <button
            type="button"
            onClick={() => actions.openPanel('vault')}
            data-testid="match-open-vault"
          >
            Vault
          </button>
        ) : null}
        {model.bestRaid === null ? null : (
          <button
            type="button"
            onClick={() => actions.watchBestRaid()}
            data-testid="watch-best"
            title="Watch best raid replay"
          >
            Replay
          </button>
        )}
        <button type="button" onClick={() => actions.toMenu()} data-testid="match-menu">
          Main Menu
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
  building: boolean;
  match: boolean;
  live: boolean;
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
        <p class="dim small" data-testid="pause-live">
          Live match running
        </p>
      ) : null}
      <div class="stack">
        <button
          type="button"
          class="primary"
          onClick={() => actions.closePanel()}
          data-testid="resume"
        >
          Resume
        </button>
        {replay ? (
          <button type="button" onClick={() => actions.leaveReplay()} data-testid="pause-leave">
            Scoreboard
          </button>
        ) : live ? null : match || !building ? (
          <button type="button" onClick={() => actions.restart()} data-testid="pause-restart">
            Restart
          </button>
        ) : null}
        <button type="button" onClick={() => actions.openPanel('codex')} data-testid="pause-codex">
          Codex
        </button>
        <button type="button" onClick={() => actions.openPanel('help')}>
          Guide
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
      {live ? (confirming ? 'Confirm Forfeit' : 'Leave Match') : 'Main Menu'}
    </button>
  );
}

const MOUSE: readonly (readonly [string, string])[] = [
  ['Left click', 'Place, land, or cast'],
  ['Left drag', 'Paint walls / steer landing'],
  ['Shift and left drag', 'Deploy squads in a line'],
  ['Right click', 'Move Paragon / cancel'],
  ['Drag ground / Alt-drag', 'Rotate & tilt camera'],
  ['Wheel', 'Zoom'],
];

export const ACTION_GROUPS: readonly ActionGroup[] = [
  'Camera',
  'Picking',
  'Building',
  'Paragon',
  'Invocations',
  'Warden powers',
  'Getting around',
];

export function keysText(bindings: Bindings, action: string): string {
  const keys = keysOf(bindings, action);
  return keys.length === 0 ? 'Not set' : keys.map(keyLabel).join(' or ');
}

type HelpTab = 'basics' | 'icons' | 'controls';

export const HelpPanel = memo(function HelpPanel({
  bindings,
  actions,
}: {
  bindings: Bindings;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<HelpTab>('basics');
  return (
    <Modal title="Quick Guide" testid="help" wide onClose={() => actions.closePanel()}>
      <div class="atlas-tabs" role="tablist" aria-label="Guide sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'basics'}
          class={tab === 'basics' ? 'atlas-tab on' : 'atlas-tab'}
          onClick={() => setTab('basics')}
          data-testid="help-tab-basics"
        >
          Basics
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'icons'}
          class={tab === 'icons' ? 'atlas-tab on' : 'atlas-tab'}
          onClick={() => setTab('icons')}
          data-testid="help-tab-icons"
        >
          Icons
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'controls'}
          class={tab === 'controls' ? 'atlas-tab on' : 'atlas-tab'}
          onClick={() => setTab('controls')}
          data-testid="help-tab-controls"
        >
          Controls
        </button>
      </div>

      <div class="scroll">
        {tab === 'basics' ? (
          <>
            <div class="help-cards" data-testid="help-short">
              <article class="help-card">
                <div class="help-card-head">
                  <CitadelIcon />
                  <span>1. Build</span>
                </div>
                <p>Place quarries, defenses, walls, and a War Hall on your sky-island.</p>
              </article>
              <article class="help-card">
                <div class="help-card-head">
                  <MultiplayerIcon />
                  <span>2. Raid</span>
                </div>
                <p>Pick squads or your Paragon, then click the sandy ring to land.</p>
              </article>
              <article class="help-card">
                <div class="help-card-head">
                  <TargetIcon />
                  <span>3. Win</span>
                </div>
                <p>Destroy 50%, the Starheart, or 100% for 3 Sigils and Renown.</p>
              </article>
            </div>

            <div class="help-phase-row">
              <div class="help-phase-chip">
                <strong>Founding</strong>
                <span>3m build truce</span>
              </div>
              <div class="help-phase-chip">
                <strong>Open War</strong>
                <span>Raid &amp; defend</span>
              </div>
              <div class="help-phase-chip">
                <strong>Starfall</strong>
                <span>2× Renown finale</span>
              </div>
            </div>
          </>
        ) : null}

        {tab === 'icons' ? (
          <>
            <div class="help-phase-row" style={{ marginBottom: '12px' }}>
              <div class="help-phase-chip">
                <strong>
                  <SigilIcon earned /> Breach
                </strong>
                <span>50% razed</span>
              </div>
              <div class="help-phase-chip">
                <strong>
                  <SigilIcon earned /> Heartfall
                </strong>
                <span>Starheart destroyed</span>
              </div>
              <div class="help-phase-chip">
                <strong>
                  <SigilIcon earned /> Ruin
                </strong>
                <span>100% cleared</span>
              </div>
            </div>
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
          </>
        ) : null}

        {tab === 'controls' ? (
          <>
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
          </>
        ) : null}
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
