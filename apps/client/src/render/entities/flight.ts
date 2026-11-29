/**
 * Draws what is in the air: shots on their way, and squads coming down as
 * comets.
 *
 * Every shot is one stretched, glowing bolt pointing the way it flies, and
 * all the shots together are a single drawing command. A comet is a bright
 * head with a trail of fading sparks behind it, and a ring on the ground that
 * tightens around the spot where it will land.
 */
import { angleToRadians, type WorldView } from '@shattersky/protocol';
import { attribute } from 'three/tsl';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { toFloat } from '../coords.ts';
import { HardlightWalls } from '../fx/hardlight.ts';
import type { Particles } from '../fx/particles.ts';
import { GRAVITY, ZONE_LOOKS, startWeather, weatherDue } from '../fx/zone-looks.ts';
import { LAYER_FINE } from '../layers.ts';
import { TEAM_COLOURS } from '../materials/surface.ts';
import { cometFrom } from './skyship-shape.ts';

interface ShotLook {
  readonly colour: number;
  /** Multiplies the colour. Above 1 it is bright enough to bloom. */
  readonly bright: number;
  readonly length: number;
  readonly width: number;
  /** The size of the soft glow around it. 0 for none. */
  readonly halo: number;
  /**
   * How far it bursts where it comes down, in tiles: a flash and a ring out
   * to there. Left out for a shot that only sparks.
   */
  readonly burst?: number;
  /**
   * The quick flash it leaves at the muzzle as it is fired: how large, and how
   * far ahead of where the shot starts the muzzle stands, along its way, in
   * tiles. A defense's shot starts in the middle of its head, and the barrel
   * reaches out from there. Left out for a shot that leaves without a flash.
   */
  readonly muzzle?: { readonly size: number; readonly ahead: number };
  /** The colour of its glow, where it is not the shot's own: a rock held in a violet grip. */
  readonly haloColour?: number;
}

/** How each kind of shot looks, by the `visual` name in the game data. */
export const SHOT_LOOKS: Readonly<Record<string, ShotLook>> = {
  // A Glintshot's arrow of light.
  glintBolt: { colour: 0xa8ecff, bright: 3.2, length: 0.6, width: 0.07, halo: 0.22 },
  // The Bolt Turret's heavy quarrel.
  bolt: { colour: 0xffd9a0, bright: 2.6, length: 1.0, width: 0.1, halo: 0.2 },
  // The Watchspire's ball of Aether.
  spireShot: { colour: 0xb8a6ff, bright: 4.5, length: 0.55, width: 0.2, halo: 0.6 },
  // Orrin Vale's thrown boulder: a lump of pale rock, not a light.
  boulderHurl: { colour: 0xa8977e, bright: 0.9, length: 0.9, width: 0.8, halo: 0 },
  // The Cometcaster's shot: a slow boulder lobbed high, glowing like an ember.
  cometShot: { colour: 0xffa45c, bright: 2.4, length: 1.0, width: 0.62, halo: 1.1 },
  // The Starstrike Invocation: a falling star.
  starstrike: { colour: 0xfff0c0, bright: 7, length: 2.2, width: 0.45, halo: 2.4 },
  // The Thunder Manta's blast egg, dropped straight down: a fat drop of storm light.
  blastEgg: { colour: 0xbfd0ff, bright: 3, length: 0.55, width: 0.36, halo: 0.6, burst: 1.2 },
  // The Flarecaster's lobbed flare: a small hot ball of fire with a wide glow.
  flareShot: { colour: 0xff8a45, bright: 4, length: 0.5, width: 0.24, halo: 0.9, burst: 1.2 },
  // The Stormpiercer's bolt at a flyer: one long, heavy lance of storm light.
  stormBolt: { colour: 0xd4e6ff, bright: 5.5, length: 1.7, width: 0.15, halo: 0.5 },
  // The Star Orrery's shot: a small star lobbed high, bursting where it comes down.
  starRain: { colour: 0xfff2c8, bright: 5, length: 1.2, width: 0.3, halo: 1.3, burst: 1.4 },
  // The Aether Repeater's bolt: a slim dart of deep Aether blue, one after
  // another, each leaving its muzzle in a quick flash.
  repeaterBolt: {
    colour: 0x7fd2ff,
    bright: 4,
    length: 0.8,
    width: 0.07,
    halo: 0.3,
    // Its barrel reaches 1.39 tiles out from the middle of its head (measured from its model).
    muzzle: { size: 0.4, ahead: 1.39 },
  },
  // Isolde Wren's mote of weight: a small violet orb in a wide soft glow.
  gravityMote: { colour: 0xc8aaff, bright: 3.6, length: 0.32, width: 0.3, halo: 0.9 },
  // The wreckage she hurls: a heavy lump of broken stone, held in her violet grip.
  wreckageHurl: {
    colour: 0x9c8f80,
    bright: 0.85,
    length: 1.2,
    width: 1.1,
    halo: 1.5,
    haloColour: GRAVITY,
  },
  // The boulder of her Skyfall: a great dark rock, wrapped in violet as it falls.
  skyfall: {
    colour: 0x8a7f8f,
    bright: 0.9,
    length: 2.6,
    width: 2.2,
    halo: 3.4,
    haloColour: GRAVITY,
  },
};
/** The colour of each lasting area on the ground, by the ability that made it. */
const DEFAULT_SHOT: ShotLook = { colour: 0xfff0c8, bright: 3, length: 0.6, width: 0.1, halo: 0.25 };

/** How high a comet starts, and how far to the side, in tiles. */
const COMET_HEIGHT = 44;
const COMET_SLANT_X = 0.26;
const COMET_SLANT_Z = 0.15;
/** One trail spark for every so many tiles a comet travels. */
const TRAIL_SPACING = 0.9;

const MAX_SHOTS = 256;
/** How many simulation steps a wall of light takes to rise from the ground. */
const WALL_RISE = 9;

/** A pointed bolt one unit long along +Z and one unit thick, fattest near the front. */
function boltGeometry(): BufferGeometry {
  const nose = [0, 0, 0.5];
  const tail = [0, 0, -0.5];
  const ring = [
    [0.5, 0, 0.22],
    [0, 0.5, 0.22],
    [-0.5, 0, 0.22],
    [0, -0.5, 0.22],
  ];
  const points: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = ring[i] ?? nose;
    const b = ring[(i + 1) % 4] ?? nose;
    points.push(...a, ...b, ...nose, ...b, ...a, ...tail);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  return geometry;
}

const FORWARD = new Vector3(0, 0, 1);
const _colour = new Color();
const _at = new Vector3();
const _way = new Vector3();
const _size = new Vector3();
const _turn = new Quaternion();
const _matrix = new Matrix4();
const _comet = { x: 0, y: 0, z: 0 };

export class Flight {
  readonly group = new Group();

  readonly #island: number;
  readonly #particles: Particles;
  readonly #bolts: InstancedMesh;
  readonly #tint: InstancedBufferAttribute;
  readonly #material: MeshBasicNodeMaterial;
  /** Where each comet's head was last frame, so its trail can be laid between. */
  readonly #comets = new Map<number, { x: number; y: number; z: number; seen: number }>();
  #frame = 0;
  /** The stage's time at the last frame, to know how long a zone's weather has had. */
  #lastTime: number | null = null;
  /** What is left over of each zone's weather from earlier frames, by the zone's id. */
  readonly #weather = new Map<number, { share: number; seen: number }>();
  /** The zones that stand as walls of light, such as Sol Maren's Hardlight Wall. */
  readonly #walls = new HardlightWalls();
  /**
   * Where the raider's skyship lets its squads go, when one waits over the
   * island. Comets then leave from there. With no ship they fall out of the sky.
   */
  hatch: { readonly x: number; readonly y: number; readonly z: number } | null = null;

  constructor(island: number, particles: Particles) {
    this.#island = island;
    this.#particles = particles;
    this.group.name = 'flight';

    const geometry = boltGeometry();
    this.#tint = new InstancedBufferAttribute(new Float32Array(MAX_SHOTS * 3), 3);
    this.#tint.setUsage(DynamicDrawUsage);
    geometry.setAttribute('shotTint', this.#tint);
    this.#material = new MeshBasicNodeMaterial();
    this.#material.colorNode = attribute('shotTint', 'vec3');
    // A shot is light, so the haze does not dim it.
    this.#material.fog = false;
    this.#bolts = new InstancedMesh(geometry, this.#material, MAX_SHOTS);
    this.#bolts.name = 'shots';
    this.#bolts.instanceMatrix.setUsage(DynamicDrawUsage);
    this.#bolts.frustumCulled = false;
    this.#bolts.layers.set(LAYER_FINE);
    this.#bolts.count = 0;
    this.#bolts.visible = false;
    this.group.add(this.#bolts);
    this.group.add(this.#walls.mesh);
  }

  /**
   * Places every shot and comet. `blend` runs from 0 (the previous step) to 1
   * (the latest). `time` is the seconds the stage has been running.
   */
  sync(world: WorldView, blend: number, time: number): void {
    // The moment being drawn, in simulation steps.
    const now = world.tick - 1 + blend;
    this.#shots(world, now);
    this.#landings(world, now, time);
    this.#zones(world, now, time);
  }

  /**
   * Draws one shot too small to see in the next picture, when none is in the
   * air, so that the graphics card has its program ready before the first
   * real shot. The next `sync` puts it away again.
   */
  prime(): void {
    this.#walls.prime();
    if (this.#bolts.count > 0) return;
    _matrix.makeScale(1e-6, 1e-6, 1e-6).setPosition(0, -1000, 0);
    this.#bolts.setMatrixAt(0, _matrix);
    this.#tint.setXYZ(0, 0, 0, 0);
    this.#bolts.count = 1;
    this.#bolts.visible = true;
    this.#bolts.instanceMatrix.needsUpdate = true;
    this.#tint.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#bolts.geometry.dispose();
    this.#bolts.dispose();
    this.#material.dispose();
    this.#walls.dispose();
  }

  #shots(world: WorldView, now: number): void {
    let count = 0;
    for (const shot of world.projectiles) {
      if (shot.island !== this.#island) continue;
      if (count >= MAX_SHOTS) break;
      const look = SHOT_LOOKS[shot.visual] ?? DEFAULT_SHOT;
      const span = Math.max(1, shot.landTick - shot.launchTick);
      const p = Math.min(1, Math.max(0, (now - shot.launchTick) / span));
      const fromX = toFloat(shot.from.x);
      const fromY = toFloat(shot.from.z);
      const fromZ = toFloat(shot.from.y);
      const dx = toFloat(shot.to.x) - fromX;
      const dy = toFloat(shot.to.z) - fromY;
      const dz = toFloat(shot.to.y) - fromZ;
      // An arc rises to `apex` above the straight line at the halfway point.
      const apex = toFloat(shot.apex);
      _at.set(fromX + dx * p, fromY + dy * p + apex * 4 * p * (1 - p), fromZ + dz * p);
      // The way it is heading right now: the slope of that same path.
      _way.set(dx, dy + apex * 4 * (1 - 2 * p), dz);
      if (_way.lengthSq() < 1e-8) _way.set(0, 0, 1);
      _way.normalize();
      _turn.setFromUnitVectors(FORWARD, _way);
      _size.set(look.width, look.width, look.length);
      // Drawn so that its nose, not its middle, is where the shot is.
      _at.addScaledVector(_way, -look.length * 0.5);
      _matrix.compose(_at, _turn, _size);
      this.#bolts.setMatrixAt(count, _matrix);
      _colour.setHex(look.colour);
      this.#tint.setXYZ(
        count,
        _colour.r * look.bright,
        _colour.g * look.bright,
        _colour.b * look.bright,
      );
      if (look.halo > 0) {
        _at.addScaledVector(_way, look.length * 0.35);
        const glow = look.haloColour ?? look.colour;
        this.#particles.show(_at.x, _at.y, _at.z, look.halo, glow, 1.1, 0.6);
      }
      count++;
    }
    this.#bolts.count = count;
    this.#bolts.visible = count > 0;
    if (count > 0) {
      this.#bolts.instanceMatrix.needsUpdate = true;
      this.#tint.needsUpdate = true;
    }
  }

  /** Lasting areas on the ground: a ring of light at the edge and a faint glow within. */
  #zones(world: WorldView, now: number, time: number): void {
    const particles = this.#particles;
    // A long wait, such as a tab in the background, does not pour out a zone's weather at once.
    const seconds = this.#lastTime === null ? 0 : Math.min(0.1, Math.max(0, time - this.#lastTime));
    this.#lastTime = time;
    const frame = this.#frame;
    this.#walls.begin(time);
    for (const zone of world.zones) {
      if (zone.island !== this.#island) continue;
      const x = toFloat(zone.at.x);
      const z = toFloat(zone.at.y);
      const radius = toFloat(zone.radius);
      const look = ZONE_LOOKS[zone.ability];
      const colour = look?.colour ?? TEAM_COLOURS[zone.owner % 4] ?? 0xffffff;
      // It swells open as it starts and sinks away as it ends.
      const opened = Math.min(1, Math.max(0, (now - zone.startTick) / 6));
      const closing = Math.min(1, Math.max(0, (zone.endTick - now) / 10));
      const show = opened * closing;
      const breath = 1 + Math.sin(time * 2.4 + zone.id) * 0.03;
      // The ring's bright edge sits at nine tenths of its drawn size.
      particles.show(
        x,
        0.07,
        z,
        (radius / 0.9) * opened * breath,
        colour,
        1.4,
        0.6 * show,
        true,
        true,
      );
      particles.show(x, 0.06, z, radius * 1.15, colour, 0.8, 0.3 * show, true, false);
      // A wall rises from the ground as the zone opens, and thins away as it ends.
      if (look?.wall !== undefined) {
        const risen = Math.min(1, Math.max(0, (now - zone.startTick) / WALL_RISE));
        this.#walls.add(x, z, radius, look.wall, colour, closing, risen, zone.id);
      }
      if (look === undefined || look.weather === 'none') continue;
      const kept = this.#weather.get(zone.id) ?? { share: 0, seen: frame };
      const due = weatherDue(look.weather, radius, seconds, show, kept.share);
      kept.share = due.share;
      kept.seen = frame;
      this.#weather.set(zone.id, kept);
      const heading = zone.direction === null ? 0 : angleToRadians(zone.direction);
      startWeather(particles, look, x, z, radius, heading, due.count);
    }
    this.#walls.end();
    for (const [id, kept] of this.#weather) if (kept.seen !== frame) this.#weather.delete(id);
  }

  #landings(world: WorldView, now: number, time: number): void {
    const frame = ++this.#frame;
    const particles = this.#particles;
    for (const landing of world.landings) {
      if (landing.island !== this.#island) continue;
      const span = Math.max(1, landing.landTick - landing.launchTick);
      const p = Math.min(1, Math.max(0, (now - landing.launchTick) / span));
      const left = 1 - p;
      const groundX = toFloat(landing.at.x);
      const groundZ = toFloat(landing.at.y);
      if (this.hatch !== null) cometFrom(this.hatch, groundX, groundZ, p, _comet);
      else {
        _comet.x = groundX + left * COMET_HEIGHT * COMET_SLANT_X;
        _comet.y = left * COMET_HEIGHT + 0.5;
        _comet.z = groundZ + left * COMET_HEIGHT * COMET_SLANT_Z;
      }
      const { x, y, z } = _comet;
      const team = TEAM_COLOURS[landing.owner % TEAM_COLOURS.length] ?? 0xffffff;

      // The head: a white-hot core in a wide warm glow.
      particles.show(x, y, z, 2.6, 0xffc98a, 1.4, 0.55);
      particles.show(x, y, z, 0.95, 0xfff6e0, 6, 1);

      // The trail: sparks left behind along the way it came since last frame.
      let last = this.#comets.get(landing.id);
      if (last === undefined) {
        last = { x, y, z, seen: frame };
        this.#comets.set(landing.id, last);
      }
      const moved = Math.hypot(x - last.x, y - last.y, z - last.z);
      const sparks = Math.min(8, Math.floor(moved / TRAIL_SPACING));
      for (let i = 0; i < sparks; i++) {
        const t = (i + particles.random()) / sparks;
        particles.light({
          x: last.x + (x - last.x) * t + (particles.random() - 0.5) * 0.4,
          y: last.y + (y - last.y) * t + (particles.random() - 0.5) * 0.4,
          z: last.z + (z - last.z) * t + (particles.random() - 0.5) * 0.4,
          vy: 0.6,
          size: 0.9 + particles.random() * 0.5,
          grow: 0.15,
          life: 0.55 + particles.random() * 0.35,
          colour: i % 3 === 0 ? team : 0xffc27a,
          bright: 2.2,
          alpha: 0.8,
        });
      }
      if (sparks > 0) {
        last.x = x;
        last.y = y;
        last.z = z;
      }
      last.seen = frame;

      // The mark on the ground: a ring in the raider's colour that tightens as the comet nears.
      const pulse = 1 + Math.sin(time * 12) * 0.05;
      particles.show(
        groundX,
        0.07,
        groundZ,
        (1.3 + left * 1.6) * pulse,
        team,
        1.8,
        0.85,
        true,
        true,
      );
      particles.show(groundX, 0.07, groundZ, 1.1, team, 0.9, 0.25 + p * 0.4, true, false);
    }
    for (const [id, comet] of this.#comets) if (comet.seen !== frame) this.#comets.delete(id);
  }
}
