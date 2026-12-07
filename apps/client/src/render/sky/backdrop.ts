/**
 * The far view on screen: the neighbouring islands and the islets of rock
 * that float between them and yours.
 *
 * `backdrop-plan.ts` decides where each one goes and `backdrop-shape.ts`
 * builds and paints them. This file draws them, all as one mesh in one
 * drawing command. They are far off, so they are kept cheap: no shadows, and
 * the haze of the air does most of the painting. Each rises and sinks a
 * little as it floats, which the graphics card does.
 */
import {
  attribute,
  clamp,
  float,
  max,
  mix,
  positionGeometry,
  sin,
  smoothstep,
  texture,
  vec3,
} from 'three/tsl';
import {
  Color,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
  type Texture,
} from 'three/webgpu';
import { LAYER_FINE } from '../layers.ts';
import { wash } from '../materials/paint.ts';
import { ISLAND_COLOURS, PALETTE_UNIFORMS } from '../terrain/palette.ts';
import type { Atmosphere } from './atmosphere.ts';
import { planBackdrop, type Home } from './backdrop-plan.ts';
import { buildBackdropGeometry, type FarDetail } from './backdrop-shape.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

const _baseStone = new Color(ISLAND_COLOURS.stone);
const _baseGrass = new Color(ISLAND_COLOURS.grassMid);
const BASE_STONE = vec3(
  Math.max(0.02, _baseStone.r),
  Math.max(0.02, _baseStone.g),
  Math.max(0.02, _baseStone.b),
);
const BASE_GRASS = vec3(
  Math.max(0.02, _baseGrass.r),
  Math.max(0.02, _baseGrass.g),
  Math.max(0.02, _baseGrass.b),
);

export class Backdrop {
  readonly group = new Group();

  readonly #mesh: Mesh;
  readonly #material: MeshStandardNodeMaterial;
  readonly #ownsMaterial: boolean;

  constructor(
    home: Home,
    detail: FarDetail,
    noise: Texture,
    atmosphere: Atmosphere,
    sharedMaterial?: MeshStandardNodeMaterial,
  ) {
    this.group.name = 'far view';
    this.#ownsMaterial = sharedMaterial === undefined;
    this.#material = sharedMaterial ?? createFarMaterial(noise, atmosphere);
    this.#mesh = new Mesh(buildBackdropGeometry(planBackdrop(home), detail), this.#material);
    this.#mesh.name = 'far islands';
    // Too far off to shade the island or be shaded by it.
    this.#mesh.castShadow = false;
    this.#mesh.receiveShadow = false;
    // They are all round the island, so some of them are always in view.
    this.#mesh.frustumCulled = false;
    // Distant and soft: they stay out of the cheap first pass (see layers.ts).
    this.#mesh.layers.set(LAYER_FINE);
    this.group.add(this.#mesh);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#mesh.geometry.dispose();
    if (this.#ownsMaterial) this.#material.dispose();
  }
}

export function createFarMaterial(
  noise: Texture,
  atmosphere: Atmosphere,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const tint: Vec3Node = attribute('color', 'vec3');
  const afloat: Vec2Node = attribute('afloat', 'vec2');
  // The mesh is built in world space, so a point's own position is where it floats.
  const at: Vec3Node = positionGeometry;

  // A slow rise and fall, each thing in its own time: about once in twenty seconds.
  const rise = sin(atmosphere.time.mul(0.3).add(afloat.x)).mul(afloat.y);
  material.positionNode = at.add(vec3(0, rise, 0));

  // Retint baked Highmeadow vertex colours to match the active biome's rock and meadow palette.
  const greenery = smoothstep(0.85, 1.08, tint.g.div(max(tint.r, 0.001)));
  const rockScale = clamp(PALETTE_UNIFORMS.stone.div(BASE_STONE), vec3(0.25), vec3(2.5));
  const grassScale = clamp(PALETTE_UNIFORMS.grassMid.div(BASE_GRASS), vec3(0.25), vec3(2.5));
  const biometint = tint.mul(mix(rockScale, grassScale, greenery));

  // Broad strokes of lighter and darker, as on everything else, but wider:
  // from this far off a fine stroke would only be noise.
  const dab: Vec4Node = texture(noise, at.xz.mul(0.045).add(at.y.mul(0.06)));
  const fleck: Vec4Node = texture(noise, at.xz.mul(0.16).add(at.y.mul(0.11)));
  // And drifts as wide as a meadow, which the few points of a far island cannot carry.
  const broad: Vec4Node = texture(noise, at.xz.mul(0.013));
  material.colorNode = wash(biometint, dab.r, fleck.g).mul(mix(float(0.86), float(1.1), broad.b));
  material.roughnessNode = float(0.94);
  material.metalnessNode = float(0);
  return material;
}
