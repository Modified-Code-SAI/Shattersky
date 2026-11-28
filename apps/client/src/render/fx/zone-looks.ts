/**
 * How a power that lies on the ground looks while it lasts: its colour, and
 * the small weather inside it that tells one from another at a glance. A
 * Battle Hymn sends sparks of gold up, a Stasis hangs frost in the air, a
 * Lightstep lifts slow motes, a Veil is a low mist, and a Gust blows streaks
 * of wind the way it was aimed.
 *
 * The ring at a zone's edge and the glow within it are drawn by the flight
 * layer each frame. This file adds only what drifts inside.
 */
import type { Particles } from './particles.ts';

/** What drifts inside a zone. `none` for a zone whose cast show already does enough. */
export type Weather = 'none' | 'sparks' | 'frost' | 'float' | 'mist' | 'wind';

export interface ZoneLook {
  /** An ordinary sRGB hex colour, for the ring, the glow and the weather. */
  readonly colour: number;
  readonly weather: Weather;
}

/** The look of each zone, by the id of the power that made it. */
export const ZONE_LOOKS: Readonly<Record<string, ZoneLook>> = {
  // The mending powers already send motes up from their own shows.
  mendingLight: { colour: 0xb6f08a, weather: 'none' },
  mend: { colour: 0xb6f08a, weather: 'none' },
  ward: { colour: 0x9fd0ff, weather: 'none' },
  // A war song: warm gold, and sparks rising as if from a fire.
  battleHymn: { colour: 0xffc27a, weather: 'sparks' },
  // Time held still: pale ice blue, and frost that hangs in the air.
  stasis: { colour: 0xc4ecff, weather: 'frost' },
  // The air made light: pale violet, and motes that float slowly up.
  lightstep: { colour: 0xd6c8ff, weather: 'float' },
  // A hiding mist: soft grey lilac, low on the ground.
  veil: { colour: 0xc9c3dc, weather: 'mist' },
  // An aimed wind: pale green-white streaks blowing one way.
  gust: { colour: 0xdff3e6, weather: 'wind' },
};

/**
 * How many things drift up in a zone of three tiles across each second. A
 * larger zone has more, by its area, and a fading one fewer.
 */
const RATES: Readonly<Record<Weather, number>> = {
  none: 0,
  sparks: 9,
  frost: 10,
  float: 7,
  mist: 5,
  wind: 12,
};

/** A streak of wind is this many lights in a row, so far apart in tiles. */
const STREAK = 3;
const STREAK_GAP = 0.2;

/** The most started in one frame, however long the frame was. */
const MOST_AT_ONCE = 10;

/**
 * How many things to start in a zone this frame. `share` is the fraction of
 * one left over from frames before: it is carried so that a slow rate is
 * still met over time, and it is returned for the next frame.
 */
export function weatherDue(
  weather: Weather,
  radius: number,
  seconds: number,
  shown: number,
  share: number,
): { count: number; share: number } {
  const due = RATES[weather] * ((radius * radius) / 9) * Math.max(0, seconds) * shown + share;
  const count = Math.min(MOST_AT_ONCE, Math.floor(due));
  return { count, share: Math.min(1, due - count) };
}

/**
 * Starts `count` things of a zone's weather, each at a place of its own
 * inside the zone. `heading` is the way a wind blows, in radians from east
 * toward north.
 */
export function startWeather(
  particles: Particles,
  look: ZoneLook,
  x: number,
  z: number,
  radius: number,
  heading: number,
  count: number,
): void {
  const random = particles.random;
  const colour = look.colour;
  const aheadX = Math.cos(heading);
  const aheadZ = Math.sin(heading);
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    // The square root spreads them evenly over the zone, not bunched in its middle.
    const out = radius * 0.9 * Math.sqrt(random());
    let px = x + Math.cos(angle) * out;
    let pz = z + Math.sin(angle) * out;
    switch (look.weather) {
      case 'sparks':
        particles.light({
          x: px,
          y: 0.15 + random() * 0.35,
          z: pz,
          vx: (random() - 0.5) * 0.3,
          vy: 1.3 + random() * 0.8,
          vz: (random() - 0.5) * 0.3,
          size: 0.14 + random() * 0.1,
          grow: 0.04,
          life: 0.9 + random() * 0.5,
          colour,
          bright: 2.6,
        });
        break;
      case 'frost':
        particles.light({
          x: px,
          y: 0.3 + random() * 1.4,
          z: pz,
          vy: -0.12,
          size: 0.08 + random() * 0.07,
          grow: 0.02,
          life: 1.2 + random() * 0.6,
          colour: random() < 0.5 ? colour : 0xffffff,
          bright: 2.4,
        });
        break;
      case 'float':
        particles.light({
          x: px,
          y: 0.2 + random() * 0.6,
          z: pz,
          vy: 0.35 + random() * 0.25,
          size: 0.2 + random() * 0.12,
          grow: 0.12,
          life: 1.6 + random() * 0.6,
          colour,
          bright: 1.8,
          alpha: 0.8,
        });
        break;
      case 'mist':
        particles.dust({
          x: px,
          y: 0.35 + random() * 0.5,
          z: pz,
          vx: (random() - 0.5) * 0.25,
          vz: (random() - 0.5) * 0.25,
          size: 0.9 + random() * 0.5,
          grow: 1.7,
          life: 1.6 + random() * 0.6,
          colour,
          alpha: 0.2,
        });
        break;
      case 'wind': {
        // Set off upwind, so that a streak crosses the zone and not only its far half.
        px -= aheadX * radius * 0.5;
        pz -= aheadZ * radius * 0.5;
        const speed = 5 + random() * 2;
        if (i % 4 === 3) {
          particles.dust({
            x: px,
            y: 0.3 + random() * 0.3,
            z: pz,
            vx: aheadX * speed * 0.55,
            vz: aheadZ * speed * 0.55,
            size: 0.5 + random() * 0.3,
            grow: 1.1,
            life: 0.7 + random() * 0.3,
            colour: 0xe6dfcc,
            alpha: 0.18,
          });
          break;
        }
        // A streak: a short dash of lights in a row along the wind, brightest at its head.
        const y = 0.25 + random() * 1.0;
        const life = 0.4 + random() * 0.15;
        for (let k = 0; k < STREAK; k++) {
          particles.light({
            x: px - aheadX * k * STREAK_GAP,
            y,
            z: pz - aheadZ * k * STREAK_GAP,
            vx: aheadX * speed,
            vz: aheadZ * speed,
            size: 0.13 - k * 0.025,
            grow: 0.02,
            life,
            colour,
            bright: 2.2,
            alpha: 0.85 - k * 0.2,
          });
        }
        break;
      }
      case 'none':
        return;
    }
  }
}
