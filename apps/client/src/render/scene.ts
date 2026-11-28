/**
 * The placeholder world: sky, light, and one floating island with its tile
 * grid and landing ring. Everything here is a stand-in that the renderer
 * thread replaces with the real look.
 */
import type { IslandView } from '@shattersky/protocol';
import {
  color,
  float,
  floor,
  length,
  mix,
  mod,
  normalize,
  positionLocal,
  positionWorld,
  smoothstep,
  vec2,
} from 'three/tsl';
import {
  BackSide,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  PerspectiveCamera,
  RingGeometry,
  Scene,
  SphereGeometry,
} from 'three/webgpu';
import { toFloat } from './coords.ts';

export interface World {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** The middle of the island, in three.js space. */
  readonly centre: { readonly x: number; readonly z: number };
  readonly buildRadius: number;
  readonly rimRadius: number;
}

function createSky(): Mesh {
  // Bright haze at the horizon, deep blue overhead, and soft blue far below:
  // an island in the sky has sky underneath it too.
  const material = new MeshBasicNodeMaterial({ side: BackSide, fog: false, depthWrite: false });
  const height = normalize(positionLocal).y;
  const above = mix(color(0xd9ecff), color(0x2b63cf), smoothstep(0.0, 0.8, height));
  const below = mix(color(0xd9ecff), color(0x6fa8e8), smoothstep(0.0, -0.7, height));
  material.colorNode = mix(below, above, smoothstep(-0.02, 0.02, height));
  const sky = new Mesh(new SphereGeometry(400, 32, 16), material);
  sky.renderOrder = -1;
  return sky;
}

/** A few flat white puffs drifting below the island. */
function createClouds(centreX: number, centreZ: number): Group {
  const group = new Group();
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    transparent: true,
    opacity: 0.9,
  });
  const puff = new SphereGeometry(1, 12, 8);
  // Fixed places, so the scene looks the same every time.
  const places: readonly (readonly [number, number, number, number])[] = [
    [-46, -14, -30, 11],
    [-30, -20, 38, 9],
    [40, -17, -44, 12],
    [58, -12, 20, 10],
    [8, -24, 62, 13],
    [-62, -22, 10, 12],
    [20, -28, -66, 14],
    [-12, -34, -8, 9],
  ];
  for (const [x, y, z, size] of places) {
    for (let i = 0; i < 3; i++) {
      const cloud = new Mesh(puff, material);
      cloud.position.set(centreX + x + i * size * 0.7, y + (i % 2) * 1.5, centreZ + z + i * 2);
      cloud.scale.set(size * (1 - i * 0.2), size * 0.28, size * 0.6);
      group.add(cloud);
    }
  }
  return group;
}

function createIsland(island: IslandView): Group {
  const group = new Group();
  const centreX = toFloat(island.centre.x);
  const centreZ = toFloat(island.centre.y);
  const build = toFloat(island.buildRadius);
  const rim = toFloat(island.rimRadius);

  // The ground: grass in a faint tile pattern, with the landing ring in a
  // warmer tone around it. One tile is one unit of world space.
  const ground = new MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const tile = positionWorld.xz;
  const checker = mod(floor(tile.x).add(floor(tile.y)), 2);
  const grass = mix(color(0x6fbf5a), color(0x67b553), checker);
  const sand = mix(color(0xe7cf8f), color(0xdfc583), checker);
  const fromCentre = length(tile.sub(vec2(centreX, centreZ)));
  const inRing = smoothstep(float(build - 0.08), float(build + 0.08), fromCentre);
  ground.colorNode = mix(grass, sand, inRing);

  const top = new Mesh(new CylinderGeometry(rim, rim - 0.6, 1.2, 96), ground);
  top.position.set(centreX, -0.6, centreZ);
  top.receiveShadow = true;
  group.add(top);

  // The rock underneath, tapering to a point.
  const rock = new MeshStandardMaterial({ color: 0x7a6a5c, roughness: 1, flatShading: true });
  const under = new Mesh(new ConeGeometry(rim - 0.6, 16, 14, 3), rock);
  under.rotation.x = Math.PI;
  under.position.set(centreX, -9.2, centreZ);
  group.add(under);

  // A thin line where the build area ends and the landing ring begins.
  const line = new Mesh(
    new RingGeometry(build - 0.06, build + 0.06, 128),
    new MeshBasicNodeMaterial({ color: 0xfff6d8, transparent: true, opacity: 0.7 }),
  );
  line.rotation.x = -Math.PI / 2;
  line.position.set(centreX, 0.02, centreZ);
  group.add(line);

  return group;
}

export function createWorld(island: IslandView, aspect: number): World {
  const scene = new Scene();
  scene.background = new Color(0xd9ecff);
  scene.fog = new Fog(0xd9ecff, 120, 380);
  scene.add(createSky());

  scene.add(new HemisphereLight(0xdcefff, 0x8a7a66, 1.1));
  const sun = new DirectionalLight(0xfff1d6, 2.6);
  const centreX = toFloat(island.centre.x);
  const centreZ = toFloat(island.centre.y);
  sun.position.set(centreX + 30, 46, centreZ + 18);
  sun.target.position.set(centreX, 0, centreZ);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 140;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  scene.add(createIsland(island));
  scene.add(createClouds(centreX, centreZ));

  const camera = new PerspectiveCamera(42, aspect, 0.5, 900);
  camera.position.set(centreX + 34, 27, centreZ + 44);

  return {
    scene,
    camera,
    centre: { x: centreX, z: centreZ },
    buildRadius: toFloat(island.buildRadius),
    rimRadius: toFloat(island.rimRadius),
  };
}
