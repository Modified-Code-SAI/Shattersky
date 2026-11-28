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
