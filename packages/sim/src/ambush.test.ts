/**
 * A defense that lies in wait: the Ambush Coil, sunk in the ground and hidden
 * until a raider comes close, and its lightning, which strikes one raider and
 * leaps on to those near it. And the Prism Tower, whose beam is the same kind
 * of weapon, and splits at the raider it strikes.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromMilli,
  ticksFromMs,
  type Simulation,
  type StructureSetup,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { newUnit, restHeightOf } from './bodies.ts';
import * as fx from './fx.ts';
import { createSim } from './sim.ts';
import type { SimStructure, SimUnit } from './state.ts';
import { at, dataWith, duel, from, land, ofType, raiderIn, runTicks, stateOf } from './testing.ts';

const structureDef = (id: string) => GAME_DATA.structures.find((def) => def.id === id)!;
const unitDef = (id: string) => GAME_DATA.units.find((def) => def.id === id)!;
const m = fixedFromMilli;
const QUARTER = ANGLE_TURN / 4;

const COIL = structureDef('ambushCoil');
const WEAPON = COIL.weapon!;
const AMBUSH = COIL.ambush!;
const DELIVERY = WEAPON.delivery;
if (DELIVERY.kind !== 'chain') throw new Error('The Ambush Coil strikes with a chain.');
const DAMAGE = COIL.levels[0]!.damage!;
const RISE = ticksFromMs(AMBUSH.riseMs);
const WINDUP = ticksFromMs(WEAPON.windupMs);
const COOLDOWN = ticksFromMs(WEAPON.cooldownMs);
/** Where its lightning starts: over its middle, near its top. */
const TIP = { x: m(21_000), y: m(21_000), z: fx.scale(m(COIL.heightMilli), 4, 5) };

/** A raider that stands where it is put: it is held still, so only a defense moves it. */
function held(sim: Simulation, type: string, x: number, y: number): SimUnit {
  const unit = raiderIn(sim, type, x, y);
  unit.stunnedUntilTick = 100_000;
  return unit;
}

/** A Vaulter of the island's own side, held still as well. */
function guardIn(sim: Simulation, x: number, y: number): SimUnit {
  const state = stateOf(sim);
  const vaulter = unitDef('vaulter');
  const guard = newUnit(state, {
    kind: 'defender',
    type: 'vaulter',
    level: 1,
    owner: 1,
    island: 1,
    squad: 0,
    x: m(x),
    y: m(y),
    height: restHeightOf(vaulter),
    facing: 0,
    hp: vaulter.levels[0]!.hp,
  });
  guard.stunnedUntilTick = 100_000;
  state.units.push(guard);
  return guard;
}

/**
 * Seat 1's island with an Ambush Coil on the tiles (20, 20) to (21, 21), its
 * Starheart well to the north, and what else is given.
 */
function defended(
  more: StructureSetup[] = [],
  data: GameData = GAME_DATA,
): { sim: Simulation; coil: SimStructure; heart: SimStructure } {
  const sim = createSim(
    duel(
      { squads: [{ unitType: 'kindling', count: 1 }] },
      { tier: 5, layout: [at('starheart', 20, 10), at('ambushCoil', 20, 20), ...more] },
    ),
    data,
  );
  const [heart, coil] = stateOf(sim).structures;
  return { sim, coil: coil!, heart: heart! };
}

/** The same, with the coil risen already and ready to strike. */
function risen(
  more: StructureSetup[] = [],
  data: GameData = GAME_DATA,
): { sim: Simulation; coil: SimStructure } {
  const { sim, coil } = defended(more, data);
  coil.hidden = false;
  return { sim, coil };
}

/** The coil with something about its weapon changed. */
const withWeapon = (change: Partial<typeof WEAPON>): GameData =>
  dataWith({ structures: { ambushCoil: { weapon: { ...WEAPON, ...change } } } });

/** The coil with something about the way it lies in wait changed. */
const withAmbush = (change: Partial<typeof AMBUSH>): GameData =>
  dataWith({ structures: { ambushCoil: { ambush: { ...AMBUSH, ...change } } } });

/** Who a chain struck, in order. */
const struckBy = (event: { links: readonly { unit: number }[] } | undefined): number[] =>
  (event?.links ?? []).map((link) => link.unit);

describe('the Ambush Coil while it lies in wait', () => {
  it('lies hidden and does nothing while raiders keep their distance', () => {
    const { sim, coil } = defended();
    // A Kindling 3.1 tiles from its side: within reach of its lightning, and
    // not near enough to wake it.
    const raider = held(sim, 'kindling', 25_350, 21_000);
    const events = runTicks(sim, 2 * COOLDOWN);
    expect(coil.hidden).toBe(true);
    expect(coil.target).toBeNull();
    expect(ofType(events, 'structureWoke')).toEqual([]);
    expect(ofType(events, 'structureWindup')).toEqual([]);
    expect(ofType(events, 'chainStruck')).toEqual([]);
    expect(raider.hp).toBe(raider.maxHp);
  });

  it("wakes when a raider's edge is within its wake range of its side, all round", () => {
    // A Kindling is a quarter of a tile across the middle, so it wakes the
    // coil from 3.25 tiles off its side, and from no farther.
    const east = defended();
    held(east.sim, 'kindling', 25_250, 21_000);
    expect(ofType(east.sim.step([]), 'structureWoke')).toEqual([
      {
        tick: 1,
        type: 'structureWoke',
        structure: east.coil.id,
        structureType: 'ambushCoil',
        island: 1,
        readyTick: 1 + RISE,
      },
    ]);
    expect(east.coil.hidden).toBe(false);

    const west = defended();
    held(west.sim, 'kindling', 16_750, 20_500);
    west.sim.step([]);
    expect(west.coil.hidden).toBe(false);

    const south = defended();
    held(south.sim, 'kindling', 21_500, 25_250);
    south.sim.step([]);
    expect(south.coil.hidden).toBe(false);

    // Off a corner it is as far as off a side: 3.11 tiles wakes it, and 3.39
    // does not, though that is less than 3.25 both across and along.
    const corner = defended();
    held(corner.sim, 'kindling', 24_200, 24_200);
    corner.sim.step([]);
    expect(corner.coil.hidden).toBe(false);

    const clear = defended();
    held(clear.sim, 'kindling', 25_300, 21_000);
    held(clear.sim, 'kindling', 24_400, 24_400);
    held(clear.sim, 'kindling', 21_000, 16_700);
    expect(ofType(runTicks(clear.sim, 20), 'structureWoke')).toEqual([]);
    expect(clear.coil.hidden).toBe(true);
  });

  it('wakes for a flyer as for a raider on foot, unless its weapon cannot reach the air', () => {
    const both = defended();
    held(both.sim, 'thunderManta', 24_000, 21_000);
    both.sim.step([]);
    expect(both.coil.hidden).toBe(false);

    const ground = defended([], withWeapon({ hits: 'ground' }));
    // Right over it.
    held(ground.sim, 'thunderManta', 21_000, 21_000);
    runTicks(ground.sim, 20);
    expect(ground.coil.hidden).toBe(true);
    held(ground.sim, 'kindling', 24_000, 21_000);
    ground.sim.step([]);
    expect(ground.coil.hidden).toBe(false);
  });

  it('does not wake for its own side, nor for a raider that is falling from the island', () => {
    const { sim, coil } = defended();
    guardIn(sim, 23_000, 21_000);
    const falling = held(sim, 'kindling', 23_000, 22_000);
    falling.state = 'falling';
    expect(ofType(runTicks(sim, 20), 'structureWoke')).toEqual([]);
    expect(coil.hidden).toBe(true);
  });

  it('takes up no room while it is hidden, and moves whoever stands on it aside when it wakes', () => {
    // Its weapon is for the air here, so a raider on foot does not wake it.
    const { sim, coil } = defended([], withWeapon({ hits: 'air' }));
    const walker = held(sim, 'kindling', 21_300, 21_000);
    runTicks(sim, 5);
    expect(coil.hidden).toBe(true);
    expect(walker.pos).toEqual({ x: m(21_300), y: m(21_000) });

    held(sim, 'thunderManta', 24_000, 21_000);
    sim.step([]);
    expect(coil.hidden).toBe(false);
    // Out by its nearest side, the east one, and clear of it by its own body.
    expect(walker.pos).toEqual({ x: m(22_250), y: m(21_000) });
  });

  it('cannot be picked as a goal or pointed at until it has woken', () => {
    const { sim, coil, heart } = defended();
    // The coil is by far the nearer of the two, and not near enough to wake.
    const raider = raiderIn(sim, 'kindling', 21_000, 26_000);
    expect(sim.check(from(0, land('kindling', 21_000, 40_000, coil.id)))).toBe('unknownTarget');
    sim.step([]);
    expect(coil.hidden).toBe(true);
    expect(raider.goal).toBe(heart.id);

    const awake = risen();
    const other = raiderIn(awake.sim, 'kindling', 21_000, 26_000);
    expect(awake.sim.check(from(0, land('kindling', 21_000, 40_000, awake.coil.id)))).toBeNull();
    awake.sim.step([]);
    expect(other.goal).toBe(awake.coil.id);
  });

  it('cannot be harmed until it has woken', () => {
    // A Flarecaster lobs its blasts at a wall right beside the coil, from too
    // far off to wake it.
    const { sim, coil } = defended([at('wall', 22, 21)]);
    const wall = stateOf(sim).structures[2]!;
    const caster = raiderIn(sim, 'flarecaster', 26_800, 21_500);
    caster.order = { kind: 'structure', structure: wall.id };
    const blasts = runTicks(sim, 60);
    expect(ofType(blasts, 'structureDamaged').some((event) => event.structure === wall.id)).toBe(
      true,
    );
    expect(coil.hidden).toBe(true);
    expect(coil.hp).toBe(coil.maxHp);

    // Awake, the same blasts reach it.
    held(sim, 'kindling', 21_000, 24_000);
    const later = runTicks(sim, 60);
    expect(coil.hidden).toBe(false);
    expect(ofType(later, 'structureDamaged').some((event) => event.structure === coil.id)).toBe(
      true,
    );
  });

  it('rises before it strikes: it takes aim at once, and its lightning comes a rise and a wind-up later', () => {
    const { sim, coil } = defended();
    const raider = held(sim, 'cragback', 24_000, 21_000);
    const woke = sim.step([]);
    expect(ofType(woke, 'structureWoke')).toHaveLength(1);
    expect(coil.target).toBe(raider.id);
    expect(coil.attackReadyTick).toBe(1 + RISE);

    const events = [...woke, ...runTicks(sim, RISE + WINDUP + COOLDOWN)];
    expect(ofType(events, 'structureWoke')).toHaveLength(1);
    expect(ofType(events, 'structureWindup')).toEqual([
      {
        tick: 1 + RISE,
        type: 'structureWindup',
        structure: coil.id,
        structureType: 'ambushCoil',
        island: 1,
        target: raider.id,
        strikeTick: 1 + RISE + WINDUP,
      },
      expect.objectContaining({ tick: 1 + RISE + COOLDOWN }),
    ]);
    expect(ofType(events, 'chainStruck').map((event) => event.tick)).toEqual([
      1 + RISE + WINDUP,
      1 + RISE + WINDUP + COOLDOWN,
    ]);
    expect(raider.hp).toBe(raider.maxHp - 2 * DAMAGE);
  });

  it('strikes on the tick it wakes when it takes no time to rise and has no wind-up', () => {
    const { sim, coil } = defended(
      [],
      dataWith({
        structures: {
          ambushCoil: { ambush: { ...AMBUSH, riseMs: 0 }, weapon: { ...WEAPON, windupMs: 0 } },
        },
      }),
    );
    const raider = held(sim, 'cragback', 24_000, 21_000);
    const events = sim.step([]);
    expect(ofType(events, 'structureWoke')).toMatchObject([{ tick: 1, readyTick: 1 }]);
    expect(ofType(events, 'chainStruck')).toMatchObject([{ tick: 1, source: coil.id }]);
    expect(raider.hp).toBe(raider.maxHp - DAMAGE);
  });

  it('wakes from as far as its data says', () => {
    const { sim, coil } = defended([], withAmbush({ wakeRangeMilli: 1000 }));
    const raider = held(sim, 'kindling', 23_300, 21_000);
    runTicks(sim, 5);
    expect(coil.hidden).toBe(true);
    raider.pos.x = m(23_250);
    sim.step([]);
    expect(coil.hidden).toBe(false);
  });

  it('stays awake when the raiders have gone, and hides again when the raid is over', () => {
    const { sim, coil, heart } = defended();
    const raider = held(sim, 'cragback', 24_000, 21_000);
    sim.step([]);
    expect(coil.hidden).toBe(false);

    // The raider is far away again.
    raider.pos.x = m(21_000);
    raider.pos.y = m(40_000);
    expect(ofType(runTicks(sim, 2 * COOLDOWN), 'structureWoke')).toEqual([]);
    expect(coil.hidden).toBe(false);
    expect(coil.target).toBeNull();

    const ended = sim.step([from(0, { type: 'retreat' })]);
    expect(ofType(ended, 'raidEnded')).toHaveLength(1);
    expect(coil.hidden).toBe(true);
    // Nothing else hides.
    expect(heart.hidden).toBe(false);
    // And it takes up no room again: one of its own side stands on it.
    const guard = guardIn(sim, 21_300, 21_000);
    runTicks(sim, 5);
    expect(guard.pos).toEqual({ x: m(21_300), y: m(21_000) });
  });

  it('lies in sight as a ruin when it has fallen, and is built back into hiding', () => {
    const { sim, coil } = defended([at('quarry', 30, 20)]);
    const quarry = stateOf(sim).structures[2]!;
    held(sim, 'kindling', 24_000, 21_000);
    sim.step([]);
    expect(coil.hidden).toBe(false);
    // It falls, and so does a Quarry.
    for (const fallen of [coil, quarry]) {
      fallen.state = 'destroyed';
      fallen.hp = 0;
    }
    sim.step([from(0, { type: 'retreat' })]);
    expect(coil.hidden).toBe(false);

    const events = runTicks(sim, ticksFromMs(GAME_DATA.rules.rebuild.maxMs) + 1);
    expect(ofType(events, 'structureRebuilt').map((event) => event.structure)).toEqual([
      coil.id,
      quarry.id,
    ]);
    expect(coil).toMatchObject({ state: 'active', hidden: true, hp: coil.maxHp });
    // Only what lies in wait is built back hidden.
    expect(quarry).toMatchObject({ state: 'active', hidden: false });
  });

  it('is woken while a Wisp is at work on it, and does not strike until the work is done', () => {
    const { sim, coil } = defended();
    coil.state = 'upgrading';
    held(sim, 'cragback', 24_000, 21_000);
    const events = runTicks(sim, 2 * COOLDOWN);
    expect(ofType(events, 'structureWoke')).toMatchObject([{ tick: 1, structure: coil.id }]);
    expect(coil.hidden).toBe(false);
    expect(ofType(events, 'structureWindup')).toEqual([]);
    expect(ofType(events, 'chainStruck')).toEqual([]);
  });

  it('does not strike on the tick it wakes while a Wisp is at work on it, even with no rise and no wind-up', () => {
    const data = dataWith({
      structures: {
        ambushCoil: { ambush: { ...AMBUSH, riseMs: 0 }, weapon: { ...WEAPON, windupMs: 0 } },
      },
    });
    // Whole, it strikes on the very tick it wakes.
    const whole = defended([], data);
    held(whole.sim, 'cragback', 24_000, 21_000);
    expect(ofType(whole.sim.step([]), 'chainStruck')).toHaveLength(1);

    const { sim, coil } = defended([], data);
    coil.state = 'upgrading';
    const raider = held(sim, 'cragback', 24_000, 21_000);
    const events = runTicks(sim, COOLDOWN);
    expect(ofType(events, 'structureWoke')).toMatchObject([{ tick: 1, structure: coil.id }]);
    expect(ofType(events, 'chainStruck')).toEqual([]);
    expect(raider.hp).toBe(unitDef('cragback').levels[0]!.hp);
  });

  it('shows itself when raiders are on its island and nothing else that counts stands in sight', () => {
    // A wall is in sight, and a wall does not count toward destruction.
    const { sim, coil, heart } = defended([at('wall', 30, 30)]);
    held(sim, 'kindling', 21_000, 40_000);
    runTicks(sim, 5);
    expect(coil.hidden).toBe(true);

    // The Starheart falls.
    heart.state = 'destroyed';
    heart.hp = 0;
    expect(ofType(sim.step([]), 'structureWoke')).toMatchObject([{ structure: coil.id }]);
    expect(coil.hidden).toBe(false);
  });

  it('looks only at its own island for what stands in sight', () => {
    // The raider has a Starheart at home, and it stands.
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }], layout: [at('starheart', 20, 20)] },
        { tier: 5, layout: [at('starheart', 20, 10), at('ambushCoil', 20, 20)] },
      ),
    );
    const here = stateOf(sim).structures.filter((structure) => structure.island === 1);
    const heart = here.find((structure) => structure.type === 'starheart')!;
    const coil = here.find((structure) => structure.type === 'ambushCoil')!;
    held(sim, 'kindling', 21_000, 40_000);
    heart.state = 'destroyed';
    heart.hp = 0;
    sim.step([]);
    expect(coil.hidden).toBe(false);
  });

  it('stays hidden with nothing else in sight when no raider is on its island', () => {
    const { sim, coil, heart } = defended();
    heart.state = 'destroyed';
    heart.hp = 0;
    // One of its own side, and a raider that is on its way down from the rim.
    guardIn(sim, 30_000, 30_000);
    const falling = held(sim, 'kindling', 21_000, 40_000);
    falling.state = 'falling';
    runTicks(sim, 20);
    expect(coil.hidden).toBe(true);
  });

  it('shows itself one at a time: a second coil waits while the first stands in sight', () => {
    const { sim, coil, heart } = defended([at('ambushCoil', 30, 20)]);
    const second = stateOf(sim).structures[2]!;
    held(sim, 'kindling', 21_000, 40_000);
    heart.state = 'destroyed';
    heart.hp = 0;
    runTicks(sim, 20);
    expect(coil.hidden).toBe(false);
    expect(second.hidden).toBe(true);

    coil.state = 'destroyed';
    coil.hp = 0;
    expect(ofType(sim.step([]), 'structureWoke')).toMatchObject([{ structure: second.id }]);
    expect(second.hidden).toBe(false);
  });
});

describe("the Ambush Coil's lightning", () => {
  it('strikes the raider it aims at and leaps on to three more, each the nearest to the one before', () => {
    const { sim, coil } = risen();
    // A line of five, two tiles apart. Only the first is in reach of its aim.
    const line = [24_000, 26_000, 28_000, 30_000, 32_000].map((x) =>
      held(sim, 'kindling', x, 21_000),
    );
    const events = runTicks(sim, 1 + WINDUP);
    const chest = fx.scale(m(unitDef('kindling').heightMilli), 1, 2);
    const middles = line.map((unit) => ({ x: unit.pos.x, y: unit.pos.y, z: chest }));
    // Each stroke starts where the one before it ended, and the first at the coil's tip.
    expect(ofType(events, 'chainStruck')).toEqual([
      {
        tick: 1 + WINDUP,
        type: 'chainStruck',
        visual: DELIVERY.visual,
        island: 1,
        source: coil.id,
        links: [
          { unit: line[0]!.id, from: TIP, at: middles[0] },
          { unit: line[1]!.id, from: middles[0], at: middles[1] },
          { unit: line[2]!.id, from: middles[1], at: middles[2] },
          { unit: line[3]!.id, from: middles[2], at: middles[3] },
        ],
      },
    ]);
    // Each takes the whole blow, once, in the order the lightning reached them.
    expect(ofType(events, 'unitDamaged')).toMatchObject(
      line.slice(0, 4).map((unit) => ({ unit: unit.id, amount: DAMAGE, source: coil.id })),
    );
    expect(line.map((unit) => unit.maxHp - unit.hp)).toEqual([DAMAGE, DAMAGE, DAMAGE, DAMAGE, 0]);
  });

  it("leaps as far as its leap range to a raider's edge, and no farther", () => {
    // A Kindling is a quarter of a tile across the middle: a leap of 2.5 tiles
    // reaches one whose middle is 2.75 tiles from the last.
    const near = risen();
    const first = held(near.sim, 'kindling', 24_000, 21_000);
    const second = held(near.sim, 'kindling', 26_750, 21_000);
    const reached = ofType(runTicks(near.sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(reached[0])).toEqual([first.id, second.id]);

    const far = risen();
    const alone = held(far.sim, 'kindling', 24_000, 21_000);
    const beyond = held(far.sim, 'kindling', 26_800, 21_000);
    // In reach of the one beyond, which the lightning never got to.
    const behind = held(far.sim, 'kindling', 28_800, 21_000);
    const missed = ofType(runTicks(far.sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(missed[0])).toEqual([alone.id]);
    expect(beyond.hp).toBe(beyond.maxHp);
    expect(behind.hp).toBe(behind.maxHp);
  });

  it('goes on from the raider it struck last, not from the first', () => {
    const { sim } = risen();
    const first = held(sim, 'kindling', 24_000, 21_000);
    // The nearest to the first, a tile and a half east of it.
    const second = held(sim, 'kindling', 25_500, 21_000);
    // 2.4 tiles from the first, and 2.83 from the second: too far to leap to.
    const aside = held(sim, 'kindling', 24_000, 18_600);
    const [chain] = ofType(runTicks(sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(chain)).toEqual([first.id, second.id]);
    expect(aside.hp).toBe(aside.maxHp);
  });

  it('leaps to the lower id of two raiders that are as near as each other', () => {
    const { sim } = risen();
    const first = held(sim, 'kindling', 24_000, 21_000);
    const south = held(sim, 'kindling', 24_000, 23_000);
    const north = held(sim, 'kindling', 24_000, 19_000);
    const [chain] = ofType(runTicks(sim, 1 + WINDUP), 'chainStruck');
    // From the southern one the northern is four tiles off.
    expect(struckBy(chain)).toEqual([first.id, south.id]);
    expect(north.hp).toBe(north.maxHp);
  });

  it('leaps to flyers and raiders on foot alike, and passes a flyer by when its weapon is for the ground', () => {
    const both = risen();
    const first = held(both.sim, 'kindling', 24_000, 21_000);
    const manta = held(both.sim, 'thunderManta', 26_000, 21_000);
    const last = held(both.sim, 'kindling', 28_000, 21_000);
    const [chain] = ofType(runTicks(both.sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(chain)).toEqual([first.id, manta.id, last.id]);
    // It strikes a flyer where it flies.
    const body = unitDef('thunderManta');
    expect(chain?.links[1]?.at.z).toBe(
      fx.add(m(body.flyHeightMilli!), fx.scale(m(body.heightMilli), 1, 2)),
    );

    const ground = risen([], withWeapon({ hits: 'ground' }));
    const alone = held(ground.sim, 'kindling', 24_000, 21_000);
    const over = held(ground.sim, 'thunderManta', 26_000, 21_000);
    // Four tiles from the first: the flyer would have been the way to it.
    const beyond = held(ground.sim, 'kindling', 28_000, 21_000);
    const [short] = ofType(runTicks(ground.sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(short)).toEqual([alone.id]);
    expect(over.hp).toBe(over.maxHp);
    expect(beyond.hp).toBe(beyond.maxHp);
  });

  it("leaves the island's own side alone, and a raider that is falling from the island", () => {
    const { sim } = risen();
    const first = held(sim, 'kindling', 24_000, 21_000);
    const guard = guardIn(sim, 25_000, 21_000);
    const falling = held(sim, 'kindling', 24_000, 22_500);
    falling.state = 'falling';
    const second = held(sim, 'kindling', 26_500, 21_000);
    const [chain] = ofType(runTicks(sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(chain)).toEqual([first.id, second.id]);
    expect(guard.hp).toBe(guard.maxHp);
    expect(falling.hp).toBe(falling.maxHp);
  });

  it('pushes each raider the way the lightning came at it, when its weapon has a push', () => {
    const { sim } = risen([], withWeapon({ knockback: 100_000 }));
    // East of the coil, and then south of the first.
    const first = held(sim, 'kindling', 24_000, 21_000);
    const second = held(sim, 'kindling', 24_000, 23_000);
    const events = runTicks(sim, 1 + WINDUP);
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([
      { unit: first.id, direction: 0 },
      { unit: second.id, direction: QUARTER },
    ]);
  });

  it('leaps as often as its data says', () => {
    const { sim } = risen([], withWeapon({ delivery: { ...DELIVERY, jumps: 1 } }));
    const line = [24_000, 26_000, 28_000].map((x) => held(sim, 'kindling', x, 21_000));
    const [chain] = ofType(runTicks(sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(chain)).toEqual([line[0]!.id, line[1]!.id]);
    expect(line[2]!.hp).toBe(line[2]!.maxHp);
  });

  it('splits at the raider it aims at when it forks, and goes no farther than a leap from that one', () => {
    const { sim, coil } = risen(
      [],
      withWeapon({ delivery: { ...DELIVERY, fork: true }, knockback: 100_000 }),
    );
    const first = held(sim, 'kindling', 24_000, 21_000);
    // Two tiles south of the first, a tile and a half north of it, and two east.
    const south = held(sim, 'kindling', 24_000, 23_000);
    const north = held(sim, 'kindling', 24_000, 19_500);
    const east = held(sim, 'kindling', 26_000, 21_000);
    // Two tiles past the eastern one: a chain would leap on to it, a fork does not.
    const beyond = held(sim, 'kindling', 28_000, 21_000);
    // In reach of the first as well, and one more than it has leaps for.
    const spare = held(sim, 'kindling', 25_800, 22_800);
    const events = runTicks(sim, 1 + WINDUP);
    const [beam] = ofType(events, 'chainStruck');
    // The nearest to the first one first, and of two as near the lower id.
    expect(struckBy(beam)).toEqual([first.id, north.id, south.id, east.id]);
    const chest = fx.scale(m(unitDef('kindling').heightMilli), 1, 2);
    // Where the first one stood when it was struck.
    const hub = { x: m(24_000), y: m(21_000), z: chest };
    expect(beam?.source).toBe(coil.id);
    expect(beam?.links.map((link) => link.from)).toEqual([TIP, hub, hub, hub]);
    // Each is pushed away from the one the beam split at.
    expect(ofType(events, 'unitKnockedBack')).toMatchObject([
      { unit: first.id, direction: 0 },
      { unit: north.id, direction: 3 * QUARTER },
      { unit: south.id, direction: QUARTER },
      { unit: east.id, direction: 0 },
    ]);
    expect(beyond.hp).toBe(beyond.maxHp);
    expect(spare.hp).toBe(spare.maxHp);
  });

  it('strikes one raider alone, and nobody when the one it aimed at got away', () => {
    const one = risen();
    const alone = held(one.sim, 'cragback', 24_000, 21_000);
    const [chain] = ofType(runTicks(one.sim, 1 + WINDUP), 'chainStruck');
    expect(struckBy(chain)).toEqual([alone.id]);

    const none = risen();
    const gone = held(none.sim, 'cragback', 24_000, 21_000);
    const near = held(none.sim, 'kindling', 28_500, 21_000);
    const started = none.sim.step([]);
    expect(ofType(started, 'structureWindup')).toMatchObject([{ target: gone.id }]);
    gone.pos.x = m(21_000);
    gone.pos.y = m(40_000);
    expect(ofType(runTicks(none.sim, WINDUP), 'chainStruck')).toEqual([]);
    expect(near.hp).toBe(near.maxHp);
  });
});

describe('the Prism Tower', () => {
  const TOWER = structureDef('prismTower');
  const BEAM = TOWER.weapon!;
  const BEAM_DAMAGE = TOWER.levels[0]!.damage!;
  const BEAM_WINDUP = ticksFromMs(BEAM.windupMs);
  const BEAM_COOLDOWN = ticksFromMs(BEAM.cooldownMs);

  /** Seat 1's island with a Prism Tower on the tiles (20, 20) to (21, 21). */
  function towered(): { sim: Simulation; tower: SimStructure } {
    const sim = createSim(
      duel(
        { squads: [{ unitType: 'kindling', count: 1 }] },
        { tier: 5, layout: [at('starheart', 20, 10), at('prismTower', 20, 20)] },
      ),
    );
    return { sim, tower: stateOf(sim).structures[1]! };
  }

  it('strikes the nearest raider with a beam that splits to the four nearest it, twice a second', () => {
    const { sim, tower } = towered();
    const first = held(sim, 'cragback', 24_000, 21_000);
    // A huddle round the first, one of them in the air, and one too many.
    const huddle = [
      held(sim, 'kindling', 25_000, 21_000),
      held(sim, 'thunderManta', 24_000, 22_200),
      held(sim, 'kindling', 24_000, 19_600),
      held(sim, 'kindling', 25_500, 21_000),
      held(sim, 'kindling', 25_600, 22_000),
    ];
    // Near the huddle, and more than two tiles from the first.
    const apart = held(sim, 'kindling', 27_000, 21_000);
    const events = runTicks(sim, 1 + BEAM_WINDUP + BEAM_COOLDOWN);
    const beams = ofType(events, 'chainStruck');
    expect(beams.map((beam) => beam.tick)).toEqual([
      1 + BEAM_WINDUP,
      1 + BEAM_WINDUP + BEAM_COOLDOWN,
    ]);
    expect(beams[0]).toMatchObject({ visual: 'prismBeam', source: tower.id });
    expect(struckBy(beams[0])).toEqual([first.id, ...huddle.slice(0, 4).map((unit) => unit.id)]);
    // It splits at the first: every other stroke starts in the middle of that one.
    const hub = beams[0]!.links[0]!.at;
    expect(beams[0]!.links.slice(1).map((link) => link.from)).toEqual([hub, hub, hub, hub]);
    for (const unit of [first, ...huddle.slice(0, 4)]) {
      expect(unit.hp).toBe(unit.maxHp - 2 * BEAM_DAMAGE);
    }
    expect(huddle[4]!.hp).toBe(huddle[4]!.maxHp);
    expect(apart.hp).toBe(apart.maxHp);
  });

  it('is shot from outside its reach by a Glintshot and by a Flarecaster', () => {
    for (const type of ['glintshot', 'flarecaster']) {
      const { sim, tower } = towered();
      const shooter = raiderIn(sim, type, 30_000, 21_000);
      shooter.order = { kind: 'structure', structure: tower.id };
      const events = runTicks(sim, 200);
      expect(ofType(events, 'chainStruck'), type).toEqual([]);
      expect(shooter.hp, type).toBe(shooter.maxHp);
      expect(tower.hp, type).toBeLessThan(tower.maxHp);
    }
  });

  it('falls over when it is destroyed, as the Watchspire does', () => {
    const { sim, tower } = towered();
    tower.hp = 1;
    const shooter = raiderIn(sim, 'glintshot', 27_000, 21_000);
    shooter.order = { kind: 'structure', structure: tower.id };
    const fell = ofType(runTicks(sim, 100), 'structureDestroyed');
    expect(fell).toMatchObject([{ structure: tower.id }]);
    expect(fell[0]?.toppleDirection).not.toBeNull();
  });
});
