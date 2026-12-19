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
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  Euler,
  FloatType,
  Matrix4,
  NearestFilter,
  RGBAFormat,
  Vector3,
  type Texture,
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
  /** Optional PBR albedo texture preserved from textured glTF/GLB assets (Hunyuan3D 2.1). */
  readonly map?: Texture;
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
  return `${parts}|${rig.influences}|${rig.poses.type}:${rig.poses.format}|${rig.map === undefined ? 'vc' : 'tex'}`;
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

function movements(weapon: Weapon, crest?: TroopLook['crest']): Record<ClipName, Movement> {
  const ranged = weapon === 'bow';
  const idleMovement: Movement =
    crest === 'halo'
      ? {
          seconds: 2.6,
          loop: true,
          pose: (t) => {
            const s = Math.sin(t * TAU);
            const c = Math.cos(t * TAU);
            return {
              shift: [0, 0.095 + 0.024 * s, 0],
              bones: {
                [CHEST]: [-0.04 + 0.025 * s, 0.08 + 0.03 * c, 0],
                [HEAD]: [0.02 - 0.02 * s, -0.05 + 0.04 * Math.sin(t * TAU * 0.5), 0],
                [ARM_L]: [-0.62 + 0.05 * s, 0.24, 0.24 + 0.03 * c],
                [ARM_R]: [-0.56 - 0.04 * s, -0.16, -0.24 - 0.03 * c],
                [LEG_L]: [0.18 + 0.04 * s, 0, 0.06],
                [LEG_R]: [-0.08 - 0.04 * s, 0, -0.06],
              },
            };
          },
        }
      : crest === 'storm'
        ? {
            seconds: 2.0,
            loop: true,
            pose: (t) => {
              const s = Math.sin(t * TAU);
              return {
                shift: [0, -0.02 + 0.01 * s, 0],
                bones: {
                  [CHEST]: [0.1 + 0.025 * s, -0.14 + 0.03 * s, 0],
                  [HEAD]: [-0.08 - 0.02 * s, 0.12 + 0.04 * Math.sin(t * TAU * 0.5), 0],
                  [ARM_L]: [-0.55 + 0.04 * s, 0.2, 0.28 + 0.025 * s],
                  [ARM_R]: [-0.36 - 0.04 * s, -0.16, -0.34 - 0.025 * s],
                  [LEG_L]: [-0.15, 0, 0.08],
                  [LEG_R]: [0.16, 0, -0.08],
                },
              };
            },
          }
        : crest === 'sun'
          ? {
              seconds: 2.5,
              loop: true,
              pose: (t) => {
                const s = Math.sin(t * TAU);
                return {
                  shift: [0, 0.008 * s, 0],
                  bones: {
                    [CHEST]: [-0.04 + 0.022 * s, 0.14, 0],
                    [HEAD]: [0.02 - 0.018 * s, -0.1 + 0.04 * Math.sin(t * TAU * 0.5), 0],
                    [ARM_L]: [-0.74 + 0.03 * s, 0.42, 0.18 + 0.02 * s],
                    [ARM_R]: [-0.92 - 0.03 * s, -0.16, -0.22 - 0.02 * s],
                    [LEG_L]: [-0.08, 0, 0.06],
                    [LEG_R]: [0.08, 0, -0.06],
                  },
                };
              },
            }
          : {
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
            };

  const walkMovement: Movement =
    crest === 'halo'
      ? {
          seconds: 0.9,
          loop: true,
          pose: (t) => {
            const s = Math.sin(t * TAU);
            return {
              shift: [0, 0.11 + 0.022 * s, 0],
              bones: {
                [CHEST]: [0.18, 0.05 * s, 0],
                [HEAD]: [-0.14, -0.03 * s, 0],
                [ARM_L]: [-0.52 + 0.12 * s, 0.18, 0.28],
                [ARM_R]: [-0.46 - 0.12 * s, -0.12, -0.28],
                [LEG_L]: [0.34 + 0.08 * s, 0, 0.05],
                [LEG_R]: [0.22 - 0.08 * s, 0, -0.05],
              },
            };
          },
        }
      : {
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
        };

  return {
    idle: idleMovement,
    walk: walkMovement,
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

/** Heroic clip names baked for crested Paragon rigs (ability casts plus a showcase/victory pose). */
export const HERO_CLIP_NAMES = ['cast0', 'cast1', 'cast2', 'victory'] as const;
export type HeroClipName = (typeof HERO_CLIP_NAMES)[number];

function heroMovements(crest: TroopLook['crest']): Record<HeroClipName, Movement> {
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
      // Heroic victory / showcase flourish — athletic stance with storm blades posed high and wide.
      victory: {
        seconds: 1.8,
        loop: true,
        pose: (t) => {
          const s = Math.sin(t * TAU);
          return {
            shift: [0, -0.015 + 0.012 * s, 0],
            bones: {
              [CHEST]: [-0.06 + 0.025 * s, -0.22 + 0.03 * s, 0],
              [HEAD]: [-0.04 - 0.02 * s, 0.2, 0],
              [ARM_L]: [-0.85 + 0.04 * s, 0.22, 0.62 + 0.03 * s],
              [ARM_R]: [-1.92 - 0.05 * s, -0.22, -0.42 - 0.03 * s],
              [LEG_L]: [-0.22, 0, 0.1],
              [LEG_R]: [0.24, 0, -0.1],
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
            shift: [0, 0.095 + 0.14 * lift, 0.05 * press],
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
            shift: [0, 0.095 + 0.1 * hoist, 0.09 * throwFwd],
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
            shift: [0, 0.095 + 0.22 * ascend - 0.06 * pull, 0],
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
      // Heroic victory / showcase pose — transcendent levitating hover presenting orb and staff.
      victory: {
        seconds: 2.2,
        loop: true,
        pose: (t) => {
          const s = Math.sin(t * TAU);
          return {
            shift: [0, 0.15 + 0.024 * s, 0],
            bones: {
              [CHEST]: [-0.08 + 0.02 * s, 0.14, 0],
              [HEAD]: [-0.05 - 0.02 * s, -0.1, 0],
              [ARM_L]: [-1.25 + 0.05 * s, 0.28, 0.42 + 0.03 * s],
              [ARM_R]: [-1.68 - 0.04 * s, -0.22, -0.34 - 0.03 * s],
              [LEG_L]: [0.24 + 0.04 * s, 0, 0.08],
              [LEG_R]: [-0.12 - 0.04 * s, 0, -0.08],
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
      // Heroic victory / showcase pose — kite shield presented forward and dawn lance raised high.
      victory: {
        seconds: 2.0,
        loop: true,
        pose: (t) => {
          const s = Math.sin(t * TAU);
          return {
            shift: [0, 0.015 + 0.01 * s, 0],
            bones: {
              [CHEST]: [-0.1 + 0.02 * s, 0.2, 0],
              [HEAD]: [-0.06 - 0.015 * s, -0.16, 0],
              [ARM_L]: [-0.95 + 0.03 * s, 0.48, 0.22 + 0.02 * s],
              [ARM_R]: [-2.18 - 0.04 * s, -0.18, -0.32 - 0.02 * s],
              [LEG_L]: [-0.12, 0, 0.08],
              [LEG_R]: [0.14, 0, -0.08],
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
    victory: {
      seconds: 2.0,
      loop: true,
      pose: (t) => {
        const s = Math.sin(t * TAU);
        return {
          shift: [0, 0.015 * s, 0],
          bones: {
            [CHEST]: [-0.12 + 0.025 * s, 0.12, 0],
            [HEAD]: [-0.1, -0.08, 0],
            [ARM_L]: [-0.65 + 0.04 * s, 0.15, 0.45],
            [ARM_R]: [-2.25 - 0.04 * s, -0.15, -0.35],
            [LEG_L]: [-0.1, 0, 0.1],
            [LEG_R]: [0.1, 0, -0.1],
          },
        };
      },
    },
  };
}

/** Visual mastery prestige flourish tier: 0 = base, 1 = Rank 8 Gilded Crest, 2 = Rank 10 Starforged Aura. */
export type PrestigeTier = 0 | 1 | 2;

/** Maps a Paragon mastery rank (1..10) to its visual prestige flourish tier. */
export function prestigeFromRank(rank: number): PrestigeTier {
  if (rank >= 10) return 2;
  if (rank >= 8) return 1;
  return 0;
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
  /** Optional Mastery prestige trim (1 = Rank 8 Gilded Crest, 2 = Rank 10 Starforged Aura). */
  readonly prestige?: PrestigeTier;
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

/** Places a tapered rectangular strut from `from` to `to` in local rig coordinates. */
function addStrut(
  shape: ShapeBuilder,
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  width: number,
  depth: number,
  style: Style,
  taper = 1,
): void {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-5) return;
  const pitch = Math.acos(Math.max(-1, Math.min(1, dy / length)));
  const yaw = Math.atan2(dx, dz);
  shape.box(from, [width, length, depth], style, { yaw, pitch, taper });
}

/** Computes a point on a tilted ring centred at `centre`. */
function ringPoint(
  centre: readonly [number, number, number],
  radius: number,
  angle: number,
  tiltX: number,
  tiltZ: number,
): readonly [number, number, number] {
  const lx = Math.cos(angle) * radius;
  const lz = Math.sin(angle) * radius;
  const y1 = -lz * Math.sin(tiltX);
  const z1 = lz * Math.cos(tiltX);
  const x2 = lx * Math.cos(tiltZ) - y1 * Math.sin(tiltZ);
  const y2 = lx * Math.sin(tiltZ) + y1 * Math.cos(tiltZ);
  return [centre[0] + x2, centre[1] + y2, centre[2] + z1];
}

/** Adds a continuous tilted polygonal ring built from connected struts. */
function addTiltedRing(
  shape: ShapeBuilder,
  centre: readonly [number, number, number],
  radius: number,
  segments: number,
  thickness: number,
  tiltX: number,
  tiltZ: number,
  styleAt: (index: number) => Style,
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    const p0 = ringPoint(centre, radius, a0, tiltX, tiltZ);
    const p1 = ringPoint(centre, radius, a1, tiltX, tiltZ);
    addStrut(shape, p0, p1, thickness, thickness, styleAt(i));
  }
}

/** Adds an arched dorsal halo (from `startAngle` to `endAngle` in XY behind the figure). */
function addDorsalArc(
  shape: ShapeBuilder,
  centre: readonly [number, number, number],
  radius: number,
  segments: number,
  thickness: number,
  startAngle: number,
  endAngle: number,
  styleAt: (index: number) => Style,
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = startAngle + ((endAngle - startAngle) * i) / segments;
    const a1 = startAngle + ((endAngle - startAngle) * (i + 1)) / segments;
    const p0: readonly [number, number, number] = [
      centre[0] + Math.cos(a0) * radius,
      centre[1] + Math.sin(a0) * radius,
      centre[2],
    ];
    const p1: readonly [number, number, number] = [
      centre[0] + Math.cos(a1) * radius,
      centre[1] + Math.sin(a1) * radius,
      centre[2],
    ];
    addStrut(shape, p0, p1, thickness, thickness * 1.15, styleAt(i));
  }
}

/** Adds twin-blade storm gauntlet geometry to either arm (`side` = +1 left, -1 right). */
function addStormGauntlet(
  shape: ShapeBuilder,
  armX: number,
  side: 1 | -1,
  b: number,
  iron: Style,
  steel: Style,
  stormGlow: Style,
  stormCore: Style,
): void {
  // Contoured forearm vambrace and cuff.
  shape.box([armX, 0.37, 0.01], [0.125 * b, 0.19, 0.135 * b], iron, { taper: 0.9 });
  shape.box([armX + side * 0.03 * b, 0.42, 0.02], [0.045 * b, 0.14, 0.11 * b], steel, {
    taper: 0.78,
  });
  // Knuckle guard housing and twin emitter rails.
  shape.box([armX, 0.375, 0.075], [0.082, 0.088, 0.085], iron, { taper: 0.9 });
  shape.box([armX, 0.39, 0.105], [0.095, 0.055, 0.05], steel);
  // Central sculpted steel spine blade.
  shape.box([armX, 0.382, 0.21], [0.03, 0.058, 0.48], iron, { taper: 0.38 });
  shape.box([armX, 0.39, 0.23], [0.016, 0.034, 0.44], steel, { taper: 0.3 });
  // Forked twin luminous cyan plasma blades flanking the spine.
  shape.box([armX + 0.024, 0.392, 0.26], [0.016, 0.042, 0.44], stormGlow, {
    taper: 0.2,
    yaw: 0.04,
  });
  shape.box([armX - 0.024, 0.392, 0.26], [0.016, 0.042, 0.44], stormGlow, {
    taper: 0.2,
    yaw: -0.04,
  });
  // Luminous white-cyan energy arc bridging the emitter fork.
  addStrut(
    shape,
    [armX + 0.028, 0.415, 0.13],
    [armX - 0.028, 0.425, 0.22],
    0.014,
    0.014,
    stormCore,
  );
  addStrut(shape, [armX - 0.026, 0.41, 0.25], [armX + 0.022, 0.42, 0.36], 0.012, 0.012, stormCore);
  // Rear stabilizer fin on the gauntlet.
  shape.box([armX + side * 0.02, 0.41, -0.06], [0.024, 0.06, 0.11], stormGlow, {
    taper: 0.3,
    pitch: -0.35,
  });
}

/** Adds optional Rank 8 Gilded Crest and Rank 10 Starforged Aura mastery flourishes. */
function addPrestigeFlourishes(
  shape: ShapeBuilder,
  look: TroopLook,
  b: number,
  shoulder: number,
): void {
  const prestige = look.prestige ?? 0;
  if (prestige <= 0) return;

  const gilded: Style = { surface: 'metal', tint: 0xf4cf6b, metal: 0.92 };
  const deepGold: Style = { surface: 'metal', tint: 0xc99738, metal: 0.88 };
  const starGlow: Style = { surface: 'plaster', tint: 0xfff0b8, glow: 2.25 };

  // Rank 8 (prestige >= 1): Gilded Crest — ornate gold shoulder filigree, waist clasp & crown trim.
  shape.bone = HIPS;
  shape.box([0, 0.43, 0.125 * b], [0.13 * b, 0.06, 0.045], gilded, { taper: 0.82 });
  shape.crystal([0, 0.435, 0.15 * b], 0.028, 0.06, 4, deepGold);

  shape.bone = CHEST;
  for (const side of [1, -1] as const) {
    // Swept gilded shoulder crest arcs framing each pauldron.
    addStrut(
      shape,
      [side * 0.19 * b, 0.74, 0.06],
      [side * 0.31 * b, 0.82, -0.03],
      0.026,
      0.032,
      gilded,
      0.55,
    );
    addStrut(
      shape,
      [side * 0.22 * b, 0.72, -0.06],
      [side * 0.33 * b, 0.78, -0.1],
      0.022,
      0.026,
      deepGold,
      0.45,
    );
    // Collarbone gilded filigree bars.
    addStrut(shape, [0, 0.69, 0.125 * b], [side * 0.16 * b, 0.74, 0.08 * b], 0.02, 0.022, gilded);
  }

  shape.bone = HEAD;
  // Gilded laurel / diadem brow filigree.
  shape.box([0, 0.955, 0.095], [0.25, 0.026, 0.03], gilded, { taper: 0.9 });
  addStrut(shape, [0.11, 0.96, 0.07], [0.16, 1.03, -0.02], 0.02, 0.022, gilded, 0.4);
  addStrut(shape, [-0.11, 0.96, 0.07], [-0.16, 1.03, -0.02], 0.02, 0.022, gilded, 0.4);
  shape.crystal([0, 0.97, 0.115], 0.025, 0.065, 4, gilded);

  if (prestige < 2) return;

  // Rank 10 (prestige >= 2): Starforged Aura — luminous faceted starforged crystal crown & dorsal star-shard halo.
  shape.bone = HEAD;
  shape.crystal([0, 1.11, -0.02], 0.044, 0.145, 5, starGlow);
  shape.crystal([0.11, 1.07, -0.03], 0.028, 0.095, 4, starGlow, {
    yaw: Math.PI / 2,
    pitch: 0.28,
  });
  shape.crystal([-0.11, 1.07, -0.03], 0.028, 0.095, 4, starGlow, {
    yaw: -Math.PI / 2,
    pitch: 0.28,
  });

  shape.bone = CHEST;
  const haloCentre: readonly [number, number, number] = [0, 0.78, -0.17 * b];
  const haloRadius = 0.44 * b;
  addDorsalArc(shape, haloCentre, haloRadius, 10, 0.018, -0.15 * Math.PI, 1.15 * Math.PI, (i) =>
    i % 2 === 0 ? gilded : starGlow,
  );
  // Faceted star-shards orbiting the dorsal starforged arc.
  for (let i = 0; i < 7; i++) {
    const angle = (-0.08 + (1.16 * i) / 6) * Math.PI;
    const sx = haloCentre[0] + Math.cos(angle) * (haloRadius + 0.035);
    const sy = haloCentre[1] + Math.sin(angle) * (haloRadius + 0.035);
    const major = i % 2 === 1;
    shape.crystal(
      [sx, sy, haloCentre[2] - 0.01],
      major ? 0.034 : 0.024,
      major ? 0.11 : 0.075,
      4,
      major ? starGlow : gilded,
    );
  }

  // Starforged gilded spurs on both vambraces.
  shape.bone = ARM_L;
  shape.crystal([shoulder + 0.04 * b, 0.44, -0.03], 0.022, 0.075, 4, starGlow, { pitch: -0.45 });
  shape.bone = ARM_R;
  shape.crystal([-shoulder - 0.04 * b, 0.44, -0.03], 0.022, 0.075, 4, starGlow, { pitch: -0.45 });
}

function figure(look: TroopLook): BufferGeometry {
  const b = look.bulk;
  const skin: Style = { surface: 'plaster', tint: look.skin };
  const cloth: Style = { surface: 'plaster', tint: look.cloth };
  const trim: Style = { surface: 'plaster', tint: look.trim };
  const team: Style = { surface: 'plaster', tint: 0xffffff, team: 1 };
  const iron: Style = { surface: 'metal', tint: 0x566070, metal: 0.82 };
  const steel: Style = { surface: 'metal', tint: 0xaab8cc, metal: 0.88 };
  const wood: Style = { surface: 'timber', tint: 0x6b4a30 };
  const brass: Style = { surface: 'metal', tint: 0xd4a64a, metal: 0.86 };
  const brightGold: Style = { surface: 'metal', tint: 0xf0c960, metal: 0.9 };
  const ivory: Style = { surface: 'plaster', tint: 0xeae0c6 };
  const lavender: Style = { surface: 'plaster', tint: 0x8f76ba };
  const darkVisor: Style = { surface: 'metal', tint: 0x1c2536, metal: 0.7 };
  const stormGlow: Style = { surface: 'plaster', tint: 0x3ac6ff, glow: 1.55 };
  const stormCore: Style = { surface: 'plaster', tint: 0xc8f4ff, glow: 1.95 };
  const arcaneGlow: Style = { surface: 'plaster', tint: 0x9b5cff, glow: 1.65 };
  const arcaneCore: Style = { surface: 'plaster', tint: 0xe6c8ff, glow: 2.0 };
  const sunGlow: Style = { surface: 'plaster', tint: 0xffb338, glow: 1.65 };
  const sunCore: Style = { surface: 'plaster', tint: 0xfff0b8, glow: 2.0 };

  const shape = new ShapeBuilder();
  const shoulder = 0.21 * b;
  const hip = 0.085 * b;

  // --- LEGS ---
  for (const side of [1, -1] as const) {
    const legX = side * hip;
    shape.bone = side > 0 ? LEG_L : LEG_R;
    shape.box([legX, 0, 0], [0.13 * b, 0.4, 0.16 * b], trim, { taper: 1.05 });
    shape.box([legX, 0, 0.03], [0.14 * b, 0.07, 0.22 * b], look.crest === 'sun' ? brass : wood);

    if (look.crest === 'storm') {
      // Layered storm-runner greaves, knee-cops, and crackling ankle thrusters.
      shape.box([legX, 0.08, 0.03], [0.148 * b, 0.21, 0.15 * b], iron, { taper: 0.9 });
      shape.box([legX, 0.25, 0.06], [0.115 * b, 0.08, 0.07 * b], steel, { taper: 0.72 });
      // Swept ankle thruster pod mounted to the rear-outer calf.
      shape.box([legX + side * 0.045 * b, 0.08, -0.075], [0.068 * b, 0.13, 0.115], iron, {
        taper: 0.75,
        pitch: 0.26,
      });
      shape.box([legX + side * 0.055 * b, 0.14, -0.065], [0.045 * b, 0.07, 0.09], steel, {
        taper: 0.6,
        pitch: 0.35,
      });
      // Glowing cyan thruster exhaust flare & crackling winglet.
      shape.crystal([legX + side * 0.05 * b, 0.015, -0.11], 0.03, 0.095, 4, stormGlow, {
        pitch: 0.38,
      });
      shape.box([legX + side * 0.085 * b, 0.11, -0.08], [0.018, 0.1, 0.09], stormCore, {
        taper: 0.25,
        pitch: -0.42,
      });
    } else if (look.crest === 'sun') {
      // Layered ivory-gold greaves, gilded knee-cops, and solar-crested sabatons.
      shape.box([legX, 0.07, 0.025], [0.152 * b, 0.22, 0.16 * b], ivory, { taper: 0.94 });
      shape.box([legX, 0.08, 0.075], [0.07 * b, 0.18, 0.045], brass, { taper: 0.8 });
      shape.box([legX, 0.26, 0.06], [0.13 * b, 0.09, 0.085 * b], brightGold, { taper: 0.74 });
      shape.box([legX + side * 0.06 * b, 0.15, 0.0], [0.035 * b, 0.14, 0.12 * b], brass, {
        taper: 0.7,
      });
      shape.box([legX, 0.015, 0.08], [0.12 * b, 0.055, 0.13 * b], ivory, { taper: 0.75 });
    } else if (look.crest === 'halo') {
      // Delicate golden ankle circlet peeking beneath Isolde's levitating robe hem.
      shape.box([legX, 0.09, 0.0], [0.14 * b, 0.026, 0.165 * b], brass);
    }
  }

  // --- HIPS ---
  shape.bone = HIPS;
  shape.box([0, 0.33, 0], [0.31 * b, 0.16, 0.21 * b], cloth);
  shape.box([0, 0.42, 0], [0.33 * b, 0.05, 0.23 * b], look.crest === 'sun' ? brass : wood);
  if (look.crest === 'halo') {
    // Layered flared arcane robe skirt with golden hem & filigreed central stole.
    shape.box([0, 0.11, -0.015], [0.43 * b, 0.31, 0.3 * b], trim, { taper: 0.68 });
    shape.box([0, 0.14, -0.02], [0.39 * b, 0.28, 0.27 * b], cloth, { taper: 0.72 });
    shape.box([0, 0.12, -0.015], [0.44 * b, 0.032, 0.31 * b], brass, { taper: 0.96 });
    // Central team-coloured stole framed with twin vertical golden filigree borders.
    shape.box([0, 0.15, 0.125 * b], [0.155 * b, 0.29, 0.032], team, { taper: 0.72 });
    shape.box([0.072 * b, 0.155, 0.135 * b], [0.022 * b, 0.28, 0.022], brass, { taper: 0.78 });
    shape.box([-0.072 * b, 0.155, 0.135 * b], [0.022 * b, 0.28, 0.022], brass, { taper: 0.78 });
    // Ornate waist medallion with amethyst crystal core.
    shape.box([0, 0.415, 0.12 * b], [0.13 * b, 0.065, 0.05], brass, { taper: 0.85 });
    shape.crystal([0, 0.42, 0.145 * b], 0.026, 0.065, 4, arcaneGlow);
  } else if (look.crest === 'sun') {
    // Layered ivory-gold tassets & gilded front/back sentinel tabard.
    shape.box([0, 0.14, 0.12 * b], [0.175 * b, 0.29, 0.035], team, { taper: 0.76 });
    shape.box([0, 0.14, 0.13 * b], [0.19 * b, 0.035, 0.03], brightGold);
    shape.box([0, 0.15, -0.12 * b], [0.19 * b, 0.28, 0.035], team, { taper: 0.8 });
    for (const side of [1, -1] as const) {
      // Upper ivory tasset lamina + lower gilded fluted tasset plate.
      shape.box([side * 0.165 * b, 0.27, 0.01], [0.095 * b, 0.14, 0.23 * b], ivory, {
        taper: 0.85,
      });
      shape.box([side * 0.175 * b, 0.18, 0.01], [0.08 * b, 0.12, 0.2 * b], brass, { taper: 0.72 });
      shape.box([side * 0.195 * b, 0.27, 0.05], [0.024, 0.13, 0.04], brightGold);
    }
    shape.box([0, 0.42, 0.12 * b], [0.14 * b, 0.065, 0.055], brightGold);
    shape.crystal([0, 0.425, 0.148 * b], 0.026, 0.06, 4, sunGlow);
  } else if (look.crest === 'storm') {
    // Sleek storm-runner utility belt, glowing cyan clasp, and aerodynamic hip plates.
    shape.box([0, 0.415, 0.12 * b], [0.11 * b, 0.06, 0.05], steel);
    shape.crystal([0, 0.42, 0.145 * b], 0.028, 0.06, 4, stormGlow);
    shape.box([0, 0.24, 0.115 * b], [0.12 * b, 0.17, 0.028], team, { taper: 0.55 });
    for (const side of [1, -1] as const) {
      shape.box([side * 0.165 * b, 0.27, 0], [0.068 * b, 0.16, 0.2 * b], iron, { taper: 0.72 });
      shape.box([side * 0.19 * b, 0.3, 0.02], [0.024, 0.11, 0.13 * b], steel, { taper: 0.6 });
    }
  }

  // --- CHEST ---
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
  // Standard cape for non-custom-mantle rigs; storm/halo/sun sculpt bespoke layered capes below.
  if (
    look.cape === true &&
    look.crest !== 'storm' &&
    look.crest !== 'halo' &&
    look.crest !== 'sun'
  ) {
    shape.box([0, 0.2, -0.13 * b], [0.36 * b, 0.56, 0.03], team, { taper: 0.8, pitch: 0.12 });
  }
  if (look.crest === 'titan') {
    // Broad gilded pauldrons for Orrin Vale.
    shape.box([0.23 * b, 0.67, 0], [0.16 * b, 0.12, 0.22 * b], brass, { taper: 0.85 });
    shape.box([-0.23 * b, 0.67, 0], [0.16 * b, 0.12, 0.22 * b], brass, { taper: 0.85 });
  } else if (look.crest === 'storm') {
    // Vessa Kirin: sculpted V-taper storm-cuirass, layered shoulder plates, and wind-billowing energy scarf.
    shape.box([0, 0.47, 0.025], [0.27 * b, 0.12, 0.19 * b], trim, { taper: 1.12 });
    shape.box([0, 0.57, 0.032], [0.32 * b, 0.15, 0.21 * b], iron, { taper: 1.18 });
    shape.box([0, 0.68, 0.025], [0.36 * b, 0.07, 0.23 * b], steel, { taper: 0.9 });
    // Sculpted layered chest chevron ribs & luminous cyan storm capacitor core.
    shape.crystal([0, 0.54, 0.145 * b], 0.056, 0.145, 4, stormGlow);
    shape.crystal([0, 0.565, 0.165 * b], 0.026, 0.085, 4, stormCore);
    addStrut(shape, [0.025, 0.56, 0.145 * b], [0.16 * b, 0.7, 0.095 * b], 0.028, 0.024, steel);
    addStrut(shape, [-0.025, 0.56, 0.145 * b], [-0.16 * b, 0.7, 0.095 * b], 0.028, 0.024, steel);
    addStrut(shape, [0.03, 0.5, 0.135 * b], [0.14 * b, 0.58, 0.1 * b], 0.022, 0.02, brass);
    addStrut(shape, [-0.03, 0.5, 0.135 * b], [-0.14 * b, 0.58, 0.1 * b], 0.022, 0.02, brass);

    // Layered aerodynamic pauldrons + swept luminous cyan shoulder fins.
    for (const side of [1, -1] as const) {
      shape.box([side * 0.235 * b, 0.66, -0.01], [0.19 * b, 0.115, 0.25 * b], iron, {
        taper: 0.64,
        pitch: -0.22,
      });
      shape.box([side * 0.255 * b, 0.71, -0.015], [0.16 * b, 0.065, 0.21 * b], steel, {
        taper: 0.55,
        pitch: -0.26,
      });
      shape.box([side * 0.285 * b, 0.75, -0.05], [0.042, 0.15, 0.22], stormGlow, {
        taper: 0.26,
        pitch: -0.52,
      });
      shape.box([side * 0.295 * b, 0.77, -0.06], [0.02, 0.11, 0.16], stormCore, {
        taper: 0.2,
        pitch: -0.56,
      });
    }

    // High wrapped crimson storm-scarf collar + wind-billowing multi-segment scarf & energy ribbon!
    shape.box([0, 0.72, 0.015], [0.35 * b, 0.075, 0.27 * b], team, { taper: 0.96 });
    shape.box([0, 0.735, 0.135 * b], [0.12 * b, 0.048, 0.042], brass);
    // Ribbon A: billowing crimson team scarf sweeping gracefully out to the left-back in 3 articulated folds.
    addStrut(
      shape,
      [0.1 * b, 0.73, -0.06 * b],
      [0.28 * b, 0.69, -0.15 * b],
      0.11 * b,
      0.03,
      team,
      0.9,
    );
    addStrut(
      shape,
      [0.28 * b, 0.69, -0.15 * b],
      [0.44 * b, 0.56, -0.24 * b],
      0.095 * b,
      0.024,
      team,
      0.78,
    );
    addStrut(
      shape,
      [0.44 * b, 0.56, -0.24 * b],
      [0.54 * b, 0.44, -0.32 * b],
      0.07 * b,
      0.018,
      stormGlow,
      0.26,
    );
    // Ribbon B: trailing luminous cyan storm-energy ribbon curving out behind the right shoulder.
    addStrut(
      shape,
      [-0.08 * b, 0.72, -0.09 * b],
      [-0.22 * b, 0.63, -0.2 * b],
      0.088 * b,
      0.024,
      cloth,
      0.86,
    );
    addStrut(
      shape,
      [-0.22 * b, 0.63, -0.2 * b],
      [-0.36 * b, 0.5, -0.31 * b],
      0.072 * b,
      0.02,
      stormGlow,
      0.66,
    );
    addStrut(
      shape,
      [-0.36 * b, 0.5, -0.31 * b],
      [-0.45 * b, 0.39, -0.4 * b],
      0.048 * b,
      0.014,
      stormCore,
      0.22,
    );
  } else if (look.crest === 'halo') {
    // Isolde Wren: layered arcane mantle/cloak with golden filigreed stole, high collar & unobstructed celestial gravity rings.
    shape.box([0, 0.61, -0.025], [0.48 * b, 0.15, 0.29 * b], trim, { taper: 0.78 });
    shape.box([0, 0.65, -0.02], [0.43 * b, 0.11, 0.26 * b], cloth, { taper: 0.84 });
    // Golden filigreed stole draping over shoulders & sternum brooch.
    shape.box([0.11 * b, 0.49, 0.11 * b], [0.055 * b, 0.26, 0.03], brass, { taper: 0.92 });
    shape.box([-0.11 * b, 0.49, 0.11 * b], [0.055 * b, 0.26, 0.03], brass, { taper: 0.92 });
    shape.box([0.11 * b, 0.5, 0.12 * b], [0.028 * b, 0.24, 0.024], team);
    shape.box([-0.11 * b, 0.5, 0.12 * b], [0.028 * b, 0.24, 0.024], team);
    shape.crystal([0, 0.59, 0.135 * b], 0.044, 0.11, 5, arcaneGlow);
    // High sculpted arcane collar framing her neck and crown.
    shape.box([0, 0.73, -0.085], [0.4 * b, 0.16, 0.11 * b], trim, { taper: 1.34, pitch: -0.32 });
    shape.box([0, 0.74, -0.075], [0.34 * b, 0.14, 0.075 * b], team, { taper: 1.24, pitch: -0.3 });
    shape.box([0, 0.86, -0.115], [0.44 * b, 0.024, 0.04], brass, { pitch: -0.32 });
    // Flowing layered twilight cloak behind her shoulders.
    shape.box([0, 0.18, -0.15 * b], [0.42 * b, 0.56, 0.035], trim, { taper: 0.76, pitch: 0.16 });
    shape.box([0, 0.22, -0.13 * b], [0.32 * b, 0.5, 0.028], lavender, { taper: 0.7, pitch: 0.14 });

    // Double-tilted concentric orbiting gravity rings framed behind her shoulders so her face stays completely clear!
    const orbitCentre: readonly [number, number, number] = [0, 0.86, -0.16 * b];
    const outerRadius = 0.44 * b;
    const innerRadius = 0.32 * b;
    addTiltedRing(shape, orbitCentre, outerRadius, 14, 0.019, 1.32, 0.22, (i) =>
      i % 2 === 0 ? brass : arcaneGlow,
    );
    addTiltedRing(shape, orbitCentre, innerRadius, 12, 0.015, 1.18, -0.32, (i) =>
      i % 2 === 0 ? arcaneGlow : brass,
    );
    // 4 faceted amethyst crystal shards locked along the outer tilted gravity ring.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.35;
      const p = ringPoint(orbitCentre, outerRadius + 0.022, a, 1.32, 0.22);
      shape.crystal(
        [p[0], p[1] - 0.06, p[2]],
        0.036,
        0.135,
        5,
        i % 2 === 0 ? arcaneGlow : arcaneCore,
      );
    }
    // 2 inner counter-orbiting golden astrolabe crystals.
    for (const a of [0.65, 0.65 + Math.PI]) {
      const p = ringPoint(orbitCentre, innerRadius + 0.018, a, 1.18, -0.32);
      shape.crystal([p[0], p[1] - 0.045, p[2]], 0.026, 0.095, 5, brass);
    }
  } else if (look.crest === 'sun') {
    // Sol Maren: sculpted ivory-gold breastplate cuirass, winged pauldrons & radiant dorsal halo.
    shape.box([0, 0.48, 0.025], [0.35 * b, 0.27, 0.225 * b], ivory, { taper: 1.15 });
    shape.box([0, 0.5, 0.04], [0.27 * b, 0.21, 0.2 * b], brass, { taper: 1.12 });
    shape.box([0, 0.71, 0.0], [0.46 * b, 0.075, 0.27 * b], brightGold, { taper: 1.06 });
    // Sternum solar emblem with radiating gold filigree bars.
    shape.crystal([0, 0.555, 0.15 * b], 0.052, 0.135, 4, sunGlow);
    shape.crystal([0, 0.575, 0.165 * b], 0.025, 0.08, 4, sunCore);
    addStrut(shape, [0, 0.62, 0.145 * b], [0.13 * b, 0.68, 0.11 * b], 0.02, 0.02, brightGold);
    addStrut(shape, [0, 0.62, 0.145 * b], [-0.13 * b, 0.68, 0.11 * b], 0.02, 0.02, brightGold);

    // Layered ivory-gold winged pauldrons.
    for (const side of [1, -1] as const) {
      shape.box([side * 0.255 * b, 0.7, -0.01], [0.19 * b, 0.12, 0.26 * b], ivory, {
        taper: 0.74,
        pitch: -0.14,
      });
      shape.box([side * 0.275 * b, 0.75, -0.015], [0.17 * b, 0.07, 0.22 * b], brass, {
        taper: 0.65,
        pitch: -0.18,
      });
      shape.box([side * 0.33 * b, 0.8, -0.04], [0.038, 0.145, 0.2], sunGlow, {
        taper: 0.26,
        pitch: -0.38,
      });
      shape.box([side * 0.35 * b, 0.77, -0.05], [0.028, 0.11, 0.16], brightGold, {
        taper: 0.3,
        pitch: -0.48,
      });
    }

    // Regal crimson-and-gold split sentinel cape.
    shape.box([0, 0.18, -0.14 * b], [0.4 * b, 0.57, 0.032], team, { taper: 0.84, pitch: 0.13 });
    shape.box([0, 0.18, -0.145 * b], [0.41 * b, 0.04, 0.03], brightGold, { pitch: 0.13 });

    // Radiant dorsal sunburst halo behind Sol Maren's shoulders and crown.
    const haloCentre: readonly [number, number, number] = [0, 0.85, -0.14 * b];
    const haloRadius = 0.35 * b;
    addDorsalArc(shape, haloCentre, haloRadius, 12, 0.022, -0.1 * Math.PI, 1.1 * Math.PI, (i) =>
      i % 2 === 0 ? brightGold : brass,
    );
    for (let i = 0; i < 9; i++) {
      const a = (-0.08 + (1.16 * i) / 8) * Math.PI;
      const major = i % 2 === 0;
      const rayLen = major ? 0.16 : 0.095;
      const base: readonly [number, number, number] = [
        haloCentre[0] + Math.cos(a) * (haloRadius - 0.01),
        haloCentre[1] + Math.sin(a) * (haloRadius - 0.01),
        haloCentre[2],
      ];
      const tip: readonly [number, number, number] = [
        haloCentre[0] + Math.cos(a) * (haloRadius + rayLen),
        haloCentre[1] + Math.sin(a) * (haloRadius + rayLen),
        haloCentre[2] - 0.015,
      ];
      addStrut(
        shape,
        base,
        tip,
        major ? 0.036 : 0.024,
        major ? 0.026 : 0.02,
        major ? sunGlow : brightGold,
        0.22,
      );
    }
  }

  // --- HEAD ---
  shape.bone = HEAD;
  if (look.crest === 'storm') {
    // Sculpted full aerodynamic storm-helm: tapered dark-steel shell, face-mask, glowing visor & swept fins.
    shape.drum([0, 0.76, 0], 0.1, 0.125, 0.19, 8, iron);
    shape.box([0, 0.76, 0.03], [0.165, 0.095, 0.17], darkVisor, { taper: 1.12 });
    shape.box([0, 0.91, -0.01], [0.245, 0.095, 0.255], iron, { taper: 0.78 });
    shape.box([0, 0.965, -0.02], [0.185, 0.055, 0.225], steel, { taper: 0.68 });
    // Sculpted steel brow overhang & angled cheek armor plates framing the luminous visor.
    shape.box([0, 0.895, 0.095], [0.235, 0.032, 0.065], steel, { taper: 0.85, pitch: 0.12 });
    shape.box([0.11, 0.77, 0.045], [0.052, 0.125, 0.155], steel, { taper: 0.76 });
    shape.box([-0.11, 0.77, 0.045], [0.052, 0.125, 0.155], steel, { taper: 0.76 });
    // Contoured jaw respirator crest.
    shape.box([0, 0.765, 0.105], [0.09, 0.065, 0.055], steel, { taper: 0.72 });
    // Aerodynamic glowing storm-visor & crisp optic line.
    shape.box([0, 0.845, 0.11], [0.215, 0.052, 0.045], stormGlow, { taper: 0.9 });
    shape.box([0, 0.86, 0.128], [0.175, 0.018, 0.024], stormCore);
    // Swept aerodynamic temple crest fins & dorsal ridge fin.
    shape.box([0.135, 0.95, -0.06], [0.034, 0.19, 0.23], stormGlow, { pitch: -0.54, taper: 0.24 });
    shape.box([-0.135, 0.95, -0.06], [0.034, 0.19, 0.23], stormGlow, { pitch: -0.54, taper: 0.24 });
    shape.box([0.128, 0.94, -0.04], [0.024, 0.14, 0.18], steel, { pitch: -0.46, taper: 0.35 });
    shape.box([-0.128, 0.94, -0.04], [0.024, 0.14, 0.18], steel, { pitch: -0.46, taper: 0.35 });
    shape.box([0, 0.995, -0.06], [0.032, 0.155, 0.21], iron, { pitch: -0.44, taper: 0.3 });
  } else if (look.crest === 'halo') {
    // Sculpted faceted head & mystical twilight cowl, veiled chin, luminous violet eyes & floating crown crystals.
    shape.drum([0, 0.76, 0], 0.095, 0.118, 0.195, 8, skin);
    // Twilight silk half-veil & brow shadow framing luminous arcane eyes.
    shape.drum([0, 0.755, 0.015], 0.102, 0.115, 0.078, 8, trim);
    shape.box([0, 0.845, 0.102], [0.16, 0.032, 0.03], darkVisor);
    shape.box([0.042, 0.85, 0.116], [0.04, 0.018, 0.016], arcaneCore);
    shape.box([-0.042, 0.85, 0.116], [0.04, 0.018, 0.016], arcaneCore);
    // Sculpted peaked arcane hood/coif with cheek drapery.
    shape.box([0, 0.895, -0.025], [0.255, 0.095, 0.25], trim, { taper: 0.84 });
    shape.drum([0, 0.935, -0.02], 0.165, 0.025, 0.16, 6, cloth);
    shape.box([0.115, 0.77, 0.01], [0.045, 0.145, 0.16], trim, { taper: 0.82 });
    shape.box([-0.115, 0.77, 0.01], [0.045, 0.145, 0.16], trim, { taper: 0.82 });
    // Golden brow diadem & floating amethyst teardrop jewel.
    shape.box([0, 0.915, 0.088], [0.245, 0.028, 0.036], brass);
    shape.crystal([0, 0.91, 0.125], 0.026, 0.072, 5, arcaneCore);
    // Floating crown crystals framing her brow.
    shape.crystal([0, 1.09, -0.05], 0.05, 0.145, 5, arcaneGlow);
    shape.crystal([0.165, 1.01, -0.04], 0.036, 0.105, 5, arcaneGlow);
    shape.crystal([-0.165, 1.01, -0.04], 0.036, 0.105, 5, arcaneGlow);
    shape.crystal([0.095, 1.07, -0.09], 0.026, 0.08, 5, brass);
    shape.crystal([-0.095, 1.07, -0.09], 0.026, 0.08, 5, brass);
  } else if (look.crest === 'sun') {
    // Sculpted winged sunburst helm: tapered noble visage, recessed golden eyes, nasal guard, coronet & temple wings.
    shape.drum([0, 0.76, 0], 0.102, 0.122, 0.195, 8, skin);
    // Recessed helm brow-shadow, glowing golden sentinel eyes & sculpted golden nasal/cheek guards.
    shape.box([0, 0.855, 0.105], [0.18, 0.036, 0.03], darkVisor);
    shape.box([0.048, 0.86, 0.118], [0.042, 0.018, 0.016], sunCore);
    shape.box([-0.048, 0.86, 0.118], [0.042, 0.018, 0.016], sunCore);
    shape.box([0, 0.81, 0.115], [0.028, 0.1, 0.026], brightGold, { taper: 0.75 });
    shape.box([0, 0.9, -0.01], [0.26, 0.095, 0.255], ivory, { taper: 0.86 });
    shape.box([0, 0.955, -0.015], [0.215, 0.05, 0.22], brass, { taper: 0.74 });
    shape.box([0, 0.9, 0.105], [0.255, 0.038, 0.042], brightGold);
    shape.box([0.118, 0.765, 0.035], [0.052, 0.135, 0.145], brass, { taper: 0.76 });
    shape.box([-0.118, 0.765, 0.035], [0.052, 0.135, 0.145], brass, { taper: 0.76 });
    // Towering central solar crown spire + swept winged temple crests.
    shape.box([0, 1.0, -0.025], [0.052, 0.19, 0.042], sunGlow, { taper: 0.26 });
    shape.crystal([0, 0.93, 0.128], 0.026, 0.07, 4, sunCore);
    for (const side of [1, -1] as const) {
      addStrut(
        shape,
        [side * 0.12, 0.93, 0.02],
        [side * 0.26, 1.06, -0.08],
        0.04,
        0.028,
        brightGold,
        0.35,
      );
      addStrut(
        shape,
        [side * 0.13, 0.9, 0.0],
        [side * 0.28, 0.99, -0.11],
        0.032,
        0.024,
        sunGlow,
        0.25,
      );
    }
  } else {
    shape.box([0, 0.75, 0], [0.24, 0.22, 0.22], skin, { taper: 0.94 });
    if (look.weapon === 'fists' || look.weapon === 'hammer') {
      shape.box([0, 0.9, 0], [0.27, 0.1, 0.25], iron, { taper: 0.8 });
      shape.drum([0.13, 0.94, 0], 0.04, 0, 0.12, 4, { surface: 'plaster', tint: 0xe9e2d0 });
      shape.drum([-0.13, 0.94, 0], 0.04, 0, 0.12, 4, { surface: 'plaster', tint: 0xe9e2d0 });
    } else {
      shape.drum([0, 0.9, -0.01], 0.17, 0, 0.2, 5, team);
    }
  }

  // --- LEFT ARM ---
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
    addStormGauntlet(shape, shoulder, 1, b, iron, steel, stormGlow, stormCore);
  } else if (look.crest === 'sun') {
    // Ivory-gold vambrace & angled kite-shaped hardlight tower shield facing forward-out with inlaid gold sunburst emblem.
    shape.box([shoulder, 0.39, 0.0], [0.125 * b, 0.18, 0.13 * b], ivory, { taper: 0.95 });
    shape.box([shoulder, 0.41, 0.0], [0.132 * b, 0.04, 0.136 * b], brass);
    const sx = shoulder + 0.06;
    const sz = 0.14;
    // Upper kite body & tapered lower kite point oriented forward (+Z face, subtle outward yaw) so emblem reads boldly.
    shape.box([sx, 0.35, sz], [0.29, 0.38, 0.048], brass, { taper: 1.08, yaw: 0.32 });
    shape.box([sx, 0.35, sz], [0.27, 0.24, 0.036], brass, {
      taper: 0.2,
      pitch: Math.PI,
      yaw: 0.32,
    });
    shape.box([sx + 0.008, 0.37, sz + 0.022], [0.235, 0.33, 0.026], sunGlow, {
      taper: 1.02,
      yaw: 0.32,
    });
    shape.box([sx + 0.008, 0.37, sz + 0.022], [0.215, 0.195, 0.022], sunGlow, {
      taper: 0.2,
      pitch: Math.PI,
      yaw: 0.32,
    });
    // Crown bevel crest along top of tower shield.
    shape.box([sx, 0.73, sz], [0.31, 0.048, 0.05], brightGold, { taper: 0.7, yaw: 0.32 });
    // Inlaid golden sunburst emblem on the shield face (central blazing core + golden cross & radiating rays).
    const fx = sx + 0.014;
    const fz = sz + 0.042;
    shape.crystal([fx, 0.42, fz], 0.046, 0.145, 4, sunCore);
    shape.box([fx, 0.33, fz - 0.006], [0.028, 0.34, 0.02], brightGold, { yaw: 0.32 });
    shape.box([fx, 0.485, fz - 0.006], [0.22, 0.028, 0.02], brightGold, { yaw: 0.32 });
    addStrut(shape, [fx, 0.49, fz], [fx + 0.085, 0.59, fz - 0.028], 0.018, 0.016, brightGold);
    addStrut(shape, [fx, 0.49, fz], [fx - 0.085, 0.59, fz + 0.028], 0.018, 0.016, brightGold);
    addStrut(shape, [fx, 0.49, fz], [fx + 0.085, 0.39, fz - 0.028], 0.018, 0.016, brightGold);
    addStrut(shape, [fx, 0.49, fz], [fx - 0.085, 0.39, fz + 0.028], 0.018, 0.016, brightGold);
  } else if (look.crest === 'halo') {
    // Flared arcane sleeve cuff & hovering miniature gravity singularity orb with crossed brass rings.
    shape.box([shoulder, 0.39, 0.0], [0.135 * b, 0.15, 0.145 * b], cloth, { taper: 0.82 });
    shape.box([shoulder, 0.385, 0.0], [0.142 * b, 0.028, 0.152 * b], brass);
    const orb: readonly [number, number, number] = [shoulder + 0.02, 0.48, 0.17];
    shape.crystal([orb[0], orb[1] - 0.07, orb[2]], 0.064, 0.14, 6, arcaneGlow);
    shape.crystal([orb[0], orb[1] - 0.035, orb[2]], 0.032, 0.07, 6, arcaneCore);
    addTiltedRing(shape, orb, 0.105, 8, 0.013, 0.55, 0.35, () => brass);
    addTiltedRing(shape, orb, 0.095, 8, 0.011, -0.5, -0.4, () => arcaneGlow);
  }

  // --- RIGHT ARM ---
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
      // Ivory-gold vambrace & ornate dawn-lance with winged sunburst crossguard and radiant spearhead.
      shape.box([-shoulder, 0.39, 0.0], [0.125 * b, 0.18, 0.13 * b], ivory, { taper: 0.95 });
      shape.box([-shoulder, 0.41, 0.0], [0.132 * b, 0.04, 0.136 * b], brass);
      // Long fluted gilded lance shaft + counterweighted butt finial.
      shape.box([-shoulder, 0.39, 0.1], [0.034, 0.038, 0.68], brass);
      shape.box([-shoulder, 0.39, -0.02], [0.044, 0.046, 0.16], ivory);
      shape.crystal([-shoulder, 0.41, -0.25], 0.032, 0.09, 4, brightGold, { pitch: -Math.PI / 2 });
      // Winged sunburst crossguard & collar ring.
      shape.box([-shoulder, 0.39, 0.38], [0.22, 0.055, 0.048], brightGold, { taper: 0.65 });
      addStrut(
        shape,
        [-shoulder + 0.08, 0.41, 0.38],
        [-shoulder + 0.13, 0.47, 0.48],
        0.024,
        0.024,
        brightGold,
        0.35,
      );
      addStrut(
        shape,
        [-shoulder - 0.08, 0.41, 0.38],
        [-shoulder - 0.13, 0.47, 0.48],
        0.024,
        0.024,
        brightGold,
        0.35,
      );
      // Radiant sunburst crystal spearhead + bright solar core + twin gold filigree prongs.
      shape.crystal([-shoulder, 0.41, 0.43], 0.072, 0.28, 5, sunGlow, { pitch: Math.PI / 2 });
      shape.crystal([-shoulder, 0.41, 0.48], 0.036, 0.15, 5, sunCore, { pitch: Math.PI / 2 });
      addStrut(
        shape,
        [-shoulder + 0.04, 0.41, 0.4],
        [-shoulder + 0.06, 0.41, 0.59],
        0.018,
        0.018,
        brightGold,
        0.3,
      );
      addStrut(
        shape,
        [-shoulder - 0.04, 0.41, 0.4],
        [-shoulder - 0.06, 0.41, 0.59],
        0.018,
        0.018,
        brightGold,
        0.3,
      );
    } else if (look.crest === 'halo') {
      // Flared arcane sleeve cuff & articulated singularity-orb staff with floating crystalline focus.
      shape.box([-shoulder, 0.39, 0.0], [0.135 * b, 0.15, 0.145 * b], cloth, { taper: 0.82 });
      shape.box([-shoulder, 0.385, 0.0], [0.142 * b, 0.028, 0.152 * b], brass);
      // Slender dark-obsidian & gold-ferruled staff shaft.
      shape.box([-shoulder, 0.39, 0.06], [0.028, 0.032, 0.58], trim);
      shape.box([-shoulder, 0.39, 0.24], [0.04, 0.044, 0.08], brass);
      shape.box([-shoulder, 0.39, -0.12], [0.038, 0.042, 0.07], brass);
      shape.crystal([-shoulder, 0.405, -0.24], 0.028, 0.08, 5, arcaneGlow, { pitch: -Math.PI / 2 });
      // Forked golden cradle prongs embracing the floating crystalline focus.
      addStrut(
        shape,
        [-shoulder, 0.405, 0.33],
        [-shoulder + 0.085, 0.43, 0.42],
        0.02,
        0.02,
        brass,
        0.6,
      );
      addStrut(
        shape,
        [-shoulder, 0.405, 0.33],
        [-shoulder - 0.085, 0.43, 0.42],
        0.02,
        0.02,
        brass,
        0.6,
      );
      addStrut(
        shape,
        [-shoulder + 0.085, 0.43, 0.42],
        [-shoulder + 0.055, 0.44, 0.52],
        0.016,
        0.016,
        brass,
        0.35,
      );
      addStrut(
        shape,
        [-shoulder - 0.085, 0.43, 0.42],
        [-shoulder - 0.055, 0.44, 0.52],
        0.016,
        0.016,
        brass,
        0.35,
      );
      // Floating crystalline singularity focus + twin tilted golden astrolabe rings.
      const focus: readonly [number, number, number] = [-shoulder, 0.42, 0.45];
      shape.crystal([focus[0], focus[1] - 0.085, focus[2]], 0.068, 0.175, 6, arcaneGlow);
      shape.crystal([focus[0], focus[1] - 0.042, focus[2]], 0.034, 0.085, 6, arcaneCore);
      addTiltedRing(shape, focus, 0.115, 8, 0.014, 0.5, 0.4, () => brass);
      addTiltedRing(shape, focus, 0.1, 8, 0.012, -0.55, -0.35, () => arcaneGlow);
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
    addStormGauntlet(shape, -shoulder, -1, b, iron, steel, stormGlow, stormCore);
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

  // Optional Rank 8 / Rank 10 Mastery prestige flourishes.
  addPrestigeFlourishes(shape, look, b, shoulder);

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
  const baseSet = movements(look.weapon, look.crest);
  const allMovements: Record<string, Movement> = { ...baseSet };
  const names: string[] = [...CLIP_NAMES];
  if (look.crest !== undefined) {
    const heroClips = heroMovements(look.crest);
    for (const heroName of HERO_CLIP_NAMES) {
      allMovements[heroName] = heroClips[heroName];
      names.push(heroName);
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
export function buildStandInRig(look: TroopLook, prestige?: PrestigeTier): Rig {
  const effectiveLook: TroopLook = prestige === undefined ? look : { ...look, prestige };
  const { poses, clips } = bake(effectiveLook);
  return {
    geometry: figure(effectiveLook),
    poses,
    boneCount: BONE_COUNT,
    influences: 1,
    clips,
    height: effectiveLook.height,
  };
}

/**
 * Builds a procedural Paragon rig by its game-data id (`vessaKirin`, `isoldeWren`, `solMaren`,
 * or `orrinVale` stand-in), optionally decorated with Mastery prestige flourishes
 * (`1` = Rank 8 Gilded Crest, `2` = Rank 10 Starforged Aura).
 */
export function buildParagonRig(id: string, height: number, prestige: PrestigeTier = 0): Rig {
  const base = TROOP_LOOKS[id] ?? DEFAULT_TROOP_LOOK;
  return buildStandInRig({ ...base, height, prestige });
}

/**
 * Evaluates a single pose frame of a `Rig` on the CPU and returns a static `BufferGeometry`
 * with skinned `position` and `normal` attributes plus cloned `color`, `paint`, and `surface`.
 *
 * Supports both 1-bone and 2-bone skinned rigs and cleanly interpolates between consecutive
 * pose rows in `rig.poses`. Used by the 3D portrait studio and Hero Showcase turntable.
 */
export function poseRigGeometry(rig: Rig, clipName: string, atMs: number): BufferGeometry {
  const source = rig.geometry;
  const srcPos = source.getAttribute('position');
  const srcNorm = source.getAttribute('normal');
  const srcSkin = source.getAttribute('skin');
  const out = new BufferGeometry();

  const count = srcPos.count;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);

  const clip = rig.clips.get(clipName) ?? rig.clips.get('idle') ?? rig.clips.values().next().value;
  const image = rig.poses.image as {
    readonly data?: Float32Array;
    readonly width?: number;
    readonly height?: number;
  };
  const raw = image.data;
  const width = image.width ?? rig.boneCount * 3;
  const height = image.height ?? 0;

  if (
    clip === undefined ||
    raw === undefined ||
    width <= 0 ||
    height <= 0 ||
    srcSkin === undefined
  ) {
    for (let i = 0; i < count; i++) {
      positions[i * 3] = srcPos.getX(i);
      positions[i * 3 + 1] = srcPos.getY(i);
      positions[i * 3 + 2] = srcPos.getZ(i);
      if (srcNorm !== undefined) {
        normals[i * 3] = srcNorm.getX(i);
        normals[i * 3 + 1] = srcNorm.getY(i);
        normals[i * 3 + 2] = srcNorm.getZ(i);
      } else {
        normals[i * 3 + 1] = 1;
      }
    }
  } else {
    const seconds = Number.isFinite(atMs) ? Math.max(0, atMs) / 1000 : 0;
    const span = Math.max(clip.seconds, 1e-6);
    const phase = clip.loop
      ? (((seconds % span) + span) % span) / span
      : Math.min(1, Math.max(0, seconds / span));
    const maxFrame = Math.max(0, clip.frames - 1);
    const exactFrame = phase * maxFrame;
    const frameA = Math.min(maxFrame, Math.floor(exactFrame));
    const frameB = Math.min(maxFrame, Math.ceil(exactFrame));
    const blend = exactFrame - frameA;
    const maxRow = Math.max(0, height - 1);
    const rowA = Math.min(maxRow, Math.max(0, clip.start + frameA));
    const rowB = Math.min(maxRow, Math.max(0, clip.start + frameB));
    const invBlend = 1 - blend;

    // Pre-interpolate each bone's 3x4 row-major matrix once for this frame.
    const boneMats = new Float32Array(rig.boneCount * 12);
    for (let bone = 0; bone < rig.boneCount; bone++) {
      const dst = bone * 12;
      for (let line = 0; line < 3; line++) {
        const offA = (rowA * width + bone * 3 + line) * 4;
        const offB = (rowB * width + bone * 3 + line) * 4;
        for (let k = 0; k < 4; k++) {
          const a = raw[offA + k] ?? 0;
          const bVal = raw[offB + k] ?? 0;
          boneMats[dst + line * 4 + k] = a * invBlend + bVal * blend;
        }
      }
    }

    const lastBone = Math.max(0, rig.boneCount - 1);
    for (let i = 0; i < count; i++) {
      const b0 = Math.max(0, Math.min(lastBone, Math.round(srcSkin.getX(i))));
      const o0 = b0 * 12;

      let m00 = boneMats[o0] ?? 1;
      let m01 = boneMats[o0 + 1] ?? 0;
      let m02 = boneMats[o0 + 2] ?? 0;
      let m03 = boneMats[o0 + 3] ?? 0;
      let m10 = boneMats[o0 + 4] ?? 0;
      let m11 = boneMats[o0 + 5] ?? 1;
      let m12 = boneMats[o0 + 6] ?? 0;
      let m13 = boneMats[o0 + 7] ?? 0;
      let m20 = boneMats[o0 + 8] ?? 0;
      let m21 = boneMats[o0 + 9] ?? 0;
      let m22 = boneMats[o0 + 10] ?? 1;
      let m23 = boneMats[o0 + 11] ?? 0;

      if (rig.influences === 2) {
        const w0 = srcSkin.getZ(i);
        const w1 = srcSkin.getW(i);
        if (w1 > 1e-6) {
          const b1 = Math.max(0, Math.min(lastBone, Math.round(srcSkin.getY(i))));
          const o1 = b1 * 12;
          m00 = m00 * w0 + (boneMats[o1] ?? 1) * w1;
          m01 = m01 * w0 + (boneMats[o1 + 1] ?? 0) * w1;
          m02 = m02 * w0 + (boneMats[o1 + 2] ?? 0) * w1;
          m03 = m03 * w0 + (boneMats[o1 + 3] ?? 0) * w1;
          m10 = m10 * w0 + (boneMats[o1 + 4] ?? 0) * w1;
          m11 = m11 * w0 + (boneMats[o1 + 5] ?? 1) * w1;
          m12 = m12 * w0 + (boneMats[o1 + 6] ?? 0) * w1;
          m13 = m13 * w0 + (boneMats[o1 + 7] ?? 0) * w1;
          m20 = m20 * w0 + (boneMats[o1 + 8] ?? 0) * w1;
          m21 = m21 * w0 + (boneMats[o1 + 9] ?? 0) * w1;
          m22 = m22 * w0 + (boneMats[o1 + 10] ?? 1) * w1;
          m23 = m23 * w0 + (boneMats[o1 + 11] ?? 0) * w1;
        }
      }

      const px = srcPos.getX(i);
      const py = srcPos.getY(i);
      const pz = srcPos.getZ(i);
      positions[i * 3] = m00 * px + m01 * py + m02 * pz + m03;
      positions[i * 3 + 1] = m10 * px + m11 * py + m12 * pz + m13;
      positions[i * 3 + 2] = m20 * px + m21 * py + m22 * pz + m23;

      const nx = srcNorm !== undefined ? srcNorm.getX(i) : 0;
      const ny = srcNorm !== undefined ? srcNorm.getY(i) : 1;
      const nz = srcNorm !== undefined ? srcNorm.getZ(i) : 0;

      // Cofactor of the upper 3x3 handles both rigid rotations and blended non-uniform transforms.
      const c00 = m11 * m22 - m12 * m21;
      const c01 = m12 * m20 - m10 * m22;
      const c02 = m10 * m21 - m11 * m20;
      const c10 = m02 * m21 - m01 * m22;
      const c11 = m00 * m22 - m02 * m20;
      const c12 = m01 * m20 - m00 * m21;
      const c20 = m01 * m12 - m02 * m11;
      const c21 = m02 * m10 - m00 * m12;
      const c22 = m00 * m11 - m01 * m10;
      const det = m00 * c00 + m01 * c01 + m02 * c02;

      let tnx: number;
      let tny: number;
      let tnz: number;
      if (Math.abs(det) > 1e-8) {
        const sign = det >= 0 ? 1 : -1;
        tnx = (c00 * nx + c01 * ny + c02 * nz) * sign;
        tny = (c10 * nx + c11 * ny + c12 * nz) * sign;
        tnz = (c20 * nx + c21 * ny + c22 * nz) * sign;
      } else {
        tnx = m00 * nx + m01 * ny + m02 * nz;
        tny = m10 * nx + m11 * ny + m12 * nz;
        tnz = m20 * nx + m21 * ny + m22 * nz;
      }
      const nLen = Math.hypot(tnx, tny, tnz);
      if (nLen > 1e-8 && Number.isFinite(nLen)) {
        normals[i * 3] = tnx / nLen;
        normals[i * 3 + 1] = tny / nLen;
        normals[i * 3 + 2] = tnz / nLen;
      } else {
        normals[i * 3] = 0;
        normals[i * 3 + 1] = 1;
        normals[i * 3 + 2] = 0;
      }
    }
  }

  out.setAttribute('position', new BufferAttribute(positions, 3));
  out.setAttribute('normal', new BufferAttribute(normals, 3));

  for (const attrName of ['color', 'paint', 'surface'] as const) {
    const attr = source.getAttribute(attrName);
    if (attr !== undefined) out.setAttribute(attrName, attr.clone());
  }
  if (source.index !== null) {
    out.setIndex(source.index.clone());
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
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
