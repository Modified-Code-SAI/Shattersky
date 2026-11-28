/**
 * The island you play on: its ground and the rock beneath it, with their
 * materials.
 *
 * The ground is a meadow in the build area and a sandy, stony ring around it
 * where squads land. Both are drawn from tiling photo-scanned materials that
 * are blended by position, so no two patches repeat and the boundary between
 * meadow and landing ring wanders like a real one. The rock is the same idea
 * wrapped around a shape: the stone texture is projected from three sides so
 * it never stretches, with moss creeping down from the lip.
 */
import {
  attribute,
  cameraViewMatrix,
  float,
  int,
  length,
  luminance,
  max,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  pow,
  smoothstep,
  texture,
  transformNormalByViewMatrix,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import {
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  Vector2,
  type Node,
  type Texture,
} from 'three/webgpu';
import type { MaterialLayers } from '../assets/textures.ts';
import type { NoiseField } from './cover.ts';
import {
  ISLAND_DETAIL,
  buildRockGeometry,
  buildTopGeometry,
  type IslandDetail,
  type IslandShape,
} from './island-shape.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** The order of the layers in the stacked ground textures. */
export const GROUND_LAYERS = ['grass', 'soil', 'sand', 'rock'] as const;
const GRASS = 0;
const SOIL = 1;
const SAND = 2;
const ROCK = 3;

/** How many metres one repeat of each material covers. Larger reads chunkier. */
const TILE_METRES = [3.1, 3.4, 3.8, 6.4] as const;

/**
 * The scanned rock is a rusty brown. The island's stone is pale and warm, so
 * most of the rust is taken out and the rest is lifted toward cream.
 */
export function paleStone(colour: Vec3Node): Vec3Node {
  return mix(vec3(luminance(colour)), colour, 0.4).mul(vec3(2.25, 2.3, 2.25));
}

/** Meadow grass: the scan, pushed toward a sunnier green. `lush` runs from dry (0) to rich (1). */
export function meadowGreen(colour: Vec3Node, lush: FloatNode): Vec3Node {
  return colour.mul(mix(vec3(1.5, 1.42, 0.72), vec3(0.92, 1.4, 0.62), lush));
}

interface Surface {
  readonly colour: Vec3Node;
  /** Bump direction in the texture's own frame, x and y from -1 to 1 and z out of the surface. */
  readonly bump: Vec3Node;
  readonly occlusion: FloatNode;
  readonly roughness: FloatNode;
  readonly height: FloatNode;
}

function sampleLayer(layers: MaterialLayers, layer: number, uv: Vec2Node): Surface {
  const colour: Vec4Node = texture(layers.colour, uv).depth(int(layer));
  const normal: Vec4Node = texture(layers.normal, uv).depth(int(layer));
  const arh: Vec4Node = texture(layers.arh, uv).depth(int(layer));
  return {
    colour: colour.rgb,
    bump: normal.rgb.mul(2).sub(1),
    occlusion: arh.r,
    roughness: arh.g,
    height: arh.b,
  };
}

/**
 * Mixes surfaces by weight, letting the taller one win where they meet. Sand
 * settles into the gaps between grass tufts instead of fading through them.
 */
function blend(surfaces: readonly Surface[], weights: readonly FloatNode[]): Surface {
  const scores = surfaces.map((surface, i) =>
    (weights[i] ?? float(0))
      .add(surface.height.mul(0.45))
      .mul(smoothstep(0, 0.02, weights[i] ?? float(0))),
  );
  let top: FloatNode = float(0);
  for (const score of scores) top = max(top, score);
  const floor = top.sub(0.16);
  const shares = scores.map((score) => max(score.sub(floor), 0));
  let total: FloatNode = float(0);
  for (const share of shares) total = total.add(share);
  const mixColours = (pick: (surface: Surface) => Vec3Node): Vec3Node => {
    let sum: Vec3Node = vec3(0);
    surfaces.forEach((surface, i) => {
      sum = sum.add(pick(surface).mul(shares[i] ?? float(0)));
    });
    return sum.div(total);
  };
  const mixValues = (pick: (surface: Surface) => FloatNode): FloatNode => {
    let sum: FloatNode = float(0);
    surfaces.forEach((surface, i) => {
      sum = sum.add(pick(surface).mul(shares[i] ?? float(0)));
    });
    return sum.div(total);
  };
  return {
    colour: mixColours((s) => s.colour),
    bump: mixColours((s) => s.bump),
    occlusion: mixValues((s) => s.occlusion),
    roughness: mixValues((s) => s.roughness),
    height: mixValues((s) => s.height),
  };
}

export interface IslandTextures {
  readonly layers: MaterialLayers;
  readonly noise: Texture;
  /** The same noise, readable on the processor. */
  readonly noiseField: NoiseField;
}

export class Island {
  readonly group = new Group();
  /** How strongly the build grid shows on the ground, 0 to 1. For build mode. */
  readonly gridOpacity = uniform(0);
  /** How strongly the landing ring is lit up, 0 to 1. For choosing where a squad lands. */
  readonly ringGlow = uniform(0);

  readonly #ground: Mesh;
  readonly #rock: Mesh;

  constructor(
    shape: IslandShape,
    textures: IslandTextures,
    detail: IslandDetail = ISLAND_DETAIL.full,
  ) {
    this.group.name = 'island';
    this.#ground = new Mesh(buildTopGeometry(shape, detail), this.#groundMaterial(shape, textures));
    this.#ground.name = 'island ground';
    this.#ground.receiveShadow = true;
    this.#rock = new Mesh(buildRockGeometry(shape, detail), this.#rockMaterial(textures));
    this.#rock.name = 'island rock';
    this.#rock.receiveShadow = true;
    this.#rock.castShadow = true;
    this.group.add(this.#ground, this.#rock);
  }

  dispose(): void {
    for (const mesh of [this.#ground, this.#rock]) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardNodeMaterial).dispose();
    }
  }

  #groundMaterial(shape: IslandShape, { layers, noise }: IslandTextures): MeshStandardNodeMaterial {
    const material = new MeshStandardNodeMaterial();
    const xz: Vec2Node = positionWorld.xz;
    const centre = uniform(new Vector2(shape.centreX, shape.centreZ));
    const fromCentre = length(xz.sub(centre));

    // Three sizes of irregularity: broad drifts, patches and speckle.
    const broad: Vec4Node = texture(noise, xz.mul(0.0113));
    const patch: Vec4Node = texture(noise, xz.mul(0.047).add(vec2(0.37, 0.11)));
    const speckle: Vec4Node = texture(noise, xz.mul(0.21));

    // Where the meadow gives way to the landing ring. The line wanders by
    // about a metre so it reads as worn ground, not a painted circle.
    const wander = patch.g.sub(0.5).mul(1.7).add(speckle.r.sub(0.5).mul(0.5));
    const ring = smoothstep(
      shape.buildRadius - 0.45,
      shape.buildRadius + 0.75,
      fromCentre.add(wander),
    );
    // The last half metre before the coast is bare stone, where nothing grows.
    const coast = smoothstep(shape.rimRadius - 0.3, shape.rimRadius + 0.5, fromCentre);

    // Worn patches of bare earth in the meadow, small and soft-edged.
    const bareSoil = smoothstep(0.66, 0.8, broad.r.mul(0.5).add(patch.b.mul(0.5)));
    const stony = smoothstep(0.6, 0.74, patch.a.mul(0.6).add(speckle.g.mul(0.4)));
    const tufts = smoothstep(0.56, 0.7, patch.r.mul(0.5).add(speckle.b.mul(0.5)));

    const meadow = ring.oneMinus();
    const weights = [
      // Grass fills the meadow and survives in tufts on the ring.
      meadow.mul(bareSoil.mul(0.7).oneMinus()).add(ring.mul(tufts).mul(0.6)).mul(coast.oneMinus()),
      meadow.mul(bareSoil).mul(0.7).add(ring.mul(0.12)),
      ring.mul(stony.mul(0.6).oneMinus()).mul(coast.mul(0.8).oneMinus()),
      ring.mul(stony).mul(0.45).add(coast.mul(0.8)),
    ];

    const grass = sampleLayer(layers, GRASS, xz.div(TILE_METRES[GRASS]));
    // The same grass again, larger and turned, mixed in by patches. The eye
    // cannot then find the repeat in a wide field.
    const turned = vec2(xz.x.mul(0.8).sub(xz.y.mul(0.6)), xz.x.mul(0.6).add(xz.y.mul(0.8)));
    const grassFar: Vec4Node = texture(layers.colour, turned.div(8.3)).depth(int(GRASS));
    const lush = broad.g.mul(0.6).add(patch.r.mul(0.4));
    const grassColour = meadowGreen(mix(grass.colour, grassFar.rgb, patch.g.mul(0.7)), lush).mul(
      mix(float(0.84), float(1.12), broad.b),
    );
    const soil = sampleLayer(layers, SOIL, xz.div(TILE_METRES[SOIL]));
    const sand = sampleLayer(layers, SAND, xz.div(TILE_METRES[SAND]));
    const rock = sampleLayer(layers, ROCK, xz.div(TILE_METRES[ROCK]));

    const surface = blend(
      [
        // Grass is never glossy, whatever the scan says.
        { ...grass, colour: grassColour, roughness: max(grass.roughness, 0.86) },
        { ...soil, colour: soil.colour.mul(vec3(1.3, 1.18, 0.95)) },
        { ...sand, colour: sand.colour.mul(vec3(1.22, 1.16, 1.02)) },
        { ...rock, colour: paleStone(rock.colour) },
      ],
      weights,
    );
    let colour: Vec3Node = surface.colour;

    // The build grid: thin pale lines on tile edges, inside the build area only.
    const cell = xz.fract().sub(0.5).abs();
    const line = smoothstep(0.47, 0.495, max(cell.x, cell.y));
    const grid = line.mul(this.gridOpacity).mul(meadow);
    colour = mix(colour, vec3(1.0, 0.97, 0.86), grid.mul(0.55));

    material.colorNode = colour;
    material.roughnessNode = surface.roughness.mul(0.9).add(0.08);
    material.metalnessNode = float(0);
    material.aoNode = mix(float(1), surface.occlusion, 0.8);
    // On flat ground the texture's frame is simply east and north.
    const bump = surface.bump;
    const worldNormal = normalize(vec3(bump.x.mul(1.15), bump.z, bump.y.mul(1.15)));
    material.normalNode = transformNormalByViewMatrix(worldNormal, cameraViewMatrix);
    // A soft light on the ring while the player chooses where to land.
    material.emissiveNode = vec3(1.0, 0.86, 0.5)
      .mul(ring.mul(this.ringGlow).mul(0.22))
      .add(vec3(1.0, 0.95, 0.8).mul(grid.mul(0.25)));
    return material;
  }

  #rockMaterial({ layers, noise }: IslandTextures): MeshStandardNodeMaterial {
    const material = new MeshStandardNodeMaterial();
    const world: Vec3Node = positionWorld;
    const facing: Vec3Node = normalize(normalWorldGeometry);
    const painted: Vec3Node = attribute('color', 'vec3');
    const crease = painted.x;
    const moss = painted.y;
    const depth = painted.z;

    // The stone is projected along each axis and the three are mixed by which
    // way the rock faces, so it never smears down a cliff.
    const tile = TILE_METRES[ROCK];
    const share = pow(facing.abs(), vec3(5));
    const shares = share.div(share.x.add(share.y).add(share.z));
    const sideX = sampleLayer(layers, ROCK, world.zy.div(tile));
    const sideY = sampleLayer(layers, ROCK, world.xz.div(tile));
    const sideZ = sampleLayer(layers, ROCK, world.xy.div(tile));
    const colourOf = (pick: (s: Surface) => Vec3Node): Vec3Node =>
      pick(sideX).mul(shares.x).add(pick(sideY).mul(shares.y)).add(pick(sideZ).mul(shares.z));
    const valueOf = (pick: (s: Surface) => FloatNode): FloatNode =>
      pick(sideX).mul(shares.x).add(pick(sideY).mul(shares.y)).add(pick(sideZ).mul(shares.z));

    // Each side's bumps are tilted onto the rock's own facing, then mixed.
    const tilt = (bump: Vec3Node, a: FloatNode, b: FloatNode, c: FloatNode): Vec3Node =>
      vec3(bump.x.add(a), bump.y.add(b), bump.z.abs().mul(c));
    const bumpX = tilt(sideX.bump, facing.z, facing.y, facing.x);
    const bumpY = tilt(sideY.bump, facing.x, facing.z, facing.y);
    const bumpZ = tilt(sideZ.bump, facing.x, facing.y, facing.z);
    const worldNormal = normalize(
      vec3(bumpX.z, bumpX.y, bumpX.x)
        .mul(shares.x)
        .add(vec3(bumpY.x, bumpY.z, bumpY.y).mul(shares.y))
        .add(vec3(bumpZ.x, bumpZ.y, bumpZ.z).mul(shares.z)),
    );

    const drift: Vec4Node = texture(noise, world.xz.mul(0.031).add(world.y.mul(0.017)));
    let colour: Vec3Node = paleStone(colourOf((s) => s.colour));
    // Warmer and paler in some beds, cooler and greyer in others.
    colour = colour.mul(mix(vec3(1.08, 1.02, 0.92), vec3(0.86, 0.9, 0.96), drift.r));
    // Creases hold dirt and shadow.
    colour = colour.mul(mix(vec3(1), vec3(0.42, 0.38, 0.36), crease));
    // The underside sits in its own shade and cools toward the tip.
    colour = colour.mul(mix(vec3(1), vec3(0.62, 0.68, 0.8), smoothstep(0.1, 0.9, depth)));

    // Grass and moss spill over the lip, mostly where the rock faces the sky.
    // The grass is projected the same three ways so it does not smear either.
    const grassTile = TILE_METRES[GRASS];
    const grassOn = (uv: Vec2Node): Vec3Node => {
      const sample: Vec4Node = texture(layers.colour, uv.div(grassTile)).depth(int(GRASS));
      return sample.rgb;
    };
    const grass = grassOn(world.zy)
      .mul(shares.x)
      .add(grassOn(world.xz).mul(shares.y))
      .add(grassOn(world.xy).mul(shares.z));
    const mossy = smoothstep(
      0.4,
      0.66,
      moss.add(drift.g.sub(0.5).mul(0.55)).add(facing.y.mul(0.3)),
    );
    // A dark damp line where the green gives out.
    const damp = smoothstep(0.16, 0.4, moss.add(drift.g.sub(0.5).mul(0.55))).mul(mossy.oneMinus());
    colour = colour.mul(mix(vec3(1), vec3(0.6, 0.56, 0.5), damp));
    colour = mix(colour, meadowGreen(grass, drift.b).mul(0.82), mossy);

    material.colorNode = colour;
    material.roughnessNode = mix(
      valueOf((s) => s.roughness)
        .mul(0.9)
        .add(0.08),
      float(0.95),
      mossy,
    );
    material.metalnessNode = float(0);
    material.aoNode = mix(
      float(1),
      valueOf((s) => s.occlusion),
      0.85,
    ).mul(mix(float(1), float(0.5), crease));
    material.normalNode = transformNormalByViewMatrix(
      normalize(mix(worldNormal, facing, mossy.mul(0.6))),
      cameraViewMatrix,
    );
    return material;
  }
}
