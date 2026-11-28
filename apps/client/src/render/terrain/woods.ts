/**
 * The trees and bushes on an island's shoulders, drawn as one mesh that sways
 * in the wind.
 *
 * Their shapes and colours are made in `woods-shape.ts`, from the art
 * pipeline's models where there are any. This file only puts them on screen:
 * soft painted leaves, lit like everything else, with the graphics card doing
 * the swaying.
 */
import { attribute, float, positionGeometry, sin, texture, vec3 } from 'three/tsl';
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
import { buildFoliageGeometry, type Scatter } from './woods-shape.ts';

type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;
type FloatNode = Node<'float'>;

export class Woods {
  readonly group = new Group();

  readonly #mesh: Mesh;
  readonly #material: MeshStandardNodeMaterial;

  constructor(
    shape: IslandShape,
    scatter: Scatter,
    noise: Texture,
    atmosphere: Atmosphere,
    models: ModelLibrary,
  ) {
    this.group.name = 'woods';
    this.#material = foliageMaterial(noise, atmosphere);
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
    this.#material.dispose();
  }
}

function foliageMaterial(noise: Texture, atmosphere: Atmosphere): MeshStandardNodeMaterial {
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
  material.colorNode = wash(tint, dab.r, fleck.g);
  material.roughnessNode = float(0.92);
  material.metalnessNode = float(0);
  return material;
}
