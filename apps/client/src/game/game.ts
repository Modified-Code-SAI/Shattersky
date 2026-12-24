/**
 * The game client's centre: one object that owns the match in progress, the
 * camera, the controls and what the interface shows.
 *
 * Each frame it steps the simulation, hands the stage its state and events,
 * moves the camera, draws the controls' marks, and, when something the
 * interface shows has changed, hands Preact a fresh `UiModel`.
 */
import { bossTitanById, relicById, type DataIndex, type StructureDef } from '@shattersky/data';
import {
  MS_PER_MINUTE,
  TICK_RATE,
  fixedToFloat,
  type Command,
  type IslandView,
  type LobbyView,
  type PlayerView,
  type RaidView,
  type ServerMessage,
  type SimEvent,
  type TeamPingKind,
} from '@shattersky/protocol';
import { DEMO_REFERENCE, runDemoReference } from '@shattersky/sim';
import { Vector3 } from 'three/webgpu';
import type { Account } from '../account/account.ts';
import { countLayoutSynergies, type SharedStronghold } from '../account/community.ts';
import type { UiActions } from '../ui/actions.ts';
import { aidOf, homeCallOf } from '../ui/defense.ts';
import { homeMapOf } from '../ui/home-map.ts';
import { modeOf } from './modes.ts';
import { carryRoomOf, hasEconomy, resourcesInWords, worksOf } from '../ui/economy.ts';
import { guideOf, type GuideModel, type GuideWorldTarget } from '../ui/guide.ts';
import { matchOverOf } from '../ui/match-over.ts';
import { distinctNames, seatName } from '../ui/names.ts';
import { bestRaidOf, nextReplaySpeed, replayOf, type ReplaySpeed } from '../ui/replay.ts';
import { isSprung } from '../ui/services.ts';
import { roman } from '../ui/format.ts';
import { nextSimSpeed, type SimSpeed } from '../ui/income.ts';
import {
  SIGIL_NAMES,
  buildBuildModel,
  buildRaidModel,
  buildTopBar,
  type BossHudModel,
  type CeremonyModel,
  type CombatFeedItem,
  type CombatFeedTone,
  type ExpeditionHudModel,
  type Graphics,
  type Panel,
  type Screen,
  type SpectatorBannerModel,
  type UiModel,
  type UltimateAuraModel,
  type WorldEventHudModel,
} from '../ui/model.ts';
import { isBuildable, layoutOf, type Blueprint } from './blueprint.ts';
import {
  shellStateOf,
  stepDayTime,
  targetDayTime,
  type CitadelSkyMood,
} from './atmosphere-clock.ts';
import {
  CAMPAIGN_MISSIONS,
  bossesDefeated,
  isMissionUnlocked,
  missionsInBiome,
  totalCampaignStars,
  type CampaignMission,
} from './campaign.ts';
import {
  CHRONICLE_STORAGE_KEY,
  CHEST_CATALOG,
  achievementProgress,
  claimAchievement,
  claimAllVaultRewards,
  claimBiomeMilestone,
  claimDailyContract,
  claimDailyTrialReward,
  claimDailyTribute,
  craftRelic,
  dailyContractsForDay,
  emptyChronicle,
  ensureContractDay,
  equipFactionLoadout,
  investTalent,
  loadChronicle,
  markSceneSeen,
  openVaultChest,
  recordMatchOutcome,
  recordRaidOutcome,
  resetTalents,
  saveChronicle,
  todayKey,
  toggleEquipRelic,
  upgradeForgeSubject,
  type CampaignDifficulty,
  type ChestTier,
  type MatchRewardReceipt,
  type RaidRewardReceipt,
  type RelicFactionId,
  type VaultOpenResult,
  type WardenChronicle,
} from './chronicle.ts';
import { STORY_SCENES, storyMetaForMission, storySceneFor, type StoryScene } from './story.ts';
import { dailySkyTrialForDay, missionForDailyTrial, type DailySkyTrialDef } from './sky-trials.ts';
import { CombatTextPool } from './combat-text.ts';
import {
  ascendEndless,
  createExpeditionRun,
  currentStageSpec,
  loadExpeditionBest,
  onRelicDrafted,
  onStageLost,
  onStageWon,
  saveExpeditionBest,
  toExpeditionView,
  type ExpeditionBest,
  type ExpeditionRun,
} from './expedition-run.ts';
import { equippedSkinFor, masterySummaryFor } from './mastery.ts';
import { isParagonId, PARAGON_IDS, PARAGON_THEMES, type ParagonId } from './paragons.ts';
import { PRESETS, buildPresetLayout, type PresetId } from './presets.ts';
import { CameraRig, overviewOf, type CameraLimits, type CameraView } from './camera-rig.ts';
import { footprintCentre, footprintOf, shapeOf, toVec2 } from './ground.ts';
import { actionDef, isBindable, keyLabel, rebind, unbind } from './input/bindings.ts';
import { edgePan } from './input/edge-pan.ts';
import { GamepadController, moveGamepadFocus } from './input/gamepad.ts';
import { Keyboard } from './input/keyboard.ts';
import { Pointer, type PointerSpot } from './input/pointer.ts';
import { NO_OVERLAY, type HighlightMark, type OverlayView, type RingMark } from './overlay.ts';
import { saveReplay } from './replay-store.ts';
import { SkyDropOverlay, skyDropRewardLabel, type SkyDropPin } from './sky-drops.ts';
import { QUICK_CALLOUTS, TeamComms, type QuickCalloutId } from './team-comms.ts';
import { WorldGuideArrow, clampGuidePin, type WorldGuidePin } from './world-guide.ts';
import { WorldPopups, type PopupTone } from './world-popups.ts';
import {
  battleBannerFor,
  formatReward,
  warOrderModelOf,
  type WarBannerModel,
} from '../ui/war-orders.ts';
import {
  AID_FROM_CHART,
  JOIN_FROM_CHART,
  aidRecalledLine,
  allyReinforcedLine,
  castOf,
  garrisonSalliedLine,
  homeRaidEndedLine,
  otherRaidEndedLine,
  ownRaidEndedLine,
  paragonName,
  raidJoinedLine,
  raidLeftLine,
  raidStartedLine,
  resourcesSentLine,
  sigilLostLine,
  squadGarrisonedLine,
  squadLoadedLine,
  squadName,
  squadReleasedLine,
  structuresUpgradedLine,
  teamBondBurstLine,
  trapSprungLine,
  wardenName,
  wardenUsedLine,
  wispLentLine,
} from './news.ts';
import {
  EMPTY_LAYOUT,
  builderScenario,
  campaignScenario,
  expeditionScenario,
  freeForAllScenario,
  ownRaidScenario,
  liveScenario,
  provingGroundScenario,
  skirmishScenario,
  teamScenario,
  type Scenario,
} from './scenarios.ts';
import {
  bossCallout,
  type CaptionSpeaker,
  type GameSounds,
  type Scene,
  type StingerKind,
} from '../audio/index.ts';
import { BIOMES, type BiomeId } from '../render/biomes.ts';
import { LiveSession, type LinkStatus, type MatchLink, type Welcome } from './live-session.ts';
import type { OnlineKind } from './lobby.ts';
import { MATCH_SERVER, Online } from './online.ts';
import { RaidRecapTracker } from './raid-recap.ts';
import { withRivals } from './rivals.ts';
import { Session, type MatchSession, type SessionListener } from './session.ts';
import {
  defaultSettings,
  loadSettings,
  qualityFromQuery,
  saveSettings,
  type KeyValueStore,
  type Settings,
} from './settings.ts';
import type { DeviceState, GroundPoint, Stage } from './stage.ts';
import { AidTool } from './tools/aid-tool.ts';
import { BuildTool, type DrawerTab } from './tools/build-tool.ts';
import { RaidTool } from './tools/raid-tool.ts';
import { rejectionText, type PointerInfo, type Tool, type ToolHost } from './tools/tool.ts';
import { partnersOf, raidOn } from './tools/warden.ts';
import { applyHudExclusion, type HudRect } from '../ui/ui-kit.ts';
import { WorkLabels, type WorkLabel } from './work-labels.ts';

const OPAQUE_MENU_PANELS: ReadonlySet<Panel> = new Set(['credits', 'legal']);

/** Paragon Ultimate power IDs (`slot === 2`) in `@shattersky/data`. */
const ULTIMATE_POWER_IDS = new Set(['titanform', 'tempestRun', 'skyfall', 'dawnbreak']);
const ULTIMATE_AURA_MS = 1400;
const MAX_FEED_ITEMS = 3;
const FEED_TTL_MS = 4000;

export interface GameOptions {
  readonly stage: Stage;
  readonly data: DataIndex;
  /** The page's address parameters: `seed`, `auto`, `webgl`. */
  readonly query: URLSearchParams;
  /** Where settings and blueprints are kept. Null when the browser refuses storage. */
  readonly store: KeyValueStore | null;
  /** The Warden's account: it holds the saved blueprint, and keeps it in the cloud once signed in. */
  readonly account: Account;
  /**
   * Where the seat in a live match is kept, to come back to after the line
   * drops: storage that lasts as long as the tab. Null or left out to do without.
   */
  readonly tabStore?: KeyValueStore | null;
  /** Shows a new model in the interface. */
  readonly present: (model: UiModel) => void;
  /** Where the labels that float over the island are drawn. Null to do without them. */
  readonly labels?: HTMLElement | null;
  /** The game's sound and music. Null, or left out, for a silent game. */
  readonly sounds?: GameSounds | null;
}

const LOG_LINES = 6;
/** How long a finished raid stays on screen before the next one, when nobody is playing. */
const REPLAY_DELAY_MS = 7000;
const MAX_SEED = 4294967296;
/**
 * The most time one frame may move what is drawn: the camera, the marks on
 * the ground and the stage's own motion. A stall is not played back in one jump.
 */
const MAX_FRAME_MS = 250;
/**
 * The most time one frame may move the match on. The match keeps real time
 * however slowly the machine draws: a frame that took two seconds is followed
 * by two seconds of ticks. Only a stall longer than this is cut short.
 */
const MAX_CATCH_UP_MS = 5000;

/** The closest and the furthest the camera goes, in tiles. */
const MIN_DISTANCE = 8;
const MAX_DISTANCE = 96;

/** The held actions that slide the view over the island. */
const PAN_ACTIONS = ['panLeft', 'panRight', 'panBack', 'panForward'] as const;

/** Camera speeds at a setting of 1. */
const PAN_PER_SECOND = 0.85;
const TURN_PER_SECOND = 1.7;
const ZOOM_PER_SECOND = 1.3;
const TURN_PER_PIXEL = 0.006;
const TILT_PER_PIXEL = 0.004;
const ZOOM_PER_WHEEL_PIXEL = 0.0012;
const ZOOM_PER_PINCH_PIXEL = 0.01;
/** How fast the view turns behind the main menu, in radians a second. */
const MENU_SPIN = 0.07;
/** How close the camera comes when it jumps to an alert, in tiles. */
const ALERT_DISTANCE = 30;
/** How far above a structure's roof its label floats, in tiles. */
const LABEL_LIFT = 0.8;

/** How much of the scout a replay shows before its assault begins: three seconds, in ticks. */
const WATCH_LEAD_IN_TICKS = 3 * TICK_RATE;
/** How long a replay runs on after its raid is over, so that what was falling lands. In ticks. */
const WATCH_AFTERMATH_TICKS = 4 * TICK_RATE;
/** The keys that still do something while a replay plays: they move the view or open the menu. */
const WATCH_ACTIONS: readonly string[] = [
  'cancel',
  'toggleReadout',
  'toggleMute',
  'resetCamera',
  'jumpToAlert',
];

/** A replay that is playing, and the finished match it is a replay of. */
interface Watching {
  /** The match as it ended, set aside to come back to. */
  readonly match: MatchSession;
  /** The raid being watched, by its id. */
  readonly raid: number;
  /** Starting tick of the replay window. */
  readonly startTick: number;
  /** Ending tick of the recorded match. */
  readonly endTick: number;
  /** The watcher has stopped the replay. */
  paused: boolean;
  /** How many times faster than the match it plays. */
  speed: ReplaySpeed;
  /** The tick on which the raid was seen to be over. Null while it is fought. */
  endedTick: number | null;
}

/**
 * What to do with a building that has a panel of its own, said when the first
 * one is built. A role with nothing to click has no line.
 */
const FIRST_STEPS: Record<NonNullable<StructureDef['role']>, string> = {
  trainsSquads: '',
  preparesInvocations: 'Click it to prepare Invocations.',
  researches: 'Click it to research.',
  holdsGarrison: 'Click it to send squads inside.',
  launchesRaids: '',
  mustersArmy: '',
  homesParagon: '',
};

/** What the page offers scripts and browser tests: where things are on screen. */
export interface TestHooks {
  /** The window position of a spot on the ground, in tiles. Null when it is behind the camera. */
  screenOf(x: number, z: number): { x: number; y: number } | null;
  /**
   * The kind of structure the picture shows at a spot on the ground, in
   * tiles: what the renderer drew there, not what the simulation holds. Null
   * when it shows none there.
   */
  drawnAt(x: number, z: number): string | null;
  cameraView(): CameraView;
  screen(): Screen;
  /**
   * Runs the match on by so many ticks at once, with nothing drawn in between.
   * A test has no patience for a truce or a build time.
   */
  skip(ticks: number): void;
  /**
   * Holds the match clock from now on: time passes only with `skip`, and a
   * command still gets the one tick that takes it. A test that counts ticks
   * holds the clock, so that a slow machine cannot add seconds of its own
   * between two steps.
   */
  holdClock(): void;
  /** Acts as if the graphics card did this, so that a test can see what the player is told. */
  device(state: DeviceState): void;
}

export class Game implements UiActions {
  readonly #stage: Stage;
  readonly #data: DataIndex;
  readonly #store: KeyValueStore | null;
  readonly #present: (model: UiModel) => void;
  readonly #host: ToolHost;
  readonly #keyboard: Keyboard;
  readonly #pointer: Pointer;
  readonly #overlay: OverlayView;
  readonly #rig: CameraRig;
  readonly #labels: WorkLabels | null;
  readonly #sounds: GameSounds | null;
  readonly #projected = new Vector3();
  /** Playing online: the lobby, and the seat kept for coming back. */
  readonly #online: Online;
  /** Who is in the live match, as the server last said. Null in a match made on this machine. */
  #wardens: LobbyView | null = null;

  #settings: Settings;
  readonly #account: Account;
  #blueprint: Blueprint | null;
  #screen: Screen = 'menu';
  #panel: Panel | null = null;
  #scenario: Scenario;
  #session: MatchSession;
  #island: IslandView;
  #raidTool: RaidTool | null = null;
  #buildTool: BuildTool | null = null;
  /** The controls on a partner's stronghold: the player's Warden powers and nothing else. */
  #aidTool: AidTool | null = null;
  /** The drawer tab to open the build screen at. It is kept while the player is away on a raid. */
  #drawerTab: DrawerTab = 'defense';
  #seed: number;
  /** The island and screen to turn to once the tick that asked for it is over. */
  #turnTo: { island: number; screen: Screen } | null = null;
  /** Where the camera was over each island of the match, to come back to. */
  #views = new Map<number, CameraView>();
  /** The replay that is playing. Null the rest of the time. */
  #watching: Watching | null = null;
  /** True while a match is run forward unseen: nothing of it is drawn or said. */
  #quiet = false;
  /** Local solo match speed multiplier (`1`, `1.5`, `2`). Always 1 in live/builder/menu. */
  #simSpeed: SimSpeed = 1;

  /** True once a test has asked for a clock that only it moves. See `TestHooks.holdClock`. */
  #clockHeld = false;
  #log: string[] = [];
  /** The words of the voice line being spoken. */
  #caption: string | null = null;
  /** The speaker of the active voice line or callout. */
  #captionSpeaker: CaptionSpeaker | null = null;
  /** What became of the graphics card, while the picture is not there. */
  #graphics: Graphics = null;
  #alert: GroundPoint | null = null;
  /** Where the raiders last did something at the stronghold while the player looked elsewhere. */
  #homeAlert: GroundPoint | null = null;
  #capture: { action: string; place: number } | null = null;
  #notice: string | null = null;
  #selfCheck: boolean | null = null;
  #checksum = 0;
  readonly #worldGuide: WorldGuideArrow | null;
  readonly #skyDrops: SkyDropOverlay | null;
  readonly #popups: WorldPopups | null;
  readonly #combatText: CombatTextPool | null;
  readonly #recap = new RaidRecapTracker();
  readonly #teamComms = new TeamComms();
  #tickDirty = false;
  #lastPresentAt = -Infinity;
  #tourOpen = false;
  #lastGuideDone = -1;
  #guideCelebration: string | null = null;
  #celebrationUntil = 0;
  #cachedGuide: GuideModel | null = null;
  #freeSpotCache: {
    readonly island: number;
    readonly tick: number;
    readonly piece: string;
    readonly spot: { readonly x: number; readonly z: number } | null;
  } | null = null;
  #lastShellState: string | null = null;
  #warBanner: WarBannerModel | null = null;
  #warBannerUntil = 0;
  #ultimateAura: UltimateAuraModel | null = null;
  #ultimateAuraUntil = 0;
  #ceremony: CeremonyModel | null = null;
  #ceremonyUntil = 0;
  #combatFeed: { readonly item: CombatFeedItem; readonly expiresAt: number }[] = [];
  #lastFeedLootAt = -Infinity;
  #nextBannerId = 1;
  #raidStreak = 0;
  #lastLootPopupAt = 0;
  #lastPingAt = 0;
  #clockNow = 0;
  /** Remaining solo-mode visual hitstop in seconds for heavy climax impacts. */
  #hitstop = 0;
  /** Currently active Sky-Conquest campaign mission during a campaign raid, or null. */
  #activeMission: CampaignMission | null = null;
  /** Live interactive sky-light mood inside Home Citadel sandbox mode. */
  #citadelMood: CitadelSkyMood = 'noon';
  /** Selected difficulty of the active Campaign mission. */
  #activeCampaignDifficulty: CampaignDifficulty = 'standard';
  /** Persistent Warden RPG Chronicle (XP, currencies, talents, War-Forge, relics, vault, contracts). */
  #chronicle: WardenChronicle;
  /** Active theatrical portrait-backed Story Dialogue scene, or null. */
  #activeStoryScene: StoryScene | null = null;
  /** Latest opened Astrolabe Vault chest reveal cards, or null. */
  #vaultReveal: VaultOpenResult | null = null;
  /** Post-raid Chronicle XP/Crown/Dust/Key/Objective breakdown for the latest finished raid. */
  #lastRaidReceipt: RaidRewardReceipt | null = null;
  /** Post-match Chronicle XP/Crown/Dust/Key breakdown for Skirmish, FFA, 2v2, and Online matches. */
  #lastMatchReceipt: MatchRewardReceipt | null = null;
  /** Per-raid tracking for bonus objectives and rapid destruction combo chains. */
  #raidUsedParagon = false;
  #raidStartedTick = 0;
  #comboCount = 0;
  #comboBest = 0;
  #comboUntil = 0;
  #rewardToast: { readonly id: number; readonly title: string; readonly detail: string } | null =
    null;
  #rewardToastUntil = 0;
  /** True once a boss fortress has triggered its mid-battle breach callout. */
  #bossBreached = false;
  /** Currently active Community Stronghold being raided, or null. */
  #activeStronghold: SharedStronghold | null = null;
  /** Currently active Daily Rotating Sky-Trial Challenge, or null. */
  #activeDailyTrial: DailySkyTrialDef | null = null;
  /** Active Solo Roguelite Sky-Expedition run state, or null outside Expedition. */
  #expedition: ExpeditionRun | null = null;
  /** Persisted best Sky-Expedition stage record on this machine. */
  #expeditionBest: ExpeditionBest;
  /** True while watching a live match as a read-only spectator. */
  #spectating = false;
  /** Web Gamepad API controller (strictly zero Pointer Lock). */
  readonly #gamepad = new GamepadController();

  #dirty = true;
  #lastTime: number | null = null;
  #lastTick = -1;
  #endedAt: number | null = null;
  #frames = 0;
  #framesSince = 0;
  #framesPerSecond = 0;

  /** Where the pointer is in the window, for panning at the edges. */
  #edge = { x: -1, y: -1, inside: false, overPanel: false };
  /** Cached canvas rect to avoid repeated synchronous layout reads per frame. */
  #canvasBox: { left: number; top: number; width: number; height: number } | null = null;
  #listeners: AbortController | null = null;
  #unlistenAccount: (() => void) | null = null;
  #selfCheckTimer: number | null = null;
  readonly #projectBound = (x: number, y: number, z: number): { x: number; y: number } | null =>
    this.#project(x, y, z);

  constructor(options: GameOptions) {
    this.#stage = options.stage;
    // The stage brings the picture back by itself when the graphics card is
    // lost. Meanwhile the player is told why it stands still, or to reload.
    this.#stage.onDevice = (state) => this.#onDevice(state);
    this.#stage.onStormFlash = () => this.#sounds?.triggerThunder?.();
    this.#data = options.data;
    this.#store = options.store;
    this.#present = options.present;
    this.#settings = loadSettings(options.store);
    this.#expeditionBest = loadExpeditionBest(options.store);
    this.#chronicle = loadChronicle(options.store);
    this.#account = options.account;
    this.#blueprint = options.account.blueprint;
    this.#unlistenAccount = options.account.listen({
      onChange: () => {
        this.#syncTrophyMonuments();
        this.#dirty = true;
      },
      // Signing in can bring the blueprint saved on another computer.
      onBlueprint: (blueprint) => {
        this.#blueprint = blueprint;
        this.#dirty = true;
      },
    });
    this.#stage.setQuality(qualityFromQuery(options.query, this.#settings.quality));
    this.#stage.setShake(this.#settings.screenShake && !this.#reducedMotion() ? 1 : 0);
    this.#stage.setFogRelief?.(this.#settings.fogRelief);
    this.#stage.setReducedMotion?.(this.#reducedMotion());
    this.#sounds = options.sounds ?? null;
    this.#sounds?.setLevels(this.#settings);
    this.#sounds?.setAmbienceVolume?.(this.#settings.ambienceVolume);
    this.#labels =
      options.labels === undefined || options.labels === null
        ? null
        : new WorkLabels(options.labels);
    this.#worldGuide =
      options.labels === undefined || options.labels === null
        ? null
        : new WorldGuideArrow(options.labels);
    this.#skyDrops =
      options.labels === undefined || options.labels === null
        ? null
        : new SkyDropOverlay(options.labels, (drop) => this.claimSkyDrop(drop));
    this.#popups =
      options.labels === undefined || options.labels === null
        ? null
        : new WorldPopups(options.labels);
    this.#combatText =
      options.labels === undefined || options.labels === null
        ? null
        : new CombatTextPool(options.labels);

    this.#online = new Online({
      query: options.query,
      built: (import.meta.env.VITE_MATCH_SERVER as string | undefined) ?? MATCH_SERVER,
      store: options.store,
      wardenName: () => options.account.chosenName,
      idToken: () => options.account.signedInToken(),
      hasBlueprint: () => this.#blueprint !== null,
      tabStore: options.tabStore ?? null,
      page: `${window.location.origin}${window.location.pathname}`,
      changed: () => {
        this.#dirty = true;
      },
      onWelcome: (link, welcome, early, lobby) => this.playLive(link, welcome, early, lobby),
      onGaveUp: () => {
        this.#say(
          'The match server cannot be reached. Your seat is kept: go to the main menu and open Play online to try again.',
        );
      },
    });

    const seedText = options.query.get('seed');
    const firstSeed = seedText === null ? Number.NaN : Number(seedText);
    this.#seed = Number.isSafeInteger(firstSeed) && firstSeed >= 0 ? firstSeed % MAX_SEED : 1;

    // Lets the tools reach whatever match is running now, without holding on to an old one.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    this.#host = {
      get session() {
        return game.#session;
      },
      get island() {
        return game.#island;
      },
      data: options.data,
      say: (line) => this.#say(line),
      changed: () => {
        this.#dirty = true;
      },
    };

    // The first match. An address with a seed, `auto`, or `autostart=1` goes straight to the raid,
    // as the foundations build did. Otherwise the raid plays behind the main menu.
    const direct =
      options.query.has('seed') ||
      options.query.has('auto') ||
      options.query.get('autostart') === '1';
    const autoplay =
      !direct || (options.query.get('auto') !== '0' && options.query.get('autostart') !== '1');
    this.#scenario = provingGroundScenario(
      this.#seed,
      autoplay ? undefined : this.#settings.paragon,
    );
    this.#session = this.#createSession(this.#scenario, autoplay);
    this.#island = this.#islandOf(this.#scenario);
    this.#rig = new CameraRig(this.#limitsOf(this.#island));
    this.#rig.setBaseFov(this.#settings.fovDeg);
    this.#rig.setReducedMotion(this.#reducedMotion());
    // The stage draws the controls' marks in the game's own look.
    this.#overlay = this.#stage.marks;
    if (!direct) {
      this.#stage.setBiome?.(this.#account.citadelBiome);
      this.#sounds?.setBiome?.(this.#account.citadelBiome);
    }
    this.#enter(direct ? 'raid' : 'menu');
    // An address that asks to join or spectate a match, or a seat still held in one, opens the window for it.
    if (!direct && (this.#online.asked || this.#online.hasSeat)) {
      this.#panel = 'online';
      this.#online.wake();
      if (this.#online.askedSpectate && this.#online.spectateCode !== null) {
        this.#online.spectate(this.#online.spectateCode);
      }
    }

    this.#keyboard = new Keyboard({
      bindings: () => this.#settings.bindings,
      placing: () => this.#tool?.placing === true,
      enabled: () => this.#playing && this.#capture === null,
      onAction: (action, at) => this.#act(action, at),
    });
    this.#pointer = new Pointer({
      wantsPress: (spot) => {
        if (!this.#playing) return false;
        if (this.#teamComms.pingMode !== null) return true;
        return this.#tool?.wantsPress(this.#info(spot)) === true;
      },
      press: (spot) => {
        if (this.#teamComms.pingMode !== null) return;
        this.#tool?.press(this.#info(spot));
      },
      drag: (spot) => {
        if (this.#playing && this.#teamComms.pingMode === null) this.#tool?.drag(this.#info(spot));
      },
      release: (spot, dragged) => {
        if (this.#teamComms.pingMode !== null) {
          this.#dropPingAt(spot, this.#teamComms.pingMode);
          this.#teamComms.clearPingMode();
          this.#dirty = true;
          return;
        }
        this.#tool?.release(this.#info(spot), dragged);
      },
      click: (spot) => {
        if (this.#playing) this.#tool?.click(this.#info(spot));
      },
      secondary: (spot) => {
        if (this.#teamComms.pingMode !== null) {
          this.#teamComms.clearPingMode();
          this.#dirty = true;
          return;
        }
        if (this.#playing) this.#tool?.secondary(this.#info(spot));
      },
      pingClick: (spot) => {
        if (this.#playing) this.#dropPingAt(spot, 'attack');
      },
      abandon: () => this.#tool?.abandon(),
      orbit: (dx, dy) => {
        if (!this.#playing) return;
        this.#rig.rotate(-dx * TURN_PER_PIXEL * this.#settings.rotateSpeed);
        this.#rig.tilt(dy * TILT_PER_PIXEL * this.#settings.rotateSpeed);
      },
      wheel: (amount, spot, pinch) => {
        if (!this.#playing) return;
        const rate = pinch ? ZOOM_PER_PINCH_PIXEL : ZOOM_PER_WHEEL_PIXEL;
        const factor = Math.exp(amount * rate * this.#settings.zoomSpeed);
        // Zooming in closes on what is under the pointer. Zooming out just backs away.
        const anchor = factor < 1 ? this.#stage.groundPoint(spot.clientX, spot.clientY) : null;
        this.#rig.zoom(factor, anchor);
      },
    });

    this.#ensureSelfCheck();
  }

  /**
   * Runs the reference raid once asynchronously after startup and compares
   * the checksum with the one every other machine gets.
   */
  #ensureSelfCheck(): void {
    if (this.#selfCheck !== null || this.#selfCheckTimer !== null) return;
    this.#selfCheckTimer = window.setTimeout(() => {
      this.#selfCheckTimer = null;
      this.#selfCheck = runDemoReference() === DEMO_REFERENCE.checksum;
      this.#dirty = true;
    }, 50);
  }

  /** Starts listening to the keyboard, the pointer and the window. */
  attach(): void {
    this.#listeners?.abort();
    const listeners = new AbortController();
    this.#listeners = listeners;
    const { signal } = listeners;

    this.#keyboard.attach(window);
    this.#pointer.attach(this.#stage.canvas);
    // Before anything else hears a key: a key being bound, and Escape closing a panel.
    window.addEventListener('keydown', (event) => this.#onRawKey(event), { capture: true, signal });
    window.addEventListener(
      'pointermove',
      (event) => {
        this.#edge.x = event.clientX;
        this.#edge.y = event.clientY;
        this.#edge.inside = true;
        this.#edge.overPanel = event.target !== this.#stage.canvas;
      },
      { signal },
    );
    document.documentElement.addEventListener(
      'pointerleave',
      () => {
        this.#edge.inside = false;
      },
      { signal },
    );
    window.addEventListener(
      'blur',
      () => {
        this.#edge.inside = false;
      },
      { signal },
    );
    // A hidden page draws no frames. The match waits, and does not make up the time after.
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) {
          this.#lastTime = null;
          this.#edge.inside = false;
        }
      },
      { signal },
    );
    const fit = (): void => {
      this.#stage.resize(window.innerWidth, window.innerHeight);
      this.#refreshCanvasBox();
    };
    window.addEventListener('resize', fit, { signal });
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedQuery.addEventListener(
        'change',
        () => {
          if (reducedQuery.matches) {
            this.#ultimateAura = null;
            this.#ultimateAuraUntil = 0;
            this.#hitstop = 0;
            this.#stage.clearFovPulse();
          }
          this.#dirty = true;
        },
        { signal },
      );
    }
    fit();
  }

  /** Tears down window listeners, pending timers, network links, audio, and floating DOM overlays. */
  dispose(): void {
    this.#listeners?.abort();
    this.#listeners = null;
    this.#unlistenAccount?.();
    this.#unlistenAccount = null;
    this.#keyboard.detach();
    this.#pointer.detach();
    if (this.#selfCheckTimer !== null) {
      window.clearTimeout(this.#selfCheckTimer);
      this.#selfCheckTimer = null;
    }
    this.#online.dispose();
    if (this.#session instanceof LiveSession) this.#session.detach();
    if (this.#watching?.match instanceof LiveSession) this.#watching.match.detach();
    this.#sounds?.dispose?.();
    this.#labels?.dispose();
    this.#worldGuide?.dispose();
    this.#skyDrops?.dispose();
    this.#popups?.dispose();
    this.#combatText?.dispose();
  }

  /** What browser tests and scripts may ask the running game. */
  hooks(): TestHooks {
    return {
      screenOf: (x, z) => {
        this.#stage.camera.updateMatrixWorld();
        return this.#project(x, 0, z);
      },
      drawnAt: (x, z) => {
        this.#stage.camera.updateMatrixWorld();
        const spot = this.#project(x, 0, z);
        const picked = spot === null ? null : this.#stage.pick(spot.x, spot.y);
        if (picked?.kind !== 'structure') return null;
        const structures = this.#session.sim.world.structures;
        return structures.find((one) => one.id === picked.id)?.type ?? null;
      },
      cameraView: () => this.#rig.view,
      screen: () => this.#screen,
      skip: (ticks) => {
        this.#session.skip(Math.max(0, Math.floor(ticks)));
        this.#dirty = true;
      },
      holdClock: () => {
        this.#clockHeld = true;
      },
      device: (state) => this.#onDevice(state),
    };
  }

  #onDevice(state: DeviceState): void {
    this.#graphics = state === 'restored' ? null : state;
    this.#dirty = true;
  }

  #refreshCanvasBox(): { left: number; top: number; width: number; height: number } {
    const rect = this.#stage.canvas.getBoundingClientRect();
    const box = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    this.#canvasBox = box;
    return box;
  }

  /** Where a point of the world is in the window. Null when it is behind the camera. */
  #project(x: number, y: number, z: number): { x: number; y: number } | null {
    this.#projected.set(x, y, z).project(this.#stage.camera);
    if (this.#projected.z > 1) return null;
    const box = this.#canvasBox ?? this.#refreshCanvasBox();
    return {
      x: box.left + ((this.#projected.x + 1) / 2) * box.width,
      y: box.top + ((1 - this.#projected.y) / 2) * box.height,
    };
  }

  // -------------------------------------------------------------------------
  // The frame
  // -------------------------------------------------------------------------

  /** Runs one frame. `time` is the browser's clock in milliseconds. */
  frame(time: number): void {
    this.#clockNow = time;
    const passed = this.#lastTime === null ? 0 : Math.max(0, time - this.#lastTime);
    this.#lastTime = time;
    const seconds = Math.min(MAX_FRAME_MS, passed) / 1000;

    // A solo match waits while a panel, story scene, or the screen tour is open. The raid behind the menu plays on.
    this.#session.paused =
      ((this.#panel !== null || this.#tourOpen || this.#activeStoryScene !== null) &&
        this.#screen !== 'menu') ||
      this.#watchStopped();
    if (this.#comboCount > 0 && time >= this.#comboUntil) {
      this.#comboCount = 0;
      this.#dirty = true;
    }
    if (this.#guideCelebration !== null && time >= this.#celebrationUntil) {
      this.#guideCelebration = null;
      this.#dirty = true;
    }
    if (this.#warBanner !== null) {
      if (this.#warBannerUntil < 0) {
        this.#warBannerUntil = time - this.#warBannerUntil;
      } else if (time >= this.#warBannerUntil) {
        this.#warBanner = null;
        this.#dirty = true;
      }
    }
    if (this.#ultimateAura !== null) {
      if (this.#ultimateAuraUntil < 0) {
        this.#ultimateAuraUntil = time - this.#ultimateAuraUntil;
      } else if (time >= this.#ultimateAuraUntil) {
        this.#ultimateAura = null;
        this.#dirty = true;
      }
    }
    if (this.#ceremony !== null) {
      if (this.#ceremonyUntil < 0) {
        this.#ceremonyUntil = time - this.#ceremonyUntil;
      } else if (time >= this.#ceremonyUntil) {
        this.#ceremony = null;
        this.#dirty = true;
      }
    }
    if (this.#rewardToast !== null) {
      if (this.#rewardToastUntil < 0) {
        this.#rewardToastUntil = time - this.#rewardToastUntil;
      } else if (time >= this.#rewardToastUntil) {
        this.#rewardToast = null;
        this.#dirty = true;
      }
    }
    if (this.#combatFeed.length > 0) {
      const kept = this.#combatFeed.filter((entry) => entry.expiresAt > time);
      if (kept.length !== this.#combatFeed.length) {
        this.#combatFeed = kept;
        this.#dirty = true;
      }
    }
    const speed = this.#watching?.speed ?? (this.#canSpeed() ? this.#simSpeed : 1);
    let advanceMs = Math.min(MAX_CATCH_UP_MS, passed) * speed;
    if (this.#hitstop > 0) {
      this.#hitstop = Math.max(0, this.#hitstop - seconds);
      if (
        this.#scenario.live !== true &&
        !this.#clockHeld &&
        this.#watching === null &&
        this.#cinematicsAllowed() &&
        passed <= 100
      ) {
        advanceMs = 0;
      }
    }
    if (this.#session instanceof LiveSession && !this.#session.closed) {
      if (time - this.#lastPingAt >= 3000) {
        this.#lastPingAt = time;
        this.#session.ping();
      }
    }
    const blend = this.#clockHeld ? this.#session.settle() : this.#session.advance(advanceMs);
    const world = this.#session.sim.world;
    if (world.tick !== this.#lastTick) {
      this.#lastTick = world.tick;
      if (this.#clockHeld || this.#settings.showReadout) {
        this.#dirty = true;
      } else if (this.#screen !== 'menu') {
        this.#tickDirty = true;
      }
    }
    const watching = this.#watching;
    if (watching !== null && watching.endedTick === null) {
      const watched = world.raids.find((entry) => entry.id === watching.raid);
      if (watched?.phase === 'ended') {
        watching.endedTick = world.tick;
        this.#dirty = true;
      }
    }
    // Something in those ticks asked for another island, such as a raid setting out.
    if (this.#turnTo !== null) {
      const { island, screen } = this.#turnTo;
      this.#turnTo = null;
      this.#goTo(island, screen);
    }

    const raid = this.#raid();
    if (raid?.phase === 'ended') {
      if (this.#endedAt === null) {
        this.#endedAt = time;
        this.#dirty = true;
      }
      if (this.#session.autoplay && time - this.#endedAt > REPLAY_DELAY_MS) this.#replay();
    }

    // Drive Highmeadow's morning -> golden afternoon -> Starfall dusk atmosphere.
    const targetDay = targetDayTime(world, this.#screen, this.#scenario.kind, this.#citadelMood);
    this.#stage.dayTime = stepDayTime(this.#stage.dayTime, targetDay, seconds);

    this.#moveCamera(time, seconds);
    this.#stage.camera.updateMatrixWorld();
    this.#feedPointer();
    const baseOverlay = this.#playing ? (this.#tool?.overlay() ?? NO_OVERLAY) : NO_OVERLAY;
    const guideVisual = this.#guideWorldVisual();
    let extraRings: RingMark[] | null = null;
    if (this.#playing && world.skyDrops.length > 0) {
      for (const drop of world.skyDrops) {
        if (drop.island !== this.#island.id) continue;
        extraRings ??= [];
        extraRings.push({
          x: fixedToFloat(drop.x),
          z: fixedToFloat(drop.y),
          radius: 1.35,
          tone: 'guide',
        });
      }
    }
    if (guideVisual?.ring !== null && guideVisual?.ring !== undefined) {
      extraRings ??= [];
      extraRings.push(guideVisual.ring);
    }
    const guideHighlight = guideVisual?.highlight ?? null;
    const activePings = this.#playing ? this.#teamComms.overlayPings(this.#island.id) : [];
    this.#overlay.show(
      guideHighlight === null && extraRings === null && activePings.length === 0
        ? baseOverlay
        : {
            ...baseOverlay,
            highlights:
              guideHighlight === null
                ? baseOverlay.highlights
                : [...baseOverlay.highlights, guideHighlight],
            rings: extraRings === null ? baseOverlay.rings : [...baseOverlay.rings, ...extraRings],
            pings: activePings,
          },
      seconds,
    );
    const opaquePaused =
      this.#screen === 'menu' && this.#panel !== null && OPAQUE_MENU_PANELS.has(this.#panel);
    if (!opaquePaused) {
      this.#stage.frame(world, blend, seconds);
    }
    this.#sounds?.frame(this.#scene());
    // Coalesce HUD presentation to at most once per animation frame: immediate on user actions
    // or events (#dirty), and throttled to ~5 Hz (200 ms) for passive tick-only refreshes.
    const shouldPresent = this.#dirty || (this.#tickDirty && time - this.#lastPresentAt >= 200);
    if (shouldPresent) {
      this.#dirty = false;
      this.#tickDirty = false;
      this.#lastPresentAt = time;
      const model = this.#model(time);
      if (typeof document !== 'undefined' && document.body !== null) {
        const nextState = shellStateOf(this.#screen, this.#panel, world, raid?.phase === 'ended');
        if (nextState !== this.#lastShellState) {
          this.#lastShellState = nextState;
          document.body.dataset.state = nextState;
        }
      }
      this.#present(model);
    } else if (this.#tickDirty && typeof document !== 'undefined') {
      const tickNode = document.querySelector('[data-testid="tick"]')?.firstChild;
      if (tickNode?.nodeType === 3) tickNode.nodeValue = String(world.tick);
    }
    this.#labels?.show(this.#workLabels());
    this.#syncProximityRingPosition();
    this.#worldGuide?.show(guideVisual?.pin ?? null);
    this.#skyDrops?.show(this.#skyDropPins());
    this.#popups?.update(seconds, this.#playing ? this.#island.id : null, this.#projectBound);
    this.#combatText?.update(
      seconds,
      this.#playing ? this.#island.id : null,
      this.#projectBound,
      this.#reducedMotion(),
    );

    this.#frames += 1;
    if (time - this.#framesSince >= 1000) {
      this.#framesPerSecond = Math.round((this.#frames * 1000) / (time - this.#framesSince));
      this.#frames = 0;
      this.#framesSince = time;
      if (this.#settings.showReadout) this.#dirty = true;
    }
  }

  /** What the player is looking at, for the sound: it plays what is on screen, from where it is. */
  #scene(): Scene {
    return {
      world: this.#session.sim.world,
      localPlayer: this.#session.localPlayer,
      island: this.#island.id,
      screen: this.#screen,
      panel: this.#panel,
      camera: this.#stage.camera,
    };
  }

  /** True while the player is in a match with no panel or story cutscene in the way. */
  get #playing(): boolean {
    return this.#screen !== 'menu' && this.#panel === null && this.#activeStoryScene === null;
  }

  get #tool(): Tool | null {
    return this.#raidTool ?? this.#buildTool ?? this.#aidTool;
  }

  /**
   * Moves the camera's target by what the held keys have asked for since they
   * were last read, up to the time `now`. It runs every frame, and also just
   * before a key that acts at once, so that what was held before that press
   * takes effect before it. A key counts for as long as it was really held,
   * not for the frames that happened to see it or the time between them, so
   * the camera goes as far on a slow machine as on a fast one.
   *
   * `edgeRight` and `edgeForward` are panning asked for by the pointer resting
   * on the screen's edge: seconds each way, in a frame that lasts `seconds`.
   */
  #steer(now: number, seconds = 0, edgeRight = 0, edgeForward = 0): void {
    const keys = this.#keyboard;
    keys.read(now);

    const rig = this.#rig;
    const settings = this.#settings;
    const right = keys.axis('panLeft', 'panRight') + edgeRight;
    const forward = keys.axis('panBack', 'panForward') + edgeForward;
    const length = Math.hypot(right, forward);
    if (length > 0) {
      // Two keys at once, or a key and the edge, pan no faster than one alone:
      // the view goes no further than the longest of them asked for.
      const longest = Math.max(
        edgeRight !== 0 || edgeForward !== 0 ? seconds : 0,
        ...PAN_ACTIONS.map((action) => keys.held(action)),
      );
      const scale = Math.min(1, longest / length);
      rig.pan(right * scale, forward * scale, PAN_PER_SECOND * settings.panSpeed);
    }
    const turn = keys.axis('rotateLeft', 'rotateRight');
    if (turn !== 0) rig.rotate(turn * TURN_PER_SECOND * settings.rotateSpeed);
    const zoom = keys.axis('zoomIn', 'zoomOut');
    if (zoom !== 0) rig.zoom(Math.exp(zoom * ZOOM_PER_SECOND * settings.zoomSpeed));
  }

  #moveCamera(time: number, seconds: number): void {
    const rig = this.#rig;
    let edgeRight = 0;
    let edgeForward = 0;
    if (
      this.#playing &&
      this.#capture === null &&
      this.#settings.edgePan &&
      this.#edge.inside &&
      document.hasFocus()
    ) {
      const edge = edgePan(
        this.#edge.x,
        this.#edge.y,
        window.innerWidth,
        window.innerHeight,
        this.#edge.overPanel,
      );
      edgeRight = edge.right * seconds;
      edgeForward = edge.forward * seconds;
    }
    this.#steer(time, seconds, edgeRight, edgeForward);

    // Poll Web Gamepad API cleanly without Pointer Lock.
    const pad = this.#gamepad.poll(seconds);
    if (pad.connected && pad.anyInput) {
      if (this.#screen === 'menu' || this.#panel !== null) {
        if (pad.menuDirection !== null) moveGamepadFocus(pad.menuDirection);
        if (pad.confirm && typeof document !== 'undefined') {
          const active = document.activeElement;
          if (active instanceof HTMLElement && typeof active.click === 'function') {
            active.click();
          }
        }
        if (pad.cancel && this.#panel !== null) this.closePanel();
        if (pad.togglePause && this.#panel === 'pause') this.closePanel();
      } else if (this.#playing) {
        if (pad.panX !== 0 || pad.panY !== 0) {
          rig.pan(pad.panX * seconds, pad.panY * seconds, PAN_PER_SECOND * this.#settings.panSpeed);
        }
        if (pad.orbitDelta !== 0) {
          rig.rotate(pad.orbitDelta * seconds * TURN_PER_SECOND * this.#settings.rotateSpeed);
        }
        if (pad.zoomDelta !== 0) {
          rig.zoom(Math.exp(pad.zoomDelta * seconds * ZOOM_PER_SECOND * this.#settings.zoomSpeed));
        }
        if (pad.toggleFollowCam) this.toggleFollowCam();
        if (pad.togglePause) this.openPanel('pause');
        if (pad.cancel) this.#tool?.cancel();
        if (pad.rallyFlare) this.armRallyFlare();
        if (pad.power1) this.pickPower(0);
        if (pad.power2) this.pickPower(1);
        if (pad.cycleDelta !== 0 && this.#raidTool !== null) {
          const deck = this.#raidTool.deck();
          if (deck.length > 0) {
            const currentIdx = deck.findIndex(
              (entry) =>
                this.#raidTool?.armed !== null &&
                this.#raidTool?.armed.kind === entry.kind &&
                (entry.kind !== 'squad' ||
                  (this.#raidTool?.armed.kind === 'squad' &&
                    this.#raidTool.armed.unitType === entry.unitType)),
            );
            const nextIdx =
              currentIdx < 0 ? 0 : (currentIdx + pad.cycleDelta + deck.length) % deck.length;
            const nextCard = deck[nextIdx];
            if (nextCard !== undefined) this.#raidTool.arm(nextCard);
          }
        }
      }
    }

    // Track the player's living Paragon when Follow-Cam mode is enabled.
    if (this.#playing && rig.followMode) {
      const player = this.#player();
      const paragonId = player?.paragon?.unit ?? null;
      const paragonUnit =
        paragonId === null
          ? undefined
          : this.#session.sim.world.units.find(
              (entry) => entry.id === paragonId && entry.island === this.#island.id,
            );
      if (paragonUnit !== undefined) {
        rig.trackFollowTarget(
          fixedToFloat(paragonUnit.pos.x),
          fixedToFloat(paragonUnit.pos.y),
          seconds,
        );
      }
    }

    rig.update(seconds);

    const place = rig.placement();
    const camera = this.#stage.camera;
    camera.position.set(place.x, place.y, place.z);
    camera.lookAt(place.lookX, place.lookY, place.lookZ);
    if (camera.fov !== place.fov) {
      camera.fov = place.fov;
      camera.updateProjectionMatrix();
    }
  }

  /**
   * Tells the controls what the pointer touches now. Asked every frame, as
   * well as when the pointer moves, because the camera moves under a still
   * pointer.
   */
  #feedPointer(): void {
    const tool = this.#tool;
    if (tool === null || !this.#playing) return;
    const pointer = this.#pointer;
    if (pointer.pressing) tool.drag(this.#info(pointer.spot));
    else if (pointer.overView) tool.hover(this.#info(pointer.spot));
    else tool.leave();
  }

  #info(spot: PointerSpot): PointerInfo {
    return {
      ground: this.#stage.groundPoint(spot.clientX, spot.clientY),
      shift: spot.shift,
    };
  }

  // -------------------------------------------------------------------------
  // Matches
  // -------------------------------------------------------------------------

  /**
   * The labels over what is being built, upgraded or rebuilt on the island in
   * view, each with its place in the window. Only a match with an economy has
   * any.
   */
  /** Projects the currently selected structure into viewport coordinates for the 3D proximity action ring. */
  #selectedAnchor(): { readonly x: number; readonly y: number } | null {
    if (this.#screen !== 'build' || this.#panel !== null || this.#buildTool === null) return null;
    const selected = this.#buildTool.selected;
    if (selected === null) return null;
    const def = this.#data.structure(selected.type);
    if (def === undefined) return null;
    const centre = footprintCentre(selected.tile, footprintOf(def, selected.facing));
    const spot = this.#project(centre.x, def.heightMilli / 1000 + 1.05, centre.z);
    if (spot === null) return null;
    if (typeof window === 'undefined' || typeof document === 'undefined') return spot;
    const rects: HudRect[] = [];
    for (const sel of ['[data-testid="topbar"]', '.drawer', '.stronghold']) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el !== null && el.offsetParent !== null) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) rects.push(r);
      }
    }
    return applyHudExclusion(
      spot.x,
      spot.y - 36,
      240,
      92,
      rects,
      window.innerWidth,
      window.innerHeight,
      14,
    );
  }

  /** Keeps the floating 3D proximity action ring smoothly locked onto the selected building each frame. */
  #syncProximityRingPosition(): void {
    if (typeof document === 'undefined') return;
    const ring = document.querySelector<HTMLElement>('[data-testid="proximity-ring"]');
    if (ring === null) return;
    const spot = this.#selectedAnchor();
    if (spot === null) {
      ring.style.visibility = 'hidden';
      return;
    }
    ring.style.visibility = 'visible';
    ring.style.left = `${spot.x}px`;
    ring.style.top = `${spot.y}px`;
  }

  #workLabels(): WorkLabel[] {
    const world = this.#session.sim.world;
    if (this.#screen === 'menu' || !hasEconomy(world)) return [];
    const labels: WorkLabel[] = [];
    for (const work of worksOf(world, this.#data, this.#island.owner)) {
      const structure = world.structures.find((entry) => entry.id === work.structure);
      const def = structure === undefined ? undefined : this.#data.structure(structure.type);
      if (structure === undefined || def === undefined) continue;
      const size = footprintOf(def, structure.facing);
      const spot = this.#project(
        structure.tile.tx + size.w / 2,
        def.heightMilli / 1000 + LABEL_LIFT,
        structure.tile.ty + size.h / 2,
      );
      if (spot !== null) labels.push({ ...work, x: spot.x, y: spot.y });
    }
    // At home, a trap that has gone off says so, so that it can be found again.
    if (this.#screen !== 'build') return labels;
    for (const structure of world.structures) {
      if (structure.island !== this.#island.id) continue;
      if (!isSprung(this.#data, this.#session.localPlayer, structure)) continue;
      const def = this.#data.structure(structure.type);
      if (def === undefined) continue;
      const centre = footprintCentre(structure.tile, footprintOf(def, structure.facing));
      const spot = this.#project(centre.x, def.heightMilli / 1000 + LABEL_LIFT, centre.z);
      if (spot === null) continue;
      labels.push({
        structure: structure.id,
        structureType: structure.type,
        name: def.name,
        kind: 'sprung',
        secondsLeft: 0,
        progress: 0,
        x: spot.x,
        y: spot.y,
      });
    }
    return labels;
  }

  #createSession(scenario: Scenario, autoplay: boolean): Session {
    return new Session(
      {
        setup: scenario.setup,
        localPlayer: scenario.localPlayer,
        script: scenario.script,
        autoplay: autoplay && scenario.script.length > 0,
        rivals: scenario.rivals,
        bots: scenario.bots ?? [],
      },
      this.#listener(),
    );
  }

  /** What every match tells the game as it runs, wherever its clock is. */
  #listener(): SessionListener {
    return {
      beforeStep: (sim) => {
        if (this.#quiet) return;
        if (this.#watching === null) this.#recap.capture(sim.world, this.#data);
        this.#stage.capture(sim.world);
        this.#combatText?.capture(sim.world);
      },
      onEvent: (event) => {
        if (this.#quiet) return;
        if (this.#watching === null) this.#recap.record(event, this.#session.sim.world, this.#data);
        this.#stage.onEvent(event);
        this.#sounds?.onEvent(event, this.#scene());
        this.#describe(event);
        this.#battleJuice(event);
      },
    };
  }

  /** Tells the player what became of the line to the match server. */
  #onLink(status: LinkStatus): void {
    switch (status.state) {
      case 'closed':
        // After the match there is nothing to come back to. A replay runs beside the match it shows.
        if ((this.#watching?.match ?? this.#session).sim.world.match.phase === 'ended') break;
        if (this.#online.comeBackByItself()) {
          this.#say('The line to the match server dropped. Trying to come back.');
        } else {
          this.#say(`The line to the match server is gone: ${status.reason}`);
        }
        break;
      case 'resynced':
        this.#say('This game had drifted from the match server and was set right.');
        break;
      case 'error':
        this.#say(status.reason);
        break;
      case 'live':
        break;
    }
  }

  /** The server said who is in the match now: says whose line dropped, and who is back. */
  #onWardens(lobby: LobbyView): void {
    const before = this.#wardens;
    this.#wardens = lobby;
    if (before === null) return;
    const local = this.#session.localPlayer;
    for (const seat of lobby.seats) {
      const was = before.seats.find((entry) => entry.seat === seat.seat);
      if (seat.seat === local || was?.kind !== 'human') continue;
      const name = this.#names()?.[seat.seat] ?? was.name ?? seatName(seat.seat, null);
      // A seat the server plays where a person sat: that person left for good.
      if (seat.kind === 'bot') {
        this.#say(`${name} has left the match. The match server plays that seat from here.`);
      } else if (seat.kind === 'human' && was.connected !== seat.connected) {
        // A line that is down may come back: the seat is still that Warden's.
        this.#say(
          seat.connected
            ? `${name} is back in the match.`
            : `${name} is no longer connected to the match.`,
        );
      }
    }
  }

  /** The Wardens' names by seat, where the match server gave them. */
  #names(): readonly (string | null)[] | undefined {
    const wardens = this.#wardens;
    if (wardens === null) return undefined;
    const names: (string | null)[] = wardens.seats.map(() => null);
    // A seat the server plays keeps the name of a Warden who left it, and has none otherwise.
    for (const seat of wardens.seats) names[seat.seat] = seat.name;
    // Two Wardens who gave the same name are told apart by their seats.
    return distinctNames(names);
  }

  #islandOf(scenario: Scenario): IslandView {
    const island = this.#session.sim.world.islands[scenario.viewIsland];
    if (island === undefined) throw new Error('The match has no island to show.');
    return island;
  }

  #limitsOf(island: IslandView): CameraLimits {
    const shape = shapeOf(island);
    return {
      centreX: shape.centreX,
      centreZ: shape.centreZ,
      panRadius: shape.rimRadius,
      minDistance: MIN_DISTANCE,
      maxDistance: MAX_DISTANCE,
    };
  }

  /**
   * Starts a match and shows it. `live` is the session of a match the match
   * server runs. Without it the match is made here, on this machine.
   */
  #start(scenario: Scenario, screen: Screen, autoplay: boolean, live?: LiveSession): void {
    // Whoever walks out of a live match leaves it, so the server can seat a bot.
    const left = this.#watching?.match ?? this.#session;
    if (left instanceof LiveSession && left !== live) {
      const dropped = left.closed;
      left.leave();
      // Walking out of a match gives its seat up. A match whose line dropped
      // keeps the seat, so that the menu can still lead back to it.
      if (live === undefined) {
        if (dropped) this.#online.leave();
        else this.#online.forget();
      }
    }
    if (live === undefined) this.#wardens = null;
    this.#watching = null;
    this.#simSpeed = 1;
    this.#recap.clear();
    this.#scenario = scenario;
    this.#session = live ?? this.#createSession(scenario, autoplay);
    this.#island = this.#islandOf(scenario);
    this.#rig.setLimits(this.#limitsOf(this.#island));
    this.#enter(screen);
  }

  /** True when the player can adjust simulation speed (local solo matches & raids). */
  #canSpeed(): boolean {
    return (
      this.#scenario.live !== true &&
      this.#scenario.kind !== 'builder' &&
      this.#watching === null &&
      this.#screen !== 'menu'
    );
  }

  /** Sets up the screen, the controls and the camera for the match that has just been made. */
  #enter(screen: Screen): void {
    const wasMenu = this.#screen === 'menu';
    this.#screen = screen;
    this.#panel = null;
    this.#tourOpen = false;
    this.#lastGuideDone = -1;
    this.#guideCelebration = null;
    this.#celebrationUntil = 0;
    this.#cachedGuide = null;
    this.#freeSpotCache = null;
    this.#warBanner = null;
    this.#warBannerUntil = 0;
    this.#ultimateAura = null;
    this.#ultimateAuraUntil = 0;
    this.#ceremony = null;
    this.#ceremonyUntil = 0;
    this.#combatFeed = [];
    this.#lastFeedLootAt = -Infinity;
    this.#raidStreak = 0;
    this.#comboCount = 0;
    this.#comboBest = 0;
    this.#comboUntil = 0;
    this.#raidUsedParagon = false;
    this.#raidStartedTick = this.#session.sim.world.tick;
    this.#lastRaidReceipt = null;
    this.#lastMatchReceipt = null;
    this.#hitstop = 0;
    this.#teamComms.reset();
    this.#tickDirty = false;
    this.#lastPresentAt = -Infinity;
    this.#stage.clearFovPulse();
    this.#popups?.clear();
    this.#combatText?.clear();
    this.#capture = null;
    this.#log = [];
    this.#alert = null;
    this.#homeAlert = null;
    this.#endedAt = null;
    this.#lastTick = -1;
    this.#turnTo = null;
    this.#views.clear();
    this.#stage.showIsland(this.#island);
    this.#syncTrophyMonuments();
    this.#applyParagonSkins();
    this.#equip(screen);

    this.#rig.spin = screen === 'menu' ? MENU_SPIN : 0;
    // Coming in from the menu, the view keeps turning from where it was and settles.
    const overview = overviewOf(this.#rig.limits);
    this.#rig.flyTo(
      wasMenu && screen !== 'menu' ? { ...overview, yaw: this.#rig.view.yaw } : overview,
    );
    if (screen === 'menu' || !wasMenu) this.#rig.snap();

    if (this.#watching !== null) {
      // A replay tells its own story as it plays.
    } else if (this.#scenario.kind === 'skirmish') {
      // Coming back from a replay to a match that is over, there is nothing to say.
      // The guide of a first match says the same, a step at a time.
      if (this.#session.sim.world.match.phase === 'founding' && !this.#settings.guide) {
        this.#say('Founding is a truce. Build a Quarry and a War Hall, then train an army.');
      }
    } else if (this.#scenario.kind !== 'builder') {
      this.#say('The assault begins.');
    }
    this.#dirty = true;
  }

  /** Hands the player the controls that go with a screen: building at home, raiding away. */
  #equip(screen: Screen): void {
    // The drawer comes back open at the tab it was left on: after a raid, and
    // when the builder starts its island again for another tier.
    if (this.#buildTool !== null) this.#drawerTab = this.#buildTool.tab;
    this.#raidTool = null;
    this.#buildTool = null;
    this.#aidTool = null;
    if (screen === 'build') this.#buildTool = new BuildTool(this.#host, this.#drawerTab);
    else if (screen === 'aid') this.#aidTool = new AidTool(this.#host);
    // A replay is only watched: there is nothing to hold.
    else if (screen !== 'replay') this.#raidTool = new RaidTool(this.#host);
  }

  /**
   * Turns to another island of the match in progress, with the controls that
   * go with it. The camera comes back to where it last was over that island.
   */
  #goTo(island: number, screen: Screen): void {
    const next = this.#session.sim.world.islands[island];
    if (next === undefined) return;
    if (next.id === this.#island.id && screen === this.#screen) return;
    this.#tool?.abandon();
    this.#views.set(this.#island.id, this.#rig.goal);
    this.#island = next;
    this.#screen = screen;
    this.#alert = null;
    this.#combatText?.clear();
    this.#ultimateAura = null;
    this.#ultimateAuraUntil = 0;
    this.#stage.clearFovPulse();
    if (screen === 'build') {
      this.#ceremony = null;
      this.#ceremonyUntil = 0;
    }
    this.#rig.setLimits(this.#limitsOf(next));
    this.#stage.showIsland(next);
    this.#equip(screen);
    this.#rig.flyTo(this.#views.get(next.id) ?? overviewOf(this.#rig.limits));
    this.#rig.snap();
    this.#dirty = true;
  }

  /** In a match: between the player's stronghold and the island their skyship is at. */
  #swapView(): void {
    if (this.#scenario.kind !== 'skirmish') return;
    if (this.#screen === 'raid' || this.#screen === 'aid') {
      this.goHome();
      return;
    }
    const raid = this.#player()?.raid === null ? null : this.#raid();
    if (raid === null) this.#say('Your skyship is at home.');
    else this.#goTo(raid.island, 'raid');
  }

  /** The next raid of the same kind, for a raid that is playing itself. */
  #replay(): void {
    this.#seed = (this.#seed + 1) % MAX_SEED;
    const yaw = this.#rig.view.yaw;
    const openPanel = this.#screen === 'menu' ? this.#panel : null;
    this.#start(provingGroundScenario(this.#seed), this.#screen, true);
    if (openPanel !== null) this.#panel = openPanel;
    // The view carries on turning from where it was.
    this.#rig.flyTo({ yaw });
    this.#rig.snap();
  }

  /** The raid the local player is attacking in, or the last one they did. */
  #raid(): RaidView | null {
    const raids = this.#session.sim.world.raids;
    for (let i = raids.length - 1; i >= 0; i--) {
      const raid = raids[i];
      if (raid?.attackers.includes(this.#session.localPlayer) === true) return raid;
    }
    return null;
  }

  #player(): PlayerView | undefined {
    return this.#session.sim.world.players[this.#session.localPlayer];
  }

  /** True in a match while the player's own stronghold is scouted or under assault. */
  #homeRaided(): boolean {
    return (
      this.#watching === null &&
      this.#scenario.kind === 'skirmish' &&
      raidOn(this.#session.sim.world, this.#session.localPlayer) !== undefined
    );
  }

  /** True while the stronghold is raided and the player is looking at another island. */
  #calledHome(): boolean {
    return this.#homeRaided() && this.#island.id !== this.#session.localPlayer;
  }

  /** The camera's yaw over the player's stronghold, as they left it, for the map of home. */
  #homeYaw(): number {
    const home = this.#session.localPlayer;
    if (this.#island.id === home) return this.#rig.view.yaw;
    return this.#views.get(home)?.yaw ?? overviewOf(this.#rig.limits).yaw;
  }

  #say(line: string): void {
    if (line === '') return;
    const prev = this.#log[this.#log.length - 1];
    if (prev !== undefined) {
      if (prev === line) {
        this.#log = [...this.#log.slice(0, -1), `${line} (×2)`];
        this.#dirty = true;
        return;
      }
      const prefix = `${line} (×`;
      if (prev.startsWith(prefix) && prev.endsWith(')')) {
        const count = Number(prev.slice(prefix.length, -1));
        if (Number.isSafeInteger(count) && count >= 2) {
          this.#log = [...this.#log.slice(0, -1), `${line} (×${count + 1})`];
          this.#dirty = true;
          return;
        }
      }
    }
    this.#log = [...this.#log, line].slice(-LOG_LINES);
    this.#dirty = true;
  }

  #describe(event: SimEvent): void {
    const data = this.#data;
    const local = this.#session.localPlayer;
    const onView = 'island' in event && event.island === this.#island.id;
    // In a match the player has a stronghold of their own, and news from it reads differently.
    const atHome =
      this.#scenario.kind === 'skirmish' && 'island' in event && event.island === local;
    /** Remembers where something worth a look happened: on the island in view, or at home. */
    const mark = (x: number, z: number): void => {
      if (onView) this.#alert = { x, z };
      else if (atHome) this.#homeAlert = { x, z };
    };
    const watching = this.#watching !== null;
    // A replay tells what happens on the island it shows, and nothing else of the match.
    if (watching && !onView) return;
    const world = this.#session.sim.world;
    const seats = world.players.length;
    const cast = castOf(world.players, local, this.#names());
    // Among several Wardens, what happens on a third island is not told blow by blow:
    // only that a raid set out there, and how it ended.
    if (seats > 2 && 'island' in event && !onView && !atHome) {
      const raid = this.#player()?.raid ?? null;
      const away = raid === null ? undefined : world.raids.find((entry) => entry.id === raid);
      // A partner's garrison may hold the player's own squads: that it came out is news too.
      const lent = event.type === 'garrisonSallied' && cast.partners.includes(event.island);
      const news =
        event.type === 'raidStarted' ||
        event.type === 'raidJoined' ||
        event.type === 'raidLeft' ||
        event.type === 'raidEnded' ||
        lent;
      if (event.island !== away?.island && !news) return;
    }
    /**
     * Whose something is, when it is not the player's own: every Warden may
     * have the same Paragon. Outside a match there is only the defender.
     */
    const whose = (owner: number): string | null =>
      owner === local
        ? null
        : this.#scenario.kind === 'skirmish'
          ? wardenName(owner, cast)
          : 'the defender';
    switch (event.type) {
      case 'squadLanded': {
        // A Paragon comes down as a comet of its own, under its own name.
        const hero = data.paragon(event.unitType);
        const name =
          hero === undefined
            ? squadName(data.unit(event.unitType)?.name ?? event.unitType, event.owner, cast)
            : paragonName(hero.name, whose(event.owner));
        // On a partner's island the raiders are not the player's own: it is said where they land.
        const where = atHome
          ? ' on your stronghold'
          : cast.partners.includes(event.island)
            ? " on your partner's stronghold"
            : '';
        this.#say(`${name} landed${where}.`);
        mark(fixedToFloat(event.at.x), fixedToFloat(event.at.y));
        break;
      }
      case 'unitDied': {
        const hero = data.paragon(event.unitType);
        if (hero !== undefined && event.cause !== 'retreated') {
          this.#say(`${paragonName(hero.name, whose(event.owner))} has fallen.`);
          mark(fixedToFloat(event.at.x), fixedToFloat(event.at.y));
        }
        break;
      }
      case 'paragonPowerUsed': {
        const hero = data.paragon(event.paragon);
        const power = hero?.powers[event.slot];
        const name = paragonName(hero?.name ?? event.paragon, whose(event.player));
        this.#say(`${name} used ${power?.name ?? event.power}.`);
        break;
      }
      case 'paragonRevived':
        if (event.player === local && this.#scenario.kind === 'skirmish') {
          const name = data.paragon(event.paragon)?.name ?? event.paragon;
          this.#say(`${name} is back at your stronghold.`);
        }
        break;
      case 'invocationCast':
        this.#say(`${data.invocation(event.invocation)?.name ?? event.invocation} was cast.`);
        break;
      case 'wardenPowerUsed': {
        const power = data.data.wardenPowers.find((entry) => entry.id === event.power);
        const name = power?.name ?? event.power;
        const on =
          event.structure === null
            ? undefined
            : this.#session.sim.world.structures.find((entry) => entry.id === event.structure);
        const building = on === undefined ? undefined : data.structure(on.type)?.name;
        this.#say(wardenUsedLine(event, name, building, local, cast));
        break;
      }
      case 'structureDestroyed': {
        const def = data.structure(event.structureType);
        this.#say(`${atHome ? 'Your' : 'The'} ${def?.name ?? event.structureType} fell.`);
        mark(
          event.tile.tx + (def?.footprint.w ?? 1) / 2,
          event.tile.ty + (def?.footprint.h ?? 1) / 2,
        );
        break;
      }
      case 'structureRemoved':
        if (event.owner === this.#session.localPlayer) {
          const def = data.structure(event.structureType);
          this.#say(`The ${def?.name ?? event.structureType} was removed.`);
        }
        break;
      case 'sigilEarned': {
        const raid = world.raids.find((entry) => entry.id === event.raid);
        this.#say(
          atHome
            ? sigilLostLine(raid?.attackers ?? [], SIGIL_NAMES[event.sigil], cast)
            : `Sigil earned: ${SIGIL_NAMES[event.sigil]}.`,
        );
        if (
          !atHome &&
          this.#activeMission?.bossId !== undefined &&
          !this.#bossBreached &&
          (event.sigil === 'breach' || event.sigil === 'heartfall')
        ) {
          this.#bossBreached = true;
          const line = bossCallout(this.#activeMission.bossId, 'breach');
          if (line !== null) this.#sounds?.callout?.(line);
        }
        break;
      }
      case 'raidStarted':
        if (this.#scenario.kind !== 'skirmish' || watching) break;
        if (event.attackers.includes(local)) {
          this.#say(raidStartedLine(event, local, cast));
          this.#turnTo = { island: event.island, screen: 'raid' };
        } else if (event.defender === local) {
          this.#say(raidStartedLine(event, local, cast));
          // Nothing is built from here to the raid's end: the hand is emptied for the powers.
          this.#buildTool?.putAway();
        } else if (seats > 2) {
          // A partner's raid is one the player can fly along with, while their skyship is home.
          const partners = event.attackers.some((seat) => cast.partners.includes(seat));
          const canJoin = partners && this.#player()?.raid === null;
          // A raid on a partner is one the player can help to turn back.
          const canAid = cast.partners.includes(event.defender);
          const more = canJoin ? ` ${JOIN_FROM_CHART}` : canAid ? ` ${AID_FROM_CHART}` : '';
          this.#say(raidStartedLine(event, local, cast) + more);
        }
        break;
      case 'raidJoined': {
        if (this.#scenario.kind !== 'skirmish' || watching) break;
        const raid = world.raids.find((entry) => entry.id === event.raid);
        if (raid === undefined) break;
        this.#say(raidJoinedLine(event.player, raid, local, cast));
        if (event.player === local) this.#turnTo = { island: event.island, screen: 'raid' };
        break;
      }
      case 'raidLeft': {
        if (this.#scenario.kind !== 'skirmish' || watching) break;
        const raid = world.raids.find((entry) => entry.id === event.raid);
        const defender = raid?.defender ?? event.island;
        this.#say(
          raidLeftLine(event.player, { attackers: event.attackers, defender }, local, cast),
        );
        // No raidEnded comes for the one who left: their raid ends here, and they go home.
        if (event.player === local) {
          this.#raidTool?.cancel();
          this.#turnTo = { island: local, screen: 'build' };
        }
        break;
      }
      case 'raidAssaultStarted':
        if (this.#scenario.kind !== 'skirmish') break;
        if (watching) {
          this.#say('The assault begins.');
        } else if (atHome) {
          this.#say('Your stronghold is under raid. Defend it with your Warden powers.');
        } else if (this.#player()?.raid === event.raid) this.#say('The assault begins.');
        break;
      case 'raidEnded': {
        const loot = resourcesInWords(event.loot);
        if (atHome) {
          this.#say(homeRaidEndedLine(event.attackers, loot, cast));
          this.#buildTool?.putAway();
          this.#homeAlert = null;
          break;
        }
        const mine = this.#scenario.kind === 'skirmish' && event.attackers.includes(local);
        // A raid between two other Wardens is news, and nothing in the player's hand changes.
        if (seats > 2 && !mine && !watching) {
          this.#say(otherRaidEndedLine(event, cast));
          break;
        }
        this.#say(mine ? ownRaidEndedLine(event.attackers, loot) : 'The raid is over.');
        this.#raidTool?.cancel();
        if (!watching && this.#screen !== 'menu' && !this.#session.autoplay) {
          this.#grantPostRaidProgress(event.sigils.length);
        }
        break;
      }
      case 'matchPhaseChanged':
        if (event.phase === 'openWar') this.#say('Open war. Raids are open.');
        else if (event.phase === 'starfall')
          this.#say('Starfall. Every gain of Renown is doubled.');
        else if (event.phase === 'ended') {
          this.#say('The match is over.');
          // A match played to the end goes on the Warden's record. A replay of it does not.
          const player = this.#player();
          if (!watching && this.#scenario.kind === 'skirmish' && player !== undefined) {
            const result = matchOverOf(world, player);
            if (result !== null) {
              const modeLabel = this.#scenario.live
                ? 'Online'
                : world.players.length > 2
                  ? world.players.some((p) => p.id !== player.id && p.team === player.team)
                    ? 'Teams'
                    : 'Free-for-all'
                  : 'Skirmish';
              this.#account.matchEnded(result, modeLabel, this.#settings.paragon);
              if (!(this.#session instanceof LiveSession) || this.#session.fromStart) {
                saveReplay(this.#store, {
                  id: `match-${Date.now()}-${world.tick}`,
                  savedAt: Date.now(),
                  title: `${modeLabel} · ${result.outcome.toUpperCase()}`,
                  mode: modeLabel,
                  outcome: result.outcome,
                  durationTicks: world.tick,
                  setup: this.#scenario.setup,
                  commands: this.#session.record.map((entry) => ({
                    tick: entry.tick,
                    seat: entry.command.player,
                    command: entry.command.command,
                  })),
                });
              }
              const xp = result.outcome === 'won' ? 220 : 120;
              this.#awardActiveParagonXp(xp);
              const myStanding = result.standings.find((entry) => entry.local);
              const matchReceipt = recordMatchOutcome(this.#chronicle, {
                outcome: result.outcome,
                renown: myStanding?.teamRenown ?? 0,
                sigils: myStanding?.sigils ?? 0,
                destroyed: myStanding?.destroyed ?? 0,
                teams: result.teams,
                online: this.#scenario.live === true,
                dayKey: todayKey(),
                paragonMasteryRank: masterySummaryFor(this.#account.mastery, this.#settings.paragon)
                  .rank,
              });
              this.#chronicle = matchReceipt.next;
              this.#lastMatchReceipt = matchReceipt;
              saveChronicle(this.#store, this.#chronicle);
              if (matchReceipt.leveledUp) {
                this.#showRewardToast(
                  `Warden Level ${matchReceipt.newLevel}!`,
                  '+1 Talent Point · +1 Gilded Vault Key earned!',
                );
              }
            }
          }
        }
        break;
      case 'structureCompleted': {
        if (!atHome) break;
        const def = data.structure(event.structureType);
        // A Starheart's new level is a new tier, which has a line of its own.
        if (def === undefined || def.category === 'core') break;
        // A building with a panel of its own says where to find it, the first time.
        const next = event.level <= 1 && def.role !== undefined ? FIRST_STEPS[def.role] : '';
        this.#say(
          event.level <= 1
            ? `The ${def.name} is finished.${next === '' ? '' : ` ${next}`}`
            : `The ${def.name} reached level ${event.level}.`,
        );
        break;
      }
      case 'structureModeSet':
        if (event.owner === local) {
          const def = data.structure(event.structureType);
          const mode = def === undefined ? undefined : modeOf(def, event.mode);
          this.#say(
            `Your ${def?.name ?? event.structureType} is set to ${mode?.name ?? event.mode}.`,
          );
        }
        break;
      case 'trapSprung': {
        const def = data.structure(event.structureType);
        if (atHome || onView) this.#say(trapSprungLine(def, event.structureType, atHome));
        mark(fixedToFloat(event.at.x), fixedToFloat(event.at.y));
        break;
      }
      case 'trapsRearmed':
        if (event.player === local) {
          const count = event.structures.length;
          const cost = resourcesInWords(event.cost);
          this.#say(
            `${count} ${count === 1 ? 'trap' : 'traps'} re-armed${cost === '' ? '' : ` for ${cost}`}.`,
          );
        }
        break;
      case 'invocationPrepared':
        if (event.player === local && this.#scenario.kind === 'skirmish') {
          const name = data.invocation(event.invocation)?.name ?? event.invocation;
          this.#say(`${name} is prepared. Cast it on your next raid.`);
        }
        break;
      case 'researchCompleted':
        if (event.player === local) {
          const name =
            (data.unit(event.subject) ?? data.invocation(event.subject))?.name ?? event.subject;
          this.#say(`Research is done: ${name} is now level ${event.level}.`);
        }
        break;
      case 'squadGarrisoned': {
        // What stands in a rival's hall is not the player's to know.
        const line = squadGarrisonedLine(
          event,
          local,
          data.unit(event.unitType)?.name ?? event.unitType,
          cast,
        );
        if (line !== null) this.#say(line);
        break;
      }
      case 'squadLoaded': {
        // What rides in a rival's siege unit is not the player's to know.
        if (event.player !== local && event.host !== local) break;
        const host = world.players[event.host];
        const carrier = host?.squads
          .filter((stock) => stock.count > 0)
          .map((stock) => data.unit(stock.unitType))
          .find((def) => carryRoomOf(def) > 0);
        const squad = data.unit(event.unitType)?.name ?? event.unitType;
        this.#say(squadLoadedLine(event, local, squad, carrier?.name ?? 'siege unit', cast));
        break;
      }
      case 'squadReleased': {
        const carrier = data.unit(event.carrierType)?.name ?? event.carrierType;
        const squad = data.unit(event.unitType)?.name ?? event.unitType;
        this.#say(squadReleasedLine(carrier, squad));
        mark(fixedToFloat(event.at.x), fixedToFloat(event.at.y));
        break;
      }
      case 'garrisonSallied': {
        const line = garrisonSalliedLine(event.island, local, cast, onView);
        if (line !== null) this.#say(line);
        mark(fixedToFloat(event.at.x), fixedToFloat(event.at.y));
        break;
      }
      case 'ascended':
        if (event.player === local) this.#say(`You reached Ascension tier ${roman(event.tier)}.`);
        break;
      case 'squadTrained':
        if (event.player === local) {
          this.#say(`A ${data.unit(event.unitType)?.name ?? event.unitType} squad is ready.`);
        }
        break;
      case 'squadsReturned':
        if (event.player === local) {
          const name = data.unit(event.unitType)?.name ?? event.unitType;
          const wait = Math.ceil(Math.max(0, event.readyTick - event.tick) / TICK_RATE);
          this.#say(
            `${event.count} ${name} ${event.count === 1 ? 'squad' : 'squads'} flew home. Ready again in ${wait} seconds.`,
          );
        }
        break;
      case 'skyDropClaimed':
        if (event.player === local) {
          this.#say(`Sky-Drop claimed: ${skyDropRewardLabel(event.kind, event.amount)}.`);
        }
        break;
      case 'warOrderCompleted':
        if (event.player === local) {
          this.#say(`War Order #${event.serial} complete: ${formatReward(event.reward)}.`);
        }
        break;
      case 'structuresUpgraded':
        if (event.player === local) {
          this.#say(structuresUpgradedLine(event.structures.length, event.structures.length));
        }
        break;
      case 'resourcesSent': {
        const line = resourcesSentLine(
          event.from,
          event.to,
          event.resource,
          event.received,
          local,
          cast,
        );
        if (line !== null) this.#say(line);
        break;
      }
      case 'wispLent': {
        const line = wispLentLine(event.from, event.to, local, cast);
        if (line !== null) this.#say(line);
        break;
      }
      case 'allyReinforced': {
        const line = allyReinforcedLine(
          event.player,
          event.island,
          data.unit(event.unitType)?.name ?? event.unitType,
          local,
          cast,
        );
        if (line !== null) this.#say(line);
        break;
      }
      case 'aidRecalled': {
        const line = aidRecalledLine(event.player, local, cast);
        if (line !== null) this.#say(line);
        break;
      }
      case 'teamBondBurst': {
        const raid = world.raids.find((r) => r.id === event.raid);
        if (raid?.attackers.includes(local) || event.island === this.#island.id) {
          this.#say(teamBondBurstLine(event.comboCount));
        }
        break;
      }
      case 'commandRejected':
        if (event.player === this.#session.localPlayer) this.#say(rejectionText(event.reason));
        break;
      default:
        break;
    }
  }

  #reducedMotion(): boolean {
    if (this.#settings.reducedMotion) return true;
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  #cinematicsAllowed(): boolean {
    return this.#settings.cinematicEffects && !this.#reducedMotion();
  }

  /** Schedules a solo/campaign impact hitstop beat; strictly suppressed in menu, autoplay, live multiplayer, or reduced motion. */
  #applyHitstop(seconds: number): void {
    if (
      this.#screen === 'menu' ||
      this.#session.autoplay ||
      this.#scenario.live === true ||
      this.#clockHeld ||
      this.#watching !== null ||
      !this.#cinematicsAllowed()
    ) {
      return;
    }
    this.#hitstop = Math.max(this.#hitstop, seconds);
  }

  #pushFeed(text: string, tone: CombatFeedTone, icon: string): void {
    const entry = {
      item: { id: this.#nextBannerId++, text, tone, icon },
      expiresAt: this.#clockNow + FEED_TTL_MS,
    };
    this.#combatFeed = [...this.#combatFeed, entry].slice(-MAX_FEED_ITEMS);
    this.#dirty = true;
  }

  /** Drives dramatic war banners, stingers, ceremonies, ultimate punch, combat feed, and 3D telemetry. */
  #battleJuice(event: SimEvent): void {
    if (this.#screen === 'menu' || this.#watching !== null) return;
    const world = this.#session.sim.world;
    const local = this.#session.localPlayer;
    const viewedIsland = this.#island.id;

    // Track per-raid destruction streaks & timed Combo Chains for dopamine rewards.
    if (event.type === 'raidStarted' && event.attackers.includes(local)) {
      this.#raidStreak = 0;
      this.#comboCount = 0;
      this.#comboBest = 0;
      this.#comboUntil = 0;
      this.#raidUsedParagon = false;
      this.#raidStartedTick = world.tick;
      this.#lastRaidReceipt = null;
    } else if (event.type === 'squadLanded' && event.owner === local) {
      if (this.#data.paragon(event.unitType) !== undefined) {
        const wasUsed = this.#raidUsedParagon;
        this.#raidUsedParagon = true;
        if (!wasUsed && this.#activeMission !== null) {
          this.#sounds?.playStreakTick?.(7);
          this.#dirty = true;
        }
      }
    } else if (event.type === 'raidEnded' && event.attackers.includes(local)) {
      this.#raidStreak = 0;
      this.#comboCount = 0;
    } else if (event.type === 'structureDestroyed') {
      const raid = world.raids.find((r) => r.island === event.island && r.phase !== 'ended');
      if (
        raid?.attackers.includes(local) === true &&
        this.#data.structure(event.structureType)?.countsForDestruction === true
      ) {
        this.#raidStreak += 1;
        this.#comboCount = (this.#clockNow <= this.#comboUntil ? this.#comboCount : 0) + 1;
        this.#comboBest = Math.max(this.#comboBest, this.#comboCount);
        this.#comboUntil = this.#clockNow + 6500;
        if (this.#comboCount >= 2) {
          this.#sounds?.playStreakTick?.(this.#comboCount);
          this.#dirty = true;
        }
      }
    }

    const banner = battleBannerFor(event, world, this.#data, local, this.#raidStreak);
    if (banner !== null) {
      this.#warBanner = { id: this.#nextBannerId++, ...banner };
      this.#warBannerUntil = this.#clockNow + 2900;
      this.#dirty = true;
    }

    // Non-DOM battle juice: M4 musical stingers, ceremonies, Paragon ultimate punch, and combat feed.
    // Routine multi-unit combat hitstops are intentionally omitted to keep heavy battles stutter-free.
    switch (event.type) {
      case 'structureDestroyed': {
        if (event.island !== viewedIsland) break;
        const def = this.#data.structure(event.structureType);
        if (event.structureType === 'starheart') {
          this.#sounds?.playStinger?.('collapseHeart');
          if (this.#cinematicsAllowed()) this.#stage.pulseFov(-2.6, 0.08, 0.34);
          this.#applyHitstop(0.045);
          this.#pushFeed('Starheart shattered!', 'sigil', '✦');
        } else if (def !== undefined && def.category !== 'wall') {
          this.#pushFeed(`${def.name} razed`, 'kill', '⚔');
        }
        break;
      }
      case 'trapSprung': {
        if (event.island !== viewedIsland) break;
        const def = this.#data.structure(event.structureType);
        this.#pushFeed(`${def?.name ?? 'Trap'} sprung!`, 'alert', '!');
        break;
      }
      case 'teamBondBurst': {
        if (event.island !== viewedIsland) break;
        this.#pushFeed(`Team Bond Surge #${event.comboCount}!`, 'power', '✦');
        break;
      }
      case 'projectileLanded':
      case 'pulseStruck':
        break;
      case 'unitDied': {
        if (event.island !== viewedIsland) break;
        const hero = this.#data.paragon(event.unitType);
        if (hero !== undefined) {
          this.#pushFeed(`${hero.name} fallen`, 'kill', '☠');
        } else if (event.cause === 'fell') {
          this.#pushFeed('Raider blown overboard', 'alert', '!');
        }
        break;
      }
      case 'garrisonSallied': {
        if (event.island !== viewedIsland) break;
        this.#pushFeed('Garrison sallied!', 'alert', '!');
        break;
      }
      case 'skyDropClaimed': {
        if (event.island !== viewedIsland) break;
        this.#pushFeed(skyDropRewardLabel(event.kind, event.amount), 'loot', '◆');
        break;
      }
      case 'lootTaken': {
        const raid = world.raids.find((r) => r.id === event.raid);
        if (raid?.island !== viewedIsland || !raid.attackers.includes(local)) break;
        if (event.amount > 0 && this.#clockNow - this.#lastFeedLootAt >= 1200) {
          this.#lastFeedLootAt = this.#clockNow;
          const resName =
            event.resource === 'aether'
              ? 'Aether'
              : event.resource === 'starshards'
                ? 'Starshards'
                : 'Skystone';
          this.#pushFeed(`+${Math.round(event.amount)} ${resName}`, 'loot', '◆');
        }
        break;
      }
      case 'paragonPowerUsed': {
        if (event.island !== viewedIsland) break;
        const hero = this.#data.paragon(event.paragon);
        const power = hero?.powers[event.slot];
        if (hero !== undefined && power !== undefined) {
          this.#pushFeed(`${hero.name}: ${power.name}`, 'power', '⚡');
        }
        const isUltimate = event.slot === 2 || ULTIMATE_POWER_IDS.has(event.power);
        if (isUltimate && this.#cinematicsAllowed()) {
          // Single runtime FOV pulse authority: Stage.pulseFov applies a render-only -3.5°
          // pulse and restores exact baseFov after render so picking never drifts and the
          // pulse is never doubled by CameraRig.pulseFov.
          this.#stage.pulseFov(-3.5, 0.12, 0.42);
          if (isParagonId(event.paragon)) {
            const theme = PARAGON_THEMES[event.paragon];
            this.#ultimateAura = {
              id: this.#nextBannerId++,
              paragon: event.paragon,
              accent: theme.accent,
              glow: theme.accentGlow,
            };
            this.#ultimateAuraUntil = this.#clockNow + ULTIMATE_AURA_MS;
            this.#dirty = true;
          }
          this.#applyHitstop(0.065);
        }
        break;
      }
      case 'invocationCast': {
        if (event.island !== viewedIsland) break;
        const inv = this.#data.invocation(event.invocation);
        if (inv !== undefined) {
          this.#pushFeed(`${inv.name} cast`, 'power', '✧');
        }
        break;
      }
      case 'sigilEarned': {
        const raid = world.raids.find((r) => r.id === event.raid);
        const attacking = raid?.attackers.includes(local) === true;
        const defending = raid?.defender === local;
        if (!attacking && !defending && event.island !== viewedIsland) break;
        // Match cues.ts sigil mapping so SoundEngine def.gap prevents double SFX while MusicPlayer triggers stinger.
        const stinger: StingerKind =
          event.sigil === 'ruin' ? 'sigil3' : event.sigil === 'heartfall' ? 'sigil2' : 'sigil1';
        this.#sounds?.playStinger?.(stinger);
        const sigilCount =
          raid?.sigils.length ?? (event.sigil === 'ruin' ? 3 : event.sigil === 'heartfall' ? 2 : 1);
        if (attacking) {
          this.#ceremony = {
            id: this.#nextBannerId++,
            kind: 'sigil',
            title: `${SIGIL_NAMES[event.sigil].toUpperCase()} SIGIL`,
            subtitle: `${sigilCount} of 3 Sigils Claimed`,
            sigilCount,
          };
          this.#ceremonyUntil = this.#clockNow + 2800;
          this.#dirty = true;
        }
        this.#pushFeed(
          attacking
            ? `${SIGIL_NAMES[event.sigil]} Sigil claimed`
            : `${SIGIL_NAMES[event.sigil]} Sigil lost`,
          attacking ? 'sigil' : 'alert',
          attacking ? '★' : '!',
        );
        break;
      }
      case 'ascended': {
        if (event.player !== local) break;
        this.#sounds?.playStinger?.('ascended');
        this.#ceremony = {
          id: this.#nextBannerId++,
          kind: 'ascension',
          title: `ASCENSION TIER ${roman(event.tier)}`,
          subtitle: 'Starheart ascended — new defenses & forces unlocked',
        };
        this.#ceremonyUntil = this.#clockNow + 3200;
        this.#dirty = true;
        this.#pushFeed(`Ascended to Tier ${roman(event.tier)}`, 'sigil', '★');
        break;
      }
      case 'raidEnded': {
        const raiding = event.attackers.includes(local);
        if (raiding || event.defender === local) {
          const won = raiding ? event.sigils.length > 0 : event.sigils.length === 0;
          this.#sounds?.playStinger?.(won ? 'victory' : 'defeat');
        }
        if (this.#expedition !== null && this.#expedition.status === 'active') {
          const bossAlive = (world.bosses ?? []).some(
            (boss) => boss.island === event.island && !boss.defeated,
          );
          const stageCleared = event.sigils.length > 0 || !bossAlive;
          if (stageCleared) {
            const choices = world.expedition?.pendingChoices;
            this.#expedition = onStageWon(
              this.#expedition,
              choices !== undefined && choices.length > 0 ? choices : undefined,
            );
            this.#expeditionBest = saveExpeditionBest(this.#store, this.#expedition);
            if (this.#expedition.status === 'victory') {
              const endlessStage = this.#expedition.stage > 5;
              this.#ceremony = {
                id: this.#nextBannerId++,
                kind: 'ascension',
                title: endlessStage
                  ? `ENDLESS STAGE ${this.#expedition.stage} CONQUERED`
                  : 'SKY-EXPEDITION CONQUERED',
                subtitle: endlessStage
                  ? 'Ascend further to test your fleet against Apex Titans!'
                  : 'All 5 Sky-Titan fortresses vanquished — Endless Ascension unlocked!',
              };
              this.#ceremonyUntil = this.#clockNow + 3600;
              this.#pushFeed(
                endlessStage
                  ? `Endless Stage ${this.#expedition.stage} Cleared!`
                  : 'Sky-Expedition Victory — All 5 Stages Cleared!',
                'sigil',
                '★',
              );
              if (endlessStage && this.#expedition.stage % 3 === 0) {
                this.#chronicle = {
                  ...this.#chronicle,
                  keys: {
                    ...this.#chronicle.keys,
                    mythic: this.#chronicle.keys.mythic + 1,
                  },
                };
                saveChronicle(this.#store, this.#chronicle);
                this.#showRewardToast(
                  `Endless Milestone · Stage ${this.#expedition.stage}`,
                  'Earned +1 Mythic Vault Key!',
                );
              }
            } else {
              this.#pushFeed(
                `Stage ${this.#expedition.stage} Cleared — Draft a Relic!`,
                'loot',
                '✦',
              );
            }
          } else {
            this.#expedition = onStageLost(this.#expedition);
            this.#expeditionBest = saveExpeditionBest(this.#store, this.#expedition);
            this.#pushFeed(`Expedition halted on Stage ${this.#expedition.stage}`, 'alert', '!');
          }
          this.#dirty = true;
        }
        break;
      }
      case 'comboTriggered': {
        if (event.island !== viewedIsland) break;
        const label =
          event.kind === 'singularity'
            ? 'SINGULARITY COMBO!'
            : event.kind === 'arcOverload'
              ? 'ARC OVERLOAD!'
              : 'FIRESTORM SWEEP!';
        this.#applyHitstop(0.06);
        this.#pushFeed(label, 'power', '✦');
        this.#popups?.spawn(
          event.island,
          fixedToFloat(event.at.x),
          2.6,
          fixedToFloat(event.at.y),
          label,
          'gold',
          1.9,
        );
        break;
      }
      case 'perfectWard': {
        if (event.island !== viewedIsland) break;
        this.#applyHitstop(0.055);
        this.#pushFeed(`Perfect Ward! +${event.refundedAether} Aether`, 'power', '◆');
        this.#popups?.spawn(
          event.island,
          fixedToFloat(event.at.x),
          2.4,
          fixedToFloat(event.at.y),
          'PERFECT WARD!',
          'aether',
          1.8,
        );
        break;
      }
      case 'rallyFlareUsed': {
        if (event.island !== viewedIsland) break;
        this.#pushFeed('Rally Flare — All squads converging!', 'power', '▲');
        this.#popups?.spawn(
          event.island,
          fixedToFloat(event.at.x),
          2.2,
          fixedToFloat(event.at.y),
          'RALLY FLARE!',
          'gold',
          1.7,
        );
        break;
      }
      case 'bossPhaseShift': {
        if (event.island !== viewedIsland) break;
        const def = bossTitanById(event.bossId);
        const bossName = def.name;
        this.#applyHitstop(0.08);
        this.#sounds?.playStinger?.('bossPhaseShift');
        this.#warBanner = {
          id: this.#nextBannerId++,
          kicker: 'BOSS TITAN',
          title: `${bossName.toUpperCase()} — PHASE ${roman(event.phase)}`,
          detail:
            event.phase === 3
              ? 'Final Enrage — Expose the Weak Point!'
              : 'Titan power surging — Watch ground telegraphs!',
          tone: 'crimson',
        };
        this.#warBannerUntil = this.#clockNow + 3200;
        this.#pushFeed(`${bossName} entered Phase ${roman(event.phase)}`, 'alert', '☠');
        this.#dirty = true;
        break;
      }
      case 'chainTopple': {
        if (event.island !== viewedIsland) break;
        this.#applyHitstop(0.05);
        this.#popups?.spawn(
          event.island,
          fixedToFloat(event.at.x),
          2.5,
          fixedToFloat(event.at.y),
          'DOMINO TOPPLE!',
          'gold',
          1.7,
        );
        break;
      }
      case 'rimCrumble': {
        if (event.island !== viewedIsland) break;
        this.#pushFeed('Island cliff rim shattered!', 'alert', '▼');
        break;
      }
      case 'worldEventTriggered': {
        const label =
          event.kind === 'starheartMeteor'
            ? `Starheart Meteor landed (+${event.renownReward} Renown)`
            : `Bounty Surge active (+${event.renownReward} Renown)`;
        this.#pushFeed(label, 'loot', '★');
        this.#dirty = true;
        break;
      }
      case 'relicDrafted': {
        const def = relicById(event.relicId);
        this.#pushFeed(`Relic forged: ${def?.name ?? event.relicId}`, 'loot', '✦');
        this.#dirty = true;
        break;
      }
      default:
        break;
    }

    // Feed pooled 3D-projected floating combat telemetry when enabled.
    this.#combatText?.onEvent(event, world, this.#data, {
      viewedIsland,
      localPlayer: local,
      now: this.#clockNow,
      enabled: this.#settings.combatNumbers,
      reducedMotion: this.#reducedMotion(),
    });

    const popups = this.#popups;
    if (popups === null) return;
    const combatHandlesOverlap = this.#combatText !== null && this.#settings.combatNumbers;

    switch (event.type) {
      case 'skyDropClaimed': {
        if (event.island !== viewedIsland || combatHandlesOverlap) break;
        const tone: PopupTone =
          event.kind === 'aether'
            ? 'aether'
            : event.kind === 'starshards'
              ? 'shard'
              : event.kind === 'chrono'
                ? 'chrono'
                : 'gold';
        popups.spawn(
          event.island,
          fixedToFloat(event.at.x),
          1.35,
          fixedToFloat(event.at.y),
          skyDropRewardLabel(event.kind, event.amount).toUpperCase(),
          tone,
          1.8,
        );
        break;
      }
      case 'structureDestroyed': {
        if (event.island !== viewedIsland || combatHandlesOverlap) break;
        const def = this.#data.structure(event.structureType);
        const x = event.tile.tx + (def?.footprint.w ?? 2) / 2;
        const z = event.tile.ty + (def?.footprint.h ?? 2) / 2;
        if (event.structureType === 'starheart') {
          popups.spawn(event.island, x, 3.2, z, 'HEARTFALL!', 'victory', 2.0);
        } else if (event.toppleDirection !== null) {
          popups.spawn(event.island, x, 2.8, z, 'TOPPLED!', 'gold', 1.7);
        }
        break;
      }
      case 'trapSprung':
        if (event.island !== viewedIsland) break;
        popups.spawn(
          event.island,
          fixedToFloat(event.at.x),
          1.2,
          fixedToFloat(event.at.y),
          'AMBUSHED!',
          'danger',
          1.5,
        );
        break;
      case 'unitDied':
        if (event.island === viewedIsland && event.cause === 'fell') {
          popups.spawn(
            event.island,
            fixedToFloat(event.at.x),
            1.4,
            fixedToFloat(event.at.y),
            'OVERBOARD!',
            'danger',
            1.5,
          );
        }
        break;
      case 'garrisonSallied':
        if (event.island !== viewedIsland) break;
        popups.spawn(
          event.island,
          fixedToFloat(event.at.x),
          1.8,
          fixedToFloat(event.at.y),
          'GARRISON AMBUSH!',
          'gold',
          1.6,
        );
        break;
      case 'lootTaken': {
        if (combatHandlesOverlap || !this.#settings.combatNumbers) break;
        const raid = world.raids.find((r) => r.id === event.raid);
        if (raid?.island !== viewedIsland || !raid.attackers.includes(local)) break;
        if (event.amount <= 0 || this.#clockNow - this.#lastLootPopupAt < 900) break;
        const resName =
          event.resource === 'aether'
            ? 'Aether'
            : event.resource === 'starshards'
              ? 'Starshards'
              : 'Skystone';
        const tone: PopupTone =
          event.resource === 'aether'
            ? 'aether'
            : event.resource === 'starshards'
              ? 'shard'
              : 'gold';
        const structure = world.structures.find((s) => s.id === event.structure);
        if (structure === undefined) break;
        const def = this.#data.structure(structure.type);
        const size = def === undefined ? { w: 2, h: 2 } : footprintOf(def, structure.facing);
        this.#lastLootPopupAt = this.#clockNow;
        popups.spawn(
          raid.island,
          structure.tile.tx + size.w / 2,
          1.8,
          structure.tile.ty + size.h / 2,
          `+${event.amount} ${resName}`,
          tone,
          1.45,
        );
        break;
      }
      case 'squadLanded': {
        if (event.island !== viewedIsland) break;
        const hero = this.#data.paragon(event.unitType);
        if (hero !== undefined) {
          popups.spawn(
            event.island,
            fixedToFloat(event.at.x),
            2.2,
            fixedToFloat(event.at.y),
            `${hero.name.toUpperCase()} LANDS!`,
            event.owner === local ? 'victory' : 'danger',
            1.8,
          );
        }
        break;
      }
      case 'paragonPowerUsed': {
        if (combatHandlesOverlap) break;
        const hero = this.#data.paragon(event.paragon);
        const power = hero?.powers[event.slot];
        if (power !== undefined) {
          const spot = event.at ?? event.from;
          popups.spawn(
            event.island,
            fixedToFloat(spot.x),
            2.4,
            fixedToFloat(spot.y),
            `${power.name.toUpperCase()}!`,
            event.player === local ? 'gold' : 'danger',
            1.5,
          );
        }
        break;
      }
      case 'paragonRevived': {
        const hero = this.#data.paragon(event.paragon);
        if (hero !== undefined) {
          popups.spawn(
            event.island,
            fixedToFloat(event.at.x),
            2.4,
            fixedToFloat(event.at.y),
            `${hero.name.toUpperCase()} RISES!`,
            event.player === local ? 'victory' : 'gold',
            1.9,
          );
        }
        break;
      }
      case 'sigilEarned': {
        const heart = world.structures.find(
          (s) => s.island === event.island && this.#data.structure(s.type)?.category === 'core',
        );
        const x = heart === undefined ? fixedToFloat(this.#island.centre.x) : heart.tile.tx + 2;
        const z = heart === undefined ? fixedToFloat(this.#island.centre.y) : heart.tile.ty + 2;
        popups.spawn(
          event.island,
          x,
          4.2,
          z,
          `${SIGIL_NAMES[event.sigil].toUpperCase()} SIGIL!`,
          event.island === local ? 'danger' : 'victory',
          2.0,
        );
        break;
      }
      case 'structureCompleted': {
        if (event.island !== local || this.#scenario.kind !== 'skirmish') break;
        const def = this.#data.structure(event.structureType);
        if (def === undefined || def.category === 'core' || def.category === 'wall') break;
        const built = world.structures.find((s) => s.id === event.structure);
        if (built === undefined) break;
        const size = footprintOf(def, built.facing);
        popups.spawn(
          local,
          built.tile.tx + size.w / 2,
          def.heightMilli / 1000 + 1.4,
          built.tile.ty + size.h / 2,
          event.level <= 1
            ? `${def.name.toUpperCase()} BUILT!`
            : `${def.name.toUpperCase()} LV.${event.level}!`,
          'gold',
          1.7,
        );
        break;
      }
      case 'ascended': {
        if (event.player !== local) break;
        const heart = world.structures.find(
          (s) => s.owner === local && this.#data.structure(s.type)?.category === 'core',
        );
        if (heart !== undefined) {
          popups.spawn(
            local,
            heart.tile.tx + 2,
            4.8,
            heart.tile.ty + 2,
            `ASCENSION TIER ${roman(event.tier)}!`,
            'victory',
            2.2,
          );
        }
        break;
      }
      case 'researchCompleted': {
        if (event.player !== local) break;
        const subject =
          (this.#data.unit(event.subject) ?? this.#data.invocation(event.subject))?.name ??
          event.subject;
        const spire =
          world.structures.find(
            (s) => s.owner === local && this.#data.structure(s.type)?.role === 'researches',
          ) ??
          world.structures.find(
            (s) => s.owner === local && this.#data.structure(s.type)?.category === 'core',
          );
        if (spire !== undefined) {
          popups.spawn(
            local,
            spire.tile.tx + 1.5,
            3.4,
            spire.tile.ty + 1.5,
            `${subject.toUpperCase()} LV.${event.level}!`,
            'aether',
            1.9,
          );
        }
        break;
      }
      case 'warOrderCompleted': {
        if (event.player !== local) break;
        const heart = world.structures.find(
          (s) => s.owner === local && this.#data.structure(s.type)?.category === 'core',
        );
        if (heart !== undefined) {
          popups.spawn(
            local,
            heart.tile.tx + 2,
            4.5,
            heart.tile.ty + 2,
            `WAR ORDER: ${formatReward(event.reward)}`,
            'victory',
            2.1,
          );
        }
        break;
      }
      default:
        break;
    }
  }

  /** Sends a command if the simulation would take it. Says why when it would not. */
  #send(command: Command): boolean {
    // Replays and read-only spectators cannot issue commands.
    if (this.#watching !== null || this.#spectating) return false;
    const reason = this.#session.check(command);
    if (reason !== null) {
      this.#say(rejectionText(reason));
      return false;
    }
    this.#session.send(command);
    return true;
  }

  // -------------------------------------------------------------------------
  // Keys
  // -------------------------------------------------------------------------

  #act(action: string, at: number): void {
    // First whatever the held keys asked for before this press. Without this
    // a pan let go just before Home would be added on after it.
    this.#steer(at);
    if (this.#watching !== null && !WATCH_ACTIONS.includes(action)) return;
    switch (action) {
      case 'cancel':
        if (this.#tool?.cancel() !== true) this.openPanel('pause');
        break;
      case 'toggleReadout':
        this.changeSetting('showReadout', !this.#settings.showReadout);
        break;
      case 'toggleMute':
        this.changeSetting('muted', !this.#settings.muted);
        this.#say(this.#settings.muted ? 'Sound off.' : 'Sound on.');
        break;
      case 'resetCamera':
        this.#rig.setFollowMode(false);
        this.#rig.flyTo({ ...overviewOf(this.#rig.limits), yaw: this.#rig.goal.yaw });
        this.#dirty = true;
        break;
      case 'toggleFollowCam':
        this.toggleFollowCam();
        break;
      case 'rallyFlare':
        this.armRallyFlare();
        break;
      case 'quickBlueprint':
        this.quickDeployBlueprint();
        break;
      case 'swapView':
        this.#swapView();
        break;
      case 'buildNext':
        this.buildNext();
        break;
      case 'jumpToAlert':
        // Away while the stronghold is raided, the key is the way home.
        if (this.#calledHome()) {
          this.goHome();
        } else if (this.#alert !== null) {
          this.#rig.flyTo({
            focusX: this.#alert.x,
            focusZ: this.#alert.z,
            distance: Math.min(this.#rig.goal.distance, ALERT_DISTANCE),
          });
        }
        break;
      default:
        this.#tool?.act(action);
        break;
    }
  }

  #onRawKey(event: KeyboardEvent): void {
    const capture = this.#capture;
    if (capture !== null) {
      event.preventDefault();
      event.stopPropagation();
      this.#capture = null;
      if (event.code !== 'Escape' && isBindable(event.code)) {
        const result = rebind(this.#settings.bindings, capture.action, capture.place, event.code);
        this.#settings = { ...this.#settings, bindings: result.bindings };
        saveSettings(this.#store, this.#settings);
        const lost = result.displaced.map((id) => actionDef(id)?.label ?? id);
        this.#notice =
          lost.length === 0 ? null : `${keyLabel(event.code)} was taken from: ${lost.join(', ')}.`;
      }
      this.#dirty = true;
      return;
    }
    if (this.#tourOpen && event.code === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.#tourOpen = false;
      this.#dirty = true;
      return;
    }
    if (this.#panel !== null && event.code === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closePanel();
      return;
    }
    if (this.#teamComms.pingMode !== null && event.code === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.#teamComms.clearPingMode();
      this.#dirty = true;
      return;
    }
    if (
      this.#playing &&
      this.#panel === null &&
      !event.repeat &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      event.code === 'KeyG'
    ) {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"]') !== null;
      if (!typing && partnersOf(this.#session.sim.world, this.#session.localPlayer).length > 0) {
        event.preventDefault();
        this.setTeamPingMode(this.#teamComms.pingMode === null ? 'attack' : null);
        return;
      }
    }
    if (
      this.#screen === 'menu' &&
      this.#panel === null &&
      !event.repeat &&
      (event.code === 'Enter' || event.code === 'Space')
    ) {
      const target = event.target;
      const interactive =
        target instanceof HTMLElement &&
        target.closest('button, a, input, select, textarea, [role="button"]') !== null;
      if (!interactive) {
        event.preventDefault();
        this.playProvingGround();
      }
    }
  }

  // -------------------------------------------------------------------------
  // What the interface shows
  // -------------------------------------------------------------------------

  #model(now = 0): UiModel {
    const world = this.#session.sim.world;
    const player = this.#player();
    const raid = this.#raid();
    const inMatch = this.#screen !== 'menu' && player !== undefined;
    const bindings = this.#settings.bindings;
    // Summing up the whole state is only worth doing every tick while someone is watching.
    if (this.#settings.showReadout || world.tick % 20 === 0 || this.#checksum === 0) {
      this.#checksum = this.#session.sim.checksum();
    }

    const buildTool = this.#buildTool;
    const watching = this.#watching;

    const armed = this.#raidTool?.armed ?? null;
    const armedKind =
      armed === null
        ? null
        : armed.kind === 'squad'
          ? 'squad'
          : armed.kind === 'paragon'
            ? 'paragon'
            : armed.kind === 'power'
              ? 'power'
              : 'invocation';
    const guide =
      this.#guided() && player !== undefined
        ? guideOf(world, this.#data, player, {
            check: (command) => this.#session.check(command),
            view: this.#screen === 'raid' ? 'raid' : this.#screen === 'aid' ? 'aid' : 'home',
            names: this.#names() ?? null,
            scenario: this.#scenario.kind,
            openTab: buildTool?.tab ?? this.#drawerTab,
            pickedPiece: buildTool?.piece ?? null,
            selectedStructureId: buildTool?.selected?.id ?? null,
            armedKind,
            armedPower: this.#aidTool?.power ?? buildTool?.power ?? null,
            hasBlueprint: this.#blueprint !== null,
          })
        : null;

    if (guide !== null) {
      if (guide.done > this.#lastGuideDone && this.#lastGuideDone >= 0) {
        this.#sounds?.ui?.('tutorialDone');
        this.#guideCelebration =
          guide.done >= guide.steps.length
            ? 'All first steps complete! You are ready to rule the sky!'
            : 'Step complete! Nice job!';
        this.#celebrationUntil = now + 2600;
      }
      this.#lastGuideDone = guide.done;
    }
    this.#cachedGuide = guide;

    const bosses = world.bosses ?? [];
    const bossView =
      this.#screen !== 'menu' && watching === null
        ? (bosses.find((entry) => entry.island === this.#island.id && !entry.defeated) ??
          bosses.find((entry) => entry.island === this.#island.id) ??
          null)
        : null;
    const bossDef = bossView === null ? undefined : bossTitanById(bossView.bossId);
    const bossModel: BossHudModel | null =
      bossView === null
        ? null
        : {
            id: bossView.id,
            bossId: bossView.bossId,
            name: bossDef?.name ?? bossView.bossId,
            title: bossDef?.title ?? 'Sky-Titan',
            hp: bossView.hp,
            maxHp: bossView.maxHp,
            phase: bossView.phase,
            weakPointOpen: bossView.weakPointExposed && bossView.weakPointEndsTick > world.tick,
            weakPointSecondsLeft: Math.max(
              0,
              Math.ceil((bossView.weakPointEndsTick - world.tick) / TICK_RATE),
            ),
            telegraphKind: bossView.telegraph?.kind ?? null,
            ...(bossDef?.accentHex !== undefined ? { accentHex: bossDef.accentHex } : {}),
            defeated: bossView.defeated,
          };

    const simExp = this.#scenario.setup.mode === 'expedition' ? (world.expedition ?? null) : null;
    const runExp = this.#expedition;
    const expView = runExp !== null ? toExpeditionView(runExp) : simExp;
    const expBiome = this.#scenario.setup.biomeId;
    const expeditionModel: ExpeditionHudModel | null =
      this.#screen !== 'menu' && watching === null && expView !== null
        ? {
            stage: expView.stage,
            maxStages: expView.maxStages,
            ...(expBiome !== undefined ? { biome: expBiome } : {}),
            ...(this.#island.topology !== undefined ? { topology: this.#island.topology } : {}),
            ...(runExp !== null ? { coop: runExp.coop } : { coop: world.players.length >= 3 }),
            activeRelics: expView.activeRelics,
            pendingChoices:
              runExp !== null && runExp.pendingChoices.length > 0
                ? runExp.pendingChoices
                : expView.pendingChoices,
            stageCleared: runExp?.status === 'drafting' || runExp?.status === 'victory',
          }
        : null;

    const worldEvents = world.worldEvents ?? [];
    const activeWorldEvent =
      this.#screen !== 'menu' && watching === null
        ? (worldEvents.find(
            (ev) =>
              ev.claimedBy === null && ev.expiresTick > world.tick && ev.island === this.#island.id,
          ) ??
          worldEvents.find((ev) => ev.claimedBy === null && ev.expiresTick > world.tick) ??
          null)
        : null;
    const worldEventModel: WorldEventHudModel | null =
      activeWorldEvent === null
        ? null
        : {
            id: activeWorldEvent.id,
            kind: activeWorldEvent.kind,
            renownReward: activeWorldEvent.renownReward,
            starshardsReward: activeWorldEvent.starshardsReward,
            secondsLeft: Math.max(
              0,
              Math.ceil((activeWorldEvent.expiresTick - world.tick) / TICK_RATE),
            ),
            claimed: activeWorldEvent.claimedBy !== null,
            island: activeWorldEvent.island,
          };

    const spectatorModel: SpectatorBannerModel | null = this.#spectating
      ? {
          active: true,
          count: Math.max(1, this.#wardens?.spectators ?? 1),
          matchCode: this.#wardens?.code ?? null,
        }
      : null;

    const bountyStreak = player?.bountyStreak ?? 0;
    const followCam = this.#rig.followMode;

    return {
      screen: this.#screen,
      panel: this.#panel,
      // A replay shows a raid, not the watcher's own stores and clock at the time.
      topBar:
        inMatch && watching === null
          ? buildTopBar(world, player, this.#scenario.kind, this.#settings.guide, {
              data: this.#data,
              simSpeed: this.#canSpeed() ? this.#simSpeed : null,
              muted: this.#settings.muted,
              pingMs: this.#session instanceof LiveSession ? this.#session.pingMs : null,
              followCam,
              bountyStreak,
              phaseLabel:
                expeditionModel !== null
                  ? expeditionModel.stage > expeditionModel.maxStages
                    ? `Sky-Expedition · Endless ${roman(expeditionModel.stage)}`
                    : `Sky-Expedition · Stage ${expeditionModel.stage}/${expeditionModel.maxStages}`
                  : this.#activeDailyTrial !== null
                    ? `Daily Sky-Trial · ${BIOMES[this.#activeDailyTrial.biome].shortName}`
                    : this.#activeMission !== null
                      ? `Sky-Conquest · Island ${this.#activeMission.index}`
                      : this.#activeStronghold !== null
                        ? `Community Raid · ${this.#activeStronghold.title}`
                        : this.#scenario.kind === 'builder'
                          ? 'Home Citadel'
                          : null,
            })
          : null,
      raid:
        this.#screen === 'raid' && player !== undefined && raid !== null && !this.#spectating
          ? buildRaidModel(world, this.#data, player, raid, {
              kind: this.#scenario.kind,
              armed,
              autoplay: this.#session.autoplay,
              bindings,
              breakdown: raid.phase === 'ended' ? this.#recap.breakdownFor(raid.id) : null,
              rallyFlareArmed: armed?.kind === 'rallyFlare',
              followCam,
              hoveredStructureId: this.#raidTool?.hoveredStructureId ?? null,
              check: (command) => this.#session.check(command),
            })
          : null,
      build:
        this.#screen === 'build' && player !== undefined && buildTool !== null && !this.#spectating
          ? {
              ...buildBuildModel(world, this.#data, player, {
                piece: buildTool.piece,
                power: buildTool.power,
                heroPower: buildTool.heroPower,
                tab: buildTool.tab,
                selected: buildTool.selected?.id ?? null,
                canRemove: buildTool.canRemoveSelected,
                bulkWalls: buildTool.bulkWallSummary(),
                wallSelectMode: buildTool.wallSelectMode,
                blueprint: this.#blueprint,
                bindings,
                sandbox: this.#scenario.kind === 'builder',
                biome: this.#account.citadelBiome,
                mood: this.#citadelMood,
                check: (command) => this.#session.check(command),
              }),
              selectionAnchor: this.#selectedAnchor(),
            }
          : null,
      aid:
        this.#screen === 'aid' &&
        player !== undefined &&
        this.#aidTool !== null &&
        !this.#spectating
          ? aidOf(world, this.#data, player, this.#island.id, {
              power: this.#aidTool.power,
              paragonArmed: this.#aidTool.paragonArmed,
              squadArmed: this.#aidTool.squadArmed,
              heroPower: this.#aidTool.heroPower,
              allowPeace: true,
              bindings,
              check: (command) => this.#session.check(command),
            })
          : null,
      replay:
        watching === null
          ? null
          : replayOf(world, watching.raid, this.#session.localPlayer, watching),
      log: this.#log,
      caption: this.#settings.subtitles ? this.#caption : null,
      captionSpeaker:
        this.#settings.subtitles && this.#caption !== null ? this.#captionSpeaker : null,
      software: this.#stage.software,
      graphics: this.#graphics,
      readout: {
        visible: this.#settings.showReadout,
        backend: this.#stage.backend,
        tick: world.tick,
        checksum: this.#checksum,
        selfCheck: this.#selfCheck,
        framesPerSecond: this.#framesPerSecond,
        units: world.units.filter((unit) => unit.island === this.#island.id).length,
      },
      settings: { values: this.#settings, capture: this.#capture, notice: this.#notice },
      hasBlueprint: this.#blueprint !== null,
      account: this.#account.model(),
      match: this.#scenario.kind === 'skirmish' && inMatch,
      live: this.#scenario.live === true && (inMatch || this.#spectating),
      matchOver:
        this.#scenario.kind === 'skirmish' && inMatch && watching === null
          ? matchOverOf(world, player)
          : null,
      homeCall:
        inMatch && this.#calledHome()
          ? homeCallOf(
              world,
              player,
              this.#settings.bindings,
              homeMapOf(world, this.#data, player, this.#homeYaw()),
              this.#data,
              (command) => this.#session.check(command),
            )
          : null,
      online: this.#online.model(),
      names: this.#names() ?? null,
      guide,
      tourOpen: this.#tourOpen,
      guideCelebration: this.#guideCelebration,
      warOrder:
        inMatch &&
        watching === null &&
        player !== undefined &&
        this.#scenario.kind === 'skirmish' &&
        this.#expedition === null
          ? warOrderModelOf(player.warOrder)
          : null,
      warBanner: inMatch && watching === null ? this.#warBanner : null,
      starfall: inMatch && watching === null && world.match.phase === 'starfall',
      citadelBiome: this.#account.citadelBiome,
      campaign: this.#account.campaign,
      mastery: this.#account.mastery,
      community: this.#account.communityModel(),
      activeMission: this.#activeMission,
      ultimateAura:
        inMatch && watching === null && this.#cinematicsAllowed() ? this.#ultimateAura : null,
      ceremony: inMatch && watching === null ? this.#ceremony : null,
      combatFeed: inMatch && watching === null ? this.#combatFeed.map((entry) => entry.item) : [],
      teamComms:
        inMatch && watching === null
          ? {
              hasPartner: partnersOf(world, this.#session.localPlayer).length > 0,
              open: this.#teamComms.open,
              unread: this.#teamComms.unread,
              pingMode: this.#teamComms.pingMode,
              messages: this.#teamComms.messages,
              localPlayer: this.#session.localPlayer,
            }
          : null,
      boss: bossModel,
      expedition: expeditionModel,
      expeditionBestStage: this.#expeditionBest.bestStage,
      spectator: spectatorModel,
      worldEvent: worldEventModel,
      bountyStreak,
      followCam,
      chronicle: this.#chronicle,
      activeStoryScene: this.#activeStoryScene,
      vaultReveal: this.#vaultReveal,
      activeCampaignDifficulty: this.#activeCampaignDifficulty,
      lastRaidReceipt: this.#lastRaidReceipt,
      lastMatchReceipt: this.#lastMatchReceipt,
      rewardToast: this.#rewardToast,
      comboChain:
        inMatch && watching === null && this.#comboCount >= 2
          ? {
              count: this.#comboCount,
              label:
                this.#comboCount >= 6
                  ? 'SKY-SHATTERING!'
                  : this.#comboCount >= 5
                    ? 'UNSTOPPABLE!'
                    : this.#comboCount >= 4
                      ? 'DOMINATING!'
                      : this.#comboCount >= 3
                        ? 'RAMPAGE!'
                        : 'DOUBLE BREACH!',
            }
          : null,
      liveObjectives:
        inMatch && watching === null && this.#activeMission !== null && raid !== null
          ? storyMetaForMission(this.#activeMission.id).objectives.map((obj) => {
              const alreadyClaimed = this.#chronicle.objectivesDone.includes(obj.id);
              const elapsedSec = Math.max(
                0,
                Math.floor((world.tick - this.#raidStartedTick) / TICK_RATE),
              );
              const done =
                alreadyClaimed ||
                (obj.kind === 'useParagon' && this.#raidUsedParagon) ||
                (obj.kind === 'threeSigils' && raid.sigils.length >= obj.threshold) ||
                (obj.kind === 'fastClear' &&
                  raid.phase === 'ended' &&
                  raid.sigils.length > 0 &&
                  elapsedSec <= obj.threshold);
              const detail =
                obj.kind === 'fastClear' && !done && raid.phase !== 'ended'
                  ? elapsedSec <= obj.threshold
                    ? `${obj.threshold - elapsedSec}s left`
                    : 'Expired'
                  : undefined;
              return {
                id: obj.id,
                label: obj.label,
                done,
                alreadyClaimed,
                ...(detail !== undefined ? { detail } : {}),
              };
            })
          : undefined,
    };
  }

  /** True while the live tutorial is active: in any game mode, not over, not a replay. */
  #guided(): boolean {
    return (
      this.#settings.guide &&
      this.#screen !== 'menu' &&
      this.#watching === null &&
      this.#session.sim.world.match.phase !== 'ended'
    );
  }

  /** Finds a nearby valid grass tile for the currently held building piece (cached per tick). */
  #freeBuildSpot(pieceType: string): { readonly x: number; readonly z: number } | null {
    const island = this.#island.id;
    const tick = this.#session.sim.world.tick;
    const cached = this.#freeSpotCache;
    if (
      cached !== null &&
      cached.island === island &&
      cached.tick === tick &&
      cached.piece === pieceType
    ) {
      return cached.spot;
    }
    const def = this.#data.structure(pieceType);
    if (def === undefined) {
      this.#freeSpotCache = { island, tick, piece: pieceType, spot: null };
      return null;
    }
    const size = footprintOf(def, 0);
    const cx = Math.floor(this.#island.sizeTiles / 2);
    const cy = Math.floor(this.#island.sizeTiles / 2);
    let spot: { readonly x: number; readonly z: number } | null = null;
    outer: for (let radius = 3; radius <= 12; radius += 1) {
      for (let dy = -radius; dy <= radius; dy += 2) {
        for (let dx = -radius; dx <= radius; dx += 2) {
          if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
          const tx = cx + dx;
          const ty = cy + dy;
          if (
            this.#session.check({
              type: 'placeStructure',
              structureType: pieceType,
              tile: { tx, ty },
              facing: 0,
            }) === null
          ) {
            spot = { x: tx + size.w / 2, z: ty + size.h / 2 };
            break outer;
          }
        }
      }
    }
    this.#freeSpotCache = { island, tick, piece: pieceType, spot };
    return spot;
  }

  /** Computes the 3D beacon highlight/ring and projected screen pin for the active tutorial step. */
  #guideWorldVisual(): {
    readonly highlight: HighlightMark | null;
    readonly ring: RingMark | null;
    readonly pin: WorldGuidePin | null;
  } | null {
    if (!this.#playing || this.#tourOpen) return null;
    const target: GuideWorldTarget | undefined = this.#cachedGuide?.next?.worldTarget;
    if (target === undefined) return null;
    const world = this.#session.sim.world;
    const box = this.#canvasBox ?? this.#refreshCanvasBox();

    const makePin = (x: number, y: number, z: number, label: string): WorldGuidePin | null =>
      clampGuidePin(this.#project(x, y, z), label, box.width, box.height);

    if (target.kind === 'structure') {
      const structure = world.structures.find(
        (entry) => entry.id === target.structure && entry.island === this.#island.id,
      );
      const def = structure === undefined ? undefined : this.#data.structure(structure.type);
      if (structure === undefined || def === undefined) return null;
      const size = footprintOf(def, structure.facing);
      const x = structure.tile.tx + size.w / 2;
      const z = structure.tile.ty + size.h / 2;
      return {
        highlight: { structure: structure.id, tile: structure.tile, size, tone: 'guide' },
        ring: null,
        pin: makePin(x, def.heightMilli / 1000 + 1.3, z, target.label),
      };
    }

    if (target.kind === 'buildSpot') {
      const piece = this.#buildTool?.piece;
      const spot =
        piece === null || piece === undefined
          ? { x: this.#island.sizeTiles / 2 + 5, z: this.#island.sizeTiles / 2 + 4 }
          : this.#freeBuildSpot(piece);
      if (spot === null) return null;
      return {
        highlight: null,
        ring: { x: spot.x, z: spot.z, radius: 1.8, tone: 'guide' },
        pin: makePin(spot.x, 1.4, spot.z, target.label),
      };
    }

    if (target.kind === 'landingRing') {
      const cx = fixedToFloat(this.#island.centre.x);
      const cy = fixedToFloat(this.#island.centre.y);
      const r = (fixedToFloat(this.#island.buildRadius) + fixedToFloat(this.#island.rimRadius)) / 2;
      const x = cx;
      const z = cy + r;
      return {
        highlight: null,
        ring: { x, z, radius: 2.1, tone: 'guide' },
        pin: makePin(x, 1.4, z, target.label),
      };
    }

    if (target.kind === 'raidTarget') {
      const structure =
        (target.structure === undefined
          ? undefined
          : world.structures.find(
              (entry) => entry.id === target.structure && entry.island === this.#island.id,
            )) ??
        world.structures.find(
          (entry) =>
            entry.island === this.#island.id &&
            entry.state === 'active' &&
            this.#data.structure(entry.type)?.category === 'defense',
        ) ??
        world.structures.find(
          (entry) => entry.island === this.#island.id && entry.state === 'active',
        );
      const def = structure === undefined ? undefined : this.#data.structure(structure.type);
      if (structure === undefined || def === undefined) return null;
      const size = footprintOf(def, structure.facing);
      const x = structure.tile.tx + size.w / 2;
      const z = structure.tile.ty + size.h / 2;
      return {
        highlight: { structure: structure.id, tile: structure.tile, size, tone: 'guide' },
        ring: null,
        pin: makePin(x, def.heightMilli / 1000 + 1.3, z, target.label),
      };
    }

    // defendSpot: highlight either a damaged building or incoming enemy raiders
    if (target.structure !== undefined) {
      const structure = world.structures.find(
        (entry) => entry.id === target.structure && entry.island === this.#island.id,
      );
      const def = structure === undefined ? undefined : this.#data.structure(structure.type);
      if (structure !== undefined && def !== undefined) {
        const size = footprintOf(def, structure.facing);
        const x = structure.tile.tx + size.w / 2;
        const z = structure.tile.ty + size.h / 2;
        return {
          highlight: { structure: structure.id, tile: structure.tile, size, tone: 'guide' },
          ring: null,
          pin: makePin(x, def.heightMilli / 1000 + 1.3, z, target.label),
        };
      }
    }
    const localTeam = this.#player()?.team;
    const raider = world.units.find(
      (unit) =>
        unit.island === this.#island.id &&
        unit.hp > 0 &&
        world.players[unit.owner]?.team !== localTeam,
    );
    if (raider !== undefined) {
      const x = fixedToFloat(raider.pos.x);
      const z = fixedToFloat(raider.pos.y);
      return {
        highlight: null,
        ring: { x, z, radius: 1.9, tone: 'guide' },
        pin: makePin(x, 1.5, z, target.label),
      };
    }
    return null;
  }

  /** Projects active Sky-Drop relics on the currently viewed island for clickable orbs. */
  #skyDropPins(): SkyDropPin[] {
    if (!this.#playing || this.#tourOpen) return [];
    const world = this.#session.sim.world;
    if (world.skyDrops.length === 0) return [];
    const local = this.#session.localPlayer;
    const aiming =
      this.#tool?.placing === true ||
      this.#buildTool?.piece != null ||
      this.#buildTool?.power != null ||
      this.#buildTool?.heroPower != null ||
      this.#aidTool?.power != null ||
      this.#raidTool?.armed != null;
    const pins: SkyDropPin[] = [];
    for (const drop of world.skyDrops) {
      if (drop.island !== this.#island.id) continue;
      const at = this.#project(fixedToFloat(drop.x), 1.15, fixedToFloat(drop.y));
      if (at === null) continue;
      pins.push({
        id: drop.id,
        kind: drop.kind,
        amount: drop.amount,
        secondsLeft: Math.max(0, (drop.expiresTick - world.tick) / TICK_RATE),
        x: at.x,
        y: at.y,
        claimable: !aiming && drop.island === local && this.#watching === null,
      });
    }
    return pins;
  }

  // -------------------------------------------------------------------------
  // What the interface asks for
  // -------------------------------------------------------------------------

  playProvingGround(): void {
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#spectating = false;
    this.#stage.setBiome?.('highmeadow');
    this.#sounds?.setBiome?.('highmeadow');
    this.#seed = (this.#seed + 1) % MAX_SEED;
    this.#start(provingGroundScenario(this.#seed, this.#settings.paragon), 'raid', false);
  }

  playSkirmish(): void {
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#spectating = false;
    this.#stage.setBiome?.(this.#account.citadelBiome);
    this.#sounds?.setBiome?.(this.#account.citadelBiome);
    this.#seed = (this.#seed + 1) % MAX_SEED;
    // A match opens the drawer at what the first Wisp should build: a Quarry.
    this.#openDrawerAt('economy');
    const durationMs = this.#settings.matchMinutes * MS_PER_MINUTE;
    this.#start(
      withRivals(
        skirmishScenario(this.#seed, durationMs, this.#settings.paragon),
        this.#settings.rivals,
        this.#settings.rivalPersonality,
      ),
      'build',
      false,
    );
  }

  playFreeForAll(): void {
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#spectating = false;
    this.#stage.setBiome?.(this.#account.citadelBiome);
    this.#sounds?.setBiome?.(this.#account.citadelBiome);
    this.#seed = (this.#seed + 1) % MAX_SEED;
    this.#openDrawerAt('economy');
    const durationMs = this.#settings.matchMinutes * MS_PER_MINUTE;
    this.#start(
      withRivals(
        freeForAllScenario(this.#seed, 4, durationMs, this.#settings.paragon),
        this.#settings.rivals,
        this.#settings.rivalPersonality,
      ),
      'build',
      false,
    );
  }

  playTeamMatch(): void {
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#spectating = false;
    this.#stage.setBiome?.(this.#account.citadelBiome);
    this.#sounds?.setBiome?.(this.#account.citadelBiome);
    this.#seed = (this.#seed + 1) % MAX_SEED;
    this.#openDrawerAt('economy');
    const durationMs = this.#settings.matchMinutes * MS_PER_MINUTE;
    this.#start(
      withRivals(
        teamScenario(this.#seed, durationMs, this.#settings.paragon),
        this.#settings.rivals,
        this.#settings.rivalPersonality,
      ),
      'build',
      false,
    );
  }

  playExpedition(coop = false): void {
    if (coop) {
      this.openPanel('online');
      this.createOnline('expedition');
      return;
    }
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#spectating = false;
    this.#seed = (this.#seed + 1) % MAX_SEED;
    const run = createExpeditionRun({
      seed: this.#seed,
      coop: false,
      paragon: this.#settings.paragon,
    });
    this.#expedition = run;
    const spec = currentStageSpec(run);
    this.#stage.setBiome?.(spec.biomeId);
    this.#sounds?.setBiome?.(spec.biomeId);
    const botDiff =
      this.#settings.rivals === 'master'
        ? 'master'
        : this.#settings.rivals === 'novice'
          ? 'novice'
          : 'veteran';
    this.#start(expeditionScenario(run, botDiff), 'raid', false);
  }

  openBuilder(): void {
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#spectating = false;
    this.#stage.setBiome?.(this.#account.citadelBiome);
    this.#sounds?.setBiome?.(this.#account.citadelBiome);
    const blueprint = this.#blueprint;
    this.#start(
      builderScenario(this.#seed, blueprint?.tier ?? 1, blueprint?.layout ?? EMPTY_LAYOUT),
      'build',
      false,
    );
  }

  raidBlueprint(): void {
    const blueprint = this.#blueprint;
    if (blueprint === null) return;
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#spectating = false;
    this.#stage.setBiome?.(this.#account.citadelBiome);
    this.#sounds?.setBiome?.(this.#account.citadelBiome);
    this.#seed = (this.#seed + 1) % MAX_SEED;
    this.#start(
      ownRaidScenario(this.#seed, blueprint.tier, blueprint.layout, this.#settings.paragon),
      'raid',
      false,
    );
  }

  /**
   * Joins a match the match server runs. Whoever calls this has been seated
   * on the link and got the server's `welcome`: the lobby does that. From here
   * the game owns the link, and the match plays as a skirmish does, from the
   * seat the server gave. `early` is what the server sent in between, and
   * `lobby` is who is in the match, where the lobby saw them.
   */
  playLive(
    link: MatchLink,
    welcome: Welcome,
    early: readonly ServerMessage[] = [],
    lobby: LobbyView | null = null,
  ): void {
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#bossBreached = false;
    this.#spectating = welcome.spectating === true || welcome.player < 0;
    // Coming back to the match in hand, the Wardens are who they were.
    const same = this.#scenario.live === true && welcome.snapshot !== null;
    this.#wardens = lobby ?? (same ? this.#wardens : null);
    this.#openDrawerAt('economy');
    const session = new LiveSession(
      { link, welcome, early },
      {
        ...this.#listener(),
        onLink: (status) => this.#onLink(status),
        onLobby: (wardens) => this.#onWardens(wardens),
        onTeamPing: (sender, kind, island, at) => {
          const spot = at ?? this.#session.sim.world.islands[island]?.centre ?? null;
          if (spot !== null) this.#teamComms.addPing(sender, kind, island, spot);
          if (sender !== this.#session.localPlayer) {
            const who = wardenName(
              sender,
              castOf(this.#session.sim.world.players, this.#session.localPlayer, this.#names()),
            );
            this.#say(`${who[0]!.toUpperCase() + who.slice(1)} pinged (${kind}).`);
          }
          this.#dirty = true;
        },
        onTeamChat: (sender, text) => {
          this.#teamComms.addChat(sender, text, this.#session.localPlayer);
          this.#dirty = true;
        },
      },
    );
    const scenario = liveScenario(welcome.setup, welcome.player);
    if (welcome.setup.biomeId !== undefined) {
      this.#stage.setBiome?.(welcome.setup.biomeId);
      this.#sounds?.setBiome?.(welcome.setup.biomeId);
    }
    const startScreen: Screen =
      welcome.setup.mode === 'expedition' || this.#spectating ? 'raid' : 'build';
    if (same && this.#watching === null && this.#screen !== 'menu') {
      // Back in the match in hand, whose line had dropped: it goes on from the
      // server's snapshot, and the screen, the camera and the log stay as they were.
      if (this.#session instanceof LiveSession) this.#session.detach();
      this.#scenario = scenario;
      this.#session = session;
      this.#applyParagonSkins();
      const island = session.sim.world.islands.find((entry) => entry.id === this.#island.id);
      if (island !== undefined) this.#island = island;
      this.#lastTick = -1;
      this.#dirty = true;
    } else {
      this.#start(scenario, startScreen, false, session);
    }
    if (this.#spectating) this.#say('Spectating live match (read-only camera).');
    else if (welcome.snapshot !== null) this.#say('You are back in the match.');
  }

  setOnlineName(name: string): void {
    this.#online.setName(name);
  }

  setOnlineCode(code: string): void {
    this.#online.setCode(code);
  }

  createOnline(kind: OnlineKind): void {
    this.#online.create(kind, this.#settings.matchMinutes * MS_PER_MINUTE);
  }

  quickMatchOnline(kind: OnlineKind): void {
    this.#online.quickMatch(kind, this.#settings.matchMinutes * MS_PER_MINUTE);
  }

  joinOnline(): void {
    this.#online.join();
  }

  spectateOnline(code?: string): void {
    this.#online.spectate(code);
  }

  startOnline(): void {
    this.#online.start();
  }

  takeOnlineSeat(seat: number): void {
    this.#online.takeSeat(seat);
  }

  comeBackOnline(): void {
    this.#online.comeBack();
  }

  tryOnlineStandIn(): void {
    this.#online.tryStandIn();
  }

  toMenu(): void {
    this.#activeMission = null;
    this.#activeDailyTrial = null;
    this.#activeStronghold = null;
    this.#expedition = null;
    this.#spectating = false;
    this.#rig.setFollowMode(false);
    this.#stage.setBiome?.(this.#account.citadelBiome);
    this.#sounds?.setBiome?.(this.#account.citadelBiome);
    // Whatever is played next finds the drawer at its first tab.
    this.#openDrawerAt('defense');
    this.#start(provingGroundScenario(this.#seed), 'menu', true);
  }

  /** Says which tab the drawer opens at the next time the build screen comes up. */
  #openDrawerAt(tab: DrawerTab): void {
    this.#buildTool = null;
    this.#drawerTab = tab;
  }

  openPanel(panel: Panel): void {
    // The window asks the match server how it is, which also wakes it.
    if (panel === 'online') this.#online.wake();
    if (panel === 'account') this.#account.clearNotice();
    if (panel === 'community') void this.#account.refreshCommunity();
    this.#panel = panel;
    this.#capture = null;
    this.#notice = null;
    this.#tool?.abandon();
    this.#dirty = true;
  }

  closePanel(): void {
    // Closing the window leaves the lobby, or gives up a try that has not been answered.
    if (this.#panel === 'online') this.#online.leave();
    // Settings and help opened from the pause menu go back to it.
    const backToPause =
      this.#screen !== 'menu' && (this.#panel === 'settings' || this.#panel === 'help');
    this.#panel = backToPause ? 'pause' : null;
    this.#capture = null;
    this.#dirty = true;
  }

  armSquad(unitType: string): void {
    this.#session.autoplay = false;
    this.#raidTool?.arm({ kind: 'squad', unitType });
  }

  armParagon(): void {
    this.#session.autoplay = false;
    this.#raidTool?.arm({ kind: 'paragon' });
  }

  armInvocation(invocation: string): void {
    this.#session.autoplay = false;
    this.#raidTool?.arm({ kind: 'invocation', invocation });
  }

  armRallyFlare(): void {
    if (this.#screen !== 'raid' || this.#raidTool === null) return;
    this.#session.autoplay = false;
    this.#raidTool.arm({ kind: 'rallyFlare' });
  }

  toggleFollowCam(): void {
    if (this.#screen === 'menu') return;
    const on = this.#rig.toggleFollowMode();
    this.#say(on ? 'Paragon Follow-Cam enabled.' : 'Free tactical camera.');
    this.#dirty = true;
  }

  quickDeployBlueprint(): void {
    const blueprint = this.#blueprint;
    if (blueprint === null) return;
    const structures = blueprint.layout
      .filter((entry) => entry.type !== 'starheart')
      .map((entry) => ({
        structureType: entry.type,
        tile: { tx: entry.tile.tx, ty: entry.tile.ty },
        facing: entry.facing,
      }));
    if (structures.length === 0) return;
    if (this.#send({ type: 'quickBlueprint', structures })) {
      this.#say('Blueprint quick-deployed for Founding!');
      this.#dirty = true;
    }
  }

  draftRelic(relicId: string): void {
    const world = this.#session.sim.world;
    if (world.expedition?.pendingChoices.includes(relicId)) {
      this.#send({ type: 'draftRelic', relicId });
    }
    if (this.#expedition !== null && this.#expedition.status === 'drafting') {
      const nextRun = onRelicDrafted(this.#expedition, relicId);
      this.#expedition = nextRun;
      this.#expeditionBest = saveExpeditionBest(this.#store, nextRun);
      if (nextRun.status === 'active') {
        const spec = currentStageSpec(nextRun);
        this.#stage.setBiome?.(spec.biomeId);
        this.#sounds?.setBiome?.(spec.biomeId);
        const botDiff =
          this.#settings.rivals === 'master'
            ? 'master'
            : this.#settings.rivals === 'novice'
              ? 'novice'
              : 'veteran';
        this.#start(expeditionScenario(nextRun, botDiff), 'raid', false);
      }
      this.#dirty = true;
    }
  }

  ascendEndlessExpedition(): void {
    if (this.#expedition === null || this.#expedition.status !== 'victory') return;
    const nextRun = ascendEndless(this.#expedition);
    this.#expedition = nextRun;
    const spec = currentStageSpec(nextRun);
    this.#stage.setBiome?.(spec.biomeId);
    this.#sounds?.setBiome?.(spec.biomeId);
    this.#sounds?.playStinger?.('ascended');
    this.#start(expeditionScenario(nextRun, 'master'), 'raid', false);
    this.#warBanner = {
      id: this.#nextBannerId++,
      kicker: 'ENDLESS SKY-ASCENSION',
      title: `Stage ${nextRun.stage} · ${spec.name}`,
      detail: 'Overcharged Spires + Boss Enrage · Mythic Key every 3 Endless Stages',
      tone: 'gold',
    };
    this.#warBannerUntil = this.#clockNow > 0 ? this.#clockNow + 3800 : -3800;
    this.#dirty = true;
  }

  claimWorldEvent(eventId: number): void {
    this.#send({ type: 'claimWorldEvent', eventId });
  }

  pickPower(slot: 0 | 1 | 2): void {
    // On a raid the raid deck's card, at home the defense drawer's.
    if (this.#screen === 'build') this.#buildTool?.pickHeroPower(slot);
    else this.#raidTool?.pickPower(slot);
  }

  retreat(): void {
    this.#send({ type: 'retreat' });
  }

  restart(): void {
    // A live match is made in the lobby, not here: the way to another one is the window it came from.
    if (this.#scenario.live === true) {
      this.toMenu();
      this.openPanel('online');
      return;
    }
    if (this.#scenario.kind === 'builder') {
      this.openBuilder();
      return;
    }
    if (this.#scenario.kind === 'skirmish') {
      // The same kind of match again: a duel, a free-for-all or a team match.
      const mode = this.#scenario.setup.mode;
      if (mode === 'teams') this.playTeamMatch();
      else if (mode === 'freeForAll') this.playFreeForAll();
      else this.playSkirmish();
      return;
    }
    if (this.#expedition !== null) {
      this.playExpedition(this.#expedition.coop);
      return;
    }
    if (this.#activeDailyTrial !== null) {
      this.playDailyTrial();
      return;
    }
    if (this.#activeMission !== null) {
      this.launchCampaignMission(this.#activeMission.id, this.#activeCampaignDifficulty);
      return;
    }
    if (this.#activeStronghold !== null) {
      this.raidStronghold(this.#activeStronghold);
      return;
    }
    if (this.#scenario.kind === 'ownRaid') {
      const defender = this.#scenario.setup.players[1];
      if (defender !== undefined) {
        this.#seed = (this.#seed + 1) % MAX_SEED;
        this.#start(
          ownRaidScenario(this.#seed, defender.tier, defender.layout, this.#settings.paragon),
          'raid',
          false,
        );
        return;
      }
    }
    this.playProvingGround();
  }

  startRaid(target: number): void {
    if (this.#scenario.kind !== 'skirmish') return;
    // With the skyship already out, the button leads to the raid.
    if (this.#player()?.raid !== null) this.#swapView();
    else this.#send({ type: 'startRaid', target });
  }

  goHome(): void {
    if (this.#scenario.kind !== 'skirmish' || this.#watching !== null) return;
    const spot = this.#homeAlert;
    this.#homeAlert = null;
    this.#goTo(this.#session.localPlayer, 'build');
    // Called home by a raid, the view goes to where the raiders last did something.
    if (spot !== null && this.#homeRaided()) {
      this.#alert = spot;
      this.#rig.flyTo({
        focusX: spot.x,
        focusZ: spot.z,
        distance: Math.min(this.#rig.goal.distance, ALERT_DISTANCE),
      });
    }
  }

  aidPartner(seat: number): void {
    if (this.#scenario.kind !== 'skirmish' || this.#watching !== null) return;
    const world = this.#session.sim.world;
    if (!partnersOf(world, this.#session.localPlayer).includes(seat)) return;
    this.#goTo(seat, 'aid');
  }

  visitPartner(seat: number): void {
    this.aidPartner(seat);
  }

  // Multi-wall selection & bulk upgrade/remove
  toggleWallSelectMode(): void {
    this.#buildTool?.toggleWallSelectMode();
  }

  selectWallRow(): void {
    this.#buildTool?.selectWallRow();
  }

  selectConnectedWalls(): void {
    this.#buildTool?.selectConnectedWalls();
  }

  upgradeSelectedWalls(): void {
    this.#buildTool?.upgradeSelectedWalls();
  }

  removeSelectedWalls(): void {
    this.#buildTool?.removeSelectedWalls();
  }

  clearWallSelection(): void {
    this.#buildTool?.clearWallSelection();
  }

  // Dynamic 2v2 team cooperation
  sendResources(
    recipient: number,
    resource: 'skystone' | 'aether' | 'starshards',
    amount: number,
  ): void {
    this.#send({ type: 'sendResources', recipient, resource, amount });
  }

  lendWisp(recipient: number | null): void {
    this.#send({ type: 'lendWisp', recipient });
  }

  aidArmParagon(): void {
    this.#aidTool?.armParagon();
  }

  aidArmSquad(unitType: string): void {
    this.#aidTool?.armSquad(unitType);
  }

  aidPickPower(slot: 0 | 1 | 2): void {
    this.#aidTool?.pickHeroPower(slot);
  }

  recallAid(): void {
    this.#aidTool?.recallAid();
  }

  toggleTeamComms(): void {
    this.#teamComms.toggleOpen();
    this.#dirty = true;
  }

  setTeamPingMode(kind: TeamPingKind | null): void {
    this.#teamComms.setPingMode(kind);
    this.#dirty = true;
  }

  sendQuickCallout(calloutId: QuickCalloutId): void {
    const def = QUICK_CALLOUTS.find((entry) => entry.id === calloutId);
    if (def === undefined) return;
    const world = this.#session.sim.world;
    const local = this.#session.localPlayer;
    if (partnersOf(world, local).length === 0) return;
    const center = this.#island.centre;
    const pingKind = def.pingKind;

    // Emit both a chat line and a 3D map ping at the current island focus
    this.sendTeamChat(def.text);
    if (this.#session instanceof LiveSession) {
      this.#session.sendTeamPing(pingKind, this.#island.id, center);
    } else {
      this.#teamComms.addPing(local, pingKind, this.#island.id, center);
      if (this.#session instanceof Session) {
        const botKind = calloutId === 'needResources' ? 'needResources' : pingKind;
        this.#session.notifyTeamPing(botKind, this.#island.id, center);
      }
    }
    this.#dirty = true;
  }

  sendTeamChat(text: string): void {
    const world = this.#session.sim.world;
    const local = this.#session.localPlayer;
    if (partnersOf(world, local).length === 0) return;
    if (this.#session instanceof LiveSession) {
      this.#session.sendTeamChat(text);
    } else {
      this.#teamComms.addChat(local, text, local);
    }
    this.#dirty = true;
  }

  #dropPingAt(spot: PointerSpot, kind: TeamPingKind): void {
    const world = this.#session.sim.world;
    const local = this.#session.localPlayer;
    if (partnersOf(world, local).length === 0) return;
    const ground = this.#stage.groundPoint(spot.clientX, spot.clientY);
    if (ground === null) return;
    const at = toVec2(ground);
    if (this.#session instanceof LiveSession) {
      this.#session.sendTeamPing(kind, this.#island.id, at);
    } else {
      this.#teamComms.addPing(local, kind, this.#island.id, at);
      if (this.#session instanceof Session) {
        this.#session.notifyTeamPing(kind, this.#island.id, at);
      }
    }
    this.#dirty = true;
  }

  // -------------------------------------------------------------------------
  // The replay of a raid, after the match
  // -------------------------------------------------------------------------

  /** True while a replay stands still: stopped by the watcher, or played to its end. */
  #watchStopped(): boolean {
    const watching = this.#watching;
    if (watching === null) return false;
    if (watching.paused) return true;
    return (
      watching.endedTick !== null &&
      this.#session.sim.world.tick - watching.endedTick >= WATCH_AFTERMATH_TICKS
    );
  }

  /**
   * Plays the best raid of the finished match again. The match is run from
   * its start with every command it was given, unseen, up to a few seconds
   * before the assault, and shown from there on the island that was raided.
   */
  watchBestRaid(): void {
    const match = this.#watching?.match ?? this.#session;
    // A replay runs the match again from its first tick, so a player who joined later has none.
    if (match instanceof LiveSession && !match.fromStart) return;
    const ended = match.sim.world;
    if (ended.match.phase !== 'ended') return;
    const best = bestRaidOf(ended);
    if (best === null) return;

    this.#quiet = true;
    const replay = this.#createSession(
      // The record holds what the computer's Wardens did as well: nobody plays them again.
      { ...this.#scenario, script: [], rivals: match.record, bots: [] },
      false,
    );
    for (;;) {
      const world = replay.sim.world;
      const raid = world.raids.find((entry) => entry.id === best.id);
      const early =
        raid === undefined ||
        (raid.phase === 'scout' && (raid.phaseEndsTick ?? 0) - world.tick > WATCH_LEAD_IN_TICKS);
      if (!early || world.tick >= ended.tick) break;
      replay.skip(1);
    }
    this.#quiet = false;

    const island = replay.sim.world.islands[best.island];
    if (island === undefined) return;
    // Watched again, it plays at the speed it was last given.
    const speed = this.#watching?.speed ?? 1;
    const startTick = replay.sim.world.tick;
    const endTick = Math.max(startTick, ended.tick);
    this.#watching = {
      match,
      raid: best.id,
      startTick,
      endTick,
      paused: false,
      speed,
      endedTick: null,
    };
    this.#session = replay;
    this.#island = island;
    this.#rig.setLimits(this.#limitsOf(island));
    this.#enter('replay');
  }

  /** Seeks the active replay timeline cleanly to `targetTick`. */
  seekReplay(targetTick: number): void {
    const watching = this.#watching;
    if (watching === null) return;
    const clamped = Math.max(
      watching.startTick,
      Math.min(watching.endTick, Math.floor(targetTick)),
    );
    this.#quiet = true;
    const replay = this.#createSession(
      { ...this.#scenario, script: [], rivals: watching.match.record, bots: [] },
      false,
    );
    while (replay.sim.world.tick < clamped) {
      replay.skip(1);
    }
    this.#quiet = false;
    this.#session = replay;
    const raid = replay.sim.world.raids.find((entry) => entry.id === watching.raid);
    watching.endedTick = raid?.phase === 'ended' ? replay.sim.world.tick : null;
    this.#dirty = true;
  }

  toggleReplay(): void {
    const watching = this.#watching;
    if (watching === null) return;
    watching.paused = !watching.paused;
    this.#dirty = true;
  }

  speedUpReplay(): void {
    const watching = this.#watching;
    if (watching === null) return;
    watching.speed = nextReplaySpeed(watching.speed);
    this.#dirty = true;
  }

  /** Back to the match as it ended, and so to its scoreboard. */
  leaveReplay(): void {
    const watching = this.#watching;
    if (watching === null) return;
    this.#watching = null;
    this.#session = watching.match;
    this.#island = this.#islandOf(this.#scenario);
    this.#rig.setLimits(this.#limitsOf(this.#island));
    this.#enter('build');
  }

  pickPiece(type: string): void {
    this.#buildTool?.pick(type);
  }

  openDrawerTab(tab: DrawerTab): void {
    this.#buildTool?.openTab(tab);
  }

  armWardenPower(power: string): void {
    if (this.#aidTool !== null) this.#aidTool.armPower(power);
    else this.#buildTool?.armPower(power);
  }

  rotateSelected(): void {
    this.#buildTool?.rotateSelected();
  }

  removeSelected(): void {
    this.#buildTool?.removeSelected();
  }

  setMode(mode: string): void {
    this.#buildTool?.setSelectedMode(mode);
  }

  upgradeSelected(): void {
    this.#buildTool?.upgradeSelected();
  }

  trainSquad(unitType: string): void {
    this.#send({ type: 'trainSquad', unitType });
  }

  rearmTraps(): void {
    this.#send({ type: 'rearmTraps' });
  }

  prepareInvocation(invocation: string): void {
    this.#send({ type: 'prepareInvocation', invocation });
  }

  startResearch(subject: string): void {
    this.#send({ type: 'startResearch', subject });
  }

  garrisonSquad(unitType: string, host?: number): void {
    // Into the player's own hall, or a partner's. The simulation refuses anyone else's.
    this.#send({ type: 'garrisonSquad', unitType, host: host ?? this.#session.localPlayer });
  }

  loadSquad(unitType: string, host?: number): void {
    // Aboard the player's own siege unit, or a partner's.
    this.#send({ type: 'loadSquad', unitType, host: host ?? this.#session.localPlayer });
  }

  saveBlueprint(): void {
    if (this.#scenario.kind !== 'builder') return;
    const blueprint = this.#standingBlueprint();
    if (blueprint === null) return;
    this.#blueprint = blueprint;
    const saved = this.#account.blueprintSaved(blueprint);
    this.#say(
      saved ? 'Blueprint saved.' : 'Blueprint kept for now. This browser would not save it.',
    );
  }

  buildNext(): void {
    // In the builder and in a match alike: the blueprint is followed wherever there is building.
    if (this.#screen !== 'build') return;
    if (this.#blueprint !== null) this.#buildTool?.buildNext(this.#blueprint);
  }

  startOver(): void {
    if (this.#scenario.kind !== 'builder') return;
    const tier = this.#player()?.tier ?? 1;
    this.#start(builderScenario(this.#seed, tier, EMPTY_LAYOUT), 'build', false);
    this.#say('The island is clear.');
  }

  applyPreset(preset: PresetId): void {
    if (this.#scenario.kind !== 'builder') return;
    const tier = this.#player()?.tier ?? 1;
    const layout = buildPresetLayout(preset, tier, this.#data);
    const view = this.#rig.goal;
    this.#start(builderScenario(this.#seed, tier, layout), 'build', false);
    this.#rig.flyTo(view);
    this.#rig.snap();
    const meta = PRESETS.find((entry) => entry.id === preset);
    this.#say(
      meta === undefined
        ? 'Starter fortress loaded.'
        : `${meta.name} loaded for tier ${roman(tier)}.`,
    );
  }

  setTier(tier: number): void {
    if (this.#scenario.kind !== 'builder') return;
    if (this.#buildTool === null || this.#data.tier(tier) === undefined) return;
    const layout = layoutOf(this.#session.sim.world, this.#island.id);
    const view = this.#rig.goal;
    this.#start(builderScenario(this.#seed, tier, layout), 'build', false);
    // Changing tier rebuilds the island as it stood. The view should not move.
    this.#rig.flyTo(view);
    this.#rig.snap();
  }

  raidThis(): void {
    if (this.#scenario.kind !== 'builder') return;
    const blueprint = this.#standingBlueprint();
    if (blueprint === null) return;
    // What is raided is also what the builder comes back to.
    this.#blueprint = blueprint;
    this.#account.blueprintSaved(blueprint);
    this.raidBlueprint();
  }

  cycleSimSpeed(): void {
    if (!this.#canSpeed()) return;
    this.#simSpeed = nextSimSpeed(this.#simSpeed);
    this.#dirty = true;
    this.#say(`Match speed set to ${this.#simSpeed}×.`);
  }

  toggleMute(): void {
    const muted = !this.#settings.muted;
    this.changeSetting('muted', muted);
    this.#say(muted ? 'Sound muted.' : 'Sound unmuted.');
  }

  hideGuide(): void {
    this.#tourOpen = false;
    this.changeSetting('guide', false);
    this.#say('The guide is put away. Settings brings it back.');
  }

  toggleGuide(): void {
    const next = !this.#settings.guide;
    if (!next) this.#tourOpen = false;
    this.changeSetting('guide', next);
    this.#say(
      next
        ? 'Live tutorial is on.'
        : 'Live tutorial is off. Click Tutorial in the top bar or Settings to bring it back.',
    );
  }

  toggleTour(): void {
    this.#tourOpen = !this.#tourOpen;
    this.#dirty = true;
  }

  toggleReadAloud(): void {
    this.changeSetting('readAloud', !this.#settings.readAloud);
  }

  claimSkyDrop(drop: number): void {
    this.#send({ type: 'claimSkyDrop', drop });
  }

  signIn(): void {
    void this.#account.signInWithGoogle();
  }

  signOut(): void {
    void this.#account.signOut();
  }

  renameWarden(name: string): string {
    this.#account.rename(name);
    return this.#account.name;
  }

  bringBackBlueprint(): void {
    this.#account.bringBackSetAside();
  }

  retryAccount(): void {
    this.#account.retry();
  }

  setCitadelBiome(biome: BiomeId): void {
    this.#account.setCitadelBiome(biome);
    this.#stage.setBiome?.(biome);
    this.#sounds?.setBiome?.(biome);
    this.#say(`Home Citadel shifted to ${BIOMES[biome].name}.`);
    this.#dirty = true;
  }

  setCitadelMood(mood: CitadelSkyMood): void {
    if (this.#citadelMood === mood) return;
    this.#citadelMood = mood;
    this.#sounds?.ui?.('uiSelect');
    const label = mood[0]!.toUpperCase() + mood.slice(1);
    this.#say(`Home Citadel lighting shifted to ${label}.`);
    this.#dirty = true;
  }

  launchCampaignMission(missionId: string, difficulty: CampaignDifficulty = 'standard'): void {
    const mission = CAMPAIGN_MISSIONS.find((entry) => entry.id === missionId);
    if (mission === undefined || !isMissionUnlocked(mission.id, this.#account.campaign)) return;
    this.#activeDailyTrial = null;
    this.#activeMission = mission;
    this.#activeCampaignDifficulty = difficulty;
    this.#bossBreached = false;
    this.#activeStronghold = null;
    this.#stage.setBiome?.(mission.biome);
    this.#sounds?.setBiome?.(mission.biome);
    this.#start(
      campaignScenario(mission, this.#data, this.#settings.paragon, {
        difficulty,
        chronicle: this.#chronicle,
        paragonMasteryRank: masterySummaryFor(this.#account.mastery, this.#settings.paragon).rank,
      }),
      'raid',
      false,
    );
    const diffTag =
      difficulty === 'mythic' ? ' [MYTHIC]' : difficulty === 'heroic' ? ' [HEROIC]' : '';
    this.#say(
      `Sky-Conquest Island ${mission.index}: ${mission.name}${diffTag} (${mission.commander}).`,
    );
    this.#warBanner = {
      id: this.#nextBannerId++,
      kicker: mission.isBoss
        ? `BOSS FORTRESS${diffTag}`
        : `ISLAND ${mission.index} · ${BIOMES[mission.biome].shortName.toUpperCase()}${diffTag}`,
      title: mission.name,
      detail: `${mission.commander} — ${mission.mutator}`,
      tone: mission.isBoss || difficulty === 'mythic' ? 'crimson' : 'gold',
    };
    this.#warBannerUntil = -3600;
    if (mission.isBoss || mission.bossId !== undefined) {
      this.#ceremony = {
        id: this.#nextBannerId++,
        kind: 'bossIntro',
        title: mission.name,
        subtitle: `${mission.commander} — ${mission.mutator}`,
        bossId: mission.bossId,
        biome: mission.biome,
        paragon: mission.defenderParagon,
      };
      this.#ceremonyUntil = -4500;
      this.#sounds?.playStinger?.('bossIntro');
    }
    if (mission.bossId !== undefined) {
      const intro = bossCallout(mission.bossId, 'intro');
      if (intro !== null) this.#sounds?.callout?.(intro);
    }
    this.#dirty = true;
  }

  playDailyTrial(): void {
    const trial = dailySkyTrialForDay(todayKey());
    const mission = missionForDailyTrial(trial);
    this.#activeDailyTrial = trial;
    this.#activeMission = mission;
    this.#activeCampaignDifficulty = 'heroic';
    this.#expedition = null;
    this.#bossBreached = false;
    this.#activeStronghold = null;
    this.#spectating = false;
    this.#stage.setBiome?.(trial.biome);
    this.#sounds?.setBiome?.(trial.biome);
    this.#start(
      campaignScenario(mission, this.#data, this.#settings.paragon, {
        difficulty: 'heroic',
        chronicle: this.#chronicle,
        paragonMasteryRank: masterySummaryFor(this.#account.mastery, this.#settings.paragon).rank,
      }),
      'raid',
      false,
    );
    this.#say(`Daily Sky-Trial: ${trial.name} (${BIOMES[trial.biome].name})!`);
    this.#warBanner = {
      id: this.#nextBannerId++,
      kicker: `DAILY SKY-TRIAL · ${BIOMES[trial.biome].shortName.toUpperCase()}`,
      title: trial.name,
      detail: `${trial.subtitle} · Bounty: +${trial.bountyCrowns} ☀ + 1 Gilded Key`,
      tone: 'gold',
    };
    this.#warBannerUntil = -3800;
    this.#sounds?.playStinger?.('bossIntro');
    this.#dirty = true;
  }

  dismissStoryScene(): void {
    if (this.#activeStoryScene === null) return;
    this.#chronicle = markSceneSeen(this.#chronicle, this.#activeStoryScene.id);
    saveChronicle(this.#store, this.#chronicle);
    this.#activeStoryScene = null;
    this.#dirty = true;
  }

  replayStoryScene(sceneId: string): void {
    const found = STORY_SCENES.find((s) => s.id === sceneId);
    if (found === undefined) return;
    this.#activeStoryScene = found;
    this.#dirty = true;
  }

  investTalent(talentId: string): void {
    const next = investTalent(this.#chronicle, talentId);
    if (next === this.#chronicle) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStreakTick?.(4);
    this.#dirty = true;
  }

  resetTalents(): void {
    const next = resetTalents(this.#chronicle);
    if (next === this.#chronicle) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.ui?.('uiSelect');
    this.#say('Warden Talent Tree reset — all points refunded.');
    this.#dirty = true;
  }

  upgradeForgeSubject(subjectId: string): void {
    const next = upgradeForgeSubject(this.#chronicle, subjectId);
    if (next === this.#chronicle) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStinger?.('forgeUpgrade');
    const subjectName =
      (this.#data.unit(subjectId) ?? this.#data.invocation(subjectId))?.name ?? subjectId;
    const rank = next.forgeRanks[subjectId] ?? 2;
    this.#showRewardToast(`War-Forge Rank ${rank}!`, `${subjectName} permanently upgraded`);
    this.#dirty = true;
  }

  craftRelic(relicId: string): void {
    const next = craftRelic(this.#chronicle, relicId);
    if (next === this.#chronicle) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStinger?.('sigil2');
    const def = relicById(relicId);
    this.#showRewardToast(
      'Sky-Relic Forged!',
      def !== undefined ? `${def.name} (${def.rarity}) added to Arsenal` : relicId,
    );
    this.#dirty = true;
  }

  toggleEquipRelic(relicId: string): void {
    const next = toggleEquipRelic(this.#chronicle, relicId);
    if (next === this.#chronicle) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.ui?.('uiSelect');
    this.#dirty = true;
  }

  equipFactionLoadout(faction: RelicFactionId): void {
    const next = equipFactionLoadout(this.#chronicle, faction);
    if (next === this.#chronicle) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStinger?.('forgeUpgrade');
    this.#dirty = true;
  }

  playDialogueTick(): void {
    this.#sounds?.playStinger?.('dialogueTick');
  }

  openVaultChest(tier: ChestTier, payWithCrowns = false): void {
    const result = openVaultChest(this.#chronicle, tier, payWithCrowns);
    if (result === null) return;
    this.#chronicle = result.next;
    this.#vaultReveal = result;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStinger?.(result.hitLegendary ? 'legendaryDrop' : 'chestOpen');
    this.#say(`Unsealed ${CHEST_CATALOG[tier].name}!`);
    this.#dirty = true;
  }

  dismissVaultReveal(): void {
    if (this.#vaultReveal === null) return;
    this.#vaultReveal = null;
    this.#dirty = true;
  }

  claimDailyTribute(): void {
    const res = claimDailyTribute(this.#chronicle, todayKey());
    if (res === null) return;
    this.#chronicle = res.next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStreakTick?.(5);
    const detail = `+${res.reward.crowns} Crowns · +${res.reward.dust} Dust${res.reward.keyTier !== null ? ` · +1 ${res.reward.keyTier} Key` : ''}`;
    this.#say(`Claimed ${res.reward.label}! (${detail})`);
    this.#showRewardToast(`${res.reward.label} Claimed!`, detail);
    this.#dirty = true;
  }

  claimDailyContract(contractId: string): void {
    const prev = this.#chronicle;
    const next = claimDailyContract(prev, contractId);
    if (next === prev) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStreakTick?.(6);
    const cDelta = next.crowns - prev.crowns;
    const dDelta = next.dust - prev.dust;
    this.#showRewardToast('Daily Contract Claimed!', `+${cDelta} Crowns · +${dDelta} Astral Dust`);
    this.#dirty = true;
  }

  claimBiomeMilestone(milestoneId: string): void {
    const prev = this.#chronicle;
    // Compute stars earned in the matching biome.
    const campaign = this.#account.campaign;
    const biomeStars = (biomeId: BiomeId): number =>
      missionsInBiome(biomeId).reduce((sum, m) => sum + (campaign.stars[m.id] ?? 0), 0);
    const biomePrefix = milestoneId.startsWith('hm-')
      ? 'highmeadow'
      : milestoneId.startsWith('sc-')
        ? 'suncrest'
        : milestoneId.startsWith('fs-')
          ? 'frostspire'
          : 'stormpeak';
    const next = claimBiomeMilestone(prev, milestoneId, biomeStars(biomePrefix));
    if (next === prev) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStinger?.('sigil3');
    const cDelta = next.crowns - prev.crowns;
    const dDelta = next.dust - prev.dust;
    this.#say('Biome Star Milestone Treasure claimed!');
    this.#showRewardToast(
      'Milestone Treasure Claimed!',
      `+${cDelta} Crowns · +${dDelta} Dust · +1 Vault Key`,
    );
    this.#dirty = true;
  }

  claimAchievement(achievementId: string): void {
    const prev = this.#chronicle;
    const campaign = this.#account.campaign;
    const starsTotal = totalCampaignStars(campaign);
    const bossesCleared = bossesDefeated(campaign);
    const islandsCleared = Object.values(campaign.stars).filter((s) => s > 0).length;
    const next = claimAchievement(prev, achievementId, starsTotal, bossesCleared, islandsCleared);
    if (next === prev) return;
    this.#chronicle = next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStinger?.('sigil2');
    const cDelta = next.crowns - prev.crowns;
    const dDelta = next.dust - prev.dust;
    this.#showRewardToast('Trophy Reward Claimed!', `+${cDelta} Crowns · +${dDelta} Astral Dust`);
    this.#dirty = true;
  }

  claimAllVaultRewards(): void {
    const campaign = this.#account.campaign;
    const islandsCleared = Object.values(campaign.stars).filter((s) => s > 0).length;
    const res = claimAllVaultRewards(
      this.#chronicle,
      totalCampaignStars(campaign),
      bossesDefeated(campaign),
      islandsCleared,
      todayKey(),
    );
    if (res.claimedCount === 0) return;
    this.#chronicle = res.next;
    saveChronicle(this.#store, this.#chronicle);
    this.#sounds?.playStinger?.('legendaryDrop');
    const parts: string[] = [];
    if (res.crownsGained > 0) parts.push(`+${res.crownsGained} Crowns`);
    if (res.dustGained > 0) parts.push(`+${res.dustGained} Dust`);
    if (res.keysGained > 0) parts.push(`+${res.keysGained} Key${res.keysGained > 1 ? 's' : ''}`);
    const summary = parts.join(' · ');
    this.#say(`Claimed ${res.claimedCount} Treasury rewards! (${summary})`);
    this.#showRewardToast(`Claimed ${res.claimedCount} Treasury Rewards!`, summary);
    this.#dirty = true;
  }

  equipParagonSkin(paragon: ParagonId, skinId: string): void {
    if (!this.#account.equipParagonSkin(paragon, skinId)) return;
    this.#applyParagonSkins();
    const skin = equippedSkinFor(this.#account.mastery, paragon);
    this.#say(`Equipped ${skin.name} crest.`);
    this.#dirty = true;
  }

  raidStronghold(stronghold: SharedStronghold): void {
    this.#activeMission = null;
    this.#activeStronghold = stronghold;
    this.#stage.setBiome?.(stronghold.biome);
    this.#sounds?.setBiome?.(stronghold.biome);
    this.#seed = (this.#seed + 1) % MAX_SEED;
    this.#start(
      ownRaidScenario(this.#seed, stronghold.tier, stronghold.layout, this.#settings.paragon),
      'raid',
      false,
    );
    this.#say(`Raiding "${stronghold.title}" by ${stronghold.ownerName}.`);
    this.#warBanner = {
      id: this.#nextBannerId++,
      kicker: `COMMUNITY STRONGHOLD · ${BIOMES[stronghold.biome].shortName.toUpperCase()}`,
      title: stronghold.title,
      detail: `Built by ${stronghold.ownerName} · Tier ${roman(stronghold.tier)} · ${stronghold.synergyCount} Synergies`,
      tone: 'order',
    };
    this.#warBannerUntil = this.#clockNow + 3200;
    this.#dirty = true;
  }

  publishHomeCitadel(title: string): void {
    const standing = this.#standingBlueprint();
    const blueprint = standing ?? this.#blueprint;
    if (blueprint === null) return;
    if (standing !== null) {
      this.#blueprint = standing;
      this.#account.blueprintSaved(standing);
    }
    const synergyCount = countLayoutSynergies(blueprint.layout, this.#data);
    void this.#account.publishStronghold(
      title,
      blueprint,
      this.#account.citadelBiome,
      synergyCount,
    );
  }

  refreshCommunity(): void {
    void this.#account.refreshCommunity();
  }

  unpublishStronghold(): void {
    void this.#account.unpublishStronghold();
  }

  cancelSelectedWork(): void {
    const structure = this.#buildTool?.selected;
    if (structure === undefined || structure === null) return;
    this.#send({ type: 'cancelWork', structure: structure.id });
  }

  cancelTraining(index = -1): void {
    this.#send({ type: 'cancelTraining', index });
  }

  cancelInvocation(index = -1): void {
    this.#send({ type: 'cancelInvocation', index });
  }

  cancelResearch(): void {
    this.#send({ type: 'cancelResearch' });
  }

  dismissSquad(unitType: string): void {
    this.#send({ type: 'dismissSquad', unitType });
  }

  unloadGarrison(unitType: string): void {
    this.#send({ type: 'unloadGarrison', unitType });
  }

  unloadSiege(unitType: string): void {
    this.#send({ type: 'unloadSiege', unitType });
  }

  setTargetPriority(priority: 'nearest' | 'strongest' | 'weakest'): void {
    const structure = this.#buildTool?.selected;
    if (structure === undefined || structure === null) return;
    this.#send({ type: 'setTargetPriority', structure: structure.id, priority });
  }

  saveBlueprintSlot(tier: number): void {
    if (this.#scenario.kind !== 'builder') return;
    const blueprint = this.#standingBlueprint();
    if (blueprint === null) return;
    this.#blueprint = blueprint;
    this.#account.saveBlueprintSlot(tier, blueprint);
    this.#say(`Saved layout to Tier ${roman(tier)} blueprint slot.`);
    this.#dirty = true;
  }

  loadBlueprintSlot(tier: number): void {
    if (this.#scenario.kind !== 'builder') return;
    const slot = this.#account.blueprintSlot(tier);
    if (slot === null) {
      this.#say(`Tier ${roman(tier)} blueprint slot is empty.`);
      return;
    }
    this.#blueprint = slot;
    const view = this.#rig.goal;
    this.#start(builderScenario(this.#seed, slot.tier, slot.layout), 'build', false);
    this.#rig.flyTo(view);
    this.#rig.snap();
    this.#say(`Loaded Tier ${roman(tier)} blueprint slot.`);
    this.#dirty = true;
  }

  exportAccountData(): void {
    const json = this.#account.exportSaveJson();
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'shattersky-save.json';
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      this.#say('Exported your Warden save file.');
    } catch {
      this.#say('Could not export save file in this browser.');
    }
  }

  deleteAccountData(): void {
    void this.#account.deleteAccountData().then(() => {
      this.#blueprint = null;
      this.#chronicle = emptyChronicle();
      this.#vaultReveal = null;
      this.#activeStoryScene = null;
      this.#lastRaidReceipt = null;
      this.#lastMatchReceipt = null;
      try {
        this.#store?.removeItem?.(CHRONICLE_STORAGE_KEY);
      } catch {
        // Ignore storage errors during reset.
      }
      saveChronicle(this.#store, this.#chronicle);
      this.#say('Your save data has been cleared.');
      this.#dirty = true;
    });
  }

  /** Syncs conquered 3D Act Boss Trophy Monuments onto the Home Citadel & Menu Diorama. */
  #syncTrophyMonuments(): void {
    const stars = this.#account.campaign.stars;
    const conquered = (['hm-3', 'sc-3', 'fs-3', 'sp-3'] as const).filter(
      (id) => (stars[id] ?? 0) > 0,
    );
    const visible = this.#screen === 'menu' || this.#scenario.kind === 'builder';
    this.#stage.setConqueredBosses?.(conquered, visible);
  }

  /** Syncs every Paragon's equipped 3D Crest Skin tint onto the 3D stage. */
  #applyParagonSkins(): void {
    const local = this.#session.localPlayer;
    for (const id of PARAGON_IDS) {
      const skin = equippedSkinFor(this.#account.mastery, id);
      this.#stage.setParagonSkinTint?.(local, id, skin.rigHex);
    }
  }

  /** Grants campaign stars, Warden Chronicle XP/Crowns/Dust/Keys, and Paragon Mastery XP after completing a raid. */
  #grantPostRaidProgress(sigils: number): void {
    // Engage a gentle cinematic victory orbit around the conquered fortress when motion is enabled.
    if (sigils > 0 && !this.#reducedMotion() && this.#scenario.kind !== 'skirmish') {
      this.#rig.spin = 0.085;
    }
    const mission = this.#activeMission;
    const world = this.#session.sim.world;
    const raid = this.#raid();
    const destroyed = raid?.destroyed ?? 0;
    const elapsedSeconds = Math.max(
      1,
      Math.round((world.tick - this.#raidStartedTick) / TICK_RATE),
    );
    const bossDefeatedInRaid =
      (world.bosses ?? []).some((b) => b.defeated) || (mission?.isBoss === true && sigils > 0);
    const mode =
      mission !== null
        ? 'campaign'
        : this.#expedition !== null
          ? 'expedition'
          : this.#scenario.kind === 'skirmish'
            ? 'skirmish'
            : this.#scenario.kind === 'ownRaid'
              ? 'ownRaid'
              : 'provingGround';

    // Always grant Chronicle progression (except zero-sigil retreats in skirmish to prevent farming).
    if (!(this.#scenario.kind === 'skirmish' && sigils <= 0)) {
      const day = todayKey();
      const beforeSynced = ensureContractDay(this.#chronicle, day);
      const beforeStars = totalCampaignStars(this.#account.campaign);
      const beforeBosses = bossesDefeated(this.#account.campaign);
      const beforeIslands = Object.values(this.#account.campaign.stars).filter((s) => s > 0).length;
      const beforeDoneAch = new Set(
        achievementProgress(beforeSynced, beforeStars, beforeBosses, beforeIslands)
          .filter((a) => a.completed)
          .map((a) => a.id),
      );
      const beforeDoneContracts = new Set(
        dailyContractsForDay(day)
          .filter((c) => (beforeSynced.contractProgress[c.id] ?? 0) >= c.goal)
          .map((c) => c.id),
      );

      const receipt = recordRaidOutcome(this.#chronicle, {
        mode,
        missionId: mission?.id ?? null,
        difficulty: mission !== null ? this.#activeCampaignDifficulty : 'standard',
        sigils,
        destroyed,
        elapsedSeconds,
        usedParagon: this.#raidUsedParagon,
        maxComboChain: this.#comboBest,
        defeatedBoss: bossDefeatedInRaid,
        stageCleared: this.#expedition !== null && sigils > 0,
        paragonMasteryRank: masterySummaryFor(this.#account.mastery, this.#settings.paragon).rank,
        dayKey: day,
      });
      this.#chronicle = receipt.next;
      this.#lastRaidReceipt = receipt;
      saveChronicle(this.#store, this.#chronicle);

      const projectedStars =
        mission !== null
          ? beforeStars + Math.max(0, sigils - (this.#account.campaign.stars[mission.id] ?? 0))
          : beforeStars;
      const projectedBosses =
        mission !== null &&
        mission.isBoss &&
        sigils > 0 &&
        (this.#account.campaign.stars[mission.id] ?? 0) === 0
          ? beforeBosses + 1
          : beforeBosses;
      const projectedIslands =
        mission !== null && sigils > 0 && (this.#account.campaign.stars[mission.id] ?? 0) === 0
          ? beforeIslands + 1
          : beforeIslands;
      const newAch = achievementProgress(
        this.#chronicle,
        projectedStars,
        projectedBosses,
        projectedIslands,
      ).find((a) => a.completed && !beforeDoneAch.has(a.id));
      const newContract = dailyContractsForDay(day).find(
        (c) =>
          (this.#chronicle.contractProgress[c.id] ?? 0) >= c.goal && !beforeDoneContracts.has(c.id),
      );

      if (receipt.leveledUp) {
        this.#sounds?.playStinger?.('ascended');
        this.#say(
          `Warden Level Up! Reached Lv. ${receipt.newLevel} (+1 Talent Point, +1 Gilded Key!)`,
        );
        this.#showRewardToast(
          `Warden Level ${receipt.newLevel} Reached!`,
          '+1 Talent Point · +1 Gilded Vault Key unlocked',
        );
      } else if (newAch !== undefined) {
        this.#sounds?.playStinger?.('ascended');
        this.#showRewardToast(
          `Trophy Unlocked: ${newAch.title}`,
          `Claim +${newAch.crowns} Crowns in Vault → Trophies`,
        );
      } else if (newContract !== undefined) {
        this.#sounds?.playStinger?.('ascended');
        this.#showRewardToast(
          `Sky-Contract Complete: ${newContract.title}`,
          `Claim +${newContract.crowns} Crowns in Vault → Contracts`,
        );
      } else if (receipt.firstWinBonus) {
        this.#showRewardToast(
          'Daily First-Victory 2× Triggered!',
          `+${receipt.xpGained} XP · +${receipt.crownsGained} Crowns · +${receipt.dustGained} Dust`,
        );
      }
      this.#dirty = true;
    }

    if (this.#activeDailyTrial !== null) {
      if (sigils > 0) {
        const trialRes = claimDailyTrialReward(
          this.#chronicle,
          this.#activeDailyTrial.dayKey,
          sigils,
        );
        if (trialRes !== null) {
          this.#chronicle = trialRes.next;
          saveChronicle(this.#store, this.#chronicle);
          this.#sounds?.playStinger?.('legendaryDrop');
          this.#showRewardToast(
            'Daily Sky-Trial Conquered!',
            trialRes.mythicBonus
              ? '+420 Crowns · +160 Dust · +1 Gilded Key · +1 Mythic Key (3★ Bonus!)'
              : '+420 Crowns · +160 Dust · +1 Gilded Vault Key!',
          );
          this.#say(`Daily Sky-Trial Bounty Claimed (${sigils} ★)!`);
        }
        this.#awardActiveParagonXp(160);
      } else {
        this.#awardActiveParagonXp(45);
      }
      return;
    }

    if (mission !== null) {
      const result = this.#account.recordCampaignResult(mission.id, sigils);
      if (sigils > 0) {
        if (mission.bossId !== undefined) {
          const defeated = bossCallout(mission.bossId, 'defeated');
          if (defeated !== null) this.#sounds?.callout?.(defeated);
        }
        // Automatically queue the Act Victory Story Scene on first defeat of an Act Boss!
        if (mission.isBoss) {
          const winScene = storySceneFor(mission.id, 'victory');
          if (winScene !== null && !this.#chronicle.seenScenes.includes(winScene.id)) {
            this.#activeStoryScene = winScene;
          }
        }
        const xp = Math.round(mission.baseXp * (sigils / 3));
        this.#say(
          result.improved
            ? `${mission.name} cleared with ${sigils} ★! (+${xp} Mastery XP)`
            : `${mission.name} raided (${sigils} ★ · +${xp} Mastery XP).`,
        );
        this.#awardActiveParagonXp(xp);
      } else {
        this.#awardActiveParagonXp(35);
      }
      return;
    }
    // Retreating with zero Sigils inside a skirmish must not farm Mastery XP.
    if (this.#scenario.kind === 'skirmish' && sigils <= 0) return;
    // Proving Ground, Community Stronghold, Home Citadel, or successful skirmish raids award Mastery XP.
    const xp = 45 + sigils * 35;
    this.#awardActiveParagonXp(xp);
  }

  #showRewardToast(title: string, detail: string, durationMs = 4600): void {
    this.#rewardToast = { id: this.#nextBannerId++, title, detail };
    this.#rewardToastUntil = this.#clockNow > 0 ? this.#clockNow + durationMs : -durationMs;
    this.#dirty = true;
  }

  #awardActiveParagonXp(xp: number): void {
    const paragon = this.#settings.paragon;
    const outcome = this.#account.awardParagonXp(paragon, xp);
    if (outcome.rankedUp) {
      const heroName = this.#data.paragon(paragon)?.name ?? paragon;
      this.#say(
        outcome.unlockedSkin !== null
          ? `${heroName} reached Mastery Rank ${outcome.rank}! Unlocked skin: ${outcome.unlockedSkin}.`
          : `${heroName} reached Mastery Rank ${outcome.rank}!`,
      );
      this.#warBanner = {
        id: this.#nextBannerId++,
        kicker: 'PARAGON MASTERY RANK UP',
        title: `${heroName} · Rank ${outcome.rank}`,
        detail:
          outcome.unlockedSkin !== null
            ? `3D Crest Skin Unlocked: ${outcome.unlockedSkin}`
            : 'Check the Field Codex to equip crest skins',
        tone: 'victory',
      };
      this.#warBannerUntil = this.#clockNow + 3600;
    }
  }

  /** Shows the words of a voice line while it is spoken. Null takes them away. */
  showCaption(text: string | null, speaker: CaptionSpeaker | null = null): void {
    const nextSpeaker = text === null ? null : speaker;
    if (text === this.#caption && nextSpeaker === this.#captionSpeaker) return;
    this.#caption = text;
    this.#captionSpeaker = nextSpeaker;
    if (this.#clockNow > 0) {
      this.#dirty = false;
      this.#present(this.#model(this.#clockNow));
    } else {
      this.#dirty = true;
    }
  }

  changeSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.#settings = { ...this.#settings, [key]: value };
    saveSettings(this.#store, this.#settings);
    if (key === 'quality') this.#stage.setQuality(this.#settings.quality);
    if (key === 'screenShake' || key === 'reducedMotion') {
      const reduced = this.#reducedMotion();
      this.#stage.setShake(this.#settings.screenShake && !reduced ? 1 : 0);
      this.#stage.setReducedMotion?.(reduced);
      this.#rig.setReducedMotion(reduced);
      if (reduced) {
        this.#hitstop = 0;
        this.#stage.clearFovPulse();
      }
    }
    if (key === 'fovDeg') this.#rig.setBaseFov(this.#settings.fovDeg);
    if (key === 'fogRelief') this.#stage.setFogRelief?.(this.#settings.fogRelief);
    if (key === 'combatNumbers' && value === false) this.#combatText?.clear();
    if (key === 'cinematicEffects' && value === false) {
      this.#ultimateAura = null;
      this.#ultimateAuraUntil = 0;
      this.#hitstop = 0;
      this.#stage.clearFovPulse();
    }
    if (key === 'showReadout' && value === true) this.#ensureSelfCheck();
    this.#sounds?.setLevels(this.#settings);
    if (key === 'ambienceVolume') {
      this.#sounds?.setAmbienceVolume?.(this.#settings.ambienceVolume);
    }
    this.#dirty = true;
  }

  testAudioCue(): void {
    this.#sounds?.setLevels(this.#settings);
    this.#sounds?.playStreakTick?.(3);
  }

  beginRebind(action: string, place: number): void {
    this.#capture = { action, place };
    this.#notice = null;
    this.#dirty = true;
  }

  clearBinding(action: string, place: number): void {
    this.#settings = {
      ...this.#settings,
      bindings: unbind(this.#settings.bindings, action, place),
    };
    saveSettings(this.#store, this.#settings);
    this.#dirty = true;
  }

  resetBindings(): void {
    this.#settings = { ...this.#settings, bindings: defaultSettings().bindings };
    saveSettings(this.#store, this.#settings);
    this.#notice = 'Every key is back to its default.';
    this.#dirty = true;
  }

  /** The stronghold standing in the builder, as a blueprint. */
  #standingBlueprint(): Blueprint | null {
    const player = this.#player();
    if (this.#scenario.kind !== 'builder' || this.#buildTool === null || player === undefined) {
      return null;
    }
    const blueprint = {
      tier: player.tier,
      layout: layoutOf(this.#session.sim.world, this.#island.id),
    };
    return isBuildable(blueprint) ? blueprint : null;
  }
}
