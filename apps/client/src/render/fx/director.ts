/**
 * Decides what the eye sees when something happens in the simulation: the
 * dust of a landing, the sparks of a blow, the cloud of a falling tower.
 *
 * It only listens to events and asks the particle system for puffs and
 * sparks. It keeps to a budget, so a battle of hundreds does not bury the
 * picture, or the graphics card, in effects.
 */
import { angleToRadians, type SimEvent, type Vec3 } from '@shattersky/protocol';
import { Vector3 } from 'three/webgpu';
import { toFloat } from '../coords.ts';
import { SHOT_LOOKS } from '../entities/flight.ts';
import { TEAM_COLOURS } from '../materials/surface.ts';
import {
  ARC_LOOKS,
  DASH_LOOKS,
  DEFAULT_ARC,
  DEFAULT_DASH,
  arcBright,
  arcColour,
  focusedLook,
  type ArcLook,
  type Arcs,
} from './arcs.ts';
import type { Debris } from './debris.ts';
import { DEFAULT_FAN, FAN_LOOKS } from './fans.ts';
import type { Particles } from './particles.ts';
import {
  crackle,
  showPower,
  showPowerFired,
  showPowerLanding,
  type PowerFacts,
  type ShowTools,
} from './powers.ts';
import { BOSS_REFRACTION_PALETTE, REFRACTION_COLOURS, type RefractionWaves } from './refraction.ts';
import { closingRing, dustCrown, fan, flash, motes, puffs, ring, sparks } from './strokes.ts';
import type { TelegraphKind } from './telegraphs.ts';
import { DAWN, HARDLIGHT, PHANTOM, ZONE_LOOKS } from './zone-looks.ts';

/** Where things are, for effects that happen on something rather than at a spot. */
export interface EffectLookup {
  /** The middle of a structure, how big it is and whether it is a piece of wall. Null if it is not drawn. */
  structure(
    id: number,
    out: Vector3,
  ): { width: number; depth: number; height: number; wall: boolean } | null;
  /** The middle of a unit. Null if it is not drawn. */
  unit(id: number, out: Vector3): Vector3 | null;
  /** Whether a unit walks home when a raid ends: a garrison troop. The rest fly. */
  walksHome(id: number): boolean;
  /** Whether a unit can finish what it began: on its feet, and not thrown, stunned or gone. */
  steady(id: number): boolean;
  /** How far a unit of this type's mend reaches from the ally it tends, in tiles. Null if it does not mend. */
  mendReach(unitType: string): number | null;
  /** The middle of the raider's skyship, when one waits over the island. Null when none does. */
  ship?(out: Vector3): Vector3 | null;
  /** The middle of the viewed island, for island-agnostic celebratory bursts such as Relic drafts. */
  islandCentre?(out: Vector3): Vector3 | null;
  /**
   * How far a structure's beam that grows on one raider has grown with the
   * strike it just made, from 0 (its first) to 1 (its strongest). 0 for one
   * whose beam does not grow. Asked a frame after the strike, once the world
   * that counts it has been seen.
   */
  focus?(structure: number): number;
  /** How far the wave of a structure of this type reaches from its middle, in tiles. Null if it does not pulse. */
  pulseReach?(structureType: string): number | null;
  /** How far a trap of this type reaches when it goes off, in tiles. Null if it is no trap. */
  trapReach?(structureType: string): number | null;
  /** Whether a structure is still standing (false once destroyed). */
  structureStanding?(id: number): boolean;
  /** Flashes a dynamic combat point light at `(x, y, z)`. */
  flashLight?(
    x: number,
    y: number,
    z: number,
    colour: number,
    intensity: number,
    distance: number,
    duration: number,
  ): void;
  /** Places a lingering ground scorch or crater decal at `(x, z)`. */
  scorch?(x: number, z: number, radius: number, hot?: boolean): void;
  /** Places a colorblind-safe ground impact telegraph ring at `(x, z)` for `duration` seconds. */
  telegraph?(
    x: number,
    z: number,
    radius: number,
    duration: number,
    colour: number,
    kind?: TelegraphKind,
  ): void;
}

/** Shudders the camera for something heavy at a spot. `amount` is how heavy, from 0 to 1. */
export type Jolt = (x: number, z: number, amount: number) => void;

/** Small effects are skipped once this many particles are alive. */
const BUSY = 700;
const DUST = 0xb9a98a;
const STONE_DUST = 0xc9bfae;
/** The pale violet of a Phasewalker's step through a wall. */
const BLINK = 0xc4b5ff;
/** The soft green of anything that heals, the same as the mending powers. */
const MENDING = 0xb6f08a;
/** The gold of a thing newly made or newly won. */
const GOLD = 0xffe9a8;
/** What each kind of loot looks like as it leaves a store. */
const LOOT_COLOURS: Readonly<Record<string, number>> = {
  skystone: 0xe8dcc0,
  aether: 0x8fe2ff,
  starshards: 0xe2b0ff,
};

interface TelegraphSpec {
  readonly radius: number;
  readonly colour: number;
  readonly kind: TelegraphKind;
  readonly duration?: number;
  readonly groundOnly?: boolean;
  readonly atAim?: boolean;
}

const PROJECTILE_TELEGRAPHS: Readonly<Record<string, TelegraphSpec>> = {
  cometShot: { radius: 1.5, colour: 0xff9a3c, kind: 'hazard' },
  starRain: { radius: 2.5, colour: 0xffe69c, kind: 'hazard' },
  boulderHurl: { radius: 1.2, colour: 0xf2c98a, kind: 'hazard' },
  wreckageHurl: { radius: 1.5, colour: 0xc49cff, kind: 'hazard' },
  blastEgg: { radius: 1.2, colour: 0x8ec5ff, kind: 'hazard', groundOnly: true },
  flareShot: { radius: 1.2, colour: 0xff8a45, kind: 'hazard', groundOnly: true },
};

const PARAGON_TELEGRAPHS: Readonly<Record<string, TelegraphSpec>> = {
  groundSlam: { radius: 3.5, duration: 0.75, colour: 0xf2c98a, kind: 'hazard', atAim: false },
  skyfall: { radius: 3.5, duration: 2.5, colour: 0xc49cff, kind: 'invocation', atAim: true },
  staticField: { radius: 4.0, duration: 0.5, colour: 0x7fd2ff, kind: 'pulse', atAim: false },
  gravityWell: { radius: 3.0, duration: 0.5, colour: 0xc49cff, kind: 'pulse', atAim: true },
  dawnbreak: { radius: 5.0, duration: 0.75, colour: 0xffdf88, kind: 'invocation', atAim: false },
};

const INVOCATION_TELEGRAPHS: Readonly<Record<string, TelegraphSpec>> = {
  starstrike: { radius: 2.5, duration: 1.0, colour: 0xffe89e, kind: 'invocation' },
  stasis: { radius: 4.0, duration: 0.25, colour: 0xa6e4ff, kind: 'invocation' },
  thunderclap: { radius: 2.0, duration: 0.3, colour: 0xd8c8ff, kind: 'invocation' },
  tremor: { radius: 3.5, duration: 0.45, colour: 0xe0b978, kind: 'hazard' },
};

const HEAVY_SPARK_SHOTS = new Set([
  'cometShot',
  'starRain',
  'starstrike',
  'skyfall',
  'boulderHurl',
  'wreckageHurl',
  'blastEgg',
  'flareShot',
]);

const MAX_TRACKED_SHOTS = 256;
/** What each Sky-Drop relic looks like when it lands or shatters. */
const SKY_DROP_COLOURS: Readonly<Record<string, number>> = {
  skystone: GOLD,
  aether: 0x4cd7ff,
  starshards: 0xd67bff,
  chrono: 0x6dffb3,
};
/** A signal flare bursts this far above the skyship that fires it. */
const FLARE_HEIGHT = 7;
/**
 * The colour of each wave, by its visual: the cold blue-white of the
 * Repulsor Pylon's, which throws and does not burn, and the warm star gold of
 * the Starheart's own.
 */
const STARHEART_GOLD = 0xffe2a8;
const PULSE_COLOURS: Readonly<Record<string, number>> = {
  repulsorWave: 0xa8d4ff,
  starheartPulse: STARHEART_GOLD,
};
const DEFAULT_PULSE = 0xd8e6ff;
/**
 * How a structure that sends a wave winds up, where it is not the Repulsor
 * Pylon's blue: the colour its ring comes down in, and how far the wave
 * reaches, for a structure whose game data has no pulse weapon to measure.
 * The Starheart fires its wave from Ascension IV, out to five tiles.
 */
const WINDUP_LOOKS: Readonly<Record<string, { colour: number; reach: number | null }>> = {
  starheart: { colour: STARHEART_GOLD, reach: 5 },
};
/**
 * How a trap goes off, where it is not the small blast of a Snapmine: the
 * Great Charge's heavy blast, the Whirlwind Snare's wind that pulls raiders
 * in to its middle, and the Phantom Cage opening to let its spectral
 * defenders out. Each is drawn out to the trap's own reach.
 */
const TRAP_LOOKS: Readonly<Record<string, { kind: 'charge' | 'whirl' | 'cage'; colour: number }>> =
  {
    greatCharge: { kind: 'charge', colour: 0xffa45c },
    whirlwindSnare: { kind: 'whirl', colour: 0xdfeed8 },
    phantomCage: { kind: 'cage', colour: PHANTOM },
  };
/**
 * How a defense shows that its Warden has switched how it fights, by the id
 * of the mode it is in now: the colour of the ring round it and of the light
 * that rises from it, and how high that light climbs. The Aether Repeater
 * turned to watch the sky sends its light up high, and back to its long
 * reach keeps it low.
 */
const MODE_LOOKS: Readonly<Record<string, { colour: number; rise: number }>> = {
  longReach: { colour: 0x7fd2ff, rise: 0.5 },
  skyAndGround: { colour: 0xcfeaff, rise: 1.6 },
  // The Sunlance: pale sun gold for its single beam, warm amber for its split one.
  single: { colour: 0xffe2a8, rise: 1 },
  split: { colour: 0xffc58a, rise: 0.7 },
};
const DEFAULT_MODE = { colour: 0xfff0c8, rise: 0.8 };
/** The storm blue a hidden defense shows as it breaks out of the ground. */
const WAKING = 0xbcd6ff;
/** Everyone a chain struck, in the order it reached them. */
type ChainLinks = Extract<SimEvent, { type: 'chainStruck' }>['links'];
/**
 * Defenses that gather light before they fire, so that a raider sees a heavy
 * shot coming: the colour, and how high up the structure it gathers, as a
 * share of its height. The Star Orrery's is the middle of its turning rings.
 */
const GATHER_LOOKS: Readonly<Record<string, { colour: number; at: number }>> = {
  starOrrery: { colour: 0xfff0c8, at: 0.73 },
  // The Starheart's crystal, above its plinth.
  starheart: { colour: STARHEART_GOLD, at: 0.6 },
};
/** The simulation runs this many steps a second. */
const TICKS_PER_SECOND = 20;
const _at = new Vector3();
const _ship = new Vector3();
const _struck = new Vector3();
/** How high a dash streaks along when the Paragon is not drawn, in tiles: about its middle. */
const DASH_HEIGHT = 0.65;
/** The afterglow a dash leaves along its line: a soft light this far apart, in tiles, and this many at most. */
const TRAIL_GAP = 0.45;
const TRAIL_MOST = 22;
/** The afterglow is a deeper blue than the streak, so that the two read as lightning and not as one white bar. */
const TRAIL = 0x86acff;
/** The little arc that jumps off a dash's line to each thing it struck. */
const ARC_STRUCK: ArcLook = {
  colour: 0xb8d2ff,
  bright: 5,
  width: 0.06,
  life: 0.2,
  jag: 0.2,
  again: 0,
  glow: 0.5,
};
/** The seam of light that runs down a Hardlight Wall from where a shot broke on it. */
const WALL_SEAM: ArcLook = {
  colour: HARDLIGHT,
  bright: 3.2,
  width: 0.05,
  life: 0.28,
  jag: 0,
  again: 0,
  glow: 0.6,
};
/** A seam is drawn only from a shot that broke at least this high on the wall, in tiles. */
const SEAM_FROM = 0.5;
/** The pale green-white of the wind, the same as a Gust's. */
const WIND = ZONE_LOOKS.gust?.colour ?? 0xdff3e6;
/** A wind that bends a shot is drawn as this many streaks past it, each this many lights long, so far apart. */
const BEND_STREAKS = 3;
const BEND_LIGHTS = 3;
const BEND_GAP = 0.22;

export class EffectDirector {
  readonly #particles: Particles;
  readonly #debris: Debris;
  readonly #lookup: EffectLookup;
  readonly #island: number;
  /** Effects that wait for their moment, such as the dust of a leap's landing. */
  readonly #later: { wait: number; show: () => void }[] = [];
  /** What each power's show needs to know, by the power's id. See `powers.ts`. */
  readonly #powers: ReadonlyMap<string, PowerFacts>;
  readonly #jolt: Jolt;
  /** What the powers' shows are made with. */
  readonly #tools: ShowTools;
  /** What lightning and beams are drawn with. Without it they are only the glow where they land. */
  readonly #arcs: Arcs | null;
  /** Refractive shockwave rings, energy domes, and beacons for Shattersky 2.0 events. */
  readonly #refraction: RefractionWaves | null;
  /**
   * The beams fired on this step and not drawn yet, by their shot's id. A
   * Hardlight Wall that stops one moves its end to the wall.
   */
  readonly #beams = new Map<number, { unit: number; from: Vec3; at: Vec3 }>();
  /** Horizontal flight unit vectors of in-flight projectiles for directional impact spark showers. */
  readonly #shotDirs = new Map<number, { readonly dx: number; readonly dz: number }>();

  /**
   * `powers` is what each power's show needs to know, from `powerFacts`.
   * `jolt` shudders the camera. Without it nothing shakes. `arcs` draws the
   * strokes of lightning and of beams. `refraction` draws crystalline impact
   * waves, domes, and beacons.
   */
  constructor(
    particles: Particles,
    debris: Debris,
    lookup: EffectLookup,
    island: number,
    powers: ReadonlyMap<string, PowerFacts> = new Map(),
    jolt: Jolt = () => undefined,
    arcs: Arcs | null = null,
    refraction: RefractionWaves | null = null,
  ) {
    this.#arcs = arcs;
    this.#refraction = refraction;
    this.#particles = particles;
    this.#debris = debris;
    this.#lookup = lookup;
    this.#island = island;
    this.#powers = powers;
    this.#jolt = jolt;
    this.#tools = {
      particles,
      later: (wait, show) => {
        this.#later.push({ wait, show });
      },
      jolt: (x, z, amount) => {
        if (!this.#reducedMotion) jolt(x, z, amount);
      },
    };
  }

  #load = 1;
  #reducedMotion = false;
  #burstTick = -1;
  #damageBursts = 0;

  /**
   * Sets the adaptive combat FX budget scalar (`0.25..1.0`) driven by frame
   * time and active unit density so dense battles stay smooth at 60 fps.
   */
  setLoadFactor(load: number): void {
    this.#load = Number.isFinite(load) ? Math.min(1, Math.max(0.25, load)) : 1;
  }

  /** Whether Reduced Motion & Flash Relief mode is active on the director. */
  get reducedMotion(): boolean {
    return this.#reducedMotion;
  }

  /** Tones down camera jolts and bright combat flashes when Reduced Motion is active. */
  setReducedMotion(reduced: boolean): void {
    this.#reducedMotion = reduced;
  }

  /** Clears queued delayed effects and tracked projectile flight vectors. */
  clear(): void {
    this.#later.length = 0;
    this.#beams.clear();
    this.#shotDirs.clear();
    this.#burstTick = -1;
    this.#damageBursts = 0;
  }

  /** Shows what was waiting for its moment. Call once a frame with the seconds since the last. */
  update(seconds: number): void {
    for (let i = this.#later.length - 1; i >= 0; i--) {
      const waiting = this.#later[i];
      if (waiting === undefined) continue;
      waiting.wait -= seconds;
      if (waiting.wait > 0) continue;
      this.#later.splice(i, 1);
      waiting.show();
    }
  }

  onEvent(event: SimEvent): void {
    // Relic drafts happen between expedition stages without an island field.
    if (event.type === 'relicDrafted') {
      const spot = this.#lookup.islandCentre?.(_at) ?? this.#lookup.ship?.(_at) ?? null;
      const x = spot?.x ?? 22;
      const z = spot?.z ?? 22;
      this.#refraction?.triggerRelicDraft(x, z);
      this.#shimmer(x, z, 2.8, REFRACTION_COLOURS.brassGold);
      this.#emitFlashLight(x, 2.2, z, REFRACTION_COLOURS.brassGold, 22, 18, 0.55);
      return;
    }
    if (!('island' in event) || event.island !== this.#island) return;
    if (event.tick !== this.#burstTick) {
      this.#burstTick = event.tick;
      this.#damageBursts = 0;
    }
    const cap = typeof this.#particles.capacity === 'number' ? this.#particles.capacity : 1408;
    const busyThreshold = Math.max(
      Math.floor(BUSY * this.#load),
      Math.floor(cap * (0.3 + 0.25 * this.#load)),
    );
    const busy = this.#particles.count > busyThreshold;
    const maxDamageBursts = Math.max(3, Math.round(14 * this.#load));
    switch (event.type) {
      case 'squadLanded':
      case 'allyReinforced': {
        const lx = toFloat(event.at.x);
        const lz = toFloat(event.at.y);
        const colour = event.type === 'allyReinforced' ? 0x6ce5ff : team(event.owner);
        this.#impact(lx, lz, 2.4, colour);
        this.#lookup.flashLight?.(lx, 1.4, lz, colour, 15, 13, 0.34);
        break;
      }
      case 'teamBondBurst': {
        const bx = toFloat(event.at.x);
        const bz = toFloat(event.at.y);
        this.#ring(bx, bz, 5.5, 0xffe27a, 0.7);
        this.#ring(bx, bz, 3.6, 0x6ce5ff, 0.55);
        this.#lookup.flashLight?.(bx, 1.8, bz, 0xffe27a, 22, 16, 0.45);
        for (const id of event.healedUnits) {
          const at = this.#lookup.unit(id, _at);
          if (at !== null) motes(this.#particles, at.x, at.z, 0.35, 3, MENDING, 0.8);
        }
        break;
      }
      case 'unitDamaged': {
        if (busy || this.#damageBursts >= maxDamageBursts) break;
        this.#damageBursts += 1;
        const at = this.#lookup.unit(event.unit, _at);
        if (at !== null) {
          this.#sparks(
            at.x,
            at.y,
            at.z,
            Math.max(1, Math.round(3 * this.#load)),
            0xffe2b0,
            2.2,
            0.1,
          );
        }
        break;
      }
      case 'unitMended': {
        // A pulse round the mender herself, such as Sol Maren's Radiance, is
        // a power's: its own show draws the pulse. Here, gold and green motes
        // rise from everyone it put right.
        if (event.unit === event.target) {
          if (busy) break;
          for (const id of event.units) {
            const at = this.#lookup.unit(id, _at);
            if (at === null) continue;
            motes(this.#particles, at.x, at.z, 0.3, 2, DAWN, 0.7);
            motes(this.#particles, at.x, at.z, 0.3, 2, MENDING, 0.7);
          }
          break;
        }
        // A mend comes down on the mender's friends: a soft ring as wide as
        // the mend, a glow at the mender, and motes rising from everyone it
        // put right.
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const reach = this.#lookup.mendReach(event.unitType) ?? 1.5;
        this.#ring(x, z, reach / 0.9, MENDING, 0.55);
        const mender = this.#lookup.unit(event.unit, _at);
        if (mender !== null) {
          flash(this.#particles, mender.x, mender.y, mender.z, 0.9, MENDING, 2.4, 0.25);
        }
        if (busy) break;
        for (const id of event.units) {
          const at = this.#lookup.unit(id, _at);
          if (at !== null) motes(this.#particles, at.x, at.z, 0.3, 3, MENDING, 0.7);
        }
        break;
      }
      case 'unitDied': {
        if (event.cause === 'faded') {
          // A phantom's time is up: it thins into a few pale motes that drift away.
          motes(
            this.#particles,
            toFloat(event.at.x),
            toFloat(event.at.y),
            0.3,
            busy ? 2 : 5,
            PHANTOM,
            1.1,
          );
          break;
        }
        if (event.cause === 'retreated') {
          // A raider is plucked into the sky. A garrison troop walks back into its hall.
          if (this.#lookup.walksHome(event.unit)) break;
          this.#streak(toFloat(event.at.x), toFloat(event.at.y), team(event.owner));
        } else if (event.cause !== 'fell' && !busy && this.#damageBursts < maxDamageBursts) {
          this.#damageBursts += 1;
          this.#puffs(toFloat(event.at.x), 0.15, toFloat(event.at.y), 3, 0.5, DUST, 0.5);
        }
        break;
      }
      case 'structureDamaged': {
        if (busy || this.#damageBursts >= maxDamageBursts) break;
        this.#damageBursts += 1;
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        // Chips fly from somewhere on its face, about as high as a soldier strikes.
        const random = this.#particles.random;
        const x = _at.x + (random() - 0.5) * size.width;
        const z = _at.z + (random() - 0.5) * size.depth;
        const y = Math.min(size.height * 0.5, 0.4 + random() * 0.7);
        this.#sparks(x, y, z, 2, 0xffd9a0, 2, 0.08);
        this.#puffs(x, y, z, 1, 0.35, STONE_DUST, 0.35);
        break;
      }
      case 'structureDestroyed': {
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        this.#collapse(_at.x, _at.z, size.width, size.depth, size.height);
        const isHeart = event.structureType === 'starheart';
        if (!size.wall) {
          this.#lookup.scorch?.(
            _at.x,
            _at.z,
            Math.max(1.2, Math.max(size.width, size.depth) * 0.65),
            isHeart,
          );
        }
        if (isHeart) {
          // Heartfall: a luminous golden-azure shockwave, soaring starshard motes, and a deep tremor.
          const hx = _at.x;
          const hz = _at.z;
          flash(this.#particles, hx, size.height * 0.65, hz, 4.8, STARHEART_GOLD, 6, 0.36);
          this.#lookup.flashLight?.(hx, size.height * 0.85, hz, STARHEART_GOLD, 7.2, 22, 0.55);
          this.#ring(hx, hz, 6.2, STARHEART_GOLD, 0.55);
          this.#later.push({
            wait: 0.16,
            show: () => this.#ring(hx, hz, 8.6, 0x7be6ff, 0.65),
          });
          this.#later.push({
            wait: 0.09,
            show: () => this.#ring(hx, hz, 4.8, 0xa8e6ff, 0.45),
          });
          this.#sparks(hx, size.height * 0.5, hz, busy ? 14 : 28, STARHEART_GOLD, 7.5, 0.18);
          if (!busy) motes(this.#particles, hx, hz, 1.8, 16, 0xa8e6ff, 2.2);
          this.#lookup.flashLight?.(hx, size.height * 0.7, hz, STARHEART_GOLD, 42, 28, 0.95);
          this.#jolt(hx, hz, 1);
        } else {
          // A piece of wall going down is not felt. A tower is, across the island.
          const bulk = Math.max(size.width, size.depth) * 0.08 + size.height * 0.04;
          if (!size.wall) {
            this.#lookup.flashLight?.(
              _at.x,
              Math.max(1.0, size.height * 0.45),
              _at.z,
              0xffc078,
              18,
              15,
              0.46,
            );
          }
          this.#jolt(_at.x, _at.z, size.wall ? 0.2 : Math.min(0.85, 0.3 + bulk));
        }
        if (!busy && !size.wall) {
          const dirAngle =
            event.toppleDirection === null
              ? this.#particles.random() * Math.PI * 2
              : angleToRadians(event.toppleDirection);
          this.#sparkShower(
            _at.x,
            Math.max(0.45, Math.min(1.6, size.height * 0.4)),
            _at.z,
            Math.cos(dirAngle),
            Math.sin(dirAngle),
            isHeart ? 14 : 8,
            isHeart ? STARHEART_GOLD : 0xffb86c,
            isHeart ? 6.8 : 4.8,
          );
        }
        // Blocks and beams fly out as it comes down, where the machine can afford them.
        this.#debris.fall({
          x: _at.x,
          z: _at.z,
          width: size.width,
          depth: size.depth,
          height: size.height,
          topple: event.toppleDirection === null ? null : angleToRadians(event.toppleDirection),
          wall: size.wall,
          structureType: event.structureType,
        });
        break;
      }
      case 'unitCrossedWall': {
        const fromX = toFloat(event.from.x);
        const fromZ = toFloat(event.from.y);
        const toX = toFloat(event.to.x);
        const toZ = toFloat(event.to.y);
        if (event.way === 'blink') {
          this.#vanish(fromX, fromZ);
          this.#appear(toX, toZ, busy);
        } else if (!busy) {
          // Dust where the pole is planted, and again where the feet come down.
          this.#puffs(fromX, 0.1, fromZ, 3, 0.45, DUST, 0.5);
          this.#later.push({
            wait: (event.landTick - event.tick) / TICKS_PER_SECOND,
            show: () => this.#puffs(toX, 0.1, toZ, 4, 0.55, DUST, 0.55),
          });
        }
        break;
      }
      case 'squadReleased': {
        // The Siege Tortoise has fallen and the squad inside climbs out: dust
        // from the wreck, and a ring in the colour of the seat that sent them,
        // so a player reads at once whose troops these are.
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        this.#ring(x, z, 1.7, team(event.owner), 0.45);
        if (!busy) this.#puffs(x, 0.3, z, 6, 0.8, DUST, 0.6);
        break;
      }
      case 'structureCompleted':
      case 'structureRebuilt': {
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        const reach = Math.max(size.width, size.depth);
        this.#shimmer(_at.x, _at.z, reach, GOLD);
        // A Starheart that is finished has taken its Warden up a tier: the
        // whole stronghold sees it.
        if (event.type === 'structureCompleted' && event.structureType === 'starheart') {
          this.#ascend(_at.x, _at.z, reach, size.height);
        }
        break;
      }
      case 'structureWindup': {
        // A structure that pulses shows its wind-up: light gathers in toward
        // it from the edge of its reach, for as long as its ring takes to come
        // down, so a raider sees how far the wave will go. One that gathers
        // light before a heavy shot shows that gathering. The Starheart does both.
        const windup = WINDUP_LOOKS[event.structureType];
        const reach = this.#lookup.pulseReach?.(event.structureType) ?? windup?.reach ?? null;
        const gather = GATHER_LOOKS[event.structureType];
        if (reach === null && gather === undefined) break;
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        const seconds = Math.max(0.1, (event.strikeTick - event.tick) / TICKS_PER_SECOND);
        if (gather !== undefined) {
          this.#gather(_at.x, size.height * gather.at, _at.z, seconds, gather.colour);
        }
        if (reach !== null) {
          const colour = windup?.colour ?? PULSE_COLOURS.repulsorWave ?? DEFAULT_PULSE;
          closingRing(this.#particles, _at.x, _at.z, reach / 0.9, colour, seconds);
          this.#lookup.telegraph?.(_at.x, _at.z, reach, seconds, colour, 'pulse');
        }
        break;
      }
      case 'pulseStruck': {
        // The wave: a ring of light racing out to the edge of its reach, a
        // flash at its heart, and the dust it drives before it.
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const radius = toFloat(event.radius);
        const colour = PULSE_COLOURS[event.visual] ?? DEFAULT_PULSE;
        // The line of a ring is at nine tenths of its size.
        this.#ring(x, z, radius / 0.9, colour, 0.4);
        flash(this.#particles, x, 0.9, z, radius * 0.9, colour, 3.5, 0.22);
        this.#lookup.flashLight?.(
          x,
          1.2,
          z,
          colour,
          event.visual === 'starheartPulse' ? 28 : 18,
          Math.max(10, radius * 2.5),
          0.42,
        );
        if (!busy) {
          dustCrown(this.#particles, x, z, 0.8, radius * 2.2, 14, DUST);
          const heading = this.#particles.random() * Math.PI * 2;
          this.#sparkShower(x, 0.55, z, Math.cos(heading), Math.sin(heading), 8, colour, 4.6);
        }
        if (event.visual === 'starheartPulse') {
          // The heart of the stronghold answers: a second, white ring on the
          // heels of the first, and sparks of star gold rising from its crystal.
          this.#later.push({
            wait: 0.1,
            show: () => this.#ring(x, z, (radius * 0.8) / 0.9, 0xffffff, 0.35),
          });
          if (!busy) motes(this.#particles, x, z, 1.2, 10, STARHEART_GOLD, 1.6);
        }
        this.#jolt(x, z, 0.3);
        break;
      }
      case 'unitKnockedBack': {
        if (busy) break;
        // Dust torn up where its feet left the ground, dragged the way it was thrown.
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const way = angleToRadians(event.direction);
        const speed = Math.min(6, toFloat(event.speed) * 0.5);
        for (let i = 0; i < 3; i++) {
          this.#particles.dust({
            x,
            y: 0.15,
            z,
            vx: Math.cos(way) * speed * (0.5 + i * 0.25),
            vy: 0.5,
            vz: Math.sin(way) * speed * (0.5 + i * 0.25),
            size: 0.35,
            grow: 1.1,
            life: 0.5 + i * 0.1,
            colour: DUST,
            alpha: 0.5,
            drag: 3,
          });
        }
        break;
      }
      case 'paragonRevived': {
        // The Sanctum gives its Paragon back: light gathers, and it stands in a ring of its seat's colour.
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        closingRing(this.#particles, x, z, 2.6, GOLD, 0.45);
        this.#later.push({
          wait: 0.4,
          show: () => {
            flash(this.#particles, x, 1, z, 2.2, GOLD, 4, 0.3);
            this.#ring(x, z, 2.8, team(event.player), 0.6);
            motes(this.#particles, x, z, 0.9, 10, GOLD, 1.4);
          },
        });
        break;
      }
      case 'lootTaken': {
        // What the store held leaves it as a stream of light, up to the raiders' ship.
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        const colour = LOOT_COLOURS[event.resource] ?? GOLD;
        const ship = this.#lookup.ship?.(_ship) ?? null;
        const random = this.#particles.random;
        const count = busy ? 4 : 9;
        for (let i = 0; i < count; i++) {
          const x = _at.x + (random() - 0.5) * size.width * 0.7;
          const z = _at.z + (random() - 0.5) * size.depth * 0.7;
          const y = 0.4 + random() * size.height * 0.5;
          const life = 0.7 + random() * 0.5;
          this.#particles.light({
            x,
            y,
            z,
            // Toward the ship when there is one. Straight up when there is not.
            vx: ship === null ? 0 : (ship.x - x) / life,
            vy: ship === null ? 9 + random() * 4 : (ship.y - y) / life,
            vz: ship === null ? 0 : (ship.z - z) / life,
            size: 0.2 + random() * 0.12,
            grow: 0.02,
            life,
            colour,
            bright: 3.2,
          });
        }
        break;
      }
      case 'sigilEarned': {
        // The raiders mark a Sigil with a celebratory golden flare cascade from their ship.
        const ship = this.#lookup.ship?.(_ship) ?? null;
        if (ship === null) break;
        const sx = ship.x;
        const sy = ship.y + FLARE_HEIGHT;
        const sz = ship.z;
        flash(this.#particles, sx, sy, sz, 5.4, GOLD, 5.5, 0.38);
        this.#lookup.flashLight?.(sx, sy, sz, GOLD, 5.2, 16, 0.42);
        this.#sparks(sx, sy, sz, busy ? 12 : 26, GOLD, 7.5, 0.17);
        this.#later.push({
          wait: 0.14,
          show: () => this.#sparks(sx, sy + 0.6, sz, busy ? 6 : 14, 0xffffff, 5.2, 0.12),
        });
        this.#later.push({
          wait: 0.24,
          show: () => this.#sparks(sx, sy + 1.1, sz, busy ? 5 : 12, 0x7ee6ff, 6.0, 0.13),
        });
        this.#jolt(sx, sz, 0.22);
        break;
      }
      case 'raidEnded': {
        // Choreographed 3D Victory Starfire Fireworks Cascade on 1-3 Sigil victories.
        if (event.sigils.length === 0) break;
        const ship = this.#lookup.ship?.(_ship) ?? null;
        const cx = ship !== null ? ship.x : 22;
        const cy = ship !== null ? ship.y + FLARE_HEIGHT + 1.4 : 11.5;
        const cz = ship !== null ? ship.z : 22;
        const totalRuin = event.sigils.length >= 3 || event.reason === 'ruin';
        const burstCount = this.#reducedMotion ? 1 : totalRuin ? 5 : 3;
        const palette = [GOLD, 0x7ee6ff, 0xffe494, 0x7bf0a8, 0xd89eff];
        for (let i = 0; i < burstCount; i += 1) {
          const wait = i * 0.28;
          const angle = i * 2.09 + 0.35;
          const spread = i === 0 ? 0 : totalRuin ? 4.8 : 3.2;
          const bx = cx + Math.cos(angle) * spread;
          const by = cy + (i % 2 === 0 ? 1.8 : 3.1);
          const bz = cz + Math.sin(angle) * spread;
          const col = palette[i % palette.length] ?? GOLD;
          this.#later.push({
            wait,
            show: () => {
              this.#emitFlash(bx, by, bz, totalRuin ? 4.8 : 3.4, col, 4.6, 0.38);
              this.#emitFlashLight(bx, by, bz, col, 18, 18, 0.45);
              this.#sparks(bx, by, bz, busy ? 10 : totalRuin ? 26 : 18, col, 7.2, 0.15);
              this.#sparks(bx, by, bz, busy ? 5 : 12, 0xffffff, 4.6, 0.11);
            },
          });
        }
        break;
      }
      case 'trapSprung': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const look = TRAP_LOOKS[event.structureType];
        const reach = this.#lookup.trapReach?.(event.structureType) ?? 2.5;
        this.#lookup.telegraph?.(x, z, reach, 0.35, look?.colour ?? 0xffa45c, 'pulse');
        if (look?.kind === 'charge') {
          // A heavy blast: a hot flash, two rings racing out to its reach, a
          // spray of sparks and a crown of earth, and the ground shakes.
          flash(this.#particles, x, 0.6, z, reach * 0.9, look.colour, 4.5, 0.25);
          this.#ring(x, z, reach / 0.9, look.colour, 0.4);
          this.#later.push({
            wait: 0.08,
            show: () => this.#ring(x, z, (reach * 0.7) / 0.9, 0xfff0d8, 0.3),
          });
          this.#sparks(x, 0.3, z, busy ? 8 : 18, 0xffc080, 5, 0.16);
          if (!busy) dustCrown(this.#particles, x, z, 0.4, reach * 2.4, 16, DUST);
          this.#jolt(x, z, 0.55);
          break;
        }
        if (look?.kind === 'cage') {
          // The cage opens: a cold flash, a ring of spectral light running out
          // to where its phantoms stand, and pale motes rising from the bars.
          // The phantoms themselves come out of the air as they are drawn.
          flash(this.#particles, x, 0.7, z, reach * 0.8, look.colour, 3.2, 0.3);
          this.#ring(x, z, reach / 0.9, look.colour, 0.5);
          this.#later.push({
            wait: 0.15,
            show: () => this.#ring(x, z, (reach * 0.55) / 0.9, 0xeafffa, 0.35),
          });
          motes(this.#particles, x, z, reach * 0.5, busy ? 6 : 14, look.colour, 1.2);
          break;
        }
        if (look?.kind === 'whirl') {
          // The wind takes hold: a ring closes in from its reach, and dust is
          // torn up all round. The whirl that follows is the zone's weather.
          closingRing(this.#particles, x, z, reach / 0.9, look.colour, 0.45);
          this.#ring(x, z, 1.2, look.colour, 0.3);
          if (!busy) dustCrown(this.#particles, x, z, reach * 0.6, -reach * 1.2, 12, DUST);
          break;
        }
        this.#ring(x, z, 1.8, 0xffb070, 0.35);
        this.#sparks(x, 0.3, z, 10, 0xffc080, 3, 0.14);
        break;
      }
      case 'coneStruck': {
        // A breath, a wind or a burst rolls out over the ground it struck,
        // from wherever it left its source: a flyer's is up in the air.
        fan(
          this.#particles,
          toFloat(event.from.x),
          Math.max(0.3, toFloat(event.from.z)),
          toFloat(event.from.y),
          angleToRadians(event.direction),
          toFloat(event.length),
          toFloat(event.width),
          FAN_LOOKS[event.visual] ?? DEFAULT_FAN,
          busy,
        );
        break;
      }
      case 'chainStruck': {
        const look = ARC_LOOKS[event.visual] ?? DEFAULT_ARC;
        const links = event.links;
        this.#chain(links, look, busy);
        // Lightning flickers: it strikes again a moment later, along a new path.
        if (look.again > 0) {
          this.#later.push({ wait: look.again, show: () => this.#chain(links, look, true) });
        }
        break;
      }
      case 'structureWoke': {
        // A defense that lay in wait breaks out of the ground: earth is thrown
        // up round its foot, and a ring of its light warns whoever woke it.
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        const { x, z } = _at;
        const across = Math.max(size.width, size.depth);
        dustCrown(this.#particles, x, z, across * 0.35, across * 1.3 + 0.8, 12, DUST);
        this.#ring(x, z, across + 1.4, WAKING, 0.5);
        flash(this.#particles, x, 0.4, z, across * 1.2, WAKING, 3, 0.3);
        this.#jolt(x, z, 0.18);
        break;
      }
      case 'projectileFired': {
        // A beam that strikes at once, such as the Sunlance's, is drawn as a
        // stroke. It is drawn a frame later, once the world that counts the
        // strike has been seen, so that it shows how far the beam has grown.
        const beam = ARC_LOOKS[event.visual];
        if (beam !== undefined && event.landTick <= event.tick) {
          const link = { unit: 0, from: event.from, at: event.to };
          const source = event.source;
          const shot = event.projectile;
          this.#beams.set(shot, link);
          this.#later.push({
            wait: 0,
            show: () => {
              this.#beams.delete(shot);
              const look = focusedLook(beam, this.#lookup.focus?.(source) ?? 0);
              this.#chain([link], look, busy);
            },
          });
          break;
        }
        const fromX = toFloat(event.from.x);
        const fromZ = toFloat(event.from.y);
        const toX = toFloat(event.to.x);
        const toZ = toFloat(event.to.y);
        const toY = toFloat(event.to.z);
        const moveDx = toX - fromX;
        const moveDz = toZ - fromZ;
        const moveLen = Math.hypot(moveDx, moveDz);
        if (event.landTick > event.tick) {
          this.#trackShotDirection(
            event.projectile,
            moveLen > 1e-4 ? moveDx / moveLen : 1,
            moveLen > 1e-4 ? moveDz / moveLen : 0,
          );
          const tele = PROJECTILE_TELEGRAPHS[event.visual];
          if (tele !== undefined && (tele.groundOnly !== true || toY <= 1)) {
            const flightSec = Math.max(0.15, (event.landTick - event.tick) / TICKS_PER_SECOND);
            this.#lookup.telegraph?.(toX, toZ, tele.radius, flightSec, tele.colour, tele.kind);
          }
        }
        // A power's shot that does not leave from its caster, such as the
        // wreckage Isolde Wren hurls, shows where it leaves.
        const power = this.#powers.get(event.visual);
        if (power !== undefined) {
          const fromY = toFloat(event.from.z);
          showPowerFired(this.#tools, power, fromX, fromY, fromZ, busy);
          break;
        }
        // A rapid gun shows each shot leave its muzzle in a quick flash.
        const look = SHOT_LOOKS[event.visual];
        if (look?.muzzle === undefined) break;
        // The flash is where the barrel ends, out along the shot's way.
        const along = look.muzzle.ahead / Math.max(1e-6, moveLen);
        const x = fromX + moveDx * along;
        const y = toFloat(event.from.z);
        const z = fromZ + moveDz * along;
        const size = look.muzzle.size;
        this.#particles.light({
          x,
          y,
          z,
          size,
          grow: size,
          life: 0.09,
          colour: look.colour,
          bright: 3.4,
        });
        if (!busy) this.#sparks(x, y, z, 2, look.colour, 2.6, 0.08);
        break;
      }
      case 'structureModeSet': {
        // Its Warden switched how it fights: a ring of light round it, and
        // light rising from its head, higher for a mode that watches the sky.
        const size = this.#lookup.structure(event.structure, _at);
        if (size === null) break;
        const look = MODE_LOOKS[event.mode] ?? DEFAULT_MODE;
        const across = Math.max(size.width, size.depth);
        this.#ring(_at.x, _at.z, (across * 0.75) / 0.9, look.colour, 0.5);
        flash(
          this.#particles,
          _at.x,
          size.height * 0.8,
          _at.z,
          across * 0.4,
          look.colour,
          2.6,
          0.25,
        );
        motes(
          this.#particles,
          _at.x,
          _at.z,
          across * 0.3,
          busy ? 4 : 10,
          look.colour,
          size.height * look.rise,
        );
        break;
      }
      case 'projectileLanded': {
        const x = toFloat(event.at.x);
        const y = Math.max(0.05, toFloat(event.at.z));
        const z = toFloat(event.at.y);
        const shotDir = this.#shotDirs.get(event.projectile);
        this.#shotDirs.delete(event.projectile);
        const sparkDx = shotDir?.dx ?? 1;
        const sparkDz = shotDir?.dz ?? 0;
        const look = SHOT_LOOKS[event.visual];
        const colour = look?.haloColour ?? look?.colour ?? 0xfff0c8;
        // A power's shot, such as the thrown boulder, comes down with a show of its own.
        const power = this.#powers.get(event.visual);
        if (power !== undefined && showPowerLanding(this.#tools, power, x, z, busy)) {
          if (!busy && HEAVY_SPARK_SHOTS.has(event.visual)) {
            this.#sparkShower(x, Math.max(0.25, y), z, sparkDx, sparkDz, 9, colour, 5.2);
          }
          break;
        }
        // A beam draws its own glow where it lands.
        if (ARC_LOOKS[event.visual] !== undefined) break;
        const shotColour = look?.colour ?? 0xfff0c8;
        if (look?.burst !== undefined) {
          this.#burst(x, y, z, look.burst, shotColour, busy);
          if (!busy && HEAVY_SPARK_SHOTS.has(event.visual) && y <= 1) {
            this.#sparkShower(x, Math.max(0.25, y), z, sparkDx, sparkDz, 8, shotColour, 4.8);
          }
          break;
        }
        if (busy) break;
        if (HEAVY_SPARK_SHOTS.has(event.visual)) {
          this.#sparkShower(x, Math.max(0.25, y), z, sparkDx, sparkDz, 8, shotColour, 4.6);
        } else {
          this.#sparks(x, y, z, 4, shotColour, 2.4, 0.1);
        }
        this.#particles.light({
          x,
          y,
          z,
          size: 0.5,
          grow: 1.1,
          life: 0.16,
          colour: shotColour,
          bright: 2.5,
        });
        break;
      }
      case 'shotBlocked': {
        // A shot broke on a Hardlight Wall. A beam that it stopped ends at the
        // wall, not at what it was aimed at.
        const beam = this.#beams.get(event.projectile);
        if (beam !== undefined) beam.at = event.at;
        this.#shotDirs.delete(event.projectile);
        this.#blocked(toFloat(event.at.x), toFloat(event.at.z), toFloat(event.at.y), busy);
        break;
      }
      case 'shotBent': {
        // A wind took a shot in flight: streaks of wind blow past it the way
        // the wind goes. The shot's own turn is drawn from the state.
        if (busy) break;
        this.#bent(
          toFloat(event.at.x),
          toFloat(event.at.z),
          toFloat(event.at.y),
          angleToRadians(event.direction),
        );
        break;
      }
      case 'paragonPowerUsed': {
        const from = { x: toFloat(event.from.x), z: toFloat(event.from.y) };
        const aim = event.at === null ? from : { x: toFloat(event.at.x), z: toFloat(event.at.y) };
        const middle = this.#lookup.unit(event.unit, _at);
        const caster = event.unit;
        const pTele = PARAGON_TELEGRAPHS[event.power];
        if (pTele !== undefined && this.#powers.get(event.power) !== undefined) {
          const spot = pTele.atAim === true ? aim : from;
          this.#lookup.telegraph?.(
            spot.x,
            spot.z,
            pTele.radius,
            pTele.duration ?? 0.6,
            pTele.colour,
            pTele.kind,
          );
        }
        this.#power(event.power, event.player, from, aim, {
          size: 0.6,
          height: middle === null ? 1.2 : Math.max(0.6, middle.y * 2),
          holds: () => this.#lookup.steady(caster),
          busy,
        });
        break;
      }
      case 'paragonDashed': {
        // She is gone from one spot and at the other in an instant: a streak
        // of lightning between them, and a crackle on all she struck.
        const middle = this.#lookup.unit(event.unit, _at);
        const y = middle === null ? DASH_HEIGHT : Math.max(0.35, middle.y);
        const rule = this.#powers.get(event.power)?.behaviour ?? '';
        const look = DASH_LOOKS[rule] ?? DEFAULT_DASH;
        const leap = rule === 'tempestRun';
        const from = { x: toFloat(event.from.x), z: toFloat(event.from.y) };
        const to = { x: toFloat(event.to.x), z: toFloat(event.to.y) };
        this.#dash(from, to, y, look, leap, busy);
        for (const id of event.struck) {
          const unit = this.#lookup.unit(id, _struck);
          const structure = unit === null ? this.#lookup.structure(id, _struck) : null;
          if (unit === null && structure === null) continue;
          const height = structure === null ? _struck.y * 2 : Math.min(2, structure.height * 0.6);
          const atY = structure === null ? _struck.y : height * 0.6;
          // A small arc jumps to it off her line, and the struck one crackles.
          const near = nearestOnLine(from, to, _struck.x, _struck.z);
          this.#arcs?.strike(near.x, y, near.z, _struck.x, atY, _struck.z, ARC_STRUCK, look.colour);
          flash(this.#particles, _struck.x, atY, _struck.z, 0.9, look.colour, 3, 0.18);
          crackle(this.#particles, _struck.x, height, _struck.z, busy ? 3 : 7);
        }
        break;
      }
      case 'invocationCast': {
        const at = { x: toFloat(event.at.x), z: toFloat(event.at.y) };
        const heading = event.direction === null ? null : angleToRadians(event.direction);
        const invTele = INVOCATION_TELEGRAPHS[event.invocation];
        if (invTele !== undefined && this.#powers.get(event.invocation) !== undefined) {
          this.#lookup.telegraph?.(
            at.x,
            at.z,
            invTele.radius,
            invTele.duration ?? 0.6,
            invTele.colour,
            invTele.kind,
          );
        }
        this.#power(event.invocation, event.player, at, at, { ...NO_CASTER, busy, heading });
        break;
      }
      case 'wardenPowerUsed': {
        // Used on a building, or on a spot of the ground.
        const structureId = event.structure;
        const size = structureId === null ? null : this.#lookup.structure(structureId, _at);
        if (size !== null && structureId !== null) {
          const at = { x: _at.x, z: _at.z };
          this.#power(event.power, event.player, at, at, {
            size: Math.max(size.width, size.depth),
            height: size.height,
            holds: () => this.#lookup.structureStanding?.(structureId) ?? true,
            busy,
          });
        } else if (event.at !== null) {
          const at = { x: toFloat(event.at.x), z: toFloat(event.at.y) };
          this.#power(event.power, event.player, at, at, { ...NO_CASTER, busy });
        }
        break;
      }
      case 'skyDropLanded': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const colour = SKY_DROP_COLOURS[event.kind] ?? GOLD;
        this.#ring(x, z, 2.2, colour, 0.55);
        this.#sparks(x, 0.4, z, 10, colour, 4.5, 0.14);
        if (!busy) this.#puffs(x, 0.25, z, 5, 0.65, DUST, 0.5);
        this.#jolt(x, z, 0.35);
        break;
      }
      case 'skyDropClaimed': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const colour = SKY_DROP_COLOURS[event.kind] ?? GOLD;
        this.#ring(x, z, 2.6, colour, 0.5);
        this.#shimmer(x, z, 1.8, colour);
        this.#sparks(x, 0.5, z, 14, colour, 5.5, 0.16);
        this.#emitJolt(x, z, 0.28);
        break;
      }
      case 'comboTriggered': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const radius = Math.max(2.5, toFloat(event.radius));
        this.#refraction?.triggerCombo(event.kind, x, z, radius);
        if (event.kind === 'singularity') {
          closingRing(this.#particles, x, z, radius * 1.15, REFRACTION_COLOURS.aetherCyan, 0.35);
          this.#emitFlash(x, 1.1, z, radius * 0.9, REFRACTION_COLOURS.voidIndigo, 4.4, 0.3);
          this.#later.push({
            wait: 0.24,
            show: () => {
              this.#ring(x, z, radius * 1.25, REFRACTION_COLOURS.aetherCyan, 0.55);
              if (!busy)
                motes(this.#particles, x, z, radius * 0.65, 14, REFRACTION_COLOURS.aetherCyan, 1.8);
            },
          });
          this.#emitFlashLight(x, 1.6, z, REFRACTION_COLOURS.aetherCyan, 34, radius * 3.2, 0.65);
          this.#emitJolt(x, z, 0.72);
        } else if (event.kind === 'arcOverload') {
          this.#ring(x, z, radius * 1.1, REFRACTION_COLOURS.stormBlue, 0.45);
          this.#emitFlash(x, 1.2, z, radius * 0.85, REFRACTION_COLOURS.stormWhite, 4.8, 0.24);
          let prevX = x;
          let prevY = 1.1;
          let prevZ = z;
          for (const id of event.affected) {
            const unitPos = this.#lookup.unit(id, _struck);
            const structSize = unitPos === null ? this.#lookup.structure(id, _struck) : null;
            if (unitPos === null && structSize === null) continue;
            const targetY =
              structSize === null ? Math.max(0.5, _struck.y) : structSize.height * 0.6;
            this.#arcs?.strike(
              prevX,
              prevY,
              prevZ,
              _struck.x,
              targetY,
              _struck.z,
              ARC_STRUCK,
              REFRACTION_COLOURS.stormBlue,
            );
            crackle(this.#particles, _struck.x, targetY, _struck.z, busy ? 2 : 5);
            prevX = _struck.x;
            prevY = targetY;
            prevZ = _struck.z;
          }
          this.#emitFlashLight(x, 1.8, z, REFRACTION_COLOURS.stormBlue, 30, radius * 3.0, 0.55);
          this.#emitJolt(x, z, 0.62);
        } else {
          // firestormSweep
          this.#ring(x, z, radius * 1.15, REFRACTION_COLOURS.emberOrange, 0.58);
          this.#emitFlash(x, 0.9, z, radius * 0.95, REFRACTION_COLOURS.emberGold, 4.5, 0.32);
          if (!busy) {
            this.#sparks(x, 0.5, z, 18, REFRACTION_COLOURS.emberOrange, 6.2, 0.16);
            motes(this.#particles, x, z, radius * 0.75, 14, REFRACTION_COLOURS.emberGold, 2.0);
          }
          this.#lookup.scorch?.(x, z, Math.min(4.2, radius * 0.65), true);
          this.#emitFlashLight(x, 1.5, z, REFRACTION_COLOURS.emberOrange, 32, radius * 3.0, 0.62);
          this.#emitJolt(x, z, 0.65);
        }
        break;
      }
      case 'perfectWard': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const radius = 3.8;
        this.#refraction?.triggerPerfectWard(x, z, radius);
        this.#ring(x, z, radius * 1.2, REFRACTION_COLOURS.brassGold, 0.5);
        this.#later.push({
          wait: 0.09,
          show: () => this.#ring(x, z, radius * 0.72, 0xffffff, 0.34),
        });
        this.#emitFlash(x, 1.2, z, 2.8, REFRACTION_COLOURS.brassHighlight, 5.0, 0.28);
        this.#sparks(x, 0.8, z, busy ? 8 : 16, REFRACTION_COLOURS.brassGold, 5.4, 0.14);
        if (!busy) {
          motes(this.#particles, x, z, 1.35, 10, REFRACTION_COLOURS.brassHighlight, 1.8);
        }
        this.#emitFlashLight(x, 1.8, z, REFRACTION_COLOURS.brassGold, 28, 16, 0.48);
        this.#emitJolt(x, z, 0.44);
        break;
      }
      case 'bossPhaseShift': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const palette =
          BOSS_REFRACTION_PALETTE[event.bossId] ?? BOSS_REFRACTION_PALETTE.verdantWarden;
        this.#refraction?.triggerBossPhaseShift(
          event.bossId,
          x,
          z,
          event.phase,
          event.weakPointExposed,
        );
        if (event.weakPointExposed) {
          this.#ring(x, z, 4.8, REFRACTION_COLOURS.brassGold, 0.55);
          if (!busy) motes(this.#particles, x, z, 1.6, 12, REFRACTION_COLOURS.brassHighlight, 2.2);
          this.#emitFlashLight(x, 2.4, z, REFRACTION_COLOURS.brassGold, 22, 16, 0.42);
        } else {
          const reach = event.phase === 3 ? 8.5 : 6.4;
          this.#ring(x, z, reach, palette.primary, 0.68);
          this.#emitFlash(x, 2.2, z, reach * 0.72, palette.primary, 5.5, 0.36);
          this.#later.push({
            wait: 0.12,
            show: () => this.#ring(x, z, reach * 0.82, palette.accent, 0.52),
          });
          if (event.phase === 3) {
            this.#later.push({
              wait: 0.24,
              show: () => {
                this.#ring(x, z, reach * 1.12, 0xffffff, 0.58);
                this.#emitFlash(x, 2.6, z, reach * 0.55, GOLD, 6.2, 0.3);
              },
            });
          }
          if (!busy) {
            dustCrown(this.#particles, x, z, 1.4, reach * 1.5, 16, DUST);
            this.#sparks(x, 1.8, z, 22, palette.accent, 7.0, 0.18);
            motes(this.#particles, x, z, 2.2, event.phase === 3 ? 18 : 12, palette.primary, 2.6);
          }
          this.#emitFlashLight(x, 2.8, z, palette.primary, 38, 26, 0.78);
          this.#emitJolt(x, z, event.phase === 3 ? 0.88 : 0.58);
        }
        break;
      }
      case 'chainTopple': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const heading = angleToRadians(event.direction);
        this.#refraction?.triggerChainTopple(x, z, 3.6);
        this.#ring(x, z, 3.4, REFRACTION_COLOURS.stoneRim, 0.46);
        if (!busy) {
          dustCrown(this.#particles, x, z, 0.6, 4.4, 12, STONE_DUST);
          this.#sparkShower(
            x,
            0.7,
            z,
            Math.cos(heading),
            Math.sin(heading),
            10,
            REFRACTION_COLOURS.brassGold,
            5.2,
          );
        }
        this.#lookup.scorch?.(x, z, 1.8, false);
        this.#emitJolt(x, z, 0.58);
        break;
      }
      case 'rimCrumble': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const radius = Math.max(1.5, toFloat(event.radius));
        this.#refraction?.triggerRimCrumble(x, z, radius);
        this.#ring(x, z, radius * 1.4, REFRACTION_COLOURS.stoneDust, 0.52);
        dustCrown(this.#particles, x, z, radius * 0.45, radius * 2.2, busy ? 8 : 16, STONE_DUST);
        this.#puffs(x, 0.25, z, busy ? 4 : 8, 0.9, STONE_DUST, 0.68);
        this.#sparks(x, 0.35, z, busy ? 5 : 10, REFRACTION_COLOURS.stoneRim, 4.5, 0.13);
        if (typeof this.#debris.fall === 'function') {
          this.#debris.fall({
            x,
            z,
            width: radius * 1.3,
            depth: radius * 1.3,
            height: 1.4,
            topple: null,
            wall: false,
            structureType: 'rimCrumble',
          });
        }
        this.#lookup.scorch?.(x, z, radius * 0.9, false);
        this.#emitJolt(x, z, 0.68);
        break;
      }
      case 'rallyFlareUsed': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        this.#refraction?.triggerRallyFlare(x, z);
        this.#ring(x, z, 4.0, REFRACTION_COLOURS.brassGold, 0.62);
        this.#streak(x, z, REFRACTION_COLOURS.brassGold);
        this.#later.push({
          wait: 0.22,
          show: () => {
            this.#emitFlash(x, 6.2, z, 3.4, REFRACTION_COLOURS.brassHighlight, 4.8, 0.34);
            this.#sparks(x, 6.2, z, busy ? 8 : 18, REFRACTION_COLOURS.brassGold, 5.8, 0.14);
          },
        });
        this.#emitFlashLight(x, 3.0, z, REFRACTION_COLOURS.brassGold, 24, 18, 0.65);
        this.#emitJolt(x, z, 0.24);
        break;
      }
      case 'biomeHazardPulse': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const radius = Math.max(2.0, toFloat(event.radius));
        this.#refraction?.triggerBiomeHazard(event.kind, x, z, radius);
        if (event.kind === 'tailwindGust') {
          const heading = event.direction === null ? 0 : angleToRadians(event.direction);
          this.#ring(x, z, radius, REFRACTION_COLOURS.windEmerald, 0.55);
          if (!busy) this.#bent(x, 0.8, z, heading);
        } else if (event.kind === 'magmaFissure') {
          this.#ring(x, z, radius, REFRACTION_COLOURS.emberOrange, 0.52);
          this.#sparks(x, 0.35, z, busy ? 5 : 12, REFRACTION_COLOURS.emberOrange, 5.2, 0.14);
          this.#lookup.scorch?.(x, z, Math.min(3.0, radius * 0.55), true);
          this.#emitFlashLight(x, 1.0, z, REFRACTION_COLOURS.emberOrange, 20, radius * 2.5, 0.45);
        } else if (event.kind === 'frostSquall') {
          this.#ring(x, z, radius, REFRACTION_COLOURS.frostIce, 0.58);
          if (!busy)
            motes(this.#particles, x, z, radius * 0.7, 10, REFRACTION_COLOURS.frostPrism, 1.6);
          this.#emitFlashLight(x, 1.2, z, REFRACTION_COLOURS.frostIce, 16, radius * 2.4, 0.45);
        } else {
          // lightningConduit
          this.#arcs?.strike(x, 12, z, x, 0.2, z, ARC_STRUCK, REFRACTION_COLOURS.tempestViolet);
          this.#emitFlash(x, 0.9, z, radius * 0.75, REFRACTION_COLOURS.stormWhite, 4.6, 0.22);
          crackle(this.#particles, x, 1.4, z, busy ? 3 : 8);
          this.#emitFlashLight(x, 2.0, z, REFRACTION_COLOURS.tempestViolet, 26, radius * 2.8, 0.36);
          this.#emitJolt(x, z, 0.32);
        }
        break;
      }
      case 'worldEventTriggered': {
        const x = toFloat(event.at.x);
        const z = toFloat(event.at.y);
        const claimed = event.claimedBy !== null;
        const colour =
          event.kind === 'starheartMeteor'
            ? REFRACTION_COLOURS.aetherCyan
            : REFRACTION_COLOURS.brassGold;
        this.#refraction?.triggerWorldEvent(event.kind, x, z, claimed);
        if (!claimed) {
          closingRing(this.#particles, x, z, 4.6, colour, 0.5);
          this.#emitFlash(x, 1.6, z, 3.8, colour, 5.0, 0.35);
          this.#streak(x, z, colour);
          if (!busy) motes(this.#particles, x, z, 2.0, 14, REFRACTION_COLOURS.brassGold, 2.4);
          this.#emitFlashLight(x, 2.4, z, colour, 32, 22, 0.72);
          this.#emitJolt(x, z, 0.46);
        } else {
          this.#shimmer(x, z, 2.6, REFRACTION_COLOURS.brassGold);
          this.#sparks(x, 0.8, z, busy ? 8 : 16, colour, 5.8, 0.16);
          this.#emitFlashLight(x, 2.0, z, REFRACTION_COLOURS.brassGold, 26, 18, 0.52);
          this.#emitJolt(x, z, 0.28);
        }
        break;
      }
      default:
        break;
    }
  }

  /**
   * Starts a power's show. A power whose rule has none yet gets a plain ring
   * in its caster's colour, so nothing a player does goes unseen.
   */
  #power(
    id: string,
    player: number,
    from: { x: number; z: number },
    aim: { x: number; z: number },
    caster: {
      size: number;
      height: number;
      holds: () => boolean;
      busy: boolean;
      heading?: number | null;
    },
  ): void {
    const facts = this.#powers.get(id);
    const colour = team(player);
    const shown =
      facts !== undefined &&
      showPower(
        this.#tools,
        {
          facts,
          colour,
          x: from.x,
          z: from.z,
          aimX: aim.x,
          aimZ: aim.z,
          size: caster.size,
          height: caster.height,
          holds: caster.holds,
          heading: caster.heading ?? null,
        },
        caster.busy,
      );
    if (!shown) this.#ring(aim.x, aim.z, 3.2, colour, 0.6);
  }

  /** A comet striking the ground: a flash, concentric rings racing outward, motes, and a crown of dust. */
  #impact(x: number, z: number, radius: number, colour: number): void {
    const particles = this.#particles;
    particles.light({
      x,
      y: 0.6,
      z,
      size: radius * 0.9,
      grow: radius * 2.4,
      life: 0.3,
      colour: 0xfff0d0,
      bright: 5,
    });
    this.#ring(x, z, radius * 1.9, colour, 0.5);
    this.#later.push({
      wait: 0.08,
      show: () => this.#ring(x, z, radius * 1.18, GOLD, 0.36),
    });
    dustCrown(particles, x, z, 0.4, 3.6, 12, DUST);
    this.#sparks(x, 0.3, z, 14, 0xffc890, 5.5, 0.14);
    motes(particles, x, z, radius * 0.5, 6, colour, 0.95);
    this.#jolt(x, z, 0.45);
  }

  /**
   * A shot that bursts where it comes down, such as a blast egg: a flash, a
   * ring out to the edge of what it hits, and what it throws up. One that
   * bursts in the air, on a flyer, leaves the ground alone.
   */
  #burst(x: number, y: number, z: number, reach: number, colour: number, busy: boolean): void {
    const particles = this.#particles;
    flash(particles, x, Math.max(0.4, y), z, reach * 1.3, colour, 4, 0.2);
    if (!busy) this.#sparks(x, Math.max(0.3, y), z, 8, colour, 4, 0.11);
    if (y > 1) return;
    // The line of a ring is at nine tenths of its size.
    this.#ring(x, z, reach / 0.9, colour, 0.35);
    if (!busy) this.#puffs(x, 0.2, z, 4, 0.6, DUST, 0.5);
    this.#jolt(x, z, 0.25);
  }

  #trackShotDirection(projectile: number, dx: number, dz: number): void {
    if (this.#shotDirs.size >= MAX_TRACKED_SHOTS) {
      const oldest = this.#shotDirs.keys().next().value;
      if (oldest !== undefined) this.#shotDirs.delete(oldest);
    }
    this.#shotDirs.set(projectile, { dx, dz });
  }

  /** Emits a directional spray of glowing impact sparks fanned along `(dx, dz)`. */
  #sparkShower(
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    count: number,
    colour: number,
    speed: number,
  ): void {
    const particles = this.#particles;
    const random = particles.random;
    const baseAngle = Math.atan2(dz, dx);
    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (random() - 0.5) * 1.3;
      const spreadSpeed = speed * (0.45 + random() * 0.75);
      particles.light({
        x,
        y,
        z,
        vx: Math.cos(angle) * spreadSpeed,
        vy: speed * (0.45 + random() * 0.55),
        vz: Math.sin(angle) * spreadSpeed,
        size: 0.08 + random() * 0.05,
        grow: -0.04,
        life: 0.28 + random() * 0.24,
        colour: i % 3 === 0 ? 0xfff6dc : colour,
        bright: 3.2,
        gravity: 14,
        drag: 1.4,
      });
    }
  }

  /** A building coming down: dust billowing from its whole footprint, and flying chips. */
  #collapse(x: number, z: number, width: number, depth: number, height: number): void {
    const particles = this.#particles;
    const random = particles.random;
    const size = Math.max(width, depth);
    const count = Math.min(22, Math.round(6 + size * size * 1.6));
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const out = Math.sqrt(random());
      const speed = 0.8 + random() * 1.8;
      particles.dust({
        x: x + Math.cos(angle) * out * width * 0.5,
        y: 0.2 + random() * height * 0.45,
        z: z + Math.sin(angle) * out * depth * 0.5,
        vx: Math.cos(angle) * speed,
        vy: 0.4 + random() * 1.1,
        vz: Math.sin(angle) * speed,
        size: 0.6 + random() * 0.4,
        grow: 1.5 + size * 0.5 + random(),
        life: 1.4 + random() * 1.1,
        colour: STONE_DUST,
        alpha: 0.62,
        drag: 1.6,
        gravity: -0.15,
      });
    }
    this.#sparks(x, Math.min(1.2, height * 0.4), z, 10 + Math.round(size * 3), 0xffd6a0, 4.5, 0.12);
    this.#ring(x, z, size * 1.3 + 0.8, 0xffe6c0, 0.45);
  }

  /**
   * One stroke of light for every link of a chain, a glow where each lands
   * and one where the first leaves its structure. `quiet` leaves the sparks out.
   */
  /**
   * A shot breaks on a wall of hardlight: the wall flares where it struck,
   * gold chips fly off it, and a seam of light runs down the wall to the
   * ground, so that a shot stopped high up is seen to meet the wall.
   */
  #blocked(x: number, y: number, z: number, busy: boolean): void {
    const particles = this.#particles;
    flash(particles, x, y, z, 1.5, HARDLIGHT, 3.6, 0.22);
    particles.light({ x, y, z, size: 0.2, grow: 0.5, life: 0.1, colour: 0xffffff, bright: 4 });
    // A ripple runs out over the wall from where it struck.
    particles.light({
      x,
      y,
      z,
      size: 0.3,
      grow: 1.6,
      life: 0.32,
      colour: HARDLIGHT,
      bright: 2.6,
      alpha: 0.9,
      ring: true,
    });
    if (y > SEAM_FROM) this.#arcs?.strike(x, y, z, x, 0.05, z, WALL_SEAM, HARDLIGHT);
    particles.light({
      x,
      y: 0.08,
      z,
      size: 0.4,
      grow: 1.1,
      life: 0.35,
      colour: HARDLIGHT,
      bright: 1.8,
      alpha: 0.6,
      flat: true,
    });
    if (!busy) this.#sparks(x, y, z, 7, HARDLIGHT, 2.8, 0.09);
  }

  /**
   * A wind bends a shot: a few streaks that start just upwind of it and blow
   * on past it, and a faint puff where it was turned. `heading` is the way
   * the wind blows, in radians from east toward north.
   */
  #bent(x: number, y: number, z: number, heading: number): void {
    const particles = this.#particles;
    const random = particles.random;
    // The simulation's north is the world's +z.
    const aheadX = Math.cos(heading);
    const aheadZ = Math.sin(heading);
    for (let s = 0; s < BEND_STREAKS; s++) {
      const across = (s - (BEND_STREAKS - 1) / 2) * 0.35 + (random() - 0.5) * 0.1;
      const startX = x - aheadX * 0.6 - aheadZ * across;
      const startZ = z - aheadZ * 0.6 + aheadX * across;
      const startY = y + (random() - 0.5) * 0.3;
      const speed = 6 + random() * 1.5;
      const life = 0.3 + random() * 0.1;
      for (let k = 0; k < BEND_LIGHTS; k++) {
        particles.light({
          x: startX - aheadX * k * BEND_GAP,
          y: startY,
          z: startZ - aheadZ * k * BEND_GAP,
          vx: aheadX * speed,
          vz: aheadZ * speed,
          size: 0.13 - k * 0.025,
          grow: 0.02,
          life,
          colour: WIND,
          bright: 2.2,
          alpha: 0.85 - k * 0.2,
        });
      }
    }
    particles.dust({
      x,
      y,
      z,
      vx: aheadX * 1.2,
      vz: aheadZ * 1.2,
      size: 0.4,
      grow: 1.1,
      life: 0.5,
      colour: WIND,
      alpha: 0.25,
    });
  }

  #chain(links: ChainLinks, look: ArcLook, quiet: boolean): void {
    const particles = this.#particles;
    links.forEach((link, index) => {
      const colour = arcColour(look, index);
      const fromX = toFloat(link.from.x);
      // The first stroke leaves from its defense, which may hold it a little higher.
      const fromY = toFloat(link.from.z) + (index === 0 ? (look.lift ?? 0) : 0);
      const fromZ = toFloat(link.from.y);
      const x = toFloat(link.at.x);
      const y = toFloat(link.at.z);
      const z = toFloat(link.at.y);
      this.#arcs?.strike(fromX, fromY, fromZ, x, y, z, look, colour, arcBright(look, index));
      // Where it lands: a white-hot point in a glow of its colour.
      particles.light({
        x,
        y,
        z,
        size: look.glow,
        grow: look.glow * 0.45,
        life: look.life * 1.6,
        colour,
        bright: 1.5,
        alpha: 0.5,
      });
      particles.light({
        x,
        y,
        z,
        size: look.glow * 0.22,
        life: look.life,
        colour: 0xffffff,
        bright: 4,
      });
      if (index === 0) {
        particles.light({
          x: fromX,
          y: fromY,
          z: fromZ,
          size: look.glow * 0.7,
          grow: look.glow * 0.3,
          life: look.life * 1.4,
          colour: look.colour,
          bright: 2,
          alpha: 0.6,
        });
      }
      if (!quiet) this.#sparks(x, y, z, 3, colour, 2.6, 0.08);
    });
  }

  /**
   * A dash: a streak of lightning from where the Paragon was to where it is,
   * a flash where it vanished and a brighter one where it stands again, and
   * an afterglow along its line that fades from its start. A leap of a run is
   * lighter: it kicks up less, and does not shake the camera.
   */
  #dash(
    from: { x: number; z: number },
    to: { x: number; z: number },
    y: number,
    look: ArcLook,
    leap: boolean,
    busy: boolean,
  ): void {
    const particles = this.#particles;
    this.#arcs?.strike(from.x, y, from.z, to.x, y, to.z, look);
    // Lightning flickers: it strikes again a moment later, along a new path.
    if (look.again > 0) {
      this.#later.push({
        wait: look.again,
        show: () => this.#arcs?.strike(from.x, y, from.z, to.x, y, to.z, look),
      });
    }
    flash(particles, from.x, y, from.z, look.glow, look.colour, 3, 0.16);
    flash(particles, to.x, y, to.z, look.glow * 1.4, look.colour, 4.5, 0.22);
    ring(particles, to.x, to.z, look.glow * 1.3, look.colour, 0.3);
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const count = Math.min(TRAIL_MOST, Math.floor(length / TRAIL_GAP));
    if (!busy) {
      for (let i = 1; i <= count; i++) {
        const t = i / (count + 1);
        particles.light({
          x: from.x + (to.x - from.x) * t,
          y: y * (0.8 + 0.2 * t),
          z: from.z + (to.z - from.z) * t,
          size: look.width * 2.4,
          grow: look.width,
          // The light near where she set off has faded first.
          life: 0.18 + 0.3 * t,
          colour: TRAIL,
          bright: 1.4,
          alpha: 0.45,
        });
      }
      this.#sparks(to.x, y, to.z, leap ? 4 : 8, look.colour, 3.4, 0.08);
    }
    // She kicks up the ground where she set off and where she stops.
    this.#puffs(from.x, 0.15, from.z, leap ? 1 : 3, 0.45, DUST, 0.4);
    if (!leap) {
      this.#puffs(to.x, 0.15, to.z, 2, 0.5, DUST, 0.4);
      this.#jolt(to.x, to.z, 0.2);
    }
  }

  /**
   * Light drawn in to a point over a wind-up: motes that close on it from all
   * round, a glow that swells there, and a flash as the shot leaves.
   */
  #gather(x: number, y: number, z: number, seconds: number, colour: number): void {
    const particles = this.#particles;
    const random = particles.random;
    for (let wait = 0; wait < seconds - 0.05; wait += 0.12) {
      this.#later.push({
        wait,
        show: () => {
          const share = wait / seconds;
          // The glow at the heart grows as the moment nears.
          particles.light({
            x,
            y,
            z,
            size: 0.3 + share * 0.9,
            life: 0.18,
            colour,
            bright: 2 + share * 2,
          });
          for (let i = 0; i < 3; i++) {
            const angle = random() * Math.PI * 2;
            const rise = (random() - 0.5) * 1.2;
            const out = 1.4 + random() * 0.6;
            const life = 0.35;
            particles.light({
              x: x + Math.cos(angle) * out,
              y: y + rise,
              z: z + Math.sin(angle) * out,
              vx: (-Math.cos(angle) * out) / life,
              vy: -rise / life,
              vz: (-Math.sin(angle) * out) / life,
              size: 0.14,
              grow: 0.04,
              life,
              colour,
              bright: 2.6,
            });
          }
        },
      });
    }
    this.#later.push({
      wait: seconds,
      show: () => flash(particles, x, y, z, 1.4, colour, 4, 0.25),
    });
  }

  /** Bright flecks thrown outward, pulled down by their weight. */
  #sparks(
    x: number,
    y: number,
    z: number,
    count: number,
    colour: number,
    speed: number,
    size: number,
  ): void {
    sparks(this.#particles, x, y, z, count, colour, speed, size);
  }

  /** A few soft puffs of dust. */
  #puffs(
    x: number,
    y: number,
    z: number,
    count: number,
    size: number,
    colour: number,
    alpha: number,
  ): void {
    puffs(this.#particles, x, y, z, count, size, colour, alpha);
  }

  /** A ring of light that races outward over the ground and fades. */
  #ring(x: number, z: number, radius: number, colour: number, life: number): void {
    ring(this.#particles, x, z, radius, colour, life);
  }

  /** Motes of light rising around something newly made. */
  #shimmer(x: number, z: number, size: number, colour: number): void {
    const particles = this.#particles;
    const random = particles.random;
    for (let i = 0; i < 12; i++) {
      const angle = random() * Math.PI * 2;
      const out = size * (0.35 + random() * 0.35);
      particles.light({
        x: x + Math.cos(angle) * out,
        y: 0.2 + random() * 0.6,
        z: z + Math.sin(angle) * out,
        vy: 1.2 + random() * 1.2,
        size: 0.12 + random() * 0.08,
        grow: 0.03,
        life: 0.8 + random() * 0.6,
        colour,
        bright: 3,
      });
    }
    this.#ring(x, z, size * 0.9 + 0.5, colour, 0.5);
  }

  /**
   * A Warden rises a tier: light climbs the Starheart, a wide ring of gold
   * runs out over the stronghold, and a second follows it.
   */
  #ascend(x: number, z: number, size: number, height: number): void {
    const particles = this.#particles;
    flash(particles, x, height * 0.7, z, size * 2.4, GOLD, 5, 0.45);
    motes(particles, x, z, size * 0.7, 18, GOLD, height + 2);
    this.#ring(x, z, size * 2 + 5, GOLD, 0.9);
    this.#later.push({ wait: 0.3, show: () => this.#ring(x, z, size * 2 + 8, 0xffffff, 1.1) });
    this.#jolt(x, z, 0.2);
  }

  /** Where a blink sets off: the light it leaves closes in on itself, and motes drift up. */
  #vanish(x: number, z: number): void {
    const particles = this.#particles;
    const random = particles.random;
    particles.light({ x, y: 0.55, z, size: 1.3, grow: 0.1, life: 0.24, colour: BLINK, bright: 3 });
    for (let i = 0; i < 6; i++) {
      const angle = random() * Math.PI * 2;
      particles.light({
        x: x + Math.cos(angle) * 0.25,
        y: 0.15 + random() * 0.8,
        z: z + Math.sin(angle) * 0.25,
        vy: 1.4 + random() * 1.6,
        size: 0.1 + random() * 0.06,
        grow: 0.02,
        life: 0.35 + random() * 0.3,
        colour: BLINK,
        bright: 3,
      });
    }
  }

  /** Where a blink comes out: a burst of the same light, and a ring over the ground. */
  #appear(x: number, z: number, busy: boolean): void {
    this.#particles.light({
      x,
      y: 0.55,
      z,
      size: 0.25,
      grow: 1.5,
      life: 0.22,
      colour: BLINK,
      bright: 3.5,
    });
    this.#ring(x, z, 1.1, BLINK, 0.3);
    if (!busy) this.#sparks(x, 0.5, z, 6, BLINK, 2.2, 0.09);
  }

  /** A unit flying home: a streak of light going up. */
  #streak(x: number, z: number, colour: number): void {
    for (let i = 0; i < 4; i++) {
      this.#particles.light({
        x,
        y: 0.4 + i * 0.5,
        z,
        vy: 14,
        size: 0.35,
        grow: 0.05,
        life: 0.3 + i * 0.05,
        colour,
        bright: 3,
      });
    }
  }

  /** Emits a camera jolt unless Reduced Motion is active. */
  #emitJolt(x: number, z: number, amount: number): void {
    if (!this.#reducedMotion) this.#jolt(x, z, amount);
  }

  /** Emits a combat flash burst, softening peak brightness when Reduced Motion is active. */
  #emitFlash(
    x: number,
    y: number,
    z: number,
    radius: number,
    colour: number,
    bright: number,
    life: number,
  ): void {
    const scale = this.#reducedMotion ? 0.45 : 1;
    flash(this.#particles, x, y, z, radius, colour, bright * scale, life);
  }

  /** Emits a combat point light flash, softening intensity when Reduced Motion is active. */
  #emitFlashLight(
    x: number,
    y: number,
    z: number,
    colour: number,
    intensity: number,
    distance: number,
    duration: number,
  ): void {
    const scale = this.#reducedMotion ? 0.35 : 1;
    this.#lookup.flashLight?.(x, y, z, colour, intensity * scale, distance, duration);
  }
}

const always = (): boolean => true;
/** For a power that nobody stands and casts: an Invocation, or a Warden's power on the ground. */
const NO_CASTER = { size: 0.6, height: 1.2, holds: always } as const;

function team(player: number): number {
  return TEAM_COLOURS[player % TEAM_COLOURS.length] ?? 0xffffff;
}

/** The point of a line on the ground nearest to a spot. */
function nearestOnLine(
  from: { x: number; z: number },
  to: { x: number; z: number },
  x: number,
  z: number,
): { x: number; z: number } {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = dx * dx + dz * dz;
  const t =
    length < 1e-6 ? 0 : Math.min(1, Math.max(0, ((x - from.x) * dx + (z - from.z) * dz) / length));
  return { x: from.x + dx * t, z: from.z + dz * t };
}
