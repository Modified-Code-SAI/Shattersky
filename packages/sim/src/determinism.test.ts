/**
 * The determinism test: the promise the whole multiplayer design rests on.
 *
 * The same setup and the same commands must give the same state on every
 * machine, tick for tick. These tests run the scripted Proving ground raid and
 * compare checksums. The pinned checksum also runs on the build server, which
 * is a different machine from any developer's, so a difference between
 * machines fails the build.
 */
import type { PlayerCommand, SimEvent, Simulation } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  DEMO_REFERENCE,
  commandsForTick,
  createDemoScript,
  createDemoSetup,
  runDemoReference,
  type TimedCommand,
} from './demo.ts';
import { createSim, restoreSim } from './sim.ts';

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
    expect(checksums[99]).toMatchInlineSnapshot(`530223499`);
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
