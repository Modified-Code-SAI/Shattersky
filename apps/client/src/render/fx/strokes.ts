/**
 * The few strokes every effect is painted with: a ring racing over the
 * ground, a spray of sparks, a few puffs of dust, motes drifting up, a burst
 * of light.
 *
 * Each one only asks the particle system for lights and dust, so the shows
 * built from them cost nothing but particles.
 */
import type { Particles } from './particles.ts';

/** A ring of light that races outward over the ground and fades. */
export function ring(
  particles: Particles,
  x: number,
  z: number,
  radius: number,
  colour: number,
  life: number,
): void {
  particles.light({
    x,
    y: 0.08,
    z,
    size: radius * 0.25,
    grow: radius,
    life,
    colour,
    bright: 2.4,
    alpha: 0.9,
    flat: true,
    ring: true,
  });
}

/** A ring that starts wide and draws in to a point: something is about to happen here. */
export function closingRing(
  particles: Particles,
  x: number,
  z: number,
  radius: number,
  colour: number,
  life: number,
): void {
  particles.light({
    x,
    y: 0.08,
    z,
    size: radius,
    grow: radius * 0.12,
    life,
    colour,
    bright: 2.2,
    alpha: 0.85,
    flat: true,
    ring: true,
  });
}

/** Bright flecks thrown outward, pulled down by their weight. */
export function sparks(
  particles: Particles,
  x: number,
  y: number,
  z: number,
  count: number,
  colour: number,
  speed: number,
  size: number,
): void {
  const random = particles.random;
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const rise = 0.3 + random() * 0.9;
    const fast = speed * (0.45 + random() * 0.75);
    particles.light({
      x,
      y,
      z,
      vx: Math.cos(angle) * fast,
      vy: rise * fast,
      vz: Math.sin(angle) * fast,
      size: size * (0.7 + random() * 0.7),
      grow: size * 0.2,
      life: 0.3 + random() * 0.35,
      colour,
      bright: 2.8,
      gravity: 14,
    });
  }
}

/** A few soft puffs of dust. */
export function puffs(
  particles: Particles,
  x: number,
  y: number,
  z: number,
  count: number,
  size: number,
  colour: number,
  alpha: number,
): void {
  const random = particles.random;
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    particles.dust({
      x,
      y,
      z,
      vx: Math.cos(angle) * 0.6,
      vy: 0.35 + random() * 0.4,
      vz: Math.sin(angle) * 0.6,
      size: size * 0.6,
      grow: size * (1.6 + random()),
      life: 0.7 + random() * 0.5,
      colour,
      alpha,
      drag: 1.8,
    });
  }
}

/** Dust thrown outward in a crown, low over the ground, from a circle of a given size. */
export function dustCrown(
  particles: Particles,
  x: number,
  z: number,
  from: number,
  speed: number,
  count: number,
  colour: number,
): void {
  const random = particles.random;
  for (let i = 0; i < count; i++) {
    const angle = ((i + random() * 0.6) / count) * Math.PI * 2;
    const fast = speed * (0.75 + random() * 0.5);
    particles.dust({
      x: x + Math.cos(angle) * from,
      y: 0.2,
      z: z + Math.sin(angle) * from,
      vx: Math.cos(angle) * fast,
      vy: 0.5 + random() * 0.6,
      vz: Math.sin(angle) * fast,
      size: 0.5,
      grow: 1.5 + random() * 0.7,
      life: 0.9 + random() * 0.5,
      colour,
      alpha: 0.6,
      drag: 2.6,
      gravity: -0.3,
    });
  }
}

/**
 * Motes of light drifting up from somewhere inside a circle. `inner` keeps
 * them out of its middle, as a share of the radius: for a building, whose
 * walls would hide any that rose inside it.
 */
export function motes(
  particles: Particles,
  x: number,
  z: number,
  radius: number,
  count: number,
  colour: number,
  height = 0.6,
  inner = 0,
): void {
  const random = particles.random;
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    // The square root spreads them evenly over the circle, not bunched in its middle.
    const out = radius * Math.sqrt(inner * inner + (1 - inner * inner) * random());
    particles.light({
      x: x + Math.cos(angle) * out,
      y: 0.2 + random() * height,
      z: z + Math.sin(angle) * out,
      vy: 0.9 + random() * 0.9,
      size: 0.2 + random() * 0.14,
      grow: 0.07,
      life: 1.0 + random() * 0.7,
      colour,
      bright: 2.6,
    });
  }
}

/**
 * A burst of light: a hot heart inside a wide soft glow that outlasts it.
 * `radius` is how far the glow reaches, and `bright` is the heart's.
 */
export function flash(
  particles: Particles,
  x: number,
  y: number,
  z: number,
  radius: number,
  colour: number,
  bright: number,
  life: number,
): void {
  particles.light({ x, y, z, size: radius * 0.2, grow: radius * 0.5, life, colour, bright });
  particles.light({
    x,
    y,
    z,
    size: radius * 0.5,
    grow: radius,
    life: life * 1.6,
    colour,
    bright: Math.min(1.4, bright * 0.3),
    alpha: 0.5,
  });
}

/** How a breath or a wind that fans out over the ground is painted. */
export interface FanLook {
  /** The colour of the mist or dust that rolls out. */
  readonly colour: number;
  /** How many puffs of it there are, and how see-through they are. */
  readonly puffs: number;
  readonly alpha: number;
  /** How wide a puff has spread by the time it fades, in tiles. */
  readonly spread: number;
  /** How long the fan takes to cross its ground, in seconds. */
  readonly life: number;
  /** Bright flecks carried along in it: how many, and their colour. */
  readonly flecks: number;
  readonly fleckColour: number;
  /** How brightly the struck ground is lit for a moment. 0 leaves it unlit. */
  readonly wash: number;
}

/**
 * A place inside a fan, measured from its point: `along` the way it goes and
 * `across` it, in tiles. `far` is how far out, from 0 at the point to 1 at
 * the far end, and `side` is where between its two edges, from -1 to 1.
 */
export function fanPlace(
  far: number,
  side: number,
  length: number,
  width: number,
): { along: number; across: number } {
  // The fan is a point at its start and `width` wide at its far end.
  return { along: far * length, across: side * far * width * 0.5 };
}

/** How fast something slowed by `drag` must set off to cover `distance` in `life` seconds. */
function speedToCover(distance: number, life: number, drag: number): number {
  return (distance * drag) / (1 - Math.exp(-drag * life));
}

/**
 * A breath that leaves a point and rolls out over the ground in a fan. The
 * point may be up in the air, as a flyer's mouth is: the fan on the ground
 * starts right under it. Every puff is sent to a place of its own in the
 * fan, so the whole of the ground that was struck is covered for a moment
 * and nothing beyond it is.
 *
 * `angle` is the way it goes, in radians from east toward north. `busy`
 * leaves out the flecks, when the screen is already full.
 */
export function fan(
  particles: Particles,
  x: number,
  y: number,
  z: number,
  angle: number,
  length: number,
  width: number,
  look: FanLook,
  busy = false,
): void {
  const random = particles.random;
  const ahead = { x: Math.cos(angle), z: Math.sin(angle) };
  const aside = { x: -ahead.z, z: ahead.x };
  // Slowed hard, so it bursts from the mouth and is most of the way in a tenth of a second.
  const drag = 6;
  // The speed that brings something from the mouth to a place in the fan by the end of its life.
  const send = (
    far: number,
    side: number,
    height: number,
    life: number,
  ): [number, number, number] => {
    const place = fanPlace(far, side, length, width);
    const k = speedToCover(1, life, drag);
    return [
      (ahead.x * place.along + aside.x * place.across) * k,
      (height - y) * k,
      (ahead.z * place.along + aside.z * place.across) * k,
    ];
  };
  for (let i = 0; i < look.puffs; i++) {
    // The square root spreads them evenly over the fan's ground, not bunched at its point.
    const far = Math.sqrt((i + 0.3 + random() * 0.7) / look.puffs);
    const life = look.life * (1.1 + random() * 0.5);
    const [vx, vy, vz] = send(far, random() * 2 - 1, 0.3, life);
    particles.dust({
      x,
      y,
      z,
      vx,
      vy,
      vz,
      size: look.spread * 0.18,
      grow: look.spread * (0.8 + random() * 0.4),
      life,
      colour: look.colour,
      alpha: look.alpha,
      drag,
    });
  }
  if (look.wash > 0) {
    // The ground it struck lights up from the point outward.
    for (const far of [0.4, 0.7, 0.95]) {
      const place = fanPlace(far, 0, length, width);
      particles.light({
        x: x + ahead.x * place.along,
        y: 0.08,
        z: z + ahead.z * place.along,
        size: far * width * 0.2,
        grow: far * width * 0.55,
        life: look.life * (0.5 + far * 0.6),
        colour: look.fleckColour,
        bright: look.wash,
        alpha: 0.55,
        flat: true,
      });
    }
  }
  if (busy) return;
  for (let i = 0; i < look.flecks; i++) {
    const far = Math.sqrt(0.2 + 0.8 * random());
    const life = look.life * (0.7 + random() * 0.5);
    const [vx, vy, vz] = send(far, random() * 2 - 1, 0.15 + random() * 0.5, life);
    particles.light({
      x,
      y,
      z,
      vx,
      vy,
      vz,
      size: 0.09 + random() * 0.08,
      life,
      colour: look.fleckColour,
      bright: 2.6,
      drag,
    });
  }
}
