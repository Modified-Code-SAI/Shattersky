/**
 * What the interface shows, gathered from the world and the controls.
 *
 * The interface never reads the simulation itself. Once a tick, and whenever
 * the player does something, the game builds one plain `UiModel` and hands it
 * to Preact. Everything in this file is plain data and arithmetic, so it is
 * tested without a browser.
 */
import type {
  BossTelegraphKind,
  DataIndex,
  StructureCategory,
  StructureDef,
} from '@shattersky/data';
import type {
  BossTitanId,
  BossTitanView,
  Command,
  ExpeditionStateView,
  IslandTopologyId,
  MatchPhase,
  PlayerView,
  RaidEndReason,
  RaidView,
  RejectReason,
  Sigil,
  StructureState,
  TeamPingKind,
  WorldEventKind,
  WorldView,
} from '@shattersky/protocol';
import { computeIslandSynergies, elevationAtTile, type SynergyBadge } from '@shattersky/sim';
import type { CaptionSpeaker } from '../audio/index.ts';
import type { AccountModel } from '../account/account.ts';
import type { CommunityModel } from '../account/community.ts';
import { nextStep, type Blueprint } from '../game/blueprint.ts';
import type { CitadelSkyMood } from '../game/atmosphere-clock.ts';
import type { CampaignMission, CampaignProgress } from '../game/campaign.ts';
import type {
  CampaignDifficulty,
  MatchRewardReceipt,
  RaidRewardReceipt,
  VaultOpenResult,
  WardenChronicle,
} from '../game/chronicle.ts';
import type { StoryScene } from '../game/story.ts';
import type { Bindings } from '../game/input/bindings.ts';
import type { MasteryProgress } from '../game/mastery.ts';
import type { ParagonId } from '../game/paragons.ts';
import type { ScenarioKind } from '../game/scenarios.ts';
import type { RaidBreakdownModel } from '../game/raid-recap.ts';
import type { Settings } from '../game/settings.ts';
import type { TeamChatEntry } from '../game/team-comms.ts';
import type { BiomeId } from '../render/biomes.ts';
import {
  buildDrawer,
  countedStructures,
  DRAWER_TABS,
  facingMatters,
  frontMeaningOf,
  tabOf,
  type BulkWallSummary,
  type DrawerCard,
  type DrawerTab,
  type FrontMeaning,
} from '../game/tools/build-tool.ts';
import { fights, paragonStatus, type Armed, type ParagonStatus } from '../game/tools/raid-tool.ts';
import { rejectionText } from '../game/tools/tool.ts';
import { defenseOf, type AidModel, type DefenseModel, type HomeCallModel } from './defense.ts';
import {
  buildArmy,
  carryRoomOf,
  hasEconomy,
  placeCostOf,
  priceOf,
  secondsUntil,
  upgradeOf,
  worksOf,
  type ArmyModel,
  type Check,
  type PlaceCostModel,
  type PriceModel,
  type UpgradeModel,
  type WorkModel,
} from './economy.ts';
import {
  NO_SERVICE,
  isSprung,
  makingOf,
  rearmOf,
  serviceOf,
  type MakingModel,
  type RearmModel,
  type ServiceModels,
} from './services.ts';
import { homeParagonOf, type HomeParagonModel } from './home-paragon.ts';
import { incomePerMinute, type SimSpeed } from './income.ts';
import type { MatchOverModel } from './match-over.ts';
import type { GuideModel } from './guide.ts';
import type { SeatNames } from './names.ts';
import type { OnlineModel } from './online.ts';
import { keyOf, paragonPowerCards, wouldTake, type PowerCardModel } from './powers.ts';
import type { ReplayModel } from './replay.ts';
import { signOf, type RoleSign } from './signs.ts';
import { weaponLine } from './weapons.ts';
import { skyChartOf, type SkyChartModel } from './sky-chart.ts';
import { holdsFireOf, modesNote, modesOf, type ModesModel } from './structure-modes.ts';
import type { WarBannerModel, WarOrderModel } from './war-orders.ts';
import { reachNote, strikeLine } from './weapons.ts';

export { keyOf, secondsUntil, type CaptionSpeaker, type PowerCardModel, type PriceModel };

/** Gilded screen-edge aura shown briefly when a Paragon unleashes an Ultimate power. */
export interface UltimateAuraModel {
  readonly id: number;
  readonly paragon: ParagonId;
  readonly accent: string;
  readonly glow: string;
}

export type CeremonyKind = 'sigil' | 'bossIntro' | 'ascension';

/** Dramatic ceremony overlay shown for Sigil captures, Boss Encounters, and Ascensions. */
export interface CeremonyModel {
  readonly id: number;
  readonly kind: CeremonyKind;
  readonly title: string;
  readonly subtitle?: string;
  readonly sigilCount?: number;
  readonly bossId?: string;
  readonly biome?: BiomeId;
  readonly paragon?: ParagonId | null;
}

export type CombatFeedTone = 'kill' | 'power' | 'sigil' | 'loot' | 'alert';

/** Compact tactical combat feed entry (max 3 live entries, 4s TTL). */
export interface CombatFeedItem {
  readonly id: number;
  readonly text: string;
  readonly tone: CombatFeedTone;
  readonly icon: string;
}

/**
 * What the player is looking at: the main menu, a raid they fly, a stronghold
 * they build on, a partner's stronghold they help to defend, or the replay of
 * a raid after the match.
 */
export type Screen = 'menu' | 'raid' | 'build' | 'aid' | 'replay';
export type Panel =
  | 'settings'
  | 'help'
  | 'pause'
  | 'credits'
  | 'legal'
  | 'account'
  | 'online'
  | 'codex'
  | 'campaign'
  | 'community'
  | 'armory'
  | 'warforge'
  | 'vault';

/** The three marks a raid can earn, as the design names them. */
export const SIGIL_NAMES: Record<Sigil, string> = {
  breach: 'Breach',
  heartfall: 'Heartfall',
  ruin: 'Ruin',
};

// ---------------------------------------------------------------------------
// The top bar
// ---------------------------------------------------------------------------

export interface ResourceModel {
  readonly amount: number;
  readonly capacity: number;
  /** Active per-minute generation from Quarries, Aether Wells, or Starheart. */
  readonly income?: number;
}

/**
 * One number in the Renown row: a Warden's own, or a team's where partners
 * share it.
 */
export interface RenownModel {
  /** The first seat the number belongs to. */
  readonly seat: number;
  /** Every seat it belongs to, in rising order: one, or the partners of a team. */
  readonly seats: readonly number[];
  readonly renown: number;
  /** True for the player's own number. */
  readonly local: boolean;
}

export interface TopBarModel {
  readonly skystone: ResourceModel;
  readonly aether: ResourceModel;
  readonly starshards: ResourceModel;
  /** Ascension tier, 1 to 5. */
  readonly tier: number;
  readonly army: { readonly used: number; readonly capacity: number };
  /** Builder Wisps, in a match where building takes one. Null where it does not. */
  readonly wisps: { readonly free: number; readonly total: number } | null;
  /** The name of the match phase, or of the solo mode when there is no clock. */
  readonly phase: string;
  /** What the phase means, in a sentence, for a pointer resting on it. Empty with no clock. */
  readonly phaseMeans: string;
  /** Seconds left in the current phase. Null when the phase has no clock. */
  readonly secondsLeft: number | null;
  /** Total seconds left before the match time limit runs out. Null when untimed. */
  readonly totalSecondsLeft: number | null;
  /** True during the final 60 seconds of a timed match. */
  readonly urgentClock: boolean;
  /** The Renown goal to win immediately before time runs out. Null when none. */
  readonly renownTarget: number | null;
  /** True while the live in-game tutorial is switched on. */
  readonly guideOn: boolean;
  /** Local match speed multiplier (0.5x, 1x, 1.5x, 2x), or null in online/builder/replay views. */
  readonly simSpeed: SimSpeed | null;
  /** Measured round-trip network latency in milliseconds during live matches, or null/undefined. */
  readonly pingMs?: number | null;
  /** True while Paragon Follow-Cam (C) is engaged. */
  readonly followCam?: boolean;
  /** Active consecutive multi-Sigil Bounty Streak count when > 0. */
  readonly bountyStreak?: number;
  /** True while all game audio is muted. */
  readonly muted: boolean;
  readonly players: readonly RenownModel[];
}

const PHASE_NAMES: Record<MatchPhase, string> = {
  founding: 'Founding',
  openWar: 'Open war',
  starfall: 'Starfall',
  ended: 'Match over',
};

/** What each phase means for the player, in plain words. */
export const PHASE_MEANINGS: Record<MatchPhase, string> = {
  founding:
    'A truce: nobody can raid yet. Put up defenses and walls, and train troops. The clock says when it ends.',
  openWar:
    'Raids are open. Raid when your army is ready, and defend when a rival comes. Raids earn Renown.',
  starfall: 'The last part of the match: every Renown earned counts double.',
  ended: 'The match is over. Whoever holds the most Renown wins.',
};

const SOLO_NAMES: Record<ScenarioKind, string> = {
  provingGround: 'Proving ground',
  ownRaid: 'Proving ground',
  builder: 'Stronghold builder',
  skirmish: 'Skirmish',
};

export interface TopBarOptions {
  readonly data?: DataIndex;
  readonly simSpeed?: SimSpeed | null;
  readonly muted?: boolean;
  readonly phaseLabel?: string | null;
  readonly pingMs?: number | null;
  readonly followCam?: boolean;
  readonly bountyStreak?: number;
}

export function buildTopBar(
  world: WorldView,
  player: PlayerView,
  kind: ScenarioKind,
  guideOn = false,
  options: TopBarOptions = {},
): TopBarModel {
  const clocked = world.match.phaseEndsTick !== null;
  const totalSecondsLeft =
    world.match.matchEndsTick === null ? null : secondsUntil(world, world.match.matchEndsTick);
  const isExpedition = world.match.mode === 'expedition';
  const economy = hasEconomy(world) && !isExpedition;
  const rates =
    economy && options.data !== undefined
      ? cachedIncomePerMinute(world, player.id, options.data)
      : null;
  const streak = options.bountyStreak ?? player.bountyStreak ?? 0;
  // Pure raid/expedition attackers have no muster buildings on their island,
  // so fall back to the active tier's army cap (or current fielded supply)
  // rather than showing a broken "23 / 0" supply badge.
  const armyCapacity =
    player.armyCapacity > 0
      ? player.armyCapacity
      : isExpedition
        ? Math.max(player.armyUsed, options.data?.tier(player.tier)?.armyCapacity ?? 0)
        : player.armyCapacity;
  return {
    skystone: {
      amount: player.resources.skystone,
      capacity: player.storage.skystone,
      ...(rates !== null && rates.skystone > 0 ? { income: rates.skystone } : {}),
    },
    aether: {
      amount: player.resources.aether,
      capacity: player.storage.aether,
      ...(rates !== null && rates.aether > 0 ? { income: rates.aether } : {}),
    },
    starshards: {
      amount: player.resources.starshards,
      capacity: player.storage.starshards,
      ...(rates !== null && rates.starshards > 0 ? { income: rates.starshards } : {}),
    },
    tier: player.tier,
    army: { used: player.armyUsed, capacity: armyCapacity },
    wisps: economy
      ? { free: Math.max(0, player.wisps - player.wispsBusy), total: player.wisps }
      : null,
    phase: clocked ? PHASE_NAMES[world.match.phase] : (options.phaseLabel ?? SOLO_NAMES[kind]),
    phaseMeans: clocked ? PHASE_MEANINGS[world.match.phase] : '',
    secondsLeft: clocked ? secondsUntil(world, world.match.phaseEndsTick) : null,
    totalSecondsLeft,
    urgentClock: totalSecondsLeft !== null && totalSecondsLeft > 0 && totalSecondsLeft <= 60,
    renownTarget: world.match.renownTarget,
    guideOn,
    simSpeed: options.simSpeed ?? null,
    ...(options.pingMs === undefined ? {} : { pingMs: options.pingMs }),
    ...(options.followCam === undefined ? {} : { followCam: options.followCam }),
    ...(streak > 0 ? { bountyStreak: streak } : {}),
    muted: options.muted ?? false,
    players: renownRow(world, player),
  };
}

/**
 * The Renown row: one number for each side, in seat order. Partners share
 * their Renown, so a team has one number between them.
 */
function renownRow(world: WorldView, player: PlayerView): RenownModel[] {
  const row: { seat: number; seats: number[]; renown: number; local: boolean; team: number }[] = [];
  for (const entry of world.players) {
    const side = row.find((other) => other.team === entry.team);
    if (side === undefined) {
      row.push({
        seat: entry.id,
        seats: [entry.id],
        renown: entry.renown,
        local: entry.team === player.team,
        team: entry.team,
      });
    } else {
      side.seats.push(entry.id);
      side.renown += entry.renown;
    }
  }
  return row.map(({ seat, seats, renown, local }) => ({ seat, seats, renown, local }));
}

// ---------------------------------------------------------------------------
// The raid deck
// ---------------------------------------------------------------------------

export interface SquadCardModel {
  readonly unitType: string;
  readonly name: string;
  readonly role: string;
  /** What the troop does, as the small sign on its picture. */
  readonly sign: RoleSign;
  /** Squads of this kind still waiting to land. */
  readonly count: number;
  /** How many units one squad holds. */
  readonly squadSize: number;
  /**
   * False for a troop that harms nobody, such as a healer. It goes to a spot
   * and never at a building, and it cannot keep a raid going by itself.
   */
  readonly fights: boolean;
  /**
   * The squad a siege unit takes along when it lands, by its name: the first
   * aboard that fits. Null for any other unit, and for an empty siege unit.
   */
  readonly carrying: string | null;
  readonly selected: boolean;
  /** The key that picks it, as shown on the card. Empty when it has none. */
  readonly key: string;
}

export interface ParagonCardModel {
  /** The Paragon's id in the game data, which names its picture. */
  readonly type: string;
  readonly name: string;
  readonly title: string;
  /** Waiting to be sent down, on its way, fighting on the island, or fallen and reviving. */
  readonly state: ParagonStatus;
  readonly selected: boolean;
  /** Hit points, when it is fighting. */
  readonly hp: number;
  readonly maxHp: number;
  /** Seconds until a fallen Paragon revives. */
  readonly revivesIn: number;
  readonly key: string;
  readonly powers: readonly PowerCardModel[];
}

/** Live Team Bond synergy status during a joint 2v2 raid. */
export interface TeamBondModel {
  readonly active: boolean;
  /** Progress toward the next Team Bond Surge (0..1000). */
  readonly charge: number;
  readonly comboCount: number;
}

export interface RaidModel {
  readonly kind: ScenarioKind;
  readonly phase: 'scout' | 'assault' | 'ended';
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  readonly sigils: readonly Sigil[];
  /** How many of the Sigils earn Renown: 3, or fewer on a stronghold barely built. */
  readonly renownSigils: number;
  readonly endReason: RaidEndReason | null;
  readonly loot: {
    readonly skystone: number;
    readonly aether: number;
    readonly starshards: number;
  };
  /**
   * The partners who fly this raid with the player, by seat. Empty for a raid
   * flown alone. A shared raid splits its loot, each of them may land up to
   * 70% of their army, and a retreat takes home only the Warden who calls it.
   */
  readonly partners: readonly number[];
  /** Live Team Bond aura & combo surge meter during joint 2v2 raids. */
  readonly teamBond?: TeamBondModel | null;
  readonly squads: readonly SquadCardModel[];
  readonly paragon: ParagonCardModel | null;
  readonly invocations: readonly PowerCardModel[];
  /** The raid is playing itself by script. */
  readonly autoplay: boolean;
  /** One line telling the player what to do next. */
  readonly hint: string;
  /** Top combat standouts on both sides once the raid ends. */
  readonly breakdown?: RaidBreakdownModel | null;
  /** True once the 1-charge mid-raid Rally Flare has been spent. */
  readonly rallyFlareUsed?: boolean;
  /** True while the Rally Flare targeting cursor is armed. */
  readonly rallyFlareArmed?: boolean;
  /** True while a Rally Flare beacon is actively redirecting squads. */
  readonly rallyFlareActive?: boolean;
  /** Shortcut key label for Rally Flare, if bound. */
  readonly rallyFlareKey?: string;
  /** True while Paragon Follow-Cam (C) is engaged. */
  readonly followCam?: boolean;
  /** Live tactical inspector card for the standing structure under the pointer. */
  readonly hoverTarget?: RaidHoverInspectModel | null;
}

export interface RaidHoverInspectModel {
  readonly id: number;
  readonly name: string;
  readonly level: number;
  readonly category: StructureCategory;
  readonly hp: number;
  readonly maxHp: number;
  readonly weapon: string | null;
  readonly elevated: boolean;
  readonly focus: number;
  readonly engaged: boolean;
}

export interface RaidExtras {
  readonly kind: ScenarioKind;
  readonly armed: Armed | null;
  readonly autoplay: boolean;
  readonly bindings: Bindings;
  readonly breakdown?: RaidBreakdownModel | null;
  readonly rallyFlareArmed?: boolean;
  readonly followCam?: boolean;
  readonly hoveredStructureId?: number | null;
  /**
   * Asks the simulation whether it would take a command from the player right
   * now. Null means yes. A card is lit exactly when the game would act on it.
   */
  check(command: Command): RejectReason | null;
}

/** Said while a squad that fights is in hand on a raid. */
export const LAND_A_SQUAD =
  'Click the sandy ring to land the squad. Drag to a building to send it there first. Hold Shift and drag for a line.';

/** Said while a squad that only mends is in hand: it has no use for a building. */
export const LAND_A_MENDER =
  'Click the sandy ring to land the squad. It fights nothing and keeps by your wounded troops. Drag to a spot to send it there first.';

function raidHint(
  raid: RaidView,
  squads: readonly SquadCardModel[],
  paragon: ParagonCardModel | null,
  extras: RaidExtras,
): string {
  if (raid.phase === 'scout')
    return 'Scouting. Read the stronghold: squads can land when the assault begins.';
  const squadsLeft = squads.some((squad) => squad.count > 0);
  if (extras.autoplay) {
    return squadsLeft
      ? 'This raid is playing itself. Pick a squad to take over.'
      : 'This raid is playing itself. A new one starts when it ends.';
  }
  const armed = extras.armed;
  if (armed?.kind === 'squad') {
    const card = squads.find((squad) => squad.unitType === armed.unitType);
    return card?.fights === false ? LAND_A_MENDER : LAND_A_SQUAD;
  }
  if (armed?.kind === 'paragon') return 'Click the sandy ring to land your Paragon.';
  if (armed?.kind === 'rallyFlare') {
    return 'Click a building or spot on the island to rally all raiding squads there.';
  }
  if (armed !== null) return 'Click where the power should strike. Right click puts it away.';
  if (squadsLeft) {
    // A raid shared with a partner holds each of them to 70% of their army.
    return raid.attackers.length > 1
      ? 'Pick a squad, then click the sandy ring to land it. With your partner here, each of you can land up to 70% of your army — fight near each other to charge Team Bond!'
      : 'Pick a squad, then click the sandy ring to land it.';
  }
  // With no squad left to land, the Paragon is what there is to do.
  if (paragon?.state === 'ready') {
    return `Pick ${paragon.name}'s card, then click the sandy ring to land your Paragon.`;
  }
  if (paragon?.state === 'landing') return `${paragon.name} is on the way down.`;
  if (paragon?.state === 'fighting') {
    return `Right click sends ${paragon.name} to a spot, or at a building or a defender.`;
  }
  return 'All squads have landed. They fight on their own.';
}

export function buildRaidModel(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  raid: RaidView,
  extras: RaidExtras,
): RaidModel {
  const { armed, bindings } = extras;
  const squads: SquadCardModel[] = player.squads.map((stock, i) => {
    const def = data.unit(stock.unitType);
    // A siege unit takes along the first squad aboard that it has room for.
    const room = stock.count === 0 ? 0 : carryRoomOf(def);
    const aboard = player.carried.find(
      (entry) => entry.count > 0 && (data.unit(entry.unitType)?.capacity ?? 0) <= room,
    );
    return {
      unitType: stock.unitType,
      name: def?.name ?? stock.unitType,
      role: def?.role ?? '',
      sign: signOf(def),
      count: stock.count,
      squadSize: def?.squadSize ?? 1,
      fights: fights(def),
      carrying:
        room === 0 || aboard === undefined
          ? null
          : (data.unit(aboard.unitType)?.name ?? aboard.unitType),
      selected: armed?.kind === 'squad' && armed.unitType === stock.unitType,
      key: keyOf(bindings, `slot${i + 1}`),
    };
  });

  let paragon: ParagonCardModel | null = null;
  const own = player.paragon;
  const def = own === null ? undefined : data.paragon(own.type);
  const status = paragonStatus(world, player, raid.island);
  if (own !== null && def !== undefined && status !== null) {
    const unit = own.unit === null ? undefined : world.units.find((entry) => entry.id === own.unit);
    const fighting = status === 'fighting' && unit !== undefined;
    paragon = {
      type: def.id,
      name: def.name,
      title: def.title,
      state: status,
      selected: armed?.kind === 'paragon',
      hp: fighting ? unit.hp : 0,
      maxHp: fighting ? unit.maxHp : 0,
      revivesIn: secondsUntil(world, own.revivesTick),
      key: keyOf(bindings, `slot${player.squads.length + 1}`),
      powers: paragonPowerCards(world, def, player, fighting ? unit : undefined, {
        inHand: armed?.kind === 'power' ? armed.slot : null,
        bindings,
        check: (command) => extras.check(command),
      }),
    };
  }

  const island = world.islands[raid.island];
  const invocations: PowerCardModel[] = player.invocations.map((stock, i) => {
    // Asked as if aimed at the middle of the island.
    const refusal =
      island === undefined
        ? null
        : extras.check({
            type: 'castInvocation',
            invocation: stock.invocation,
            at: island.centre,
            direction: null,
          });
    return {
      id: stock.invocation,
      name: data.invocation(stock.invocation)?.name ?? stock.invocation,
      key: keyOf(bindings, `invocation${i + 1}`),
      selected: armed?.kind === 'invocation' && armed.invocation === stock.invocation,
      ready: stock.count > 0 && wouldTake(refusal),
      cooldown: 0,
      count: stock.count,
      // An Invocation is paid for when it is prepared, not when it is cast.
      price: [],
      lockedUntilTier: null,
    };
  });

  const partners = raid.attackers.filter((seat) => seat !== player.id);
  const teamBond: TeamBondModel | null =
    partners.length > 0
      ? {
          active: raid.teamBondActive,
          charge: raid.teamBondCharge,
          comboCount: raid.teamComboCount,
        }
      : null;

  const rallyFlareKey = keyOf(bindings, 'rallyFlare');
  const rallyFlareUsed = raid.rallyFlareUsed === true;
  const rallyFlareActive =
    raid.rallyExpiresTick !== undefined &&
    raid.rallyExpiresTick !== null &&
    raid.rallyExpiresTick > world.tick;

  let hoverTarget: RaidHoverInspectModel | null = null;
  if (
    raid.phase !== 'ended' &&
    extras.hoveredStructureId !== undefined &&
    extras.hoveredStructureId !== null &&
    island !== undefined
  ) {
    const hovered = world.structures.find(
      (entry) =>
        entry.id === extras.hoveredStructureId &&
        entry.island === raid.island &&
        entry.state !== 'destroyed' &&
        !entry.hidden &&
        entry.hp > 0,
    );
    if (hovered !== undefined) {
      const def = data.structure(hovered.type);
      if (def !== undefined) {
        const elevated =
          elevationAtTile(
            island.topology ?? 'plateau',
            island.sizeTiles,
            hovered.tile.tx,
            hovered.tile.ty,
          ) === 1;
        const rawWeapon = weaponLine(def, hovered.level, hovered.mode);
        hoverTarget = {
          id: hovered.id,
          name: def.name,
          level: hovered.level,
          category: def.category,
          hp: hovered.hp,
          maxHp: hovered.maxHp,
          weapon: rawWeapon !== null && elevated ? `${rawWeapon} (+15% high ground)` : rawWeapon,
          elevated,
          focus: hovered.focus,
          engaged: hovered.target !== null,
        };
      }
    }
  }

  return {
    kind: extras.kind,
    phase: raid.phase,
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    sigils: raid.sigils,
    renownSigils: raid.renownSigils,
    endReason: raid.endReason,
    loot: raid.loot,
    partners,
    teamBond,
    squads,
    paragon,
    invocations,
    autoplay: extras.autoplay,
    hint: raidHint(raid, squads, paragon, extras),
    ...(extras.breakdown !== undefined && extras.breakdown !== null
      ? { breakdown: extras.breakdown }
      : {}),
    ...(rallyFlareUsed ? { rallyFlareUsed: true } : {}),
    ...(extras.rallyFlareArmed === true ? { rallyFlareArmed: true } : {}),
    ...(rallyFlareActive ? { rallyFlareActive: true } : {}),
    ...(rallyFlareKey === '' ? {} : { rallyFlareKey }),
    ...(extras.followCam === undefined ? {} : { followCam: extras.followCam }),
    ...(hoverTarget !== null ? { hoverTarget } : {}),
  };
}

// ---------------------------------------------------------------------------
// The build drawer
// ---------------------------------------------------------------------------

export interface DrawerCardModel extends DrawerCard, PlaceCostModel {
  readonly selected: boolean;
  /** The tab of the drawer it is under. */
  readonly tab: DrawerTab;
  /** The key that picks it. Empty for a card under a tab that is not open. */
  readonly key: string;
  /**
   * What its weapon does when first built, or for a trap what it does when it
   * goes off, in a few words. Null for a piece that does neither.
   */
  readonly weapon: string | null;
  /** For a defense with modes, a sentence naming them. Null for the rest. */
  readonly modes: string | null;
}

/** One tab of the build drawer. */
export interface DrawerTabModel {
  readonly id: DrawerTab;
  readonly name: string;
  /** True for the tab whose cards are on screen. */
  readonly open: boolean;
  /** True when the piece in hand is under this tab. */
  readonly holdsPiece: boolean;
}

/** The keys that step through the drawer's tabs. Empty when a key is not set. */
export interface DrawerTabKeys {
  readonly previous: string;
  readonly next: string;
}

export interface SelectionModel extends ServiceModels {
  readonly name: string;
  readonly category: StructureCategory;
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
  /**
   * What its weapon does at its level, or for a trap what it does when it goes
   * off, in a few words. Null for a piece that does neither.
   */
  readonly weapon: string | null;
  /** True for a piece that turning changes: not square, or it aims, or its front matters. */
  readonly canRotate: boolean;
  /**
   * What its front means, for a piece that has an arrow drawn at its front: a
   * trap that throws that way, or a hall with its door there. Null for the rest.
   */
  readonly front: FrontMeaning | null;
  /** The key that turns it. Empty when it has none. */
  readonly turnKey: string;
  /** True for a trap that has gone off and waits to be re-armed. */
  readonly sprung: boolean;
  /** False for the Starheart, which can be moved but never taken away. */
  readonly canRemove: boolean;
  /** The key that removes it. Empty when it has none. */
  readonly removeKey: string;
  /** Standing and working, or being built, upgraded or rebuilt. */
  readonly state: StructureState;
  /** The work going on there. Null while it stands and works. */
  readonly work: WorkModel | null;
  /** Its next level, or the next tier for the Starheart. Null when there is none to reach now. */
  readonly upgrade: UpgradeModel | null;
  /** The ways it can fight, for a defense with modes. Null for the rest. */
  readonly modes: ModesModel | null;
  /**
   * For a defense that burns its Warden's stores at every shot, while they
   * hold too little for one: a sentence saying it holds its fire. Else null.
   */
  readonly holdsFire: string | null;
  /** Active tactical adjacency synergies empowering this structure. */
  readonly synergies?: readonly SynergyBadge[];
}

/** The next step toward the saved blueprint, as the "Build next" button shows it. */
export interface BuildNextModel {
  /** The piece that comes next. */
  readonly name: string;
  /** True when it already stands somewhere else and is moved into place, not built. */
  readonly moves: boolean;
  /** What building it costs. Empty where building is free, and for a move. */
  readonly price: readonly PriceModel[];
  /** True when the game would take the step right now. */
  readonly ready: boolean;
  /** Why not, as a sentence. Null when it is ready. */
  readonly blocked: string | null;
  /** The key that takes the step. Empty when it has none. */
  readonly key: string;
}

/** UI summary of multiple selected walls & gates for bulk upgrade and removal. */
export interface BulkWallSelectionModel extends BulkWallSummary {
  readonly price: readonly PriceModel[];
}

export interface BuildModel {
  readonly tier: number;
  /** The drawer's tabs, in order. One is open. */
  readonly tabs: readonly DrawerTabModel[];
  readonly tabKeys: DrawerTabKeys;
  /** Every card of the drawer. The screen shows the ones under the open tab. */
  readonly cards: readonly DrawerCardModel[];
  /** Buildings that count toward the tier's structure limit. */
  readonly structures: { readonly count: number; readonly limit: number };
  readonly selection: SelectionModel | null;
  /** Projected viewport coordinates of the selected structure for the 3D proximity action ring. */
  readonly selectionAnchor?: { readonly x: number; readonly y: number } | null;
  /** Multi-wall selection summary when walls/gates are bulk-selected, or null. */
  readonly bulkWalls?: BulkWallSelectionModel | null;
  /** True while drag-to-select Walls mode is toggled on. */
  readonly wallSelectMode?: boolean;
  /** True when a blueprint is saved. */
  readonly hasBlueprint: boolean;
  /**
   * The next step toward the saved blueprint. Null when no blueprint is saved,
   * or when it is fully built.
   */
  readonly buildNext: BuildNextModel | null;
  readonly hint: string;
  /**
   * True in the builder, where everything is free: the tier is picked by hand
   * and the layout is saved as a blueprint. False in a match, where the tier
   * is earned and the stronghold is the real one.
   */
  readonly sandbox: boolean;
  /** Everything being built, upgraded or rebuilt on the island, soonest done first. */
  readonly works: readonly WorkModel[];
  /** What the Invocation Forge and the Research Spire are busy with. */
  readonly making: readonly MakingModel[];
  /** The traps that have gone off, and what re-arming them costs. Null when none has. */
  readonly rearm: RearmModel | null;
  /** Training and the squads at home. Null in the builder, which has no army. */
  readonly army: ArmyModel | null;
  /** The player's own Paragon: where it is and how it fares. Null in the builder, and with none. */
  readonly paragon: HomeParagonModel | null;
  /** The sky chart: every rival, and whether the skyship can go there. Null when there is nobody to raid. */
  readonly chart: SkyChartModel | null;
  /**
   * The raid on the player's own stronghold and their Warden powers. While it
   * is not null nothing can be built, and its cards take the drawer's place.
   */
  readonly defense: DefenseModel | null;
  /** Total active tactical layout synergy links across the stronghold. */
  readonly synergyCount?: number;
  /** Active sky biome of the Home Citadel when in sandbox builder mode. */
  readonly biome?: BiomeId;
  /** Active sky-light mood of the Home Citadel when in sandbox builder mode. */
  readonly mood?: CitadelSkyMood;
  /** True during Founding when a saved blueprint exists and has not been quick-deployed yet. */
  readonly canQuickBlueprint?: boolean;
  /** Shortcut key label for 1-Click Quick-Blueprint Deploy, if bound. */
  readonly quickBlueprintKey?: string;
}

export interface BuildExtras {
  readonly piece: string | null;
  /** The Warden power in hand, waiting to be aimed. Null when there is none. */
  readonly power: string | null;
  /** The place of the Paragon's power in hand: 0, 1 or 2. Null when there is none. */
  readonly heroPower: number | null;
  /** The drawer tab that is open. */
  readonly tab: DrawerTab;
  readonly selected: number | null;
  /** True when the selected structure may be taken off the island. */
  readonly canRemove: boolean;
  /** Current multi-wall selection summary, or null/undefined. */
  readonly bulkWalls?: BulkWallSummary | null;
  /** True while drag-to-select Walls mode is toggled on. */
  readonly wallSelectMode?: boolean;
  readonly blueprint: Blueprint | null;
  readonly bindings: Bindings;
  /** True in the builder. See `BuildModel.sandbox`. */
  readonly sandbox: boolean;
  /** Active Home Citadel biome in sandbox builder mode. */
  readonly biome?: BiomeId;
  /** Active Home Citadel sky-light mood in sandbox builder mode. */
  readonly mood?: CitadelSkyMood;
  /**
   * Asks the simulation whether it would take a command from the player right
   * now. Null means yes.
   */
  readonly check: Check;
}

/** What the arrow at a piece's front tells the player, while the piece is in hand. */
const FRONT_HINTS: Record<FrontMeaning, string> = {
  throws: 'It throws raiders the way the arrow points.',
  door: 'The arrow marks its door, where the garrison comes out.',
  blows: 'It blows raiders back the way the arrow points, and never turns: aim it now.',
};

/** One line telling the builder what to do next. `selected` is the data of the structure picked out. */
function buildHint(
  data: DataIndex,
  extras: BuildExtras,
  selected: StructureDef | undefined,
): string {
  if (extras.piece !== null) {
    const def = data.structure(extras.piece);
    if (def?.category === 'wall')
      return 'Press and drag across the grid to paint a wall. Right click puts it away.';
    const turn = keyOf(extras.bindings, 'rotatePiece');
    const front = def === undefined ? null : frontMeaningOf(def);
    const reach = def === undefined ? null : reachNote(def);
    return (
      `Click the grid to place it${turn === '' ? '' : `, ${turn} to turn it`}. ` +
      `${front === null ? '' : `${FRONT_HINTS[front]} `}` +
      `${reach === null ? '' : `${reach} `}Right click puts it away.`
    );
  }
  if (extras.wallSelectMode) {
    return 'Drag a box over your walls and gates to select them for bulk upgrade. Right click exits.';
  }
  if (extras.bulkWalls !== undefined && extras.bulkWalls !== null) {
    return `${extras.bulkWalls.total} walls selected. Upgrade as many as you can afford in one click, or hold Shift to add more.`;
  }
  if (extras.selected !== null) {
    const remove = extras.canRemove ? keyOf(extras.bindings, 'removePiece') : '';
    // The turn key is only worth a mention for a piece that turning changes.
    const turn =
      selected !== undefined && facingMatters(selected)
        ? keyOf(extras.bindings, 'rotatePiece')
        : '';
    return (
      `Drag it to move it${turn === '' ? '' : `, ${turn} to turn it`}` +
      `${remove === '' ? '' : `, ${remove} to remove it`}. Click open ground to let go.`
    );
  }
  return 'Pick a piece from the drawer, click a structure to move it, or Shift + drag to select walls.';
}

/**
 * The next step toward the saved blueprint: the first piece not standing that
 * the game would build or move into place right now, or failing that the
 * first one missing, with the game's reason. Null when there is none.
 */
function buildNextOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  extras: BuildExtras,
): BuildNextModel | null {
  if (extras.blueprint === null) return null;
  const step = nextStep(extras.blueprint, world, player.id, extras.check);
  if (step === null) return null;
  const def = data.structure(step.piece.type);
  const moves = step.command.type === 'moveStructure';
  const cost = def?.levels[0]?.cost;
  return {
    name: def?.name ?? step.piece.type,
    moves,
    price: moves || cost === undefined || !hasEconomy(world) ? [] : priceOf(cost, player.resources),
    ready: step.refusal === null,
    blocked: step.refusal === null ? null : rejectionText(step.refusal),
    key: keyOf(extras.bindings, 'buildNext'),
  };
}

/** Lightweight signature of active/owned structures on an island for caching derived HUD models. */
function islandStructuresKey(world: WorldView, islandId: number): string {
  let key = `${islandId}:`;
  for (const s of world.structures) {
    if (s.island !== islandId) continue;
    key += `${s.id},${s.type},${s.tile.tx},${s.tile.ty},${s.facing},${s.level},${s.state};`;
  }
  return key;
}

let cachedIncomeKey = '';
let cachedIncomeData: DataIndex | null = null;
let cachedIncomeResult: ReturnType<typeof incomePerMinute> | null = null;

function cachedIncomePerMinute(
  world: WorldView,
  playerId: number,
  data: DataIndex,
): ReturnType<typeof incomePerMinute> {
  const key = `${islandStructuresKey(world, playerId)}|${world.match.phase}`;
  if (cachedIncomeResult !== null && cachedIncomeData === data && cachedIncomeKey === key) {
    return cachedIncomeResult;
  }
  cachedIncomeData = data;
  cachedIncomeKey = key;
  cachedIncomeResult = incomePerMinute(world, playerId, data);
  return cachedIncomeResult;
}

let cachedSynergyKey = '';
let cachedSynergyData: DataIndex | null = null;
let cachedSynergies: ReturnType<typeof computeIslandSynergies> | null = null;

function synergiesForIsland(
  world: WorldView,
  data: DataIndex,
  islandId: number,
): ReturnType<typeof computeIslandSynergies> {
  const key = islandStructuresKey(world, islandId);
  if (cachedSynergies !== null && cachedSynergyData === data && cachedSynergyKey === key) {
    return cachedSynergies;
  }
  cachedSynergyData = data;
  cachedSynergyKey = key;
  cachedSynergies = computeIslandSynergies(world.structures, data, islandId);
  return cachedSynergies;
}

export function buildBuildModel(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  extras: BuildExtras,
): BuildModel {
  // The number keys count along the open tab, as the cards on screen do.
  let placeInTab = 0;
  const cards = buildDrawer(world, data, player).map((card) => {
    const tab = tabOf(card);
    const visible = tab === extras.tab;
    if (visible) placeInTab += 1;
    const place = visible ? placeInTab : 0;
    const def = data.structure(card.type);
    const selected = card.type === extras.piece;
    const cost: PlaceCostModel =
      def === undefined
        ? { price: [], buildSeconds: 0, blocked: null }
        : placeCostOf(world, player, def, extras.check);
    return {
      ...card,
      ...cost,
      // Lit exactly when one more could be placed somewhere right now.
      available: card.available && cost.blocked === null,
      selected,
      tab,
      key: place >= 1 && place <= 9 ? keyOf(extras.bindings, `slot${place}`) : '',
      weapon: def === undefined ? null : strikeLine(def, 1),
      modes: def?.modes === undefined ? null : modesNote(def.modes),
    };
  });
  const inHand = cards.find((card) => card.selected);
  const tabs = DRAWER_TABS.map((tab) => ({
    id: tab.id,
    name: tab.name,
    open: tab.id === extras.tab,
    holdsPiece: inHand?.tab === tab.id,
  }));
  const works = worksOf(world, data, player.id);
  // The builder has no match around it, so nobody ever raids it.
  const defense = extras.sandbox ? null : defenseOf(world, data, player, extras);

  const islandSynergies = synergiesForIsland(world, data, player.id);

  let selection: SelectionModel | null = null;
  const structure =
    extras.selected === null
      ? undefined
      : world.structures.find((entry) => entry.id === extras.selected);
  const def = structure === undefined ? undefined : data.structure(structure.type);
  if (structure !== undefined && def !== undefined) {
    const activeSynergies = islandSynergies.byId.get(structure.id)?.badges ?? [];
    selection = {
      name: def.name,
      category: def.category,
      level: structure.level,
      hp: structure.hp,
      maxHp: structure.maxHp,
      weapon: strikeLine(def, structure.level, structure.mode),
      canRotate: facingMatters(def),
      front: frontMeaningOf(def),
      turnKey: keyOf(extras.bindings, 'rotatePiece'),
      sprung: isSprung(data, player.id, structure),
      canRemove: extras.canRemove,
      removeKey: keyOf(extras.bindings, 'removePiece'),
      state: structure.state,
      work: works.find((work) => work.structure === structure.id) ?? null,
      upgrade: upgradeOf(world, data, player, structure, extras.check),
      modes: modesOf(def, structure, extras.check),
      holdsFire: holdsFireOf(world, def, player),
      ...(activeSynergies.length > 0 ? { synergies: activeSynergies } : {}),
      // The builder has no match around it: nothing is prepared, researched or defended there.
      ...(extras.sandbox ? NO_SERVICE : serviceOf(world, data, player, structure, extras.check)),
    };
  }

  const bulkWalls: BulkWallSelectionModel | null =
    extras.bulkWalls !== undefined && extras.bulkWalls !== null
      ? {
          ...extras.bulkWalls,
          price: hasEconomy(world) ? priceOf(extras.bulkWalls.cost, player.resources) : [],
        }
      : null;

  const canQuickBlueprint =
    !extras.sandbox &&
    extras.blueprint !== null &&
    world.match.phase === 'founding' &&
    player.blueprintQuickDeployed !== true;
  const quickBlueprintKey = keyOf(extras.bindings, 'quickBlueprint');

  return {
    tier: player.tier,
    tabs,
    tabKeys: {
      previous: keyOf(extras.bindings, 'prevDrawerTab'),
      next: keyOf(extras.bindings, 'nextDrawerTab'),
    },
    cards,
    structures: {
      count: countedStructures(world, data, player.id),
      limit: data.tier(player.tier)?.structureLimit ?? 0,
    },
    selection,
    bulkWalls,
    wallSelectMode: extras.wallSelectMode === true,
    hasBlueprint: extras.blueprint !== null,
    buildNext: buildNextOf(world, data, player, extras),
    // While the stronghold is raided the line under the island is about defending it.
    hint: defense?.hint ?? buildHint(data, extras, def),
    sandbox: extras.sandbox,
    works,
    making: extras.sandbox ? [] : makingOf(data, player),
    rearm: extras.sandbox ? null : rearmOf(world, data, player, extras.check),
    army: extras.sandbox ? null : buildArmy(world, data, player, extras.check),
    paragon: extras.sandbox ? null : homeParagonOf(world, data, player),
    // The builder is one island alone: there is no sky around it to chart.
    chart: extras.sandbox ? null : skyChartOf(world, data, player, extras.check),
    defense,
    synergyCount: islandSynergies.links.length,
    ...(extras.biome === undefined ? {} : { biome: extras.biome }),
    ...(extras.mood === undefined ? {} : { mood: extras.mood }),
    ...(canQuickBlueprint ? { canQuickBlueprint: true } : {}),
    ...(canQuickBlueprint && quickBlueprintKey !== '' ? { quickBlueprintKey } : {}),
  };
}

// ---------------------------------------------------------------------------
// Everything
// ---------------------------------------------------------------------------

/** 2v2 team communications bar & collapsible team chat state. */
export interface TeamCommsModel {
  readonly hasPartner: boolean;
  readonly open: boolean;
  readonly unread: number;
  readonly pingMode: TeamPingKind | null;
  readonly messages: readonly TeamChatEntry[];
  readonly localPlayer: number;
}

export interface ReadoutModel {
  readonly visible: boolean;
  readonly backend: string;
  readonly tick: number;
  readonly checksum: number;
  /** Null while the check runs. True when this machine matches the reference run. */
  readonly selfCheck: boolean | null;
  readonly framesPerSecond: number;
  /** Units on the island in view. */
  readonly units: number;
}

export interface SettingsModel {
  readonly values: Settings;
  /** The action and place waiting for a key press. Null when none is. */
  readonly capture: { readonly action: string; readonly place: number } | null;
  /** A line about the last change, such as a key that was taken from another action. */
  readonly notice: string | null;
}

/**
 * The graphics card, when it has gone: `lost` while the picture stands still
 * and comes back by itself, `gone` when only reloading the page brings it back.
 */
export type Graphics = 'lost' | 'gone' | null;

/** What the player is told while the picture is not there. */
export const GRAPHICS_WORDS = {
  lost: 'The picture stopped for a moment. It comes back by itself in a few seconds.',
  gone: 'The picture could not come back. Reload the page to go on.',
} as const;

/** Top-center Boss Titan health bar model (also accepts raw `BossTitanView`). */
export interface BossHudModel {
  readonly id?: number;
  readonly bossId: BossTitanId;
  readonly name: string;
  readonly title: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: 1 | 2 | 3;
  readonly phase2ThresholdPct?: number;
  readonly phase3ThresholdPct?: number;
  readonly weakPointOpen: boolean;
  readonly weakPointSecondsLeft?: number;
  readonly telegraphKind: BossTelegraphKind | null;
  readonly telegraphName?: string | null;
  readonly telegraphProgress?: number;
  readonly accentHex?: string;
  readonly defeated?: boolean;
}

/** Top-left Sky-Expedition Stage strip and 3-Card Relic Draft overlay model. */
export interface ExpeditionHudModel {
  readonly stage: number;
  readonly maxStages: number;
  readonly biome?: BiomeId;
  readonly topology?: IslandTopologyId;
  readonly coop?: boolean;
  readonly activeRelics: readonly string[];
  readonly pendingChoices: readonly string[];
  readonly stageCleared?: boolean;
}

/** Read-only live match spectator banner model. */
export interface SpectatorBannerModel {
  readonly active: boolean;
  readonly count: number;
  readonly matchCode?: string | null;
}

/** Mid-match World Event alert pill model (Starheart Meteor / Bounty Surge). */
export interface WorldEventHudModel {
  readonly id: number;
  readonly kind: WorldEventKind;
  readonly label?: string;
  readonly renownReward: number;
  readonly starshardsReward: number;
  readonly secondsLeft: number;
  readonly claimed: boolean;
  readonly island?: number;
}

export interface UiModel {
  readonly screen: Screen;
  readonly panel: Panel | null;
  readonly topBar: TopBarModel | null;
  readonly raid: RaidModel | null;
  readonly build: BuildModel | null;
  /** A partner's stronghold (visiting at peace or helping defend during a raid). */
  readonly aid: AidModel | null;
  /** The replay of a raid, while one plays. */
  readonly replay: ReplayModel | null;
  readonly log: readonly string[];
  /** The words of the voice line being spoken. Null when nobody speaks, or with subtitles off. */
  readonly caption: string | null;
  /** The speaker of the active voice line or callout, or null when silent / subtitles off. */
  readonly captionSpeaker: CaptionSpeaker | null;
  /** True when the 3D stage is running on a software WebGL/CPU renderer fallback. */
  readonly software: boolean;
  /** What became of the graphics card while the picture is not there. Null while all is well. */
  readonly graphics: Graphics;
  readonly readout: ReadoutModel;
  readonly settings: SettingsModel;
  /** True when a blueprint is saved, for the main menu. */
  readonly hasBlueprint: boolean;
  /** The Warden's account: their name, whether they are signed in, and where their save is kept. */
  readonly account: AccountModel;
  /** True in a match played for Renown, such as a skirmish. */
  readonly match: boolean;
  /**
   * True in a match the match server runs, with other people in it: it goes
   * on whatever window is open here, and it cannot be started again.
   */
  readonly live: boolean;
  /** How the match ended. Null while it is being played, and in a mode with no end. */
  readonly matchOver: MatchOverModel | null;
  /**
   * The call home, while the player looks at another island and their own
   * stronghold is raided. Null the rest of the time.
   */
  readonly homeCall: HomeCallModel | null;
  /** Playing online: the name, the code and the lobby, for the "Play online" window. */
  readonly online: OnlineModel;
  /** The Wardens' names by seat, in a match with other people. Null against the computer. */
  readonly names: SeatNames;
  /** The live in-game tutorial. Null while switched off or on the main menu. */
  readonly guide: GuideModel | null;
  /** True when the "What is everything?" labeled screen tour overlay is open. */
  readonly tourOpen: boolean;
  /** Short celebration banner when a tutorial step was just finished, or null. */
  readonly guideCelebration: string | null;
  /** The Warden's live tactical War Order card, or null outside economy matches. */
  readonly warOrder: WarOrderModel | null;
  /** Dramatic top-center war callout banner for big combat moments, or null. */
  readonly warBanner: WarBannerModel | null;
  /** True during Starfall (final double-Renown phase) for atmospheric battle edge glow. */
  readonly starfall: boolean;
  /** Saved Home Citadel biome theme. */
  readonly citadelBiome: BiomeId;
  /** Sky-Conquest 20-island solo campaign progress. */
  readonly campaign: CampaignProgress;
  /** Paragon Mastery XP & equipped 3D Crest Skins. */
  readonly mastery: MasteryProgress;
  /** Community Strongholds gallery & Global Warden Leaderboard. */
  readonly community: CommunityModel;
  /** Currently active Sky-Conquest campaign mission during a campaign raid, or null. */
  readonly activeMission: CampaignMission | null;
  /** Active Paragon ultimate gilded edge aura overlay, or null. */
  readonly ultimateAura: UltimateAuraModel | null;
  /** Dramatic Sigil / Boss Intro / Ascension ceremony banner, or null. */
  readonly ceremony: CeremonyModel | null;
  /** Compact tactical combat feed items (max 3, 4s TTL). */
  readonly combatFeed: readonly CombatFeedItem[];
  /** 2v2 team comms bar & chat state, or null when playing solo. */
  readonly teamComms?: TeamCommsModel | null;
  /** Active Biome Boss Titan health bar state (raw `BossTitanView` or `BossHudModel`). */
  readonly boss?: BossHudModel | BossTitanView | null;
  /** Active 5-stage Sky-Expedition run HUD & 3-card Relic Draft state. */
  readonly expedition?: ExpeditionHudModel | ExpeditionStateView | null;
  /** Highest Sky-Expedition stage cleared locally, shown on the main menu badge. */
  readonly expeditionBestStage?: number;
  /** Live read-only spectator banner state when watching an online match. */
  readonly spectator?: SpectatorBannerModel | null;
  /** Active mid-match World Event alert pill (Starheart Meteor / Bounty Surge). */
  readonly worldEvent?: WorldEventHudModel | null;
  /** Active consecutive multi-Sigil Bounty Streak count. */
  readonly bountyStreak?: number;
  /** True while Paragon Follow-Cam (C) is engaged. */
  readonly followCam?: boolean;
  /** Persistent Warden RPG Chronicle (XP, currencies, talents, War-Forge, relics, vault, contracts). */
  readonly chronicle?: WardenChronicle;
  /** Active theatrical portrait-backed Story Cutscene overlay, or null. */
  readonly activeStoryScene?: StoryScene | null;
  /** Latest opened Astrolabe Vault chest reveal result, or null. */
  readonly vaultReveal?: VaultOpenResult | null;
  /** Selected difficulty of the currently active Campaign raid. */
  readonly activeCampaignDifficulty?: CampaignDifficulty;
  /** Post-raid Chronicle XP/Crown/Dust/Objective dopamine breakdown for the finished raid. */
  readonly lastRaidReceipt?: RaidRewardReceipt | null;
  /** Post-match Chronicle XP/Crown/Dust/Key dopamine breakdown for Skirmish, FFA, 2v2, and Online matches. */
  readonly lastMatchReceipt?: MatchRewardReceipt | null;
  /** Live in-raid rapid structure destruction combo chain pill. */
  readonly comboChain?: { readonly count: number; readonly label: string } | null;
  /** Live in-raid Campaign Bonus Objectives tracker. */
  readonly liveObjectives?: readonly {
    readonly id: string;
    readonly label: string;
    readonly done: boolean;
    readonly alreadyClaimed: boolean;
    readonly detail?: string;
  }[];
  /** Non-blocking gilded toast when a Trophy, Daily Contract, or Level-Up unlocks. */
  readonly rewardToast?: {
    readonly id: number;
    readonly title: string;
    readonly detail: string;
  } | null;
}
