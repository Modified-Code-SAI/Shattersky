/**
 * Draws what the simulation holds as simple shapes: blocks for structures,
 * capsules for units, glowing balls for comets and shots.
 *
 * It only ever reads the world and the events. Movement is blended between
 * the last two ticks so it looks smooth at any frame rate.
 */
import type { DataIndex, StructureCategory } from '@shattersky/data';
import type {
  LandingView,
  ProjectileView,
  SimEvent,
  StructureView,
  UnitView,
  WorldView,
} from '@shattersky/protocol';
import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  RingGeometry,
  SphereGeometry,
  type Scene,
} from 'three/webgpu';
import { lerp, toFloat, toYaw } from './coords.ts';

const CATEGORY_COLOURS: Record<StructureCategory, number> = {
  core: 0xf2c14e,
  defense: 0xc9614f,
  resource: 0x5f8fc4,
  army: 0x8d68bd,
  wall: 0xb9b2a4,
  trap: 0x5a5a5a,
};

const UNIT_COLOURS: Record<string, number> = {
  kindling: 0xff8a3c,
  glintshot: 0x4fd3ea,
  cragback: 0x8c7867,
};

const RUBBLE = new Color(0x4b443d);
const WHITE = new Color(0xffffff);

const BOX = new BoxGeometry(1, 1, 1);
const CONE = new ConeGeometry(0.5, 1, 6);
const GEM = new OctahedronGeometry(0.5, 0);
const BALL = new SphereGeometry(0.5, 16, 12);
const FLAT_RING = new RingGeometry(0.82, 1, 48);

interface StructureShape {
  readonly group: Group;
  readonly material: MeshStandardMaterial;
  readonly colour: Color;
  readonly top: Mesh | null;
  /** Where the top piece rests. */
  readonly topY: number;
  /** 1 right after a hit, fading to 0. */
  flash: number;
  /** 0 standing, 1 fully collapsed. */
  collapse: number;
}

interface UnitShape {
  readonly group: Group;
  readonly material: MeshStandardMaterial;
  previousX: number;
  previousZ: number;
  /** 1 at the start of an attack, fading to 0. */
  lunge: number;
}

interface Effect {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  readonly life: number;
  readonly size: number;
  age: number;
}

export class EntityView {
  readonly #scene: Scene;
  readonly #data: DataIndex;
  readonly #island: number;
  readonly #structures = new Map<number, StructureShape>();
  readonly #units = new Map<number, UnitShape>();
  readonly #comets = new Map<number, { comet: Mesh; marker: Mesh }>();
  readonly #shots = new Map<number, Mesh>();
  readonly #effects: Effect[] = [];
  /** False when something else draws the structures. */
  drawStructures = true;

  /** Shows the entities of one island. */
  constructor(scene: Scene, data: DataIndex, island: number) {
    this.#scene = scene;
    this.#data = data;
    this.#island = island;
  }

  /** Remembers where every unit stands. Call just before each simulation step. */
  capture(world: WorldView): void {
    for (const unit of world.units) {
      const shape = this.#units.get(unit.id);
      if (shape === undefined) continue;
      shape.previousX = toFloat(unit.pos.x);
      shape.previousZ = toFloat(unit.pos.y);
    }
  }

  /** Reacts to something that happened in the simulation. */
  onEvent(event: SimEvent): void {
    switch (event.type) {
      case 'structureDamaged': {
        const shape = this.#structures.get(event.structure);
        if (shape !== undefined) shape.flash = 1;
        break;
      }
      case 'unitAttacked': {
        const shape = this.#units.get(event.unit);
        if (shape !== undefined) shape.lunge = 1;
        break;
      }
      case 'squadLanded':
        if (event.island === this.#island) {
          this.#burst(toFloat(event.at.x), toFloat(event.at.y), 3.2, 0.5, 0xffe2a8);
        }
        break;
      case 'structureDestroyed': {
        const shape = this.#structures.get(event.structure);
        if (shape !== undefined) {
          this.#burst(shape.group.position.x, shape.group.position.z, 5, 0.8, 0xffffff);
        }
        break;
      }
      default:
        break;
    }
  }

  /**
   * Brings the shapes in line with the world. `blend` runs from 0 (the
   * previous tick) to 1 (the latest tick). `seconds` is the time since the
   * last frame.
   */
  update(world: WorldView, blend: number, seconds: number, time: number): void {
    if (this.drawStructures) this.#syncStructures(world, seconds, time);
    this.#syncUnits(world, blend, seconds);
    this.#syncComets(world, blend, time);
    this.#syncShots(world, blend);
    this.#runEffects(seconds);
  }

  /** Removes everything, for a fresh match. */
  clear(): void {
    for (const shape of this.#structures.values()) this.#discard(shape.group);
    for (const shape of this.#units.values()) this.#discard(shape.group);
    for (const shape of this.#comets.values()) this.#discard(shape.comet, shape.marker);
    for (const shot of this.#shots.values()) this.#discard(shot);
    for (const effect of this.#effects) this.#discard(effect.mesh);
    this.#structures.clear();
    this.#units.clear();
    this.#comets.clear();
    this.#shots.clear();
    this.#effects.length = 0;
  }

  // -------------------------------------------------------------------------
  // Structures
  // -------------------------------------------------------------------------

  #createStructure(structure: StructureView): StructureShape | null {
    const def = this.#data.structure(structure.type);
    if (def === undefined) return null;
    const turned = structure.facing === 1 || structure.facing === 3;
    const width = turned ? def.footprint.h : def.footprint.w;
    const depth = turned ? def.footprint.w : def.footprint.h;
    const height = def.heightMilli / 1000;
    const isWall = def.category === 'wall';
    const inset = isWall ? 0.04 : 0.3;
    const bodyHeight = def.category === 'core' ? height * 0.45 : isWall ? height : height * 0.7;

    const colour = new Color(CATEGORY_COLOURS[def.category]);
    const material = new MeshStandardMaterial({ color: colour, roughness: 0.75, metalness: 0.05 });
    const group = new Group();
    group.position.set(structure.tile.tx + width / 2, 0, structure.tile.ty + depth / 2);

    const body = new Mesh(BOX, material);
    body.scale.set(width - inset, bodyHeight, depth - inset);
    body.position.y = bodyHeight / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    let top: Mesh | null = null;
    if (def.category === 'core') {
      const glow = new MeshStandardMaterial({
        color: 0xfff1b8,
        emissive: 0xffc94d,
        emissiveIntensity: 1.6,
        roughness: 0.3,
      });
      top = new Mesh(GEM, glow);
      top.scale.set(width * 0.55, height * 0.5, depth * 0.55);
      top.position.y = bodyHeight + height * 0.32;
    } else if (def.category === 'defense') {
      top = new Mesh(CONE, material);
      top.scale.set(width * 0.8, height - bodyHeight, depth * 0.8);
      top.position.y = bodyHeight + (height - bodyHeight) / 2;
    } else if (!isWall) {
      top = new Mesh(BOX, material);
      top.scale.set(width * 0.55, height - bodyHeight, depth * 0.55);
      top.position.y = bodyHeight + (height - bodyHeight) / 2;
    }
    if (top !== null) {
      top.castShadow = true;
      group.add(top);
    }

    this.#scene.add(group);
    return { group, material, colour, top, topY: top?.position.y ?? 0, flash: 0, collapse: 0 };
  }

  #syncStructures(world: WorldView, seconds: number, time: number): void {
    const seen = new Set<number>();
    for (const structure of world.structures) {
      if (structure.island !== this.#island) continue;
      seen.add(structure.id);
      let shape = this.#structures.get(structure.id);
      if (shape === undefined) {
        const created = this.#createStructure(structure);
        if (created === null) continue;
        shape = created;
        this.#structures.set(structure.id, shape);
        if (structure.state === 'destroyed') shape.collapse = 1;
      }

      const def = this.#data.structure(structure.type);
      if (def !== undefined) {
        const turned = structure.facing === 1 || structure.facing === 3;
        const width = turned ? def.footprint.h : def.footprint.w;
        const depth = turned ? def.footprint.w : def.footprint.h;
        shape.group.position.x = structure.tile.tx + width / 2;
        shape.group.position.z = structure.tile.ty + depth / 2;
      }

      const destroyed = structure.state === 'destroyed';
      shape.collapse = Math.min(1, Math.max(0, shape.collapse + (destroyed ? 4 : -4) * seconds));
      shape.flash = Math.max(0, shape.flash - seconds * 6);
      // Collapsing squashes the whole thing down to a slab of rubble.
      shape.group.scale.y = lerp(1, 0.08, shape.collapse * shape.collapse);
      shape.material.color
        .copy(shape.colour)
        .lerp(RUBBLE, shape.collapse)
        .lerp(WHITE, shape.flash * 0.6);
      if (shape.top !== null) {
        shape.top.visible = shape.collapse < 0.5;
        if (def?.category === 'core') {
          // The Starheart's crystal turns and bobs.
          shape.top.rotation.y = time * 0.8;
          shape.top.position.y = shape.topY + Math.sin(time * 2) * 0.12;
        }
      }
    }
    for (const [id, shape] of this.#structures) {
      if (seen.has(id)) continue;
      this.#discard(shape.group);
      this.#structures.delete(id);
    }
  }

  // -------------------------------------------------------------------------
  // Units
  // -------------------------------------------------------------------------

  #createUnit(unit: UnitView): UnitShape {
    const def = this.#data.unit(unit.type);
    const radius = (def?.radiusMilli ?? 300) / 1000;
    const height = (def?.heightMilli ?? 1000) / 1000;
    const material = new MeshStandardMaterial({
      color: UNIT_COLOURS[unit.type] ?? 0xdddddd,
      roughness: 0.6,
    });
    const group = new Group();
    const body = new Mesh(
      new CapsuleGeometry(radius, Math.max(0.05, height - radius * 2), 4, 12),
      material,
    );
    body.position.y = height / 2;
    body.castShadow = true;
    group.add(body);
    // A small nose so you can see which way it faces.
    const nose = new Mesh(BOX, material);
    nose.scale.set(radius * 0.9, radius * 0.5, radius * 0.5);
    nose.position.set(radius * 0.9, height * 0.72, 0);
    group.add(nose);
    this.#scene.add(group);
    const x = toFloat(unit.pos.x);
    const z = toFloat(unit.pos.y);
    return { group, material, previousX: x, previousZ: z, lunge: 0 };
  }

  #syncUnits(world: WorldView, blend: number, seconds: number): void {
    const seen = new Set<number>();
    for (const unit of world.units) {
      if (unit.island !== this.#island) continue;
      seen.add(unit.id);
      let shape = this.#units.get(unit.id);
      if (shape === undefined) {
        shape = this.#createUnit(unit);
        this.#units.set(unit.id, shape);
      }
      shape.lunge = Math.max(0, shape.lunge - seconds * 5);
      const x = lerp(shape.previousX, toFloat(unit.pos.x), blend);
      const z = lerp(shape.previousZ, toFloat(unit.pos.y), blend);
      shape.group.position.set(x, toFloat(unit.height), z);
      shape.group.rotation.y = toYaw(unit.facing);
      const squash = 1 + shape.lunge * 0.25;
      shape.group.scale.set(squash, 1 - shape.lunge * 0.12, squash);
    }
    for (const [id, shape] of this.#units) {
      if (seen.has(id)) continue;
      this.#discard(shape.group);
      this.#units.delete(id);
    }
  }

  // -------------------------------------------------------------------------
  // Comets and shots
  // -------------------------------------------------------------------------

  #syncComets(world: WorldView, blend: number, time: number): void {
    const seen = new Set<number>();
    for (const landing of world.landings) {
      if (landing.island !== this.#island) continue;
      seen.add(landing.id);
      let shape = this.#comets.get(landing.id);
      if (shape === undefined) {
        shape = this.#createComet(landing);
        this.#comets.set(landing.id, shape);
      }
      const span = Math.max(1, landing.landTick - landing.launchTick);
      const progress = Math.min(
        1,
        Math.max(0, (world.tick - 1 + blend - landing.launchTick) / span),
      );
      const left = 1 - progress;
      const x = toFloat(landing.at.x);
      const z = toFloat(landing.at.y);
      shape.comet.position.set(x + left * 9, left * 38 + 0.6, z + left * 5);
      const pulse = 1 + Math.sin(time * 14) * 0.08;
      shape.marker.scale.setScalar((1.4 + left * 0.8) * pulse);
    }
    for (const [id, shape] of this.#comets) {
      if (seen.has(id)) continue;
      this.#discard(shape.comet, shape.marker);
      this.#comets.delete(id);
    }
  }

  #createComet(landing: LandingView): { comet: Mesh; marker: Mesh } {
    const comet = new Mesh(BALL, new MeshBasicMaterial({ color: 0xffe9a8 }));
    comet.scale.setScalar(1.3);
    const marker = new Mesh(
      FLAT_RING,
      new MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.85 }),
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(toFloat(landing.at.x), 0.04, toFloat(landing.at.y));
    this.#scene.add(comet, marker);
    return { comet, marker };
  }

  #syncShots(world: WorldView, blend: number): void {
    const seen = new Set<number>();
    for (const shot of world.projectiles) {
      if (shot.island !== this.#island) continue;
      seen.add(shot.id);
      let mesh = this.#shots.get(shot.id);
      if (mesh === undefined) {
        mesh = this.#createShot(shot);
        this.#shots.set(shot.id, mesh);
      }
      const span = Math.max(1, shot.landTick - shot.launchTick);
      const progress = Math.min(1, Math.max(0, (world.tick - 1 + blend - shot.launchTick) / span));
      // An arc rises to `apex` above the straight line at the halfway point.
      const lift = toFloat(shot.apex) * 4 * progress * (1 - progress);
      mesh.position.set(
        lerp(toFloat(shot.from.x), toFloat(shot.to.x), progress),
        lerp(toFloat(shot.from.z), toFloat(shot.to.z), progress) + lift,
        lerp(toFloat(shot.from.y), toFloat(shot.to.y), progress),
      );
    }
    for (const [id, mesh] of this.#shots) {
      if (seen.has(id)) continue;
      this.#discard(mesh);
      this.#shots.delete(id);
    }
  }

  #createShot(shot: ProjectileView): Mesh {
    const mesh = new Mesh(BALL, new MeshBasicMaterial({ color: 0xbef4ff }));
    mesh.scale.setScalar(0.28);
    mesh.position.set(toFloat(shot.from.x), toFloat(shot.from.z), toFloat(shot.from.y));
    this.#scene.add(mesh);
    return mesh;
  }

  // -------------------------------------------------------------------------
  // Short-lived effects
  // -------------------------------------------------------------------------

  /** A ring that spreads over the ground and fades. */
  #burst(x: number, z: number, size: number, life: number, colour: number): void {
    const material = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.9 });
    const mesh = new Mesh(FLAT_RING, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.06, z);
    mesh.scale.setScalar(0.1);
    this.#scene.add(mesh);
    this.#effects.push({ mesh, material, life, size, age: 0 });
  }

  #runEffects(seconds: number): void {
    for (let i = this.#effects.length - 1; i >= 0; i--) {
      const effect = this.#effects[i];
      if (effect === undefined) continue;
      effect.age += seconds;
      const progress = Math.min(1, effect.age / effect.life);
      effect.mesh.scale.setScalar(lerp(0.1, effect.size, 1 - (1 - progress) * (1 - progress)));
      effect.material.opacity = 0.9 * (1 - progress);
      if (progress >= 1) {
        this.#discard(effect.mesh);
        this.#effects.splice(i, 1);
      }
    }
  }

  /** Takes shapes out of the scene and frees their materials. Geometry is shared and stays. */
  #discard(...objects: (Group | Mesh)[]): void {
    for (const object of objects) {
      this.#scene.remove(object);
      object.traverse((child) => {
        if (!(child instanceof Mesh)) return;
        const material = child.material as MeshBasicMaterial | MeshStandardMaterial;
        material.dispose();
        if (child.geometry instanceof CapsuleGeometry) child.geometry.dispose();
      });
    }
  }
}
