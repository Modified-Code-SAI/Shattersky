/**
 * Loading the art pipeline's models.
 *
 * `public/models/manifest.json` lists every model and ties it to an id in the
 * game data. This reads that list, fetches one level of detail of each model
 * the renderer draws, and turns it into the same shapes the stand-ins use.
 *
 * Nothing here can stop the game. With no list, the library is empty. A file
 * that will not load is reported in the console and left out. Wherever the
 * library has no model, the renderer draws its stand-in.
 */
import type { AnimationClip, BufferGeometry } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Rig } from '../entities/rig.ts';
import type { ModelPart } from '../entities/stand-ins.ts';
import type { QualityName } from '../quality.ts';
import {
  convertRig,
  convertSkyship,
  convertStructure,
  type ClipEntry,
  type ConvertedSkyship,
  type PartEntry,
  type RigConvertOptions,
} from './model-convert.ts';
import { assetUrl } from './textures.ts';

/** A model's files, most detailed first. */
interface Lods {
  readonly lods: readonly string[];
}

interface StructureEntry extends Lods {
  readonly parts?: Readonly<Record<string, PartEntry>>;
}

interface WallEntry {
  readonly pieces: Readonly<Record<string, Lods | undefined>>;
}

interface UnitEntry extends Lods, RigConvertOptions {
  readonly clips?: Readonly<Record<string, ClipEntry>>;
  /** Optional LOD index at which legacy pre-oriented low-poly fallbacks begin. */
  readonly legacyLodFrom?: number;
}

interface SkyshipEntry extends Lods {
  readonly yawOffset?: number;
  readonly targetLength?: number;
}

/** The model list, as the art pipeline writes it. Every part of it is optional here. */
export interface Manifest {
  readonly structures?: Readonly<Record<string, StructureEntry | WallEntry | undefined>>;
  readonly units?: Readonly<Record<string, UnitEntry | undefined>>;
  readonly paragons?: Readonly<Record<string, UnitEntry | undefined>>;
  readonly lazyParagons?: Readonly<Record<string, UnitEntry | undefined>>;
  readonly bosses?: Readonly<Record<string, UnitEntry | undefined>>;
  readonly skyship?: SkyshipEntry;
  readonly terrain?: Readonly<Record<string, Lods | undefined>>;
}

/** A building as its model file gives it. The renderer adds the rubble. */
export interface LoadedStructure {
  readonly body: BufferGeometry;
  readonly parts: readonly ModelPart[];
}

/** The wall pieces a model set supplies. See `WallPieces` in entities/stand-ins.ts. */
export interface LoadedWall {
  readonly post: BufferGeometry;
  readonly arm: BufferGeometry;
  readonly gate: BufferGeometry;
}

/** The names of everything that loaded, for the technical readout and for tests. */
export interface ModelSummary {
  readonly structures: readonly string[];
  readonly wall: boolean;
  readonly troops: readonly string[];
  readonly scenery: readonly string[];
  readonly bosses?: readonly string[];
}

/**
 * Every model that loaded. It owns its shapes: whoever draws them must not
 * dispose of them, because the next island shown uses them again.
 */
export interface ModelLibrary {
  /** A kind of building, by its id in the game data. Null means: draw the stand-in. */
  structure(id: string): LoadedStructure | null;
  readonly wall: LoadedWall | null;
  /** A kind of troop or Paragon, by its id in the game data. */
  rig(id: string): Rig | null;
  /** A Boss Titan rig, once streamed on demand. Null means: draw the stand-in. */
  boss?(id: string): Rig | null;
  /** The hero raider skyship mesh, once streamed on demand. */
  skyship?(): ConvertedSkyship | null;
  /**
   * Streams a rig listed in `lazyParagons` (or returns an already-loaded rig) on demand.
   * Concurrent calls for the same id share one in-flight request; missing or invalid
   * files resolve safely to `null` so stand-ins remain intact.
   */
  loadRigOnDemand?(id: string): Promise<Rig | null>;
  /**
   * Streams a Boss Titan rig listed in `bosses` on demand. Concurrent calls for the
   * same id share one in-flight request; missing or invalid files resolve safely to
   * `null` so sculpted boss stand-ins remain intact.
   */
  loadBossOnDemand?(id: string): Promise<Rig | null>;
  /** Streams the hero Raider Skyship `.glb` on demand. */
  loadSkyshipOnDemand?(): Promise<ConvertedSkyship | null>;
  /** Scenery by its name in the list: `tree_0`, `bush_1`, `rock_2`. */
  terrain(name: string): BufferGeometry | null;
  /** The scenery names that start with a word, in order: `terrainNames('tree')`. */
  terrainNames(prefix: string): readonly string[];
  summary(): ModelSummary;
  dispose(): void;
}

/** Concrete library returned by `loadModels` and `emptyModelLibrary`, with on-demand streaming. */
export interface StreamingModelLibrary extends ModelLibrary {
  boss(id: string): Rig | null;
  loadRigOnDemand(id: string): Promise<Rig | null>;
  loadBossOnDemand(id: string): Promise<Rig | null>;
}

const LOOPING_CLIPS: ReadonlySet<string> = new Set([
  'idle',
  'walk',
  'run',
  'charge',
  'stunned',
  'airborne',
  'falling',
]);

/** Uses explicit manifest clips when present, or infers them from embedded glTF NLA tracks. */
function clipsFor(
  entry: UnitEntry,
  animations: readonly AnimationClip[],
): Readonly<Record<string, ClipEntry>> {
  if (entry.clips !== undefined && Object.keys(entry.clips).length > 0) return entry.clips;
  const inferred: Record<string, ClipEntry> = {};
  for (const animation of animations) {
    const key = animation.name.trim().toLowerCase().replace(/\s+/g, '_');
    if (key.length === 0 || inferred[key] !== undefined) continue;
    inferred[key] = {
      clip: animation.name,
      loop: LOOPING_CLIPS.has(key),
      durationMs: Math.max(50, Math.round(animation.duration * 1000)),
    };
  }
  return inferred;
}

function rigOptionsFor(entry: UnitEntry, lodLevel: number): RigConvertOptions | undefined {
  if (entry.legacyLodFrom !== undefined && lodLevel >= entry.legacyLodFrom) return undefined;
  if (
    entry.yawOffset === undefined &&
    entry.targetHeight === undefined &&
    entry.maxSpan === undefined &&
    entry.dropSpikes !== true
  ) {
    return undefined;
  }
  return {
    ...(entry.yawOffset === undefined ? {} : { yawOffset: entry.yawOffset }),
    ...(entry.targetHeight === undefined ? {} : { targetHeight: entry.targetHeight }),
    ...(entry.maxSpan === undefined ? {} : { maxSpan: entry.maxSpan }),
    ...(entry.dropSpikes === true ? { dropSpikes: true } : {}),
  };
}

class Library implements StreamingModelLibrary {
  readonly structures = new Map<string, LoadedStructure>();
  readonly rigs = new Map<string, Rig>();
  readonly bosses = new Map<string, Rig>();
  readonly scenery = new Map<string, BufferGeometry>();
  wall: LoadedWall | null = null;
  skyshipModel: ConvertedSkyship | null = null;

  #base = './models/';
  #detail: Detail = DETAIL.high;
  #loader: GLTFLoader | null = null;
  #dracoLoader: DRACOLoader | null = null;
  #lazyParagons: Readonly<Record<string, UnitEntry | undefined>> = {};
  #bossEntries: Readonly<Record<string, UnitEntry | undefined>> = {};
  #skyshipEntry: SkyshipEntry | undefined;
  readonly #pendingRigs = new Map<string, Promise<Rig | null>>();
  readonly #pendingBosses = new Map<string, Promise<Rig | null>>();
  #pendingSkyship: Promise<ConvertedSkyship | null> | null = null;
  readonly #failedRigs = new Set<string>();
  readonly #failedBosses = new Set<string>();
  #failedSkyship = false;
  #disposed = false;

  configureStreaming(
    base: string,
    detail: Detail,
    loader: GLTFLoader,
    dracoLoader: DRACOLoader,
    lazyParagons: Readonly<Record<string, UnitEntry | undefined>> | undefined,
    bosses: Readonly<Record<string, UnitEntry | undefined>> | undefined,
    skyship?: SkyshipEntry,
  ): void {
    this.#base = base;
    this.#detail = detail;
    this.#loader = loader;
    this.#dracoLoader = dracoLoader;
    this.#lazyParagons = lazyParagons ?? {};
    this.#bossEntries = bosses ?? {};
    this.#skyshipEntry = skyship;
  }

  structure(id: string): LoadedStructure | null {
    return this.structures.get(id) ?? null;
  }

  rig(id: string): Rig | null {
    return this.rigs.get(id) ?? null;
  }

  boss(id: string): Rig | null {
    return this.bosses.get(id) ?? null;
  }

  skyship(): ConvertedSkyship | null {
    return this.skyshipModel;
  }

  loadRigOnDemand(id: string): Promise<Rig | null> {
    if (this.#disposed) return Promise.resolve(null);
    const existing = this.rigs.get(id);
    if (existing !== undefined) return Promise.resolve(existing);
    if (this.#failedRigs.has(id)) return Promise.resolve(null);
    const pending = this.#pendingRigs.get(id);
    if (pending !== undefined) return pending;

    const entry = this.#lazyParagons[id];
    if (entry === undefined) {
      if (this.#bossEntries[id] !== undefined) return this.loadBossOnDemand(id);
      return Promise.resolve(null);
    }
    const loader = this.#loader;
    const lodLevel = this.#detail.paragons;
    const file = fileOf(entry, lodLevel);
    if (loader === null || file === null) return Promise.resolve(null);

    const job = (async (): Promise<Rig | null> => {
      try {
        const model = await loader.loadAsync(assetUrl(this.#base + file));
        const rig = convertRig(
          model.scene,
          model.animations,
          clipsFor(entry, model.animations),
          rigOptionsFor(entry, lodLevel),
        );
        if (rig === null) throw new Error('It has no skeleton.');
        if (this.#disposed) {
          rig.geometry.dispose();
          rig.poses.dispose();
          rig.map?.dispose();
          return null;
        }
        this.rigs.set(id, rig);
        return rig;
      } catch (reason) {
        this.#failedRigs.add(id);
        console.warn(`The lazy model ${file} could not be used, so its stand-in is drawn.`, reason);
        return null;
      } finally {
        this.#pendingRigs.delete(id);
      }
    })();
    this.#pendingRigs.set(id, job);
    return job;
  }

  loadBossOnDemand(id: string): Promise<Rig | null> {
    if (this.#disposed) return Promise.resolve(null);
    const existing = this.bosses.get(id);
    if (existing !== undefined) return Promise.resolve(existing);
    if (this.#failedBosses.has(id)) return Promise.resolve(null);
    const pending = this.#pendingBosses.get(id);
    if (pending !== undefined) return pending;

    const entry = this.#bossEntries[id];
    const loader = this.#loader;
    const lodLevel = this.#detail.paragons;
    const file = fileOf(entry, lodLevel);
    if (entry === undefined || loader === null || file === null) return Promise.resolve(null);

    const job = (async (): Promise<Rig | null> => {
      try {
        const model = await loader.loadAsync(assetUrl(this.#base + file));
        const rig = convertRig(
          model.scene,
          model.animations,
          clipsFor(entry, model.animations),
          rigOptionsFor(entry, lodLevel),
        );
        if (rig === null) throw new Error('It has no skeleton.');
        if (this.#disposed) {
          rig.geometry.dispose();
          rig.poses.dispose();
          rig.map?.dispose();
          return null;
        }
        this.bosses.set(id, rig);
        this.rigs.set(id, rig);
        return rig;
      } catch (reason) {
        this.#failedBosses.add(id);
        console.warn(`The boss model ${file} could not be used, so its stand-in is drawn.`, reason);
        return null;
      } finally {
        this.#pendingBosses.delete(id);
      }
    })();
    this.#pendingBosses.set(id, job);
    return job;
  }

  loadSkyshipOnDemand(): Promise<ConvertedSkyship | null> {
    if (this.#disposed) return Promise.resolve(null);
    if (this.skyshipModel !== null) return Promise.resolve(this.skyshipModel);
    if (this.#failedSkyship) return Promise.resolve(null);
    if (this.#pendingSkyship !== null) return this.#pendingSkyship;

    const entry = this.#skyshipEntry;
    const loader = this.#loader;
    const file = fileOf(entry, this.#detail.paragons);
    if (entry === undefined || loader === null || file === null) return Promise.resolve(null);

    const job = (async (): Promise<ConvertedSkyship | null> => {
      try {
        const model = await loader.loadAsync(assetUrl(this.#base + file));
        const converted = convertSkyship(model.scene, {
          ...(entry.yawOffset === undefined ? {} : { yawOffset: entry.yawOffset }),
          ...(entry.targetLength === undefined ? {} : { targetLength: entry.targetLength }),
        });
        if (converted === null) throw new Error('The skyship model has no geometry.');
        if (this.#disposed) {
          converted.geometry.dispose();
          converted.map?.dispose();
          return null;
        }
        this.skyshipModel = converted;
        return converted;
      } catch (reason) {
        this.#failedSkyship = true;
        console.warn(
          `The skyship model ${file} could not be used, so its stand-in is drawn.`,
          reason,
        );
        return null;
      } finally {
        this.#pendingSkyship = null;
      }
    })();
    this.#pendingSkyship = job;
    return job;
  }

  terrain(name: string): BufferGeometry | null {
    return this.scenery.get(name) ?? null;
  }

  terrainNames(prefix: string): readonly string[] {
    return [...this.scenery.keys()].filter((name) => name.startsWith(`${prefix}_`)).sort();
  }

  summary(): ModelSummary {
    return {
      structures: [...this.structures.keys()].sort(),
      wall: this.wall !== null,
      troops: [...this.rigs.keys()].sort(),
      scenery: [...this.scenery.keys()].sort(),
      bosses: [...this.bosses.keys()].sort(),
    };
  }

  dispose(): void {
    this.#disposed = true;
    for (const model of this.structures.values()) {
      model.body.dispose();
      for (const part of model.parts) part.geometry.dispose();
    }
    const disposedRigs = new Set<Rig>();
    for (const rig of [...this.rigs.values(), ...this.bosses.values()]) {
      if (disposedRigs.has(rig)) continue;
      disposedRigs.add(rig);
      rig.geometry.dispose();
      rig.poses.dispose();
      rig.map?.dispose();
    }
    if (this.skyshipModel !== null) {
      this.skyshipModel.geometry.dispose();
      this.skyshipModel.map?.dispose();
      this.skyshipModel = null;
    }
    for (const shape of this.scenery.values()) shape.dispose();
    if (this.wall !== null) {
      this.wall.post.dispose();
      this.wall.arm.dispose();
      this.wall.gate.dispose();
    }
    this.#dracoLoader?.dispose();
    this.#dracoLoader = null;
    this.#loader = null;
    this.structures.clear();
    this.rigs.clear();
    this.bosses.clear();
    this.scenery.clear();
    this.#pendingRigs.clear();
    this.#pendingBosses.clear();
    this.#pendingSkyship = null;
    this.#failedRigs.clear();
    this.#failedBosses.clear();
    this.#failedSkyship = false;
    this.wall = null;
  }
}

/** A library with nothing in it: everything is drawn as its stand-in. */
export function emptyModelLibrary(): StreamingModelLibrary {
  return new Library();
}

/** Which level of detail each preset draws: 0 is the finest. */
export interface Detail {
  /** A stronghold has a few dozen buildings, and they are what a player looks at most. */
  readonly structures: number;
  /** A stronghold can have hundreds of wall tiles, each a post and its spans. */
  readonly walls: number;
  /**
   * Troops are drawn by the hundred. A troop's finest model has four times
   * the triangles of its lightest, and its colours are carried by its points,
   * so the lightest also has a quarter of the painted detail.
   */
  readonly units: number;
  /** There are only ever a few Paragons, and they are looked at closely. */
  readonly paragons: number;
  /**
   * A wood is some forty trees, each drawn three times over (the picture, its
   * depth and the sun's shadow). The lightest level shows its flat faces when
   * the camera comes close.
   */
  readonly scenery: number;
}

/**
 * Ultra draws the finest of everything. High, where most machines with a
 * graphics card are, draws the finest buildings, Paragons and trees and the
 * middle level of what there are hundreds of. Low is for a machine with no
 * graphics card, and draws the lightest of everything.
 *
 * The models are loaded for the preset the game starts on. When the preset
 * later moves, the stage fetches the new preset's models in the background
 * and puts them in as the next island is shown.
 */
export const DETAIL: Readonly<Record<QualityName, Detail>> = {
  ultra: { structures: 0, walls: 0, units: 0, paragons: 0, scenery: 0 },
  high: { structures: 0, walls: 1, units: 1, paragons: 0, scenery: 0 },
  medium: { structures: 1, walls: 2, units: 2, paragons: 1, scenery: 1 },
  low: { structures: 2, walls: 2, units: 2, paragons: 2, scenery: 2 },
};

/** Whether two presets draw every model at the same level of detail, so need no new models. */
export function sameDetail(a: QualityName, b: QualityName): boolean {
  const one = DETAIL[a];
  const other = DETAIL[b];
  return (
    one.structures === other.structures &&
    one.walls === other.walls &&
    one.units === other.units &&
    one.paragons === other.paragons &&
    one.scenery === other.scenery
  );
}

/** The scenery the renderer plants. The list holds more, such as whole islands, that it does not use. */
const SCENERY = /^(tree|bush|rock|mound)_\d+$/;

function fileOf(entry: Lods | undefined, level: number): string | null {
  const files = entry?.lods;
  if (files === undefined || files.length === 0) return null;
  return files[Math.min(level, files.length - 1)] ?? null;
}

function isWall(entry: StructureEntry | WallEntry): entry is WallEntry {
  return (entry as WallEntry).pieces !== undefined;
}

export interface LoadModelsOptions {
  readonly quality: QualityName;
  /** The folder the list and the models are in. */
  readonly base?: string;
}

/** Loads the models the list names, at the detail the quality calls for. Never throws. */
export async function loadModels(options: LoadModelsOptions): Promise<StreamingModelLibrary> {
  const base = options.base ?? './models/';
  const detail = DETAIL[options.quality];
  const library = new Library();

  let manifest: Manifest;
  try {
    const response = await fetch(assetUrl(`${base}manifest.json`));
    // No list means no models have been delivered yet, which is not a fault.
    // A development server answers a missing file with the game's own page.
    const kind = response.headers.get('content-type') ?? '';
    if (!response.ok || !kind.includes('json')) return library;
    manifest = (await response.json()) as Manifest;
  } catch (reason) {
    console.warn('The model list could not be read, so stand-ins are drawn.', reason);
    return library;
  }

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(assetUrl('draco/'));
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.setDRACOLoader(dracoLoader);
  library.configureStreaming(
    base,
    detail,
    loader,
    dracoLoader,
    manifest.lazyParagons,
    manifest.bosses,
    manifest.skyship,
  );

  /** Loads one file and hands it to `use`. A failure leaves that model as its stand-in. */
  const load = async (file: string | null, use: (model: GLTF) => void): Promise<void> => {
    if (file === null) return;
    try {
      use(await loader.loadAsync(assetUrl(base + file)));
    } catch (reason) {
      console.warn(`The model ${file} could not be used, so its stand-in is drawn.`, reason);
    }
  };

  const jobs: Promise<void>[] = [];
  const wall: Partial<Record<keyof LoadedWall, BufferGeometry>> = {};
  for (const [id, entry] of Object.entries(manifest.structures ?? {})) {
    if (entry === undefined) continue;
    if (isWall(entry)) {
      for (const piece of ['post', 'arm', 'gate'] as const) {
        jobs.push(
          load(fileOf(entry.pieces[piece], detail.walls), (model) => {
            wall[piece] = convertStructure(model.scene).body;
          }),
        );
      }
      continue;
    }
    jobs.push(
      load(fileOf(entry, detail.structures), (model) => {
        library.structures.set(id, convertStructure(model.scene, entry.parts));
      }),
    );
  }
  const troops = (
    entries: Readonly<Record<string, UnitEntry | undefined>> | undefined,
    level: number,
  ): void => {
    for (const [id, entry] of Object.entries(entries ?? {})) {
      if (entry === undefined) continue;
      jobs.push(
        load(fileOf(entry, level), (model) => {
          const rig = convertRig(
            model.scene,
            model.animations,
            clipsFor(entry, model.animations),
            rigOptionsFor(entry, level),
          );
          if (rig === null) throw new Error('It has no skeleton.');
          library.rigs.set(id, rig);
        }),
      );
    }
  };
  troops(manifest.units, detail.units);
  troops(manifest.paragons, detail.paragons);
  for (const [name, entry] of Object.entries(manifest.terrain ?? {})) {
    if (!SCENERY.test(name)) continue;
    jobs.push(
      load(fileOf(entry, detail.scenery), (model) => {
        library.scenery.set(name, convertStructure(model.scene).body);
      }),
    );
  }
  await Promise.all(jobs);

  // A wall needs all three of its pieces to be drawn from models.
  if (wall.post !== undefined && wall.arm !== undefined && wall.gate !== undefined) {
    library.wall = { post: wall.post, arm: wall.arm, gate: wall.gate };
  } else {
    for (const piece of Object.values(wall)) piece.dispose();
  }
  return library;
}
