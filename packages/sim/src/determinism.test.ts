/**
 * The determinism test: the promise the whole multiplayer design rests on.
 *
 * The same setup and the same commands must give the same state on every
 * machine, tick for tick. These tests run the scripted Proving ground raid and
 * compare checksums. The pinned checksum also runs on the build server, which
 * is a different machine from any developer's, so a difference between
 * machines fails the build.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromMilli,
  ticksFromMs,
  type Command,
  type MatchSetup,
  type PlayerCommand,
  type SimEvent,
  type Simulation,
  type StructureSetup,
  type StructureView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  DEMO_REFERENCE,
  commandsForTick,
  createDemoScript,
  createDemoSetup,
  createShowcaseScript,
  createShowcaseSetup,
  createSkirmishScript,
  createSkirmishSetup,
  runDemoReference,
  type TimedCommand,
} from './demo.ts';
import { createSim, restoreSim } from './sim.ts';
import { matchStandings } from './standings.ts';
import { dataWith } from './testing.ts';

const TICKS: number = DEMO_REFERENCE.ticks;

interface Run {
  readonly sim: Simulation;
  readonly checksums: number[];
  readonly events: SimEvent[];
}

function run(seed: number, script: readonly TimedCommand[], ticks = TICKS): Run {
  const sim = createSim(createDemoSetup(seed));
  const checksums: number[] = [];
  const events: SimEvent[] = [];
  for (let tick = 1; tick <= ticks; tick++) {
    events.push(...sim.step(commandsForTick(script, tick)));
    checksums.push(sim.checksum());
  }
  return { sim, checksums, events };
}

/** Every value in a piece of data, however deeply nested. */
function* values(data: unknown): Generator<unknown> {
  if (typeof data === 'object' && data !== null) {
    for (const value of Object.values(data)) yield* values(value);
  } else {
    yield data;
  }
}

describe('determinism', () => {
  const script = createDemoScript();

  it('gives the same checksum on every tick when the same raid is run twice', () => {
    const first = run(DEMO_REFERENCE.seed, script);
    const second = run(DEMO_REFERENCE.seed, script);
    expect(second.checksums).toEqual(first.checksums);
    expect(second.events).toEqual(first.events);
    expect(second.sim.world).toEqual(first.sim.world);
  });

  it('gives the checksum pinned here, on any machine', () => {
    const { sim, checksums } = run(DEMO_REFERENCE.seed, script);
    expect(sim.world.tick).toBe(TICKS);
    // If this fails without a deliberate change to the rules or the data, the
    // simulation is no longer deterministic or its behaviour changed by
    // accident. Find out which before updating the number in demo.ts.
    expect(checksums[TICKS - 1]).toBe(DEMO_REFERENCE.checksum);
    expect(runDemoReference()).toBe(DEMO_REFERENCE.checksum);
    expect(checksums[99]).toMatchInlineSnapshot(`4270539301`);
    // The raid in this run is over well before the end, so the number covers
    // landing, walking, fighting, Sigils and the end of a raid.
    expect(sim.world.raids[0]).toMatchObject({ phase: 'ended', endReason: 'ruin' });
  });

  it('does not care what order the commands of a tick arrive in', () => {
    const sameTick = (reverse: boolean): number => {
      const sim = createSim(createDemoSetup(7));
      const commands: PlayerCommand[] = script.slice(0, 3).map((entry) => entry.command);
      sim.step(reverse ? [...commands].reverse() : commands);
      for (let tick = 2; tick <= 200; tick++) sim.step([]);
      return sim.checksum();
    };
    expect(sameTick(true)).toBe(sameTick(false));
  });

  it('gives a different result for a different seed', () => {
    const first = run(1, script, 200);
    const second = run(2, script, 200);
    expect(second.checksums[199]).not.toBe(first.checksums[199]);
  });

  it('gives a different result when one command runs one tick later', () => {
    const late = script.map((entry, i) => (i === 2 ? { ...entry, tick: entry.tick + 1 } : entry));
    const first = run(1, script, 200);
    const second = run(1, late, 200);
    expect(second.checksums[199]).not.toBe(first.checksums[199]);
  });

  it('carries on from a snapshot exactly as the original does', () => {
    const original = createSim(createDemoSetup(99));
    for (let tick = 1; tick <= 150; tick++) original.step(commandsForTick(script, tick));

    // Through JSON and back, as it would travel to a player who joins late.
    const snapshot = original.snapshot();
    const restored = restoreSim(JSON.parse(JSON.stringify(snapshot)) as typeof snapshot);
    expect(restored.checksum()).toBe(original.checksum());
    expect(restored.world).toEqual(original.world);

    for (let tick = 151; tick <= TICKS; tick++) {
      const commands = commandsForTick(script, tick);
      expect(restored.step(commands)).toEqual(original.step(commands));
    }
    expect(restored.checksum()).toBe(original.checksum());
  });

  it('gives the same raid whether or not it keeps its route maps', () => {
    // Route maps are kept to save time and are no part of the state, so a
    // simulation that works every route out afresh must stay in step.
    const kept = createSim(createDemoSetup(11));
    const fresh = createSim(createDemoSetup(11), GAME_DATA, { keepRoutes: false });
    for (let tick = 1; tick <= 320; tick++) {
      const commands = commandsForTick(script, tick);
      expect(fresh.step(commands)).toEqual(kept.step(commands));
    }
    expect(fresh.checksum()).toBe(kept.checksum());
  });

  it('pins a raid with knockback, blasts and falls from the rim as well', () => {
    // The shipped defenses throw nobody yet, so this raid gives both of them
    // a blast that does. It puts thrown units, falls from the rim and the
    // trigonometry behind them under the same check on the build server.
    // A weapon that is a cone, a pulse or a chain can have no blast, and none
    // stands in this raid.
    const blast = { splashRadiusMilli: 1200, knockback: 900_000 };
    const data = dataWith({
      structures: Object.fromEntries(
        GAME_DATA.structures
          .filter((def) => {
            const kind = def.weapon?.delivery.kind;
            return kind !== undefined && kind !== 'cone' && kind !== 'pulse' && kind !== 'chain';
          })
          .map((def) => [def.id, { weapon: { ...def.weapon!, ...blast } }]),
      ),
    });
    const sim = createSim(createDemoSetup(DEMO_REFERENCE.seed), data);
    const seen = new Set<string>();
    for (let tick = 1; tick <= TICKS; tick++) {
      for (const event of sim.step(commandsForTick(script, tick))) {
        seen.add(event.type === 'unitDied' ? event.cause : event.type);
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['unitKnockedBack', 'slain', 'fell']));
    expect(sim.checksum()).toMatchInlineSnapshot(`3566471187`);
  });

  it('is not changed by taking a snapshot or a checksum', () => {
    const watched = createSim(createDemoSetup(5));
    const plain = createSim(createDemoSetup(5));
    for (let tick = 1; tick <= 200; tick++) {
      const commands = commandsForTick(script, tick);
      watched.step(commands);
      watched.checksum();
      const snapshot = watched.snapshot();
      // Changing the copy must not reach the simulation.
      (snapshot.state as { tick: number }).tick = -1;
      plain.step(commands);
    }
    expect(watched.checksum()).toBe(plain.checksum());
  });

  it('keeps the whole state as plain whole-number data', () => {
    const sim = createSim(createDemoSetup(3));
    for (let tick = 1; tick <= 300; tick++) {
      sim.step(commandsForTick(script, tick));
      if (tick % 25 !== 0) continue;
      // Survives a trip through JSON unchanged: nothing is undefined or lost.
      expect(JSON.parse(JSON.stringify(sim.world))).toEqual(sim.world);
      for (const value of values(sim.world)) {
        if (typeof value !== 'number') continue;
        expect(Number.isSafeInteger(value)).toBe(true);
        // No "negative zero", which a save would quietly turn into zero.
        expect(Object.is(value, -0)).toBe(false);
      }
    }
  });

  it('keeps every list in rising id order', () => {
    const sim = createSim(createDemoSetup(3));
    for (let tick = 1; tick <= 400; tick++) {
      sim.step(commandsForTick(script, tick));
      const { structures, units, landings, projectiles, zones, raids } = sim.world;
      for (const list of [structures, units, landings, projectiles, zones, raids]) {
        for (let i = 1; i < list.length; i++) {
          expect(list[i]!.id).toBeGreaterThan(list[i - 1]!.id);
        }
      }
    }
  });
});

describe('the showcase raid', () => {
  // The Proving ground raid has no Paragon in it. This one has one on each
  // side, all three of their powers, both Invocations and all three Warden
  // powers, so the same promises are checked for those rules too.
  const script = createShowcaseScript();
  const seed = DEMO_REFERENCE.seed;

  it('plays every power there is, with no command refused, to a pinned checksum', () => {
    const sim = createSim(createShowcaseSetup(seed));
    const seen = new Set<string>();
    const used = new Set<string>();
    for (let tick = 1; tick <= TICKS; tick++) {
      for (const event of sim.step(commandsForTick(script, tick))) {
        seen.add(event.type);
        if (event.type === 'paragonPowerUsed') used.add(`${event.player}:${event.power}`);
        if (event.type === 'invocationCast') used.add(event.invocation);
        if (event.type === 'wardenPowerUsed') used.add(event.power);
      }
    }
    expect(seen.has('commandRejected')).toBe(false);
    expect([...used].sort()).toEqual([
      '0:boulderHurl',
      '0:groundSlam',
      '0:titanform',
      '1:boulderHurl',
      '1:groundSlam',
      'mend',
      'mendingLight',
      'starstrike',
      'thunderclap',
      'ward',
    ]);
    expect([...seen]).toEqual(expect.arrayContaining(['unitKnockedBack', 'raidEnded']));
    // The raider's Paragon came down as a comet and is home again. The
    // defender's went out to meet him, fell, and has yet to revive.
    expect(sim.world.units).toMatchObject([{ kind: 'paragon', owner: 0, island: 0 }]);
    const fallen = sim.world.players[1]!.paragon!;
    expect(fallen.unit).toBeNull();
    expect(fallen.revivesTick).toBeGreaterThan(TICKS);
    expect(sim.checksum()).toMatchInlineSnapshot(`2575475788`);
  });

  it('carries on from a snapshot taken in the middle of anything', () => {
    // A comet with a Paragon in it, a power half cast, a boulder and a
    // Starstrike in the air, zones at work, and a Paragon in its Titan form.
    const stops = [40, 110, 130, 160, 290, 340, 400];
    const original = createSim(createShowcaseSetup(seed));
    const copies: Simulation[] = [];
    for (let tick = 1; tick <= 560; tick++) {
      const commands = commandsForTick(script, tick);
      const events = original.step(commands);
      for (const copy of copies) expect(copy.step(commands)).toEqual(events);
      if (stops.includes(tick)) {
        const snapshot = original.snapshot();
        const copy = restoreSim(JSON.parse(JSON.stringify(snapshot)) as typeof snapshot);
        expect(copy.world).toEqual(original.world);
        copies.push(copy);
      }
    }
    expect(copies).toHaveLength(stops.length);
    for (const copy of copies) expect(copy.checksum()).toBe(original.checksum());
  });

  it('gives the same raid whether or not it keeps its route maps', () => {
    const kept = createSim(createShowcaseSetup(seed));
    const fresh = createSim(createShowcaseSetup(seed), GAME_DATA, { keepRoutes: false });
    for (let tick = 1; tick <= 560; tick++) {
      const commands = commandsForTick(script, tick);
      expect(fresh.step(commands)).toEqual(kept.step(commands));
    }
    expect(fresh.checksum()).toBe(kept.checksum());
  });

  it('keeps the whole state as plain whole-number data in rising id order', () => {
    const sim = createSim(createShowcaseSetup(seed));
    for (let tick = 1; tick <= 560; tick++) {
      sim.step(commandsForTick(script, tick));
      const { structures, units, landings, projectiles, zones, raids } = sim.world;
      for (const list of [structures, units, landings, projectiles, zones, raids]) {
        for (let i = 1; i < list.length; i++) {
          expect(list[i]!.id).toBeGreaterThan(list[i - 1]!.id);
        }
      }
      if (tick % 10 !== 0) continue;
      expect(JSON.parse(JSON.stringify(sim.world))).toEqual(sim.world);
      for (const value of values(sim.world)) {
        if (typeof value !== 'number') continue;
        expect(Number.isSafeInteger(value)).toBe(true);
        expect(Object.is(value, -0)).toBe(false);
      }
    }
  });
});

describe('the skirmish', () => {
  // The two raids above are fought in the Proving ground, where nothing costs
  // anything. This is a quick duel for Renown: seat 0 builds, ascends, trains
  // an army and raids, and seat 1 raids back, each with its Paragon. So the
  // same promises are checked for collectors, Wisps, the training queue,
  // survivors, rebuilding, a Paragon that comes home to a raid on its own
  // stronghold, and one that falls and comes back at its Sanctum.
  const script = createSkirmishScript();
  const seed = DEMO_REFERENCE.seed;
  // Long enough for both raids to end and for everything they broke to be
  // rebuilt: three minutes after the truce.
  const LENGTH = ticksFromMs(GAME_DATA.rules.match.quick.foundingMs) + 3600;

  it('builds, ascends, trains and raids, with no command refused, to a pinned checksum', () => {
    const sim = createSim(createSkirmishSetup(seed));
    const seen = new Set<string>();
    const paragonStrikes: SimEvent[] = [];
    const paragonFalls: SimEvent[] = [];
    for (let tick = 1; tick <= LENGTH; tick++) {
      for (const event of sim.step(commandsForTick(script, tick))) {
        seen.add(event.type);
        if (event.type === 'unitAttacked' && event.unitType === 'orrinVale') {
          paragonStrikes.push(event);
        }
        if (event.type === 'unitDied' && event.unitType === 'orrinVale') paragonFalls.push(event);
      }
    }
    expect(seen.has('commandRejected')).toBe(false);
    expect([...seen]).toEqual(
      expect.arrayContaining([
        'structurePlaced',
        'structureUpgradeStarted',
        'structureCompleted',
        'ascended',
        'squadTrained',
        'raidStarted',
        'sigilEarned',
        'lootTaken',
        'squadsReturned',
        'shieldRaised',
        'structureRebuilt',
        'paragonRevived',
      ]),
    );
    const [builder, rival] = sim.world.players;
    expect(builder).toMatchObject({ tier: 2, wispsBusy: 0, raid: null, training: [], healing: [] });
    // Its War Hall was upgraded to train the Cragback.
    expect(
      sim.world.structures.find(
        (structure) => structure.type === 'warHall' && structure.owner === 0,
      ),
    ).toMatchObject({ level: 2 });
    expect(builder!.renown).toBeGreaterThan(rival!.renown);
    expect(matchStandings(sim.world).map((standing) => standing.team)).toEqual([0, 1]);
    // Seat 0's Paragon came home from its raid alive, to seat 1's raid on its
    // own island, and seat 1's Paragon fell there to him. It is back at its
    // Sanctum by now.
    expect(paragonFalls).toMatchObject([{ owner: 1, island: 0, cause: 'slain' }]);
    const home = builder!.paragon!.unit;
    const fallen = paragonFalls[0];
    expect(home).not.toBeNull();
    expect(
      paragonStrikes.some(
        (strike) =>
          strike.type === 'unitAttacked' &&
          fallen?.type === 'unitDied' &&
          strike.unit === home &&
          strike.island === 0 &&
          strike.target === fallen.unit,
      ),
    ).toBe(true);
    expect(rival!.paragon).toMatchObject({ revivesTick: null });
    expect(rival!.paragon!.unit).not.toBeNull();
    // Both strongholds are whole again.
    expect(sim.world.raids.map((raid) => raid.phase)).toEqual(['ended', 'ended']);
    expect(sim.world.structures.every((structure) => structure.state === 'active')).toBe(true);
    expect(sim.checksum()).toMatchInlineSnapshot(`3282404964`);
  });

  it('carries on from a snapshot taken in the middle of anything', () => {
    // Wisps at work, a squad half trained and the Starheart ascending, a scout
    // under way, both raids at once, ruins being rebuilt and survivors healing.
    const stops = [100, 300, 700, 1250, 1700, 2300, 2700, 3500];
    const original = createSim(createSkirmishSetup(seed));
    const copies: Simulation[] = [];
    for (let tick = 1; tick <= LENGTH; tick++) {
      const commands = commandsForTick(script, tick);
      const events = original.step(commands);
      for (const copy of copies) expect(copy.step(commands)).toEqual(events);
      if (stops.includes(tick)) {
        const snapshot = original.snapshot();
        const copy = restoreSim(JSON.parse(JSON.stringify(snapshot)) as typeof snapshot);
        expect(copy.world).toEqual(original.world);
        copies.push(copy);
      }
    }
    expect(copies).toHaveLength(stops.length);
    for (const copy of copies) expect(copy.checksum()).toBe(original.checksum());
  });

  it('gives the same match whether or not it keeps its route maps', () => {
    const kept = createSim(createSkirmishSetup(seed));
    const fresh = createSim(createSkirmishSetup(seed), GAME_DATA, { keepRoutes: false });
    for (let tick = 1; tick <= LENGTH; tick++) {
      const commands = commandsForTick(script, tick);
      expect(fresh.step(commands)).toEqual(kept.step(commands));
    }
    expect(fresh.checksum()).toBe(kept.checksum());
  }, 15_000);

  it('keeps the whole state as plain whole-number data in rising id order', () => {
    const sim = createSim(createSkirmishSetup(seed));
    for (let tick = 1; tick <= LENGTH; tick++) {
      sim.step(commandsForTick(script, tick));
      const { structures, units, landings, projectiles, zones, raids } = sim.world;
      for (const list of [structures, units, landings, projectiles, zones, raids]) {
        for (let i = 1; i < list.length; i++) {
          expect(list[i]!.id).toBeGreaterThan(list[i - 1]!.id);
        }
      }
      if (tick % 25 !== 0) continue;
      expect(JSON.parse(JSON.stringify(sim.world))).toEqual(sim.world);
      for (const value of values(sim.world)) {
        if (typeof value !== 'number') continue;
        expect(Number.isSafeInteger(value)).toBe(true);
        expect(Object.is(value, -0)).toBe(false);
      }
    }
  });
});

describe('the trapped raid', () => {
  // None of the matches above has a trap or an Invocation Forge in it. This
  // one is a quick duel in which seat 0 prepares both Invocations at its Forge
  // while its squads walk into seat 1's Launch Plate and Snapmine, and seat 1
  // re-arms them when the raid is over. So the same promises are checked for
  // traps, the throw off the rim, the Forge's queue and re-arming.
  const seed = DEMO_REFERENCE.seed;
  const LENGTH = 2500;
  const RAIDERS_STARHEART = 1;
  const STARHEART = 3;

  const at = (type: string, tx: number, ty: number, facing: 0 | 1 | 2 | 3 = 0): StructureSetup => ({
    type,
    tile: { tx, ty },
    facing,
    level: 1,
  });

  function setup(): MatchSetup {
    return {
      seed,
      mode: 'duel',
      length: 'quick',
      players: [
        {
          team: 0,
          tier: 2,
          resources: { skystone: 0, aether: 600, starshards: 0 },
          layout: [at('starheart', 20, 20), at('invocationForge', 26, 20)],
          squads: [
            { unitType: 'kindling', count: 2 },
            { unitType: 'glintshot', count: 1 },
            { unitType: 'cragback', count: 1 },
          ],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: { skystone: 200, aether: 0, starshards: 0 },
          layout: [
            at('starheart', 20, 20),
            at('quarry', 26, 26),
            // South of the Starheart, on the way in from the southern rim.
            at('snapmine', 22, 9),
            // On the western edge of the build area, facing west, out over the rim.
            at('launchPlate', 6, 22, 2),
          ],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    };
  }

  const land = (unitType: string, x: number, y: number): Command => ({
    type: 'landSquad',
    unitType,
    at: { x: fixedFromMilli(x), y: fixedFromMilli(y) },
    firstTarget: { kind: 'structure', structure: STARHEART },
  });
  const cast = (invocation: string, x: number, y: number): Command => ({
    type: 'castInvocation',
    invocation,
    at: { x: fixedFromMilli(x), y: fixedFromMilli(y) },
    direction: null,
  });
  const moves: readonly (readonly [number, number, Command])[] = [
    // tick, seat, command
    [1, 0, { type: 'prepareInvocation', invocation: 'starstrike' }],
    [1, 0, { type: 'prepareInvocation', invocation: 'mendingLight' }],
    // From the west, over the Launch Plate.
    [5, 0, land('kindling', 3_000, 22_500)],
    // From the south, over the Snapmine.
    [5, 0, land('cragback', 22_500, 3_000)],
    [30, 0, land('glintshot', 22_500, 2_500)],
    [60, 0, land('kindling', 22_500, 2_500)],
    // Each Invocation takes ten seconds at the Forge, one after the other.
    [210, 0, cast('starstrike', 27_000, 27_000)],
    [410, 0, cast('mendingLight', 22_500, 18_000)],
    // The assault lasts 2400 ticks at the most.
    [2450, 1, { type: 'rearmTraps' }],
  ];
  const script: readonly TimedCommand[] = moves.map(([tick, player, command], i) => ({
    tick,
    command: { player, seq: i + 1, command },
  }));

  /** True for a trap that a raider has set off and that has yet to go off. */
  const fuseLit = (structure: StructureView): boolean =>
    GAME_DATA.structures.find((def) => def.id === structure.type)?.trap !== undefined &&
    structure.state === 'active' &&
    !structure.hidden;

  it('springs both traps, prepares and casts, and re-arms, to a pinned checksum', () => {
    const sim = createSim(setup());
    const seen = new Set<string>();
    const sprung: string[] = [];
    const fell: number[] = [];
    for (let tick = 1; tick <= LENGTH; tick++) {
      for (const event of sim.step(commandsForTick(script, tick))) {
        seen.add(event.type);
        if (event.type === 'trapSprung') sprung.push(event.structureType);
        if (event.type === 'unitDied' && event.cause === 'fell') fell.push(event.unit);
      }
    }
    expect(seen.has('commandRejected')).toBe(false);
    expect([...seen]).toEqual(
      expect.arrayContaining([
        'invocationPrepared',
        'invocationCast',
        'unitKnockedBack',
        'raidEnded',
        'trapsRearmed',
      ]),
    );
    expect(sprung.sort()).toEqual(['launchPlate', 'snapmine']);
    // The Launch Plate threw at least one Kindling off the western rim.
    expect(fell.length).toBeGreaterThan(0);

    const [raider] = sim.world.players;
    expect(raider).toMatchObject({ preparing: [], raid: null });
    expect(raider!.invocations.map((stock) => stock.count)).toEqual([0, 0]);
    // Both traps wait again, hidden, and nothing else of seat 1's waits on a Warden.
    const traps = sim.world.structures.filter((structure) => structure.owner === 1).slice(2);
    expect(traps).toHaveLength(2);
    for (const trap of traps) expect(trap).toMatchObject({ state: 'active', hidden: true });
    expect(sim.world.structures[RAIDERS_STARHEART - 1]!.state).toBe('active');
    expect(sim.checksum()).toMatchInlineSnapshot(`3211337531`);
  });

  it('carries on from a snapshot taken in the middle of anything', () => {
    // The Forge's queue half done, squads on their way in, and each trap in the
    // moment between being set off and going off.
    const stops = [3, 100, 205, 300, 2449];
    const lit = new Set<number>();
    const original = createSim(setup());
    const copies: Simulation[] = [];
    for (let tick = 1; tick <= LENGTH; tick++) {
      const commands = commandsForTick(script, tick);
      const events = original.step(commands);
      for (const copy of copies) expect(copy.step(commands)).toEqual(events);
      const justLit = original.world.structures.filter(
        (structure) => fuseLit(structure) && !lit.has(structure.id),
      );
      for (const structure of justLit) lit.add(structure.id);
      if (stops.includes(tick) || justLit.length > 0) {
        const snapshot = original.snapshot();
        const copy = restoreSim(JSON.parse(JSON.stringify(snapshot)) as typeof snapshot);
        expect(copy.world).toEqual(original.world);
        copies.push(copy);
      }
    }
    expect(lit.size).toBe(2);
    expect(copies.length).toBeGreaterThanOrEqual(stops.length + 1);
    for (const copy of copies) expect(copy.checksum()).toBe(original.checksum());
  });

  it('keeps the whole state as plain whole-number data', () => {
    const sim = createSim(setup());
    for (let tick = 1; tick <= LENGTH; tick++) {
      sim.step(commandsForTick(script, tick));
      if (tick % 25 !== 0 && !sim.world.structures.some(fuseLit)) continue;
      expect(JSON.parse(JSON.stringify(sim.world))).toEqual(sim.world);
      for (const value of values(sim.world)) {
        if (typeof value !== 'number') continue;
        expect(Number.isSafeInteger(value)).toBe(true);
        expect(Object.is(value, -0)).toBe(false);
      }
    }
  });
});

describe('the garrisoned stronghold', () => {
  // None of the matches above has a Garrison Hall or a Research Spire in it.
  // This one is a quick duel in which seat 0 researches the Kindling's second
  // level and raids seat 1, whose garrison comes out to meet the raiders,
  // fights them and goes back in. The game data has no second level of
  // anything yet, so this match brings its own.
  const seed = DEMO_REFERENCE.seed;
  const LENGTH = 2500;
  const STARHEART = 3;
  const KINDLING = GAME_DATA.units.find((def) => def.id === 'kindling')!;
  const HALL = GAME_DATA.structures.find((def) => def.id === 'garrisonHall')!;
  const data = dataWith({
    structures: { garrisonHall: { levels: [{ ...HALL.levels[0]!, garrisonCapacity: 20 }] } },
    units: {
      kindling: {
        levels: [
          KINDLING.levels[0]!,
          {
            hp: 100,
            damage: 16,
            cost: { aether: 50 },
            researchCost: { aether: 100 },
            researchMs: 5000,
          },
        ],
      },
    },
  });

  const at = (type: string, tx: number, ty: number): StructureSetup => ({
    type,
    tile: { tx, ty },
    facing: 0,
    level: 1,
  });

  function setup(): MatchSetup {
    return {
      seed,
      mode: 'duel',
      length: 'quick',
      players: [
        {
          team: 0,
          tier: 3,
          resources: { skystone: 0, aether: 100, starshards: 0 },
          layout: [at('starheart', 20, 20), at('researchSpire', 26, 20)],
          squads: [
            { unitType: 'kindling', count: 2 },
            { unitType: 'glintshot', count: 1 },
            { unitType: 'cragback', count: 1 },
          ],
          paragon: null,
        },
        {
          team: 1,
          tier: 3,
          resources: { skystone: 0, aether: 0, starshards: 0 },
          // The hall's door looks east, the way the raiders come.
          layout: [at('starheart', 20, 20), at('garrisonHall', 26, 20), at('quarry', 26, 26)],
          squads: [{ unitType: 'glintshot', count: 1 }],
          garrison: [
            { unitType: 'kindling', count: 2 },
            { unitType: 'cragback', count: 1 },
          ],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    };
  }

  const land = (unitType: string, x: number, y: number): Command => ({
    type: 'landSquad',
    unitType,
    at: { x: fixedFromMilli(x), y: fixedFromMilli(y) },
    firstTarget: { kind: 'structure', structure: STARHEART },
  });
  const moves: readonly (readonly [number, number, Command])[] = [
    // tick, seat, command
    [1, 0, { type: 'startResearch', subject: 'kindling' }],
    [5, 0, land('cragback', 41_000, 21_500)],
    // The research takes five seconds. These land at the second level.
    [120, 0, land('kindling', 41_000, 21_500)],
    [140, 0, land('glintshot', 41_000, 23_000)],
    [300, 0, land('kindling', 41_000, 20_000)],
    // The assault lasts 2400 ticks at the most. Then the hall takes one more squad.
    [2450, 1, { type: 'garrisonSquad', unitType: 'glintshot', host: 1 }],
  ];
  const script: readonly TimedCommand[] = moves.map(([tick, player, command], i) => ({
    tick,
    command: { player, seq: i + 1, command },
  }));

  it('researches, sallies, fights and goes back in, to a pinned checksum', () => {
    const sim = createSim(setup(), data);
    const seen = new Set<string>();
    const levels = new Set<number>();
    let sallied = 0;
    for (let tick = 1; tick <= LENGTH; tick++) {
      for (const event of sim.step(commandsForTick(script, tick))) {
        seen.add(event.type);
        if (event.type === 'garrisonSallied') sallied += event.units.length;
      }
      for (const unit of sim.world.units) {
        if (unit.kind === 'raider' && unit.type === 'kindling') levels.add(unit.level);
      }
    }
    expect(seen.has('commandRejected')).toBe(false);
    expect([...seen]).toEqual(
      expect.arrayContaining([
        'researchCompleted',
        'garrisonSallied',
        'raidEnded',
        'squadGarrisoned',
      ]),
    );
    // Two squads of Kindling and a Cragback came out.
    expect(sallied).toBe(2 * KINDLING.squadSize + 1);
    expect([...levels]).toEqual([2]);
    expect(sim.world.players[0]).toMatchObject({
      research: [{ subject: 'kindling', level: 2 }],
      researching: null,
    });
    // The garrison won. Seven Kindling lived: one whole squad, and two over.
    expect(sim.world.players[1]!.garrison).toMatchObject([
      { owner: 1, unitType: 'kindling', count: 1 },
      { owner: 1, unitType: 'cragback', count: 1 },
      { owner: 1, unitType: 'glintshot', count: 1 },
    ]);
    expect(sim.world.units.filter((unit) => unit.kind === 'defender')).toEqual([]);
    expect(sim.checksum()).toMatchInlineSnapshot(`1706514631`);
  });

  it('carries on from a snapshot taken in the middle of anything', () => {
    // The research half done, the garrison still inside, out fighting, and
    // back in with two Kindling waiting for a squad to join.
    const stops = [3, 50, 110, 2449];
    const original = createSim(setup(), data);
    const copies: Simulation[] = [];
    let out = false;
    for (let tick = 1; tick <= LENGTH; tick++) {
      const commands = commandsForTick(script, tick);
      const events = original.step(commands);
      for (const copy of copies) expect(copy.step(commands)).toEqual(events);
      // The tick they come out, and a while into the fight.
      const sallied = events.some((event) => event.type === 'garrisonSallied');
      if (sallied) stops.push(tick + 40);
      out ||= sallied;
      if (stops.includes(tick) || sallied) {
        const snapshot = original.snapshot();
        const copy = restoreSim(JSON.parse(JSON.stringify(snapshot)) as typeof snapshot, data);
        expect(copy.world).toEqual(original.world);
        copies.push(copy);
      }
    }
    expect(out).toBe(true);
    expect(copies).toHaveLength(6);
    for (const copy of copies) expect(copy.checksum()).toBe(original.checksum());
  });

  it('keeps the whole state as plain whole-number data in rising id order', () => {
    const sim = createSim(setup(), data);
    for (let tick = 1; tick <= LENGTH; tick++) {
      const events = sim.step(commandsForTick(script, tick));
      if (tick % 25 !== 0 && !events.some((event) => event.type === 'garrisonSallied')) continue;
      expect(JSON.parse(JSON.stringify(sim.world))).toEqual(sim.world);
      for (const value of values(sim.world)) {
        if (typeof value !== 'number') continue;
        expect(Number.isSafeInteger(value)).toBe(true);
        expect(Object.is(value, -0)).toBe(false);
      }
      const ids = sim.world.units.map((unit) => unit.id);
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
    }
  });
});
