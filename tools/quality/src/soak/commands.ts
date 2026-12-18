/**
 * Makes up the commands the soak feeds the simulation.
 *
 * Most are sensible: a squad landed on the landing ring, a structure placed on
 * a free tile. Some are hostile on purpose: a fraction where a whole number
 * belongs, a missing field, a name like `constructor`. A player's browser can
 * send anything, so the simulation has to refuse all of it without falling
 * over and without letting a single bad value into the state.
 *
 * Everything here is decided by the dice, so the same seed always gives the
 * same commands, on every machine and in every browser.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  ANGLE_TURN,
  COMMAND_TYPES,
  FIXED_ONE,
  TARGET_PRIORITIES,
  type Command,
  type CommandType,
  type EntityId,
  type Facing,
  type IslandView,
  type PlayerCommand,
  type PlayerView,
  type SquadTarget,
  type TilePos,
  type Vec2,
  type WorldView,
} from '@shattersky/protocol';
import type { Dice } from './dice.ts';

/** Names that are not in the game data. Some are there to trip a careless lookup. */
const BAD_NAMES = ['', 'nope', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'length'];

const UNIT_TYPES = GAME_DATA.units.map((unit) => unit.id);
const STRUCTURE_TYPES = GAME_DATA.structures.map((structure) => structure.id);
const INVOCATIONS = GAME_DATA.invocations.map((invocation) => invocation.id);
/** The Invocations aimed with a direction: a wind. */
const AIMED_BY_DIRECTION = new Set(
  GAME_DATA.invocations
    .filter((invocation) => invocation.targeting === 'direction')
    .map((invocation) => invocation.id),
);
const WARDEN_POWERS = GAME_DATA.wardenPowers.map((power) => power.id);
/** Every mode any structure has, once each. */
const MODES = [
  ...new Set(GAME_DATA.structures.flatMap((def) => (def.modes ?? []).map((mode) => mode.id))),
];

/** How often each command comes up, out of the total of all the weights. */
const WEIGHTS: Record<CommandType, number> = {
  landSquad: 160,
  placeStructure: 40,
  moveStructure: 40,
  startRaid: 24,
  // Rare, because a retreat ends the raid and there is then little left to test.
  retreat: 1,
  // Uncommon, so that strongholds are not taken apart before the raids arrive.
  removeStructure: 6,
  upgradeStructure: 12,
  setStructureMode: 8,
  rearmTraps: 8,
  trainSquad: 16,
  prepareInvocation: 12,
  startResearch: 8,
  garrisonSquad: 8,
  loadSquad: 8,
  landParagon: 12,
  castInvocation: 16,
  orderParagon: 12,
  useParagonPower: 12,
  useWardenPower: 12,
  claimSkyDrop: 8,
  // Uncommon, so that builds, queues, research, garrisons and siege carriers still finish.
  cancelWork: 3,
  cancelTraining: 3,
  cancelInvocation: 3,
  cancelResearch: 2,
  dismissSquad: 3,
  unloadGarrison: 3,
  unloadSiege: 3,
  setTargetPriority: 8,
  removeStructures: 2,
  upgradeStructures: 6,
  sendResources: 4,
  lendWisp: 3,
  aidParagon: 4,
  reinforceAlly: 4,
  recallAid: 2,
  rallyFlare: 4,
  draftRelic: 2,
  quickBlueprint: 2,
  claimWorldEvent: 4,
};

/** The weights of one match: the usual ones, but for the commands it leans to or from. */
export type Weights = Readonly<Record<CommandType, number>>;

function pickType(dice: Dice, weights: Weights): CommandType {
  let roll = dice.below(COMMAND_TYPES.reduce((sum, type) => sum + weights[type], 0));
  for (const type of COMMAND_TYPES) {
    roll -= weights[type];
    if (roll < 0) return type;
  }
  return 'landSquad';
}

/** A name from the game data, or now and then one that is not. */
function nameFrom(dice: Dice, names: readonly string[]): string {
  if (names.length === 0 || dice.chance(60)) return dice.pick(BAD_NAMES);
  return dice.pick(names);
}

/**
 * The unit of a squad a Warden sends somewhere: to land, into a hall or aboard
 * a siege unit. Mostly one they have a squad of ready. Otherwise any unit in
 * the game, which they may not have, or a name that is not a unit at all.
 *
 * It leans to what the Warden has so that the raids do not thin out as the
 * game grows. Picked from every unit in the game, a command names a squad the
 * Warden has less often with each unit that is added, and is refused the rest
 * of the time.
 */
function squadToSend(dice: Dice, player: PlayerView | undefined): string {
  const ready = (player?.squads ?? []).filter((stock) => stock.count > 0);
  const known = ready.length > 0 && dice.chance(700);
  return nameFrom(dice, known ? ready.map((stock) => stock.unitType) : UNIT_TYPES);
}

/**
 * The unit of a squad a Warden trains. Mostly one their tier has unlocked, for
 * the same reason: picked from every unit in the game, a command names one
 * they may train less often with each unit that is added for a higher tier.
 * Otherwise any unit in the game, or a name that is not a unit at all.
 */
function unitToTrain(dice: Dice, player: PlayerView | undefined): string {
  const tier = player?.tier ?? 0;
  const unlocked = GAME_DATA.units.filter((unit) => unit.unlockTier <= tier);
  const known = unlocked.length > 0 && dice.chance(700);
  return nameFrom(dice, known ? unlocked.map((unit) => unit.id) : UNIT_TYPES);
}

/** A spot on or near an island: on the landing ring, in the build area, or anywhere at all. */
function pointOn(
  dice: Dice,
  island: IslandView | undefined,
  where: 'ring' | 'inside' | 'any',
): Vec2 {
  if (island === undefined) return { x: FIXED_ONE, y: FIXED_ONE };
  const rim: number = island.rimRadius;
  const build: number = island.buildRadius;
  // Try a few spots in the square around the island and keep the first that fits.
  for (let attempt = 0; attempt < 24; attempt++) {
    const dx = dice.between(-rim, rim);
    const dy = dice.between(-rim, rim);
    const distanceSq = dx * dx + dy * dy;
    const inRing = distanceSq > build * build && distanceSq < rim * rim;
    const inside = distanceSq < build * build;
    if (where === 'any' || (where === 'ring' && inRing) || (where === 'inside' && inside)) {
      return { x: island.centre.x + dx, y: island.centre.y + dy } as Vec2;
    }
  }
  return { x: island.centre.x, y: island.centre.y };
}

function tileOn(dice: Dice, island: IslandView | undefined): TilePos {
  const size = island?.sizeTiles ?? 44;
  // Mostly on the island, sometimes just off its edge.
  return { tx: dice.between(-2, size + 1), ty: dice.between(-2, size + 1) };
}

function facing(dice: Dice): Facing {
  return dice.below(4) as Facing;
}

/** The id of something that exists, or now and then of something that does not. */
function idFrom(dice: Dice, things: readonly { readonly id: EntityId }[]): EntityId {
  if (things.length === 0 || dice.chance(80)) return dice.between(-3, 400);
  return dice.pick(things).id;
}

/**
 * A switch of a structure's mode. Half the time, when the seat has a
 * structure with modes, one of that structure's own. Otherwise any structure,
 * and any mode of the game's or a name that is none.
 */
function modeToSet(dice: Dice, world: WorldView, seat: number): Command {
  const own = world.structures.filter((entry) => entry.owner === seat && entry.mode !== null);
  if (own.length > 0 && dice.chance(500)) {
    const structure = dice.pick(own);
    const def = GAME_DATA.structures.find((entry) => entry.id === structure.type);
    const modes = (def?.modes ?? []).map((mode) => mode.id);
    if (modes.length > 0) {
      return { type: 'setStructureMode', structure: structure.id, mode: dice.pick(modes) };
    }
  }
  return {
    type: 'setStructureMode',
    structure: idFrom(dice, world.structures),
    mode: dice.pick([...MODES, ...BAD_NAMES]),
  };
}

/**
 * Where the first shot in flight on the island of the seat's Paragon comes
 * down. It rolls no dice, so a match that uses it rolls them as before.
 */
function whereAShotLands(world: WorldView, seat: number): Vec2 | undefined {
  const paragon = world.units.find((unit) => unit.kind === 'paragon' && unit.owner === seat);
  if (paragon === undefined) return undefined;
  const shot = world.projectiles.find((one) => one.island === paragon.island);
  return shot === undefined ? undefined : { x: shot.to.x, y: shot.to.y };
}

/**
 * Where the unit nearest a spot stands, of those on the island of the seat's
 * Paragon. It rolls no dice either.
 */
function nearestUnit(world: WorldView, seat: number, spot: Vec2): Vec2 | undefined {
  const paragon = world.units.find((unit) => unit.kind === 'paragon' && unit.owner === seat);
  if (paragon === undefined) return undefined;
  let best: { pos: Vec2; far: number } | undefined;
  for (const unit of world.units) {
    if (unit.island !== paragon.island) continue;
    // Whole numbers of 65536ths of a tile: the square is still exact.
    const dx = unit.pos.x - spot.x;
    const dy = unit.pos.y - spot.y;
    const far = dx * dx + dy * dy;
    if (best === undefined || far < best.far) best = { pos: unit.pos, far };
  }
  return best === undefined ? undefined : { x: best.pos.x, y: best.pos.y };
}

/**
 * A spot where a unit stands on the island of a seat's Paragon, as a player
 * aims a power at the fight: any unit there, of either side. Undefined when
 * the seat has no Paragon out, or nobody stands near it.
 */
function spotOfAUnit(dice: Dice, world: WorldView, seat: number): Vec2 | undefined {
  const paragon = world.units.find((unit) => unit.kind === 'paragon' && unit.owner === seat);
  if (paragon === undefined) return undefined;
  const there = world.units.filter((unit) => unit.island === paragon.island);
  if (there.length === 0) return undefined;
  const { pos } = dice.pick(there);
  return { x: pos.x, y: pos.y };
}

/** One command that is well formed. The simulation may still refuse it as not allowed. */
function sensible(
  dice: Dice,
  world: WorldView,
  seat: number,
  weights: Weights,
  aimAtUnits: boolean,
): Command {
  const player = world.players[seat];
  const raid = world.raids.find((entry) => entry.id === player?.raid && entry.phase !== 'ended');
  const home = world.islands[seat];
  // The island this seat is raiding, or any island when it is not raiding.
  const away = world.islands[raid?.island ?? dice.below(world.islands.length)];
  const type = pickType(dice, weights);

  switch (type) {
    case 'placeStructure':
      return {
        type,
        structureType: nameFrom(dice, STRUCTURE_TYPES),
        tile: tileOn(dice, home),
        facing: facing(dice),
      };
    case 'moveStructure':
      return {
        type,
        structure: idFrom(dice, world.structures),
        tile: tileOn(dice, home),
        facing: facing(dice),
      };
    case 'removeStructure':
      return { type, structure: idFrom(dice, world.structures) };
    case 'upgradeStructure':
      return { type, structure: idFrom(dice, world.structures) };
    case 'setStructureMode':
      return modeToSet(dice, world, seat);
    case 'rearmTraps':
      return { type };
    case 'trainSquad':
      return { type, unitType: unitToTrain(dice, player) };
    case 'prepareInvocation':
      return { type, invocation: nameFrom(dice, INVOCATIONS) };
    case 'startResearch':
      return { type, subject: nameFrom(dice, [...UNIT_TYPES, ...INVOCATIONS]) };
    case 'garrisonSquad':
      // Half the time to their own hall. Otherwise to any seat, at the table or not.
      return {
        type,
        unitType: squadToSend(dice, player),
        host: dice.chance(500) ? seat : dice.between(-1, world.players.length),
      };
    case 'loadSquad':
      // Half the time to their own siege unit. Otherwise to any seat. The unit
      // may be the siege unit itself, which nothing carries.
      return {
        type,
        unitType: squadToSend(dice, player),
        host: dice.chance(500) ? seat : dice.between(-1, world.players.length),
      };
    case 'startRaid':
      return { type, target: dice.between(-1, world.players.length) };
    case 'landSquad': {
      let firstTarget: SquadTarget | null = null;
      const roll = dice.below(10);
      if (roll < 3) {
        firstTarget = { kind: 'structure', structure: idFrom(dice, world.structures) };
      } else if (roll < 5) {
        firstTarget = {
          kind: 'point',
          at: pointOn(dice, away, dice.chance(800) ? 'inside' : 'any'),
        };
      }
      return {
        type,
        unitType: squadToSend(dice, player),
        at: pointOn(dice, away, dice.chance(850) ? 'ring' : 'any'),
        firstTarget,
      };
    }
    case 'landParagon':
      return { type, at: pointOn(dice, away, dice.chance(850) ? 'ring' : 'any') };
    case 'castInvocation': {
      const invocation = nameFrom(dice, INVOCATIONS);
      const at = pointOn(dice, away, 'any');
      const direction = dice.chance(500) ? dice.below(ANGLE_TURN) : null;
      // A wind is blown where shots fly: where one comes down, or else on
      // the unit nearest the spot.
      const wind = aimAtUnits && direction !== null && AIMED_BY_DIRECTION.has(invocation);
      return {
        type,
        invocation,
        at:
          (wind ? (whereAShotLands(world, seat) ?? nearestUnit(world, seat, at)) : undefined) ?? at,
        direction,
      };
    }
    case 'orderParagon':
      return {
        type,
        order: dice.chance(500)
          ? { kind: 'move', to: pointOn(dice, away, 'any') }
          : { kind: 'attack', target: idFrom(dice, [...world.structures, ...world.units]) },
      };
    case 'useParagonPower':
      return {
        type,
        slot: dice.below(3) as 0 | 1 | 2,
        at: dice.chance(500)
          ? ((aimAtUnits && dice.chance(500) ? spotOfAUnit(dice, world, seat) : undefined) ??
            pointOn(dice, away, 'any'))
          : null,
        target: dice.chance(500) ? idFrom(dice, [...world.structures, ...world.units]) : null,
      };
    case 'retreat':
      return { type };
    case 'useWardenPower':
      return {
        type,
        power: nameFrom(dice, WARDEN_POWERS),
        island: dice.between(-1, world.players.length),
        at: dice.chance(500) ? pointOn(dice, home, 'any') : null,
        structure: dice.chance(500) ? idFrom(dice, world.structures) : null,
      };
    case 'claimSkyDrop':
      return {
        type,
        drop: idFrom(dice, world.skyDrops),
      };
    case 'cancelWork': {
      const busy = world.structures.filter(
        (entry) =>
          entry.owner === seat && (entry.state === 'building' || entry.state === 'upgrading'),
      );
      return {
        type,
        structure:
          busy.length > 0 && dice.chance(600) ? dice.pick(busy).id : idFrom(dice, world.structures),
      };
    }
    case 'cancelTraining': {
      const len = player?.training.length ?? 0;
      return {
        type,
        index: dice.chance(400)
          ? null
          : len > 0 && dice.chance(750)
            ? dice.below(len)
            : dice.between(0, len + 2),
      };
    }
    case 'cancelInvocation': {
      const len = player?.preparing.length ?? 0;
      return {
        type,
        index: dice.chance(400)
          ? null
          : len > 0 && dice.chance(750)
            ? dice.below(len)
            : dice.between(0, len + 2),
      };
    }
    case 'cancelResearch':
      return { type };
    case 'dismissSquad':
      return { type, unitType: squadToSend(dice, player) };
    case 'unloadGarrison': {
      const stocked = (player?.garrison ?? []).filter((stock) => stock.count > 0);
      const known = stocked.length > 0 && dice.chance(700);
      return {
        type,
        unitType: nameFrom(dice, known ? stocked.map((stock) => stock.unitType) : UNIT_TYPES),
      };
    }
    case 'unloadSiege': {
      const stocked = (player?.carried ?? []).filter((stock) => stock.count > 0);
      const known = stocked.length > 0 && dice.chance(700);
      return {
        type,
        unitType: nameFrom(dice, known ? stocked.map((stock) => stock.unitType) : UNIT_TYPES),
      };
    }
    case 'setTargetPriority': {
      const own = world.structures.filter((entry) => entry.owner === seat);
      return {
        type,
        structure:
          own.length > 0 && dice.chance(600) ? dice.pick(own).id : idFrom(dice, world.structures),
        priority: dice.pick(TARGET_PRIORITIES),
      };
    }
    case 'upgradeStructures':
    case 'removeStructures': {
      const walls = world.structures.filter(
        (entry) => entry.owner === seat && (entry.type === 'wall' || entry.type === 'gate'),
      );
      const ids: EntityId[] = [];
      const count = dice.between(1, Math.min(4, Math.max(1, walls.length)));
      for (let i = 0; i < count; i++) {
        ids.push(walls.length > 0 ? dice.pick(walls).id : idFrom(dice, world.structures));
      }
      return { type, structures: ids };
    }
    case 'sendResources': {
      const resources = ['skystone', 'aether', 'starshards'] as const;
      const chunks = [100, 250, 500] as const;
      return {
        type,
        recipient: dice.between(0, Math.max(0, world.players.length - 1)),
        resource: dice.pick(resources),
        amount: dice.pick(chunks),
      };
    }
    case 'lendWisp':
      return {
        type,
        recipient: dice.chance(300) ? null : dice.between(0, Math.max(0, world.players.length - 1)),
      };
    case 'aidParagon': {
      const islandId = dice.between(0, Math.max(0, world.players.length - 1));
      const targetIsland = world.islands[islandId] ?? home;
      return { type, island: islandId, at: pointOn(dice, targetIsland, 'any') };
    }
    case 'reinforceAlly': {
      const islandId = dice.between(0, Math.max(0, world.players.length - 1));
      const targetIsland = world.islands[islandId] ?? home;
      return {
        type,
        island: islandId,
        unitType: squadToSend(dice, player),
        at: pointOn(dice, targetIsland, 'any'),
      };
    }
    case 'recallAid':
      return { type };
    case 'rallyFlare': {
      const targetIsland = world.islands[dice.below(world.islands.length)] ?? home;
      return {
        type,
        at: pointOn(dice, targetIsland, 'any'),
        target: dice.chance(400) ? idFrom(dice, world.structures) : null,
      };
    }
    case 'draftRelic':
      return { type, relicId: dice.pick(['meadowSigil', 'foundryRivets', 'singularityCore']) };
    case 'quickBlueprint':
      return {
        type,
        structures: [{ structureType: 'wall', tile: { tx: 14, ty: 14 }, facing: 0 }],
      };
    case 'claimWorldEvent':
      return {
        type,
        eventId:
          (world.worldEvents?.length ?? 0) > 0
            ? dice.pick(world.worldEvents!).id
            : dice.between(1, 50),
      };
  }
}

/** A value that does not belong wherever it is put. A fresh one each time. */
function hostileValue(dice: Dice): unknown {
  switch (dice.below(28)) {
    case 0:
      return null;
    case 1:
      return undefined;
    case 2:
      return Number.NaN;
    case 3:
      return Number.POSITIVE_INFINITY;
    case 4:
      return Number.NEGATIVE_INFINITY;
    case 5:
      return -0;
    case 6:
      return 0.5;
    case 7:
      return -1;
    case 8:
      return 2147483648;
    case 9:
      return 9007199254740992;
    case 10:
      return -9007199254740992;
    case 11:
      return 1e308;
    case 12:
      return 4294967296 * 65536 + 0.25;
    case 13:
      return '';
    case 14:
      return '0';
    case 15:
      return dice.pick(BAD_NAMES);
    case 16:
      return true;
    case 17:
      return false;
    case 18:
      return [];
    case 19:
      return [1, 2];
    case 20:
      return {};
    case 21:
      return { x: 0.5, y: 0 };
    case 22:
      return { x: 'east', y: null };
    case 23:
      return { tx: 1.5, ty: Number.NaN };
    case 24:
      return { kind: 'structure' };
    case 25:
      return { kind: 'point', at: { x: 1e300, y: -1e300 } };
    case 26:
      return { kind: 'nonsense', structure: 1, at: { x: 0, y: 0 } };
    default:
      return 'x'.repeat(dice.between(1, 300));
  }
}

interface Slot {
  readonly holder: Record<string, unknown>;
  readonly key: string;
}

/** Every field of a command, at any depth, except the name of the command itself. */
function slotsOf(holder: Record<string, unknown>, top: boolean, slots: Slot[]): void {
  for (const key of Object.keys(holder)) {
    if (top && key === 'type') continue;
    slots.push({ holder, key });
    const value = holder[key];
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      slotsOf(value as Record<string, unknown>, false, slots);
    }
  }
}

/** Damages a well-formed command in one or two places. */
function corrupt(dice: Dice, body: Record<string, unknown>): void {
  const times = dice.chance(250) ? 2 : 1;
  for (let i = 0; i < times; i++) {
    const slots: Slot[] = [];
    slotsOf(body, true, slots);
    const roll = dice.below(10);
    if (slots.length === 0 || roll === 0) {
      // A field the command does not have.
      body[dice.pick(['extra', 'player', 'seq', 'at', 'structure'])] = hostileValue(dice);
      continue;
    }
    const slot = dice.pick(slots);
    if (roll === 1) {
      delete slot.holder[slot.key];
    } else {
      slot.holder[slot.key] = hostileValue(dice);
    }
  }
}

export interface CommandSourceOptions {
  /** How many ticks in a thousand bring one command. */
  readonly busyPermille: number;
  /** How many ticks in a thousand bring a burst of several commands at once. */
  readonly burstPermille: number;
  /** How many commands in a thousand are damaged on purpose. */
  readonly hostilePermille: number;
  /**
   * True when half the Paragon powers that are aimed are aimed at a unit
   * that stands on the Paragon's island, as a player aims them at the fight,
   * and a wind such as a Gust is blown where a shot there comes down, or on
   * the unit there nearest the spot it was aimed at. Otherwise every one is
   * aimed at a spot anywhere on the island.
   */
  readonly aimAtUnits?: boolean;
}

export const DEFAULT_SOURCE: CommandSourceOptions = {
  busyPermille: 130,
  burstPermille: 15,
  hostilePermille: 250,
};

export interface CommandSource {
  /** The commands for the coming tick, given the world as it stands. Often none. */
  next(world: WorldView): PlayerCommand[];
}

export function createCommandSource(
  dice: Dice,
  /** Commands that come up more or less often than usual: the weight of each. */
  lean: Partial<Weights> = {},
  options: CommandSourceOptions = DEFAULT_SOURCE,
): CommandSource {
  const weights: Weights = { ...WEIGHTS, ...lean };
  let seq = 0;
  const one = (world: WorldView): PlayerCommand => {
    // Now and then a seat that is not at the table.
    const seat = dice.chance(30)
      ? dice.pick([-1, world.players.length, 99])
      : dice.below(world.players.length);
    const command = sensible(
      dice,
      world,
      Math.max(0, Math.min(seat, world.players.length - 1)),
      weights,
      options.aimAtUnits === true,
    );
    seq += 1;
    if (!dice.chance(options.hostilePermille)) return { player: seat, seq, command };
    const body = structuredClone(command) as unknown as Record<string, unknown>;
    corrupt(dice, body);
    return { player: seat, seq, command: body as unknown as Command };
  };
  return {
    next(world) {
      const roll = dice.below(1000);
      if (roll < options.burstPermille) {
        const commands: PlayerCommand[] = [];
        const count = dice.between(2, 6);
        for (let i = 0; i < count; i++) commands.push(one(world));
        return commands;
      }
      return roll < options.burstPermille + options.busyPermille ? [one(world)] : [];
    },
  };
}
