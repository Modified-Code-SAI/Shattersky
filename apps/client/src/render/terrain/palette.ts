/**
 * The colours of the island, mixed by hand to match the painting Austin chose
 * as the look of the game: deep olive meadow, warm beige stone, ochre earth.
 *
 * The ground, the blades of grass that stand on it and the moss on the rock
 * all take their greens from here, so they always agree.
 */
import { mix, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { Color, Vector3, type Node, type Texture } from 'three/webgpu';
import type { BiomeTerrainPalette } from '../biomes.ts';
import { wash } from '../materials/paint.ts';

type Vec2Node = Node<'vec2'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

/** Ordinary sRGB hex values, as a colour picker shows them. */
export const ISLAND_COLOURS = {
  /** Sunny, drier grass. */
  grassDry: 0x767f2d,
  grassMid: 0x56652a,
  /** Rich grass in the damper hollows. */
  grassDeep: 0x354a25,
  /** The thin, pale grass of the landing ring. */
  grassRing: 0x858a44,
  /** Worn earth where feet have passed. */
  earth: 0xab8862,
  sand: 0xb39c75,
  stone: 0xbba385,
  /** Stone in a bed that runs cooler and greyer. */
  stoneCool: 0xb3a694,
  /** The dirt that gathers in the creases between boulders. */
  crease: 0x6f6654,
  /** Leaves in the sun, and deep inside a tree. Darker and more olive than the meadow. */
  leafSun: 0x6a7624,
  leafDeep: 0x364216,
  bark: 0x4d3c2c,
} as const;

const _scratchColor = new Color();

function colourUniform(hex: number) {
  _scratchColor.setHex(hex);
  return uniform(new Vector3(_scratchColor.r, _scratchColor.g, _scratchColor.b));
}

function setHexLinear(target: Vector3, hex: number): void {
  _scratchColor.setHex(hex);
  target.set(_scratchColor.r, _scratchColor.g, _scratchColor.b);
}

/** Live TSL uniforms shared by Island ground/cliffs, Grass blades, and Woods foliage. */
export const PALETTE_UNIFORMS = {
  grassDry: colourUniform(ISLAND_COLOURS.grassDry),
  grassMid: colourUniform(ISLAND_COLOURS.grassMid),
  grassDeep: colourUniform(ISLAND_COLOURS.grassDeep),
  grassRing: colourUniform(ISLAND_COLOURS.grassRing),
  earth: colourUniform(ISLAND_COLOURS.earth),
  sand: colourUniform(ISLAND_COLOURS.sand),
  stone: colourUniform(ISLAND_COLOURS.stone),
  stoneCool: colourUniform(ISLAND_COLOURS.stoneCool),
  crease: colourUniform(ISLAND_COLOURS.crease),
  leafTint: uniform(new Vector3(1, 1, 1)),
  snowCap: uniform(0),
  calderaGlow: uniform(0),
  desertSheen: uniform(0),
  veinColour: colourUniform(0x4de6ff),
} as const;

/** Updates every terrain, cliff, grass, and foliage colour uniform for the active biome. */
export function applyBiomePalette(terrain: BiomeTerrainPalette): void {
  setHexLinear(PALETTE_UNIFORMS.grassDry.value, terrain.grassDry);
  setHexLinear(PALETTE_UNIFORMS.grassMid.value, terrain.grassMid);
  setHexLinear(PALETTE_UNIFORMS.grassDeep.value, terrain.grassDeep);
  setHexLinear(PALETTE_UNIFORMS.grassRing.value, terrain.grassRing);
  setHexLinear(PALETTE_UNIFORMS.earth.value, terrain.earth);
  setHexLinear(PALETTE_UNIFORMS.sand.value, terrain.sand);
  setHexLinear(PALETTE_UNIFORMS.stone.value, terrain.stone);
  setHexLinear(PALETTE_UNIFORMS.stoneCool.value, terrain.stoneCool);
  setHexLinear(PALETTE_UNIFORMS.crease.value, terrain.crease);
  PALETTE_UNIFORMS.leafTint.value.set(
    terrain.leafTint[0],
    terrain.leafTint[1],
    terrain.leafTint[2],
  );
  PALETTE_UNIFORMS.snowCap.value = terrain.snowCap ?? 0;
  PALETTE_UNIFORMS.calderaGlow.value = terrain.calderaGlow ?? 0;
  PALETTE_UNIFORMS.desertSheen.value = terrain.desertSheen ?? 0;
  setHexLinear(PALETTE_UNIFORMS.veinColour.value, terrain.veinColour ?? 0x4de6ff);
}

/**
 * The green of the meadow at one spot. `lush` runs from dry (0) to rich (1)
 * and `ring` from the meadow (0) to the landing ring (1).
 */
export function meadowPaint(lush: FloatNode, ring: FloatNode): Vec3Node {
  let green = mix(
    PALETTE_UNIFORMS.grassDry,
    PALETTE_UNIFORMS.grassMid,
    smoothstep(0.36, 0.5, lush),
  );
  green = mix(green, PALETTE_UNIFORMS.grassDeep, smoothstep(0.5, 0.66, lush));
  return mix(green, PALETTE_UNIFORMS.grassRing, ring.mul(0.7));
}

/** Four sizes of soft irregularity read from the noise texture at a spot on the ground. */
export interface GroundNoise {
  /** Drifts as wide as the island. */
  readonly broad: Vec4Node;
  /** Patches a few strides across. */
  readonly patch: Vec4Node;
  readonly speckle: Vec4Node;
  /** Clumps about a stride across. */
  readonly clump: Vec4Node;
}

export function groundNoise(noise: Texture, xz: Vec2Node): GroundNoise {
  return {
    broad: texture(noise, xz.mul(0.0113)),
    patch: texture(noise, xz.mul(0.047).add(vec2(0.37, 0.11))),
    speckle: texture(noise, xz.mul(0.21)),
    clump: texture(noise, xz.mul(0.53).add(vec2(0.71, 0.29))),
  };
}

/**
 * The painted green of the meadow at a spot, with its dabs of lighter and
 * darker. The ground and the blades standing on it both use this, so a tuft
 * grows out of the meadow without an edge.
 */
export function meadowAt(at: GroundNoise, ring: FloatNode): Vec3Node {
  const lush = at.broad.g.mul(0.6).add(at.patch.r.mul(0.4));
  return wash(meadowPaint(lush, ring), at.speckle.a, at.clump.r);
}

/**
 * Which way the meadow faces at a spot: nearly up, but with soft lumps, so it
 * catches the light like mossy mounds. `amount` flattens it where there is no grass.
 */
export function meadowFacing(at: GroundNoise, amount: FloatNode | number): Vec3Node {
  const lump = at.clump.rg.sub(0.5).mul(0.5).add(at.speckle.rg.sub(0.5).mul(0.42)).mul(amount);
  return vec3(lump.x, 1, lump.y).normalize();
}
