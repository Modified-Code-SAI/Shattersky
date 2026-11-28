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
import type { BufferGeometry } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Rig } from '../entities/rig.ts';
import type { ModelPart } from '../entities/stand-ins.ts';
import type { QualityName } from '../quality.ts';
import { convertRig, convertStructure, type ClipEntry, type PartEntry } from './model-convert.ts';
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

interface UnitEntry extends Lods {
  readonly clips: Readonly<Record<string, ClipEntry>>;
}

/** The model list, as the art pipeline writes it. Every part of it is optional here. */
interface Manifest {
  readonly structures?: Readonly<Record<string, StructureEntry | WallEntry | undefined>>;
  readonly units?: Readonly<Record<string, UnitEntry | undefined>>;
  readonly paragons?: Readonly<Record<string, UnitEntry | undefined>>;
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
  /** Scenery by its name in the list: `tree_0`, `bush_1`, `rock_2`. */
  terrain(name: string): BufferGeometry | null;
  /** The scenery names that start with a word, in order: `terrainNames('tree')`. */
  terrainNames(prefix: string): readonly string[];
  summary(): ModelSummary;
  dispose(): void;
}

class Library implements ModelLibrary {
  readonly structures = new Map<string, LoadedStructure>();
  readonly rigs = new Map<string, Rig>();
  readonly scenery = new Map<string, BufferGeometry>();
  wall: LoadedWall | null = null;

  structure(id: string): LoadedStructure | null {
    return this.structures.get(id) ?? null;
  }

  rig(id: string): Rig | null {
    return this.rigs.get(id) ?? null;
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
    };
  }

  dispose(): void {
    for (const model of this.structures.values()) {
      model.body.dispose();
      for (const part of model.parts) part.geometry.dispose();
    }
    for (const rig of this.rigs.values()) {
      rig.geometry.dispose();
      rig.poses.dispose();
    }
    for (const shape of this.scenery.values()) shape.dispose();
    if (this.wall !== null) {
      this.wall.post.dispose();
      this.wall.arm.dispose();
      this.wall.gate.dispose();
    }
    this.structures.clear();
    this.rigs.clear();
    this.scenery.clear();
    this.wall = null;
  }
}

/** A library with nothing in it: everything is drawn as its stand-in. */
export function emptyModelLibrary(): ModelLibrary {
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
export async function loadModels(options: LoadModelsOptions): Promise<ModelLibrary> {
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

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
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
          const rig = convertRig(model.scene, model.animations, entry.clips);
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
