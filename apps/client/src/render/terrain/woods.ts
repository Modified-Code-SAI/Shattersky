/**
 * The trees and bushes on an island's shoulders, drawn as one mesh that sways
 * in the wind.
 *
 * Their shapes and colours are made in `woods-shape.ts`, from the art
 * pipeline's models where there are any. This file only puts them on screen:
 * soft painted leaves, lit like everything else, with the graphics card doing
 * the swaying.
 */
import {
  attribute,
  dot,
  float,
  max,
  mix,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  texture,
  triplanarTexture,
  vec3,
} from 'three/tsl';
import {
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  type BufferGeometry,
  type Node,
  type Texture,
} from 'three/webgpu';
import type { ModelLibrary } from '../assets/models.ts';
import { wash } from '../materials/paint.ts';
import type { Atmosphere } from '../sky/atmosphere.ts';
import type { IslandShape } from './island-shape.ts';
import { PALETTE_UNIFORMS } from './palette.ts';
import { buildFoliageGeometry, type Scatter } from './woods-shape.ts';

type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

export class Woods {
  readonly group = new Group();

  readonly #mesh: Mesh;
  readonly #material: MeshStandardNodeMaterial;
  readonly #ownsMaterial: boolean;

  constructor(
    shape: IslandShape,
    scatter: Scatter,
    noise: Texture,
    billow: Texture,
    atmosphere: Atmosphere,
    models: ModelLibrary,
    sharedMaterial?: MeshStandardNodeMaterial,
  ) {
    this.group.name = 'woods';
    this.#ownsMaterial = sharedMaterial === undefined;
    this.#material = sharedMaterial ?? createFoliageMaterial(noise, billow, atmosphere);
    const kind = (name: string): BufferGeometry[] =>
      models
        .terrainNames(name)
        .map((each) => models.terrain(each))
        .filter((model) => model !== null);
    const scenery = { trees: kind('tree'), bushes: kind('bush'), mounds: kind('mound') };
    this.#mesh = new Mesh(buildFoliageGeometry(scatter, shape.seed, scenery), this.#material);
    this.#mesh.name = 'trees and bushes';
    this.#mesh.castShadow = true;
    this.#mesh.receiveShadow = true;
    this.group.add(this.#mesh);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#mesh.geometry.dispose();
    if (this.#ownsMaterial) this.#material.dispose();
  }
}

/**
 * How much lighter and darker the dabs of leaf are than the crown they lie on.
 * The painting's crowns are a mass of small soft leaves, and without them a
 * crown reads as a smooth balloon. Kept gentle: the look is soft, never grainy.
 */
const LEAF_DABS = 0.3;
/**
 * The models' leaves, seen under this sky, come out a little darker and bluer
 * than the painting's. This brings them back to its warm yellow green.
 */
const LEAF_WARMTH = vec3(1.06, 1.12, 0.78);
/**
 * The puffy texture is repeated every 1 / LEAF_SCALE tiles. Its small puffs
 * are then leaves about a sixth of a tile across, and its middling ones
 * clumps about a third of a tile across: big enough for the brush to keep.
 */
const LEAF_SCALE = 0.3;

export function createFoliageMaterial(
  noise: Texture,
  billow: Texture,
  atmosphere: Atmosphere,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const tint: Vec3Node = attribute('color', 'vec3');
  const sway: FloatNode = attribute('sway', 'float');
  // The mesh is built in world space, so a point's own position is where it stands.
  const at: Vec3Node = positionGeometry;

  // Two slow waves of different lengths, so no two trees nod together.
  const phase = at.x.mul(0.37).add(at.z.mul(0.29));
  const gust = sin(atmosphere.time.mul(1.1).add(phase))
    .mul(0.6)
    .add(sin(atmosphere.time.mul(2.3).add(phase.mul(1.7))).mul(0.4));
  const push = gust.mul(sway).mul(atmosphere.wind.z).mul(0.07);
  material.positionNode = at.add(
    vec3(atmosphere.wind.x.mul(push), push.mul(0.15), atmosphere.wind.y.mul(push)),
  );

  // Dabs of lighter and darker over the leaves, as a brush leaves them.
  const dab: Vec4Node = texture(noise, at.xz.mul(0.23).add(at.y.mul(0.17)));
  const fleck: Vec4Node = texture(noise, at.xz.mul(0.71).add(at.y.mul(0.43)));
  const washed = wash(tint, dab.r, fleck.g);

  // Leaves: soft rounded dabs, lighter in their middles, small ones gathered
  // into clumps. The puffy cloud texture has just that shape. It is laid on
  // from three sides, so the top and the flanks of a crown get round leaves
  // and none are smeared into streaks. From far away the texture blends to one
  // even colour by itself, so nothing glitters.
  const facing: Vec3Node = attribute('normal', 'vec3');
  const puffs = triplanarTexture(texture(billow), null, null, float(LEAF_SCALE), at, facing);
  const dabs = smoothstep(0.35, 0.8, puffs.b)
    .mul(0.6)
    .add(smoothstep(0.3, 0.8, puffs.g).mul(0.4));
  // The gaps between leaves go darker than the leaves go light, as the
  // inside of a crown does, and the crown as a whole keeps its tone.
  const leafLight = mix(float(1 - LEAF_DABS * 0.9), float(1 + LEAF_DABS * 0.8), dabs);
  // A lighter leaf is a little yellower and a darker one a little bluer, then biome-tinted.
  const leafHue = mix(vec3(0.95, 1.0, 1.05), vec3(1.06, 1.02, 0.9), dabs)
    .mul(LEAF_WARMTH)
    .mul(PALETTE_UNIFORMS.leafTint);
  // A leaf's green is at least as strong as its red, and bark's is about half
  // of it: bark stays plain.
  const leafy = smoothstep(0.75, 0.95, tint.g.div(max(tint.r, 0.001)));
  const unitNormal = normalize(facing);
  // Painterly sunlit subsurface crown translucency warming sun-kissed upper tufts.
  const sunDot = max(dot(unitNormal, atmosphere.sunDirection), 0);
  const sunRim = smoothstep(0.16, 0.88, sunDot).mul(dabs).mul(leafy);
  const crownTranslucency = pow(max(sunDot, 1e-5), float(2.2)).mul(dabs).mul(leafy);
  let finalColor: Vec3Node = washed
    .mul(mix(vec3(1), leafHue.mul(leafLight), leafy))
    .add(atmosphere.sunColour.rgb.mul(sunRim).mul(0.12))
    .add(vec3(0.95, 1.0, 0.56).mul(PALETTE_UNIFORMS.leafTint).mul(crownTranslucency).mul(0.085));

  // Frostspire Alpine Snow-Caps: crisp painterly snow resting on upward-facing crown tops with winter diamond glint.
  const snowMask = smoothstep(0.24, 0.72, unitNormal.y.add(dab.r.mul(0.32)).sub(0.06))
    .mul(leafy)
    .mul(PALETTE_UNIFORMS.snowCap);
  const snowGlint = pow(max(dabs.mul(fleck.b), 1e-5), float(3.4))
    .mul(snowMask)
    .mul(sunDot);
  finalColor = mix(finalColor, vec3(0.9, 0.95, 1.0), snowMask.mul(0.9));

  // Stormpeak Caldera Under-Lighting: warm molten ember rim catching overhanging tree undersides.
  const underMask = smoothstep(-0.32, 0.34, unitNormal.y)
    .oneMinus()
    .mul(PALETTE_UNIFORMS.calderaGlow);
  const emberFlicker = sin(atmosphere.time.mul(1.6).add(phase)).mul(0.14).add(0.86);
  const calderaRim = vec3(1.15, 0.34, 0.08).mul(underMask).mul(emberFlicker).mul(0.36);

  material.colorNode = finalColor;
  material.emissiveNode = calderaRim.add(vec3(0.86, 0.96, 1.0).mul(snowGlint).mul(0.55));
  material.roughnessNode = mix(float(0.92), float(0.68), snowMask);
  material.metalnessNode = float(0);
  return material;
}
