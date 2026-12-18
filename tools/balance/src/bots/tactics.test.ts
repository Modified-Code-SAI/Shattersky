import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  fixedFromInt,
  type Command,
  type Fixed,
  type MatchSetup,
  type ProjectileView,
  type ResourcesView,
  type SimEvent,
  type SquadStockView,
  type UnitView,
  type Vec2,
  type WorldEventView,
  type WorldView,
} from '@shattersky/protocol';
import { createSim, seedRng } from '@shattersky/sim';
import { describe, expect, it, vi } from 'vitest';
import { buildStronghold, type PatternId } from '../layouts/patterns.ts';
import { runRaid, type RaidReport } from '../raid.ts';
import { createDefenseBot } from './defense-bot.ts';
import { driveBots } from './drive.ts';
import { imagine, type RaidKit } from './imagine.ts';
import { draftParagon, draftPlan, type PlanChoices } from './plan.ts';
import { createRaidBot, type Bot, type Difficulty } from './raid-bot.ts';
import { distance, distanceTo, scout, toTiles, type Point, type Scouted } from './scout.ts';
import { findPerfectWardTarget, invocationsToBring, onTheIsland } from './tactics.ts';

const INDEX = indexGameData(GAME_DATA);
const ORRIN = INDEX.paragon('orrinVale')!;
const STARSTRIKE = INDEX.invocation('starstrike')!;
const MENDING_LIGHT = INDEX.invocation('mendingLight')!;
const THUNDERCLAP = GAME_DATA.wardenPowers.find((power) => power.id === 'thunderclap')!;
const BOULDER = ORRIN.powers[0]!;

const NOTHING: ResourcesView = { skystone: 0, aether: 0, starshards: 0 };

// These tests play whole raids, and a veteran plays four more in its head
// before each. That is a second or two a test here and more on a slow build
// server, so they are given longer than the usual five seconds.
vi.setConfig({ testTimeout: 30_000 });

const ARMY: SquadStockView[] = [
  { unitType: 'cragback', count: 2 },
  { unitType: 'kindling', count: 3 },
  { unitType: 'glintshot', count: 2 },
];

interface Scene {
  readonly seed: number;
  readonly pattern?: PatternId;
  /** The Aether the defender has for its Warden powers. */
  readonly aether?: number;
  /** False keeps the defender's Paragon out of the match. */
  readonly guard?: boolean;
  /** The raider's Paragon, Orrin Vale unless it says, and its tier. */
  readonly paragon?: string;
  readonly tier?: number;
  /** The defender's Paragon, Orrin Vale unless it says. */
  readonly home?: string;
  /** True gives the raider a Tremor and a Stasis as well, which want tier IV. */
  readonly later?: boolean;
  /** True gives the raider a Battle Hymn, a Lightstep, a Veil and a Gust as well, which want tier V. */
  readonly lesser?: boolean;
}

const LATER = [
  { invocation: 'tremor', count: 1 },
  { invocation: 'stasis', count: 1 },
];

const LESSER = [
  { invocation: 'battleHymn', count: 1 },
  { invocation: 'lightstep', count: 1 },
  { invocation: 'veil', count: 1 },
  { invocation: 'gust', count: 1 },
];

/** A tier II raid with everything in play: both Paragons, two Invocations, Aether to defend with. */
function setupOf(scene: Scene): MatchSetup {
  return {
    seed: scene.seed,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
        team: 0,
        tier: scene.tier ?? 2,
        // Starshards for an ultimate.
        resources: { ...NOTHING, starshards: 10 },
        layout: [],
        squads: ARMY,
        paragon: scene.paragon ?? 'orrinVale',
        invocations: [
          { invocation: 'starstrike', count: 1 },
          { invocation: 'mendingLight', count: 1 },
          ...(scene.later === true ? LATER : []),
          ...(scene.lesser === true ? LESSER : []),
        ],
      },
      {
        team: 1,
        tier: scene.tier ?? 2,
        resources: { skystone: 0, aether: scene.aether ?? 300, starshards: 0 },
        layout: buildStronghold({
          pattern: scene.pattern ?? 'bastions',
          tier: scene.tier ?? 2,
          seed: scene.seed,
        }),
        squads: [],
        paragon: scene.guard === false ? null : (scene.home ?? 'orrinVale'),
      },
    ],
    openingRaids: [{ attacker: 0, defender: 1 }],
  };
}

/** One thing that happened, with the stronghold and the units as they stood just after. */
interface Seen<E extends SimEvent = SimEvent> {
  readonly event: E;
  readonly scouted: Scouted;
  readonly world: WorldView;
}

interface Watched {
  readonly report: RaidReport;
  readonly seen: readonly Seen[];
  /** Every command each seat sent. */
  readonly sent: readonly { readonly seat: number; readonly command: Command }[];
}

const played = new Map<string, Watched>();

/**
 * Plays a raid with a bot in each seat that is given a level, and keeps what
 * happened. The same raid is only played once, however many tests ask for it.
 */
function watch(scene: Scene, raider: Difficulty | null, defender: Difficulty | null): Watched {
  const key = JSON.stringify([scene, raider, defender]);
  let watched = played.get(key);
  if (watched === undefined) {
    watched = play(scene, raider, defender);
    played.set(key, watched);
  }
  return watched;
}

function play(scene: Scene, raider: Difficulty | null, defender: Difficulty | null): Watched {
  const sent: { seat: number; command: Command }[] = [];
  const listenTo = (bot: Bot): Bot => ({
    seat: bot.seat,
    act(world) {
      const commands = bot.act(world);
      for (const command of commands) sent.push({ seat: bot.seat, command });
      return commands;
    },
  });
  const bots: Bot[] = [];
  if (raider !== null) {
    bots.push(listenTo(createRaidBot({ seat: 0, difficulty: raider, seed: scene.seed + 100 })));
  }
  if (defender !== null) bots.push(listenTo(createDefenseBot({ seat: 1, difficulty: defender })));
  const seen: Seen[] = [];
  const kept = new Set([
    'invocationCast',
    'paragonPowerUsed',
    'wardenPowerUsed',
    'unitDamaged',
    'squadLanded',
  ]);
  const report = runRaid({
    setup: setupOf(scene),
    script: [],
    drive: driveBots(bots),
    onTick: (sim, events) => {
      const wanted = events.filter((event) => kept.has(event.type));
      if (wanted.length === 0) return;
      // The world is changed in place from tick to tick, so the units and shots are copied.
      const world = {
        ...sim.world,
        units: sim.world.units.map((unit) => ({ ...unit, pos: { ...unit.pos } })),
        projectiles: sim.world.projectiles.map((shot) => ({
          ...shot,
          from: { ...shot.from },
          to: { ...shot.to },
        })),
      };
      const scouted = scout(world, 1, INDEX);
      for (const event of wanted) seen.push({ event, scouted, world });
    },
  });
  return { report, seen, sent };
}

function of<T extends SimEvent['type']>(
  watched: Watched,
  type: T,
): Seen<Extract<SimEvent, { type: T }>>[] {
  return watched.seen.filter((entry) => entry.event.type === type) as Seen<
    Extract<SimEvent, { type: T }>
  >[];
}

function point(vec: Vec2): Point {
  return { x: toTiles(vec.x), y: toTiles(vec.y) };
}

/** The raiders on the defender's island that are still in the fight. */
function raidersIn(world: WorldView): Point[] {
  return world.units
    .filter((unit) => unit.island === 1 && unit.owner === 0 && unit.hp > 0)
    .map((unit) => point(unit.pos));
}

const SEEDS = [1, 2, 3, 4];

describe('a raider with a Paragon and Invocations', () => {
  it('lands its Paragon and uses what it brought, and nothing is refused', () => {
    for (const difficulty of ['novice', 'veteran'] as const) {
      for (const seed of SEEDS.slice(0, 2)) {
        const { report } = watch({ seed }, difficulty, 'veteran');
        const where = `${difficulty}, seed ${seed}`;
        expect(report.rejected, where).toEqual([]);
        expect(report.ended, where).toBe(true);
        expect(report.squadsLanded, where).toEqual({
          cragback: 2,
          kindling: 3,
          glintshot: 2,
          orrinVale: 1,
        });
        expect(report.eventCounts.paragonPowerUsed ?? 0, where).toBeGreaterThan(0);
        // It cannot cast more than it carries.
        expect(report.eventCounts.invocationCast ?? 0, where).toBeLessThanOrEqual(2);
      }
    }
  });

  it('plays the same raid the same way every time', () => {
    const once = (): RaidReport => play({ seed: 3 }, 'veteran', 'veteran').report;
    expect(once()).toEqual(once());
  });

  it('a veteran drops its Starstrike where it catches a defense or two buildings', () => {
    let casts = 0;
    for (const seed of SEEDS) {
      const watched = watch({ seed }, 'veteran', 'veteran');
      for (const { event, scouted } of of(watched, 'invocationCast')) {
        if (event.invocation !== 'starstrike') continue;
        casts += 1;
        const caught = scouted.structures.filter(
          (structure) =>
            structure.def.category !== 'wall' &&
            distanceTo(structure, point(event.at)) <= STARSTRIKE.radiusMilli! / 1000,
        );
        const defenses = caught.filter((structure) => structure.dps > 0);
        expect(defenses.length >= 1 || caught.length >= 2, `seed ${seed}`).toBe(true);
      }
    }
    expect(casts).toBeGreaterThan(0);
  });

  it('a veteran shakes a knot of buildings with its Tremor, and holds firing defenses with its Stasis', () => {
    const TREMOR = INDEX.invocation('tremor')!;
    const STASIS = INDEX.invocation('stasis')!;
    let tremors = 0;
    let stases = 0;
    for (const seed of SEEDS) {
      const watched = watch({ seed, tier: 4, later: true }, 'veteran', 'veteran');
      expect(watched.report.rejected, `seed ${seed}`).toEqual([]);
      for (const { event, scouted } of of(watched, 'invocationCast')) {
        const within = (radiusMilli: number | undefined) =>
          scouted.structures.filter(
            (structure) =>
              structure.def.category !== 'wall' &&
              distanceTo(structure, point(event.at)) <= (radiusMilli ?? 0) / 1000,
          );
        if (event.invocation === 'tremor') {
          tremors += 1;
          const caught = within(TREMOR.radiusMilli);
          expect(
            caught.some((structure) => structure.dps > 0),
            `seed ${seed}`,
          ).toBe(true);
          expect(caught.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
        }
        if (event.invocation === 'stasis') {
          stases += 1;
          const held = within(STASIS.radiusMilli).filter((structure) => structure.dps > 0);
          expect(held.length, `seed ${seed}`).toBeGreaterThan(0);
        }
      }
    }
    expect(tremors).toBeGreaterThan(0);
    expect(stases).toBeGreaterThan(0);
  });

  it('a veteran sings its Battle Hymn over troops at a defense, veils troops under fire, and lifts troops at a wall', () => {
    const counts: Record<string, number> = { battleHymn: 0, lightstep: 0, veil: 0, gust: 0 };
    for (const seed of SEEDS) {
      const watched = watch({ seed, tier: 5, lesser: true }, 'veteran', 'veteran');
      expect(watched.report.rejected, `seed ${seed}`).toEqual([]);
      for (const { event, world } of of(watched, 'invocationCast')) {
        if (!(event.invocation in counts)) continue;
        counts[event.invocation] = (counts[event.invocation] ?? 0) + 1;
        // A Gust goes where few troops stand: it has a test of its own.
        if (event.invocation === 'gust') continue;
        const radius = (INDEX.invocation(event.invocation)!.radiusMilli ?? 0) / 1000;
        const near = world.units.filter(
          (unit) =>
            unit.owner === 0 && unit.hp > 0 && distance(point(unit.pos), point(event.at)) <= radius,
        );
        // Each is cast where three troops or more stand.
        expect(near.length, `${event.invocation}, seed ${seed}`).toBeGreaterThanOrEqual(3);
      }
    }
    expect(counts.battleHymn).toBeGreaterThan(0);
    expect(counts.veil).toBeGreaterThan(0);
  });

  it('a veteran blows its Gust on the island’s own fighters or on a defense shooting at its troops', () => {
    let casts = 0;
    for (const seed of SEEDS) {
      const watched = watch({ seed, tier: 5, lesser: true }, 'veteran', 'veteran');
      for (const { event, world, scouted } of of(watched, 'invocationCast')) {
        if (event.invocation !== 'gust') continue;
        casts += 1;
        expect(event.direction, `seed ${seed}`).not.toBeNull();
        const spot = point(event.at);
        const onGuard = world.units.some(
          (unit) =>
            unit.owner !== 0 &&
            unit.island === event.island &&
            distance(point(unit.pos), spot) <= 0.5,
        );
        const onDefense = scouted.defenses.some((defense) => distanceTo(defense, spot) <= 0.5);
        expect(onGuard || onDefense, `seed ${seed}, tick ${event.tick}`).toBe(true);
      }
    }
    expect(casts).toBeGreaterThan(0);
  });

  it('a veteran keeps its Mending Light for a group that is hurt', () => {
    let casts = 0;
    for (const seed of SEEDS) {
      const watched = watch({ seed }, 'veteran', 'veteran');
      for (const { event, world } of of(watched, 'invocationCast')) {
        if (event.invocation !== 'mendingLight') continue;
        casts += 1;
        const inside = world.units.filter(
          (unit) =>
            unit.island === 1 &&
            unit.owner === 0 &&
            unit.hp > 0 &&
            distance(point(unit.pos), point(event.at)) <= MENDING_LIGHT.radiusMilli! / 1000,
        );
        expect(inside.length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
        expect(
          inside.some((unit) => unit.hp < unit.maxHp),
          `seed ${seed}`,
        ).toBe(true);
      }
    }
    expect(casts).toBeGreaterThan(0);
  });

  it('a veteran points its Paragon at defenses, and a novice leaves it to itself', () => {
    const veteran = watch({ seed: 2 }, 'veteran', null);
    const orders = veteran.sent.filter((entry) => entry.command.type === 'orderParagon');
    expect(orders.length).toBeGreaterThan(0);
    const defenses = new Set(
      createSim(setupOf({ seed: 2 }), GAME_DATA)
        .world.structures.filter(
          (structure) => INDEX.structure(structure.type)?.category === 'defense',
        )
        .map((structure) => structure.id),
    );
    for (const { command } of orders) {
      if (command.type !== 'orderParagon') continue;
      expect(command.order.kind).toBe('attack');
      if (command.order.kind === 'attack') expect(defenses.has(command.order.target)).toBe(true);
    }
    const novice = watch({ seed: 2 }, 'novice', null);
    expect(novice.sent.some((entry) => entry.command.type === 'orderParagon')).toBe(false);
    expect(novice.sent.some((entry) => entry.command.type === 'landParagon')).toBe(true);
  });

  it('uses Vessa Kirin’s dash, field and run, and nothing is refused', () => {
    const used = new Set<string>();
    for (const seed of SEEDS.slice(0, 2)) {
      const watched = watch({ seed, paragon: 'vessaKirin', tier: 3 }, 'veteran', 'veteran');
      const refused = watched.report.rejected.map((entry) => `${entry.tick} ${entry.reason}`);
      expect(refused, `seed ${seed}`).toEqual([]);
      for (const { event } of of(watched, 'paragonPowerUsed')) {
        if (event.player === 0) used.add(event.power);
      }
    }
    expect([...used].sort()).toEqual(['lightningDash', 'staticField', 'tempestRun']);
  });

  it('uses Isolde Wren’s well, hurl and skyfall, and nothing is refused', () => {
    const used = new Set<string>();
    for (const seed of SEEDS.slice(0, 2)) {
      const watched = watch({ seed, paragon: 'isoldeWren', tier: 3 }, 'veteran', 'veteran');
      const refused = watched.report.rejected.map((entry) => `${entry.tick} ${entry.reason}`);
      expect(refused, `seed ${seed}`).toEqual([]);
      for (const { event } of of(watched, 'paragonPowerUsed')) {
        if (event.player === 0) used.add(event.power);
      }
    }
    expect([...used].sort()).toEqual(['gravityWell', 'skyfall', 'wreckageHurl']);
  });

  it('uses Sol Maren’s wall, radiance and dawnbreak, and nothing is refused', () => {
    const SOL = INDEX.paragon('solMaren')!;
    const used = new Set<string>();
    for (const seed of SEEDS.slice(0, 2)) {
      const watched = watch({ seed, paragon: 'solMaren', tier: 3 }, 'veteran', 'veteran');
      const refused = watched.report.rejected.map((entry) => `${entry.tick} ${entry.reason}`);
      expect(refused, `seed ${seed}`).toEqual([]);
      for (const { event, scouted } of of(watched, 'paragonPowerUsed')) {
        if (event.player !== 0) continue;
        used.add(event.power);
        if (event.power === 'dawnbreak') {
          // With a defense near enough to dazzle.
          const radius = SOL.powers[2]!.radiusMilli! / 1000;
          const here = point(event.from);
          expect(
            scouted.defenses.some((defense) => distanceTo(defense, here) <= radius),
            `seed ${seed}`,
          ).toBe(true);
        }
        if (event.power !== 'hardlightWall') continue;
        // Where a defense outside the ring reaches.
        const centre = point(event.at!);
        const radius = SOL.powers[0]!.radiusMilli! / 1000;
        expect(
          scouted.defenses.some((defense) => {
            const far = distanceTo(defense, centre);
            return far <= defense.range && far > radius;
          }),
          `seed ${seed}`,
        ).toBe(true);
      }
    }
    expect([...used].sort()).toEqual(['dawnbreak', 'hardlightWall', 'radiance']);
  });

  it('throws its boulder no further than it can reach', () => {
    const watched = watch({ seed: 1 }, 'veteran', 'veteran');
    const throws = of(watched, 'paragonPowerUsed').filter(
      ({ event }) => event.power === 'boulderHurl',
    );
    expect(throws.length).toBeGreaterThan(0);
    for (const { event } of throws) {
      expect(event.at).not.toBeNull();
      const far = distance(point(event.from), point(event.at!));
      // A hair of slack for the rounding of a point to the simulation's grid.
      expect(far).toBeLessThanOrEqual(BOULDER.rangeMilli! / 1000 + 0.01);
    }
  });
});

describe('a defender who is watching', () => {
  it('mends, wards and stuns, and nothing is refused', () => {
    const used: Record<string, number> = {};
    for (const seed of SEEDS) {
      const watched = watch({ seed, guard: false }, 'veteran', 'veteran');
      expect(watched.report.rejected, `seed ${seed}`).toEqual([]);
      for (const { event, scouted, world } of of(watched, 'wardenPowerUsed')) {
        expect(event.player).toBe(1);
        expect(event.island).toBe(1);
        used[event.power] = (used[event.power] ?? 0) + 1;
        if (event.power === 'thunderclap') {
          // On raiders, and under the guns.
          const spot = point(event.at!);
          const caught = raidersIn(world).filter(
            (raider) => distance(raider, spot) <= THUNDERCLAP.radiusMilli! / 1000 + 0.3,
          );
          expect(caught.length, `seed ${seed}`).toBeGreaterThan(0);
          expect(
            scouted.defenses.some((defense) => distanceTo(defense, spot) <= defense.range),
            `seed ${seed}`,
          ).toBe(true);
        } else {
          // On a defense or the Starheart, and one that is hurt (or parrying an imminent heavy hit).
          const target = scouted.structures.find((structure) => structure.id === event.structure);
          expect(target, `seed ${seed}`).toBeDefined();
          expect(target!.dps > 0 || target!.def.category === 'core', `seed ${seed}`).toBe(true);
          const maxHp = target!.def.levels[target!.level - 1]!.hp;
          if (event.power === 'mend') {
            expect(target!.hp, `seed ${seed}`).toBeLessThan(maxHp);
          } else {
            const parrying =
              findPerfectWardTarget({ ...world, zones: [] }, world.players[1]!, 1, scouted, INDEX, {
                allowFreshParagonSwing: true,
              }) !== undefined;
            expect(target!.hp < maxHp || parrying, `seed ${seed}`).toBe(true);
          }
        }
      }
    }
    expect(used.mend ?? 0).toBeGreaterThan(0);
    expect(used.ward ?? 0).toBeGreaterThan(0);
    expect(used.thunderclap ?? 0).toBeGreaterThan(0);
  });

  it('never spends Aether it does not have', () => {
    const mend = GAME_DATA.wardenPowers.find((power) => power.id === 'mend')!;
    const poor = watch({ seed: 1, aether: mend.cost.aether!, guard: false }, 'veteran', 'veteran');
    expect(poor.report.rejected).toEqual([]);
    expect(poor.report.eventCounts.wardenPowerUsed ?? 0).toBeLessThanOrEqual(1);
    const broke = watch({ seed: 1, aether: 0, guard: false }, 'veteran', 'veteran');
    expect(broke.report.rejected).toEqual([]);
    expect(broke.report.eventCounts.wardenPowerUsed ?? 0).toBe(0);
  });

  it('throws its own Paragon’s powers at the raiders', () => {
    let throws = 0;
    for (const seed of SEEDS.slice(0, 2)) {
      const watched = watch({ seed }, 'veteran', 'veteran');
      expect(watched.report.rejected, `seed ${seed}`).toEqual([]);
      for (const { event, world } of of(watched, 'paragonPowerUsed')) {
        if (event.player !== 1) continue;
        throws += 1;
        const centre = event.at === null ? point(event.from) : point(event.at);
        const power = ORRIN.powers[event.slot]!;
        const caught = raidersIn(world).filter(
          (raider) => distance(raider, centre) <= power.radiusMilli! / 1000 + 0.5,
        );
        expect(caught.length, `seed ${seed}, ${event.power}`).toBeGreaterThan(0);
      }
    }
    expect(throws).toBeGreaterThan(0);
  });

  it('draws the raiders in under its guns with Isolde Wren’s well, and nothing is refused', () => {
    const ISOLDE = INDEX.paragon('isoldeWren')!;
    const wells: number[] = [];
    for (const seed of SEEDS.slice(0, 2)) {
      const watched = watch({ seed, home: 'isoldeWren' }, 'veteran', 'veteran');
      expect(watched.report.rejected, `seed ${seed}`).toEqual([]);
      for (const { event, world, scouted } of of(watched, 'paragonPowerUsed')) {
        if (event.player !== 1 || event.power !== 'gravityWell') continue;
        const centre = point(event.at!);
        const caught = raidersIn(world).filter(
          (raider) => distance(raider, centre) <= ISOLDE.powers[0]!.radiusMilli! / 1000 + 0.5,
        );
        wells.push(caught.length);
        // Where a defense reaches.
        expect(
          scouted.defenses.some((defense) => distanceTo(defense, centre) <= defense.range),
        ).toBe(true);
      }
    }
    expect(wells.length).toBeGreaterThan(0);
    for (const caught of wells) expect(caught).toBeGreaterThan(0);
  });

  it('raises Sol Maren’s wall over what the raiders break, heals with her Radiance, and nothing is refused', () => {
    const walls: number[] = [];
    let pulses = 0;
    for (const seed of SEEDS.slice(0, 2)) {
      const watched = watch({ seed, home: 'solMaren' }, 'veteran', 'veteran');
      expect(watched.report.rejected, `seed ${seed}`).toEqual([]);
      for (const { event, scouted } of of(watched, 'paragonPowerUsed')) {
        if (event.player === 1 && event.power === 'radiance') pulses += 1;
        if (event.player !== 1 || event.power !== 'hardlightWall') continue;
        // Over the middle of a defense or the Starheart, and one that is hurt.
        const centre = point(event.at!);
        const over = scouted.structures.find(
          (structure) => distance({ x: structure.cx, y: structure.cy }, centre) < 0.01,
        );
        expect(over, `seed ${seed}`).toBeDefined();
        expect(over!.dps > 0 || over!.def.category === 'core', `seed ${seed}`).toBe(true);
        expect(over!.hp, `seed ${seed}`).toBeLessThan(over!.def.levels[over!.level - 1]!.hp);
        walls.push(over!.id);
      }
    }
    expect(walls.length).toBeGreaterThan(0);
    expect(pulses).toBeGreaterThan(0);
  });

  it('a novice only mends', () => {
    for (const seed of SEEDS.slice(0, 2)) {
      const watched = watch({ seed }, 'veteran', 'novice');
      expect(watched.report.rejected, `seed ${seed}`).toEqual([]);
      for (const { event } of of(watched, 'wardenPowerUsed')) expect(event.power).toBe('mend');
      expect(of(watched, 'paragonPowerUsed').some(({ event }) => event.player === 1)).toBe(false);
    }
  });

  it('does nothing while nobody is raiding it', () => {
    const peace = createSim({ ...setupOf({ seed: 1 }), openingRaids: [] }, GAME_DATA);
    const bot = createDefenseBot({ seat: 1, difficulty: 'veteran' });
    for (let i = 0; i < 40; i++) {
      expect(bot.act(peace.world)).toEqual([]);
      peace.step([]);
    }
    // Nor for a seat that is not in the match.
    expect(createDefenseBot({ seat: 7, difficulty: 'veteran' }).act(peace.world)).toEqual([]);
  });
});

describe('imagining a raid with powers', () => {
  const CHOICES: PlanChoices = {
    mainAngle: 0,
    tankLeadTicks: 20,
    cadenceTicks: 8,
    focus: 'defenses',
    raiders: 0,
    inOrder: true,
    spacing: 1.5,
    paragon: 'lead',
    paragonFocus: 'defenses',
  };
  const KIT: RaidKit = {
    tier: 2,
    paragon: 'orrinVale',
    invocations: [
      { invocation: 'starstrike', count: 1 },
      { invocation: 'mendingLight', count: 1 },
    ],
    resources: NOTHING,
  };

  /** Imagines one plan on what a raider sees of a real stronghold. */
  function imagined(watched: boolean, kit: RaidKit = KIT): RaidReport {
    const real = createSim(setupOf({ seed: 2 }), GAME_DATA);
    const scouted = scout(real.world, 1, INDEX);
    return imagine({
      scouted,
      army: ARMY,
      kit,
      plan: draftPlan(scouted, ARMY, INDEX, CHOICES, seedRng(1), true),
      paragon: draftParagon(scouted, CHOICES),
      watched,
      data: GAME_DATA,
      seed: 7,
    });
  }

  it('sees the Paragon that guards the stronghold', () => {
    const real = createSim(setupOf({ seed: 2 }), GAME_DATA);
    expect(scout(real.world, 1, INDEX).guard).toBe('orrinVale');
    const empty = createSim(setupOf({ seed: 2, guard: false }), GAME_DATA);
    expect(scout(empty.world, 1, INDEX).guard).toBeNull();
  });

  it('plays both sides’ powers, and nothing is refused', () => {
    const report = imagined(true);
    expect(report.rejected).toEqual([]);
    expect(report.squadsLanded.orrinVale).toBe(1);
    expect(report.eventCounts.paragonPowerUsed ?? 0).toBeGreaterThan(0);
    expect(report.eventCounts.wardenPowerUsed ?? 0).toBeGreaterThan(0);
    expect(imagined(true)).toEqual(report);
  });

  it('leaves the Warden powers out for a defender who is not watching', () => {
    const report = imagined(false);
    expect(report.rejected).toEqual([]);
    expect(report.eventCounts.wardenPowerUsed ?? 0).toBe(0);
  });

  it('keeps the Paragon at home when the kit has none', () => {
    const report = imagined(true, { ...KIT, paragon: null });
    expect(report.rejected).toEqual([]);
    expect(report.squadsLanded.orrinVale).toBeUndefined();
  });
});

describe('a spot to cast an Invocation at', () => {
  // Only the middle and the rim matter here.
  const island = { centre: { x: 30, y: 30 }, rimRadius: 22 } as Scouted;

  it('stays where it is on the island', () => {
    expect(onTheIsland(island, { x: 40, y: 25 })).toEqual({ x: 40, y: 25 });
  });

  it('is pulled in from past the rim, so that the game does not refuse it', () => {
    // A troop that strays half a tile past the rim, as one did in a balance run.
    const spot = onTheIsland(island, { x: 52.5, y: 30 });
    expect(spot.y).toBe(30);
    expect(spot.x).toBeCloseTo(51.5);
    const off = onTheIsland(island, { x: 30 - 16, y: 30 - 16 });
    expect(distance(off, island.centre)).toBeCloseTo(21.5);
  });
});

describe('the Invocations a raiding bot brings', () => {
  const ids = (tier: number, choice: number, invocations = GAME_DATA.invocations): string[] =>
    invocationsToBring(invocations, tier, choice).map((def) => def.id);

  it('brings nothing before tier II, Starstrike + Mending Light at tier II, and rotates Battle Hymn & Lightstep at tier III', () => {
    expect(ids(1, 0)).toEqual([]);
    for (const choice of [0, 1, 2, 3, 7, -5]) {
      expect(ids(2, choice)).toEqual(['starstrike', 'mendingLight']);
    }
    const tier3 = [0, 1, 2].map((choice) => ids(3, choice).sort().join('+'));
    expect(tier3).toEqual([
      'mendingLight+starstrike',
      'battleHymn+starstrike',
      'lightstep+starstrike',
    ]);
  });

  it('brings one strike and one aid from tier IV and V across all 8 Invocations', () => {
    const tier4 = [0, 1, 2, 3, 4, 5, 6, 7].map((choice) => ids(4, choice).sort().join('+'));
    expect(tier4).toEqual([
      'mendingLight+starstrike',
      'mendingLight+tremor',
      'battleHymn+starstrike',
      'battleHymn+tremor',
      'starstrike+stasis',
      'stasis+tremor',
      'lightstep+starstrike',
      'lightstep+tremor',
    ]);
    // At tier V all 2 strikes x 6 aids = 12 pairs rotate, covering all 8 Invocations.
    const tier5Seen = new Set<string>();
    const tier5Pairs = new Set<string>();
    for (let choice = 0; choice < 12; choice++) {
      const pair = ids(5, choice);
      expect(pair).toHaveLength(2);
      for (const id of pair) tier5Seen.add(id);
      tier5Pairs.add(pair.sort().join('+'));
    }
    expect(tier5Pairs.size).toBe(12);
    expect([...tier5Seen].sort()).toEqual([
      'battleHymn',
      'gust',
      'lightstep',
      'mendingLight',
      'starstrike',
      'stasis',
      'tremor',
      'veil',
    ]);
    // The pairs wrap around, and negative choices still pick a valid pair.
    expect(ids(4, 8)).toEqual(ids(4, 0));
    expect(ids(5, -1)).toHaveLength(2);
  });

  it('brings only the strike when no aid is unlocked, and leaves out what it cannot cast', () => {
    const strikesOnly = GAME_DATA.invocations.filter(
      (def) =>
        !['mendingLight', 'stasis', 'battleHymn', 'lightstep', 'veil', 'gust'].includes(def.id),
    );
    expect(ids(5, 1, strikesOnly)).toEqual(['tremor']);
    for (const id of ids(5, 3)) {
      expect([
        'starstrike',
        'mendingLight',
        'tremor',
        'stasis',
        'veil',
        'battleHymn',
        'lightstep',
        'gust',
      ]).toContain(id);
    }
  });
});

describe('upgraded defensive tactics', () => {
  it('uses defensive Paragon Ultimates, Vessa Static Field, and active defensive orderParagon micro', () => {
    const base = setupOf({ seed: 1, tier: 3, home: 'vessaKirin', aether: 300 });
    const setup: MatchSetup = {
      ...base,
      players: [
        base.players[0]!,
        {
          ...base.players[1]!,
          // Give defender Starshards so Vessa's Tempest Run ultimate (slot 2) can fire.
          resources: { skystone: 0, aether: 300, starshards: 20 },
        },
      ],
    };
    const sent: { seat: number; command: Command }[] = [];
    const listen = (bot: Bot): Bot => ({
      seat: bot.seat,
      act(world) {
        const cmds = bot.act(world);
        for (const cmd of cmds) sent.push({ seat: bot.seat, command: cmd });
        return cmds;
      },
    });
    const used = new Set<string>();
    const report = runRaid({
      setup,
      script: [],
      drive: driveBots([
        listen(createRaidBot({ seat: 0, difficulty: 'veteran', seed: 101 })),
        listen(createDefenseBot({ seat: 1, difficulty: 'veteran' })),
      ]),
      onTick: (_sim, events) => {
        for (const e of events) {
          if (e.type === 'paragonPowerUsed' && e.player === 1) used.add(e.power);
        }
      },
    });
    expect(report.rejected).toEqual([]);
    // Defender actively steered its Paragon via orderParagon.
    expect(sent.some((entry) => entry.seat === 1 && entry.command.type === 'orderParagon')).toBe(
      true,
    );
    // Vessa used her defensive Static Field or Tempest Run ultimate (or both).
    expect(used.has('staticField') || used.has('tempestRun')).toBe(true);
  });

  it('casts defensive Warden powers on a teammate island under raid in 2v2', () => {
    const base = setupOf({ seed: 2, tier: 2, guard: false, aether: 0 });
    // Seat 0 (team 0) raids seat 1 (team 1, no Aether). Seat 2 (team 1, veteran ally with Aether) helps!
    const setup: MatchSetup = {
      ...base,
      mode: 'teams',
      players: [
        { ...base.players[0]!, team: 0 },
        { ...base.players[1]!, team: 1, resources: { skystone: 0, aether: 0, starshards: 0 } },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 0, aether: 400, starshards: 0 },
          layout: [{ type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 2 }],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    };
    const allyCasts: string[] = [];
    const report = runRaid({
      setup,
      script: [],
      drive: driveBots([
        createRaidBot({ seat: 0, difficulty: 'veteran', seed: 102 }),
        createDefenseBot({ seat: 1, difficulty: 'veteran' }),
        createDefenseBot({ seat: 2, difficulty: 'veteran' }),
      ]),
      onTick: (_sim, events) => {
        for (const e of events) {
          if (e.type === 'wardenPowerUsed' && e.player === 2 && e.island === 1) {
            allyCasts.push(e.power);
          }
        }
      },
    });
    expect(report.rejected).toEqual([]);
    expect(allyCasts.length).toBeGreaterThan(0);
  });

  it('times ward for Perfect-Ward parry within 4-5 ticks of heavy projectiles and Paragon attacks', () => {
    const sim = createSim(setupOf({ seed: 1, tier: 3, aether: 300, guard: false }), GAME_DATA);
    const core = sim.world.structures.find((s) => s.island === 1 && s.type === 'starheart')!;
    const coreX = fixedFromInt(core.tile.tx + 2);
    const coreY = fixedFromInt(core.tile.ty + 2);

    const starstrikeShot = (landTick: number): ProjectileView => ({
      id: 700,
      visual: 'starstrike',
      owner: 0,
      island: 1,
      from: { x: coreX, y: coreY, z: fixedFromInt(20) },
      to: { x: coreX, y: coreY, z: 0 as Fixed },
      launchTick: 0,
      landTick,
      apex: 0 as Fixed,
      target: null,
    });

    // Too early (8 ticks before impact) -> holds Ward.
    const earlyWorld: WorldView = {
      ...sim.world,
      tick: 12,
      projectiles: [starstrikeShot(20)],
    };
    const veteranBot = createDefenseBot({ seat: 1, difficulty: 'veteran' });
    expect(
      veteranBot.act(earlyWorld).some((c) => c.type === 'useWardenPower' && c.power === 'ward'),
    ).toBe(false);

    // Inside the 4-5 tick Perfect-Ward window (4 ticks before impact) -> parries Starheart!
    const parryWorld: WorldView = {
      ...sim.world,
      tick: 16,
      projectiles: [starstrikeShot(20)],
    };
    const parryCmds = veteranBot.act(parryWorld);
    expect(parryCmds).toContainEqual({
      type: 'useWardenPower',
      power: 'ward',
      island: 1,
      at: null,
      structure: core.id,
    });

    // Low-damage glintBolt does NOT waste Ward.
    const glintWorld: WorldView = {
      ...sim.world,
      tick: 16,
      projectiles: [
        {
          ...starstrikeShot(20),
          visual: 'glintBolt',
          target: core.id,
        },
      ],
    };
    const freshVet = createDefenseBot({ seat: 1, difficulty: 'veteran' });
    expect(
      freshVet.act(glintWorld).some((c) => c.type === 'useWardenPower' && c.power === 'ward'),
    ).toBe(false);

    // Novice never attempts Perfect-Ward parries.
    const noviceBot = createDefenseBot({ seat: 1, difficulty: 'novice' });
    expect(
      noviceBot.act(parryWorld).some((c) => c.type === 'useWardenPower' && c.power === 'ward'),
    ).toBe(false);

    // Heavy Paragon attack (Orrin Vale in Titanform striking Starheart) triggers Perfect-Ward on master.
    const orrinAttacking: UnitView = {
      id: 710,
      kind: 'paragon',
      type: 'orrinVale',
      level: 3,
      owner: 0,
      island: 1,
      squad: null,
      pos: { x: fixedFromInt(core.tile.tx), y: fixedFromInt(core.tile.ty) },
      height: 0 as Fixed,
      facing: 0,
      hp: 900,
      maxHp: 960,
      state: 'attacking',
      target: core.id,
      formEndsTick: 200,
      bondUntilTick: 0,
    };
    const paragonWorld: WorldView = {
      ...sim.world,
      tick: 24,
      units: [orrinAttacking],
    };
    const masterBot = createDefenseBot({
      seat: 1,
      difficulty: 'master',
      personality: 'architect',
    });
    expect(masterBot.act(paragonWorld)).toContainEqual({
      type: 'useWardenPower',
      power: 'ward',
      island: 1,
      at: null,
      structure: core.id,
    });
  });

  it('claims nearby worldEvents when safe on veteran/master and skips unsafe or novice claims', () => {
    const peaceSim = createSim({ ...setupOf({ seed: 1 }), openingRaids: [] }, GAME_DATA);
    const safeEvent: WorldEventView = {
      id: 950,
      kind: 'starheartMeteor',
      island: 1,
      at: { x: fixedFromInt(28), y: fixedFromInt(28) },
      renownReward: 2,
      starshardsReward: 8,
      spawnedTick: 10,
      expiresTick: 710,
      claimedBy: null,
    };

    const peaceWithEvent: WorldView = {
      ...peaceSim.world,
      tick: 25,
      worldEvents: [safeEvent],
    };
    const vetBot = createDefenseBot({ seat: 1, difficulty: 'veteran' });
    expect(vetBot.act(peaceWithEvent)).toEqual([{ type: 'claimWorldEvent', eventId: 950 }]);

    // Novice does not claim worldEvents.
    const noviceBot = createDefenseBot({ seat: 1, difficulty: 'novice' });
    expect(noviceBot.act(peaceWithEvent)).toEqual([]);

    // Unsafe during raid when hostile raiders stand right beside the event -> waits!
    const raidSim = createSim(setupOf({ seed: 1, guard: false }), GAME_DATA);
    const nearbyRaider: UnitView = {
      id: 960,
      kind: 'raider',
      type: 'kindling',
      level: 1,
      owner: 0,
      island: 1,
      squad: 1,
      pos: { x: fixedFromInt(28), y: fixedFromInt(27) },
      height: 0 as Fixed,
      facing: 0,
      hp: 80,
      maxHp: 80,
      state: 'moving',
      target: null,
      formEndsTick: 0,
      bondUntilTick: 0,
    };
    const unsafeWorld: WorldView = {
      ...raidSim.world,
      tick: 30,
      units: [nearbyRaider],
      worldEvents: [safeEvent],
    };
    const cautiousMaster = createDefenseBot({ seat: 1, difficulty: 'master' });
    expect(cautiousMaster.act(unsafeWorld).some((c) => c.type === 'claimWorldEvent')).toBe(false);

    // Already claimed or about-to-expire events are ignored.
    const claimedWorld: WorldView = {
      ...peaceWithEvent,
      worldEvents: [{ ...safeEvent, claimedBy: 1 }],
    };
    expect(createDefenseBot({ seat: 1, difficulty: 'master' }).act(claimedWorld)).toEqual([]);
  });
});
