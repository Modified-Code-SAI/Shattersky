/**
 * Decides what the eye sees when something happens in the simulation: the
 * dust of a landing, the sparks of a blow, the cloud of a falling tower.
 *
 * It only listens to events and asks the particle system for puffs and
 * sparks. It keeps to a budget, so a battle of hundreds does not bury the
 * picture, or the graphics card, in effects.
 */
import { angleToRadians, type SimEvent } from '@shattersky/protocol';
import { Vector3 } from 'three/webgpu';
import { toFloat } from '../coords.ts';
import { SHOT_LOOKS } from '../entities/flight.ts';
import { TEAM_COLOURS } from '../materials/surface.ts';
import type { Debris } from './debris.ts';
import type { Particles } from './particles.ts';

/** Where things are, for effects that happen on something rather than at a spot. */
export interface EffectLookup {
  /** The middle of a structure, how big it is and whether it is a piece of wall. Null if it is not drawn. */
  structure(
    id: number,
    out: Vector3,
  ): { width: number; depth: number; height: number; wall: boolean } | null;
  /** The middle of a unit. Null if it is not drawn. */
  unit(id: number, out: Vector3): Vector3 | null;
  /** Whether a unit walks home when a raid ends: a garrison troop. The rest fly. */
  walksHome(id: number): boolean;
}

/** Small effects are skipped once this many particles are alive. */
const BUSY = 700;
const DUST = 0xb9a98a;
const STONE_DUST = 0xc9bfae;
const _at = new Vector3();

export class EffectDirector {
  readonly #particles: Particles;
  readonly #debris: Debris;
  readonly #lookup: EffectLookup;
  readonly #island: number;

  constructor(particles: Particles, debris: Debris, lookup: EffectLookup, island: number) {
    this.#particles = particles;
    this.#debris = debris;
    this.#lookup = lookup;
    this.#island = island;
  }

  onEvent(event: SimEvent): void {
    if (!('island' in event) || event.island !== this.#island) return;
    const busy = this.#particles.count > BUSY;
    switch (event.type) {
      case 'squadLanded':
        this.#impact(toFloat(event.at.x), toFloat(event.at.y), 2.4, team(event.owner));
        break;
      case 'unitDamaged': {
        if (busy) break;
        const at = this.#lookup.unit(event.unit, _at);
        if (at !== null) this.#sparks(at.x, at.y, at.z, 3, 0xffe2b0, 2.2, 0.1);
        break;
      }
      case 'unitDied': {
        if (event.cause === 'retreated') {
          // A raider is plucked into the sky. A garrison troop walks back into its hall.
          if (this.#lookup.walksHome(event.unit)) break;
          this.#streak(toFloat(event.at.x), toFloat(event.at.y), team(event.owner));
        } else if (event.cause !== 'fell' && !busy) {
          this.#puffs(toFloat(event.at.x), 0.15, toFloat(event.at.y), 3, 0.5, DUST, 0.5);
        }
        break;
      }
      case 'structureDamaged': {
        if (busy) break;
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        // Chips fly from somewhere on its face, about as high as a soldier strikes.
        const random = this.#particles.random;
        const x = _at.x + (random() - 0.5) * size.width;
        const z = _at.z + (random() - 0.5) * size.depth;
        const y = Math.min(size.height * 0.5, 0.4 + random() * 0.7);
        this.#sparks(x, y, z, 2, 0xffd9a0, 2, 0.08);
        this.#puffs(x, y, z, 1, 0.35, STONE_DUST, 0.35);
        break;
      }
      case 'structureDestroyed': {
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        this.#collapse(_at.x, _at.z, size.width, size.depth, size.height);
        // Blocks and beams fly out as it comes down, where the machine can afford them.
        this.#debris.fall({
          x: _at.x,
          z: _at.z,
          width: size.width,
          depth: size.depth,
          height: size.height,
          topple: event.toppleDirection === null ? null : angleToRadians(event.toppleDirection),
          wall: size.wall,
        });
        break;
      }
      case 'structureCompleted':
      case 'structureRebuilt': {
        const size = this.#lookup.structure(event.structure, _at);
        if (size !== null) this.#shimmer(_at.x, _at.z, Math.max(size.width, size.depth), 0xffe9a8);
        break;
      }
      case 'trapSprung':
        this.#ring(toFloat(event.at.x), toFloat(event.at.y), 1.8, 0xffb070, 0.35);
        this.#sparks(toFloat(event.at.x), 0.3, toFloat(event.at.y), 10, 0xffc080, 3, 0.14);
        break;
      case 'projectileLanded': {
        if (busy) break;
        const look = SHOT_LOOKS[event.visual];
        const colour = look?.colour ?? 0xfff0c8;
        const x = toFloat(event.at.x);
        const y = Math.max(0.05, toFloat(event.at.z));
        const z = toFloat(event.at.y);
        this.#sparks(x, y, z, 4, colour, 2.4, 0.1);
        this.#particles.light({ x, y, z, size: 0.5, grow: 1.1, life: 0.16, colour, bright: 2.5 });
        break;
      }
      case 'invocationCast':
      case 'wardenPowerUsed':
      case 'paragonPowerUsed': {
        // Each power gets its own show later. Until then, a ring of its caster's colour.
        if (event.at === null) break;
        this.#ring(toFloat(event.at.x), toFloat(event.at.y), 3.2, team(event.player), 0.6);
        break;
      }
      default:
        break;
    }
  }

  /** A comet striking the ground: a flash, a ring racing outward, and a crown of dust. */
  #impact(x: number, z: number, radius: number, colour: number): void {
    const particles = this.#particles;
    const random = particles.random;
    particles.light({
      x,
      y: 0.6,
      z,
      size: radius * 0.9,
      grow: radius * 2.4,
      life: 0.3,
      colour: 0xfff0d0,
      bright: 5,
    });
    this.#ring(x, z, radius * 1.9, colour, 0.5);
    const count = 12;
    for (let i = 0; i < count; i++) {
      const angle = ((i + random() * 0.6) / count) * Math.PI * 2;
      const speed = 2.6 + random() * 1.6;
      particles.dust({
        x: x + Math.cos(angle) * 0.4,
        y: 0.2,
        z: z + Math.sin(angle) * 0.4,
        vx: Math.cos(angle) * speed,
        vy: 0.5 + random() * 0.6,
        vz: Math.sin(angle) * speed,
        size: 0.5,
        grow: 1.5 + random() * 0.7,
        life: 0.9 + random() * 0.5,
        colour: DUST,
        alpha: 0.6,
        drag: 2.6,
        gravity: -0.3,
      });
    }
    this.#sparks(x, 0.3, z, 14, 0xffc890, 5.5, 0.14);
  }

  /** A building coming down: dust billowing from its whole footprint, and flying chips. */
  #collapse(x: number, z: number, width: number, depth: number, height: number): void {
    const particles = this.#particles;
    const random = particles.random;
    const size = Math.max(width, depth);
    const count = Math.min(22, Math.round(6 + size * size * 1.6));
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const out = Math.sqrt(random());
      const speed = 0.8 + random() * 1.8;
      particles.dust({
        x: x + Math.cos(angle) * out * width * 0.5,
        y: 0.2 + random() * height * 0.45,
        z: z + Math.sin(angle) * out * depth * 0.5,
        vx: Math.cos(angle) * speed,
        vy: 0.4 + random() * 1.1,
        vz: Math.sin(angle) * speed,
        size: 0.6 + random() * 0.4,
        grow: 1.5 + size * 0.5 + random(),
        life: 1.4 + random() * 1.1,
        colour: STONE_DUST,
        alpha: 0.62,
        drag: 1.6,
        gravity: -0.15,
      });
    }
    this.#sparks(x, Math.min(1.2, height * 0.4), z, 10 + Math.round(size * 3), 0xffd6a0, 4.5, 0.12);
    this.#ring(x, z, size * 1.3 + 0.8, 0xffe6c0, 0.45);
  }

  /** Bright flecks thrown outward, pulled down by their weight. */
  #sparks(
    x: number,
    y: number,
    z: number,
    count: number,
    colour: number,
    speed: number,
    size: number,
  ): void {
    const particles = this.#particles;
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
        bright: 3.5,
        gravity: 9,
        drag: 1.2,
      });
    }
  }

  /** A few soft puffs of dust. */
  #puffs(
    x: number,
    y: number,
    z: number,
    count: number,
    size: number,
    colour: number,
    alpha: number,
  ): void {
    const particles = this.#particles;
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

  /** A ring of light that races outward over the ground and fades. */
  #ring(x: number, z: number, radius: number, colour: number, life: number): void {
    this.#particles.light({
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

  /** Motes of light rising around something newly made. */
  #shimmer(x: number, z: number, size: number, colour: number): void {
    const particles = this.#particles;
    const random = particles.random;
    for (let i = 0; i < 12; i++) {
      const angle = random() * Math.PI * 2;
      const out = size * (0.35 + random() * 0.35);
      particles.light({
        x: x + Math.cos(angle) * out,
        y: 0.2 + random() * 0.6,
        z: z + Math.sin(angle) * out,
        vy: 1.2 + random() * 1.2,
        size: 0.12 + random() * 0.08,
        grow: 0.03,
        life: 0.8 + random() * 0.6,
        colour,
        bright: 3,
      });
    }
    this.#ring(x, z, size * 0.9 + 0.5, colour, 0.5);
  }

  /** A unit flying home: a streak of light going up. */
  #streak(x: number, z: number, colour: number): void {
    for (let i = 0; i < 4; i++) {
      this.#particles.light({
        x,
        y: 0.4 + i * 0.5,
        z,
        vy: 14,
        size: 0.35,
        grow: 0.05,
        life: 0.3 + i * 0.05,
        colour,
        bright: 3,
      });
    }
  }
}

function team(player: number): number {
  return TEAM_COLOURS[player % TEAM_COLOURS.length] ?? 0xffffff;
}
