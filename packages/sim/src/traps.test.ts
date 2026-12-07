/**
 * Traps: hidden until a raider comes close, what each kind does when it goes
 * off, and re-arming them after the raid.
 */
import { GAME_DATA, type GameData, type TrapDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type ResourcesView,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { damageStructure } from './combat.ts';
import { checkCommand } from './commands.ts';
import { findById, type Ctx } from './context.ts';
import { advanceEconomy } from './economy.ts';
import { endRaid } from './raids.ts';
import { createSim } from './sim.ts';
import type { SimUnit } from './state.ts';
import {
  at,
  ctxFor,
  dataWith,
  duel,
  from,
  gather,
  land,
  matchOf,
  ofType,
  raiderAt,
  raiderIn,
  runTicks,
  spot,
  stateOf,
} from './testing.ts';
import { advanceTraps } from './traps.ts';

const structureDef = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!;
const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;

const SNAPMINE = structureDef('snapmine');
const MINE = SNAPMINE.trap!;
const MINE_FUSE = ticksFromMs(MINE.fuseMs);
const MINE_DAMAGE = SNAPMINE.levels[0]!.damage!;
const PLATE = structureDef('launchPlate').trap!;
const PLATE_FUSE = ticksFromMs(PLATE.fuseMs);
const PLATE_PUSH = PLATE.effect.kind === 'launch' ? PLATE.effect.push : 0;
const KINDLING = unitDef('kindling');
const REBUILD = ticksFromMs(GAME_DATA.rules.rebuild.maxMs);

const HOME = [at('starheart', 20, 20)];
/** The trap of most tests stands on tile (28, 20), so its middle is here. */
const TRAP_X = 28_500;
const TRAP_Y = 20_500;
const rearm: Command = { type: 'rearmTraps' };

/** A trap with some of its rules changed, as game data. */
function withTrap(id: string, changes: Partial<TrapDef>): GameData {
  return dataWith({ structures: { [id]: { trap: { ...structureDef(id).trap!, ...changes } } } });
}

/** A structure facing a given way. */
function facing(type: string, tx: number, ty: number, way: 0 | 1 | 2 | 3): StructureSetup {
  return { type, tile: { tx, ty }, facing: way, level: 1 };
}

/** A raider that stands where it is put: it is held still, so only the trap moves it. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** Seat 1's stronghold with one trap on tile (28, 20), under raid by seat 0. Its id is 2. */
function trapped(trap: StructureSetup, data: GameData = GAME_DATA): Simulation {
  return createSim(duel({}, { tier: 2, layout: [...HOME, trap] }), data);
}

describe('a trap', () => {
  it('waits hidden until a raider comes close, then goes off after its fuse', () => {
    const sim = trapped(at('snapmine', 28, 20));
    const mine = () => sim.world.structures[1]!;
    expect(mine()).toMatchObject({ type: 'snapmine', hidden: true, state: 'active' });

    // Just out of earshot, nothing happens.
    const raider = held(sim, 'kindling', TRAP_X + MINE.triggerRadiusMilli + 100, TRAP_Y);
    expect(ofType(runTicks(sim, 5), 'trapSprung')).toEqual([]);
    expect(mine().hidden).toBe(true);

    // One step closer sets it off. Raiders can see it from that moment.
    raider.pos.x = fixedFromMilli(TRAP_X + MINE.triggerRadiusMilli - 100);
    const first = sim.step([]);
    if (MINE_FUSE > 0) {
      expect(ofType(first, 'trapSprung')).toEqual([]);
      expect(mine()).toMatchObject({ hidden: false, state: 'active' });
    }

    const events = [...first, ...runTicks(sim, MINE_FUSE)];
    expect(ofType(events, 'trapSprung')).toEqual([
      {
        tick: 6 + MINE_FUSE,
        type: 'trapSprung',
        structure: 2,
        structureType: 'snapmine',
        island: 1,
        at: spot(TRAP_X, TRAP_Y),
      },
    ]);
    expect(ofType(events, 'unitDamaged')).toMatchObject([
      { unit: raider.id, amount: MINE_DAMAGE, source: 2 },
    ]);
    // It has gone off: it lies there for all to see, and nothing rebuilds it.
    expect(mine()).toMatchObject({ hidden: false, state: 'destroyed', stateEndsTick: null, hp: 0 });
    expect(ofType(runTicks(sim, 40), 'trapSprung')).toEqual([]);
  });

  it('blasts every raider within its reach, and pushes the ones that live away from it', () => {
    // A blast that a Kindling lives through.
    const data = dataWith({
      structures: {
        snapmine: { levels: [{ ...SNAPMINE.levels[0]!, damage: 10 }] },
      },
    });
    const sim = trapped(at('snapmine', 28, 20), data);
    const near = held(sim, 'kindling', TRAP_X + 400, TRAP_Y);
    const edge = held(sim, 'kindling', TRAP_X, TRAP_Y + MINE.radiusMilli + 200);
    const far = held(sim, 'kindling', TRAP_X - MINE.radiusMilli - 600, TRAP_Y);
    const events = runTicks(sim, 1 + MINE_FUSE);

    // The one at the edge is reached because its body is: it is 250 wide.
    expect(ofType(events, 'unitDamaged').map((event) => event.unit)).toEqual([near.id, edge.id]);
    expect(far.hp).toBe(KINDLING.levels[0]!.hp);
    const push = MINE.effect.kind === 'blast' ? (MINE.effect.knockback ?? 0) : 0;
    const speed = fixedFromMilli(Math.trunc(push / KINDLING.mass));
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([
      { unit: near.id, direction: 0, speed },
      { unit: edge.id, direction: ANGLE_TURN / 4, speed },
    ]);
  });

  it('is set off only by raiders on the layer it is for, and not by one thrown over it', () => {
    // Glintshots that fly, for a trap that is for troops on the ground.
    const data = dataWith({ units: { glintshot: { layer: 'air', flyHeightMilli: 3000 } } });
    const sim = trapped(at('snapmine', 28, 20), data);
    held(sim, 'glintshot', TRAP_X, TRAP_Y);
    const own = held(sim, 'kindling', TRAP_X + 300, TRAP_Y);
    own.kind = 'defender';
    own.owner = 1;
    // A Kindling thrown high over it. It takes more than ten ticks to come down.
    const thrown = raiderIn(sim, 'kindling', TRAP_X, TRAP_Y + 300);
    thrown.stunnedUntilTick = 100_000;
    thrown.state = 'airborne';
    thrown.height = fixedFromInt(5);

    runTicks(sim, 10);
    expect(sim.world.structures[1]).toMatchObject({ hidden: true, state: 'active' });
    expect(thrown.state).toBe('airborne');

    // Once it has landed, it is a raider on the ground like any other.
    const events = runTicks(sim, 10 + MINE_FUSE);
    expect(ofType(events, 'trapSprung')).toHaveLength(1);
    // The blast does not reach the flyer, and never the island's own side.
    expect(ofType(events, 'unitDamaged').map((event) => event.unit)).toEqual([thrown.id]);
  });

  it('does not work while it is being built', () => {
    const sim = trapped(at('snapmine', 28, 20));
    const mine = stateOf(sim).structures[1]!;
    mine.state = 'building';
    held(sim, 'kindling', TRAP_X, TRAP_Y);
    runTicks(sim, 5 + MINE_FUSE);
    expect(mine).toMatchObject({ hidden: true, state: 'building' });
    mine.state = 'active';
    expect(ofType(runTicks(sim, 1 + MINE_FUSE), 'trapSprung')).toHaveLength(1);
  });

  it('cannot be aimed at or harmed, hidden or not', () => {
    // A long fuse, so that there is time to try while it can be seen.
    const data = withTrap('snapmine', { fuseMs: 2000 });
    const setup = duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      { layout: [...HOME, at('snapmine', 28, 20)] },
    );
    const sim = createSim(setup, data);
    const order = from(0, land('kindling', 22_000, 2_000, 2));
    expect(sim.check(order)).toBe('unknownTarget');
    held(sim, 'kindling', TRAP_X, TRAP_Y);
    runTicks(sim, 2);
    expect(sim.world.structures[1]).toMatchObject({ hidden: false, state: 'active' });
    expect(sim.check(order)).toBe('unknownTarget');

    const ctx = ctxFor(setup, data);
    const mine = ctx.state.structures[1]!;
    damageStructure(ctx, mine, ctx.index.structure('snapmine')!, 1_000_000, null, 0);
    expect(mine).toMatchObject({ state: 'active', hp: mine.maxHp });
    expect(ctx.events).toEqual([]);
  });

  it('counts toward its own limit only', () => {
    const limit = SNAPMINE.maxCount[0]!;
    const layout = [...HOME];
    for (let i = 0; i < limit; i++) layout.push(at('snapmine', 26 + i, 24));
    const sim = createSim(
      matchOf({ resources: { skystone: 500, aether: 0, starshards: 0 }, layout }),
    );
    const one = (tx: number): Command => ({
      type: 'placeStructure',
      structureType: 'snapmine',
      tile: { tx, ty: 26 },
      facing: 0,
    });
    expect(sim.check(from(0, one(26)))).toBe('limitReached');
  });
});

describe('the Launch Plate', () => {
  /** How fast a push sends a body, as the knockback rule works it out. */
  const speedOf = (mass: number) => fixedFromMilli(Math.trunc(PLATE_PUSH / mass));

  it('flings light troops the way it faces, without hurting them', () => {
    for (const way of [0, 1, 2, 3] as const) {
      const sim = trapped(facing('launchPlate', 28, 20, way));
      const raider = held(sim, 'kindling', TRAP_X + 200, TRAP_Y - 100);
      const events = runTicks(sim, 1 + PLATE_FUSE);
      expect(ofType(events, 'trapSprung')).toMatchObject([{ structureType: 'launchPlate' }]);
      expect(ofType(events, 'unitKnockedBack')).toMatchObject([
        { unit: raider.id, direction: way * (ANGLE_TURN / 4), speed: speedOf(KINDLING.mass) },
      ]);
      expect(ofType(events, 'unitDamaged')).toEqual([]);
      expect(raider.state).toBe('airborne');
    }
  });

  it('hardly moves heavy troops, and not at all one that is immune to it', () => {
    const sim = trapped(at('launchPlate', 28, 20));
    const heavy = held(sim, 'cragback', TRAP_X, TRAP_Y);
    const events = runTicks(sim, 1 + PLATE_FUSE);
    expect(ofType(events, 'trapSprung')).toHaveLength(1);
    expect(ofType(events, 'unitKnockedBack')).toEqual([]);
    expect(heavy.pos).toEqual(spot(TRAP_X, TRAP_Y));

    const data = dataWith({ units: { kindling: { traits: [{ kind: 'immuneToLaunch' }] } } });
    const other = trapped(at('launchPlate', 28, 20), data);
    held(other, 'kindling', TRAP_X, TRAP_Y);
    const second = runTicks(other, 1 + PLATE_FUSE);
    expect(ofType(second, 'trapSprung')).toHaveLength(1);
    expect(ofType(second, 'unitKnockedBack')).toEqual([]);
  });

  it('throws them off the island when it stands near the rim and faces out', () => {
    // On the eastern edge of the build area, facing east.
    const sim = createSim(duel({}, { tier: 2, layout: [...HOME, at('launchPlate', 37, 21)] }));
    const raider = held(sim, 'kindling', 37_500, 21_500);
    const events = runTicks(sim, 80);
    expect(ofType(events, 'unitDied')).toMatchObject([{ unit: raider.id, cause: 'fell' }]);
  });
});

describe('after the raid', () => {
  /** A raid in which the Snapmine (id 3) has gone off and the Quarry (id 2) has fallen. */
  function aftermath(resources: ResourcesView = { skystone: 0, aether: 0, starshards: 0 }): Ctx {
    const layout = [...HOME, at('quarry', 26, 26), at('snapmine', 28, 20)];
    const ctx = ctxFor(duel({}, { resources, layout }));
    raiderAt(ctx, 'kindling', TRAP_X, TRAP_Y);
    gather(ctx);
    ctx.state.tick = 1;
    advanceTraps(ctx);
    ctx.state.tick += MINE_FUSE;
    advanceTraps(ctx);
    const quarry = findById(ctx.state.structures, 2)!;
    damageStructure(ctx, quarry, ctx.index.structure('quarry')!, 1_000_000, null, 0);
    endRaid(ctx, ctx.state.raids[0]!, 'retreat');
    ctx.events = [];
    return ctx;
  }

  it('the Starheart does not rebuild a sprung trap, and it does not hold up the next raid', () => {
    const ctx = aftermath();
    const [, quarry, mine] = ctx.state.structures;
    expect(mine).toMatchObject({ state: 'destroyed', stateEndsTick: null, hidden: false });
    expect(quarry!.stateEndsTick).not.toBeNull();

    ctx.state.players[1]!.shieldEndsTick = null;
    ctx.state.players[0]!.skyshipReadyTick = 0;
    const again = from(0, { type: 'startRaid', target: 1 });
    expect(checkCommand(ctx, again)).toBe('targetInRuins');

    ctx.state.tick += REBUILD;
    advanceEconomy(ctx);
    expect(quarry!.state).toBe('active');
    expect(mine).toMatchObject({ state: 'destroyed', stateEndsTick: null });
    expect(checkCommand(ctx, again)).toBeNull();
  });

  it('re-arming waits for the raid to end, and needs a sprung trap', () => {
    const sim = trapped(at('snapmine', 28, 20));
    expect(sim.check(from(1, rearm))).toBe('underRaid');
    const quiet = createSim(matchOf({ layout: [...HOME, at('snapmine', 28, 20)] }, {}));
    expect(quiet.check(from(0, rearm))).toBe('nothingToRearm');
    // A structure that lies in ruins is not a trap to re-arm.
    stateOf(quiet).structures[0]!.state = 'destroyed';
    expect(quiet.check(from(0, rearm))).toBe('nothingToRearm');
  });

  it('re-arming is free outside a match, and the trap hides and works again', () => {
    const ctx = aftermath();
    const sim = createSim(duel({}, { layout: [...HOME, at('snapmine', 28, 20)] }));
    const mine = stateOf(sim).structures[1]!;
    const first = held(sim, 'kindling', TRAP_X, TRAP_Y);
    // Already wounded, so that the blast is sure to finish it whatever a Snapmine does.
    first.hp = 1;
    runTicks(sim, 2 + MINE_FUSE);
    // Its only raider is gone, so the raid is over.
    expect(first.hp).toBe(0);
    expect(sim.world.raids[0]!.phase).toBe('ended');
    expect(mine.state).toBe('destroyed');

    const events = sim.step([from(1, rearm)]);
    expect(ofType(events, 'trapsRearmed')).toEqual([
      {
        tick: sim.world.tick,
        type: 'trapsRearmed',
        player: 1,
        island: 1,
        structures: [2],
        cost: { skystone: 0, aether: 0, starshards: 0 },
      },
    ]);
    expect(mine).toMatchObject({ state: 'active', hidden: true, hp: mine.maxHp, fuseTick: null });
    expect(sim.check(from(1, rearm))).toBe('nothingToRearm');
    // The aftermath of the other raid is untouched by all this.
    expect(ctx.state.structures[2]!.state).toBe('destroyed');
  });

  it('re-arming in a match costs a little Skystone for each trap, as far as it can be paid', () => {
    const price = MINE.rearmCost.skystone ?? 0;
    expect(price).toBeGreaterThan(0);
    const layout = [...HOME, at('snapmine', 28, 20), at('snapmine', 28, 22), at('quarry', 26, 26)];
    // Enough for one, and a little over.
    const resources = { skystone: price + 1, aether: 0, starshards: 0 };
    const sim = createSim(matchOf({ resources, layout }, {}));
    const state = stateOf(sim);
    const [, first, second] = state.structures;
    for (const mine of [first!, second!]) {
      mine.state = 'destroyed';
      mine.hp = 0;
      mine.hidden = false;
    }

    const events = sim.step([from(0, rearm)]);
    expect(ofType(events, 'trapsRearmed')).toMatchObject([
      { player: 0, structures: [2], cost: { skystone: price, aether: 0, starshards: 0 } },
    ]);
    expect(first).toMatchObject({ state: 'active', hidden: true });
    expect(second).toMatchObject({ state: 'destroyed', hidden: false });
    // The Quarry has made nothing in one tick.
    expect(state.players[0]!.resources.skystone).toBe(1);
    expect(sim.check(from(0, rearm))).toBe('notEnoughResources');

    state.players[0]!.resources.skystone = price;
    sim.step([from(0, rearm)]);
    expect(second).toMatchObject({ state: 'active', hidden: true });
    expect(state.players[0]!.resources.skystone).toBe(0);
  });

  it('cancels an unexploded trap fuse when the raid ends before it detonates', () => {
    const sim = createSim(duel({}, { layout: [...HOME, at('snapmine', 28, 20)] }));
    const mine = stateOf(sim).structures[1]!;
    // Simulate a raider having just tripped the fuse right before retreating.
    mine.fuseTick = sim.world.tick + 10;
    mine.hidden = false;

    sim.step([from(0, { type: 'retreat' })]);
    expect(sim.world.raids[0]?.phase).toBe('ended');
    expect(mine.state).toBe('active');
    expect(mine.fuseTick).toBeNull();
    expect(mine.hidden).toBe(true);
  });
});
