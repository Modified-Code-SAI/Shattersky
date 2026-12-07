/**
 * An island's brook and waterfall, put on screen.
 *
 * The shape comes from `brook-shape.ts`. This file paints it: teal water that
 * is deep in the middle and pale in the shallows, threads of foam carried
 * along by the current, pebbles along the banks, and a fall that turns white
 * and breaks into streamers before it is gone. Nothing here is a photograph:
 * the movement is two soft noises sliding along with the water.
 */
import {
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  float,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  smoothstep,
  texture,
  transformNormalByViewMatrix,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import {
  DoubleSide,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
  type Texture,
} from 'three/webgpu';
import type { Particles } from '../fx/particles.ts';
import { LAYER_FINE } from '../layers.ts';
import { paint } from '../materials/paint.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import {
  FALL_SECONDS,
  brookFall,
  buildBrookGeometry,
  fallReach,
  type BrookFall,
} from './brook-shape.ts';
import { brookCourse, type IslandShape } from './island-shape.ts';
import { PALETTE_UNIFORMS } from './palette.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** Ordinary sRGB hex values, as a colour picker shows them. */
export const WATER_COLOURS = {
  /** The middle of the stream, where it is deepest. */
  deep: 0x1d8a68,
  /** The shallows at the banks, where the bed shows through. */
  shallow: 0x55b58c,
  foam: 0xf1f5ec,
  /** Falling water, full of air. */
  fall: 0x62c6bb,
  /** Wet pebbles, a little darker than dry sand. */
  pebble: 0x9a8a6c,
} as const;

/** How many puffs of spray and mist the fall gives off each second. */
const PUFFS_A_SECOND = 6;
const MIST = 0xe6f3ee;

export class Brook {
  readonly group = new Group();

  readonly #mesh: Mesh | null = null;
  readonly #material: MeshStandardNodeMaterial | null = null;
  readonly #ownsMaterial: boolean;
  readonly #fall: BrookFall | null = null;
  /** Counts up to the next puff. */
  #due = 0;

  constructor(
    shape: IslandShape,
    noise: Texture,
    atmosphere: Atmosphere,
    sharedMaterial?: MeshStandardNodeMaterial,
  ) {
    this.group.name = 'brook';
    this.#ownsMaterial = sharedMaterial === undefined;
    const course = brookCourse(shape);
    const geometry = buildBrookGeometry(shape);
    // An island with no shoulder wide enough has no brook.
    if (course === null || geometry === null) return;
    this.#fall = brookFall(shape, course);
    this.#material = sharedMaterial ?? createBrookMaterial(noise, atmosphere);
    this.#mesh = new Mesh(geometry, this.#material);
    this.#mesh.name = 'brook water';
    this.#mesh.receiveShadow = true;
    // See-through things stay out of the cheap first pass (see layers.ts).
    this.#mesh.layers.set(LAYER_FINE);
    this.group.add(this.#mesh);
  }

  /**
   * Gives off spray where the water leaps from the coast, and mist where the
   * fall thins away, so that it ends in a soft cloud and not at a line.
   */
  update(seconds: number, particles: Particles): void {
    const fall = this.#fall;
    if (fall === null) return;
    // After a long pause, do not make up for all the puffs that were missed.
    this.#due = Math.min(3, this.#due + seconds * PUFFS_A_SECOND);
    const random = particles.random;
    while (this.#due >= 1) {
      this.#due -= 1;
      const spray = random() < 0.3;
      const when = spray ? 0.05 + random() * 0.3 : FALL_SECONDS * (0.5 + random() * 0.42);
      const { out, drop } = fallReach(when);
      const wide = fall.half * (spray ? 0.9 : 2.2);
      const side = (random() * 2 - 1) * wide;
      const x = fall.x + fall.outX * out - fall.outZ * side;
      const z = fall.z + fall.outZ * out + fall.outX * side;
      if (spray) {
        particles.dust({
          x,
          y: fall.y - drop + 0.1,
          z,
          vx: fall.outX * 0.7,
          vy: 0.5 + random() * 0.5,
          vz: fall.outZ * 0.7,
          size: 0.3 + random() * 0.25,
          grow: 0.9,
          life: 0.6 + random() * 0.4,
          colour: MIST,
          alpha: 0.4,
          gravity: 2.5,
        });
      } else {
        particles.dust({
          x,
          y: fall.y - drop,
          z,
          vx: fall.outX * 0.5,
          // It goes on down with the water for a while, slowing as it spreads.
          vy: -(2.5 + random() * 2.5),
          vz: fall.outZ * 0.5,
          size: 1.6 + random() * 1.2,
          grow: 4.5,
          life: 2.4 + random() * 1.4,
          colour: MIST,
          alpha: 0.2,
          drag: 0.6,
        });
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#mesh?.geometry.dispose();
    if (this.#ownsMaterial) this.#material?.dispose();
  }
}

export function createBrookMaterial(
  noise: Texture,
  atmosphere: Atmosphere,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  material.transparent = true;
  material.depthWrite = false;
  // The fall is seen from both sides.
  material.side = DoubleSide;
  // The water lies a finger's width above the land. This keeps the two from flickering.
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;

  const flow: Vec2Node = uv();
  const mark: Vec3Node = attribute('color', 'vec3');
  const across: FloatNode = flow.x;
  const falling: FloatNode = mark.x;
  const bank: FloatNode = mark.y;
  const solid: FloatNode = mark.z;
  // The pattern rides along with the water: a point further downstream shows
  // now what a point upstream showed a moment ago.
  const ride: FloatNode = flow.y.sub(atmosphere.time);
  // The pool at the head is nearly still. The stream below it runs.
  const running = smoothstep(1.4, 3.6, flow.y);

  // Two soft noises, drawn out long in the way the water runs, so that they
  // read as threads on the current and not as blots.
  const first: Vec4Node = texture(noise, vec2(across.mul(0.41).add(0.2), ride.mul(0.11)));
  const second: Vec4Node = texture(
    noise,
    vec2(across.mul(0.67).add(0.63), ride.mul(0.17).add(across.mul(0.04))),
  );
  // In the fall the threads are broad ropes of white water, seen from far off.
  const ropes: Vec4Node = texture(noise, vec2(across.mul(0.19).add(0.41), ride.mul(0.3)));
  const strands: Vec4Node = texture(noise, vec2(across.mul(0.47).add(0.07), ride.mul(0.52)));
  const ripple: FloatNode = mix(
    first.r.mul(0.55).add(second.g.mul(0.45)),
    ropes.r.mul(0.65).add(strands.b.mul(0.35)),
    falling,
  );

  // Deep in the middle, pale in the shallows.
  const shallows = smoothstep(0.35, 1.0, clamp(abs(across), 0, 1));
  let water: Vec3Node = mix(paint(WATER_COLOURS.deep), paint(WATER_COLOURS.shallow), shallows);
  water = water.mul(mix(float(0.92), float(1.1), ripple));
  water = mix(water, paint(WATER_COLOURS.fall), falling.mul(0.5));
  // Threads of foam: hardly any on the pool, a few on the stream, more at the
  // banks, and most of the fall.
  const foamFrom = mix(mix(float(0.74), float(0.63), running), float(0.5), falling);
  const foam = smoothstep(
    foamFrom.sub(0.05),
    foamFrom.add(0.05),
    ripple.add(shallows.mul(0.1)),
  ).mul(mix(float(0.6), float(0.95), falling));
  water = mix(water, paint(WATER_COLOURS.foam), foam);

  // The banks: wet pebbles and sand driven by active biome palette.
  const ground: Vec4Node = texture(noise, positionWorld.xz.mul(0.9));
  const ragged: Vec4Node = texture(noise, positionWorld.xz.mul(0.37).add(vec2(0.13, 0.57)));
  const pebbles: Vec3Node = mix(
    PALETTE_UNIFORMS.sand.mul(0.82),
    PALETTE_UNIFORMS.sand,
    ground.r,
  ).mul(mix(float(0.82), float(1.08), ground.b));
  const onBank = smoothstep(0.0, 0.1, bank);
  material.colorNode = mix(water, pebbles, onBank);

  const bankShows = smoothstep(0.3, 0.95, bank.add(ragged.g.sub(0.5).mul(0.55))).oneMinus();
  // As the fall thins it breaks into streamers before it is gone. Between
  // the threads of foam it is a little see-through all the way down.
  const thinning = solid.oneMinus();
  const streamers = smoothstep(thinning.mul(0.62), thinning.mul(0.62).add(0.14), ripple);
  const sheer = mix(float(1), mix(float(0.74), float(1), foam), falling);
  material.opacityNode = bankShows
    .mul(streamers)
    .mul(sheer)
    .mul(smoothstep(0, 0.12, solid));

  // Still water is smooth and catches the sun. Foam and pebbles do not.
  material.roughnessNode = mix(mix(float(0.5), float(0.9), foam), float(0.95), onBank);
  material.metalnessNode = float(0);
  // Falling water is full of air and scatters the light, so it never goes
  // dull, even against a cliff in shade.
  material.emissiveNode = mix(paint(WATER_COLOURS.fall), paint(WATER_COLOURS.foam), foam).mul(
    falling.mul(0.22).mul(atmosphere.glow),
  );
  // Small ripples tip the surface this way and that, so the light plays on it.
  const tip = vec3(first.g.sub(0.5), 0, second.r.sub(0.5)).mul(
    onBank
      .oneMinus()
      .mul(falling.oneMinus())
      .mul(mix(float(0.2), float(0.5), running)),
  );
  material.normalNode = transformNormalByViewMatrix(
    normalize(normalWorldGeometry.add(tip)),
    cameraViewMatrix,
  );
  return material;
}
