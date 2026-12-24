/**
 * A raider's skyship, put on screen.
 *
 * While an island is being raided, the raider's ship waits off its shoulder
 * on the side that faces the raider's own island. It flies in as the scout
 * begins, the squads' comets leave from under its keel, and it flies home
 * when the raid is over. Its shape and its path are in `skyship-shape.ts`.
 *
 * The ship is for the eye only. Nothing in the game depends on it.
 */
import {
  abs,
  attribute,
  clamp,
  color,
  dot,
  float,
  max,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  smoothstep,
  texture,
  uniform,
  uv,
} from 'three/tsl';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  type Texture,
  Vector3,
} from 'three/webgpu';
import type { WorldView } from '@shattersky/protocol';
import type { ConvertedSkyship } from '../assets/model-convert.ts';
import type { ModelLibrary } from '../assets/models.ts';
import type { Particles } from '../fx/particles.ts';
import { clothColour, TEAM_COLOURS, type SurfaceLibrary } from '../materials/surface.ts';
import { SHOULDER_REACH } from '../terrain/island-shape.ts';
import {
  BOW_LANTERN,
  ENGINE,
  HATCH,
  PORT_ROTOR,
  STARBOARD_ROTOR,
  STERN_LANTERN,
  THRUSTER_RING,
  buildLanternShape,
  buildRotorShape,
  buildSkyship,
  buildThrusterRingShape,
  neighbourOf,
  paintCloth,
  skyshipPose,
  stationFor,
  stepAway,
  type ShipPose,
  type ShipShape,
  type Station,
} from './skyship-shape.ts';

/** How far beyond the island's wooded shoulder the ship waits. */
const BEYOND_SHOULDER = 3;
/** Taller than anything: the shared material draws a mesh only up to its `built` height. */
const WHOLE = 1e6;

const _cloth = new Color();
const _engine = new Vector3();
const _lantern = new Vector3();

const _heroTeamSample = uniform(new Color());
const _heroPulseSample = uniform(0);
export type HeroTeamUniform = typeof _heroTeamSample;
export type HeroPulseUniform = typeof _heroPulseSample;

/**
 * Builds the 0-draw-call TSL Flagship Skyship Hero Material: pairs the PBR hull
 * texture with a sun-kissed gilded + team-heraldic Fresnel rim sheen and a
 * pulsing cyan-gold Aether thruster bounce along the stern nacelle.
 */
export function createHeroSkyshipMaterial(
  map: Texture | undefined,
  teamColor: HeroTeamUniform,
  pulse: HeroPulseUniform,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  material.colorNode =
    map !== undefined ? texture(map, uv()).rgb.mul(0.95) : attribute('color', 'vec3');
  material.roughness = 0.62;
  material.metalness = 0.28;

  const ndotv = abs(dot(normalView, positionViewDirection));
  const rim = pow(max(clamp(ndotv, 0, 1).oneMinus(), float(1e-5)), float(2.8));
  const gildedRim = mix(color(0xffdf9e), teamColor.rgb, float(0.38)).mul(rim.mul(0.46));

  // Soft Aether-cyan propulsion bounce washing the stern underside near ENGINE (z = -3.4).
  const sternMask = smoothstep(float(0.6), float(3.8), positionLocal.z.negate());
  const lowerMask = smoothstep(float(-2.2), float(0.8), positionLocal.y).oneMinus();
  const engineBounce = color(0x6ce5ff).mul(sternMask.mul(lowerMask).mul(pulse).mul(0.55));

  material.emissiveNode = gildedRim.add(engineBounce);
  return material;
}

function shapeGeometry(shape: ShipShape): { geometry: BufferGeometry; colours: BufferAttribute } {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(shape.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(shape.normals, 3));
  const colours = new BufferAttribute(shape.colours, 3);
  geometry.setAttribute('color', colours);
  geometry.setAttribute('surface', new BufferAttribute(shape.surfaces, 1));
  geometry.setAttribute('paint', new BufferAttribute(shape.paints, 3));
  geometry.computeBoundingSphere();
  return { geometry, colours };
}

function initSurfaceMesh(mesh: Mesh): void {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.flash = 0;
  mesh.userData.built = WHOLE;
  mesh.userData.weave = -1;
  mesh.userData.tier = 0;
  mesh.userData.damage = 0;
}

export class Skyship {
  readonly group = new Group();

  readonly #particles: Particles;
  readonly #shape: ShipShape;
  readonly #mesh: Mesh;
  readonly #portRotor: Mesh;
  readonly #starboardRotor: Mesh;
  readonly #thrusterRing: Mesh;
  readonly #bowLantern: Mesh;
  readonly #sternLantern: Mesh;
  readonly #geometries: BufferGeometry[] = [];
  readonly #colours: BufferAttribute;
  readonly #pose: ShipPose = { x: 0, y: 0, z: 0, yaw: 0, roll: 0 };
  readonly #hatch = new Vector3();
  #models: ModelLibrary | undefined;
  #heroMesh: Mesh | null = null;
  #heroMaterial: MeshStandardNodeMaterial | null = null;
  readonly #heroTeamColor = uniform(new Color(0xf4cd78));
  readonly #heroPulse = uniform(0.85);
  #requestedHero = false;
  #disposed = false;
  #island = -1;
  #owner = 0;
  /** Where the other Wardens' islands float, as the far view draws them. */
  #homes: readonly { readonly x: number; readonly z: number }[] = [];
  #centreX = 0;
  #centreZ = 0;
  #standOff = 0;
  #station: Station | null = null;
  /** 1 is out of sight, 0 is waiting at its station. */
  #away = 1;
  #leaving = false;
  /** The raider whose colour the cloth is painted in. */
  #raider = -1;
  /** True until the first frame after an island came on screen. */
  #first = true;
  #rotorAngle = 0;
  #exhaustCarry = 0;

  constructor(library: SurfaceLibrary, particles: Particles, models?: ModelLibrary) {
    this.#particles = particles;
    this.#models = models;
    this.#shape = buildSkyship();
    const material = library.material({ space: 'object' });
    const hull = shapeGeometry(this.#shape);
    this.#colours = hull.colours;
    this.#geometries.push(hull.geometry);
    this.#mesh = new Mesh(hull.geometry, material);
    this.#mesh.name = 'skyship';
    initSurfaceMesh(this.#mesh);

    const rotorGeo = shapeGeometry(buildRotorShape()).geometry;
    const ringGeo = shapeGeometry(buildThrusterRingShape()).geometry;
    const lanternGeo = shapeGeometry(buildLanternShape()).geometry;
    this.#geometries.push(rotorGeo, ringGeo, lanternGeo);

    this.#portRotor = new Mesh(rotorGeo, material);
    this.#portRotor.name = 'skyship:portRotor';
    this.#portRotor.position.set(PORT_ROTOR.x, PORT_ROTOR.y, PORT_ROTOR.z);
    initSurfaceMesh(this.#portRotor);

    this.#starboardRotor = new Mesh(rotorGeo, material);
    this.#starboardRotor.name = 'skyship:starboardRotor';
    this.#starboardRotor.position.set(STARBOARD_ROTOR.x, STARBOARD_ROTOR.y, STARBOARD_ROTOR.z);
    initSurfaceMesh(this.#starboardRotor);

    this.#thrusterRing = new Mesh(ringGeo, material);
    this.#thrusterRing.name = 'skyship:thrusterRing';
    this.#thrusterRing.position.set(THRUSTER_RING.x, THRUSTER_RING.y, THRUSTER_RING.z);
    initSurfaceMesh(this.#thrusterRing);

    this.#bowLantern = new Mesh(lanternGeo, material);
    this.#bowLantern.name = 'skyship:bowLantern';
    this.#bowLantern.position.set(BOW_LANTERN.x, BOW_LANTERN.y, BOW_LANTERN.z);
    initSurfaceMesh(this.#bowLantern);

    this.#sternLantern = new Mesh(lanternGeo, material);
    this.#sternLantern.name = 'skyship:sternLantern';
    this.#sternLantern.position.set(STERN_LANTERN.x, STERN_LANTERN.y, STERN_LANTERN.z);
    initSurfaceMesh(this.#sternLantern);

    this.group.name = 'skyship';
    this.group.add(
      this.#mesh,
      this.#portRotor,
      this.#starboardRotor,
      this.#thrusterRing,
      this.#bowLantern,
      this.#sternLantern,
    );
    this.group.visible = false;
  }

  /** Replaces the backing ModelLibrary when quality presets switch, detaching old hero buffers first. */
  setModels(models: ModelLibrary): void {
    this.#detachHero();
    this.#models = models;
    this.#requestedHero = false;
  }

  /**
   * Where squads leave the ship, or null when no ship waits over the island.
   * The vector is the ship's own: read it, do not keep it.
   */
  get hatch(): Vector3 | null {
    return this.group.visible && !this.#leaving ? this.#hatch : null;
  }

  /** The middle of the ship, or null when none waits over the island. */
  centre(out: Vector3): Vector3 | null {
    if (!this.group.visible || this.#leaving) return null;
    return out.copy(this.group.position);
  }

  /**
   * Chooses the island the ship is drawn over. Any ship that was there is
   * gone. `homes` are the places of the neighbouring islands in the far view:
   * a raider's ship comes from one of them and goes back to it.
   */
  place(
    island: number,
    owner: number,
    centreX: number,
    centreZ: number,
    rimRadius: number,
    homes: readonly { readonly x: number; readonly z: number }[],
  ): void {
    this.#island = island;
    this.#owner = owner;
    this.#homes = homes;
    this.#centreX = centreX;
    this.#centreZ = centreZ;
    this.#standOff = rimRadius + SHOULDER_REACH + BEYOND_SHOULDER;
    this.#station = null;
    this.#away = 1;
    this.#leaving = false;
    this.#first = true;
    this.group.visible = false;
  }

  /** `time` is the seconds the stage has been running. */
  sync(world: WorldView, seconds: number, time: number): void {
    const raid = world.raids.find((r) => r.island === this.#island && r.phase !== 'ended');
    const raider = raid?.attackers[0];
    if (raid !== undefined && raider !== undefined) {
      if (this.#heroMesh === null && !this.#requestedHero) {
        this.#tryLoadHero();
      }
      if (this.#station === null || raider !== this.#raider) {
        // Every island has its own ground, so the simulation does not say where
        // one lies from another. The far view does: each other seat has a neighbour.
        const home =
          this.#homes[neighbourOf(raider, this.#owner) % Math.max(1, this.#homes.length)];
        this.#station = stationFor(
          this.#centreX,
          this.#centreZ,
          this.#standOff,
          home?.x ?? this.#centreX + 1,
          home?.z ?? this.#centreZ,
        );
      }
      if (raider !== this.#raider) {
        this.#raider = raider;
        clothColour(TEAM_COLOURS[raider % TEAM_COLOURS.length] ?? 0xffffff, _cloth);
        paintCloth(this.#shape, _cloth);
        this.#colours.needsUpdate = true;
        this.#heroTeamColor.value.copy(_cloth);
      }
      // A ship that was already there when the island came on screen is simply there.
      if (this.#first) this.#away = 0;
      this.#leaving = false;
    } else if (this.#station !== null) {
      this.#leaving = true;
    }
    this.#first = false;
    const station = this.#station;
    if (station === null) return;
    this.#away = stepAway(this.#away, seconds, !this.#leaving);
    if (this.#leaving && this.#away >= 1) {
      this.#station = null;
      this.group.visible = false;
      return;
    }

    const pose = skyshipPose(station, this.#away, this.#leaving, time, this.#pose);
    this.group.visible = true;
    this.group.position.set(pose.x, pose.y, pose.z);
    this.group.rotation.set(0, pose.yaw, pose.roll, 'YXZ');

    // Counter-rotating propellers spin faster while cruising and hum steadily at station.
    const thrust = 0.55 + this.#away * 0.45;
    this.#heroPulse.value = (0.72 + Math.sin(time * 4.4) * 0.18) * thrust;
    this.#rotorAngle += seconds * (7.5 + this.#away * 12);
    this.#portRotor.rotation.z = this.#rotorAngle;
    this.#starboardRotor.rotation.z = -this.#rotorAngle;
    // Shimmering crystal thruster ring slowly turns and breathes around the stern engine.
    this.#thrusterRing.rotation.z = -time * (1.8 + this.#away * 3.4);
    this.#thrusterRing.scale.setScalar(1 + Math.sin(time * 4.4) * 0.045);

    // Hanging lanterns sway gently in the high-altitude breeze.
    const sway = Math.sin(time * 2.1) * 0.14;
    const pitch = Math.cos(time * 1.65) * 0.08 + this.#away * 0.25;
    this.#bowLantern.rotation.set(pitch, 0, sway);
    this.#bowLantern.position.y = BOW_LANTERN.y + Math.sin(time * 2.4) * 0.03;
    this.#sternLantern.rotation.set(pitch * 0.7, 0, -sway * 0.85);
    this.#sternLantern.position.y = STERN_LANTERN.y + Math.sin(time * 2.4 + 1.2) * 0.03;

    this.group.updateMatrixWorld();
    this.#hatch.set(HATCH.x, HATCH.y, HATCH.z).applyMatrix4(this.group.matrixWorld);

    // The engine's light, stronger while the ship is under way.
    _engine.set(ENGINE.x, ENGINE.y, ENGINE.z).applyMatrix4(this.group.matrixWorld);
    this.#particles.show(_engine.x, _engine.y, _engine.z, 2.3, 0x8fe2ff, 1.65, 0.52 * thrust);
    this.#particles.show(_engine.x, _engine.y, _engine.z, 0.85, 0xe8fbff, 4.2, 0.92 * thrust);

    // Gentle streaming aether thruster wake & golden sparks trailing from the stern engine.
    const cap = typeof this.#particles.capacity === 'number' ? this.#particles.capacity : 1408;
    if (this.#particles.count < cap * 0.65) {
      const rate = 4.5 + this.#away * 7.5;
      this.#exhaustCarry = Math.min(2, this.#exhaustCarry + seconds * rate);
      const random = this.#particles.random;
      const backX = -Math.sin(pose.yaw);
      const backZ = -Math.cos(pose.yaw);
      while (this.#exhaustCarry >= 1) {
        this.#exhaustCarry -= 1;
        const speed = 1.6 + this.#away * 2.4 + random() * 0.9;
        const spark = random() < 0.45;
        if (spark) {
          this.#particles.light({
            x: _engine.x + (random() - 0.5) * 0.35,
            y: _engine.y + (random() - 0.5) * 0.25,
            z: _engine.z + (random() - 0.5) * 0.35,
            vx: backX * speed + (random() - 0.5) * 0.55,
            vy: 0.15 + (random() - 0.4) * 0.4,
            vz: backZ * speed + (random() - 0.5) * 0.55,
            size: 0.14 + random() * 0.12,
            grow: 0.04,
            life: 0.75 + random() * 0.45,
            colour: random() < 0.68 ? 0x8be9ff : 0xffe494,
            bright: 2.2,
            alpha: 0.78 * thrust,
            drag: 0.45,
          });
        } else {
          this.#particles.dust({
            x: _engine.x + (random() - 0.5) * 0.4,
            y: _engine.y + (random() - 0.5) * 0.25,
            z: _engine.z + (random() - 0.5) * 0.4,
            vx: backX * (speed * 0.85) + (random() - 0.5) * 0.35,
            vy: 0.22 + random() * 0.25,
            vz: backZ * (speed * 0.85) + (random() - 0.5) * 0.35,
            size: 0.45 + random() * 0.35,
            grow: 1.35,
            life: 1.15 + random() * 0.5,
            colour: 0xd9f2ff,
            alpha: 0.22 * thrust,
            drag: 0.55,
          });
        }
      }
    }

    // Soft warm glow halos on the swaying bow and stern lanterns.
    const flicker = 0.85 + Math.sin(time * 7.3) * 0.12;
    _lantern.set(0, -0.46, 0).applyMatrix4(this.#bowLantern.matrixWorld);
    this.#particles.show(_lantern.x, _lantern.y, _lantern.z, 0.9, 0xffd57a, 1.6, 0.55 * flicker);
    _lantern.set(0, -0.46, 0).applyMatrix4(this.#sternLantern.matrixWorld);
    this.#particles.show(_lantern.x, _lantern.y, _lantern.z, 0.8, 0xffc966, 1.4, 0.45 * flicker);
  }

  dispose(): void {
    this.#disposed = true;
    this.#detachHero();
    this.group.removeFromParent();
    for (const geometry of this.#geometries) geometry.dispose();
    this.#geometries.length = 0;
  }

  #tryLoadHero(): void {
    const models = this.#models;
    if (models === undefined) return;
    this.#requestedHero = true;
    const existing = models.skyship?.() ?? null;
    if (existing !== null) {
      this.#attachHero(existing);
      return;
    }
    const pending = models.loadSkyshipOnDemand?.();
    if (pending === undefined) return;
    void pending.then(
      (hero) => {
        if (this.#disposed || hero === null || this.#models !== models) return;
        this.#attachHero(hero);
      },
      () => undefined,
    );
  }

  #attachHero(hero: ConvertedSkyship): void {
    this.#detachHero();
    const material = createHeroSkyshipMaterial(hero.map, this.#heroTeamColor, this.#heroPulse);
    const mesh = new Mesh(hero.geometry, material);
    mesh.name = 'skyship:hero';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.#heroMesh = mesh;
    this.#heroMaterial = material;
    this.#setStandInVisible(false);
    // Keep the animated Aether crystal thruster ring visible and spinning behind the hero stern!
    this.#thrusterRing.visible = true;
  }

  #detachHero(): void {
    if (this.#heroMesh !== null) {
      this.#heroMesh.removeFromParent();
      this.#heroMesh = null;
    }
    if (this.#heroMaterial !== null) {
      this.#heroMaterial.dispose();
      this.#heroMaterial = null;
    }
    this.#setStandInVisible(true);
  }

  #setStandInVisible(visible: boolean): void {
    this.#mesh.visible = visible;
    this.#portRotor.visible = visible;
    this.#starboardRotor.visible = visible;
    this.#thrusterRing.visible = visible;
    this.#bowLantern.visible = visible;
    this.#sternLantern.visible = visible;
  }
}
