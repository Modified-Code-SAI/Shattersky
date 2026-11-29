/**
 * Advice: the guide's hints on the choices that win raids. Which troops suit
 * a rival's island, which to land first, and a mix of troops over one kind.
 * The guide shows one hint at a time, under what to do now.
 *
 * Everything here is worked out from the game data, so a new defense or troop
 * is taken into account with no list to keep: a defense by what its weapon
 * hits, how hard it pushes and whether its shots burst, and a troop by its
 * layer, its traits and what it seeks.
 *
 * Fair play: of a rival's island it reads only what a raider is shown, the
 * defenses and walls in plain sight. Never a hidden trap, a sleeping Ambush
 * Coil or the rival's army.
 */
import type { AttackDef, DataIndex, GameData, UnitDef } from '@shattersky/data';
import type { PlayerView, WorldView } from '@shattersky/protocol';
import { weaponOf } from '../game/modes.ts';
import { SIGN_MEANINGS, signOf } from './signs.ts';

/** What a raider sees of a rival's island. */
export interface IslandLook {
  /** Defenses in sight whose weapons hit only the ground. */
  readonly groundOnly: number;
  /** Defenses in sight that can shoot flyers: the ones for flyers alone and the ones for both. */
  readonly antiAir: number;
  /** Of those, the ones that shoot nothing but flyers. */
  readonly airOnly: number;
  /** Pieces of wall and gates in sight. */
  readonly walls: number;
  /** The names of the defenses in sight that throw raiders back hard, each once. */
  readonly pushers: readonly string[];
  /** The names of the defenses in sight that hit a whole group at once, each once. */
  readonly bursts: readonly string[];
}

/** One hint of the guide's. */
export interface Advice {
  /** A sentence or two, in plain words. */
  readonly text: string;
  /** The troop it names, by its id. The Army list and the raid deck mark its card. */
  readonly unit?: string;
}

/** A push this hard or harder throws a light troop far: the Gale Horn and the Repulsor Pylon. */
const HARD_PUSH = 300_000;
/** A burst this wide or wider catches most of a squad. */
const WIDE_BURST = 1000;
/** So many pieces of wall, or more, make an island walled in. */
const WALLED = 10;
/** A squad of so many troops, or more, is a crowd that one burst can catch. */
const CROWD = 4;

/** A defense's weapon hits a whole group at once: a wide burst, a breath, a pulse, lightning that jumps. */
function burstsOn(weapon: AttackDef | undefined): boolean {
  if (weapon === undefined) return false;
  const kind = weapon.delivery.kind;
  return (
    (weapon.splashRadiusMilli ?? 0) >= WIDE_BURST ||
    kind === 'cone' ||
    kind === 'pulse' ||
    kind === 'chain'
  );
}

/** What a raider is shown of the island of a seat: what stands there, not hidden. */
export function islandLook(world: WorldView, data: DataIndex, seat: number): IslandLook {
  let groundOnly = 0;
  let antiAir = 0;
  let airOnly = 0;
  let walls = 0;
  const pushers: string[] = [];
  const bursts: string[] = [];
  for (const structure of world.structures) {
    if (structure.owner !== seat || structure.hidden || structure.state === 'destroyed') continue;
    const def = data.structure(structure.type);
    if (def === undefined) continue;
    if (def.category === 'wall') walls += 1;
    // A defense with modes fights the way its Warden set it, which is in plain sight too.
    const weapon = weaponOf(def, structure.mode);
    if (def.category !== 'defense' || weapon === undefined) continue;
    const hits = weapon.hits;
    if (hits === 'ground') groundOnly += 1;
    else antiAir += 1;
    if (hits === 'air') airOnly += 1;
    if ((weapon.knockback ?? 0) >= HARD_PUSH && !pushers.includes(def.name)) {
      pushers.push(def.name);
    }
    if (burstsOn(weapon) && !bursts.includes(def.name)) bursts.push(def.name);
  }
  return { groundOnly, antiAir, airOnly, walls, pushers, bursts };
}

// ---------------------------------------------------------------------------
// What kinds of troop do
// ---------------------------------------------------------------------------

/** A troop that flies and fights. */
export function flies(unit: UnitDef): boolean {
  return unit.layer === 'air' && unit.attack !== undefined;
}

/** A troop that fights on the ground, in the army. */
function onFoot(unit: UnitDef): boolean {
  return unit.layer === 'ground' && unit.attack !== undefined && unit.slot === 'army';
}

/** A troop that a hard push hardly moves. */
function standsFirm(unit: UnitDef): boolean {
  return unit.traits.some(
    (trait) => trait.kind === 'knockbackResist' || trait.kind === 'immuneToLaunch',
  );
}

/** What a troop does about walls, in a verb: "breaks", "jumps over", "slips through". */
function wallWay(unit: UnitDef): string | null {
  if (unit.layer !== 'ground') return null;
  const has = (kind: UnitDef['traits'][number]['kind']) =>
    unit.traits.some((trait) => trait.kind === kind);
  if (unit.seeks === 'walls' || has('walksThroughWalls')) return 'breaks';
  if (has('leapsWalls')) return 'jumps over';
  if (has('blinksThroughWalls')) return 'slips through';
  return null;
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** A count in words, as far as nine: "three". */
export function inWords(count: number): string {
  return NUMBERS[count] ?? String(count);
}

/** First letter up: "Brindle's", "The Gale Horn". */
function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// Which troops suit an island
// ---------------------------------------------------------------------------

/**
 * Whether the hint is for the training at home, about which troops to make
 * for a raid there, or for the raid itself, about which squads to land first.
 */
export type AdviceFor = 'train' | 'land';

/**
 * The one hint that matters most against an island, for the troops the player
 * has: the ones they could train, or the squads aboard on a raid. `who` is the
 * rival's name, used when the hint is for training. Null when nothing stands
 * out, or the player has no troop that would help.
 */
export function counterAdvice(
  look: IslandLook,
  troops: readonly UnitDef[],
  mode: AdviceFor,
  who: string,
): Advice | null {
  const island = mode === 'train' ? `${who}'s island` : 'here';
  const flyer = troops.find(flies);
  const ground = troops.find(onFoot);

  // Flyers go free where little or nothing can shoot them.
  const openSky = look.antiAir === 0;
  const lowSky = look.groundOnly >= 3 && look.groundOnly >= 2 * look.antiAir;
  if (flyer !== undefined && look.groundOnly > 0 && (openSky || lowSky)) {
    const sky = openSky
      ? `No defense ${mode === 'train' ? `on ${island}` : island} can shoot flyers`
      : `Most defenses ${mode === 'train' ? `on ${island}` : island} only shoot at the ground`;
    return {
      text:
        mode === 'train'
          ? `${sky}. Train the ${flyer.name}: it flies, so ${openSky ? 'nothing there can hit it' : 'few can hit it'}.`
          : `${sky}. Land your ${flyer.name} first: ${openSky ? 'nothing will shoot back at it' : 'few can shoot back at it'}.`,
      unit: flyer.id,
    };
  }

  // Too many guns for flyers: ground troops do better.
  if (
    flyer !== undefined &&
    ground !== undefined &&
    look.airOnly > 0 &&
    look.antiAir >= 2 &&
    look.antiAir > look.groundOnly
  ) {
    const many = inWords(look.antiAir);
    return {
      text:
        mode === 'train'
          ? `${capital(island)} has ${many} defenses that shoot flyers. Train ground troops such as the ${ground.name} for a raid there.`
          : `${capital(many)} defenses here shoot flyers. Land your ground troops first, and your flyers once those defenses fall.`,
      unit: ground.id,
    };
  }

  // Walls ring the buildings.
  if (look.walls >= WALLED) {
    const way = troops.find((unit) => wallWay(unit) !== null);
    const verb = way === undefined ? null : wallWay(way);
    if (way !== undefined && verb !== null) {
      const walled =
        mode === 'train'
          ? `Walls ring the buildings on ${island}`
          : 'Walls ring the buildings here';
      return {
        text:
          mode === 'train'
            ? `${walled}. Train the ${way.name}: it ${verb} walls.`
            : verb === 'breaks'
              ? `${walled}. Land your ${way.name} by a wall first: it breaks a way in for the rest.`
              : `${walled}. Your ${way.name} ${verb} them, so land it close to the walls.`,
        unit: way.id,
      };
    }
    if (flyer !== undefined) {
      return {
        text:
          mode === 'train'
            ? `Walls ring the buildings on ${island}, and flyers pass over walls. Train the ${flyer.name}.`
            : `Walls ring the buildings here, but your ${flyer.name} flies over them.`,
        unit: flyer.id,
      };
    }
  }

  // A defense that blows light troops away.
  const pusher = look.pushers[0];
  const firm = troops.find(standsFirm);
  if (pusher !== undefined && firm !== undefined) {
    return {
      text:
        mode === 'train'
          ? `${capital(who)} has a ${pusher}, which blows light troops away. Train the ${firm.name}: it stands firm.`
          : `The ${pusher} here blows light troops away. Land your ${firm.name} first: it stands firm and takes the blows for the rest.`,
      unit: firm.id,
    };
  }

  // A defense that hits a whole group at once.
  const burst = look.bursts.find((name) => !look.pushers.includes(name)) ?? look.bursts[0];
  const crowd = troops.find((unit) => onFoot(unit) && unit.squadSize >= CROWD);
  const big = troops.find((unit) => onFoot(unit) && unit.squadSize === 1);
  if (burst !== undefined && crowd !== undefined) {
    if (mode === 'land') {
      return {
        text: `The ${burst} here hits a whole group at once. Land your ${crowd.name} squads in different places, not all in one spot.`,
        unit: crowd.id,
      };
    }
    if (big !== undefined) {
      return {
        text: `The ${burst} on ${island} hits a whole group at once. A big troop such as the ${big.name} does better there than a crowd.`,
        unit: big.id,
      };
    }
  }
  return null;
}

/**
 * A mix of troops over one kind: when every squad the player has is of one
 * kind and the War Hall offers another, the hint names it and what it does.
 */
export function mixAdvice(
  data: DataIndex,
  player: PlayerView,
  trainable: readonly UnitDef[],
): Advice | null {
  const kinds = new Set<string>();
  for (const stock of player.squads) if (stock.count > 0) kinds.add(stock.unitType);
  for (const entry of player.training) kinds.add(entry.unitType);
  for (const entry of player.healing) kinds.add(entry.unitType);
  if (kinds.size !== 1) return null;
  const [only] = [...kinds];
  const mine = only === undefined ? undefined : data.unit(only);
  if (mine === undefined) return null;
  const mySign = signOf(mine);
  const other = trainable.find((unit) => unit.id !== mine.id && signOf(unit) !== mySign);
  if (other === undefined) return null;
  return {
    text: `All your squads are ${mine.name}. A mix does better: the ${other.name} ${SIGN_MEANINGS[signOf(other)].toLowerCase()}.`,
    unit: other.id,
  };
}

/** The troops a player could train once the War Hall stands: those of their tier and below. */
export function unlockedTroops(data: DataIndex, player: PlayerView): UnitDef[] {
  return data.data.units.filter((unit) => unit.unlockTier <= player.tier && unit.slot === 'army');
}

/** The kinds of troop in the squads a player has ready. */
export function readyTroops(data: DataIndex, player: PlayerView): UnitDef[] {
  const out: UnitDef[] = [];
  for (const stock of player.squads) {
    if (stock.count === 0) continue;
    const def = data.unit(stock.unitType);
    if (def !== undefined && !out.includes(def)) out.push(def);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The help page
// ---------------------------------------------------------------------------

/** Names joined as they are said: "A", "A and B", "A, B and C". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/** The first few names of a kind, so that a line stays short. */
function some(items: readonly { readonly name: string }[], most = 3): string {
  return listed(items.slice(0, most).map((item) => `the ${item.name}`));
}

/**
 * The choices that win raids, a line each, for the help page. The names come
 * from the game data, so a new defense or troop shows here when it fits.
 */
export function winningChoices(data: GameData): string[] {
  const defenses = data.structures.filter(
    (def) => def.category === 'defense' && def.weapon !== undefined && !def.hiddenFromRaiders,
  );
  const groundGuns = defenses.filter((def) => def.weapon?.hits === 'ground');
  const airGuns = defenses.filter((def) => def.weapon?.hits === 'air');
  const pushers = defenses.filter((def) => (def.weapon?.knockback ?? 0) >= HARD_PUSH);
  const bursts = defenses.filter((def) => burstsOn(def.weapon) && !pushers.includes(def));
  const troops = data.units;
  const flyers = troops.filter(flies);
  const firm = troops.filter((unit) => onFoot(unit) && standsFirm(unit));
  const byWay = (verb: string) => troops.find((unit) => wallWay(unit) === verb);
  const ways = (['breaks', 'jumps over', 'slips through'] as const)
    .map((verb) => {
      const unit = byWay(verb);
      return unit === undefined ? null : `the ${unit.name} ${verb} them`;
    })
    .filter((line): line is string => line !== null);
  const lines: string[] = [];
  if (groundGuns.length > 0 && airGuns.length > 0 && flyers.length > 0) {
    lines.push(
      `Look before you land. Some defenses shoot only at the ground, such as ${some(groundGuns)}, and some only at flyers, such as ${some(airGuns)}. Send flyers such as ${some(flyers, 2)} where few defenses can hit them, and ground troops where many can.`,
    );
  }
  if (ways.length > 0) {
    lines.push(
      `Walls slow troops down: ${listed(ways)}${flyers.length > 0 ? ', and flyers pass over them' : ''}.`,
    );
  }
  if (pushers.length > 0 && firm.length > 0) {
    lines.push(
      `${capital(some(pushers))} ${pushers.length === 1 ? 'blows' : 'blow'} light troops away, but ${some(firm)} ${firm.length === 1 ? 'stands' : 'stand'} firm.`,
    );
  }
  if (bursts.length > 0) {
    lines.push(
      `Some defenses hit a whole group at once, such as ${some(bursts)}. Land crowds of small troops in different places, or send a few big ones.`,
    );
  }
  lines.push(
    'A mix of troops does better than one kind: some take the blows in front while others shoot from behind.',
    'At home, keep at least one defense that shoots flyers, a ring of walls, and a trap or two where raiders will walk.',
    'Spend before a store fills up. Once it is full, what comes in is lost, and a raider takes a share of what you hold.',
  );
  return lines;
}
