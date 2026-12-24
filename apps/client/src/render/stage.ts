/**
 * The stage: the one object the rest of the game talks to when it wants
 * something drawn.
 *
 * It owns the graphics, the scene and everything in it. The game hands it the
 * simulation's world each frame and moves the camera. The stage does the rest:
 * light, sky, terrain, the things standing on the island, effects, and the
 * finishing of the picture.
 */
import type { DataIndex } from '@shattersky/data';
import type { IslandView, SimEvent, WorldView } from '@shattersky/protocol';
import { cameraPosition, fog, length, positionWorld } from 'three/tsl';
import {
  Color,
  PerspectiveCamera,
  Plane,
  Quaternion,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  type MeshStandardNodeMaterial,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  createBillowTexture,
  createNoiseTexture,
  disposeMaterialLayers,
  loadMaterialLayers,
  type MaterialLayers,
} from './assets/textures.ts';
import { loadModels, sameDetail, type ModelLibrary, type ModelSummary } from './assets/models.ts';
import { toFloat } from './coords.ts';
import { BossTitanLayer } from './entities/boss-rig.ts';
import { Crowd } from './entities/crowd.ts';
import { Flight } from './entities/flight.ts';
import { Skyship } from './entities/skyship.ts';
import { StructureLayer } from './entities/structures.ts';
import { Aegis } from './fx/aegis.ts';
import { Arcs } from './fx/arcs.ts';
import { EffectDirector } from './fx/director.ts';
import {
  focusShare,
  mendReaches,
  powerFacts,
  pulseReaches,
  trapReaches,
  type PowerFacts,
} from './fx/powers.ts';
import { RefractionWaves } from './fx/refraction.ts';
import { feltFrom, Shake, type Turn } from './fx/shake.ts';
import { Debris } from './fx/debris.ts';
import { Marks } from './marks/marks.ts';
import { Particles } from './fx/particles.ts';
import { ScorchMarks } from './fx/scorch.ts';
import { GroundTelegraphs } from './fx/telegraphs.ts';
import { WeatherSystem } from './fx/weather.ts';
import { SkyWildlife } from './fx/wildlife.ts';
import { createGpu, restartGpu, type BackendName } from './gpu.ts';
import { LAYER_FINE } from './layers.ts';
import { clothColour, SurfaceLibrary, TEAM_COLOURS } from './materials/surface.ts';
import { CombatLights } from './light/combat-lights.ts';
import { LightPools } from './light/light-pools.ts';
import { StarheartHalo } from './light/starheart-halo.ts';
import { SunRig } from './light/sun.ts';
import { UnitGrounding } from './light/unit-grounding.ts';
import { BIOMES, biomeOf, type BiomeId } from './biomes.ts';
import { HIGHMEADOW, LightState, sampleLight, type Look } from './look.ts';
import { PostPipeline } from './post/pipeline.ts';
import { SHARPNESS, STANDARD_SHARPNESS, type SharpnessName } from './post/sharpness.ts';
import {
  QUALITY,
  QualityGovernor,
  clampAdaptiveRenderScale,
  settingsFor,
  startingQuality,
  type MachineHints,
  type QualityName,
  type QualitySettings,
} from './quality.ts';
import { Atmosphere, relieveLight } from './sky/atmosphere.ts';
import { applyBossAtmosphere, bossAtmosphereOf } from './sky/boss-atmosphere.ts';
import { planBackdrop } from './sky/backdrop-plan.ts';
import { FAR_DETAIL } from './sky/backdrop-shape.ts';
import { Backdrop, createFarMaterial } from './sky/backdrop.ts';
import { CloudSea } from './sky/cloud-sea.ts';
import { Sky } from './sky/sky.ts';
import { Sunbeams } from './sky/sunbeams.ts';
import { applyBrookBiome, Brook, createBrookMaterial } from './terrain/brook.ts';
import { NoiseField } from './terrain/cover.ts';
import { Grass } from './terrain/grass.ts';
import {
  ISLAND_DEPTH,
  ISLAND_DETAIL,
  SHOULDER_REACH,
  type IslandShape,
} from './terrain/island-shape.ts';
import { createRockMaterial, Island, type IslandTextures } from './terrain/island.ts';
import {
  CitadelBanners,
  applyBannerBiome,
  createBannerClothMaterial,
  setBannerReducedMotion,
} from './terrain/citadel-banners.ts';
import { BiomeLandmarks } from './terrain/landmarks.ts';
import { applyBiomePalette } from './terrain/palette.ts';
import {
  SkyShards,
  createSkyShardMaterial,
  setSkyShardReducedMotion,
} from './terrain/sky-shards.ts';
import { IslandTopologyLayer } from './terrain/topologies.ts';
import { TrophyMonuments } from './terrain/trophy-monuments.ts';
import { scatterShoulders } from './terrain/woods-shape.ts';
import { createFoliageMaterial, Woods } from './terrain/woods.ts';

export interface StageOptions {
  readonly canvas: HTMLCanvasElement;
  readonly data: DataIndex;
  /** Use WebGL 2 even when WebGPU is there. For testing the fallback. */
  readonly forceWebGL?: boolean;
  /**
   * Try WebGPU even in a browser where the game does not trust it yet (see
   * gpu.ts). For testing such a browser.
   */
  readonly anyWebGPU?: boolean;
  /** A fixed preset, or `auto` to pick one and adjust it to the machine. */
  readonly quality?: QualityName | 'auto';
  readonly look?: Look;
  /**
   * How much the camera shudders at heavy moments, from 0 (never) to 1. Left
   * out, it is 1, or 0 for a player whose system asks for less motion.
   */
  readonly shake?: number;
  /**
   * How clearly small things read, from `soft` to `sharp`. Left out, it is
   * the game's standard. See post/sharpness.ts.
   */
  readonly sharpness?: SharpnessName;
  /** Comfort fog/darkness relief in `[0, 1]` (default `0`). */
  readonly fogRelief?: number;
  /** Comfort Reduced Motion & Flash Relief flag (defaults to OS preference). */
  readonly reducedMotion?: boolean;
}

/** What the last frame cost. For the settings menu and the debug panel. */
export interface StageStats {
  /** Milliseconds from one frame to the next, smoothed over about half a second. */
  frameMs: number;
  /** Milliseconds of the stage's own work on the processor in the last frame. */
  workMs: number;
  /** Separate drawing commands sent to the graphics card in the last frame. */
  drawCalls: number;
  triangles: number;
  /** The preset in use. */
  quality: QualityName;
  /** True when the stage is choosing the preset itself. */
  auto: boolean;
  /** Effective adaptive 3D render scale (`0.65..1.0` on GPU; HTML UI stays native DPI). */
  renderScale?: number;
}

/** Something under the pointer that a player can choose. */
export interface Picked {
  readonly kind: 'structure' | 'unit';
  readonly id: number;
}

export interface GroundPoint {
  /** Tiles east, in the simulation's own measure. */
  readonly x: number;
  /** Tiles north. */
  readonly z: number;
}

/** The size each scanned surface is loaded at. They only add a blurred grain, so small is enough. */
const TEXTURE_SIZE = 512;
/** Where the game aimed the camera, kept while a shudder turns it for one picture. */
const _aim = new Quaternion();
const _size = new Vector2();

/** True if the player's system asks pages to move less. */
function asksForLessMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * What became of the graphics card: `lost` when it stops answering and the
 * picture stands still, `restored` when the picture is back, and `gone` when
 * it could not be brought back and only loading the page again will help.
 */
export type DeviceState = 'lost' | 'restored' | 'gone';

/**
 * How long to wait before each try at starting the graphics again, in
 * thousandths of a second. A card that was reset by its driver is usually
 * back within a second or two.
 */
const RECOVERY_WAITS = [0, 400, 1000, 2000, 4000, 8000] as const;

/** One island's ground: what does not change while a match is played on it. */
interface Ground {
  readonly shape: IslandShape;
  readonly island: Island;
  readonly grass: Grass;
  /** Planted again when models for another preset are put in. */
  woods: Woods;
  readonly brook: Brook;
  /** Bespoke scenic biome landmarks on the outer shoulders. */
  readonly landmarks: BiomeLandmarks;
  /** Wind-swept cardinal pilgrimage heraldic standards on the outer verge. */
  readonly banners: CitadelBanners;
  /** Floating rocky sky-shards with glowing levitation crystals orbiting past the cliff rim. */
  readonly shards: SkyShards;
  /** Conquered Act Boss 3D trophy monuments on the Home Citadel & Menu Diorama. */
  readonly trophies: TrophyMonuments;
  /** The far view laid out round this island. Null when the preset draws none. */
  backdrop: Backdrop | null;
  /** The preset the grass was last planted for, and how finely the far view was last cut. */
  planted: QualityName;
  farView: QualitySettings['farView'];
}

/** A match has at most four islands. */
const GROUNDS_KEPT = 4;

/** An island's shape as the terrain is built from it. */
function shapeOf(island: IslandView): IslandShape {
  return {
    centreX: toFloat(island.centre.x),
    centreZ: toFloat(island.centre.y),
    buildRadius: toFloat(island.buildRadius),
    rimRadius: toFloat(island.rimRadius),
    // Each seat's island gets its own coastline, the same on every machine.
    seed: 1009 + island.id * 7919,
  };
}

/** Two islands with the same key have the same ground. */
function keyOf(shape: IslandShape): string {
  return [shape.centreX, shape.centreZ, shape.buildRadius, shape.rimRadius, shape.seed].join();
}

function disposeGround(ground: Ground): void {
  ground.island.group.removeFromParent();
  ground.island.dispose();
  ground.grass.group.removeFromParent();
  ground.grass.dispose();
  ground.woods.dispose();
  ground.brook.dispose();
  ground.landmarks.dispose();
  ground.banners.dispose();
  ground.shards.dispose();
  ground.trophies.dispose();
  ground.backdrop?.dispose();
}

export class Stage {
  #backend: BackendName;
  /**
   * True when the picture is worked out on the processor, with no graphics
   * card. It is slow and, left to choose for itself, much plainer: a page can
   * say so, and say how to turn the graphics card on.
   */
  readonly software: boolean;
  /**
   * What is doing the drawing, as the browser names it: the graphics card's
   * maker and model, as far as the browser tells. Empty when it tells nothing.
   */
  readonly card: string;
  readonly scene = new Scene();
  /** The game moves this. The stage only sets its shape to match the canvas. */
  readonly camera = new PerspectiveCamera(38, 16 / 9, 0.5, 2400);
  readonly stats: StageStats;
  /**
   * The time of day, from 0 (morning, as the match begins) to 1 (dusk, as it
   * ends). The game sets this from the match clock.
   */
  dayTime = 0.3;

  #renderer: WebGPURenderer;
  readonly #data: DataIndex;
  /** What each power's show needs to know, read once from the game data. */
  readonly #powers: ReadonlyMap<string, PowerFacts>;
  /** How far each mending unit's mend reaches, by the unit's type. */
  readonly #mends: ReadonlyMap<string, number>;
  /** How far each pulsing structure's wave reaches, by the structure's type. */
  readonly #pulses: ReadonlyMap<string, number>;
  readonly #traps: ReadonlyMap<string, number>;
  /** The world as last brought in line, for effects that ask after a structure's state. */
  #latest: WorldView | null = null;
  #biome: BiomeId = 'highmeadow';
  #look: Look;
  readonly #weather = new WeatherSystem();
  readonly #atmosphere = new Atmosphere();
  readonly #light = new LightState();
  #bossDrama = 0;
  #bossVulnerable = 0;
  readonly #bossTint = new Color(0x244c38);
  readonly #bossTintTarget = new Color(0x244c38);
  readonly #sky: Sky;
  readonly #cloudSea: CloudSea;
  readonly #sunbeams: Sunbeams;
  readonly #wildlife: SkyWildlife;
  readonly #billow = createBillowTexture();
  readonly #sun: SunRig;
  readonly #combatLights: CombatLights;
  readonly #lightPools: LightPools;
  readonly #starheartHalo: StarheartHalo;
  readonly #unitGrounding: UnitGrounding;
  readonly #post: PostPipeline;
  readonly #textures: IslandTextures;
  readonly #surfaces: MaterialLayers;
  #models: ModelLibrary;
  /** The preset the models drawn were loaded for. */
  #modelsFor: QualityName;
  /** Models for a preset chosen since, loaded and waiting for the next island to be shown. */
  #nextModels: { readonly quality: QualityName; readonly library: ModelLibrary } | null = null;
  /** The preset whose models are being fetched, if any. */
  #fetchingFor: QualityName | null = null;
  readonly #governor = new QualityGovernor();
  readonly #raycaster = new Raycaster();
  readonly #ground = new Plane(new Vector3(0, 1, 0), 0);
  readonly #pointer = new Vector2();
  readonly #hit = new Vector3();
  readonly #observer: ResizeObserver;
  readonly #onViewportChange: () => void;
  readonly #rockMaterial: MeshStandardNodeMaterial;
  readonly #foliageMaterial: MeshStandardNodeMaterial;
  readonly #brookMaterial: MeshStandardNodeMaterial;
  readonly #bannerClothMaterial: MeshStandardNodeMaterial;
  readonly #skyShardMaterial: MeshStandardNodeMaterial;
  readonly #farMaterial: MeshStandardNodeMaterial;

  #quality: QualitySettings;
  #pendingQuality: QualityName | null = null;
  #fxLoad = 1;
  #viewedIsland: number | null = null;
  readonly #hints: MachineHints;
  /**
   * The ground of every island shown lately, by its shape. A player turns
   * between their own island and the one they raid many times a match, and
   * building an island's ground takes a few tenths of a second, so each is
   * built once and kept.
   */
  readonly #grounds = new Map<string, Ground>();
  /** The ground on screen. Its parts are also held below, each on its own. */
  #terrain: Ground | null = null;
  #island: Island | null = null;
  #grass: Grass | null = null;
  #brook: Brook | null = null;
  #landmarks: BiomeLandmarks | null = null;
  #islandArea: {
    readonly centreX: number;
    readonly centreZ: number;
    readonly rimRadius: number;
  } | null = null;
  /** How finely the far view on screen is cut. */
  #farView: QualitySettings['farView'] = 'none';
  #structures: StructureLayer | null = null;
  #crowd: Crowd | null = null;
  #bosses: BossTitanLayer | null = null;
  #topology: IslandTopologyLayer | null = null;
  #trophies: TrophyMonuments | null = null;
  #conqueredBosses: readonly string[] = [];
  #showTrophies = false;
  readonly #paragonSkinTints = new Map<
    string,
    { readonly owner: number; readonly type: string; readonly hex: number }
  >();
  #flight: Flight | null = null;
  #director: EffectDirector | null = null;
  /** The camera's shudder at heavy moments, and how far it turns the camera this frame. */
  readonly #shake = new Shake();
  readonly #turn: Turn = { pitch: 0, yaw: 0, roll: 0, fov: 0 };
  #shaken = false;
  #requestedShake = 1;
  #fogRelief = 0;
  #reducedMotion = false;
  /** Render-only signed FOV pulse offset (degrees), restored immediately after each render. */
  #fovOffset = 0;
  #fovPulse: {
    readonly startOffset: number;
    readonly peakDelta: number;
    readonly attack: number;
    readonly release: number;
    age: number;
  } | null = null;
  /** Cached canvas rect so pointer raycasting avoids forced layout reflows each frame. */
  #canvasBox: { left: number; top: number; width: number; height: number } | null = null;
  readonly #library: SurfaceLibrary;
  readonly #particles: Particles;
  /** Lightning and beams: the strokes of light of the defenses that chain. */
  readonly #arcs = new Arcs();
  /** Refractive shockwave rings, energy domes, and beacons for Shattersky 2.0 events. */
  readonly #refraction = new RefractionWaves();
  /** Lingering ground craters and scorch marks left by heavy blasts and collapsing structures. */
  readonly #scorch: ScorchMarks;
  /** Colorblind-safe instanced ground warning telegraphs for incoming heavy impacts. */
  readonly #telegraphs: GroundTelegraphs;
  readonly #debris: Debris;
  /** The dome of light over a stronghold that cannot be raided. */
  readonly #aegis: Aegis;
  /**
   * The marks the controls draw on the world: where a squad lands, the
   * building in hand, what a defense reaches. The game shows them each frame
   * with `marks.show`, before `frame`.
   */
  readonly marks = new Marks();
  /** How strongly the grid and the landing ring's glow were asked for by `setGrid` and `setRingGlow`. */
  #gridAsked = 0;
  #ringAsked = 0;
  /** The raider's ship that waits off an island while it is raided. */
  readonly #skyship: Skyship;
  /** The structure layer's list of what stands, as last passed to the rubble. */
  #standingSeen = -1;
  /** The structure layer's footprints (including traps), as last passed to the grass. */
  #footprintSeen = -1;
  /** The seat whose eyes the picture is seen through. It decides which hidden things show. */
  #viewer = 0;
  #sharpness: SharpnessName;
  #time = 0;
  #lastScaleAppliedAt = -1;
  #lastFrameAt: number | null = null;
  #bakedAt = -1;
  #bakedDayTime = -1;
  #disposed = false;
  /**
   * False until the effects that are hidden most of the time have been drawn
   * once, unseen, so that the first lightning, shot or shield of a match does
   * not wait for the graphics card to get its programs ready.
   */
  #primed = false;
  /** True from the moment the graphics card stops answering until the picture is back. */
  #lost = false;
  /**
   * Told when the graphics card stops answering, and what became of it. The
   * stage starts the graphics again by itself: a page only needs this to say
   * so while the picture stands still, or to ask for a reload when it is `gone`.
   */
  onDevice: ((state: DeviceState) => void) | null = null;
  /**
   * Called on the frame a Stormpeak lightning flash lights up the sky, so
   * audio can trigger a synced distant thunder rumble.
   */
  onStormFlash?: () => void;
  /** The shape of the island whose ground is built, so the same one is not built twice. */
  #shapeKey = '';

  constructor(
    renderer: WebGPURenderer,
    backend: BackendName,
    options: StageOptions,
    quality: QualityName,
    auto: boolean,
    hints: MachineHints,
    card: string,
    textures: IslandTextures,
    surfaces: MaterialLayers,
    models: ModelLibrary,
  ) {
    this.#renderer = renderer;
    this.#backend = backend;
    this.#data = options.data;
    this.#powers = powerFacts(options.data.data);
    this.#mends = mendReaches(options.data.data);
    this.#pulses = pulseReaches(options.data.data);
    this.#traps = trapReaches(options.data.data);
    this.#look = options.look ?? HIGHMEADOW;
    applyBiomePalette(BIOMES.highmeadow.terrain);
    applyBrookBiome('highmeadow');
    applyBannerBiome('highmeadow');
    this.#hints = hints;
    this.software = hints.software;
    this.#quality = settingsFor(quality, auto, hints);
    this.#weather.setScale(hints.software ? 0.35 : quality === 'low' ? 0.5 : 1);
    this.#textures = textures;
    this.#surfaces = surfaces;
    this.#models = models;
    this.#modelsFor = quality;
    this.#library = new SurfaceLibrary(surfaces, this.#atmosphere, textures.noise, hints.software);
    this.#rockMaterial = createRockMaterial(textures, this.#atmosphere, hints.software);
    this.#foliageMaterial = createFoliageMaterial(textures.noise, this.#billow, this.#atmosphere);
    this.#brookMaterial = createBrookMaterial(textures.noise, this.#atmosphere);
    this.#bannerClothMaterial = createBannerClothMaterial(this.#atmosphere);
    this.#skyShardMaterial = createSkyShardMaterial(this.#atmosphere);
    this.#farMaterial = createFarMaterial(textures.noise, this.#atmosphere);
    this.stats = {
      frameMs: 16.7,
      workMs: 0,
      drawCalls: 0,
      triangles: 0,
      quality,
      auto,
      renderScale: this.#quality.renderScale,
    };
    this.#reducedMotion = options.reducedMotion ?? asksForLessMotion();
    setBannerReducedMotion(this.#reducedMotion);
    setSkyShardReducedMotion(this.#reducedMotion);
    this.#requestedShake = options.shake ?? (this.#reducedMotion ? 0 : 1);
    this.#shake.strength = this.#reducedMotion ? 0 : this.#requestedShake;
    this.#fogRelief =
      options.fogRelief !== undefined && Number.isFinite(options.fogRelief)
        ? Math.min(1, Math.max(0, options.fogRelief))
        : 0;
    this.#atmosphere.setFogRelief(this.#fogRelief);
    this.#sharpness = options.sharpness ?? STANDARD_SHARPNESS;
    this.card = card;

    const allowAtmosphereFx = this.#quality.name !== 'low' && !this.software;
    this.#sky = new Sky(renderer, this.#atmosphere, textures.noise);
    this.scene.add(this.#sky.dome);
    this.#cloudSea = new CloudSea(this.#atmosphere, textures.noise, this.#billow, this.#quality);
    this.scene.add(this.#cloudSea.mesh);
    this.#sunbeams = new Sunbeams(this.#atmosphere);
    this.#sunbeams.setEnabled(allowAtmosphereFx);
    this.scene.add(this.#sunbeams.mesh);
    this.#wildlife = new SkyWildlife(this.#atmosphere);
    this.#wildlife.setEnabled(allowAtmosphereFx && !this.#reducedMotion);
    this.scene.add(this.#wildlife.group);
    this.#sun = new SunRig(this.scene, this.#quality);
    this.#combatLights = new CombatLights(this.scene, this.#quality.name);
    this.#lightPools = new LightPools(this.#atmosphere);
    this.scene.add(this.#lightPools.mesh);
    this.#starheartHalo = new StarheartHalo();
    this.scene.add(this.#starheartHalo.mesh);
    this.#unitGrounding = new UnitGrounding();
    this.scene.add(this.#unitGrounding.shadowMesh, this.#unitGrounding.auraMesh);
    this.#particles = new Particles(this.#atmosphere, textures.noise, this.#quality);
    this.scene.add(this.#particles.group);
    this.scene.add(this.#arcs.group);
    this.#refraction.setEnabled(!this.software);
    this.#refraction.setReducedMotion(this.#reducedMotion);
    this.scene.add(this.#refraction.group);
    this.#scorch = new ScorchMarks(textures.noise);
    this.scene.add(this.#scorch.mesh);
    this.#telegraphs = new GroundTelegraphs();
    this.#telegraphs.setEnabled(!this.software);
    this.scene.add(this.#telegraphs.mesh);
    this.#debris = new Debris(this.#library, this.#quality.maxDebris);
    this.scene.add(this.#debris.group);
    this.#aegis = new Aegis(textures.noise);
    this.scene.add(this.#aegis.mesh);
    this.scene.add(this.marks.group);
    this.#skyship = new Skyship(this.#library, this.#particles, this.#models);
    this.scene.add(this.#skyship.group);

    // Distance fades everything toward the colour of the sky behind it.
    const toSurface = positionWorld.sub(cameraPosition);
    this.scene.fogNode = fog(
      this.#atmosphere.hazeColour(toSurface),
      this.#atmosphere.hazeAmount(length(toSurface), positionWorld.y),
    );

    this.camera.layers.enable(LAYER_FINE);
    this.camera.position.set(22 + 34, 30, 22 + 44);
    this.camera.lookAt(22, 1, 22);

    this.#post = new PostPipeline(
      renderer,
      this.scene,
      this.camera,
      this.#quality,
      this.#look.grade,
      SHARPNESS[this.#sharpness],
    );

    this.#onViewportChange = () => {
      this.#canvasBox = null;
    };
    window.addEventListener('scroll', this.#onViewportChange, { passive: true });
    window.addEventListener('resize', this.#onViewportChange, { passive: true });
    this.#observer = new ResizeObserver(() => this.resize());
    this.#observer.observe(renderer.domElement);
    this.resize();
    this.#watchDevice(renderer);
  }

  /** The graphics backend currently drawing the scene (`WebGPU` or `WebGL 2`). */
  get backend(): BackendName {
    return this.#backend;
  }

  /** Which of the art pipeline's models are being drawn. Anything not named here is a stand-in. */
  get models(): ModelSummary {
    return this.#models.summary();
  }

  /**
   * The preset whose models are drawn. After a change of preset it catches
   * up when the next island is shown: see `#followModels`.
   */
  get modelQuality(): QualityName {
    return this.#modelsFor;
  }

  /** The canvas being drawn on. It can differ from the one given, if WebGPU would not start on that one. */
  get canvas(): HTMLCanvasElement {
    return this.#renderer.domElement;
  }

  /**
   * True while the graphics card is not answering. Nothing is drawn then, and
   * the match goes on unseen. The stage is bringing the picture back.
   */
  get lost(): boolean {
    return this.#lost;
  }

  /** The active sky-island biome (Highmeadow, Suncrest, Frostspire, or Stormpeak). */
  get biome(): BiomeId {
    return this.#biome;
  }

  /** Switches terrain, cliff, foliage, brook, sky, lighting, and weather to `biome`. */
  setBiome(biome: BiomeId): void {
    const profile = biomeOf(biome);
    if (this.#biome === profile.id) return;
    this.#biome = profile.id;
    this.#look = profile.look;
    applyBiomePalette(profile.terrain);
    applyBrookBiome(profile.id);
    applyBannerBiome(profile.id);
    for (const ground of this.#grounds.values()) {
      ground.brook.setBiome(profile.id);
      ground.landmarks.setBiome(profile.id);
    }
    this.#wildlife.setBiome(profile.id);
    this.#sky.setBiomePhenomena(profile.id);
    this.#cloudSea.setBiomePhenomena(profile.id);
    this.#sunbeams.setBiome(profile.id);
    this.#post.setGrade(profile.look.grade);
    this.#weather.setBiome(profile.weather);
    // Re-photograph sky environment lighting on the next frame for the new sky palette.
    this.#bakedAt = -1;
  }

  /** Applies an equipped Mastery 3D Crest Skin tint to a Paragon on the battlefield. */
  setParagonSkinTint(owner: number, paragonType: string, hex: number | null): void {
    const key = `${owner}:${paragonType}`;
    if (hex === null) this.#paragonSkinTints.delete(key);
    else this.#paragonSkinTints.set(key, { owner, type: paragonType, hex });
    this.#crowd?.setSkinTint(owner, paragonType, hex);
  }

  /** Updates conquered Act Boss Trophy Monuments displayed on the Home Citadel & Menu Diorama. */
  setConqueredBosses(bossIds: readonly string[], visible = true): void {
    this.#conqueredBosses = [...bossIds];
    this.#showTrophies = visible;
    if (this.#trophies !== null) {
      this.#trophies.setConqueredBosses(visible ? this.#conqueredBosses : []);
    }
  }

  /**
   * Chooses which island is on screen and builds its terrain. Everything
   * drawn so far is dropped, so it is safe to call again for a new match.
   */
  showIsland(island: IslandView): void {
    this.#viewedIsland = island.id;
    if (this.#pendingQuality !== null) {
      const pending = this.#pendingQuality;
      this.#pendingQuality = null;
      if (this.stats.auto && pending !== this.#quality.name) this.#applyQuality(pending);
    }
    // The shots of this island are drawn with a new layer: it is readied unseen too.
    this.#primed = false;
    this.#structures?.dispose();
    this.#crowd?.dispose();
    this.#bosses?.dispose();
    this.#topology?.dispose();
    this.#flight?.dispose();
    this.#particles.clear();
    // The likenesses of buildings in hand take their shapes from the new island's buildings.
    this.marks.shapes = (type) => this.#structures?.ghostShape(type) ?? null;
    this.#arcs.clear();
    this.#refraction.clear();
    this.#scorch.clear();
    this.#telegraphs.clear();
    this.#director?.clear();
    this.#combatLights.clear();
    this.#lightPools.clear();
    this.#unitGrounding.clear();
    if (this.#nextModels !== null) this.#swapModels(this.#nextModels);

    const shape = shapeOf(island);
    const shapeKey = keyOf(shape);
    const { centreX, centreZ, rimRadius } = shape;
    // A new match on the same island keeps its ground: only what stands on it goes.
    const sameGround = this.#island !== null && shapeKey === this.#shapeKey;
    this.#shapeKey = shapeKey;
    if (!sameGround) {
      this.#putAwayGround();
      let ground = this.#grounds.get(shapeKey);
      if (ground === undefined) {
        ground = this.#buildGround(shape);
      } else {
        // An island seen before in this match: its ground was kept, and comes
        // back as a newly built one would, with no grid and no ring lit.
        this.#grounds.delete(shapeKey);
        ground.island.gridOpacity.value = 0;
        ground.island.ringGlow.value = 0;
        if (ground.planted !== this.#quality.name) {
          ground.grass.setQuality(this.#textures.noiseField, this.#quality);
          ground.planted = this.#quality.name;
        }
      }
      // The one shown last is kept longest.
      this.#grounds.set(shapeKey, ground);
      ground.landmarks.setBiome(this.#biome);
      ground.trophies.setConqueredBosses(this.#showTrophies ? this.#conqueredBosses : []);
      this.scene.add(
        ground.woods.group,
        ground.brook.group,
        ground.island.group,
        ground.landmarks.group,
        ground.banners.group,
        ground.shards.mesh,
        ground.trophies.group,
      );
      this.scene.add(ground.grass.group);
      this.#terrain = ground;
      this.#island = ground.island;
      this.#grass = ground.grass;
      this.#brook = ground.brook;
      this.#landmarks = ground.landmarks;
      this.#trophies = ground.trophies;
      this.#showFarView();
      for (const [key, old] of this.#grounds) {
        if (this.#grounds.size <= GROUNDS_KEPT) break;
        if (old === ground) continue;
        this.#grounds.delete(key);
        disposeGround(old);
      }
    }
    clothColour(
      TEAM_COLOURS[island.owner % TEAM_COLOURS.length] ?? 0xffffff,
      this.#library.teamColour.value,
    );
    const allowAtmosphereFx = this.#quality.name !== 'low' && !this.software;
    this.#topology = new IslandTopologyLayer(
      island.topology ?? 'plateau',
      shape,
      island.sizeTiles,
      this.#library,
    );
    this.#topology.syncCrumbles(island.rimCrumbles);
    this.scene.add(this.#topology.group);
    this.#structures = new StructureLayer(
      this.#data,
      this.#library,
      this.#models,
      island.id,
      this.#particles,
    );
    this.#structures.viewer = this.#viewer;
    this.#structures.setAmbientScale(
      this.software || this.#reducedMotion ? 0 : this.#quality.name === 'low' ? 0.4 : 1,
    );
    this.scene.add(this.#structures.group);
    this.#crowd = new Crowd(this.#data, this.#atmosphere, this.#models, island.id, this.software);
    this.#crowd.occlusion = this.#quality.name === 'ultra';
    this.#crowd.setReducedMotion(this.#reducedMotion);
    for (const entry of this.#paragonSkinTints.values()) {
      this.#crowd.setSkinTint(entry.owner, entry.type, entry.hex);
    }
    this.scene.add(this.#crowd.group);
    this.#bosses = new BossTitanLayer(island.id, this.#library, this.#models);
    this.#bosses.setReducedMotion(this.#reducedMotion);
    this.scene.add(this.#bosses.group);
    this.#flight = new Flight(island.id, this.#particles);
    this.#flight.setTrailsEnabled(allowAtmosphereFx);
    this.scene.add(this.#flight.group);
    const structures = this.#structures;
    const crowd = this.#crowd;
    this.#director = new EffectDirector(
      this.#particles,
      this.#debris,
      {
        structure: (id, out) => structures.sizeOf(id, out),
        unit: (id, out) => crowd.centreOf(id, out),
        walksHome: (id) => crowd.walksHome(id),
        steady: (id) => crowd.steady(id),
        mendReach: (type) => this.#mends.get(type) ?? null,
        ship: (out) => this.#skyship.centre(out),
        islandCentre: (out) => out.set(centreX, 0, centreZ),
        pulseReach: (type) => this.#pulses.get(type) ?? null,
        trapReach: (type) => this.#traps.get(type) ?? null,
        structureStanding: (id) => structures.isStanding(id),
        flashLight: (x, y, z, colour, intensity, distance, duration) => {
          this.#combatLights.flash(x, y, z, colour, intensity, distance, duration);
        },
        scorch: (x, z, radius, hot) => {
          if (!this.software) this.#scorch.add(x, z, radius, { hot: hot === true });
        },
        telegraph: (x, z, radius, duration, colour, kind) => {
          this.#telegraphs.add(x, z, radius, duration, colour, kind);
        },
        focus: (id) => {
          const list = this.#latest?.structures;
          if (list === undefined) return 0;
          let low = 0;
          let high = list.length - 1;
          let structure: (typeof list)[number] | undefined;
          while (low <= high) {
            const mid = (low + high) >> 1;
            const candidate = list[mid];
            if (candidate === undefined) break;
            if (candidate.id === id) {
              structure = candidate;
              break;
            }
            if (candidate.id < id) low = mid + 1;
            else high = mid - 1;
          }
          if (structure === undefined) return 0;
          return focusShare(this.#data.structure(structure.type), structure.mode, structure.focus);
        },
      },
      island.id,
      this.#powers,
      // The nearer the camera is to it, the more it is felt.
      (x, z, amount) => {
        const eye = this.camera.position;
        this.#shake.jolt(
          amount * feltFrom(Math.hypot(eye.x - x, eye.y, eye.z - z)),
          x - eye.x,
          z - eye.z,
        );
      },
      this.#arcs,
      this.#refraction,
    );
    this.#director.setReducedMotion(this.#reducedMotion);

    // The shadow must hold the whole island and its tallest building.
    const reach = Math.hypot(rimRadius + SHOULDER_REACH + 1, ISLAND_DEPTH * 0.5 + 6);
    this.#sun.cover(new Vector3(centreX, -ISLAND_DEPTH * 0.5 + 6, centreZ), reach);
    this.#cloudSea.setShadow(new Vector3(centreX, -6, centreZ), rimRadius);
    this.#debris.setGround(centreX, centreZ, rimRadius);
    this.#weather.setArea(centreX, centreZ, rimRadius);
    this.#islandArea = { centreX, centreZ, rimRadius };
    this.#wildlife.setIsland(centreX, centreZ, rimRadius, shape.seed);
    this.#sunbeams.update(
      centreX,
      centreZ,
      rimRadius,
      this.#quality.name !== 'low' && !this.software,
    );
    this.#aegis.place(centreX, centreZ, rimRadius, island.owner);
    this.#skyship.place(
      island.id,
      island.owner,
      centreX,
      centreZ,
      rimRadius,
      planBackdrop(shape).filter((floating) => floating.kind === 'island'),
    );
    this.#standingSeen = -1;
    this.#footprintSeen = -1;
  }

  /**
   * Builds the ground of islands that will be shown later in the match, so
   * that the first turn to each does not make the picture wait. It takes a
   * few tenths of a second an island: call it where a wait is not seen, such
   * as behind a loading screen. Islands whose ground is already built cost
   * nothing. At most four are kept.
   */
  prepareIslands(islands: readonly IslandView[]): void {
    for (const island of islands) {
      if (this.#grounds.size >= GROUNDS_KEPT) return;
      const shape = shapeOf(island);
      const key = keyOf(shape);
      if (this.#grounds.has(key)) continue;
      const ground = this.#buildGround(shape);
      this.#cutFarView(ground);
      this.#grounds.set(key, ground);
    }
  }

  /** Remembers where everything stands. Call just before each simulation step. */
  capture(world: WorldView): void {
    this.#crowd?.capture(world);
    this.#bosses?.capture(world);
  }

  /** Reacts to something that happened in the simulation. */
  onEvent(event: SimEvent): void {
    // With no picture there is nobody to show it to. What stands where is
    // read from the world again when the picture is back.
    if (this.#lost) return;
    // The effects go first: they ask where things are, before those things react.
    this.#director?.onEvent(event);
    this.#structures?.onEvent(event);
    this.#crowd?.onEvent(event);
    this.#bosses?.onEvent(event);
  }

  /**
   * Says which seat is watching. A player sees their own hidden traps, and
   * their partner's, but not a rival's.
   */
  setViewer(player: number): void {
    this.#viewer = player;
    if (this.#structures !== null) this.#structures.viewer = player;
  }

  /**
   * Updates everything and draws one picture. `blend` runs from 0 (the
   * previous tick) to 1 (the latest). `seconds` is the time since the last
   * frame.
   */
  frame(world: WorldView, blend: number, seconds: number): void {
    if (this.#disposed || this.#lost) return;
    const startedAt = performance.now();
    const raidActive =
      this.#viewedIsland !== null &&
      world.raids.some((raid) => raid.island === this.#viewedIsland && raid.phase !== 'ended');
    if (this.#lastFrameAt !== null) {
      const between = startedAt - this.#lastFrameAt;
      this.stats.frameMs += (between - this.stats.frameMs) * 0.08;
      if (this.stats.auto) {
        const next = this.#governor.update(between, this.#quality.name, this.stats.workMs);
        if (next !== null) {
          if (raidActive) this.#pendingQuality = next;
          else this.#applyQuality(next);
        }
        if (!this.software) {
          const targetScale = clampAdaptiveRenderScale(
            this.#quality.renderScale * this.#governor.renderScale,
          );
          if (
            Math.abs(targetScale - this.#post.renderScale) >= 0.025 &&
            this.#time - this.#lastScaleAppliedAt >= 0.35
          ) {
            this.#post.setRenderScale(targetScale);
            this.#lastScaleAppliedAt = this.#time;
          }
        }
      }
    }
    this.stats.renderScale = this.#post.renderScale;
    if (!raidActive && this.#pendingQuality !== null) {
      const pending = this.#pendingQuality;
      this.#pendingQuality = null;
      if (this.stats.auto && pending !== this.#quality.name) this.#applyQuality(pending);
    }
    // Smooth adaptive FX load factor (0.25..1.0): keeps 60 fps steady during dense combat
    // without tearing down post-processing, shadows, or terrain mid-fight.
    const denseUnits = world.units.length > 40 ? Math.min(1, (world.units.length - 40) / 80) : 0;
    const framePressure = this.stats.frameMs > 19 ? Math.min(1, (this.stats.frameMs - 19) / 14) : 0;
    const targetLoad = Math.max(0.25, 1 - Math.max(denseUnits * 0.55, framePressure * 0.75));
    this.#fxLoad += (targetLoad - this.#fxLoad) * Math.min(1, Math.max(0.02, seconds * 3));
    this.#director?.setLoadFactor(this.#fxLoad);

    this.#lastFrameAt = startedAt;
    this.#time += seconds;

    this.marks.settle();
    this.prepare(world, seconds, blend);
    const island = this.#island;
    if (island !== null) {
      island.gridOpacity.value = Math.max(this.#gridAsked, this.marks.grid);
      const ringBase = Math.max(this.#ringAsked, this.marks.ringGlow);
      island.ringGlow.value =
        ringBase > 0.001 ? ringBase * (0.86 + 0.28 * Math.sin(this.#time * 3.4)) : 0;
      const focus = this.marks.focus;
      island.gridFocus.value.set(focus.x, focus.z, focus.strength);
    }
    if (!this.#primed) {
      this.#primed = true;
      this.#arcs.prime();
      if (this.#refraction.enabled) this.#refraction.prime();
      if (!this.software) this.#scorch.prime();
      if (this.#telegraphs.enabled) this.#telegraphs.prime();
      this.#flight?.prime();
      this.#aegis.prime();
      this.#crowd?.prime();
      this.#debris.prime();
      this.#particles.prime();
      this.marks.prime(this.#data.core.id);
    }

    const info = this.#renderer.info;
    info.reset();
    // The shudder and transient FOV pulse apply for this picture only, then the
    // camera's aim and exact base FOV are restored so picking and controls stay steady.
    const camera = this.camera;
    const baseFov = camera.fov;
    const fovOffset = (this.#shaken ? this.#turn.fov : 0) + this.#fovOffset;
    const kickedFov = Math.abs(fovOffset) > 0.01;
    if (this.#shaken) {
      _aim.copy(camera.quaternion);
      camera.rotateX(this.#turn.pitch);
      camera.rotateY(this.#turn.yaw);
      camera.rotateZ(this.#turn.roll);
    }
    if (kickedFov) {
      camera.fov = Math.min(68, Math.max(24, baseFov + fovOffset));
      camera.updateProjectionMatrix();
    }
    if (this.#shaken) camera.updateMatrixWorld();
    this.#post.render();
    if (this.#shaken) {
      camera.quaternion.copy(_aim);
      camera.updateMatrixWorld();
    }
    if (kickedFov) {
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
    }
    this.stats.drawCalls = info.render.drawCalls;
    this.stats.triangles = info.render.triangles;
    this.stats.workMs = performance.now() - startedAt;
  }

  /**
   * Triggers a render-only smooth signed FOV pulse (e.g. `-3.5` degrees on a Paragon
   * Ultimate) without altering camera position, rotation, picking, or player controls.
   */
  pulseFov(deltaDegrees: number, attackSec = 0.12, releaseSec = 0.42): void {
    if (this.#reducedMotion || !Number.isFinite(deltaDegrees) || deltaDegrees === 0) return;
    const peakDelta = Math.min(12, Math.max(-12, deltaDegrees));
    const attack = Number.isFinite(attackSec) ? Math.max(0.001, attackSec) : 0.12;
    const release = Number.isFinite(releaseSec) ? Math.max(0.001, releaseSec) : 0.42;
    this.#fovPulse = {
      startOffset: this.#fovOffset,
      peakDelta,
      attack,
      release,
      age: 0,
    };
  }

  /** Immediately cancels any active render-only FOV pulse. */
  clearFovPulse(): void {
    this.#fovOffset = 0;
    this.#fovPulse = null;
    this.#post.setClimaxPulse(0);
  }

  /**
   * Brings everything in line with the world without drawing a picture.
   * `frame` does this itself. It is here for running a match forward quickly.
   */
  prepare(world: WorldView, seconds: number, blend = 1): void {
    this.#latest = world;
    const bossAtmo = bossAtmosphereOf(world, this.#viewedIsland);
    const rate = Math.min(1, Math.max(0.02, seconds * 1.8));
    this.#bossDrama += (bossAtmo.drama - this.#bossDrama) * rate;
    this.#bossVulnerable +=
      ((bossAtmo.vulnerable ? 1 : 0) - this.#bossVulnerable) * Math.min(1, seconds * 4.5);
    this.#bossTintTarget.setHex(bossAtmo.tintHex);
    this.#bossTint.lerp(this.#bossTintTarget, rate);
    this.#cloudSea.setBossDrama(
      this.#reducedMotion ? this.#bossDrama * 0.45 : this.#bossDrama,
      this.#bossTint,
    );
    this.#updateLight();
    if (this.#topology !== null && this.#viewedIsland !== null) {
      const viewed = world.islands.find((entry) => entry.id === this.#viewedIsland);
      this.#topology.syncCrumbles(viewed?.rimCrumbles);
    }
    this.#structures?.sync(world, seconds, this.#time);
    if (this.#viewedIsland !== null) {
      const extraPools: {
        readonly x: number;
        readonly y?: number;
        readonly z: number;
        readonly colour: number;
        readonly radius: number;
        readonly strength: number;
      }[] = [];
      if (this.#showTrophies && this.#trophies !== null) {
        for (const p of this.#trophies.placements) {
          extraPools.push({
            x: p.x,
            y: p.y + 0.14,
            z: p.z,
            colour: p.glowHex,
            radius: 2.8,
            strength: 0.34,
          });
        }
      }
      if (this.#landmarks !== null) {
        for (const pool of this.#landmarks.lightPools()) {
          extraPools.push(pool);
        }
      }
      this.#lightPools.sync(
        world,
        this.#viewedIsland,
        this.#data,
        extraPools.length > 0 ? extraPools : undefined,
      );
      this.#starheartHalo.sync(
        world,
        this.#viewedIsland,
        this.#data,
        this.#time,
        this.#reducedMotion,
      );
      this.#unitGrounding.sync(world, this.#viewedIsland, this.#data, this.#time);
    }
    this.#crowd?.sync(world, blend, seconds);
    this.#bosses?.sync(world, blend, seconds, this.#time, this.#telegraphs);
    this.#skyship.sync(world, seconds, this.#time);
    if (this.#flight !== null) this.#flight.hatch = this.#skyship.hatch;
    this.#flight?.sync(world, blend, this.#time);
    this.#aegis.update(world, world.tick - 1 + blend, seconds, this.#time);
    this.#brook?.update(seconds, this.#particles);
    // Rubble bounces off whatever stands; grass clears under all visible footprints (including traps).
    const structures = this.#structures;
    if (structures !== null) {
      if (structures.standingRevision !== this.#standingSeen) {
        this.#standingSeen = structures.standingRevision;
        this.#debris.setObstacles(structures.standing);
      }
      if (structures.footprintRevision !== this.#footprintSeen) {
        this.#footprintSeen = structures.footprintRevision;
        this.#grass?.setOccupied(structures.footprints);
      }
    }
    this.#debris.update(seconds);
    this.#director?.update(seconds);
    const prevFlash = this.#weather.flashBoost;
    const weatherDayTime =
      world.match.phase === 'starfall' ? Math.max(this.dayTime, 0.88) : this.dayTime;
    this.#weather.update(seconds, this.#particles, weatherDayTime);
    if (this.#weather.flashBoost > prevFlash + 0.2) {
      this.onStormFlash?.();
    }
    this.#landmarks?.update(
      seconds,
      this.#time,
      this.#reducedMotion ? this.#weather.flashBoost * 0.25 : this.#weather.flashBoost,
    );
    this.#trophies?.update(this.#time, this.#reducedMotion, seconds, this.#particles);
    this.#terrain?.backdrop?.update(this.#time, this.#reducedMotion);
    const area = this.#islandArea;
    if (area !== null) {
      this.#sunbeams.update(
        area.centreX,
        area.centreZ,
        area.rimRadius,
        this.#quality.name !== 'low' && !this.software,
      );
    }
    this.#wildlife.update(seconds, this.#time, this.#particles);
    this.#shaken = this.#shake.update(seconds, this.#turn);
    if (this.#fovPulse !== null) {
      const dt = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
      const pulse = this.#fovPulse;
      pulse.age += dt;
      if (pulse.age < pulse.attack) {
        const t = pulse.age / pulse.attack;
        const eased = Math.sin(t * Math.PI * 0.5);
        this.#fovOffset = pulse.startOffset + (pulse.peakDelta - pulse.startOffset) * eased;
        this.#post.setClimaxPulse(eased);
      } else if (pulse.age < pulse.attack + pulse.release) {
        const t = (pulse.age - pulse.attack) / pulse.release;
        const remain = 1 - t;
        this.#fovOffset = pulse.peakDelta * remain * remain;
        this.#post.setClimaxPulse(remain * remain * 0.85);
      } else {
        this.#fovOffset = 0;
        this.#fovPulse = null;
        this.#post.setClimaxPulse(0);
      }
    }
    this.#particles.update(seconds, this.camera);
    this.#arcs.update(seconds);
    this.#refraction.update(seconds);
    this.#scorch.update(seconds);
    this.#telegraphs.update(seconds);
    this.#combatLights.update(seconds);
    if (this.#grass !== null) {
      this.#grass.update(this.camera);
    }
    this.#sky.follow(this.camera);
    this.#cloudSea.follow(this.camera);
  }

  /**
   * Fits the picture to a size in page pixels, or to the canvas's own size on
   * the page when none is given. The stage also calls it by itself whenever
   * the canvas changes size.
   */
  resize(width?: number, height?: number): void {
    const canvas = this.#renderer.domElement;
    const wide = Math.max(1, Math.round(width ?? (canvas.clientWidth || window.innerWidth)));
    const high = Math.max(1, Math.round(height ?? (canvas.clientHeight || window.innerHeight)));
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.#quality.maxPixelRatio));
    this.#renderer.setSize(wide, high, false);
    this.camera.aspect = wide / high;
    this.camera.updateProjectionMatrix();
    const rect = canvas.getBoundingClientRect();
    this.#canvasBox =
      rect.width > 0 && rect.height > 0
        ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        : null;
  }

  /**
   * The spot on the ground under a point of the page, even beyond the rim.
   * Null only when the pointer is above the horizon.
   */
  groundPoint(clientX: number, clientY: number): GroundPoint | null {
    this.#aim(clientX, clientY);
    if (this.#raycaster.ray.intersectPlane(this.#ground, this.#hit) === null) return null;
    return { x: this.#hit.x, z: this.#hit.z };
  }

  /**
   * The structure or unit under a point of the page, whichever is nearer the
   * camera. Null when there is neither.
   */
  pick(clientX: number, clientY: number): Picked | null {
    this.#aim(clientX, clientY);
    const ray = this.#raycaster.ray;
    const structure = this.#structures?.pick(ray) ?? null;
    const unit = this.#crowd?.pick(ray) ?? null;
    if (unit !== null && (structure === null || unit.distance <= structure.distance)) {
      return { kind: 'unit', id: unit.id };
    }
    return structure === null ? null : { kind: 'structure', id: structure.id };
  }

  /** Sets a preset, or `auto` to let the stage follow the machine's speed. */
  setQuality(quality: QualityName | 'auto'): void {
    this.stats.auto = quality === 'auto';
    if (!this.stats.auto) this.#governor.resetRenderScale(1);
    // Going over to `auto` keeps the preset in use, as this machine draws it.
    this.#applyQuality(quality === 'auto' ? this.#quality.name : quality);
  }

  /**
   * How much the camera shudders at heavy moments, from 0 (never) to 1. For
   * a setting that lets a player keep the picture still.
   */
  setShake(strength: number): void {
    this.#requestedShake = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 1;
    this.#shake.strength = this.#reducedMotion ? 0 : this.#requestedShake;
  }

  /** Current comfort Fog/Darkness Relief level (`0..1`). */
  get fogRelief(): number {
    return this.#fogRelief;
  }

  /** Eases atmospheric haze and dusk/storm darkness for comfort readability (`0..1`). */
  setFogRelief(level: number): void {
    const next = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
    if (Math.abs(next - this.#fogRelief) < 1e-4) return;
    this.#fogRelief = next;
    this.#atmosphere.setFogRelief(next);
    this.#bakedAt = -1;
  }

  /** Whether Reduced Motion & Flash Relief mode is active on the stage. */
  get reducedMotion(): boolean {
    return this.#reducedMotion;
  }

  /** Tones down bright combat flashes, shake, FOV kicks, and ambient sway when enabled. */
  setReducedMotion(reduced: boolean): void {
    const next = Boolean(reduced);
    if (next === this.#reducedMotion) return;
    this.#reducedMotion = next;
    this.#shake.strength = next ? 0 : this.#requestedShake;
    if (next) this.clearFovPulse();
    const allowAtmosphereFx = this.#quality.name !== 'low' && !this.software;
    this.#wildlife.setEnabled(allowAtmosphereFx && !next);
    this.#structures?.setAmbientScale(
      this.software || next ? 0 : this.#quality.name === 'low' ? 0.4 : 1,
    );
    this.#crowd?.setReducedMotion(next);
    this.#bosses?.setReducedMotion(next);
    this.#director?.setReducedMotion(next);
    this.#refraction.setReducedMotion(next);
    setBannerReducedMotion(next);
    setSkyShardReducedMotion(next);
  }

  /** How clearly small things read in the picture. See post/sharpness.ts. */
  get sharpness(): SharpnessName {
    return this.#sharpness;
  }

  /**
   * Sets how clearly small things read, from `soft` to `sharp`. It changes the
   * very next picture, so a page can flip between two levels to compare them.
   * Moving to or from `sharp`, which is drawn without the brush, builds the
   * finishing passes again and may hold the picture for a moment.
   */
  setSharpness(name: SharpnessName): void {
    this.#sharpness = name;
    this.#post.setSharpness(SHARPNESS[name]);
  }

  /** The size of the picture being drawn, in the screen's own pixels. */
  pictureSize(): { width: number; height: number } {
    const size = this.#renderer.getDrawingBufferSize(_size);
    return { width: size.x, height: size.y };
  }

  /**
   * How strongly the build grid shows on the ground, from 0 to 1, at the
   * least. The marks show it too while the player builds.
   */
  setGrid(opacity: number): void {
    this.#gridAsked = opacity;
  }

  /**
   * How strongly the landing ring is lit up, from 0 to 1, at the least. The
   * marks light it too while the player aims a squad.
   */
  setRingGlow(amount: number): void {
    this.#ringAsked = amount;
  }

  dispose(): void {
    this.#disposed = true;
    this.#observer.disconnect();
    window.removeEventListener('scroll', this.#onViewportChange);
    window.removeEventListener('resize', this.#onViewportChange);
    for (const ground of this.#grounds.values()) disposeGround(ground);
    this.#grounds.clear();
    this.#structures?.dispose();
    this.#crowd?.dispose();
    this.#bosses?.dispose();
    this.#topology?.dispose();
    this.#flight?.dispose();
    this.#particles.dispose();
    this.#arcs.dispose();
    this.#refraction.dispose();
    this.#scorch.dispose();
    this.#telegraphs.dispose();
    this.clearFovPulse();
    this.#debris.dispose();
    this.#aegis.dispose();
    this.marks.dispose();
    this.#skyship.dispose();
    this.#library.dispose();
    this.#rockMaterial.dispose();
    this.#foliageMaterial.dispose();
    this.#brookMaterial.dispose();
    this.#bannerClothMaterial.dispose();
    this.#skyShardMaterial.dispose();
    this.#farMaterial.dispose();
    this.#models.dispose();
    this.#nextModels?.library.dispose();
    this.#nextModels = null;
    this.#post.dispose();
    this.#combatLights.dispose();
    this.#lightPools.dispose();
    this.#starheartHalo.dispose();
    this.#unitGrounding.dispose();
    this.#sun.dispose();
    this.#sky.dispose();
    this.#cloudSea.dispose();
    this.#sunbeams.dispose();
    this.#wildlife.dispose();
    this.#billow.dispose();
    disposeMaterialLayers(this.#textures.layers);
    disposeMaterialLayers(this.#surfaces);
    this.#textures.noise.dispose();
    void this.#renderer.dispose();
  }

  /** Points the ray through a point of the page. */
  #aim(clientX: number, clientY: number): void {
    let box = this.#canvasBox;
    if (box === null) {
      const rect = this.#renderer.domElement.getBoundingClientRect();
      box = { left: rect.left, top: rect.top, width: rect.width || 1, height: rect.height || 1 };
      if (rect.width > 0 && rect.height > 0) this.#canvasBox = box;
    }
    this.#pointer.set(
      ((clientX - box.left) / box.width) * 2 - 1,
      -((clientY - box.top) / box.height) * 2 + 1,
    );
    this.camera.updateMatrixWorld();
    this.#raycaster.setFromCamera(this.#pointer, this.camera);
  }

  /**
   * Listens for the graphics card going away under a renderer. It happens
   * when a driver resets, when a laptop changes cards, or when the browser's
   * graphics process falls over. three.js then stops drawing for good, so the
   * stage starts the graphics again with a new renderer.
   */
  #watchDevice(renderer: WebGPURenderer): void {
    const report = renderer.onDeviceLost.bind(renderer);
    renderer.onDeviceLost = (info) => {
      // three.js writes it to the console and stops drawing with this renderer.
      report(info);
      if (renderer !== this.#renderer || this.#disposed || this.#lost) return;
      this.#lost = true;
      this.onDevice?.('lost');
      void this.#recover(renderer, 0);
    };
  }

  /**
   * Starts the graphics again on the same canvas (or falls back to a fresh
   * WebGL 2 canvas if WebGPU recovery fails) and moves the stage over to them.
   * Everything in the scene is kept: the new renderer sends it to the card
   * afresh as it is drawn. Only what held on to the old renderer is built
   * again: the post-processing chain and the sky's photograph.
   */
  async #recover(
    old: WebGPURenderer,
    attempt: number,
    canvas: HTMLCanvasElement = old.domElement,
  ): Promise<void> {
    await new Promise((done) => window.setTimeout(done, RECOVERY_WAITS[attempt] ?? 0));
    if (this.#disposed) return;
    let activeCanvas = canvas;
    try {
      if (attempt === 0) {
        // The old renderer lets go of everything first, so that nothing it
        // does while going can reach the new one. Its card is gone, so some
        // of it may fail: that is expected.
        await old.dispose().catch(() => undefined);
      }
      if (
        this.#backend === 'WebGL 2' &&
        activeCanvas.getContext('webgl2')?.isContextLost() !== false
      ) {
        throw new Error('The browser has not given the graphics back yet.');
      }
      const allowFallback = this.#backend === 'WebGPU' && attempt >= 1;
      let gpu = await restartGpu(activeCanvas, this.#backend, allowFallback);
      if (this.#disposed) {
        void gpu.renderer.dispose();
        return;
      }
      // A card that went away again while it was starting is tried once more;
      // on attempt >= 1 under WebGPU, fall back cleanly to WebGL 2 on a fresh canvas.
      if ((gpu.renderer as { _isDeviceLost?: boolean })._isDeviceLost === true) {
        void gpu.renderer.dispose().catch(() => undefined);
        if (allowFallback && gpu.backend === 'WebGPU') {
          console.warn('WebGPU device lost again during recovery. Falling back to WebGL 2.');
          const fresh = activeCanvas.cloneNode(false) as HTMLCanvasElement;
          activeCanvas.replaceWith(fresh);
          activeCanvas = fresh;
          this.#backend = 'WebGL 2';
          gpu = await restartGpu(fresh, 'WebGL 2');
          if (this.#disposed) {
            void gpu.renderer.dispose();
            return;
          }
          if ((gpu.renderer as { _isDeviceLost?: boolean })._isDeviceLost === true) {
            void gpu.renderer.dispose().catch(() => undefined);
            throw new Error('The graphics card went away again as it started.');
          }
        } else {
          throw new Error('The graphics card went away again as it started.');
        }
      }
      if (gpu.renderer.domElement !== old.domElement) {
        this.#observer.unobserve(old.domElement);
        this.#observer.observe(gpu.renderer.domElement);
        this.#canvasBox = null;
      }
      this.#backend = gpu.backend;
      this.#renderer = gpu.renderer;
      this.#watchDevice(gpu.renderer);
      this.#sun.resetShadow();
      this.#sky.rebind(gpu.renderer);
      this.#post.rebind(gpu.renderer);
      // The sky's light on the world is photographed again on the next frame.
      this.#bakedAt = -1;
      // A new card has none of the old one's programs: they are readied again.
      this.#primed = false;
      this.resize();
      // The wait was not a slow frame: the quality governor must not count it.
      this.#lastFrameAt = null;
      this.#lost = false;
      this.onDevice?.('restored');
    } catch (error) {
      if (attempt + 1 < RECOVERY_WAITS.length) {
        void this.#recover(old, attempt + 1, activeCanvas);
        return;
      }
      console.error('The graphics could not be started again.', error);
      this.onDevice?.('gone');
    }
  }

  /** Builds the islands in the distance afresh, as finely as the preset asks, or leaves them out. */
  #showFarView(): void {
    const ground = this.#terrain;
    this.#farView = this.#quality.farView;
    if (ground === null) return;
    this.#cutFarView(ground);
    if (ground.backdrop !== null) this.scene.add(ground.backdrop.group);
  }

  /** Gives a ground the far view the preset asks for. One cut for another preset is cut again. */
  #cutFarView(ground: Ground): void {
    const farView = this.#quality.farView;
    if (ground.farView !== farView) {
      ground.backdrop?.dispose();
      ground.backdrop = null;
      ground.farView = farView;
    }
    if (farView === 'none') return;
    ground.backdrop ??= new Backdrop(
      ground.shape,
      FAR_DETAIL[farView],
      this.#textures.noise,
      this.#atmosphere,
      this.#farMaterial,
    );
  }

  /** Builds an island's ground. Nothing of it is in the picture until it is shown. */
  #buildGround(shape: IslandShape): Ground {
    const scatter = scatterShoulders(shape);
    const brook = new Brook(shape, this.#textures.noise, this.#atmosphere, this.#brookMaterial);
    brook.setBiome(this.#biome);
    const landmarks = new BiomeLandmarks(shape, scatter, this.#library);
    landmarks.setBiome(this.#biome);
    const banners = new CitadelBanners(
      shape,
      scatter,
      this.#library,
      this.#atmosphere,
      this.#bannerClothMaterial,
    );
    const shards = new SkyShards(shape, this.#atmosphere, this.#skyShardMaterial);
    const trophies = new TrophyMonuments(shape, this.#library);
    trophies.setConqueredBosses(this.#showTrophies ? this.#conqueredBosses : []);
    return {
      shape,
      woods: this.#plantWoods(shape, scatter),
      brook,
      landmarks,
      banners,
      shards,
      trophies,
      island: new Island(
        shape,
        scatter,
        this.#textures,
        this.#quality.name === 'low' ? ISLAND_DETAIL.reduced : ISLAND_DETAIL.full,
        this.#rockMaterial,
        this.#atmosphere,
      ),
      grass: new Grass(
        shape,
        this.#textures.noiseField,
        this.#textures.noise,
        this.#atmosphere,
        this.#quality,
      ),
      backdrop: null,
      planted: this.#quality.name,
      farView: 'none',
    };
  }

  /** Takes the ground on screen out of the picture. It is kept for when its island is shown again. */
  #plantWoods(shape: IslandShape, scatter = scatterShoulders(shape)): Woods {
    return new Woods(
      shape,
      scatter,
      this.#textures.noise,
      this.#billow,
      this.#atmosphere,
      this.#models,
      this.#foliageMaterial,
    );
  }

  /**
   * Fetches the models a newly chosen preset calls for, in the background.
   * They are put in when the next island is shown, never in the middle of a
   * fight: every troop and building would be built again, and their moves
   * and ruins would start over.
   */
  #followModels(name: QualityName): void {
    const waiting = this.#nextModels;
    if (waiting !== null && !sameDetail(waiting.quality, name)) {
      waiting.library.dispose();
      this.#nextModels = null;
    }
    // Back to the models already drawn, or on to ones already here or on their way.
    if (sameDetail(name, this.#modelsFor)) {
      this.#fetchingFor = null;
      return;
    }
    if (this.#nextModels !== null) return;
    if (this.#fetchingFor !== null && sameDetail(this.#fetchingFor, name)) return;
    this.#fetchingFor = name;
    void loadModels({ quality: name }).then(
      (library) => {
        if (this.#disposed || this.#fetchingFor !== name) {
          library.dispose();
          return;
        }
        this.#fetchingFor = null;
        this.#nextModels = { quality: name, library };
      },
      (error: unknown) => {
        if (this.#fetchingFor === name) this.#fetchingFor = null;
        console.warn('Could not load models for the chosen quality preset.', error);
      },
    );
  }

  /** Puts in models fetched for another preset. Called only as an island is shown. */
  #swapModels(next: { readonly quality: QualityName; readonly library: ModelLibrary }): void {
    const old = this.#models;
    this.#models = next.library;
    this.#modelsFor = next.quality;
    this.#nextModels = null;
    this.#skyship.setModels(this.#models);
    // The woods are drawn from the models too, so each kept ground plants its trees again.
    for (const ground of this.#grounds.values()) {
      const shown = ground.woods.group.parent;
      ground.woods.dispose();
      ground.woods = this.#plantWoods(ground.shape);
      shown?.add(ground.woods.group);
    }
    old.dispose();
  }

  #putAwayGround(): void {
    const ground = this.#terrain;
    if (ground === null) return;
    ground.island.group.removeFromParent();
    ground.grass.group.removeFromParent();
    ground.woods.group.removeFromParent();
    ground.brook.group.removeFromParent();
    ground.landmarks.group.removeFromParent();
    ground.banners.group.removeFromParent();
    ground.shards.mesh.removeFromParent();
    ground.trophies.group.removeFromParent();
    ground.backdrop?.group.removeFromParent();
    this.#terrain = null;
    this.#landmarks = null;
    this.#trophies = null;
  }

  #applyQuality(name: QualityName): void {
    const settings = settingsFor(name, this.stats.auto, this.#hints);
    if (settings === this.#quality) return;
    this.#quality = settings;
    this.stats.quality = name;
    if (this.#textures.layers.colour.anisotropy !== settings.anisotropy) {
      this.#textures.layers.colour.anisotropy = settings.anisotropy;
      this.#textures.layers.colour.needsUpdate = true;
    }
    if (this.#surfaces.colour.anisotropy !== settings.anisotropy) {
      this.#surfaces.colour.anisotropy = settings.anisotropy;
      this.#surfaces.colour.needsUpdate = true;
    }
    this.#followModels(name);
    this.#sun.setQuality(this.#quality);
    this.#combatLights.setQuality(this.#quality.name);
    this.#particles.setQuality(this.#quality);
    this.#post.setQuality(this.#quality);
    this.stats.renderScale = this.#post.renderScale;
    this.#grass?.setQuality(this.#textures.noiseField, this.#quality);
    if (this.#terrain !== null) this.#terrain.planted = this.#quality.name;
    this.#cloudSea.setQuality(this.#quality);
    const allowAtmosphereFx = name !== 'low' && !this.software;
    this.#sunbeams.setEnabled(allowAtmosphereFx);
    this.#wildlife.setEnabled(allowAtmosphereFx && !this.#reducedMotion);
    this.#telegraphs.setEnabled(!this.software);
    this.#refraction.setEnabled(!this.software);
    this.#flight?.setTrailsEnabled(allowAtmosphereFx);
    this.#structures?.setAmbientScale(
      this.software || this.#reducedMotion ? 0 : name === 'low' ? 0.4 : 1,
    );
    if (this.#quality.farView !== this.#farView) this.#showFarView();
    if (this.#crowd !== null) this.#crowd.occlusion = name === 'ultra';
    this.#debris.most = this.#quality.maxDebris;
    this.#weather.setScale(this.#hints.software ? 0.35 : name === 'low' ? 0.5 : 1);
    this.#bakedAt = -1;
    this.resize();
  }

  #updateLight(): void {
    sampleLight(this.#look, this.dayTime, this.#light);
    relieveLight(this.#light, this.#fogRelief);
    applyBossAtmosphere(
      this.#light,
      this.#bossDrama,
      this.#bossVulnerable,
      this.#time,
      this.#reducedMotion,
      this.#bossTint,
    );
    const flash = this.#reducedMotion ? this.#weather.flashBoost * 0.2 : this.#weather.flashBoost;
    if (flash > 0.005) {
      this.#light.sunIntensity += flash * 2.2;
      this.#light.skyLight += flash * 0.45;
      this.#light.exposure += flash * 0.14;
    }
    this.#atmosphere.apply(this.#light);
    this.#atmosphere.time.value = this.#time;
    this.#sun.update(this.#light);
    this.#post.exposure.value = this.#light.exposure;

    // The sky's light on the world is photographed again when the time of day
    // has moved on, but never more than a few times a second.
    const moved = Math.abs(this.dayTime - this.#bakedDayTime);
    const waited = this.#time - this.#bakedAt;
    if (this.#bakedAt < 0 || (moved > 0.002 && waited > 0.4)) {
      this.scene.environment = this.#sky.bake(this.#quality.environmentSize);
      this.#bakedAt = this.#time;
      this.#bakedDayTime = this.dayTime;
    }
  }
}

/** Starts the graphics, loads what the stage needs and returns it ready to draw. */
export async function createStage(options: StageOptions): Promise<Stage> {
  const gpu = await createGpu(
    options.canvas,
    options.forceWebGL === true,
    options.anyWebGPU === true,
  );
  const asked = options.quality ?? 'auto';
  const quality = asked === 'auto' ? startingQuality(gpu.hints) : asked;
  const anisotropy = QUALITY[quality].anisotropy;
  let layers: MaterialLayers | null = null;
  let surfaces: MaterialLayers | null = null;
  let models: ModelLibrary | null = null;
  let noise: ReturnType<typeof createNoiseTexture> | null = null;
  try {
    [layers, surfaces, models] = await Promise.all([
      loadMaterialLayers('terrain', TEXTURE_SIZE, anisotropy),
      loadMaterialLayers('surfaces', TEXTURE_SIZE, anisotropy),
      // The models are loaded at the detail the starting quality calls for, and
      // follow the preset when it changes (see `#followModels`).
      loadModels({ quality }),
    ]);
    noise = createNoiseTexture();
    const pixels = noise.image.data as Uint8Array;
    const textures: IslandTextures = {
      layers,
      noise,
      noiseField: new NoiseField(pixels, noise.image.width),
    };
    return new Stage(
      gpu.renderer,
      gpu.backend,
      options,
      quality,
      asked === 'auto',
      gpu.hints,
      gpu.card,
      textures,
      surfaces,
      models,
    );
  } catch (error) {
    if (layers !== null) disposeMaterialLayers(layers);
    if (surfaces !== null) disposeMaterialLayers(surfaces);
    models?.dispose();
    noise?.dispose();
    void gpu.renderer.dispose();
    throw error;
  }
}
