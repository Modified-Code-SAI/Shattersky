import { GAME_DATA } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import type { Particles, Spawn } from './particles.ts';
import {
  focusShare,
  powerFacts,
  showPower,
  showPowerFired,
  showPowerLanding,
  type Cast,
  type Later,
  type PowerFacts,
  type ShowTools,
} from './powers.ts';

/** Particles that are only written down, and a clock for the shows that wait their moment. */
function stage() {
  const lights: Spawn[] = [];
  const dust: Spawn[] = [];
  const waiting: { at: number; show: () => void }[] = [];
  let now = 0;
  const particles = {
    count: 0,
    random: () => 0.5,
    light: (spawn: Spawn) => lights.push(spawn),
    dust: (spawn: Spawn) => dust.push(spawn),
  } as unknown as Particles;
  const later: Later = (wait, show) => {
    waiting.push({ at: now + wait, show });
  };
  /** Lets time pass up to `until` seconds, showing whatever falls due on the way, in order. */
  const run = (until: number): void => {
    for (;;) {
      const due = waiting.filter((each) => each.at <= until).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      waiting.splice(waiting.indexOf(due), 1);
      now = due.at;
      due.show();
    }
    now = until;
  };
  const jolts: number[] = [];
  const tools: ShowTools = { particles, later, jolt: (_x, _z, amount) => jolts.push(amount) };
  return { tools, lights, dust, jolts, run };
}

const FACTS = powerFacts(GAME_DATA);

function factsOf(id: string): PowerFacts {
  const facts = FACTS.get(id);
  if (facts === undefined) throw new Error(`The game data has no power called ${id}.`);
  return facts;
}

/** A cast at (10, 20), aimed at (14, 20), by something 1 tile wide and 2 tall. */
function cast(id: string, holds = true): Cast {
  return {
    facts: factsOf(id),
    colour: 0x4f8fff,
    x: 10,
    z: 20,
    aimX: 14,
    aimZ: 20,
    size: 1,
    height: 2,
    holds: () => holds,
  };
}

const rings = (lights: readonly Spawn[]): Spawn[] => lights.filter((light) => light.ring === true);

/** The thing itself, or a failed test if it is missing. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Something the show should have made is missing.');
  return value;
}
const at = (spawn: Spawn, x: number, within = 0.01): boolean => Math.abs(spawn.x - x) <= within;

describe('what the shows know of each power', () => {
  it('is read from the game data, in seconds and tiles', () => {
    expect(factsOf('groundSlam')).toMatchObject({ behaviour: 'groundSlam', windup: 0.75 });
    expect(factsOf('groundSlam').radius).toBe(3.5);
    expect(factsOf('starstrike').fall).toBe(1);
    expect(factsOf('mendingLight').duration).toBe(8);
    expect(factsOf('titanform').radius).toBe(0);
    // Titanform makes him three times the size. No other power changes its caster's.
    expect(factsOf('titanform').grows).toBe(3);
    expect(factsOf('groundSlam').grows).toBe(1);
  });

  it('covers every power of every Paragon, every Invocation and every Warden power', () => {
    const ids = [
      ...GAME_DATA.paragons.flatMap((paragon) => paragon.powers.map((power) => power.id)),
      ...GAME_DATA.invocations.map((invocation) => invocation.id),
      ...GAME_DATA.wardenPowers.map((power) => power.id),
    ];
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(FACTS.has(id)).toBe(true);
  });
});

describe('a power being used', () => {
  it('has a show of its own for each of the eight rules built so far', () => {
    for (const id of [
      'boulderHurl',
      'groundSlam',
      'titanform',
      'starstrike',
      'mendingLight',
      'mend',
      'ward',
      'thunderclap',
    ]) {
      const { tools, lights, dust, run } = stage();
      expect(showPower(tools, cast(id), false)).toBe(true);
      run(10);
      expect(lights.length + dust.length).toBeGreaterThan(0);
    }
  });

  it('leaves a rule it does not know to the caller', () => {
    const { tools, lights, dust } = stage();
    const unknown = { ...cast('groundSlam'), facts: { ...factsOf('groundSlam'), behaviour: 'x' } };
    expect(showPower(tools, unknown, false)).toBe(false);
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });

  it('still shows the large strokes of a power when the air is full of particles', () => {
    const { tools, lights, run } = stage();
    showPower(tools, cast('thunderclap'), true);
    run(1);
    expect(rings(lights).length).toBeGreaterThan(0);
  });
});

describe('Ground Slam', () => {
  it('sends its shockwave when the wind-up ends, out to the edge of what it hits', () => {
    const { tools, lights, dust, run } = stage();
    showPower(tools, cast('groundSlam'), false);
    // While he winds up there is only the ring that closes on him.
    run(0.7);
    expect(dust).toEqual([]);
    expect(rings(lights)).toHaveLength(1);

    run(0.76);
    expect(dust.length).toBeGreaterThan(0);
    const wave = must(rings(lights)[1]);
    // It is centred on the Paragon, not on where anything was aimed.
    expect(at(wave, 10)).toBe(true);
    // A ring's bright band sits at about nine tenths of its size: on the edge of 3.5 tiles.
    expect((wave.grow ?? 0) * 0.88).toBeCloseTo(3.5, 0);
  });

  it('shows no shockwave if he was thrown or stunned before it was due', () => {
    const { tools, lights, dust, run } = stage();
    showPower(tools, cast('groundSlam', false), false);
    run(5);
    expect(dust).toEqual([]);
    expect(rings(lights)).toHaveLength(1);
  });
});

describe('Titanform', () => {
  it('gathers light on him through the wind-up and bursts when it ends', () => {
    const { tools, lights, run } = stage();
    showPower(tools, cast('titanform'), false);
    run(0.5);
    const gathering = lights.length;
    expect(gathering).toBeGreaterThan(1);
    expect(lights.every((light) => at(light, 10, 2.5))).toBe(true);
    run(1.01);
    // The burst is the brightest thing in the show.
    const burst = lights.slice(gathering);
    const brightest = Math.max(...burst.map((light) => light.bright ?? 1));
    expect(brightest).toBeGreaterThanOrEqual(4);
    // It is sized for what he has become, three times as tall, and not for
    // what he was: the glow sits about his new head, clear of his body.
    const glow = must(burst.find((light) => (light.bright ?? 1) >= 4));
    expect(glow.y).toBeCloseTo(6, 5);
    const thrown = must(rings(burst)[0]);
    expect(thrown.grow ?? 0).toBeGreaterThan(3);
  });
});

describe('Starstrike', () => {
  it('marks the ground where the star will fall, for as long as it falls', () => {
    const { tools, lights } = stage();
    showPower(tools, cast('starstrike'), false);
    const mark = must(rings(lights)[0]);
    expect(at(mark, 14)).toBe(true);
    expect(mark.life).toBe(1);
    // It closes in: smaller at its end than at its start.
    expect(mark.grow ?? mark.size).toBeLessThan(mark.size);
  });

  it('lands with light, dust and embers', () => {
    const { tools, lights, dust, run } = stage();
    expect(showPowerLanding(tools, factsOf('starstrike'), 14, 20, false)).toBe(true);
    run(1);
    expect(dust.length).toBeGreaterThan(8);
    expect(rings(lights)).toHaveLength(2);
    expect(Math.max(...lights.map((light) => light.bright ?? 1))).toBeGreaterThanOrEqual(7);
  });
});

describe('Mending Light, Mend and Ward', () => {
  it('keep showing for as long as they last, and then stop', () => {
    for (const id of ['mendingLight', 'mend', 'ward']) {
      const { tools, lights, run } = stage();
      const lasts = factsOf(id).duration;
      expect(lasts).toBeGreaterThan(1);
      showPower(tools, cast(id), false);
      const atOnce = lights.length;
      expect(atOnce).toBeGreaterThan(0);
      run(lasts * 0.5);
      const halfway = lights.length;
      expect(halfway).toBeGreaterThan(atOnce);
      run(lasts);
      const whole = lights.length;
      expect(whole).toBeGreaterThan(halfway);
      run(lasts + 30);
      expect(lights.length).toBe(whole);
    }
  });

  it('show on the building they are used on', () => {
    const { tools, lights, run } = stage();
    showPower(tools, cast('ward'), false);
    run(10);
    expect(lights.every((light) => at(light, 10, 1.5))).toBe(true);
  });

  it('send their motes up outside the building’s walls, where they can be seen', () => {
    for (const id of ['mend', 'ward']) {
      const { tools, lights, run } = stage();
      showPower(tools, cast(id), false);
      run(10);
      const rising = lights.filter((light) => (light.vy ?? 0) > 0);
      expect(rising.length).toBeGreaterThan(0);
      // The building is 1 tile wide, so its walls are half a tile from its middle.
      for (const mote of rising) {
        expect(Math.hypot(mote.x - 10, mote.z - 20)).toBeGreaterThan(0.5);
      }
    }
  });
});

describe('the camera', () => {
  it('shudders when a heavy power takes effect, and not while it is only wound up', () => {
    const { tools, jolts, run } = stage();
    showPower(tools, cast('groundSlam'), false);
    run(0.7);
    expect(jolts).toEqual([]);
    run(0.76);
    expect(jolts).toHaveLength(1);
  });

  it('is left alone if the caster was thrown before the blow fell', () => {
    const { tools, jolts, run } = stage();
    showPower(tools, cast('groundSlam', false), false);
    showPower(tools, cast('titanform', false), false);
    run(5);
    expect(jolts).toEqual([]);
  });

  it('shudders most for a star landing, and not at all for the gentle powers', () => {
    const jolt = (show: (tools: ShowTools) => void): number => {
      const { tools, jolts, run } = stage();
      show(tools);
      run(20);
      return jolts.reduce((sum, each) => sum + each, 0);
    };
    const star = jolt((tools) => showPowerLanding(tools, factsOf('starstrike'), 14, 20, false));
    const boulder = jolt((tools) => showPowerLanding(tools, factsOf('boulderHurl'), 14, 20, false));
    expect(star).toBeGreaterThan(boulder);
    expect(boulder).toBeGreaterThan(0);
    for (const id of ['mendingLight', 'mend', 'ward', 'starstrike']) {
      expect(jolt((tools) => showPower(tools, cast(id), false))).toBe(0);
    }
  });
});

describe('Thunderclap', () => {
  it('strikes where it is aimed with a bolt from high above', () => {
    const { tools, lights } = stage();
    showPower(tools, cast('thunderclap'), false);
    const bolt = lights.filter((light) => light.ring !== true && light.y > 2);
    expect(bolt.length).toBeGreaterThan(10);
    expect(Math.max(...bolt.map((light) => light.y))).toBeGreaterThan(8);
    // Each light of the bolt reaches the next, so it reads as a line and not as beads.
    const heights = bolt.map((light) => light.y).sort((a, b) => a - b);
    for (const [i, y] of heights.entries()) {
      const next = heights[i + 1];
      if (next !== undefined) expect(next - y).toBeLessThanOrEqual(must(bolt[0]).size * 1.01);
    }
    expect(bolt.every((light) => at(light, 14, 1.5))).toBe(true);
  });
});

describe('a shot coming down', () => {
  it('throws dust and chips where the boulder lands', () => {
    const { tools, lights, dust } = stage();
    expect(showPowerLanding(tools, factsOf('boulderHurl'), 14, 20, false)).toBe(true);
    expect(dust.length).toBeGreaterThan(5);
    expect(rings(lights)).toHaveLength(1);
  });

  it('is left to its plain sparks when it is no power’s shot', () => {
    const { tools, lights, dust } = stage();
    expect(showPowerLanding(tools, factsOf('ward'), 14, 20, false)).toBe(false);
    expect(lights).toEqual([]);
    expect(dust).toEqual([]);
  });
});

describe('the Invocations of the later tiers', () => {
  /**
   * A cast of an Invocation the game data may not hold yet, with the numbers
   * the simulation thread gave it: aimed at (14, 20), 3.5 tiles across.
   */
  function invocation(behaviour: string, heading: number | null = null): Cast {
    return {
      ...cast('starstrike'),
      facts: { behaviour, windup: 0, radius: 3.5, duration: 8, fall: 0, grows: 1 },
      heading,
    };
  }
  const SIX = ['battleHymn', 'stasis', 'tremor', 'lightstep', 'veil', 'gust'];

  it('has a show of its own for each of the six', () => {
    for (const behaviour of SIX) {
      const { tools, lights, dust, run } = stage();
      expect(showPower(tools, invocation(behaviour), false)).toBe(true);
      run(2);
      expect(lights.length + dust.length).toBeGreaterThan(0);
    }
  });

  it('marks the edge of every one that lies on the ground, where it is aimed', () => {
    for (const behaviour of SIX) {
      const { tools, lights, run } = stage();
      showPower(tools, invocation(behaviour), true);
      run(2);
      const edge = rings(lights).filter((light) => light.x === 14 && light.z === 20);
      expect(edge.length, behaviour).toBeGreaterThan(0);
    }
  });

  it('shakes the camera for a Tremor, twice, and not for the quiet ones', () => {
    const shaken = (behaviour: string): number[] => {
      const { tools, jolts, run } = stage();
      showPower(tools, invocation(behaviour), false);
      run(2);
      return jolts;
    };
    const tremor = shaken('tremor');
    expect(tremor).toHaveLength(2);
    expect(tremor[0]).toBeGreaterThan(tremor[1] ?? 0);
    for (const behaviour of ['battleHymn', 'stasis', 'lightstep', 'veil', 'gust']) {
      expect(shaken(behaviour)).toEqual([]);
    }
  });

  it('blows a Gust the way it was aimed', () => {
    for (const heading of [0, Math.PI / 2, Math.PI]) {
      const { tools, dust, run } = stage();
      showPower(tools, invocation('gust', heading), false);
      run(1);
      expect(dust.length).toBeGreaterThan(0);
      const way = { x: Math.cos(heading), z: Math.sin(heading) };
      for (const puff of dust) {
        expect((puff.vx ?? 0) * way.x + (puff.vz ?? 0) * way.z).toBeGreaterThan(0);
      }
    }
  });
});

describe('how far a beam that grows on one raider has grown', () => {
  const sunlance = GAME_DATA.structures.find((one) => one.id === 'sunlance');
  const repeater = GAME_DATA.structures.find((one) => one.id === 'aetherRepeater');

  it('starts at nothing on its first strike and is strongest from its seventh', () => {
    expect(focusShare(sunlance, 'single', 1)).toBe(0);
    expect(focusShare(sunlance, 'single', 4)).toBeCloseTo(0.5, 6);
    expect(focusShare(sunlance, 'single', 7)).toBe(1);
    expect(focusShare(sunlance, 'single', 12)).toBe(1);
    expect(focusShare(sunlance, 'single', 0)).toBe(0);
  });

  it('never grows a beam whose weapon in its mode does not, or a structure with no such beam', () => {
    expect(focusShare(sunlance, 'split', 5)).toBe(0);
    expect(focusShare(repeater, 'longReach', 5)).toBe(0);
    expect(focusShare(undefined, null, 5)).toBe(0);
  });
});

describe('Vessa Kirin’s powers', () => {
  it('has a show of its own for each of her three', () => {
    for (const id of ['lightningDash', 'staticField', 'tempestRun']) {
      const { tools, lights, run } = stage();
      expect(showPower(tools, cast(id), false), id).toBe(true);
      run(2);
      expect(lights.length, id).toBeGreaterThan(0);
    }
  });

  it('marks the line of a Lightning Dash on the ground, from her to where she aims, while she gathers herself', () => {
    const { tools, lights } = stage();
    showPower(tools, cast('lightningDash'), false);
    const marks = lights.filter((light) => light.flat === true && light.ring !== true);
    expect(marks.length).toBeGreaterThan(3);
    for (const mark of marks) {
      expect(mark.x).toBeGreaterThan(10);
      expect(mark.x).toBeLessThan(14);
      expect(mark.z).toBeCloseTo(20, 6);
      // Gone by the time she has gone, a moment after her wind-up.
      expect(mark.life).toBeLessThanOrEqual(factsOf('lightningDash').windup + 0.12 + 1e-9);
    }
  });

  it('bursts a Static Field out to its edge as her wind-up ends, and not if she was stopped first', () => {
    const facts = factsOf('staticField');
    const edge = (lights: readonly Spawn[]): Spawn[] =>
      rings(lights).filter((light) => (light.grow ?? 0) > facts.radius);
    const shown = stage();
    showPower(shown.tools, cast('staticField'), false);
    shown.run(facts.windup - 0.01);
    expect(edge(shown.lights)).toEqual([]);
    shown.run(facts.windup + 0.01);
    expect(edge(shown.lights).length).toBe(1);
    expect(at(must(edge(shown.lights)[0]), 10)).toBe(true);

    const stopped = stage();
    showPower(stopped.tools, cast('staticField', false), false);
    stopped.run(2);
    expect(edge(stopped.lights)).toEqual([]);
  });

  it('draws the storm in to her before a Tempest Run', () => {
    const { tools, lights, run } = stage();
    showPower(tools, cast('tempestRun'), false);
    run(factsOf('tempestRun').windup);
    const inward = lights.filter((light) => {
      const ox = light.x - 10;
      const oz = light.z - 20;
      return Math.hypot(ox, oz) > 1 && ox * (light.vx ?? 0) + oz * (light.vz ?? 0) < 0;
    });
    expect(inward.length).toBeGreaterThan(5);
  });
});

describe('Isolde Wren’s powers', () => {
  it('has a show of its own for each of her three', () => {
    for (const id of ['gravityWell', 'wreckageHurl', 'skyfall']) {
      const { tools, lights, run } = stage();
      expect(showPower(tools, cast(id), false), id).toBe(true);
      run(3);
      expect(lights.length, id).toBeGreaterThan(0);
    }
  });

  it('marks a Gravity Well where she aims, and opens it with light rushing in to its middle', () => {
    const facts = factsOf('gravityWell');
    const { tools, lights, run } = stage();
    showPower(tools, cast('gravityWell'), false);
    const mark = rings(lights).find((light) => at(light, 14));
    // A ring that closes on the spot through her wind-up.
    expect(mark?.life).toBeCloseTo(facts.windup, 6);
    expect(must(mark).grow ?? 0).toBeLessThan(must(mark).size);
    const before = lights.length;
    run(facts.windup);
    const opened = lights.slice(before);
    expect(rings(opened).some((light) => at(light, 14))).toBe(true);
    const inward = opened.filter((light) => {
      const ox = light.x - 14;
      const oz = light.z - 20;
      return Math.hypot(ox, oz) > 0.5 && ox * (light.vx ?? 0) + oz * (light.vz ?? 0) < 0;
    });
    expect(inward.length).toBeGreaterThan(5);
  });

  it('opens no well if she was stopped before her wind-up ended', () => {
    const { tools, lights, run } = stage();
    showPower(tools, cast('gravityWell', false), false);
    const before = lights.length;
    run(3);
    expect(rings(lights.slice(before))).toEqual([]);
  });

  it('marks where a Skyfall will land from her cast until the boulder comes down', () => {
    const facts = factsOf('skyfall');
    const { tools, lights } = stage();
    showPower(tools, cast('skyfall'), false);
    const closing = rings(lights).filter(
      (light) => at(light, 14) && (light.grow ?? 0) < light.size,
    );
    expect(closing.map((light) => light.life)).toContain(facts.windup + facts.fall);
  });

  it('crashes the Hurl’s wreckage and the Skyfall’s boulder down with dust, the Skyfall the harder', () => {
    const hurl = stage();
    expect(showPowerLanding(hurl.tools, factsOf('wreckageHurl'), 5, 5, false)).toBe(true);
    hurl.run(2);
    const fall = stage();
    expect(showPowerLanding(fall.tools, factsOf('skyfall'), 5, 5, false)).toBe(true);
    fall.run(2);
    expect(hurl.dust.length).toBeGreaterThan(5);
    expect(fall.dust.length).toBeGreaterThan(hurl.dust.length);
    expect(Math.max(...fall.jolts)).toBeGreaterThan(Math.max(...hurl.jolts));
  });

  it('shows the wreckage tearing free where it leaves, over its ruin, and nothing for a shot from the caster’s hands', () => {
    const { tools, lights, dust } = stage();
    expect(showPowerFired(tools, factsOf('wreckageHurl'), 3, 3, 7, false)).toBe(true);
    expect(lights.some((light) => light.x === 3 && light.y === 3 && light.z === 7)).toBe(true);
    // Dust falls from it to the ruin below.
    expect(dust.some((puff) => (puff.vy ?? 0) < 0)).toBe(true);
    const thrown = stage();
    expect(showPowerFired(thrown.tools, factsOf('boulderHurl'), 3, 3, 7, false)).toBe(false);
    expect(thrown.lights).toEqual([]);
  });
});

describe('Sol Maren’s powers', () => {
  /** The size a ring grows to, that reaches the edge of an area this far across from its middle. */
  const edgeOf = (radius: number): number => radius * 1.12;

  it('has a show of its own for each of her three', () => {
    for (const id of ['hardlightWall', 'radiance', 'dawnbreak']) {
      const { tools, lights, run } = stage();
      expect(showPower(tools, cast(id), false), id).toBe(true);
      run(3);
      expect(lights.length, id).toBeGreaterThan(0);
    }
  });

  it('marks where her wall will stand, and draws light up its edge as it goes up', () => {
    const facts = factsOf('hardlightWall');
    const { tools, lights, run } = stage();
    showPower(tools, cast('hardlightWall'), false);
    const mark = rings(lights).find((light) => at(light, 14));
    expect(mark?.life).toBeCloseTo(facts.windup, 6);
    expect(must(mark).grow ?? 0).toBeLessThan(must(mark).size);
    const before = lights.length;
    run(facts.windup);
    const raised = lights.slice(before);
    // A ring to the wall's foot, and sparks shooting up from all round its edge.
    expect(rings(raised).some((light) => light.grow === edgeOf(facts.radius))).toBe(true);
    const climbing = raised.filter((light) => {
      const out = Math.hypot(light.x - 14, light.z - 20);
      return Math.abs(out - facts.radius) < 0.01 && (light.vy ?? 0) > 2;
    });
    expect(climbing.length).toBeGreaterThan(8);
  });

  it('pulses a Radiance out from her to the edge of all it heals, when her wind-up ends', () => {
    const facts = factsOf('radiance');
    const { tools, lights, run } = stage();
    showPower(tools, cast('radiance'), false);
    expect(rings(lights).some((light) => light.grow === edgeOf(facts.radius))).toBe(false);
    run(facts.windup);
    const out = rings(lights).find((light) => light.grow === edgeOf(facts.radius));
    // From her, where she stands, and not where she might have aimed.
    expect(out !== undefined && at(out, 10)).toBe(true);
  });

  it('breaks the dawn round her with a column of light out of the sky', () => {
    const facts = factsOf('dawnbreak');
    const { tools, lights, run } = stage();
    showPower(tools, cast('dawnbreak'), false);
    const before = lights.length;
    run(facts.windup);
    const broke = lights.slice(before);
    expect(rings(broke).some((light) => at(light, 10) && light.grow === edgeOf(facts.radius))).toBe(
      true,
    );
    const column = broke.filter((light) => at(light, 10) && light.z === 20 && light.y > 4);
    expect(column.length).toBeGreaterThan(3);
  });

  it('shows none of the three if she was stopped before her wind-up ended', () => {
    for (const id of ['hardlightWall', 'radiance', 'dawnbreak']) {
      const facts = factsOf(id);
      const { tools, lights, run } = stage();
      showPower(tools, cast(id, false), false);
      const before = lights.length;
      run(3);
      const after = lights.slice(before);
      expect(
        rings(after).some((light) => light.grow === edgeOf(facts.radius)),
        id,
      ).toBe(false);
    }
  });
});
