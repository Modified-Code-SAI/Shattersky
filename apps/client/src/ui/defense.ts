/**
 * What the interface shows while the player's own stronghold is raided: how
 * the raid is going, the three Warden powers as cards, and the Paragon that
 * stands guard at home with its own powers. And what it shows on a partner's
 * stronghold that is raided, where the same three powers help.
 *
 * Like the rest of the model this is plain data and arithmetic. Whether a
 * card is lit is never worked out here: the simulation is asked, with `check`.
 */
import type { DataIndex, WardenPowerDef } from '@shattersky/data';
import type { PlayerView, WorldView } from '@shattersky/protocol';
import { type Bindings, keyLabel, keysOf } from '../game/input/bindings.ts';
import { raidOn, wardenProbe, wardenRefusal, wardenWait } from '../game/tools/warden.ts';
import { priceOf, secondsUntil, type Check, type PriceModel } from './economy.ts';
import type { HomeMapModel } from './home-map.ts';
import { homeParagonOf, type HomeParagonModel } from './home-paragon.ts';
import { paragonPowerCards, type PowerCardModel } from './powers.ts';
import { holdingFire } from './structure-modes.ts';

/** One Warden power, as a card. */
export interface WardenCardModel {
  readonly id: string;
  readonly name: string;
  /** What it does, as one sentence with the game data's own numbers. */
  readonly does: string;
  /** The key that takes it in hand. Empty when it has none. */
  readonly key: string;
  /** What each use costs. */
  readonly price: readonly PriceModel[];
  /** Seconds until it is ready again. Zero when it is. */
  readonly cooldown: number;
  /** Fraction of cooldown remaining (`0..1`), for rendering a smooth sweep bar. */
  readonly cooldownRatio?: number;
  /** True when the game would take it right now, once it is aimed. */
  readonly ready: boolean;
  /** Why it is not ready, as a sentence. Null when it is. */
  readonly blocked: string | null;
  /** True while it is in hand, waiting to be aimed. */
  readonly selected: boolean;
}

/** The player's Paragon during a raid on its home, with its powers as cards. */
export interface DefenseParagonModel extends HomeParagonModel {
  /** Its three powers. None is lit unless it is alive and at home. */
  readonly powers: readonly PowerCardModel[];
}

/** The raid on the player's own stronghold, and what they can do about it. */
export interface DefenseModel {
  /** The rival is looking the stronghold over, or its squads may land. */
  readonly phase: 'scout' | 'assault';
  /** Seconds left in that phase. */
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  readonly powers: readonly WardenCardModel[];
  /** The player's Paragon. Null for a Warden who has none. */
  readonly paragon: DefenseParagonModel | null;
  /** One line telling the Warden what to do next. */
  readonly hint: string;
  /**
   * The defenses that hold their fire because each shot burns stores the
   * Warden has run short of, as a sentence. Null when none does.
   */
  readonly holdingFire: string | null;
}

export interface DefenseExtras {
  /** The Warden power in hand. Null when there is none. */
  readonly power: string | null;
  /** The place of the Paragon's power in hand: 0, 1 or 2. Null when there is none. */
  readonly heroPower: number | null;
  readonly bindings: Bindings;
  readonly check: Check;
}

/** Milliseconds as seconds in words: "4 seconds", "1.5 seconds", "1 second". */
function seconds(milliseconds: number): string {
  const whole = milliseconds % 1000 === 0;
  const count = whole ? String(milliseconds / 1000) : (milliseconds / 1000).toFixed(1);
  return `${count} ${milliseconds === 1000 ? 'second' : 'seconds'}`;
}

/** What a power does, said with the numbers its rule reads from the game data. */
export function wardenDoes(def: WardenPowerDef): string {
  switch (def.behaviour) {
    case 'mend': {
      const percent = Math.round((def.params.repairPermille ?? 0) / 10);
      return `Repairs one building by ${percent}% over ${seconds(def.durationMs ?? 0)}.`;
    }
    case 'ward':
      return `One building cannot be harmed for ${seconds(def.durationMs ?? 0)}.`;
    case 'thunderclap':
      return `Stuns raiders in a small circle for ${seconds(def.params.stunMs ?? 0)}.`;
    default:
      return '';
  }
}

/** Said on a card for buildings when the Warden has none left standing. */
export const NOTHING_STANDS = 'None of your buildings is standing.';
/** The same, of a partner's stronghold. */
export const NOTHING_STANDS_THERE = "None of your partner's buildings is standing.";

function defenseHint(
  phase: DefenseModel['phase'],
  armed: WardenPowerDef | undefined,
  paragon: DefenseParagonModel | null,
): string {
  if (armed !== undefined) {
    return armed.targeting === 'structure'
      ? `Click one of your buildings to use ${armed.name} on it. Right click puts it away.`
      : `Click where ${armed.name} should strike. Right click puts it away.`;
  }
  const inHand = paragon?.powers.find((power) => power.selected);
  if (inHand !== undefined) {
    return `Click where ${inHand.name} should strike. Right click puts it away.`;
  }
  if (phase === 'scout') {
    return 'A rival is scouting your stronghold. Your Warden powers are for the assault that follows.';
  }
  // The Paragon is only steered while it stands on this island.
  return paragon?.state === 'home'
    ? `Your stronghold is under raid. Pick a power, then click where to use it. Right click sends ${paragon.name} at a raider.`
    : 'Your stronghold is under raid. Pick a Warden power, then click where to use it.';
}

/** The player's Paragon as the defense drawer shows it. Null for a Warden who has none. */
function defendingParagon(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  extras: DefenseExtras,
): DefenseParagonModel | null {
  const home = homeParagonOf(world, data, player);
  const def = player.paragon === null ? undefined : data.paragon(player.paragon.type);
  if (home === null || def === undefined) return null;
  const id = player.paragon?.unit ?? null;
  const unit =
    home.state !== 'home' || id === null ? undefined : world.units.find((entry) => entry.id === id);
  return {
    ...home,
    powers: paragonPowerCards(world, def, player, unit, {
      inHand: extras.heroPower,
      bindings: extras.bindings,
      check: extras.check,
    }),
  };
}

/**
 * A seat's three Warden powers as cards, for use on a stronghold: the seat's
 * own, or a partner's. They cost the seat's own Aether and wake on its own
 * time wherever they are used.
 */
export function wardenCards(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  stronghold: number,
  extras: Pick<DefenseExtras, 'power' | 'bindings' | 'check'>,
): WardenCardModel[] {
  const partner = stronghold !== player.id;
  return data.data.wardenPowers.map((def, place): WardenCardModel => {
    const probe = wardenProbe(world, def, stronghold);
    const reason = probe === null ? null : extras.check(probe);
    const blocked =
      probe === null
        ? partner
          ? NOTHING_STANDS_THERE
          : NOTHING_STANDS
        : reason === null
          ? null
          : wardenRefusal(world, data, player, def, reason, partner);
    const key = keysOf(extras.bindings, `wardenPower${place + 1}`)[0];
    const cooldown = wardenWait(world, data, player, def.id);
    const totalSeconds = def.cooldownMs / 1000;
    const cooldownRatio =
      cooldown > 0 && totalSeconds > 0 ? Math.min(1, cooldown / totalSeconds) : 0;
    return {
      id: def.id,
      name: def.name,
      does: wardenDoes(def),
      key: key === undefined ? '' : keyLabel(key),
      price: priceOf(def.cost, player.resources),
      cooldown,
      ...(cooldownRatio > 0 ? { cooldownRatio } : {}),
      ready: blocked === null,
      blocked,
      selected: extras.power === def.id,
    };
  });
}

/**
 * The defense of a seat's own stronghold. Null while it is at peace, when the
 * build drawer is shown instead.
 */
export function defenseOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  extras: DefenseExtras,
): DefenseModel | null {
  const raid = raidOn(world, player.id);
  if (raid === undefined || raid.phase === 'ended') return null;

  const powers = wardenCards(world, data, player, player.id, extras);
  const armed = data.data.wardenPowers.find((def) => def.id === extras.power);
  const paragon = defendingParagon(world, data, player, extras);
  return {
    phase: raid.phase,
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    powers,
    paragon,
    hint: defenseHint(raid.phase, armed, paragon),
    holdingFire: holdingFireLine(holdingFire(world, data, player)),
  };
}

/** "Your Aether Repeater holds its fire: your stores are too low for a shot." Null for none. */
export function holdingFireLine(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const which =
    names.length === 1
      ? `Your ${names[0]} holds its`
      : `Your ${names.slice(0, -1).join(', ')} and ${names.at(-1)} hold their`;
  return `${which} fire: your stores are too low for a shot.`;
}

/**
 * The call home: shown at the edge of the screen while the player looks at
 * another island and their own stronghold is raided.
 */
export interface HomeCallModel {
  readonly phase: 'scout' | 'assault';
  /** What is happening at home, in a few words. */
  readonly title: string;
  /** Seconds left in that phase of the raid. */
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  /** The key that brings the player home. Empty when it has none. */
  readonly key: string;
  /** The small live map of the stronghold. Null where there is none to draw. */
  readonly map: HomeMapModel | null;
  /** Seats raiding the stronghold. */
  readonly attackers: readonly number[];
  /** Ready defensive tools at home, such as the Paragon and Warden powers. */
  readonly readiness: string | null;
}

const CALL_TITLES: Record<HomeCallModel['phase'], string> = {
  scout: 'A rival is scouting your stronghold',
  assault: 'Your stronghold is under raid',
};

function homeReadinessLine(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  phase: HomeCallModel['phase'],
  bindings: Bindings,
  check: Check,
): string | null {
  const home = homeParagonOf(world, data, player);
  const paragonReady = home?.state === 'home' ? home.name : null;
  const cards = wardenCards(world, data, player, player.id, {
    power: null,
    bindings,
    check,
  });
  const readyPowers =
    phase === 'assault'
      ? cards.filter((card) => card.ready).length
      : cards.filter((card) => card.cooldown === 0 && card.price.every((part) => part.affordable))
          .length;

  if (paragonReady !== null && readyPowers > 0) {
    return `${paragonReady} on guard · ${readyPowers} ${readyPowers === 1 ? 'power' : 'powers'} ready`;
  }
  if (paragonReady !== null) return `${paragonReady} on guard`;
  if (readyPowers > 0) {
    return `${readyPowers} Warden ${readyPowers === 1 ? 'power' : 'powers'} ready`;
  }
  return null;
}

/** The call home for a seat that is looking elsewhere. Null while its stronghold is at peace. */
export function homeCallOf(
  world: WorldView,
  player: PlayerView,
  bindings: Bindings,
  map: HomeMapModel | null = null,
  data?: DataIndex,
  check?: Check,
): HomeCallModel | null {
  const raid = raidOn(world, player.id);
  if (raid === undefined || raid.phase === 'ended') return null;
  const key = keysOf(bindings, 'jumpToAlert')[0];
  return {
    phase: raid.phase,
    title: CALL_TITLES[raid.phase],
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    key: key === undefined ? '' : keyLabel(key),
    map,
    attackers: raid.attackers,
    readiness:
      data !== undefined && check !== undefined
        ? homeReadinessLine(world, data, player, raid.phase, bindings, check)
        : null,
  };
}

// ---------------------------------------------------------------------------
// A partner's stronghold
// ---------------------------------------------------------------------------

/**
 * What the interface shows while the player looks at a partner's stronghold
 * that is raided: how the raid is going there, and the player's own Warden
 * powers to help with.
 */
export interface AidModel {
  /** The partner whose stronghold is on screen. */
  readonly seat: number;
  readonly phase: 'scout' | 'assault';
  /** Seconds left in that phase. */
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  /** The seats that raid it. */
  readonly raiders: readonly number[];
  readonly powers: readonly WardenCardModel[];
  /** One line telling the Warden what to do next. */
  readonly hint: string;
  /** The key that takes the player back to their own stronghold. Empty when it has none. */
  readonly homeKey: string;
}

function aidHint(phase: AidModel['phase'], armed: WardenPowerDef | undefined): string {
  if (armed !== undefined) {
    return armed.targeting === 'structure'
      ? `Click one of your partner's buildings to use ${armed.name} on it. Right click puts it away.`
      : `Click where ${armed.name} should strike. Right click puts it away.`;
  }
  return phase === 'scout'
    ? "A rival is scouting your partner's stronghold. Your Warden powers are for the assault that follows."
    : "Your partner's stronghold is under raid. Pick one of your Warden powers, then click where to use it.";
}

/**
 * The raid on a partner's stronghold as the seat that helps sees it. Null
 * when that stronghold is at peace, or is not a partner's at all.
 */
export function aidOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  seat: number,
  extras: Pick<DefenseExtras, 'power' | 'bindings' | 'check'>,
): AidModel | null {
  const partner = world.players[seat];
  if (partner === undefined || partner.id === player.id || partner.team !== player.team) {
    return null;
  }
  const raid = raidOn(world, seat);
  if (raid === undefined || raid.phase === 'ended') return null;
  const armed = data.data.wardenPowers.find((def) => def.id === extras.power);
  const homeKey = keysOf(extras.bindings, 'swapView')[0];
  return {
    seat,
    phase: raid.phase,
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    raiders: raid.attackers,
    powers: wardenCards(world, data, player, seat, extras),
    hint: aidHint(raid.phase, armed),
    homeKey: homeKey === undefined ? '' : keyLabel(homeKey),
  };
}
