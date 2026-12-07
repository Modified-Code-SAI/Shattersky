/**
 * How a power that lies on the ground looks while it lasts: its colour, and
 * the small weather inside it that tells one from another at a glance. A
 * Battle Hymn sends sparks of gold up, a Stasis hangs frost in the air, a
 * Lightstep lifts slow motes, a Veil is a low mist, a Gust blows streaks
 * of wind the way it was aimed, a Whirlwind Snare's wind turns round its
 * middle and draws in toward it, a Phantom Cage that has let its phantoms
 * out breathes pale spectral motes up while they last, and Vessa Kirin's
 * Static Field crackles with small sparks that jump and are gone, Isolde
 * Wren's Gravity Well draws violet motes in to its middle, with ripples that
 * close on it, and Sol Maren's Dawnbreak lifts warm motes of morning light,
 * with glints of sun among them.
 *
 * The ring at a zone's edge and the glow within it are drawn by the flight
 * layer each frame, and so is the wall of a zone that stands as one, such as
 * Sol Maren's Hardlight Wall (`hardlight.ts`). This file adds only what drifts
 * inside.
 */
import type { Particles } from './particles.ts';

/** What drifts inside a zone. `none` for a zone whose cast show already does enough. */
export type Weather =
  'none' | 'sparks' | 'frost' | 'float' | 'mist' | 'wind' | 'swirl' | 'crackle' | 'pull' | 'dawn';

export interface ZoneLook {
  /** An ordinary sRGB hex colour, for the ring, the glow and the weather. */
  readonly colour: number;
  readonly weather: Weather;
  /**
   * How tall the wall of light that stands round its edge is, in tiles, for a
   * zone that is a wall. Left out for one that only lies on the ground.
   */
  readonly wall?: number;
}

/**
 * The pale spectral teal of the Phantom Cage and the phantoms it lets out: a
 * cold, unearthly light that no living troop, power or weather wears.
 */
export const PHANTOM = 0xa6f2e4;

/**
 * Vessa Kirin's blue-white, the colour of her streaks and of her Static
 * Field: whiter than the Ambush Coil's storm blue, so that her lightning reads
 * as hers.
 */
export const STORM = 0xd2e4ff;

/** Isolde Wren's violet: weight bent out of true. Her motes, her well, her Hurl and her Skyfall. */
export const GRAVITY = 0xb48cff;

/**
 * Sol Maren's gold: the warm light of early morning. Her ray, her Radiance
 * and her Dawnbreak.
 */
export const DAWN = 0xffd690;

/** Her Hardlight Wall: a paler, harder gold, light made solid. */
export const HARDLIGHT = 0xffe3a6;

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
  // A trap's whirlwind: pale green-white streaks and dust turning round its middle.
  whirlwindSnare: { colour: 0xdfeed8, weather: 'swirl' },
  // A trap's spectral defenders are out: pale teal motes float up from the cage.
  phantomCage: { colour: PHANTOM, weather: 'float' },
  // Vessa Kirin's field: blue-white, and the air crackling with small sparks.
  staticField: { colour: STORM, weather: 'crackle' },
  // Isolde Wren's well: violet, and everything in it drawn in to its middle.
  gravityWell: { colour: GRAVITY, weather: 'pull' },
  // Sol Maren's wall: a ring of hard gold light standing round its edge. It
  // is open to the sky, so nothing drifts inside it.
  hardlightWall: { colour: HARDLIGHT, weather: 'none', wall: 3.2 },
  // Her Dawnbreak: morning light, warm motes rising, and glints of sun.
  dawnbreak: { colour: DAWN, weather: 'dawn' },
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
  swirl: 34,
  crackle: 40,
  pull: 16,
  dawn: 12,
};

/** A streak of wind is this many lights in a row, so far apart in tiles. */
const STREAK = 3;
const STREAK_GAP = 0.2;

/** How fast a whirlwind's streaks turn round its middle, and draw in toward it, in tiles a second. */
const SWIRL_SPEED = 4.5;
const SWIRL_IN = 1.2;

/** A crackle is this many sparks, each a jump of this many tiles from the last. */
const CRACKLE = 3;
const CRACKLE_JUMP = 0.18;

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
        if (random() < 0.25) {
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
      case 'swirl': {
        // A streak runs along the turn, every one the same way round, and a
        // little in toward the middle, so the wind spirals in. Its lights are
        // short-lived, so each straight dash reads as a piece of the curve.
        const ox = px - x;
        const oz = pz - z;
        const out = Math.hypot(ox, oz);
        if (out < 0.15) break;
        const inX = -ox / out;
        const inZ = -oz / out;
        // Along the turn: a quarter turn from pointing in.
        const turnX = -inZ;
        const turnZ = inX;
        const speed = SWIRL_SPEED * (0.8 + random() * 0.4);
        const vx = turnX * speed + inX * SWIRL_IN;
        const vz = turnZ * speed + inZ * SWIRL_IN;
        const y = 0.2 + random() * 1.3;
        if (random() < 1 / 3) {
          particles.dust({
            x: px,
            y: 0.25 + random() * 0.3,
            z: pz,
            vx: vx * 0.6,
            vy: 0.3,
            vz: vz * 0.6,
            size: 0.55 + random() * 0.3,
            grow: 1.1,
            life: 0.6 + random() * 0.3,
            colour: 0xe6dfcc,
            alpha: 0.3,
          });
          break;
        }
        const life = 0.38 + random() * 0.14;
        for (let k = 0; k < STREAK; k++) {
          particles.light({
            x: px - turnX * k * STREAK_GAP,
            y: y - 0.04 * k,
            z: pz - turnZ * k * STREAK_GAP,
            vx,
            vy: 0.35,
            vz,
            size: 0.16 - k * 0.03,
            grow: 0.02,
            life,
            colour,
            bright: 2.2,
            alpha: 0.85 - k * 0.2,
          });
        }
        break;
      }
      case 'crackle': {
        // A crackle: a few tiny sparks in a crooked row, here and gone in a
        // blink, now low over the grass and now as high as a defense's head.
        let cx = px;
        let cy = 0.2 + random() * 1.8;
        let cz = pz;
        const life = 0.12 + random() * 0.1;
        for (let k = 0; k < CRACKLE; k++) {
          particles.light({
            x: cx,
            y: cy,
            z: cz,
            size: 0.16 - k * 0.03,
            grow: 0.06,
            life: life + k * 0.02,
            colour: k === 0 ? 0xffffff : colour,
            bright: 4,
          });
          const turn = random() * Math.PI * 2;
          cx += Math.cos(turn) * CRACKLE_JUMP;
          cz += Math.sin(turn) * CRACKLE_JUMP;
          cy += (random() - 0.5) * CRACKLE_JUMP;
        }
        break;
      }
      case 'pull': {
        // Now and then a ripple closes on the middle, as if the ground were drawn in.
        if (random() < 1 / 6) {
          particles.light({
            x,
            y: 0.1,
            z,
            size: radius * 0.95,
            grow: radius * 0.12,
            life: 0.9,
            colour,
            bright: 1.6,
            alpha: 0.5,
            flat: true,
            ring: true,
          });
          break;
        }
        // A mote drawn in to the middle, on a slow curve, and sinking a little
        // as it goes: it reaches the middle as it fades.
        const ox = x - px;
        const oz = z - pz;
        const life = 0.7 + random() * 0.4;
        const y = 0.3 + random() * 1.4;
        particles.light({
          x: px,
          y,
          z: pz,
          vx: (ox - oz * 0.35) / life,
          vy: -y * 0.4,
          vz: (oz + ox * 0.35) / life,
          size: 0.16 + random() * 0.08,
          grow: 0.05,
          life,
          colour: random() < 0.25 ? 0xe8dcff : colour,
          bright: 2.4,
        });
        break;
      }
      case 'dawn': {
        // Now and then a glint of sun catches the air: a small star that
        // swells and is gone.
        if (random() < 0.25) {
          particles.light({
            x: px,
            y: 0.4 + random() * 1.8,
            z: pz,
            size: 0.08,
            grow: 0.34,
            life: 0.22 + random() * 0.1,
            colour: 0xfff6e0,
            bright: 4,
          });
          break;
        }
        // The rest are warm motes of morning light, rising slowly and
        // swaying a little as they go.
        particles.light({
          x: px,
          y: 0.1 + random() * 0.5,
          z: pz,
          vx: (random() - 0.5) * 0.2,
          vy: 0.5 + random() * 0.35,
          vz: (random() - 0.5) * 0.2,
          size: 0.17 + random() * 0.08,
          grow: 0.06,
          life: 1.6 + random() * 0.6,
          colour: random() < 0.3 ? 0xfff2d2 : colour,
          bright: 2.3,
          alpha: 0.85,
        });
        break;
      }
      case 'none':
        return;
    }
  }
}
