/**
 * Skeletons and their movements, prepared for drawing troops by the hundred.
 *
 * A character is a shape whose points each follow a bone. A movement (walk,
 * attack, fall) is a list of poses: where every bone is at each thirtieth of a
 * second. All the poses of all the movements are written into one texture, a
 * row per pose. The graphics card then poses each soldier itself by reading
 * the row it is told to, which is how a whole army moves for the cost of a
 * few drawing commands.
 *
 * This file also builds the stand-in troops that are shown until the art
 * pipeline's characters arrive. A real character loaded from a model file is
 * turned into the same `Rig`.
 */
import {
  DataTexture,
  Euler,
  FloatType,
  Matrix4,
  NearestFilter,
  RGBAFormat,
  Vector3,
  type BufferGeometry,
} from 'three/webgpu';
import { ShapeBuilder, type Style } from './shapes.ts';

/** Poses are stored this many times a second. */
export const POSE_RATE = 30;

export interface Clip {
  readonly name: string;
  /** The texture row of its first pose. */
  readonly start: number;
  readonly frames: number;
  readonly seconds: number;
  readonly loop: boolean;
  /**
   * For an attack: seconds from its start to the blow. For a leap: seconds to
   * the landing. 0 otherwise.
   */
  readonly hit: number;
  /** For a walk or a run: the ground one cycle covers, in tiles, if the model list says. */
  readonly stride?: number;
}

export interface Rig {
  readonly geometry: BufferGeometry;
  /** Every pose of every clip. Each bone takes three pixels across, one row of pixels per pose. */
  readonly poses: DataTexture;
  readonly boneCount: number;
  /** How many bones may pull on one point: 1 or 2. */
  readonly influences: 1 | 2;
  readonly clips: ReadonlyMap<string, Clip>;
  readonly height: number;
}

/**
 * What sets a troop's programs on the graphics card apart from another's:
 * the parts each point of its shape carries, how many bones bend a point, and
 * how its poses are stored. Troops of one make share their programs.
 */
export function rigMake(rig: Rig): string {
  const parts = Object.entries(rig.geometry.attributes)
    .map(([name, part]) => {
      const numbers = part.array.constructor.name;
      return `${name}:${part.itemSize}:${numbers}:${part.normalized}`;
    })
    .sort()
    .join(',');
  return `${parts}|${rig.influences}|${rig.poses.type}:${rig.poses.format}`;
}

/** The movements every troop has. */
export const CLIP_NAMES = ['idle', 'walk', 'attack', 'stunned', 'airborne', 'die', 'land'] as const;
export type ClipName = (typeof CLIP_NAMES)[number];

// ---------------------------------------------------------------------------
// The stand-in skeleton
// ---------------------------------------------------------------------------

const HIPS = 0;
const CHEST = 1;
const HEAD = 2;
const ARM_L = 3;
const ARM_R = 4;
const LEG_L = 5;
const LEG_R = 6;
const BONE_COUNT = 7;
const PARENTS = [-1, HIPS, CHEST, CHEST, CHEST, HIPS, HIPS] as const;

type Turn = readonly [number, number, number];

interface Pose {
  /** The whole body's shift and turn. */
  readonly shift?: Turn;
  readonly turn?: Turn;
  /** Each bone's own turn, by bone number. */
  readonly bones?: Partial<Record<number, Turn>>;
}

interface Movement {
  readonly seconds: number;
  readonly loop: boolean;
  /** The fraction of the clip at which a blow lands. */
  readonly hitAt?: number;
  pose(t: number): Pose;
}

const TAU = Math.PI * 2;
const ease = (t: number): number => t * t * (3 - 2 * t);
/** A value that goes through the given points as t runs from 0 to 1. */
function through(t: number, points: readonly (readonly [number, number])[]): number {
  let from = points[0] ?? [0, 0];
  for (const point of points) {
    if (t <= point[0]) {
      const span = point[0] - from[0];
      const amount = span <= 0 ? 1 : ease((t - from[0]) / span);
      return from[1] + (point[1] - from[1]) * amount;
    }
    from = point;
  }
  return from[1];
}

export type Weapon = 'torch' | 'bow' | 'fists' | 'hammer' | 'wand' | 'blades';

function movements(weapon: Weapon): Record<ClipName, Movement> {
  const ranged = weapon === 'bow';
  return {
    idle: {
      seconds: 2.4,
      loop: true,
      pose: (t) => {
        const s = Math.sin(t * TAU);
        return {
          shift: [0, 0.006 * s, 0],
          bones: {
            [CHEST]: [0.03 * s, 0, 0],
            [HEAD]: [-0.03 * s, 0.06 * Math.sin(t * TAU * 0.5), 0],
            [ARM_L]: [0, 0, 0.1 + 0.02 * s],
            [ARM_R]: [ranged ? 0 : -0.25, 0, -0.1 - 0.02 * s],
          },
        };
      },
    },
    walk: {
      seconds: 0.62,
      loop: true,
      pose: (t) => {
        const s = Math.sin(t * TAU);
        return {
          shift: [0, 0.03 * Math.abs(Math.cos(t * TAU)) - 0.012, 0],
          bones: {
            [CHEST]: [0.14, 0.1 * s, 0],
            [HEAD]: [-0.08, -0.06 * s, 0],
            [ARM_L]: [0.6 * s, 0, 0.08],
            [ARM_R]: [-0.6 * s - (ranged ? 0 : 0.2), 0, -0.08],
            [LEG_L]: [-0.75 * s, 0, 0],
            [LEG_R]: [0.75 * s, 0, 0],
          },
        };
      },
    },
    attack: ranged
      ? {
          seconds: 0.8,
          loop: false,
          hitAt: 0.45,
          pose: (t) => {
            const draw = through(t, [
              [0, 0],
              [0.4, 1],
              [0.45, 1],
              [0.52, 0],
              [1, 0],
            ]);
            const raise = through(t, [
              [0, 0],
              [0.2, 1],
              [0.7, 1],
              [1, 0],
            ]);
            return {
              bones: {
                [CHEST]: [0, -0.5 * raise, 0],
                [HEAD]: [0, 0.4 * raise, 0],
                [ARM_L]: [-1.5 * raise, 0.45 * raise, 0.1],
                [ARM_R]: [-1.45 * raise, -0.2 - 0.5 * draw, -0.1 - 0.3 * draw],
              },
            };
          },
        }
      : {
          seconds: 0.7,
          loop: false,
          hitAt: 0.45,
          pose: (t) => {
            const swing = through(t, [
              [0, 0],
              [0.3, -2.7],
              [0.45, -0.75],
              [0.6, -0.5],
              [1, 0],
            ]);
            const lean = through(t, [
              [0, 0],
              [0.3, -0.18],
              [0.45, 0.4],
              [1, 0],
            ]);
            const lunge = through(t, [
              [0, 0],
              [0.3, -0.03],
              [0.45, 0.1],
              [1, 0],
            ]);
            const both = weapon === 'fists' || weapon === 'hammer' || weapon === 'blades';
            const slash = weapon === 'blades' ? -0.45 * Math.sin(t * Math.PI) : 0;
            return {
              shift: [0, -0.02 * Math.max(0, lean), lunge],
              bones: {
                [CHEST]: [lean, both ? slash : 0.25 * lean, 0],
                [HEAD]: [-lean * 0.5, 0, 0],
                [ARM_R]: [swing, 0, -0.12],
                [ARM_L]: [both ? swing : 0.4 * lean, 0, 0.12],
                [LEG_L]: [-0.3 * Math.max(0, lean), 0, 0],
                [LEG_R]: [0.35 * Math.max(0, lean), 0, 0],
              },
            };
          },
        },
    stunned: {
      seconds: 1.1,
      loop: true,
      pose: (t) => {
        const s = Math.sin(t * TAU);
        const c = Math.cos(t * TAU);
        return {
          turn: [0.08 * c, 0, 0.08 * s],
          bones: {
            [CHEST]: [0.22, 0, 0.06 * s],
            [HEAD]: [0.2 * c, 0, 0.28 * s],
            [ARM_L]: [0.1, 0, 0.16],
            [ARM_R]: [0.1, 0, -0.16],
          },
        };
      },
    },
    airborne: {
      seconds: 0.8,
      loop: true,
      pose: (t) => {
        const s = Math.sin(t * TAU);
        const c = Math.cos(t * TAU);
        return {
          turn: [-0.5 + 0.25 * s, 0, 0.2 * c],
          bones: {
            [CHEST]: [-0.2, 0, 0],
            [ARM_L]: [-0.4 * c, 0, 1.9 + 0.3 * s],
            [ARM_R]: [0.4 * c, 0, -1.9 + 0.3 * s],
            [LEG_L]: [0.6 * s, 0, 0.2],
            [LEG_R]: [-0.6 * s, 0, -0.2],
          },
        };
      },
    },
    die: {
      seconds: 0.9,
      loop: false,
      pose: (t) => {
        const fall = through(t, [
          [0, 0],
          [0.25, 0.12],
          [0.7, 1],
          [0.8, 0.94],
          [1, 1],
        ]);
        return {
          shift: [0, -0.33 * fall, -0.2 * fall],
          turn: [-1.5 * fall, 0, 0.12 * fall],
          bones: {
            [HEAD]: [-0.3 * fall, 0, 0],
            [ARM_L]: [-0.3 * fall, 0, 1.2 * fall],
            [ARM_R]: [-0.3 * fall, 0, -1.2 * fall],
            [LEG_L]: [0.25 * fall, 0, 0.15 * fall],
            [LEG_R]: [-0.1 * fall, 0, -0.15 * fall],
          },
        };
      },
    },
    land: {
      seconds: 0.5,
      loop: false,
      pose: (t) => {
        const crouch = through(t, [
          [0, 1],
          [0.25, 1],
          [1, 0],
        ]);
        return {
          shift: [0, -0.12 * crouch, 0],
          bones: {
            [CHEST]: [0.5 * crouch, 0, 0],
            [HEAD]: [-0.3 * crouch, 0, 0],
            [ARM_L]: [-0.3 * crouch, 0, 0.7 * crouch],
            [ARM_R]: [-0.3 * crouch, 0, -0.7 * crouch],
            [LEG_L]: [-0.5 * crouch, 0, 0.1 * crouch],
            [LEG_R]: [-0.5 * crouch, 0, -0.1 * crouch],
          },
        };
      },
    },
  };
}

/** Ability-cast clip names baked for heroic stand-in rigs (matching Paragon power slots 0, 1, 2). */
export const CAST_CLIP_NAMES = ['cast0', 'cast1', 'cast2'] as const;
export type CastClipName = (typeof CAST_CLIP_NAMES)[number];

function castMovements(crest: TroopLook['crest']): Record<CastClipName, Movement> {
  if (crest === 'storm') {
    return {
      // Slot 0: Lightning Dash — low aerodynamic sprinter crouch launching forward with blades swept back.
      cast0: {
        seconds: 0.75,
        loop: false,
        hitAt: 0.34,
        pose: (t) => {
          const coil = through(t, [
            [0, 0],
            [0.25, 1],
            [0.42, -0.6],
            [0.75, 0],
            [1, 0],
          ]);
          const lean = through(t, [
            [0, 0],
            [0.3, 0.55],
            [0.55, 0.35],
            [1, 0],
          ]);
          return {
            shift: [0, -0.09 * Math.max(0, coil), 0.14 * Math.max(0, lean)],
            bones: {
              [CHEST]: [lean, -0.35 * coil, 0],
              [HEAD]: [-lean * 0.65, 0.25 * coil, 0],
              [ARM_L]: [0.9 * Math.max(0, coil) - 1.3 * Math.max(0, -coil), 0, 0.45],
              [ARM_R]: [1.05 * Math.max(0, coil) - 1.4 * Math.max(0, -coil), 0, -0.45],
              [LEG_L]: [-0.55 * lean, 0, 0],
              [LEG_R]: [0.65 * lean, 0, 0],
            },
          };
        },
      },
      // Slot 1: Static Field — blades crossed overhead then flung wide in an arc-lightning burst.
      cast1: {
        seconds: 0.95,
        loop: false,
        hitAt: 0.52,
        pose: (t) => {
          const charge = through(t, [
            [0, 0],
            [0.45, 1],
            [0.56, 0],
            [1, 0],
          ]);
          const burst = through(t, [
            [0, 0],
            [0.48, 0],
            [0.6, 1],
            [0.82, 0.5],
            [1, 0],
          ]);
          return {
            shift: [0, 0.08 * charge - 0.04 * burst, 0],
            bones: {
              [CHEST]: [-0.18 * charge + 0.22 * burst, 0, 0],
              [HEAD]: [-0.25 * charge + 0.1 * burst, 0, 0],
              [ARM_L]: [-2.3 * charge - 0.35 * burst, 0.4 * charge, -0.3 * charge + 1.45 * burst],
              [ARM_R]: [-2.3 * charge - 0.35 * burst, -0.4 * charge, 0.3 * charge - 1.45 * burst],
              [LEG_L]: [-0.25 * burst, 0, 0.22 * burst],
              [LEG_R]: [-0.25 * burst, 0, -0.22 * burst],
            },
          };
        },
      },
      // Slot 2: Tempest Run — blazing storm vortex spin flourish.
      cast2: {
        seconds: 1.0,
        loop: false,
        hitAt: 0.5,
        pose: (t) => {
          const rise = through(t, [
            [0, 0],
            [0.28, 1],
            [0.72, 1],
            [1, 0],
          ]);
          const spin = through(t, [
            [0, 0],
            [0.2, 0.2],
            [0.75, TAU],
            [1, TAU],
          ]);
          return {
            shift: [0, 0.11 * rise, 0],
            turn: [0, spin, 0],
            bones: {
              [CHEST]: [0.22 * rise, 0, 0],
              [ARM_L]: [-0.6 * rise, 0, 1.35 * rise],
              [ARM_R]: [-0.6 * rise, 0, -1.35 * rise],
              [LEG_L]: [-0.3 * rise, 0, 0.18 * rise],
              [LEG_R]: [0.35 * rise, 0, -0.18 * rise],
            },
          };
        },
      },
    };
  }

  if (crest === 'halo') {
    return {
      // Slot 0: Gravity Well — levitates slightly and compresses both hands downward to crush space.
      cast0: {
        seconds: 0.95,
        loop: false,
        hitAt: 0.52,
        pose: (t) => {
          const lift = through(t, [
            [0, 0],
            [0.42, 1],
            [0.62, 0.35],
            [1, 0],
          ]);
          const press = through(t, [
            [0, 0],
            [0.46, 0],
            [0.6, 1],
            [1, 0],
          ]);
          return {
            shift: [0, 0.14 * lift, 0.05 * press],
            bones: {
              [CHEST]: [-0.15 * lift + 0.28 * press, 0, 0],
              [HEAD]: [-0.12 * lift + 0.12 * press, 0, 0],
              [ARM_L]: [-2.1 * lift - 0.85 * press, 0.35 * lift, 0.55 * lift - 0.2 * press],
              [ARM_R]: [-2.1 * lift - 0.85 * press, -0.35 * lift, -0.55 * lift + 0.2 * press],
              [LEG_L]: [0.2 * lift, 0, 0.08 * lift],
              [LEG_R]: [-0.12 * lift, 0, -0.08 * lift],
            },
          };
        },
      },
      // Slot 1: Wreckage Hurl — telekinetic pull back, then sweeping forward heave.
      cast1: {
        seconds: 1.25,
        loop: false,
        hitAt: 0.78,
        pose: (t) => {
          const hoist = through(t, [
            [0, 0],
            [0.62, 1],
            [0.78, 0.15],
            [1, 0],
          ]);
          const throwFwd = through(t, [
            [0, 0],
            [0.65, 0],
            [0.82, 1],
            [1, 0],
          ]);
          return {
            shift: [0, 0.1 * hoist, 0.09 * throwFwd],
            bones: {
              [CHEST]: [-0.22 * hoist + 0.34 * throwFwd, -0.45 * hoist + 0.38 * throwFwd, 0],
              [HEAD]: [0.1 * hoist, 0.35 * hoist - 0.25 * throwFwd, 0],
              [ARM_L]: [-2.25 * hoist - 1.15 * throwFwd, 0.25 * hoist, 0.4 * hoist],
              [ARM_R]: [-2.4 * hoist - 1.35 * throwFwd, -0.3 * hoist, -0.35 * hoist],
            },
          };
        },
      },
      // Slot 2: Skyfall — rises off the ground with arms flung skyward summoning a falling meteor.
      cast2: {
        seconds: 1.4,
        loop: false,
        hitAt: 0.72,
        pose: (t) => {
          const ascend = through(t, [
            [0, 0],
            [0.45, 1],
            [0.75, 1],
            [1, 0],
          ]);
          const pull = through(t, [
            [0, 0],
            [0.64, 0],
            [0.78, 1],
            [1, 0],
          ]);
          return {
            shift: [0, 0.22 * ascend - 0.08 * pull, 0],
            bones: {
              [CHEST]: [-0.24 * ascend + 0.32 * pull, 0, 0],
              [HEAD]: [-0.32 * ascend + 0.2 * pull, 0, 0],
              [ARM_L]: [-2.65 * ascend + 1.85 * pull, 0, 0.85 * ascend - 0.45 * pull],
              [ARM_R]: [-2.65 * ascend + 1.85 * pull, 0, -0.85 * ascend + 0.45 * pull],
              [LEG_L]: [0.22 * ascend, 0, 0.1 * ascend],
              [LEG_R]: [-0.15 * ascend, 0, -0.1 * ascend],
            },
          };
        },
      },
    };
  }

  if (crest === 'sun') {
    return {
      // Slot 0: Hardlight Wall — plants kite shield forward and thrusts solar lance to project barrier.
      cast0: {
        seconds: 0.9,
        loop: false,
        hitAt: 0.55,
        pose: (t) => {
          const brace = through(t, [
            [0, 0],
            [0.35, 1],
            [0.7, 1],
            [1, 0],
          ]);
          const thrust = through(t, [
            [0, 0],
            [0.42, 0],
            [0.58, 1],
            [0.82, 0.4],
            [1, 0],
          ]);
          return {
            shift: [0, -0.05 * brace, 0.1 * thrust],
            bones: {
              [CHEST]: [0.16 * brace, 0.32 * brace - 0.2 * thrust, 0],
              [HEAD]: [-0.1 * brace, -0.22 * brace, 0],
              [ARM_L]: [-1.35 * brace, 0.52 * brace, 0.2 * brace],
              [ARM_R]: [-1.85 * brace - 0.35 * thrust, -0.25 * thrust, -0.18 * brace],
              [LEG_L]: [-0.35 * brace, 0, 0.12 * brace],
              [LEG_R]: [0.42 * brace, 0, -0.12 * brace],
            },
          };
        },
      },
      // Slot 1: Radiance — raises dawn lance high overhead while opening kite shield in a golden pulse.
      cast1: {
        seconds: 0.95,
        loop: false,
        hitAt: 0.52,
        pose: (t) => {
          const raise = through(t, [
            [0, 0],
            [0.44, 1],
            [0.72, 0.85],
            [1, 0],
          ]);
          return {
            shift: [0, 0.06 * raise, 0],
            bones: {
              [CHEST]: [-0.16 * raise, 0, 0],
              [HEAD]: [-0.2 * raise, 0, 0],
              [ARM_L]: [-0.7 * raise, 0, 1.05 * raise],
              [ARM_R]: [-2.75 * raise, 0, -0.25 * raise],
            },
          };
        },
      },
      // Slot 2: Dawnbreak — heroic zenith elevation, solar staff blazing vertically and shield gleaming wide.
      cast2: {
        seconds: 1.25,
        loop: false,
        hitAt: 0.6,
        pose: (t) => {
          const ascend = through(t, [
            [0, 0],
            [0.42, 1],
            [0.75, 1],
            [1, 0],
          ]);
          return {
            shift: [0, 0.14 * ascend, 0],
            bones: {
              [CHEST]: [-0.24 * ascend, 0, 0],
              [HEAD]: [-0.3 * ascend, 0, 0],
              [ARM_L]: [-1.2 * ascend, 0.3 * ascend, 1.15 * ascend],
              [ARM_R]: [-2.95 * ascend, 0, -0.2 * ascend],
              [LEG_L]: [-0.18 * ascend, 0, 0.12 * ascend],
              [LEG_R]: [0.18 * ascend, 0, -0.12 * ascend],
            },
          };
        },
      },
    };
  }

  // Titan / generic heroic casts (also serves Orrin Vale stand-in if GLB is unavailable).
  return {
    cast0: {
      seconds: 1.3,
      loop: false,
      hitAt: 0.72,
      pose: (t) => {
        const lift = through(t, [
          [0, 0],
          [0.58, 1],
          [0.76, -0.2],
          [1, 0],
        ]);
        const heave = through(t, [
          [0, 0],
          [0.62, 0],
          [0.78, 1],
          [1, 0],
        ]);
        return {
          shift: [0, -0.06 * Math.max(0, lift), 0.12 * heave],
          bones: {
            [CHEST]: [-0.28 * Math.max(0, lift) + 0.42 * heave, 0, 0],
            [ARM_L]: [-2.7 * Math.max(0, lift) - 1.1 * heave, 0, 0.25],
            [ARM_R]: [-2.7 * Math.max(0, lift) - 1.1 * heave, 0, -0.25],
          },
        };
      },
    },
    cast1: {
      seconds: 1.1,
      loop: false,
      hitAt: 0.56,
      pose: (t) => {
        const leap = through(t, [
          [0, 0],
          [0.36, 1],
          [0.56, 0],
          [1, 0],
        ]);
        const slam = through(t, [
          [0, 0],
          [0.48, 0],
          [0.58, 1],
          [0.8, 0.7],
          [1, 0],
        ]);
        return {
          shift: [0, 0.22 * leap - 0.14 * slam, 0.08 * slam],
          bones: {
            [CHEST]: [-0.22 * leap + 0.58 * slam, 0, 0],
            [ARM_L]: [-2.8 * leap - 0.9 * slam, 0, 0.2],
            [ARM_R]: [-2.8 * leap - 0.9 * slam, 0, -0.2],
            [LEG_L]: [-0.5 * slam, 0, 0.15 * slam],
            [LEG_R]: [-0.5 * slam, 0, -0.15 * slam],
          },
        };
      },
    },
    cast2: {
      seconds: 1.35,
      loop: false,
      hitAt: 0.58,
      pose: (t) => {
        const roar = through(t, [
          [0, 0],
          [0.38, 1],
          [0.74, 1],
          [1, 0],
        ]);
        return {
          shift: [0, 0.05 * roar, 0],
          bones: {
            [CHEST]: [-0.3 * roar, 0, 0],
            [HEAD]: [-0.35 * roar, 0, 0],
            [ARM_L]: [-0.85 * roar, 0, 1.35 * roar],
            [ARM_R]: [-0.85 * roar, 0, -1.35 * roar],
            [LEG_L]: [-0.2 * roar, 0, 0.22 * roar],
            [LEG_R]: [-0.2 * roar, 0, -0.22 * roar],
          },
        };
      },
    },
  };
}

export interface TroopLook {
  /** How tall it stands, in tiles. */
  readonly height: number;
  /** How broad it is for its height. 1 is ordinary. */
  readonly bulk: number;
  readonly weapon: Weapon;
  readonly skin: number;
  readonly cloth: number;
  readonly trim: number;
  /** A rocky shell on its back. */
  readonly shell?: boolean;
  /** A cape in the owner's colour. */
  readonly cape?: boolean;
  /** The colour of the glowing stone at a wand's tip or storm blade edge. */
  readonly stone?: number;
  /** Optional legendary Paragon crest or mantle silhouette. */
  readonly crest?: 'storm' | 'halo' | 'sun' | 'titan';
}

/** Where each bone turns, for a figure one unit tall and of ordinary build. */
function pivots(bulk: number): Vector3[] {
  const shoulder = 0.21 * bulk;
  const hip = 0.085 * bulk;
  return [
    new Vector3(0, 0.4, 0),
    new Vector3(0, 0.48, 0),
    new Vector3(0, 0.75, 0),
    new Vector3(shoulder, 0.7, 0),
    new Vector3(-shoulder, 0.7, 0),
    new Vector3(hip, 0.38, 0),
    new Vector3(-hip, 0.38, 0),
  ];
}

function figure(look: TroopLook): BufferGeometry {
  const b = look.bulk;
  const skin: Style = { surface: 'plaster', tint: look.skin };
  const cloth: Style = { surface: 'plaster', tint: look.cloth };
  const trim: Style = { surface: 'plaster', tint: look.trim };
  const team: Style = { surface: 'plaster', tint: 0xffffff, team: 1 };
  const iron: Style = { surface: 'metal', tint: 0x6a6f78, metal: 0.8 };
  const wood: Style = { surface: 'timber', tint: 0x6b4a30 };
  const shape = new ShapeBuilder();
  const shoulder = 0.21 * b;
  const hip = 0.085 * b;

  shape.bone = LEG_L;
  shape.box([hip, 0, 0], [0.13 * b, 0.4, 0.16 * b], trim, { taper: 1.05 });
  shape.box([hip, 0, 0.03], [0.14 * b, 0.07, 0.22 * b], wood);
  if (look.crest === 'storm' || look.crest === 'sun') {
    const greaveStyle: Style =
      look.crest === 'sun' ? { surface: 'metal', tint: 0xd9b366, metal: 0.85 } : iron;
    shape.box([hip, 0.09, 0.03], [0.145 * b, 0.2, 0.14 * b], greaveStyle, { taper: 0.92 });
  }
  shape.bone = LEG_R;
  shape.box([-hip, 0, 0], [0.13 * b, 0.4, 0.16 * b], trim, { taper: 1.05 });
  shape.box([-hip, 0, 0.03], [0.14 * b, 0.07, 0.22 * b], wood);
  if (look.crest === 'storm' || look.crest === 'sun') {
    const greaveStyle: Style =
      look.crest === 'sun' ? { surface: 'metal', tint: 0xd9b366, metal: 0.85 } : iron;
    shape.box([-hip, 0.09, 0.03], [0.145 * b, 0.2, 0.14 * b], greaveStyle, { taper: 0.92 });
  }

  const brass: Style = { surface: 'metal', tint: 0xd9b366, metal: 0.84 };
  const stormGlow: Style = { surface: 'plaster', tint: look.stone ?? 0x74d8ff, glow: 1.65 };
  const arcaneGlow: Style = { surface: 'plaster', tint: look.stone ?? 0xc292ff, glow: 1.75 };
  const sunGlow: Style = { surface: 'plaster', tint: look.stone ?? 0xffd690, glow: 1.8 };

  shape.bone = HIPS;
  shape.box([0, 0.33, 0], [0.31 * b, 0.16, 0.21 * b], cloth);
  shape.box([0, 0.42, 0], [0.33 * b, 0.05, 0.23 * b], look.crest === 'sun' ? brass : wood);
  if (look.crest === 'halo') {
    // Tapered mystic robe flares around Isolde's hips.
    shape.box([0, 0.14, -0.02], [0.39 * b, 0.28, 0.27 * b], cloth, { taper: 0.72 });
    shape.box([0, 0.17, 0.11 * b], [0.15 * b, 0.26, 0.035], team, { taper: 0.65 });
    shape.box([0, 0.42, 0.11 * b], [0.12 * b, 0.055, 0.05], brass);
  } else if (look.crest === 'sun') {
    // Royal battle-tassets and golden-hemmed ivory tabard for Sol Maren.
    shape.box([0, 0.16, 0.11 * b], [0.17 * b, 0.27, 0.035], team, { taper: 0.78 });
    shape.box([0.15 * b, 0.24, 0.01], [0.08 * b, 0.19, 0.21 * b], brass, { taper: 0.8 });
    shape.box([-0.15 * b, 0.24, 0.01], [0.08 * b, 0.19, 0.21 * b], brass, { taper: 0.8 });
  } else if (look.crest === 'storm') {
    // Sleek storm-runner hip guards and glowing belt clasp.
    shape.box([0, 0.42, 0.12 * b], [0.09 * b, 0.05, 0.04], stormGlow);
    shape.box([0.16 * b, 0.28, 0], [0.06 * b, 0.14, 0.18 * b], iron, { taper: 0.75 });
    shape.box([-0.16 * b, 0.28, 0], [0.06 * b, 0.14, 0.18 * b], iron, { taper: 0.75 });
  }

  shape.bone = CHEST;
  shape.box([0, 0.46, 0], [0.3 * b, 0.3, 0.2 * b], cloth, { taper: 1.2 });
  // A sash in the owner's colour, so friend and foe read at a glance.
  shape.box([0, 0.6, 0], [0.37 * b, 0.07, 0.25 * b], team);
  if (look.shell === true) {
    const rock: Style = { surface: 'stone', tint: 0x9a9184 };
    shape.box([0, 0.44, -0.2 * b], [0.44 * b, 0.4, 0.22 * b], rock, { taper: 0.7 });
    shape.box([0.1 * b, 0.6, -0.28 * b], [0.2 * b, 0.26, 0.16 * b], rock, { taper: 0.5, yaw: 0.4 });
    shape.box([-0.12 * b, 0.56, -0.27 * b], [0.18 * b, 0.22, 0.14 * b], rock, {
      taper: 0.5,
      yaw: -0.5,
    });
  }
  if (look.cape === true) {
    shape.box([0, 0.2, -0.13 * b], [0.36 * b, 0.56, 0.03], team, { taper: 0.8, pitch: 0.12 });
  }
  if (look.crest === 'titan') {
    // Broad gilded pauldrons for Orrin Vale.
    shape.box([0.23 * b, 0.67, 0], [0.16 * b, 0.12, 0.22 * b], brass, { taper: 0.85 });
    shape.box([-0.23 * b, 0.67, 0], [0.16 * b, 0.12, 0.22 * b], brass, { taper: 0.85 });
  } else if (look.crest === 'storm') {
    // Vessa Kirin: swept storm-charged pauldrons with cyan lightning ridges & flowing twin sash.
    shape.box([0.23 * b, 0.67, -0.01], [0.18 * b, 0.11, 0.24 * b], iron, {
      taper: 0.65,
      pitch: -0.22,
    });
    shape.box([-0.23 * b, 0.67, -0.01], [0.18 * b, 0.11, 0.24 * b], iron, {
      taper: 0.65,
      pitch: -0.22,
    });
    // Swept energy fins crowning each pauldron.
    shape.box([0.27 * b, 0.75, -0.04], [0.045, 0.13, 0.2], stormGlow, {
      taper: 0.3,
      pitch: -0.5,
    });
    shape.box([-0.27 * b, 0.75, -0.04], [0.045, 0.13, 0.2], stormGlow, {
      taper: 0.3,
      pitch: -0.5,
    });
    // Flowing forked lightning sash ribbons streaming behind her back.
    shape.box([0.09 * b, 0.36, -0.24 * b], [0.1 * b, 0.44, 0.025], stormGlow, {
      taper: 0.45,
      pitch: 0.32,
      yaw: 0.18,
    });
    shape.box([-0.09 * b, 0.34, -0.24 * b], [0.1 * b, 0.48, 0.025], team, {
      taper: 0.45,
      pitch: 0.36,
      yaw: -0.18,
    });
    // Chest lightning core plate.
    shape.crystal([0, 0.56, 0.13 * b], 0.045, 0.13, 4, stormGlow);
  } else if (look.crest === 'halo') {
    // Isolde Wren: tapered mystic mantle, high arcane collar, and slanted orbiting gravity rings.
    shape.box([0, 0.63, -0.03], [0.46 * b, 0.13, 0.28 * b], trim, { taper: 0.78 });
    shape.box([0, 0.73, -0.08], [0.34 * b, 0.12, 0.1 * b], team, { taper: 1.25, pitch: -0.28 });
    // Orbiting slanted gravity ring framing her shoulders (built as 6-segment hexagonal halo).
    const ringRadius = 0.36 * b;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const rx = Math.cos(a) * ringRadius;
      const rz = Math.sin(a) * ringRadius - 0.04;
      const ry = 0.72 + Math.sin(a) * 0.08;
      shape.box([rx, ry, rz], [0.11, 0.022, 0.026], i % 2 === 0 ? arcaneGlow : brass, {
        yaw: -a + Math.PI / 2,
        pitch: 0.22,
      });
    }
    shape.crystal([0.33 * b, 0.77, -0.06], 0.04, 0.13, 5, arcaneGlow);
    shape.crystal([-0.33 * b, 0.67, -0.06], 0.04, 0.13, 5, arcaneGlow);
  } else if (look.crest === 'sun') {
    // Sol Maren: gilded sunburst breastplate, layered winged solar pauldrons, and radiant chest star.
    shape.box([0, 0.49, 0.02], [0.34 * b, 0.26, 0.22 * b], brass, { taper: 1.15 });
    shape.crystal([0, 0.56, 0.145 * b], 0.055, 0.14, 4, sunGlow);
    shape.box([0, 0.71, -0.02], [0.48 * b, 0.075, 0.29 * b], brass, { taper: 1.08 });
    // Winged solar pauldrons flaring outward.
    shape.box([0.25 * b, 0.72, -0.01], [0.18 * b, 0.12, 0.25 * b], brass, {
      taper: 0.72,
      pitch: -0.15,
    });
    shape.box([-0.25 * b, 0.72, -0.01], [0.18 * b, 0.12, 0.25 * b], brass, {
      taper: 0.72,
      pitch: -0.15,
    });
    shape.box([0.31 * b, 0.79, -0.04], [0.04, 0.12, 0.18], sunGlow, { taper: 0.3, pitch: -0.35 });
    shape.box([-0.31 * b, 0.79, -0.04], [0.04, 0.12, 0.18], sunGlow, { taper: 0.3, pitch: -0.35 });
  }

  shape.bone = HEAD;
  shape.box([0, 0.75, 0], [0.24, 0.22, 0.22], skin, { taper: 0.94 });
  // A hood, helmet, or legendary Paragon crest.
  if (look.crest === 'storm') {
    shape.box([0, 0.91, -0.02], [0.24, 0.09, 0.25], iron, { taper: 0.84 });
    shape.box([0, 0.87, 0.11], [0.22, 0.045, 0.04], stormGlow);
    shape.box([0.12, 0.96, -0.07], [0.038, 0.16, 0.21], stormGlow, { pitch: -0.48, taper: 0.32 });
    shape.box([-0.12, 0.96, -0.07], [0.038, 0.16, 0.21], stormGlow, { pitch: -0.48, taper: 0.32 });
    shape.box([0, 0.98, -0.06], [0.035, 0.13, 0.19], iron, { pitch: -0.4, taper: 0.4 });
  } else if (look.crest === 'halo') {
    shape.drum([0, 0.9, -0.01], 0.16, 0, 0.18, 5, team);
    // Floating crystal circlet and orbiting grav-crystals framing Isolde's crown.
    shape.box([0, 0.95, 0.06], [0.25, 0.03, 0.03], brass);
    shape.crystal([0, 1.09, -0.07], 0.052, 0.14, 5, arcaneGlow);
    shape.crystal([0.17, 1.0, -0.06], 0.038, 0.1, 5, arcaneGlow);
    shape.crystal([-0.17, 1.0, -0.06], 0.038, 0.1, 5, arcaneGlow);
    shape.crystal([0.1, 1.06, -0.11], 0.028, 0.08, 5, brass);
    shape.crystal([-0.1, 1.06, -0.11], 0.028, 0.08, 5, brass);
  } else if (look.crest === 'sun') {
    shape.box([0, 0.91, 0], [0.26, 0.08, 0.25], brass, { taper: 0.9 });
    // Radiant multi-prong sunburst crest halo behind Sol Maren's brow.
    shape.box([0, 1.02, -0.05], [0.052, 0.18, 0.04], sunGlow, { taper: 0.3 });
    shape.box([0.11, 1.0, -0.05], [0.04, 0.15, 0.038], sunGlow, {
      yaw: Math.PI / 2,
      pitch: 0.38,
      taper: 0.3,
    });
    shape.box([-0.11, 1.0, -0.05], [0.04, 0.15, 0.038], sunGlow, {
      yaw: -Math.PI / 2,
      pitch: 0.38,
      taper: 0.3,
    });
    shape.box([0.18, 0.96, -0.05], [0.035, 0.12, 0.035], brass, {
      yaw: Math.PI / 2,
      pitch: 0.72,
      taper: 0.3,
    });
    shape.box([-0.18, 0.96, -0.05], [0.035, 0.12, 0.035], brass, {
      yaw: -Math.PI / 2,
      pitch: 0.72,
      taper: 0.3,
    });
  } else if (look.weapon === 'fists' || look.weapon === 'hammer') {
    shape.box([0, 0.9, 0], [0.27, 0.1, 0.25], iron, { taper: 0.8 });
    shape.drum([0.13, 0.94, 0], 0.04, 0, 0.12, 4, { surface: 'plaster', tint: 0xe9e2d0 });
    shape.drum([-0.13, 0.94, 0], 0.04, 0, 0.12, 4, { surface: 'plaster', tint: 0xe9e2d0 });
  } else {
    shape.drum([0, 0.9, -0.01], 0.17, 0, 0.2, 5, team);
  }

  shape.bone = ARM_L;
  shape.box([shoulder, 0.4, 0], [0.1 * b, 0.33, 0.11 * b], cloth, { taper: 1.15 });
  shape.box([shoulder, 0.36, 0], [0.11 * b, 0.08, 0.12 * b], skin);
  if (look.weapon === 'bow') {
    shape.box([shoulder, 0.1, 0.07], [0.03, 0.56, 0.03], wood);
    shape.box([shoulder, 0.12, 0.045], [0.008, 0.52, 0.008], {
      surface: 'plaster',
      tint: 0xf2ead8,
    });
  } else if (look.weapon === 'blades') {
    // Sleek dual energy arc-blade with steel knuckle guard and twin plasma edges.
    shape.box([shoulder, 0.38, 0.06], [0.065, 0.075, 0.06], iron);
    shape.box([shoulder, 0.38, 0.19], [0.032, 0.055, 0.46], iron, { taper: 0.45 });
    shape.box([shoulder + 0.016, 0.39, 0.24], [0.016, 0.036, 0.4], stormGlow, { taper: 0.25 });
    shape.box([shoulder - 0.016, 0.39, 0.24], [0.016, 0.036, 0.4], stormGlow, { taper: 0.25 });
  } else if (look.crest === 'sun') {
    // Sol Maren's glowing hardlight kite shield mounted on her left forearm.
    const sx = shoulder + 0.06;
    shape.box([sx, 0.34, 0.11], [0.045, 0.36, 0.24], brass, { taper: 1.05 });
    shape.box([sx, 0.18, 0.11], [0.04, 0.18, 0.22], brass, { taper: 0.28, pitch: Math.PI });
    shape.box([sx + 0.022, 0.32, 0.11], [0.024, 0.32, 0.19], sunGlow, { taper: 0.92 });
    shape.crystal([sx + 0.04, 0.41, 0.11], 0.045, 0.14, 4, {
      surface: 'plaster',
      tint: 0xfff6d4,
      glow: 2.1,
    });
  } else if (look.crest === 'halo') {
    // Isolde Wren's hovering miniature gravity singularity orb above her left hand.
    shape.crystal([shoulder + 0.02, 0.42, 0.16], 0.062, 0.13, 6, arcaneGlow);
    shape.box([shoulder + 0.02, 0.48, 0.16], [0.16, 0.016, 0.022], brass, {
      yaw: 0.5,
      pitch: 0.35,
    });
  }

  shape.bone = ARM_R;
  shape.box([-shoulder, 0.4, 0], [0.1 * b, 0.33, 0.11 * b], cloth, { taper: 1.15 });
  shape.box([-shoulder, 0.36, 0], [0.11 * b, 0.08, 0.12 * b], skin);
  if (look.weapon === 'torch') {
    // Held in the fist and pointing forward, so a raised arm swings it down like a club.
    shape.box([-shoulder, 0.39, 0.02], [0.035, 0.05, 0.34], wood);
    shape.crystal([-shoulder, 0.415, 0.3], 0.07, 0.18, 5, {
      surface: 'plaster',
      tint: 0xffb347,
      glow: 1.3,
    });
  } else if (look.weapon === 'wand') {
    if (look.crest === 'sun') {
      // Sol Maren's dawn lance: gilded shaft, winged solar crossguard, blazing crystal spearhead.
      shape.box([-shoulder, 0.39, 0.08], [0.032, 0.036, 0.58], brass);
      shape.box([-shoulder, 0.39, 0.34], [0.16, 0.05, 0.04], brass, { taper: 0.7 });
      shape.crystal([-shoulder, 0.41, 0.42], 0.068, 0.22, 5, sunGlow, { pitch: Math.PI / 2 });
    } else if (look.crest === 'halo') {
      // Isolde Wren's gravity staff: sleek dark-gold shaft with floating crystal and orbiting ring.
      shape.box([-shoulder, 0.39, 0.06], [0.028, 0.032, 0.5], brass);
      shape.crystal([-shoulder, 0.405, 0.37], 0.068, 0.17, 5, arcaneGlow);
      shape.box([-shoulder, 0.48, 0.37], [0.17, 0.02, 0.022], brass, { yaw: 0.4, pitch: 0.4 });
      shape.box([-shoulder, 0.48, 0.37], [0.022, 0.02, 0.17], arcaneGlow, {
        yaw: 0.4,
        pitch: -0.3,
      });
    } else {
      // A slim rod with a glowing stone at its tip, held pointing forward as a torch is.
      shape.box([-shoulder, 0.39, 0.03], [0.025, 0.03, 0.42], wood);
      shape.crystal([-shoulder, 0.405, 0.31], 0.06, 0.15, 5, {
        surface: 'plaster',
        tint: look.stone ?? 0xb48cff,
        glow: 1.7,
      });
    }
  } else if (look.weapon === 'blades') {
    shape.box([-shoulder, 0.38, 0.06], [0.065, 0.075, 0.06], iron);
    shape.box([-shoulder, 0.38, 0.19], [0.032, 0.055, 0.46], iron, { taper: 0.45 });
    shape.box([-shoulder + 0.016, 0.39, 0.24], [0.016, 0.036, 0.4], stormGlow, { taper: 0.25 });
    shape.box([-shoulder - 0.016, 0.39, 0.24], [0.016, 0.036, 0.4], stormGlow, { taper: 0.25 });
  } else if (look.weapon === 'hammer') {
    shape.box([-shoulder, 0.39, 0.1], [0.04, 0.05, 0.62], wood);
    shape.box([-shoulder, 0.33, 0.5], [0.2, 0.17, 0.26], iron);
  } else if (look.weapon === 'fists') {
    shape.box([-shoulder, 0.3, 0], [0.16 * b, 0.14, 0.17 * b], {
      surface: 'stone',
      tint: 0x9a9184,
    });
    shape.bone = ARM_L;
    shape.box([shoulder, 0.3, 0], [0.16 * b, 0.14, 0.17 * b], { surface: 'stone', tint: 0x9a9184 });
  }

  const geometry = shape.build();
  // Feet and hems are a little darker, as if dusty. The figure is one unit tall here.
  const position = geometry.getAttribute('position');
  const colour = geometry.getAttribute('color');
  for (let i = 0; i < position.count; i++) {
    const dust = 0.8 + 0.2 * Math.min(1, Math.max(0, position.getY(i)));
    colour.setXYZ(i, colour.getX(i) * dust, colour.getY(i) * dust, colour.getZ(i) * dust);
  }
  geometry.scale(look.height, look.height, look.height);
  return geometry;
}

/** Works out every pose of every movement and writes them into one texture. */
function bake(look: TroopLook): { poses: DataTexture; clips: Map<string, Clip> } {
  const pivot = pivots(look.bulk).map((point) => point.multiplyScalar(look.height));
  const baseSet = movements(look.weapon);
  const allMovements: Record<string, Movement> = { ...baseSet };
  const names: string[] = [...CLIP_NAMES];
  if (look.crest !== undefined) {
    const casts = castMovements(look.crest);
    for (const castName of CAST_CLIP_NAMES) {
      allMovements[castName] = casts[castName];
      names.push(castName);
    }
  }
  const clips = new Map<string, Clip>();
  let rows = 0;
  for (const name of names) {
    const movement = allMovements[name];
    if (movement === undefined) continue;
    const frames = Math.max(2, Math.round(movement.seconds * POSE_RATE) + 1);
    clips.set(name, {
      name,
      start: rows,
      frames,
      seconds: movement.seconds,
      loop: movement.loop,
      hit: (movement.hitAt ?? 0) * movement.seconds,
    });
    rows += frames;
  }

  const width = BONE_COUNT * 3;
  const data = new Float32Array(width * rows * 4);
  const world: Matrix4[] = Array.from({ length: BONE_COUNT }, () => new Matrix4());
  const local = new Matrix4();
  const turn = new Matrix4();
  const euler = new Euler();
  const skin = new Matrix4();
  const none: Turn = [0, 0, 0];

  for (const clip of clips.values()) {
    const movement = allMovements[clip.name];
    if (movement === undefined) continue;
    for (let frame = 0; frame < clip.frames; frame++) {
      // A looping clip's last pose is its first again, so it wraps without a jump.
      const t = frame / (clip.frames - 1);
      const pose = movement.pose(movement.loop ? t % 1 : t);
      for (let bone = 0; bone < BONE_COUNT; bone++) {
        const parent = PARENTS[bone] ?? -1;
        const at = pivot[bone] ?? new Vector3();
        const own = pose.bones?.[bone] ?? none;
        if (parent < 0) {
          const shift = pose.shift ?? none;
          const whole = pose.turn ?? none;
          local.makeTranslation(
            at.x + shift[0] * look.height,
            at.y + shift[1] * look.height,
            at.z + shift[2] * look.height,
          );
          local.multiply(turn.makeRotationFromEuler(euler.set(whole[0], whole[1], whole[2])));
          local.multiply(turn.makeRotationFromEuler(euler.set(own[0], own[1], own[2])));
          world[bone]?.copy(local);
        } else {
          const from = pivot[parent] ?? new Vector3();
          local.makeTranslation(at.x - from.x, at.y - from.y, at.z - from.z);
          local.multiply(turn.makeRotationFromEuler(euler.set(own[0], own[1], own[2])));
          world[bone]?.multiplyMatrices(world[parent] ?? local, local);
        }
        // What moves a point from where it rests to where this pose puts it.
        skin.copy(world[bone] ?? local).multiply(turn.makeTranslation(-at.x, -at.y, -at.z));
        const e = skin.elements;
        const offset = ((clip.start + frame) * width + bone * 3) * 4;
        // Three pixels, one for each row of the matrix: its turn in xyz and its shift in w.
        data.set([e[0] ?? 0, e[4] ?? 0, e[8] ?? 0, e[12] ?? 0], offset);
        data.set([e[1] ?? 0, e[5] ?? 0, e[9] ?? 0, e[13] ?? 0], offset + 4);
        data.set([e[2] ?? 0, e[6] ?? 0, e[10] ?? 0, e[14] ?? 0], offset + 8);
      }
    }
  }

  const poses = new DataTexture(data, width, rows, RGBAFormat, FloatType);
  poses.minFilter = NearestFilter;
  poses.magFilter = NearestFilter;
  poses.generateMipmaps = false;
  poses.needsUpdate = true;
  return { poses, clips };
}

/** Builds a stand-in troop: its shape, its skeleton and all its movements. */
export function buildStandInRig(look: TroopLook): Rig {
  const { poses, clips } = bake(look);
  return {
    geometry: figure(look),
    poses,
    boneCount: BONE_COUNT,
    influences: 1,
    clips,
    height: look.height,
  };
}

/** How each kind of troop looks until its real model arrives. */
export const TROOP_LOOKS: Readonly<Record<string, Omit<TroopLook, 'height'>>> = {
  kindling: { bulk: 1.05, weapon: 'torch', skin: 0xe8b98f, cloth: 0x8a5a3c, trim: 0x4a3a30 },
  glintshot: { bulk: 0.82, weapon: 'bow', skin: 0xdcae86, cloth: 0x3f6b5a, trim: 0x33403a },
  cragback: {
    bulk: 1.5,
    weapon: 'fists',
    skin: 0xb9a88f,
    cloth: 0x6f6658,
    trim: 0x4c463e,
    shell: true,
  },
  orrinVale: {
    bulk: 1.3,
    weapon: 'hammer',
    skin: 0xe0b48c,
    cloth: 0x7a7f8c,
    trim: 0x3a3f4c,
    cape: true,
    crest: 'titan',
  },
  // Slight and quick, in storm blue, wielding twin glowing lightning blades with a wind crest.
  vessaKirin: {
    bulk: 0.84,
    weapon: 'blades',
    skin: 0xe6bf9c,
    cloth: 0x365b8c,
    trim: 0x25324e,
    cape: true,
    stone: 0x78dcff,
    crest: 'storm',
  },
  // Slight, in deep violet-grey robes, framed by a floating grav-crystal halo and arcane wand.
  isoldeWren: {
    bulk: 0.84,
    weapon: 'wand',
    skin: 0xe9c4a2,
    cloth: 0x5a4c78,
    trim: 0x2f2a40,
    cape: true,
    stone: 0xc292ff,
    crest: 'halo',
  },
  // A radiant guardian in ivory and gold, crowned with a solar halo and dawn staff.
  solMaren: {
    bulk: 0.96,
    weapon: 'wand',
    skin: 0xe2b68e,
    cloth: 0xd9c9a0,
    trim: 0x8a6a3c,
    cape: true,
    stone: 0xffd690,
    crest: 'sun',
  },
};

export const DEFAULT_TROOP_LOOK: Omit<TroopLook, 'height'> = {
  bulk: 1,
  weapon: 'torch',
  skin: 0xe8b98f,
  cloth: 0x7a6a5a,
  trim: 0x4a4038,
};
