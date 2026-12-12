/**
 * The matches the soak plays.
 *
 * Each raid plays one of them, chosen by its seed. Between them they have to
 * reach every rule of the game: the soak proves nothing about a rule that none
 * of its matches can get to. When the simulation gains a rule these leave out,
 * such as a building with a job of its own, add it to a match here, or add a
 * match that has it. The soak's own test names events that a short run must
 * produce, so a rule that drops out of reach is noticed.
 */
import { GAME_DATA, type GameData, type StructureDef, type UnitDef } from '@shattersky/data';
import {
  ticksFromMs,
  type MatchSetup,
  type PlayerSetup,
  type ResearchLevelView,
  type SquadStockView,
  type StructureSetup,
} from '@shattersky/protocol';
import { createDemoSetup, createShowcaseSetup } from '@shattersky/sim';
import type { Weights } from './commands.ts';
import type { Dice } from './dice.ts';

export interface Scenario {
  readonly name: string;
  readonly ticks: number;
  /**
   * The game data the match is played with. Left out, it is the game's own.
   * A match brings its own when it needs something the game does not have yet.
   */
  readonly data?: GameData;
  /**
   * Commands that come up more or less often in this match than in the others:
   * the weight of each, in place of the usual one in `commands.ts`.
   */
  readonly lean?: Partial<Weights>;
  /**
   * True when half the Paragon powers aimed in this match are aimed at a unit
   * that stands near the Paragon, as a player aims them at the fight, and not
   * at a spot anywhere on the island. A wind such as a Gust is blown where a
   * shot comes down, or on the unit nearest the spot it was aimed at.
   */
  readonly aimAtUnits?: boolean;
  setup(seed: number, dice: Dice): MatchSetup;
}

/** The army capacity these squads take up. */
function armyCapacityOf(squads: readonly SquadStockView[]): number {
  let total = 0;
  for (const stock of squads) {
    total +=
      stock.count * (GAME_DATA.units.find((unit) => unit.id === stock.unitType)?.capacity ?? 0);
  }
  return total;
}

/**
 * These squads, less as many as it takes for the rest to fit a capacity. The
 * squads at the end of the list go first.
 */
function fitted(squads: readonly SquadStockView[], capacity: number): SquadStockView[] {
  const kept = squads.map((stock) => ({ ...stock }));
  let over = armyCapacityOf(kept) - capacity;
  for (let i = kept.length - 1; i >= 0 && over > 0; i--) {
    const stock = kept[i];
    const each = GAME_DATA.units.find((unit) => unit.id === stock?.unitType)?.capacity ?? 0;
    if (stock === undefined || each <= 0) continue;
    const fewer = Math.min(stock.count, Math.ceil(over / each));
    kept[i] = { ...stock, count: stock.count - fewer };
    over -= fewer * each;
  }
  return kept;
}

/**
 * Four strongholds, each a copy of the Proving ground's, each with an army of
 * its own. An army here is never larger than the Proving ground's, so it fits
 * the capacity that setup was made for. A match that adds squads to it raises
 * the tier to make room for them, as `withWallsAndSiege` does.
 */
function fourSeats(seed: number, dice: Dice): readonly PlayerSetup[] {
  const demo = createDemoSetup(seed);
  const attacker = demo.players[0];
  const defender = demo.players[1];
  if (attacker === undefined || defender === undefined) {
    throw new Error('The Proving ground setup has changed shape. Update the soak scenarios.');
  }
  return [0, 1, 2, 3].map((team) => ({
    ...defender,
    team,
    tier: attacker.tier,
    squads: attacker.squads.map((stock) => ({
      unitType: stock.unitType,
      count: Math.max(0, stock.count - dice.below(3)),
    })),
  }));
}

// ---------------------------------------------------------------------------
// The Garrison Hall and the Research Spire
// ---------------------------------------------------------------------------

function structureThat(role: StructureDef['role']): StructureDef {
  const def = GAME_DATA.structures.find((structure) => structure.role === role);
  if (def === undefined) {
    throw new Error(`The game data has no structure that ${role}. Update the soak scenarios.`);
  }
  return def;
}

const HALL = structureThat('holdsGarrison');
const SPIRE = structureThat('researches');
/** The lowest tier that may have both. */
const HALL_TIER = Math.max(HALL.unlockTier, SPIRE.unlockTier);

/**
 * Two free spots in the Proving ground's stronghold, each three tiles square.
 * If that layout changes and one of them is taken, the soak fails at once and
 * says which.
 */
const HALL_TILE = { tx: 26, ty: 20 };
const SPIRE_TILE = { tx: 14, ty: 21 };

function at(def: StructureDef, tile: { tx: number; ty: number }): StructureSetup {
  return { type: def.id, tile, facing: 0, level: 1 };
}

/** The army capacity a Garrison Hall holds. */
const HALL_ROOM = HALL.levels[0]?.garrisonCapacity ?? 0;

/**
 * Squads to stand in a Garrison Hall when the match starts. They take no more
 * than `room` of its capacity.
 */
function squadsInside(dice: Dice, tier: number, room: number): SquadStockView[] {
  const inside: SquadStockView[] = [];
  for (const unit of GAME_DATA.units) {
    if (unit.slot !== 'army' || unit.capacity < 1 || unit.unlockTier > tier) continue;
    const count = dice.below(Math.min(2, Math.trunc(room / unit.capacity)) + 1);
    if (count === 0) continue;
    inside.push({ unitType: unit.id, count });
    room -= count * unit.capacity;
  }
  return inside;
}

/**
 * A stronghold with a Garrison Hall and a Research Spire added to it, and
 * squads already inside the hall that take no more than `room` of it.
 */
function withHallAndSpire(seat: PlayerSetup, dice: Dice, room: number): PlayerSetup {
  const tier = Math.max(seat.tier, HALL_TIER);
  return {
    ...seat,
    tier,
    layout: [...seat.layout, at(HALL, HALL_TILE), at(SPIRE, SPIRE_TILE)],
    garrison: squadsInside(dice, tier, room),
  };
}

// ---------------------------------------------------------------------------
// The Muster Field, the Sky Dock and the Paragon Sanctum
// ---------------------------------------------------------------------------

const FIELD = structureThat('mustersArmy');
const DOCK = structureThat('launchesRaids');
const SANCTUM = structureThat('homesParagon');
/** The lowest tier that may have all three. */
const START_TIER = Math.max(FIELD.unlockTier, DOCK.unlockTier, SANCTUM.unlockTier);

/**
 * Three more free spots in the Proving ground's stronghold, clear of the hall
 * and the spire above: four tiles square for the Muster Field and the Sky
 * Dock, three for the Paragon Sanctum.
 */
const FIELD_TILE = { tx: 14, ty: 11 };
const DOCK_TILE = { tx: 26, ty: 10 };
const SANCTUM_TILE = { tx: 9, ty: 20 };

/**
 * A stronghold with the three buildings every Warden starts a match with. In
 * a match on the clock nobody has room for an army without the first, raids
 * without the second, or gets a fallen Paragon back without the third.
 */
function withMatchStart(seat: PlayerSetup): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(seat.tier, START_TIER),
    layout: [...seat.layout, at(FIELD, FIELD_TILE), at(DOCK, DOCK_TILE), at(SANCTUM, SANCTUM_TILE)],
  };
}

const WAR_HALL = structureThat('trainsSquads');

/**
 * A seat whose War Hall has the level of its tier, as a Warden's who upgrades
 * it as they ascend: a War Hall trains only the troops of its level's tier and
 * below. Without it the troops of the later tiers are seldom trained.
 */
function withHallAtTier(seat: PlayerSetup): PlayerSetup {
  return {
    ...seat,
    layout: seat.layout.map((piece) =>
      piece.type === WAR_HALL.id ? { ...piece, level: seat.tier } : piece,
    ),
  };
}

// ---------------------------------------------------------------------------
// The defenses whose weapon strikes an area of its own: a cone or a pulse
// ---------------------------------------------------------------------------

function coneDefense(fixed: boolean): StructureDef {
  const def = GAME_DATA.structures.find((structure) => {
    const delivery = structure.weapon?.delivery;
    return delivery?.kind === 'cone' && (delivery.fixed === true) === fixed;
  });
  if (def === undefined) {
    const sort = fixed ? 'fixed to the way it faces' : 'that turns to its target';
    throw new Error(`The game data has no defense with a cone ${sort}. Update the soak scenarios.`);
  }
  return def;
}

function pulseDefense(): StructureDef {
  // A defense: the Starheart of a later tier has a pulse too.
  const def = GAME_DATA.structures.find(
    (structure) => structure.category === 'defense' && structure.weapon?.delivery.kind === 'pulse',
  );
  if (def === undefined) {
    throw new Error('The game data has no defense with a pulse. Update the soak scenarios.');
  }
  return def;
}

/** The lowest tier that may have this many of a structure. */
function tierFor(def: StructureDef, count: number): number {
  const tier = 1 + def.maxCount.findIndex((most) => most >= count);
  if (tier === 0) {
    throw new Error(`No tier may have ${count} of ${def.id}. Update the soak scenarios.`);
  }
  return tier;
}

/** The Gale Horn: its wind goes the way it was built to face, whoever comes. */
const HORN = coneDefense(true);
/** The Shard Scatterer: its burst turns to the raider it shoots at. */
const SCATTERER = coneDefense(false);
/** The Repulsor Pylon: its shockwave goes out all round it. */
const PYLON = pulseDefense();
/** The lowest tier that may have two horns, a scatterer and a pylon. */
const AREA_TIER = Math.max(tierFor(HORN, 2), tierFor(SCATTERER, 1), tierFor(PYLON, 1));

/**
 * Four more free spots in the Proving ground's stronghold, each two tiles
 * square. A horn blows only on what comes in front of it, so each of the two
 * faces a defense that raiders come to break: one looks west over the Bolt
 * Turret, the other east over the Watchspire. The scatterer stands between
 * the Starheart and the wall south of it. The pylon stands west of the
 * Starheart, where its wave reaches whoever comes to break the Starheart, the
 * Research Spire or the Bolt Turret on foot.
 */
const HORNS: readonly StructureSetup[] = [
  { ...at(HORN, { tx: 19, ty: 25 }), facing: 2 },
  { ...at(HORN, { tx: 23, ty: 17 }), facing: 0 },
];
const SCATTERER_TILE = { tx: 23, ty: 25 };
const PYLON_TILE = { tx: 17, ty: 21 };

/** A stronghold with two Gale Horns, a Shard Scatterer and a Repulsor Pylon added to it. */
function withAreaDefenses(seat: PlayerSetup): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(seat.tier, AREA_TIER),
    layout: [...seat.layout, ...HORNS, at(SCATTERER, SCATTERER_TILE), at(PYLON, PYLON_TILE)],
  };
}

// ---------------------------------------------------------------------------
// The defenses whose weapon is a chain: lightning that leaps, a beam that splits
// ---------------------------------------------------------------------------

function chainDefense(fork: boolean): StructureDef {
  const def = GAME_DATA.structures.find((structure) => {
    const delivery = structure.weapon?.delivery;
    return delivery?.kind === 'chain' && (delivery.fork === true) === fork;
  });
  if (def === undefined) {
    const sort = fork ? 'that splits' : 'that leaps on';
    throw new Error(
      `The game data has no defense with a chain ${sort}. Update the soak scenarios.`,
    );
  }
  return def;
}

/** The Ambush Coil: it lies hidden until a raider comes close, and its lightning leaps. */
const COIL = chainDefense(false);
/** The Prism Tower: its beam splits at the raider it strikes. */
const PRISM = chainDefense(true);
/** The lowest tier that may have one of each. */
const CHAIN_TIER = Math.max(tierFor(COIL, 1), tierFor(PRISM, 1));

/**
 * Two more free spots in the Proving ground's stronghold, each two tiles
 * square. The coil lies north-west of the Starheart, between the Stone Vault
 * and the northern horn, where raiders pass on their way to either. The
 * tower stands south of the Starheart, between the southern horn and the
 * scatterer.
 */
const COIL_TILE = { tx: 18, ty: 17 };
const PRISM_TILE = { tx: 21, ty: 25 };

/** A stronghold with an Ambush Coil and a Prism Tower added to it. */
function withChainDefenses(seat: PlayerSetup): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(seat.tier, CHAIN_TIER),
    layout: [...seat.layout, at(COIL, COIL_TILE), at(PRISM, PRISM_TILE)],
  };
}

// ---------------------------------------------------------------------------
// The defenses that fight in one of their modes: one burns its Warden's
// stores, and one has a beam that grows
// ---------------------------------------------------------------------------

/** The Aether Repeater: its Warden picks how it fights, and it pays Aether for every shot. */
const REPEATER = (() => {
  const def = GAME_DATA.structures.find(
    (structure) => structure.modes !== undefined && structure.shotCost !== undefined,
  );
  if (def === undefined) {
    throw new Error(
      'The game data has no defense with modes and a cost for each shot. Update the soak scenarios.',
    );
  }
  return def;
})();
const REPEATER_MODES = (REPEATER.modes ?? []).map((mode) => mode.id);

/** A free spot three tiles square south of the Starheart, inside the gate. */
const REPEATER_TILE = { tx: 20, ty: 24 };

/** The Sunlance: its Warden picks a beam that grows on one raider, or one that splits across five. */
const SUNLANCE = (() => {
  const def = GAME_DATA.structures.find(
    (structure) => structure.modes !== undefined && structure.weapon?.focus !== undefined,
  );
  if (def === undefined) {
    throw new Error(
      'The game data has no defense with modes and a beam that grows. Update the soak scenarios.',
    );
  }
  return def;
})();
const SUNLANCE_MODES = (SUNLANCE.modes ?? []).map((mode) => mode.id);

/** A free spot three tiles square north of the Starheart, by the War Hall. */
const SUNLANCE_TILE = { tx: 22, ty: 16 };

/**
 * A stronghold with an Aether Repeater and a Sunlance as well, at the tier
 * that may have them, each in a mode the dice choose.
 */
function withModes(seat: PlayerSetup, dice: Dice): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(seat.tier, tierFor(REPEATER, 1), tierFor(SUNLANCE, 1)),
    layout: [
      ...seat.layout,
      { ...at(REPEATER, REPEATER_TILE), mode: dice.pick(REPEATER_MODES) },
      { ...at(SUNLANCE, SUNLANCE_TILE), mode: dice.pick(SUNLANCE_MODES) },
    ],
  };
}

// ---------------------------------------------------------------------------
// The Invocations of the later tiers
// ---------------------------------------------------------------------------

/** The Invocations a Warden unlocks after Ascension II: zones, quakes and the like. */
const LATER_INVOCATIONS = GAME_DATA.invocations.filter((invocation) => invocation.unlockTier > 2);

/** How many of each a raider is given. More than one, so that two zones can overlap. */
const LATER_STOCK = 2;

/**
 * A raider with every later Invocation ready to cast, at the tier that
 * unlocks the last of them, on top of what it carries already.
 */
function withLaterInvocations(seat: PlayerSetup): PlayerSetup {
  if (LATER_INVOCATIONS.length === 0) {
    throw new Error(
      'The game data has no Invocation after Ascension II. Update the soak scenarios.',
    );
  }
  const carried = seat.invocations ?? [];
  return {
    ...seat,
    tier: Math.max(seat.tier, ...LATER_INVOCATIONS.map((invocation) => invocation.unlockTier)),
    invocations: [
      ...carried,
      ...LATER_INVOCATIONS.filter(
        (invocation) => !carried.some((stock) => stock.invocation === invocation.id),
      ).map((invocation) => ({ invocation: invocation.id, count: LATER_STOCK })),
    ],
  };
}

/** A Paragon for a Warden of a match on the clock, if the game has one. */
const PARAGON = GAME_DATA.paragons[0]?.id ?? null;
/** The speedster, who defends the showcase's stronghold. */
const VESSA = GAME_DATA.paragons.find((def) => def.id === 'vessaKirin')?.id ?? PARAGON;
/** The gravity mage, who raids in the showcase and defends the garrison match's stronghold. */
const ISOLDE = GAME_DATA.paragons.find((def) => def.id === 'isoldeWren')?.id ?? PARAGON;
/** The light guardian, whom the garrison match's raider brings. */
const SOL = GAME_DATA.paragons.find((def) => def.id === 'solMaren')?.id ?? PARAGON;

/** The seat of the quick match that starts with a bare stronghold. */
const BARE = 3;

/** The seat the research match's opening raid is on. */
const RAIDED = 2;

/** How many levels the research match gives everything. */
const LEVELS = 3;

/** A number a quarter larger for each level above the first. Always whole. */
function raised(value: number, level: number): number {
  return value + Math.trunc(value / 4) * (level - 1);
}

/**
 * The game data with levels to research, up to the third, for every unit and
 * Invocation. Levels the game data already has are kept as they are. The ones
 * made up here are a quarter stronger each, cheap, and quick to research, so
 * that a short match gets through several.
 */
function dataWithLevels(): GameData {
  const step = (level: number) => ({
    researchCost: { aether: 40 * (level - 1) },
    researchMs: 4000 * (level - 1),
  });
  return {
    ...GAME_DATA,
    units: GAME_DATA.units.map((unit) => {
      const first = unit.levels[0];
      if (first === undefined) return unit;
      const levels = [...unit.levels];
      for (let level = levels.length + 1; level <= LEVELS; level++) {
        levels.push({
          hp: raised(first.hp, level),
          damage: raised(first.damage, level),
          // A unit that heals does more of that, and no other has the number.
          ...(first.heal === undefined ? {} : { heal: raised(first.heal, level) }),
          cost: first.cost,
          ...step(level),
        });
      }
      return { ...unit, levels };
    }),
    invocations: GAME_DATA.invocations.map((invocation) => {
      const upgrades = [...(invocation.upgrades ?? [])];
      for (let level = upgrades.length + 2; level <= LEVELS; level++) {
        // Times stay as they are: they must fit the simulation's ticks.
        const params: Record<string, number> = {};
        for (const [name, value] of Object.entries(invocation.params)) {
          if (!name.endsWith('Ms')) params[name] = raised(value, level);
        }
        upgrades.push({ params, ...step(level) });
      }
      return { ...invocation, upgrades };
    }),
  };
}

const DATA_WITH_LEVELS = dataWithLevels();

/** What can be researched, and how far, in the research match. */
const SUBJECTS: readonly { readonly id: string; readonly unlockTier: number }[] = [
  ...DATA_WITH_LEVELS.units,
  ...DATA_WITH_LEVELS.invocations,
];

/** Research a Warden already has when the match starts. Often none. */
function researchDone(dice: Dice, tier: number): ResearchLevelView[] {
  const done: ResearchLevelView[] = [];
  for (const subject of SUBJECTS) {
    if (subject.unlockTier > tier || !dice.chance(300)) continue;
    done.push({ subject: subject.id, level: dice.between(2, Math.min(LEVELS, tier)) });
  }
  return done;
}

// ---------------------------------------------------------------------------
// Walls, the units with their own way with them, and siege units
// ---------------------------------------------------------------------------

/** The units whose rule is about walls: they leap them, blink through them or charge them. */
const WALL_UNITS = GAME_DATA.units.filter((unit) =>
  unit.traits.some(
    (trait) =>
      trait.kind === 'leapsWalls' ||
      trait.kind === 'blinksThroughWalls' ||
      trait.kind === 'chargesBlows',
  ),
);
/** The units that fly, to which a wall is nothing at all. */
const AIR_UNITS = GAME_DATA.units.filter((unit) => unit.layer === 'air' && unit.slot === 'army');
/** The siege units, which take a siege slot each and none of the army's capacity. */
const SIEGE_UNITS = GAME_DATA.units.filter((unit) => unit.slot === 'siege');
/** A tier that may have all of them, with room for two squads of each wall unit at least. */
const WALL_UNITS_TIER = Math.max(
  5,
  ...WALL_UNITS.map((unit) => unit.unlockTier),
  ...AIR_UNITS.map((unit) => unit.unlockTier),
  ...SIEGE_UNITS.map((unit) => unit.unlockTier),
);

/** The army capacity of the squad a siege unit carries. Zero for one that carries none. */
function carryRoom(unit: UnitDef): number {
  for (const trait of unit.traits) {
    if (trait.kind === 'carriesSquad') return trait.capacity;
  }
  return 0;
}

/**
 * The game data with siege units that fall quickly: a tenth of their hit
 * points. A Siege Tortoise outlives nearly every raid as short as the soak's
 * (none fell in a hundred), and the squad aboard comes out only where it
 * falls. Everything else is the game's own numbers.
 */
const DATA_WITH_FRAIL_SIEGE: GameData = {
  ...GAME_DATA,
  units: GAME_DATA.units.map((unit) =>
    unit.slot !== 'siege'
      ? unit
      : {
          ...unit,
          levels: unit.levels.map((level) => ({
            ...level,
            hp: Math.max(1, Math.trunc(level.hp / 10)),
          })),
        },
  ),
};

/**
 * As many siege units as a Warden has siege slots. With `aboard`, each one
 * that carries has a squad aboard, which comes out where the siege unit
 * falls. Without, they are empty, so that squads can be sent aboard.
 */
function siegeUnits(
  dice: Dice,
  tier: number,
  aboard: boolean,
): { readonly squads: SquadStockView[]; readonly carried: SquadStockView[] } {
  const squads: SquadStockView[] = [];
  const carried: SquadStockView[] = [];
  let slots = GAME_DATA.rules.raid.siegeSlots;
  for (const unit of SIEGE_UNITS) {
    if (slots === 0) break;
    slots -= 1;
    squads.push({ unitType: unit.id, count: 1 });
    const room = carryRoom(unit);
    const fits = GAME_DATA.units.filter(
      (other) => other.slot === 'army' && other.capacity <= room && other.unlockTier <= tier,
    );
    const squad = aboard ? fits[dice.below(fits.length)] : undefined;
    if (squad === undefined) continue;
    const listed = carried.findIndex((stock) => stock.unitType === squad.id);
    if (listed === -1) carried.push({ unitType: squad.id, count: 1 });
    else carried[listed] = { unitType: squad.id, count: (carried[listed]?.count ?? 0) + 1 };
  }
  return { squads, carried };
}

/**
 * The rows and columns of a ring of walls with the whole of the Proving
 * ground's stronghold inside it, and open ground between the two. Its south
 * side is the row that stronghold's own short wall stands on.
 */
const RING = { west: 12, east: 29, north: 11, south: 28 };

/**
 * A stronghold with a ring of walls all round it, and an army with two or
 * three squads of every unit that has its own way with walls, and one or two
 * of every unit that flies, as far as the army's capacity goes. They come
 * first: the squads the seat had make room for them where the tier has not
 * enough, so a heavy unit such as the Skywhale takes the place of squads and
 * is not added on top. Whatever lands outside the ring has to get past it:
 * most units break it, and these do not.
 * The ring runs along the short wall the Proving ground's stronghold has
 * already, and leaves those pieces as they are.
 *
 * The Warden has their siege units too: with a squad aboard each if `aboard`,
 * and empty otherwise. A siege unit walks through the ring, and lets its
 * squad out where it falls.
 */
function withWallsAndSiege(seat: PlayerSetup, dice: Dice, aboard: boolean): PlayerSetup {
  const wall = GAME_DATA.structures.find(
    (def) => def.category === 'wall' && def.passableByOwner !== true,
  );
  if (wall === undefined) {
    throw new Error('The game data has no wall. Update the soak scenarios.');
  }
  const taken = new Set(seat.layout.map((piece) => `${piece.tile.tx},${piece.tile.ty}`));
  const ring: StructureSetup[] = [];
  const add = (tx: number, ty: number): void => {
    if (!taken.has(`${tx},${ty}`)) ring.push(at(wall, { tx, ty }));
  };
  for (let tx = RING.west; tx <= RING.east; tx++) {
    add(tx, RING.north);
    add(tx, RING.south);
  }
  for (let ty = RING.north + 1; ty < RING.south; ty++) {
    add(RING.west, ty);
    add(RING.east, ty);
  }
  const tier = Math.max(seat.tier, WALL_UNITS_TIER);
  // Two squads of every wall unit and one of every flyer always go along.
  // The dice add one more of each for as long as the tier has room for it.
  const capacity = GAME_DATA.ascension.find((entry) => entry.tier === tier)?.armyCapacity ?? 0;
  let always = 0;
  for (const unit of WALL_UNITS) always += 2 * unit.capacity;
  for (const unit of AIR_UNITS) always += unit.capacity;
  // Nothing of this depends on the dice: units that have outgrown the tier
  // between them stop every setup, and not only a few of them.
  if (always > capacity) {
    throw new Error(
      'The army of the match with two raids is over its capacity. Update the soak scenarios.',
    );
  }
  // What the dice left this seat of the Proving ground's army gives up squads
  // until it fits beside them.
  const own = fitted(seat.squads, capacity - always);
  let room = capacity - always - armyCapacityOf(own);
  const oneMore = (unit: UnitDef): number => {
    if (dice.below(2) === 0 || unit.capacity > room) return 0;
    room -= unit.capacity;
    return 1;
  };
  const wallUnits = WALL_UNITS.map((unit) => ({ unitType: unit.id, count: 2 + oneMore(unit) }));
  const airUnits = AIR_UNITS.map((unit) => ({ unitType: unit.id, count: 1 + oneMore(unit) }));
  const siege = siegeUnits(dice, tier, aboard);
  return {
    ...seat,
    tier,
    layout: [...seat.layout, ...ring],
    squads: [...own, ...wallUnits, ...airUnits, ...siege.squads],
    carried: siege.carried,
  };
}

// ---------------------------------------------------------------------------
// Traps, and the units no Launch Plate throws
// ---------------------------------------------------------------------------

/**
 * The traps of one kind that only troops on one layer set off: those on foot,
 * or those that fly, from the earliest tier to the latest. The order of the
 * game data must not decide which trap is which. The match's Snapmines and
 * Launch Plates are for troops on foot, and a trap for flyers would lie under
 * them for the whole match.
 */
function trapsThat(
  kind: 'blast' | 'launch' | 'vortex' | 'phantoms',
  under: 'ground' | 'air',
): readonly StructureDef[] {
  const defs = GAME_DATA.structures
    .filter((structure) => structure.trap?.effect.kind === kind && structure.trap.hits === under)
    .sort((a, b) => a.unlockTier - b.unlockTier);
  if (defs.length === 0) {
    const does =
      kind === 'blast'
        ? 'blasts'
        : kind === 'launch'
          ? 'throws what stands on it'
          : kind === 'vortex'
            ? 'holds and draws in'
            : 'releases phantoms';
    const whom = under === 'ground' ? 'troops on foot' : 'flyers';
    throw new Error(
      `The game data has no trap for ${whom} that ${does}. Update the soak scenarios.`,
    );
  }
  return defs;
}

/** The first trap of a kind: the one of the earliest tier. */
function trapThat(
  kind: 'blast' | 'launch' | 'vortex' | 'phantoms',
  under: 'ground' | 'air',
): StructureDef {
  return trapsThat(kind, under)[0]!;
}

/** The Snapmine: it blasts whoever is near when it goes off. */
const MINE = trapThat('blast', 'ground');
/** The Launch Plate: it throws whoever stands on it the way it faces. */
const PLATE = trapThat('launch', 'ground');
/** The Skyburst Mine: it blasts the flyers over it, and nothing on foot sets it off. */
const SKY_MINE = trapThat('blast', 'air');
/** The Great Charge: a blast for troops on foot of a later tier than the Snapmine's. */
const CHARGE = (() => {
  const later = trapsThat('blast', 'ground').filter((def) => def.unlockTier > MINE.unlockTier);
  const def = later[later.length - 1];
  if (def === undefined) {
    throw new Error(
      'The game data has no blast for troops on foot after the first. Update the soak scenarios.',
    );
  }
  return def;
})();
/** The Whirlwind Snare: its vortex holds the raiders near it and draws them in. */
const SNARE = trapThat('vortex', 'ground');
/** The Phantom Cage: it lets out phantoms that fight the raiders near it until they fade. */
const CAGE = trapThat('phantoms', 'ground');

/**
 * Where the mines go in the Proving ground's stronghold with the three
 * buildings of a match start added and the Quarry taken away: on the tiles
 * most squads cross. That is beside the buildings raiders reach first, and
 * at a corner of the Starheart, where every raid ends up.
 *
 * These tiles and the plates' below were chosen by counting, over 72 raids,
 * how many raiders walked over each tile. If the stronghold or the way units
 * find their path changes much, count again: `docs/testing.md` says how.
 */
const MINES: readonly StructureSetup[] = [
  at(MINE, { tx: 8, ty: 23 }),
  at(MINE, { tx: 22, ty: 12 }),
  at(MINE, { tx: 26, ty: 9 }),
  at(MINE, { tx: 28, ty: 19 }),
  at(MINE, { tx: 24, ty: 24 }),
  at(MINE, { tx: 16, ty: 28 }),
];

/**
 * Plates at the edge of the build area, on the ways squads take in from where
 * they land. Each faces out, and is near enough to the rim to throw a light
 * unit past it: that unit falls and is out of the raid.
 */
const PLATES_BY_THE_RIM: readonly StructureSetup[] = [
  { ...at(PLATE, { tx: 6, ty: 23 }), facing: 2 },
  { ...at(PLATE, { tx: 35, ty: 13 }), facing: 0 },
  { ...at(PLATE, { tx: 24, ty: 6 }), facing: 3 },
  { ...at(PLATE, { tx: 17, ty: 36 }), facing: 1 },
];

/**
 * Plates in the gaps between buildings, where raiders walk from one building
 * to the next. A Colossus crosses these tiles more than any others, with the
 * Stormpiercer standing: it goes for whatever is nearest, so a building that
 * is added moves the ways it takes, and the count has to be made again.
 */
const PLATES_IN_THE_GAPS: readonly StructureSetup[] = [
  { ...at(PLATE, { tx: 13, ty: 15 }), facing: 2 },
  { ...at(PLATE, { tx: 25, ty: 25 }), facing: 2 },
  { ...at(PLATE, { tx: 29, ty: 27 }), facing: 0 },
  { ...at(PLATE, { tx: 29, ty: 15 }), facing: 0 },
];

/** The defense that shoots at flyers and at nothing else: the Stormpiercer. */
function defenseAgainstFlyers(): StructureDef {
  const def = GAME_DATA.structures.find((structure) => structure.weapon?.hits === 'air');
  if (def === undefined) {
    throw new Error(
      'The game data has no defense that shoots only at flyers. Update the soak scenarios.',
    );
  }
  return def;
}

const PIERCER = defenseAgainstFlyers();
/** It stands on the ground the Quarry is taken from. */
const PIERCER_TILE = { tx: 26, ty: 24 };

/**
 * Skyburst Mines beside the three defenses, because a flyer that drops things
 * has to hang right over the defense it goes for. Each is on the tile beside
 * its defense that flyers came near in the most raids: north-east of the
 * Watchspire, east of the Bolt Turret and south-east of the Stormpiercer.
 *
 * Chosen by counting, over 72 raids with no Skyburst Mine laid, in how many a
 * flyer's middle came as near to each tile's middle as sets the mine off.
 * These three: 22, 22 and 18 raids. If the defenses move, count again.
 */
const SKY_MINES: readonly StructureSetup[] = [
  at(SKY_MINE, { tx: 28, ty: 16 }),
  at(SKY_MINE, { tx: 18, ty: 26 }),
  at(SKY_MINE, { tx: 28, ty: 26 }),
];

/**
 * A stronghold with a Stormpiercer and the Skyburst Mines as well, at a tier
 * that may have them. They are built last, so they are the last to be
 * re-armed, after every trap for troops on foot.
 */
function withSkyDefenses(seat: PlayerSetup): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(
      seat.tier,
      PIERCER.unlockTier,
      SKY_MINE.unlockTier,
      tierFor(PIERCER, 1),
      tierFor(SKY_MINE, SKY_MINES.length),
    ),
    layout: [...seat.layout, at(PIERCER, PIERCER_TILE), ...SKY_MINES],
  };
}

/** The Star Orrery: it sleeps until a mass of raiders stands on its island. */
const ORRERY = (() => {
  const def = GAME_DATA.structures.find((structure) => structure.massWatch !== undefined);
  if (def === undefined) {
    throw new Error(
      'The game data has no defense that watches for a mass landing. Update the soak scenarios.',
    );
  }
  return def;
})();

/** A free spot three tiles square east of the Starheart, between the plates. */
const ORRERY_TILE = { tx: 31, ty: 20 };

/**
 * A stronghold with a Star Orrery as well, at the tier that may have one. The
 * Colossi that raid it are worth enough between two of them to wake it.
 */
function withMassWatch(seat: PlayerSetup): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(seat.tier, tierFor(ORRERY, 1)),
    layout: [...seat.layout, at(ORRERY, ORRERY_TILE)],
  };
}

/**
 * The flyer that goes for the defenses, the smallest there is: the Thunder
 * Manta. A Stormpiercer shoots at it, and a Skyburst Mine beside a defense
 * goes off under it.
 */
const BOMBER = AIR_UNITS.filter((unit) => unit.seeks === 'defenses').sort(
  (a, b) => a.capacity - b.capacity || (a.id < b.id ? -1 : 1),
)[0];
/**
 * How many squads of it go along with the second raider. With one, three
 * raids in five set off no Skyburst Mine. With three, one raid in three. Not
 * more: each takes a landing that a Colossus would have had.
 */
const BOMBER_SQUADS = 3;
const BOMBER_ROOM = BOMBER_SQUADS * (BOMBER?.capacity ?? 0);

/** An army with the bombers as well. `withUnthrown` has kept room for them. */
function withBombers(seat: PlayerSetup): PlayerSetup {
  if (BOMBER === undefined) {
    throw new Error(
      'The game data has no flyer that goes for the defenses. Update the soak scenarios.',
    );
  }
  return {
    ...seat,
    tier: Math.max(seat.tier, BOMBER.unlockTier),
    squads: [...seat.squads, { unitType: BOMBER.id, count: BOMBER_SQUADS }],
  };
}

/** The structures that produce Skystone. */
const QUARRIES = new Set(
  GAME_DATA.structures.filter((def) => def.produces === 'skystone').map((def) => def.id),
);

/**
 * Where the Whirlwind Snares and the Great Charges go in the first raided
 * stronghold of the match with traps: on the free tiles most raiders there
 * cross. A snare is at (16, 27), on the way in from the south-west, and at
 * (19, 11), north of the buildings. The charges are where a squad walks from
 * one building to the next.
 *
 * Chosen by counting, over 72 raids with neither laid, in how many a raider on
 * foot came as near to each tile's middle as sets a trap off: 28 and 23 raids
 * for the snares' tiles, 23 and 20 for the charges'. If the stronghold changes,
 * count again.
 */
const SNARES: readonly StructureSetup[] = [
  at(SNARE, { tx: 16, ty: 27 }),
  at(SNARE, { tx: 19, ty: 11 }),
];
const CHARGES: readonly StructureSetup[] = [
  at(CHARGE, { tx: 30, ty: 14 }),
  at(CHARGE, { tx: 8, ty: 22 }),
];
/**
 * The Phantom Cages go on two of the free tiles that raiders on foot come near
 * most often, away from the other traps: (18, 8) on the way in from the north
 * and (33, 20) on the way in from the east. Counted with every other trap laid,
 * over 72 raids: 20 and 18 raids.
 */
const CAGES: readonly StructureSetup[] = [
  at(CAGE, { tx: 18, ty: 8 }),
  at(CAGE, { tx: 33, ty: 20 }),
];

/** A stronghold with the snares, the charges and the cages as well, at a tier that may have them. */
function withLaterTraps(seat: PlayerSetup): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(
      seat.tier,
      tierFor(SNARE, SNARES.length),
      tierFor(CHARGE, CHARGES.length),
      tierFor(CAGE, CAGES.length),
    ),
    layout: [...seat.layout, ...SNARES, ...CHARGES, ...CAGES],
  };
}

/**
 * A stronghold with these plates and the mines, at the lowest tier that may
 * have that many, and with no Quarry and little Skystone. In a match on the
 * clock a trap costs Skystone to re-arm, so this Warden re-arms some of them
 * and not the rest. The plates are built first, because traps are re-armed
 * in the order they were built and a plate costs more than a mine: a Warden
 * who cannot pay for a plate passes it over and re-arms a mine after it.
 */
function withTraps(seat: PlayerSetup, dice: Dice, plates: readonly StructureSetup[]): PlayerSetup {
  return {
    ...seat,
    tier: Math.max(seat.tier, tierFor(MINE, MINES.length), tierFor(PLATE, plates.length)),
    layout: [...seat.layout.filter((piece) => !QUARRIES.has(piece.type)), ...plates, ...MINES],
    resources: { ...seat.resources, skystone: 10 * dice.below(8) },
  };
}

/** The units a Launch Plate does not throw. The Colossus is the first. */
const UNTHROWN = GAME_DATA.units.filter(
  (unit) => unit.slot === 'army' && unit.traits.some((trait) => trait.kind === 'immuneToLaunch'),
);

/**
 * An army with the units a Launch Plate does not throw: two squads of each
 * at least, or one where `beside`. The dice add one more of each for as long
 * as the tier has room.
 *
 * With `beside` the squads the seat had come too, and give up as many as it
 * takes to fit. A plate throws those. Without, the army is these units
 * alone: beside faster squads a plate has always gone off by the time one of
 * them reaches it, and alone they are the first to step on it.
 *
 * `spare` is army capacity left free, for squads the match adds afterwards.
 */
function withUnthrown(seat: PlayerSetup, dice: Dice, beside: boolean, spare = 0): PlayerSetup {
  if (UNTHROWN.length === 0) {
    throw new Error(
      'The game data has no unit that a Launch Plate does not throw. Update the soak scenarios.',
    );
  }
  const tier = Math.max(seat.tier, ...UNTHROWN.map((unit) => unit.unlockTier));
  const capacity = GAME_DATA.ascension.find((entry) => entry.tier === tier)?.armyCapacity ?? 0;
  const sure = beside ? 1 : 2;
  let always = spare;
  for (const unit of UNTHROWN) always += sure * unit.capacity;
  // Nothing of this depends on the dice: units that have outgrown the tier
  // between them stop every setup, and not only a few of them.
  if (always > capacity) {
    throw new Error(
      'An army of the match with traps is over its capacity. Update the soak scenarios.',
    );
  }
  const own = beside ? fitted(seat.squads, capacity - always) : [];
  let room = capacity - always - armyCapacityOf(own);
  const unthrown = UNTHROWN.map((unit) => {
    const more = dice.below(2) === 1 && unit.capacity <= room ? 1 : 0;
    room -= more * unit.capacity;
    return { unitType: unit.id, count: sure + more };
  });
  return { ...seat, tier, squads: [...own, ...unthrown] };
}

/**
 * The game data with a short assault: 40 seconds, where the game's is two
 * minutes. Every raid of the match is then over with time to spare, and a
 * trap is re-armed only once the raid on its Warden is over. Everything else
 * is the game's own numbers.
 */
const DATA_WITH_SHORT_RAIDS: GameData = {
  ...GAME_DATA,
  rules: { ...GAME_DATA.rules, raid: { ...GAME_DATA.rules.raid, assaultMs: 40_000 } },
};

// ---------------------------------------------------------------------------
// The matches
// ---------------------------------------------------------------------------

export const SCENARIOS: readonly Scenario[] = [
  {
    // The raid the game's placeholder scene shows.
    name: 'provingGround',
    ticks: 700,
    setup: (seed) => createDemoSetup(seed),
  },
  {
    // The same raid with everything it leaves out: a Paragon on each side,
    // Invocations ready to cast, and the Aether for the Warden powers.
    name: 'showcase',
    ticks: 900,
    // Its raider brings Isolde Wren in place of Orrin Vale, so that her well
    // draws the island's shots in, and her Hurl throws the wreckage of what
    // the raid breaks. She is landed early and uses her powers often, so that
    // she spends them on the raid. Vessa Kirin defends, a tier higher than
    // the showcase's defender, so that her Tempest Run is open to her: she
    // dashes through the raiders and leaps among them. Orrin Vale plays in
    // the matches on the clock.
    lean: { landParagon: 240, useParagonPower: 240 },
    setup: (seed) => {
      const showcase = createShowcaseSetup(seed);
      const raider = showcase.players[0];
      const defender = showcase.players[1];
      if (raider === undefined || defender === undefined) {
        throw new Error('The showcase setup has changed shape. Update the soak scenarios.');
      }
      const vessa = { ...defender, tier: 3, paragon: VESSA };
      return { ...showcase, players: [{ ...raider, paragon: ISOLDE }, vessa] };
    },
  },
  {
    // Two raids at once on two islands, with the defenders free to raid back.
    // Every stronghold has a ring of walls round it, and every army has
    // Tuskrams to charge the walls, Vaulters to leap them, Phasewalkers to
    // blink through them, Thunder Mantas to fly over them and Mendwings to
    // heal whoever has to break them. Every Warden has a Siege Tortoise as
    // well. The two who raid have a squad aboard, which comes out where the
    // Tortoise falls: the match makes siege units frail, so that one does
    // fall. The two at home send squads aboard theirs. The match leans hard
    // towards that command, because only a second squad sent to a Tortoise
    // finds it full.
    name: 'twoRaids',
    ticks: 900,
    data: DATA_WITH_FRAIL_SIEGE,
    lean: { loadSquad: 48 },
    setup: (seed, dice) => ({
      ...createDemoSetup(seed),
      // Seats 0 and 2 raid from the start.
      players: fourSeats(seed, dice).map((seat, i) => withWallsAndSiege(seat, dice, i % 2 === 0)),
      openingRaids: [
        { attacker: 0, defender: 1 },
        { attacker: 2, defender: 3 },
      ],
    }),
  },
  {
    // A quick match on the clock: the truce, then Open war, with raids the
    // commands start themselves. Three Wardens start with a Muster Field, a
    // Sky Dock and a Paragon Sanctum, as every Warden of a real match does.
    // The last has none of them, so that what the game refuses without them
    // is reached too. One Paragon lives at a Sanctum, and one has none to
    // come back to.
    name: 'quickMatch',
    // The truce, then a minute of open war.
    ticks: ticksFromMs(GAME_DATA.rules.match.quick.foundingMs) + 1200,
    setup: (seed, dice) => ({
      ...createDemoSetup(seed),
      mode: 'freeForAll',
      length: 'quick',
      players: fourSeats(seed, dice).map((seat, i): PlayerSetup => {
        const started = i === BARE ? seat : withMatchStart(seat);
        // Two Wardens have a War Hall of their tier. The other two have one of
        // level 1, which trains the troops of tier I alone.
        const stronghold = i < 2 ? withHallAtTier(started) : started;
        return { ...stronghold, paragon: i === 1 || i === BARE ? PARAGON : null };
      }),
      openingRaids: [],
    }),
  },
  {
    // The showcase raid on a stronghold with a Garrison Hall, whose squads
    // come out to meet the raiders, and with the defenses whose weapon strikes
    // an area of its own: two Gale Horns, which blow raiders back from the
    // defenses they face, a Shard Scatterer, and a Repulsor Pylon, whose wave
    // throws raiders on foot outward. And with the two whose weapon is a
    // chain: an Ambush Coil, which lies hidden until a raider comes close, and
    // a Prism Tower. Its raider brings Sol Maren in place of Orrin Vale, and
    // Isolde Wren defends. Played with the game's own numbers.
    name: 'garrison',
    ticks: 900,
    // Its raider carries every later Invocation, and casts more often than most.
    // It lands its Paragon early and uses her powers often, so that she spends
    // them on the raid and not at home, where nothing is in their way. The
    // Paragon at home uses hers as often.
    lean: { castInvocation: 240, landParagon: 240, useParagonPower: 240 },
    // Half her walls are raised round a unit, where the shots are: a wall at
    // a spot anywhere on the island is brought back to the edge of her reach,
    // and seldom stands where a shot goes by. A Gust is blown where a shot
    // comes down, so that it bends the shots flying there.
    aimAtUnits: true,
    setup: (seed, dice) => {
      const showcase = createShowcaseSetup(seed);
      const raider = showcase.players[0];
      const defender = showcase.players[1];
      if (raider === undefined || defender === undefined) {
        throw new Error('The showcase setup has changed shape. Update the soak scenarios.');
      }
      const stronghold = withChainDefenses(
        withAreaDefenses(withHallAndSpire(defender, dice, HALL_ROOM)),
      );
      // Its raider brings Sol Maren, so that her wall stops the shots of the
      // many defenses here, her Radiance heals the raid, and her Dawnbreak
      // dazzles the defenses round her. Isolde Wren defends, so that her well
      // draws the raiders and their shots in among the defenses, her Hurl
      // throws the wreckage of what they break, and her Skyfall comes down on
      // them.
      const sol = { ...withLaterInvocations(raider), paragon: SOL };
      return { ...showcase, players: [sol, { ...stronghold, paragon: ISOLDE }] };
    },
  },
  {
    // Two teams of two on the clock, every stronghold with a Garrison Hall,
    // a Research Spire and the three buildings a match starts with, and one
    // raid open from the start, which two partners share. Wardens research,
    // send squads to their own hall and their partner's, and raid with what
    // they have researched. The raided team has an Aether Repeater and a
    // Sunlance in each stronghold, which its Wardens switch from one mode to
    // the other. The raided Warden's Repeater burns their Aether as it
    // fires, and may run dry. The game data has no second level of anything
    // yet, so this match brings its own.
    name: 'research',
    // The truce, then a minute of open war.
    ticks: ticksFromMs(GAME_DATA.rules.match.quick.foundingMs) + 1200,
    data: DATA_WITH_LEVELS,
    // Retreats are less rare here: a Warden who sounds one leaves the partner
    // to raid on alone.
    lean: { startResearch: 40, garrisonSquad: 48, startRaid: 36, retreat: 4 },
    setup: (seed, dice) => {
      const players = fourSeats(seed, dice).map((seat, i): PlayerSetup => {
        // Nothing goes into a hall under raid, so the raided one starts as
        // full as the dice make it. The others start half empty at least, so
        // that squads can be sent in.
        const room = i === RAIDED ? HALL_ROOM : Math.trunc(HALL_ROOM / 2);
        const started = withHallAtTier(withMatchStart(withHallAndSpire(seat, dice, room)));
        // The raided team's two strongholds have an Aether Repeater and a
        // Sunlance. The raiders stay at the tier below them, topped up to full
        // capacity so a partner can still reach the 70% joint-raid cap.
        const stronghold = i < RAIDED ? started : withModes(started, dice);
        const tierCap =
          GAME_DATA.ascension.find((entry) => entry.tier === stronghold.tier)?.armyCapacity ?? 0;
        const kindling = GAME_DATA.units.find((unit) => unit.id === 'kindling');
        let squads = stronghold.squads;
        if (i < RAIDED && kindling !== undefined) {
          const extra = Math.floor((tierCap - armyCapacityOf(squads)) / kindling.capacity);
          if (extra > 0) {
            const hasKindling = squads.some((s) => s.unitType === kindling.id);
            squads = hasKindling
              ? squads.map((s) =>
                  s.unitType === kindling.id ? { ...s, count: s.count + extra } : s,
                )
              : [...squads, { unitType: kindling.id, count: extra }];
          }
        }
        return {
          ...stronghold,
          squads,
          team: i < 2 ? 0 : 1,
          // The raider's Paragon and the raided Warden's: both can fall in
          // the opening raid, early enough to come back at their Sanctums.
          paragon: i === 0 || i === RAIDED ? PARAGON : null,
          // The raided Warden's Repeater burns what Aether they have, and
          // they have less than the rest: enough for some raids and not all.
          resources: {
            ...seat.resources,
            aether: (i === RAIDED ? 100 : 400) + 100 * dice.below(4),
          },
          research: researchDone(dice, stronghold.tier),
        };
      });
      return {
        ...createDemoSetup(seed),
        mode: 'teams',
        length: 'quick',
        players,
        // Partners on the same raid from the start: each lands half their
        // army, and either may leave the other to it.
        openingRaids: [
          { attacker: 0, defender: RAIDED },
          { attacker: 1, defender: RAIDED },
        ],
      };
    },
  },
  {
    // Two raids at once on two strongholds that have Snapmines and Launch
    // Plates, in a match on the clock. The first raider has the showcase
    // army with a Colossus beside it, and the plates there are by the rim:
    // they throw the light squads off the island. That stronghold has
    // Whirlwind Snares, Great Charges and Phantom Cages as well. The second
    // has nothing on foot but Colossi, which no plate throws, and the plates
    // there are where a Colossus walks. Thunder Mantas fly over them, and that
    // stronghold has what is only for flyers: a Stormpiercer, and Skyburst
    // Mines beside its defenses. It has a Star Orrery as well, which two
    // Colossi wake. Each raided Warden has little Skystone and
    // a trap costs some to re-arm, so once the raid is over some traps are
    // armed again and some are not. The match makes raids short, so that
    // each one is over in time for that.
    name: 'traps',
    ticks: 1200,
    data: DATA_WITH_SHORT_RAIDS,
    lean: { rearmTraps: 60 },
    setup: (seed, dice) => {
      const showcase = createShowcaseSetup(seed);
      const raider = showcase.players[0];
      const defender = showcase.players[1];
      if (raider === undefined || defender === undefined) {
        throw new Error('The showcase setup has changed shape. Update the soak scenarios.');
      }
      const seats: readonly PlayerSetup[] = [
        withUnthrown(raider, dice, true),
        withLaterTraps(withTraps(defender, dice, PLATES_BY_THE_RIM)),
        // No Paragon here: it would reach a plate before a Colossus does.
        // The Thunder Mantas fly, so no plate goes off under them.
        withBombers({ ...withUnthrown(raider, dice, false, BOMBER_ROOM), paragon: null }),
        withMassWatch(withSkyDefenses(withTraps(defender, dice, PLATES_IN_THE_GAPS))),
      ];
      return {
        ...showcase,
        mode: 'freeForAll',
        length: 'quick',
        players: seats.map((seat, team) => ({ ...withHallAtTier(withMatchStart(seat)), team })),
        openingRaids: [
          { attacker: 0, defender: 1 },
          { attacker: 2, defender: 3 },
        ],
      };
    },
  },
];

/**
 * The scenarios in the order the seeds take them, by their place in the list
 * above. To add a match, give it a place another match has two of, or every
 * seed plays a different match from then on and every count in the soak's
 * test has to be measured again.
 */
const ROTA: readonly number[] = [0, 1, 4, 2, 6, 3, 5];

/**
 * Which scenario a raid plays. It goes by the seed alone, so a failed raid can
 * be played again on its own from nothing but its seed.
 */
export function scenarioFor(seed: number): Scenario {
  const scenario = SCENARIOS[ROTA[seed % ROTA.length] ?? 0];
  if (scenario === undefined) throw new Error('The soak has no scenario for this raid.');
  return scenario;
}
