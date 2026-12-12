/**
 * The portrait studio: a workshop page that draws one troop, Paragon or
 * building alone, on a clear background, for the pictures on the cards.
 *
 * It is not part of the game and is not published with it. `npm run portraits`
 * opens it in a browser out of sight and saves what it draws as the files in
 * `src/ui/portraits/` (troops and Paragons) and `src/ui/buildings/`
 * (buildings, defenses, traps and walls). Opened by hand at `portraits.html` while `npm run dev`
 * runs, it shows every picture on a card-coloured sheet, to judge them.
 * `portraits.html?poses` shows each model in several stances, to choose one.
 *
 * The models are the art pipeline's own files, read as they are: colour is
 * painted on each point, and a material's name says what it is made of. The
 * light here is plain studio light, not the renderer's, so that a picture
 * reads clearly at the size of a button.
 */
import { GAME_DATA } from '@shattersky/data';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attribute, clamp, float, max, mix, vec3 } from 'three/tsl';
import {
  AnimationMixer,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  OrthographicCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGPURenderer,
  type Material,
  type Object3D,
} from 'three/webgpu';
import { buildParagonRig, poseRigGeometry, type Rig } from '../render/entities/rig.ts';

/** The side of a finished picture, in pixels. A card shows it far smaller. */
export const PORTRAIT_SIZE = 192;
/** How many times larger it is drawn before it is scaled down, for smooth edges. */
const OVERSAMPLE = 4;
/** The empty rim left round the figure, as a share of the picture. */
const MARGIN = 0.04;

/** A stance: one of the model's own clips, and the moment in it, in milliseconds. */
export interface Pose {
  readonly clip: string;
  readonly atMs: number;
  /** Degrees the figure is turned from its three-quarter view. Left out, it is not turned. */
  readonly turn?: number;
  /**
   * The share of the figure's height the picture keeps, from the top of its
   * head down: 1 is all of it. Left out, a tall thin figure is drawn from the
   * knees up, so that it is not a sliver on a card, and any other whole.
   */
  readonly keep?: number;
}

interface ClipEntry {
  readonly clip?: string;
  readonly durationMs?: number;
  readonly hitMs?: number;
}

/** A part of a building that moves or shows by itself. See `PartEntry` in the renderer. */
interface PartEntry {
  readonly node: string;
  readonly motion: string;
  /** For a part that shows from a building level up, such as bronze trim from level 3. */
  readonly fromLevel?: number;
}

interface ModelEntry {
  readonly lods?: readonly string[];
  readonly clips?: Readonly<Record<string, ClipEntry>>;
  readonly parts?: Readonly<Record<string, PartEntry>>;
  /** A wall is made of pieces: a post, arms, a straight run and a gate. */
  readonly pieces?: Readonly<Record<string, { readonly lods: readonly string[] }>>;
  /** Tiles across and along, for a building. */
  readonly footprint?: readonly number[];
  /** Tiles high, for a building. */
  readonly height?: number;
}

interface Manifest {
  readonly units?: Readonly<Record<string, ModelEntry>>;
  readonly paragons?: Readonly<Record<string, ModelEntry>>;
  readonly structures?: Readonly<Record<string, ModelEntry>>;
}

/** The file a model is drawn from: its finest one, or for a wall, a straight run of it. */
function fileOf(entry: ModelEntry | undefined): string | undefined {
  return entry?.lods?.[0] ?? entry?.pieces?.straight?.lods[0];
}

/** The name of a node as the model file has it, which three.js may have tidied. */
function sameName(node: Object3D, wanted: string): boolean {
  const plain = (text: string): string => text.replace(/[^A-Za-z0-9_]/g, '');
  return node.name === wanted || plain(node.name) === plain(wanted);
}

/** A building lower than this, in tiles, lies flat on the ground: a trap. It is seen from higher up. */
const FLAT = 0.5;

/**
 * The stance each one is drawn in: the moment of its own attack that shows
 * best what it does. Anything not listed stands as it idles.
 */
const POSES: Readonly<Record<string, Pose>> = {
  // The hammer goes up.
  kindling: { clip: 'attack', atMs: 340 },
  // Its long gun is at its shoulder.
  glintshot: { clip: 'airborne', atMs: 200 },
  // Head down, into the wall.
  tuskram: { clip: 'attack', atMs: 500 },
  // Pole in both hands, about to go over.
  vaulter: { clip: 'airborne', atMs: 200, keep: 0.78 },
  // Both blades out.
  phasewalker: { clip: 'attack', atMs: 134 },
  magpie: { clip: 'airborne', atMs: 200 },
  flarecaster: { clip: 'attack', atMs: 725 },
  thunderManta: { clip: 'attack', atMs: 607 },
  // Procedural Paragons in heroic three-quarter showcase poses.
  vessaKirin: { clip: 'victory', atMs: 120, turn: 10, keep: 0.72 },
  isoldeWren: { clip: 'victory', atMs: 150, turn: 10, keep: 0.74 },
  solMaren: { clip: 'victory', atMs: 120, turn: 20, keep: 0.74 },
};

/** Procedural Paragons sculpted in `rig.ts` rather than loaded from `.glb` files. */
const PROCEDURAL_PARAGONS = ['vessaKirin', 'isoldeWren', 'solMaren'] as const;

const PARAGON_HEIGHTS = new Map<string, number>(
  GAME_DATA.paragons.map((entry) => [entry.id, entry.heightMilli / 1000]),
);

/** The player's own colour, as cloth is painted in it. See `clothColour` in the renderer. */
const CLOTH = new Color()
  .setRGB(0.886, 0.283, 0.247, SRGBColorSpace)
  .lerp(new Color().setRGB(0.78, 0.78, 0.78, SRGBColorSpace), 0.12)
  .multiplyScalar(0.8);

/** A figure this many times taller than it is wide is drawn from the knees up. */
const TALL = 1.5;
const KNEES_UP = 0.66;

/** The pipeline paints each point as it should look in sunlight. This much of it is lit. */
const TONE = 0.72;

function materialFor(name: string): Material {
  const base = name.replace(/\.\d+$/, '');
  if (base === 'sky_glow') {
    const glow = new MeshBasicNodeMaterial();
    glow.vertexColors = true;
    return glow;
  }
  const material = new MeshStandardNodeMaterial();
  material.vertexColors = true;
  const metal = base === 'sky_metal';
  material.roughness = metal ? 0.5 : 0.92;
  material.metalness = metal ? 0.55 : 0;
  // Cloth in the owner's colour is modelled in grey: its light and dark shade the colour.
  material.color = base.endsWith('_team') ? CLOTH.clone() : new Color(TONE, TONE, TONE);
  return material;
}

/**
 * Studio TSL material for procedural rigs carrying `color` and `paint` (`team, glow, metal`)
 * attributes. Matches the matte painterly tone and player cloth colour of the `.glb` portraits
 * while letting metallic trim gleam and energy accents genuinely glow without blowing out facets.
 */
function proceduralMaterial(): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const tint = attribute('color', 'vec3');
  const paint = attribute('paint', 'vec3');
  const team = paint.x;
  const glow = paint.y;
  const metal = paint.z;

  const clothVec = vec3(CLOTH.r, CLOTH.g, CLOTH.b);
  const shade = max(tint.r, max(tint.g, tint.b));
  const base = mix(tint.mul(TONE), clothVec.mul(shade), team);
  const glowMask = clamp(glow, 0, 1);

  material.colorNode = mix(base, tint, glowMask);
  material.metalnessNode = metal.mul(0.74);
  material.roughnessNode = mix(float(0.85), float(0.3), metal);
  material.emissiveNode = tint.mul(clamp(glow, 0, 1.5)).mul(0.42);
  return material;
}

function isMesh(object: Object3D): object is Mesh {
  return (object as Mesh).isMesh === true;
}

export interface Studio {
  /** Every troop, Paragon and building the model list holds, by its id in the game data. */
  readonly ids: readonly string[];
  /** Those of them that are buildings, whose pictures go in a folder of their own. */
  readonly buildings: readonly string[];
  /** The stance a model is drawn in when none is asked for. */
  poseOf(id: string): Pose;
  /** The moments of a model worth looking at when choosing its stance. */
  candidates(id: string): readonly Pose[];
  /** Draws one model and gives the picture back as a WebP file in a data address. */
  draw(id: string, pose?: Pose): Promise<string>;
  /** Releases GPU resources owned by the studio. */
  dispose(): void;
}

export async function createStudio(): Promise<Studio> {
  const manifest = (await (await fetch('models/manifest.json')).json()) as Manifest;
  const figures: Record<string, ModelEntry> = { ...manifest.units, ...manifest.paragons };
  const buildings: Record<string, ModelEntry> = { ...manifest.structures };
  const entries: Record<string, ModelEntry> = { ...buildings, ...figures };
  const proceduralIds = PROCEDURAL_PARAGONS.filter((id) => !(id in entries));
  const allIds = [...Object.keys(entries), ...proceduralIds];

  const canvas = document.createElement('canvas');
  const side = PORTRAIT_SIZE * OVERSAMPLE;
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL: true });
  await renderer.init();
  renderer.setPixelRatio(1);
  renderer.setSize(side, side, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const room = pmrem.fromScene(envScene, 0.04);
  envScene.dispose();
  pmrem.dispose();
  scene.environment = room.texture;
  scene.environmentIntensity = 0.3;
  scene.add(new HemisphereLight(0xdfe9ff, 0x7a6650, 1.15));
  // The sun, from over the viewer's left shoulder.
  const key = new DirectionalLight(0xfff0d8, 2.5);
  key.position.set(-3, 6, 6);
  scene.add(key);
  // A cool light from behind, so the figure's edge stands off a dark card.
  const rim = new DirectionalLight(0xcfe2ff, 2.2);
  rim.position.set(5, 4, -6);
  scene.add(rim);

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const flat = document.createElement('canvas');
  flat.width = side;
  flat.height = side;
  const small = document.createElement('canvas');
  small.width = PORTRAIT_SIZE;
  small.height = PORTRAIT_SIZE;

  const poseOf = (id: string): Pose => POSES[id] ?? { clip: 'idle', atMs: 0 };

  const candidates = (id: string): readonly Pose[] => {
    if (proceduralIds.includes(id as (typeof PROCEDURAL_PARAGONS)[number])) {
      return [
        { clip: 'idle', atMs: 0 },
        { clip: 'victory', atMs: 120 },
        { clip: 'cast0', atMs: 320 },
        { clip: 'cast1', atMs: 460 },
        { clip: 'cast2', atMs: 560 },
      ];
    }
    const clips = entries[id]?.clips ?? {};
    const attack = clips.attack;
    const hit = attack?.hitMs ?? (attack?.durationMs ?? 800) / 2;
    const found: Pose[] = [{ clip: 'idle', atMs: 0 }];
    if (attack !== undefined) {
      for (const share of [0.35, 0.7, 1, 1.25]) {
        found.push({ clip: 'attack', atMs: Math.round(hit * share) });
      }
    }
    for (const [name, clip] of Object.entries(clips)) {
      if (['idle', 'attack', 'die', 'stunned', 'falling', 'land'].includes(name)) continue;
      found.push({ clip: name, atMs: Math.round((clip.durationMs ?? 600) * 0.3) });
    }
    return found;
  };

  const renderFramed = async (
    figure: Object3D,
    meshes: readonly Mesh[],
    pose: Pose,
    building: boolean,
    entryHeight: number,
  ): Promise<string> => {
    // The figure's front is +Z. It is seen from a little to its left and a little above.
    figure.rotation.y = ((-28 + (pose.turn ?? 0)) * Math.PI) / 180;
    scene.add(figure);
    figure.updateMatrixWorld(true);

    // Where every point of the posed figure falls in the camera's view. A
    // building is seen from higher up, as the player sees it on the island,
    // and a trap that lies flat from higher still.
    const lying = building && entryHeight < FLAT;
    const rise = !building ? 0.36 : lying ? 1.4 : 0.62;
    const from = new Vector3(0, rise, 1).normalize().multiplyScalar(60);
    camera.position.copy(from);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const seen: number[] = [];
    const point = new Vector3();
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    for (const mesh of meshes) {
      const count = mesh.geometry.getAttribute('position').count;
      for (let i = 0; i < count; i++) {
        mesh.getVertexPosition(i, point);
        point.applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        seen.push(point.x, point.y);
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        bottom = Math.min(bottom, point.y);
        top = Math.max(top, point.y);
      }
    }
    const width = right - left;
    const height = top - bottom;
    // A tall tower is drawn whole: its top is what it is known by.
    const keep = pose.keep ?? (!building && height > width * TALL ? KNEES_UP : 1);
    let midX = (left + right) / 2;
    let midY = (bottom + top) / 2;
    let size = Math.max(width, height);
    if (keep < 1) {
      // The kept part hangs from the top of the head, and sits over the middle
      // of what is in it, so that a long spear to one side does not push the
      // figure out of its own picture.
      const floor = top - height * keep;
      let sum = 0;
      let counted = 0;
      for (let i = 0; i < seen.length; i += 2) {
        if ((seen[i + 1] ?? 0) < floor) continue;
        sum += seen[i] ?? 0;
        counted += 1;
      }
      size = height * keep;
      midY = top - size / 2;
      midX = counted === 0 ? midX : sum / counted;
    }
    const half = (size / 2) * (1 + MARGIN * 2);
    camera.left = midX - half;
    camera.right = midX + half;
    camera.bottom = midY - half;
    camera.top = midY + half;
    camera.updateProjectionMatrix();

    renderer.render(scene, camera);
    // Copied at once, in the same breath as the drawing, while the canvas still holds it.
    const copy = flat.getContext('2d');
    const out = small.getContext('2d');
    if (copy === null || out === null) throw new Error('This browser gives no 2D canvas.');
    copy.clearRect(0, 0, side, side);
    copy.drawImage(canvas, 0, 0);
    const scaled = await createImageBitmap(flat, {
      resizeWidth: PORTRAIT_SIZE,
      resizeHeight: PORTRAIT_SIZE,
      resizeQuality: 'high',
    });
    out.clearRect(0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
    out.drawImage(scaled, 0, 0);
    scaled.close();

    scene.remove(figure);
    return small.toDataURL('image/webp', 0.9);
  };

  const drawProcedural = async (id: string, pose: Pose): Promise<string> => {
    const rigHeight = PARAGON_HEIGHTS.get(id) ?? 1.3;
    const rig: Rig = buildParagonRig(id, rigHeight);
    const geometry = poseRigGeometry(rig, pose.clip, pose.atMs);
    const material = proceduralMaterial();
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    try {
      return await renderFramed(mesh, [mesh], pose, false, rigHeight);
    } finally {
      geometry.dispose();
      material.dispose();
      rig.geometry.dispose();
      rig.poses.dispose();
    }
  };

  const draw = async (id: string, pose: Pose = poseOf(id)): Promise<string> => {
    if (proceduralIds.includes(id as (typeof PROCEDURAL_PARAGONS)[number])) {
      return drawProcedural(id, pose);
    }
    const entry = entries[id];
    const file = fileOf(entry);
    if (file === undefined) throw new Error(`The model list has no ${id}.`);
    const building = id in buildings && !(id in figures);
    const gltf = await loader.loadAsync(`models/${file}`);
    const figure = gltf.scene;
    // A building is drawn as it is first built: what it gains at higher levels is left out.
    for (const part of Object.values(entry?.parts ?? {})) {
      if (part.motion !== 'show' || (part.fromLevel ?? 1) <= 1) continue;
      figure.traverse((node) => {
        if (sameName(node, part.node)) node.visible = false;
      });
    }
    const made = new Map<string, Material>();
    const originals = new Set<Material>();
    const allMeshes: Mesh[] = [];
    figure.traverse((object) => {
      if (!isMesh(object)) return;
      allMeshes.push(object);
      if (Array.isArray(object.material)) {
        for (const mat of object.material) originals.add(mat);
      } else {
        originals.add(object.material);
      }
    });
    const meshes: Mesh[] = [];
    figure.traverseVisible((object) => {
      if (!isMesh(object)) return;
      meshes.push(object);
      // A figure striking a pose can reach outside the box it was given at rest.
      object.frustumCulled = false;
      const named = Array.isArray(object.material) ? object.material[0] : object.material;
      const name = named?.name ?? '';
      let material = made.get(name);
      if (material === undefined) {
        material = materialFor(name);
        made.set(name, material);
      }
      object.material = material;
    });

    const clipName = entry?.clips?.[pose.clip]?.clip ?? pose.clip;
    const clip = gltf.animations.find((animation) => animation.name === clipName);
    const mixer = new AnimationMixer(figure);
    if (clip !== undefined) {
      mixer.clipAction(clip).play();
      mixer.setTime(Math.min(pose.atMs / 1000, Math.max(0, clip.duration - 0.001)));
    }
    try {
      return await renderFramed(figure, meshes, pose, building, entry?.height ?? 1);
    } finally {
      mixer.stopAllAction();
      for (const material of made.values()) material.dispose();
      for (const material of originals) material.dispose();
      for (const mesh of allMeshes) mesh.geometry.dispose();
    }
  };

  return {
    ids: allIds,
    buildings: Object.keys(buildings).filter((id) => !(id in figures)),
    poseOf,
    candidates,
    draw,
    dispose: () => {
      room.dispose();
      void renderer.dispose();
    },
  };
}

async function main(): Promise<void> {
  const studio = await createStudio();
  const page = window as unknown as { portraitStudio?: Studio };
  page.portraitStudio = studio;
  const query = new URLSearchParams(window.location.search);
  // The script that saves the pictures asks for each one itself.
  if (query.has('bare')) return;

  const sheet = document.querySelector('#sheet');
  if (sheet === null) return;
  // `?only=kindling,tuskram` draws those alone.
  const only = query.get('only')?.split(',') ?? null;
  for (const id of studio.ids) {
    if (only !== null && !only.includes(id)) continue;
    // `?try=attack:380,attack:380:20:0.8` draws those stances: clip, moment, turn, share kept.
    const asked = (query.get('try') ?? '').split(',').filter((text) => text !== '');
    const tried = asked.map((text): Pose => {
      const [clip = 'idle', atMs = '0', turn = '0', keep] = text.split(':');
      return {
        clip,
        atMs: Number(atMs) || 0,
        turn: Number(turn) || 0,
        ...(keep === undefined ? {} : { keep: Number(keep) || 1 }),
      };
    });
    const poses =
      tried.length > 0 ? tried : query.has('poses') ? studio.candidates(id) : [studio.poseOf(id)];
    for (const pose of poses) {
      const figure = document.createElement('figure');
      const url = await studio.draw(id, pose);
      for (const size of [PORTRAIT_SIZE, 48]) {
        const image = document.createElement('img');
        image.src = url;
        image.width = size;
        image.height = size;
        image.alt = id;
        figure.append(image);
      }
      const caption = document.createElement('figcaption');
      caption.textContent =
        `${id}: ${pose.clip} at ${pose.atMs} ms` +
        (pose.turn === undefined ? '' : `, turned ${pose.turn}`) +
        (pose.keep === undefined ? '' : `, keeps ${pose.keep}`);
      figure.append(caption);
      sheet.append(figure);
    }
  }
  document.body.dataset.done = 'true';
}

main().catch((error: unknown) => {
  console.error(error);
  document.body.dataset.failed = 'true';
  document.body.append('The portrait studio could not start.');
});
