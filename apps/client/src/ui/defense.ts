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

/** One squad card available to drop on a partner's raided island (35% cap). */
export interface AidSquadCardModel {
  readonly unitType: string;
  readonly name: string;
  readonly count: number;
  readonly capacity: number;
  readonly selected: boolean;
  readonly ready: boolean;
  readonly blocked: string | null;
}

/** Champion aid status on a partner's raided island. */
export interface AidParagonModel {
  readonly type: string;
  readonly name: string;
  readonly state: 'ready' | 'aiding' | 'away' | 'fallen';
  readonly selected: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly revivesIn: number;
  readonly powers: readonly PowerCardModel[];
}

/**
 * What the interface shows while the player looks at a partner's stronghold:
 * visiting at peace, or helping defend during a raid with Warden powers,
 * Champion deployment & powers, reinforcement squads (35% cap), and recall.
 */
export interface AidModel {
  /** The partner whose stronghold is on screen. */
  readonly seat: number;
  readonly phase: 'peace' | 'scout' | 'assault';
  /** Seconds left in that phase (0 at peace). */
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  /** The seats that raid it. */
  readonly raiders: readonly number[];
  readonly powers: readonly WardenCardModel[];
  /** Player's Champion status for aiding this partner, or null if none. */
  readonly paragon?: AidParagonModel | null;
  /** Ready squads that can reinforce this partner (up to 35% of sender's army cap). */
  readonly squads?: readonly AidSquadCardModel[];
  /** Ally reinforcement capacity used & cap (35% of sender's army capacity). */
  readonly reinforceCap?: { readonly used: number; readonly max: number };
  /** True when the player has a Champion or ally squads on the partner's island to recall. */
  readonly canRecall?: boolean;
  /** One line telling the Warden what to do next. */
  readonly hint: string;
  /** The key that takes the player back to their own stronghold. Empty when it has none. */
  readonly homeKey: string;
}

export interface AidExtras extends Pick<DefenseExtras, 'power' | 'bindings' | 'check'> {
  readonly paragonArmed?: boolean;
  readonly squadArmed?: string | null;
  readonly heroPower?: number | null;
  readonly allowPeace?: boolean;
}

function aidHint(
  phase: AidModel['phase'],
  armed: WardenPowerDef | undefined,
  paragonArmed: boolean,
  squadArmed: string | null,
  heroPowerName: string | null,
  paragonAiding: boolean,
): string {
  if (phase === 'peace') {
    return "Visiting your partner's stronghold. Alt + click to drop a tactical ping, or return home anytime.";
  }
  if (armed !== undefined) {
    return armed.targeting === 'structure'
      ? `Click one of your partner's buildings to use ${armed.name} on it. Right click puts it away.`
      : `Click where ${armed.name} should strike. Right click puts it away.`;
  }
  if (heroPowerName !== null) {
    return `Click where ${heroPowerName} should strike. Right click puts it away.`;
  }
  if (paragonArmed) {
    return "Click on your partner's island to drop your Champion into the defense. Right click cancels.";
  }
  if (squadArmed !== null) {
    return "Click on your partner's island to drop reinforcement troops (up to 35% army cap). Right click cancels.";
  }
  if (phase === 'scout') {
    return "A rival is scouting your partner's stronghold. Prepare Warden powers, your Champion, or reinforcements for the assault.";
  }
  return paragonAiding
    ? 'Your Champion is defending! Right click to steer them, cast powers, or drop more reinforcements.'
    : "Your partner's stronghold is under raid! Cast Warden powers, deploy your Champion, or drop reinforcement squads.";
}

/**
 * The partner's stronghold as the seat that visits or helps sees it.
 * Returns null if `seat` is not a partner, or at peace when `allowPeace` is false.
 */
export function aidOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  seat: number,
  extras: AidExtras,
): AidModel | null {
  const partner = world.players[seat];
  if (partner === undefined || partner.id === player.id || partner.team !== player.team) {
    return null;
  }
  const raid = raidOn(world, seat);
  const homeKey = keysOf(extras.bindings, 'swapView')[0];
  if (raid === undefined || raid.phase === 'ended') {
    if (!extras.allowPeace) return null;
    return {
      seat,
      phase: 'peace',
      secondsLeft: 0,
      destroyed: 0,
      destructible: 0,
      raiders: [],
      powers: [],
      paragon: null,
      squads: [],
      canRecall: false,
      hint: aidHint('peace', undefined, false, null, null, false),
      homeKey: homeKey === undefined ? '' : keyLabel(homeKey),
    };
  }

  const armed = data.data.wardenPowers.find((def) => def.id === extras.power);
  const powers = wardenCards(world, data, player, seat, extras);

  // Champion aid status
  let paragon: AidParagonModel | null = null;
  let heroPowerName: string | null = null;
  let paragonAiding = false;
  if (player.paragon !== null) {
    const def = data.paragon(player.paragon.type);
    if (def !== undefined) {
      const unit =
        player.paragon.unit === null
          ? undefined
          : world.units.find((u) => u.id === player.paragon?.unit);
      const isAiding = unit?.island === seat;
      const isHome = unit?.island === player.id;
      const state: AidParagonModel['state'] =
        player.paragon.revivesTick !== null
          ? 'fallen'
          : isAiding
            ? 'aiding'
            : isHome
              ? 'ready'
              : 'away';
      paragonAiding = isAiding;
      const powerCards = paragonPowerCards(world, def, player, isAiding ? unit : undefined, {
        inHand: extras.heroPower ?? null,
        bindings: extras.bindings,
        check: extras.check,
      });
      const selectedHero = powerCards.find((p) => p.selected);
      if (selectedHero !== undefined) heroPowerName = selectedHero.name;
      paragon = {
        type: def.id,
        name: def.name,
        state,
        selected: extras.paragonArmed === true,
        hp: isAiding && unit !== undefined ? unit.hp : 0,
        maxHp: isAiding && unit !== undefined ? unit.maxHp : 0,
        revivesIn: secondsUntil(world, player.paragon.revivesTick),
        powers: powerCards,
      };
    }
  }

  // Ally defense reinforcement squads & 35% capacity tracking
  const maxCap = Math.max(1, Math.floor((player.armyCapacity * 350) / 1000));
  let usedCap = 0;
  for (const unit of world.units) {
    if (unit.island === seat && unit.owner === player.id && unit.kind === 'allyDefender') {
      const uDef = data.unit(unit.type);
      if (uDef !== undefined && uDef.squadSize > 0) {
        usedCap += Math.ceil(uDef.capacity / uDef.squadSize);
      }
    }
  }
  const island = world.islands[seat];
  const squads: AidSquadCardModel[] = [];
  if (island !== undefined) {
    for (const stock of player.squads) {
      const uDef = data.unit(stock.unitType);
      if (uDef === undefined || uDef.slot === 'siege') continue;
      if (stock.count <= 0) continue;
      const reason = extras.check({
        type: 'reinforceAlly',
        island: seat,
        unitType: stock.unitType,
        at: island.centre,
      });
      const ready = reason === null || reason === 'tileOccupied';
      squads.push({
        unitType: stock.unitType,
        name: uDef.name,
        count: stock.count,
        capacity: uDef.capacity,
        selected: extras.squadArmed === stock.unitType,
        ready,
        blocked: ready ? null : reason,
      });
    }
  }

  const canRecall = extras.check({ type: 'recallAid' }) === null;

  return {
    seat,
    phase: raid.phase,
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    raiders: raid.attackers,
    powers,
    paragon,
    squads,
    reinforceCap: { used: Math.min(maxCap, usedCap), max: maxCap },
    canRecall,
    hint: aidHint(
      raid.phase,
      armed,
      extras.paragonArmed === true,
      extras.squadArmed ?? null,
      heroPowerName,
      paragonAiding,
    ),
    homeKey: homeKey === undefined ? '' : keyLabel(homeKey),
  };
}
