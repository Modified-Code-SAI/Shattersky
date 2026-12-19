import {
  AnimationClip,
  Bone,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  VectorKeyframeTrack,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { POSE_RATE } from '../entities/rig.ts';
import { SURFACE_NAMES } from '../materials/surface.ts';
import {
  MODEL_TONE,
  convertRig,
  convertSkyship,
  convertStructure,
  filterSpikeTriangles,
  roleOf,
} from './model-convert.ts';

/** A flat triangle with one colour, wearing a material of the given name. */
function triangle(material: string, colour: readonly [number, number, number]): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  geometry.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
  );
  geometry.setAttribute(
    'color',
    new BufferAttribute(new Float32Array([...colour, ...colour, ...colour]), 3),
  );
  const made = new MeshBasicMaterial();
  made.name = material;
  return new Mesh(geometry, made);
}

/** What the model loader does to a node's name: it drops the dots and keeps the original. */
function named(node: Group, name: string): Group {
  node.name = name.replaceAll('.', '');
  node.userData.name = name;
  return node;
}

const numbers = (geometry: BufferGeometry, attribute: string): number[] =>
  [...geometry.getAttribute(attribute).array].map((value) => Math.round(value * 1000) / 1000);

describe('what a material name means', () => {
  it('reads the surface, the owner colour, the glow and the metal from the name', () => {
    expect(roleOf('sky_stone')).toMatchObject({ surface: 'stone', team: 0 });
    expect(roleOf('sky_roof').surface).toBe('roof');
    expect(roleOf('sky_team').team).toBe(1);
    expect(roleOf('sky_unit_team').team).toBe(1);
    expect(roleOf('sky_glow').glow).toBeGreaterThan(0);
    expect(roleOf('sky_metal').metal).toBeGreaterThan(0);
  });

  it('ignores the number Blender adds to a copied material, and survives a name it does not know', () => {
    expect(roleOf('sky_timber.001')).toEqual(roleOf('sky_timber'));
    expect(roleOf('something else')).toMatchObject({ team: 0, glow: 0, metal: 0 });
  });
});

describe('a building from a model', () => {
  it('gathers every mesh into one shape, moved and scaled by its place in the file', () => {
    const scene = new Group();
    const walls = triangle('sky_stone', [0.5, 0.4, 0.3]);
    walls.position.set(0, 1, 0);
    walls.scale.setScalar(2);
    const flag = triangle('sky_team', [0.8, 0.8, 0.8]);
    scene.add(walls, flag);

    const { body, parts } = convertStructure(scene);
    expect(parts).toHaveLength(0);
    expect(body.getAttribute('position').count).toBe(6);
    // The first mesh: doubled in size and lifted by one.
    expect(numbers(body, 'position').slice(0, 9)).toEqual([0, 1, 0, 2, 1, 0, 0, 3, 0]);
    // Painted colours are toned down to meet the renderer's light. Cloth in the owner's colour is not.
    const toned = [0.5, 0.4, 0.3].map((value) => Math.round(value * MODEL_TONE * 1000) / 1000);
    expect(numbers(body, 'color').slice(0, 3)).toEqual(toned);
    expect(numbers(body, 'color').slice(9, 12)).toEqual([0.8, 0.8, 0.8]);
    const stone = SURFACE_NAMES.indexOf('stone');
    expect(numbers(body, 'surface').slice(0, 3)).toEqual([stone, stone, stone]);
    // The flag takes the owner's colour, the walls do not.
    expect(numbers(body, 'paint').slice(0, 3)).toEqual([0, 0, 0]);
    expect(numbers(body, 'paint').slice(9, 12)).toEqual([1, 0, 0]);
    expect([...(body.getIndex()?.array ?? [])]).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('keeps a moving part apart, with its points measured from where it turns', () => {
    const scene = new Group();
    scene.add(triangle('sky_stone', [1, 1, 1]));
    const head = named(new Group(), 'tower.head');
    head.position.set(0, 3, 0);
    head.add(triangle('sky_metal', [1, 1, 1]));
    scene.add(head);

    const { body, parts } = convertStructure(scene, {
      head: { node: 'tower.head', motion: 'yaw' },
    });
    expect(body.getAttribute('position').count).toBe(3);
    expect(parts).toHaveLength(1);
    const part = parts[0];
    expect(part?.name).toBe('head');
    expect(part?.motion).toBe('yaw');
    expect(part?.pivot).toEqual([0, 3, 0]);
    if (part === undefined) return;
    expect(numbers(part.geometry, 'position')).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  });

  it('lists the parts in the order the model list names them', () => {
    const scene = new Group();
    for (const name of ['heap.3', 'heap.1', 'heap.2']) {
      const node = named(new Group(), name);
      node.add(triangle('sky_stone', [1, 1, 1]));
      scene.add(node);
    }
    const { parts } = convertStructure(scene, {
      first: { node: 'heap.1', motion: 'show' },
      second: { node: 'heap.2', motion: 'show' },
      third: { node: 'heap.3', motion: 'show' },
    });
    expect(parts.map((part) => part.name)).toEqual(['first', 'second', 'third']);
  });

  it('turns a part about the joint the model list gives, not about its node', () => {
    const scene = new Group();
    const head = named(new Group(), 'tower.head');
    // The node sits at the middle of the part, and the joint is lower down.
    head.position.set(0, 3, 0);
    head.add(triangle('sky_metal', [1, 1, 1]));
    scene.add(head);

    const { parts } = convertStructure(scene, {
      head: { node: 'tower.head', motion: 'yaw', pivot: [0.5, 2, 0] },
    });
    const part = parts[0];
    expect(part?.pivot).toEqual([0.5, 2, 0]);
    if (part === undefined) return;
    // The points are where they were in the model, measured from the joint.
    expect(numbers(part.geometry, 'position')).toEqual([-0.5, 1, 0, 0.5, 1, 0, -0.5, 2, 0]);

    // A joint that is not three numbers is not trusted: the node is used.
    const wrong = convertStructure(scene, {
      head: { node: 'tower.head', motion: 'yaw', pivot: [0.5, Number.NaN, 0] },
    });
    expect(wrong.parts[0]?.pivot).toEqual([0, 3, 0]);
  });

  it('remembers the level from which a piece of dressing is drawn', () => {
    const scene = new Group();
    for (const name of ['hall.level_3', 'hall.fill_1', 'hall.rings']) {
      const node = named(new Group(), name);
      node.add(triangle('sky_metal', [1, 1, 1]));
      scene.add(node);
    }
    const { parts } = convertStructure(scene, {
      trim: { node: 'hall.level_3', motion: 'show', fromLevel: 3 },
      heap: { node: 'hall.fill_1', motion: 'show' },
      // A level means nothing on a part that moves.
      rings: { node: 'hall.rings', motion: 'spin', fromLevel: 4 },
    });
    expect(parts.map((part) => part.fromLevel)).toEqual([3, 0, 0]);
  });

  it('reads how far a part rises or drops, and trusts only a number that makes sense', () => {
    const scene = new Group();
    for (const name of ['coil.coil', 'pylon.ring', 'pylon.other', 'pylon.wrong']) {
      const node = named(new Group(), name);
      node.position.set(0, 1, 0);
      node.add(triangle('sky_metal', [1, 1, 1]));
      scene.add(node);
    }
    const { parts } = convertStructure(scene, {
      coil: { node: 'coil.coil', motion: 'rise', travel: 1.4 },
      ring: { node: 'pylon.ring', motion: 'drop', travel: 0.6 },
      // A travel means nothing on a part that turns, and a part cannot travel upward.
      head: { node: 'pylon.other', motion: 'yaw', travel: 2 },
      wrong: { node: 'pylon.wrong', motion: 'rise', travel: -3 },
    });
    expect(parts.map((part) => part.motion)).toEqual(['rise', 'drop', 'yaw', 'rise']);
    expect(parts.map((part) => part.travel)).toEqual([1.4, 0.6, undefined, 0]);
    // The part is kept where the file has it: risen, or at rest.
    expect(parts[0]?.pivot).toEqual([0, 1, 0]);
  });

  it('reads the line a tilted ring spins about, made one tile long, and its speed', () => {
    const scene = new Group();
    for (const name of ['orrery.ring_a', 'orrery.ring_b', 'orrery.ring_c']) {
      const node = named(new Group(), name);
      node.add(triangle('sky_metal', [1, 1, 1]));
      scene.add(node);
    }
    const { parts } = convertStructure(scene, {
      tilted: { node: 'orrery.ring_a', motion: 'spin', axis: [0, 3, 4], speed: -0.5 },
      plain: { node: 'orrery.ring_b', motion: 'spin' },
      // A line with no length, or one that is not three numbers, is not trusted.
      wrong: { node: 'orrery.ring_c', motion: 'spin', axis: [0, 0, 0], speed: Number.NaN },
    });
    expect(parts[0]?.axis?.map((each) => Math.round(each * 1000) / 1000)).toEqual([0, 0.6, 0.8]);
    expect(parts[0]?.speed).toBe(-0.5);
    expect(parts[1]?.axis).toBeUndefined();
    expect(parts[1]?.speed).toBeUndefined();
    expect(parts[2]?.axis).toBeUndefined();
    expect(parts[2]?.speed).toBeUndefined();
  });

  it('keeps a part still, in the body, when the list asks for a movement it does not know', () => {
    const scene = new Group();
    scene.add(triangle('sky_stone', [1, 1, 1]));
    const arm = named(new Group(), 'crane.arm');
    arm.add(triangle('sky_timber', [1, 1, 1]));
    scene.add(arm);
    const { body, parts } = convertStructure(scene, {
      // A newer model list may name a movement that this version has not learned.
      arm: { node: 'crane.arm', motion: 'swing' as unknown as 'spin' },
    });
    expect(parts).toHaveLength(0);
    expect(body.getAttribute('position').count).toBe(6);
  });

  it('leaves a part that the file does not have out, and still builds the rest', () => {
    const scene = new Group();
    scene.add(triangle('sky_stone', [1, 1, 1]));
    const { body, parts } = convertStructure(scene, { head: { node: 'missing', motion: 'spin' } });
    expect(parts).toHaveLength(0);
    expect(body.getAttribute('position').count).toBe(3);
  });
});

/**
 * A post of four points on three bones, one above the other. The lower points
 * follow the lower bone. The upper points are pulled by all three, and the
 * weakest pull has to be dropped.
 */
function post(): { scene: Group; upper: Bone } {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 2, 0, 1, 2, 0]), 3),
  );
  geometry.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
  );
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(12).fill(1), 3));
  geometry.setAttribute(
    'skinIndex',
    new BufferAttribute(new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 2, 0, 1, 0, 2, 0]), 4),
  );
  geometry.setAttribute(
    'skinWeight',
    new BufferAttribute(
      new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.3, 0.2, 0, 0.5, 0.3, 0.2, 0]),
      4,
    ),
  );
  geometry.setIndex([0, 1, 2, 1, 3, 2]);
  const material = new MeshBasicMaterial();
  material.name = 'sky_unit';

  const lower = new Bone();
  lower.name = 'lower';
  const upper = new Bone();
  upper.name = 'upper';
  upper.position.set(0, 1, 0);
  const tip = new Bone();
  tip.name = 'tip';
  tip.position.set(0, 1, 0);
  lower.add(upper);
  upper.add(tip);
  const mesh = new SkinnedMesh(geometry, material);
  const scene = new Group();
  scene.add(mesh, lower);
  scene.updateMatrixWorld(true);
  mesh.bind(new Skeleton([lower, upper, tip]));
  return { scene, upper };
}

/** A movement that lifts the upper bone by one over half a second. */
const lift = (name: string): AnimationClip =>
  new AnimationClip(name, 0.5, [
    new VectorKeyframeTrack('upper.position', [0, 0.5], [0, 1, 0, 0, 2, 0]),
  ]);

/** The shift a pose gives a bone: the fourth number of each of its three pixels. */
function shiftOf(data: ArrayLike<number>, width: number, row: number, bone: number): number[] {
  const at = (row * width + bone * 3) * 4;
  return [data[at + 3], data[at + 7], data[at + 11]].map(
    (value) => Math.round((value ?? 0) * 1000) / 1000,
  );
}

describe('a troop from a model', () => {
  it('writes one row of poses for every thirtieth of a second of every movement', () => {
    const { scene } = post();
    const rig = convertRig(scene, [lift('walk'), lift('strike')], {
      walk: { clip: 'walk', loop: true, durationMs: 500 },
      attack: { clip: 'strike', loop: false, durationMs: 500, hitMs: 250 },
    });
    expect(rig).not.toBeNull();
    if (rig === null) return;
    const frames = Math.round(0.5 * POSE_RATE) + 1;
    expect(rig.boneCount).toBe(3);
    expect(rig.clips.get('walk')).toMatchObject({ start: 0, frames, loop: true, hit: 0 });
    expect(rig.clips.get('attack')).toMatchObject({
      start: frames,
      frames,
      loop: false,
      hit: 0.25,
    });
    // A model with no idle of its own stands in its resting pose.
    expect(rig.clips.get('idle')).toMatchObject({ start: frames * 2, frames: 2, loop: true });
    expect(rig.poses.image.width).toBe(3 * 3);
    expect(rig.poses.image.height).toBe(frames * 2 + 2);

    const data = rig.poses.image.data as Float32Array;
    // At the start nothing has moved. At the end the upper bone is one higher, the lower one is not.
    expect(shiftOf(data, 9, 0, 1)).toEqual([0, 0, 0]);
    expect(shiftOf(data, 9, frames - 1, 1)).toEqual([0, 1, 0]);
    expect(shiftOf(data, 9, frames - 1, 0)).toEqual([0, 0, 0]);
    // Part-way through it is part-way up.
    const middle = shiftOf(data, 9, Math.floor(frames / 2), 1)[1] ?? 0;
    expect(middle).toBeGreaterThan(0.3);
    expect(middle).toBeLessThan(0.7);
  });

  it('keeps the two strongest pulls on a point and makes them add up to one', () => {
    const { scene } = post();
    const rig = convertRig(scene, [], {});
    expect(rig).not.toBeNull();
    if (rig === null) return;
    expect(rig.influences).toBe(2);
    const skin = numbers(rig.geometry, 'skin');
    // A lower point: wholly the lower bone.
    expect(skin.slice(0, 4)).toEqual([0, 0, 1, 0]);
    // An upper point: 0.5 on the upper bone and 0.3 on the lower, of the 0.8 that is kept.
    expect(skin.slice(8, 12)).toEqual([1, 0, 0.625, 0.375]);
    expect(rig.geometry.getAttribute('surface')).toBeUndefined();
  });

  it('knows the old names for walking and dying', () => {
    const { scene } = post();
    const rig = convertRig(scene, [lift('move'), lift('death')], {
      move: { clip: 'move', loop: true, durationMs: 500 },
      death: { clip: 'death', loop: false, durationMs: 500 },
    });
    expect([...(rig?.clips.keys() ?? [])]).toEqual(['walk', 'die', 'idle']);
  });

  it('measures how tall the troop stands', () => {
    const { scene } = post();
    expect(convertRig(scene, [], {})?.height).toBeCloseTo(2, 5);
  });

  it('skips a movement the file does not hold', () => {
    const { scene } = post();
    const rig = convertRig(scene, [lift('walk')], {
      walk: { clip: 'walk', loop: true, durationMs: 500 },
      attack: { clip: 'missing', loop: false, durationMs: 500 },
    });
    expect([...(rig?.clips.keys() ?? [])]).toEqual(['walk', 'idle']);
  });

  it('carries something held in the hand along with its bone', () => {
    const { scene, upper } = post();
    const torch = triangle('sky_timber', [1, 1, 1]);
    torch.position.set(0, 1, 0);
    upper.add(torch);
    const rig = convertRig(scene, [], {});
    expect(rig).not.toBeNull();
    if (rig === null) return;
    expect(rig.geometry.getAttribute('position').count).toBe(7);
    // Its first point rests one above the upper bone, which itself rests at one.
    expect(numbers(rig.geometry, 'position').slice(12, 15)).toEqual([0, 2, 0]);
    expect(numbers(rig.geometry, 'skin').slice(16, 20)).toEqual([1, 1, 1, 0]);
    expect(rig.height).toBeCloseTo(3, 5);
  });

  it('says so when a model has no skeleton', () => {
    const scene = new Group();
    scene.add(triangle('sky_unit', [1, 1, 1]));
    expect(convertRig(scene, [], {})).toBeNull();
  });

  it('preserves PBR map/UVs, drops MIA spike triangles, applies scale/yaw, and synthesizes clips', () => {
    const geometry = new BufferGeometry();
    // 2 valid small triangles plus 1 stretched 0.9m spike triangle (MIA hand-to-hip artifact).
    geometry.setAttribute(
      'position',
      new BufferAttribute(
        new Float32Array([
          0,
          0,
          0,
          0.08,
          0,
          0,
          0,
          0.08,
          0,
          0,
          1.8,
          0,
          0.08,
          1.8,
          0,
          0,
          1.72,
          0,
          0.95,
          1.0,
          0, // spike vertex
        ]),
        3,
      ),
    );
    geometry.setAttribute(
      'normal',
      new BufferAttribute(
        new Float32Array(7 * 3).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)),
        3,
      ),
    );
    geometry.setAttribute(
      'uv',
      new BufferAttribute(
        new Float32Array([0, 0, 1, 0, 0, 1, 0.2, 0.8, 0.4, 0.8, 0.2, 0.6, 0.5, 0.5]),
        2,
      ),
    );
    geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(7 * 4), 4));
    geometry.setAttribute(
      'skinWeight',
      new BufferAttribute(
        new Float32Array(Array.from({ length: 7 }, () => [1, 0, 0, 0]).flat()),
        4,
      ),
    );
    geometry.setIndex([0, 1, 2, 3, 4, 5, 0, 6, 3]);

    const map = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const mat = new MeshStandardMaterial({ map });
    const root = new Bone();
    root.name = 'mixamorig:Hips';
    const lArm = new Bone();
    lArm.name = 'mixamorig:LeftArm';
    lArm.position.set(0.2, 1.4, 0);
    const rArm = new Bone();
    rArm.name = 'mixamorig:RightArm';
    rArm.position.set(-0.2, 1.4, 0);
    root.add(lArm, rArm);
    const mesh = new SkinnedMesh(geometry, mat);
    const scene = new Group();
    scene.add(mesh, root);
    scene.updateMatrixWorld(true);
    mesh.bind(new Skeleton([root, lArm, rArm]));

    // Standalone spike filter catches the 1 stretched triangle without losing valid geometry.
    const cloneGeo = geometry.clone();
    expect(filterSpikeTriangles(cloneGeo)).toBe(1);
    expect(cloneGeo.getIndex()?.count).toBe(6);
    cloneGeo.dispose();

    const rig = convertRig(scene, [], {}, { targetHeight: 1.26, dropSpikes: true });
    expect(rig).not.toBeNull();
    if (rig === null) return;
    expect(rig.map).toBe(map);
    expect(rig.geometry.getAttribute('uv')).toBeDefined();
    expect(rig.geometry.getIndex()?.count).toBe(6);
    // Textured meshes without COLOR_0 stay white (1,1,1) instead of dark grey MODEL_TONE.
    expect(numbers(rig.geometry, 'color').slice(0, 3)).toEqual([1, 1, 1]);
    expect(rig.height).toBeCloseTo(1.26, 2);
    // Synthesizes full humanoid clips when embedded glTF clips are empty.
    for (const clipName of ['idle', 'walk', 'run', 'attack', 'cast0', 'cast1', 'cast2', 'die']) {
      expect(rig.clips.has(clipName), `expected synthesized clip ${clipName}`).toBe(true);
    }
    rig.geometry.dispose();
    rig.poses.dispose();
    map.dispose();
  });

  it('converts a static hero skyship, rotating -X bow to +Z and scaling to targetLength', () => {
    const geometry = new BufferGeometry();
    // Hull 4m long along X (-2..+2), 1m tall (0..1), 2m wide along Z (-1..+1).
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-2, 0, -1, 2, 0, 1, 0, 1, 0]), 3),
    );
    geometry.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3),
    );
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0.5, 1]), 2));
    const map = new DataTexture(new Uint8Array([200, 160, 100, 255]), 1, 1);
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ map }));
    const scene = new Group();
    scene.add(mesh);

    const converted = convertSkyship(scene, { yawOffset: Math.PI / 2, targetLength: 9 });
    expect(converted).not.toBeNull();
    if (converted === null) return;
    expect(converted.map).toBe(map);
    expect(converted.geometry.getAttribute('uv')).toBeDefined();
    const box = converted.geometry.boundingBox!;
    expect(box.max.z - box.min.z).toBeCloseTo(9, 4);
    expect((box.max.z + box.min.z) / 2).toBeCloseTo(0, 4);
    expect((box.max.x + box.min.x) / 2).toBeCloseTo(0, 4);
    converted.geometry.dispose();
    map.dispose();
  });
});
