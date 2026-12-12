/**
 * Pooled 3D-projected floating combat telemetry rendered inside `#labels`.
 *
 * Allocates at most `MAX_FLOATING` (36) DOM nodes and recycles the oldest slot
 * when full so intense battles never churn the DOM or trigger layout reflows.
 * Every active element animates strictly via compositor-only `transform` and
 * `opacity`, and inactive slots stay `hidden = true` (`display: none`).
 */
import type { DataIndex } from '@shattersky/data';
import {
  fixedToFloat,
  type SimEvent,
  type StructureView,
  type WorldView,
} from '@shattersky/protocol';
import { footprintOf } from './ground.ts';
import { skyDropRewardLabel } from './sky-drops.ts';

export const MAX_FLOATING = 36;

export type CombatFloatTone =
  'damage' | 'crit' | 'heal' | 'skystone' | 'aether' | 'starshards' | 'status' | 'power' | 'breach';

export interface FloatingStyle {
  transform: string;
  opacity: string;
}

export interface FloatingNode {
  className: string;
  textContent: string | null;
  hidden: boolean | string;
  readonly style: FloatingStyle;
  setAttribute(name: string, value: string): void;
  remove(): void;
}

export interface FloatingHost {
  appendChild(child: FloatingNode): unknown;
}

export type FloatingNodeFactory = () => FloatingNode;

export interface CombatTextContext {
  readonly viewedIsland: number;
  readonly localPlayer: number;
  readonly now: number;
  readonly enabled: boolean;
  readonly reducedMotion: boolean;
}

export type ProjectPoint = (
  x: number,
  y: number,
  z: number,
) => { readonly x: number; readonly y: number } | null;

interface FloatSlot {
  readonly el: FloatingNode;
  active: boolean;
  order: number;
  island: number;
  x: number;
  y: number;
  z: number;
  rise: number;
  age: number;
  duration: number;
  peakScale: number;
  driftX: number;
  tone: CombatFloatTone;
}

const CRIT_DAMAGE_THRESHOLD = 80;
const UNIT_DAMAGE_THROTTLE_MS = 160;
const STRUCTURE_DAMAGE_THROTTLE_MS = 200;
const MEND_THROTTLE_MS = 280;
const KNOCKBACK_UNIT_THROTTLE_MS = 500;
const KNOCKBACK_GLOBAL_THROTTLE_MS = 120;
const LOOT_THROTTLE_MS = 900;
const THROTTLE_MAP_SOFT_CAP = 256;
const THROTTLE_MAP_STALE_MS = 2000;

function recordThrottle<K>(map: Map<K, number>, key: K, now: number): void {
  map.delete(key);
  map.set(key, now);
  if (map.size <= THROTTLE_MAP_SOFT_CAP) return;
  for (const [entryKey, timestamp] of map) {
    if (now - timestamp > THROTTLE_MAP_STALE_MS) {
      map.delete(entryKey);
    }
  }
  while (map.size > THROTTLE_MAP_SOFT_CAP) {
    const oldest = map.keys().next();
    if (oldest.done) break;
    map.delete(oldest.value);
  }
}

function createDomNode(): FloatingNode {
  const el = document.createElement('div');
  el.className = 'combat-float';
  el.setAttribute('aria-hidden', 'true');
  el.hidden = true;
  return el;
}

export class CombatTextPool {
  readonly #parent: FloatingHost;
  readonly #createNode: FloatingNodeFactory;
  readonly #slots: FloatSlot[] = [];
  readonly #unitHpBefore = new Map<number, number>();
  readonly #structuresById = new Map<number, StructureView>();
  readonly #unitHitAt = new Map<number, number>();
  readonly #structureHitAt = new Map<number, number>();
  readonly #mendAt = new Map<number, number>();
  readonly #knockbackAt = new Map<number, number>();
  readonly #lootAt = new Map<string, number>();
  #lastKnockbackAt = -Infinity;
  #spawnOrder = 0;

  constructor(parent: HTMLElement | FloatingHost, createNode: FloatingNodeFactory = createDomNode) {
    this.#parent = parent as FloatingHost;
    this.#createNode = createNode;
  }

  /** Number of DOM nodes allocated in the fixed pool (never exceeds `MAX_FLOATING`). */
  get poolSize(): number {
    return this.#slots.length;
  }

  /** Number of currently active floating telemetry entries. */
  get activeCount(): number {
    let count = 0;
    for (const slot of this.#slots) if (slot.active) count++;
    return count;
  }

  /** Snapshots unit HP and indexes structures before each tick for O(1) event lookup. */
  capture(world: WorldView): void {
    this.#unitHpBefore.clear();
    for (const unit of world.units) {
      this.#unitHpBefore.set(unit.id, unit.hp);
    }
    this.#structuresById.clear();
    for (const structure of world.structures) {
      this.#structuresById.set(structure.id, structure);
    }
  }

  /** Maps supported combat and reward `SimEvent`s onto pooled floating telemetry slots. */
  onEvent(event: SimEvent, world: WorldView, data: DataIndex, ctx: CombatTextContext): boolean {
    if (!ctx.enabled) return false;
    const crowded = this.activeCount >= Math.floor(MAX_FLOATING * 0.7);
    switch (event.type) {
      case 'unitDamaged': {
        if (
          event.island !== ctx.viewedIsland ||
          !Number.isFinite(event.amount) ||
          event.amount <= 0
        ) {
          return false;
        }
        const crit = event.amount >= CRIT_DAMAGE_THRESHOLD;
        const last = this.#unitHitAt.get(event.unit) ?? -Infinity;
        const throttle = crowded ? UNIT_DAMAGE_THROTTLE_MS * 2 : UNIT_DAMAGE_THROTTLE_MS;
        if (!crit && ctx.now - last < throttle) return false;
        recordThrottle(this.#unitHitAt, event.unit, ctx.now);
        const amount = Math.max(1, Math.round(event.amount));
        return this.#spawn(
          event.island,
          fixedToFloat(event.at.x),
          1.35,
          fixedToFloat(event.at.y),
          crit ? `-${amount}!` : `-${amount}`,
          crit ? 'crit' : 'damage',
          crit ? 1.15 : 0.9,
          crit ? 1.55 : 1.25,
          crit ? 1.24 : 1.06,
        );
      }
      case 'structureDamaged': {
        if (
          event.island !== ctx.viewedIsland ||
          !Number.isFinite(event.amount) ||
          event.amount <= 0
        ) {
          return false;
        }
        const crit = event.amount >= CRIT_DAMAGE_THRESHOLD;
        const last = this.#structureHitAt.get(event.structure) ?? -Infinity;
        const throttle = crowded ? STRUCTURE_DAMAGE_THROTTLE_MS * 2 : STRUCTURE_DAMAGE_THROTTLE_MS;
        if (!crit && ctx.now - last < throttle) return false;
        const structure =
          this.#structuresById.get(event.structure) ??
          world.structures.find((s) => s.id === event.structure);
        if (structure === undefined) return false;
        recordThrottle(this.#structureHitAt, event.structure, ctx.now);
        const def = data.structure(structure.type);
        const size = def === undefined ? { w: 2, h: 2 } : footprintOf(def, structure.facing);
        const height = def === undefined ? 1.8 : Math.min(3.4, def.heightMilli / 1000 + 0.45);
        const amount = Math.max(1, Math.round(event.amount));
        return this.#spawn(
          event.island,
          structure.tile.tx + size.w / 2,
          height,
          structure.tile.ty + size.h / 2,
          crit ? `-${amount}!` : `-${amount}`,
          crit ? 'crit' : 'damage',
          crit ? 1.15 : 0.92,
          crit ? 1.55 : 1.2,
          crit ? 1.22 : 1.04,
        );
      }
      case 'unitMended': {
        if (event.island !== ctx.viewedIsland) return false;
        const last = this.#mendAt.get(event.unit) ?? -Infinity;
        if (ctx.now - last < MEND_THROTTLE_MS) return false;
        const targets = event.units.length > 0 ? event.units : [event.target];
        let healed = 0;
        for (const id of targets) {
          const after = world.units.find((u) => u.id === id);
          const before = this.#unitHpBefore.get(id);
          if (after !== undefined && before !== undefined && after.hp > before) {
            healed += after.hp - before;
          }
        }
        if (healed <= 0) {
          const healer = world.units.find((u) => u.id === event.unit);
          const def = data.unit(event.unitType);
          const idx = Math.max(0, (healer?.level ?? 1) - 1);
          healed = def?.levels[idx]?.heal ?? def?.levels[0]?.heal ?? 0;
        }
        if (!Number.isFinite(healed)) return false;
        const amount = Math.round(healed);
        if (amount <= 0) return false;
        recordThrottle(this.#mendAt, event.unit, ctx.now);
        return this.#spawn(
          event.island,
          fixedToFloat(event.at.x),
          1.5,
          fixedToFloat(event.at.y),
          `+${amount}`,
          'heal',
          1.05,
          1.35,
          1.1,
        );
      }
      case 'lootTaken': {
        const raid = world.raids.find((r) => r.id === event.raid);
        if (raid?.island !== ctx.viewedIsland || !raid.attackers.includes(ctx.localPlayer)) {
          return false;
        }
        if (!Number.isFinite(event.amount) || event.amount <= 0) return false;
        const amount = Math.round(event.amount);
        if (amount <= 0) return false;
        const key = `${event.structure}:${event.resource}`;
        const last = this.#lootAt.get(key) ?? -Infinity;
        if (ctx.now - last < LOOT_THROTTLE_MS) return false;
        const structure = world.structures.find((s) => s.id === event.structure);
        if (structure === undefined) return false;
        recordThrottle(this.#lootAt, key, ctx.now);
        const def = data.structure(structure.type);
        const size = def === undefined ? { w: 2, h: 2 } : footprintOf(def, structure.facing);
        const resName =
          event.resource === 'aether'
            ? 'Aether'
            : event.resource === 'starshards'
              ? 'Starshards'
              : 'Skystone';
        const tone: CombatFloatTone =
          event.resource === 'aether'
            ? 'aether'
            : event.resource === 'starshards'
              ? 'starshards'
              : 'skystone';
        return this.#spawn(
          raid.island,
          structure.tile.tx + size.w / 2,
          1.9,
          structure.tile.ty + size.h / 2,
          `+${amount} ${resName}`,
          tone,
          1.45,
          1.5,
          1.12,
        );
      }
      case 'structureDestroyed': {
        if (event.island !== ctx.viewedIsland) return false;
        const def = data.structure(event.structureType);
        const x = event.tile.tx + (def?.footprint.w ?? 2) / 2;
        const z = event.tile.ty + (def?.footprint.h ?? 2) / 2;
        if (event.structureType === 'starheart') {
          return this.#spawn(event.island, x, 3.2, z, 'STARHEART!', 'crit', 1.85, 1.8, 1.32);
        }
        if (event.toppleDirection !== null) {
          return this.#spawn(event.island, x, 2.7, z, 'TOPPLING!', 'power', 1.6, 1.65, 1.22);
        }
        if (def?.category === 'wall' || def?.category === 'defense') {
          return this.#spawn(event.island, x, 2.1, z, 'BREACHED!', 'breach', 1.4, 1.45, 1.16);
        }
        return false;
      }
      case 'unitKnockedBack': {
        if (event.island !== ctx.viewedIsland) return false;
        if (ctx.now - this.#lastKnockbackAt < KNOCKBACK_GLOBAL_THROTTLE_MS) return false;
        const last = this.#knockbackAt.get(event.unit) ?? -Infinity;
        if (ctx.now - last < KNOCKBACK_UNIT_THROTTLE_MS) return false;
        recordThrottle(this.#knockbackAt, event.unit, ctx.now);
        this.#lastKnockbackAt = ctx.now;
        const text = event.speed <= 0 ? 'STUNNED' : 'KNOCKBACK!';
        return this.#spawn(
          event.island,
          fixedToFloat(event.at.x),
          1.65,
          fixedToFloat(event.at.y),
          text,
          'status',
          0.95,
          1.15,
          1.08,
        );
      }
      case 'skyDropClaimed': {
        if (event.island !== ctx.viewedIsland) return false;
        if (!Number.isFinite(event.amount) || event.amount <= 0) return false;
        const tone: CombatFloatTone =
          event.kind === 'aether'
            ? 'aether'
            : event.kind === 'starshards'
              ? 'starshards'
              : event.kind === 'chrono'
                ? 'heal'
                : 'power';
        return this.#spawn(
          event.island,
          fixedToFloat(event.at.x),
          1.45,
          fixedToFloat(event.at.y),
          skyDropRewardLabel(event.kind, event.amount).toUpperCase(),
          tone,
          1.7,
          1.55,
          1.18,
        );
      }
      case 'paragonPowerUsed': {
        if (event.island !== ctx.viewedIsland) return false;
        const hero = data.paragon(event.paragon);
        const power = hero?.powers[event.slot];
        const spot = event.at ?? event.from;
        return this.#spawn(
          event.island,
          fixedToFloat(spot.x),
          2.4,
          fixedToFloat(spot.y),
          `${(power?.name ?? event.power).toUpperCase()}!`,
          'power',
          1.5,
          1.6,
          1.22,
        );
      }
      default:
        return false;
    }
  }

  /** Updates active pooled elements using compositor-only `transform` and `opacity`. */
  update(
    seconds: number,
    viewedIsland: number | null,
    project: ProjectPoint,
    reducedMotion = false,
  ): void {
    const dt = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    for (const slot of this.#slots) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.duration || viewedIsland === null || slot.island !== viewedIsland) {
        this.#deactivate(slot);
        continue;
      }
      const p = Math.min(1, Math.max(0, slot.age / slot.duration));
      const riseFactor = reducedMotion ? p * 0.22 : 1 - (1 - p) * (1 - p);
      const driftFactor = reducedMotion ? 0 : p * 0.28;
      const screen = project(
        slot.x + slot.driftX * driftFactor,
        slot.y + slot.rise * riseFactor,
        slot.z,
      );
      if (screen === null) {
        slot.el.hidden = true;
        continue;
      }
      let scale = 1;
      let opacity = 1;
      if (reducedMotion) {
        opacity = p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1;
      } else {
        if (p < 0.14) {
          const t = p / 0.14;
          scale = 0.8 + (slot.peakScale - 0.8) * t;
          opacity = t;
        } else if (p < 0.34) {
          const t = (p - 0.14) / 0.2;
          scale = slot.peakScale + (1 - slot.peakScale) * t;
          opacity = 1;
        } else if (p > 0.68) {
          const t = (p - 0.68) / 0.32;
          scale = 1 - t * 0.08;
          opacity = Math.max(0, 1 - t);
        }
      }
      slot.el.hidden = false;
      slot.el.style.transform = `translate3d(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      slot.el.style.opacity = opacity.toFixed(3);
    }
  }

  /** Hides all active floating telemetry slots and resets throttle maps without removing pool nodes. */
  clear(): void {
    for (const slot of this.#slots) {
      this.#deactivate(slot);
    }
    this.#unitHpBefore.clear();
    this.#unitHitAt.clear();
    this.#structureHitAt.clear();
    this.#mendAt.clear();
    this.#knockbackAt.clear();
    this.#lootAt.clear();
    this.#lastKnockbackAt = -Infinity;
  }

  /** Removes every pooled DOM element from `#labels` and clears internal state. */
  dispose(): void {
    for (const slot of this.#slots) {
      slot.el.remove();
    }
    this.#slots.length = 0;
    this.#unitHpBefore.clear();
    this.#unitHitAt.clear();
    this.#structureHitAt.clear();
    this.#mendAt.clear();
    this.#knockbackAt.clear();
    this.#lootAt.clear();
    this.#lastKnockbackAt = -Infinity;
  }

  #spawn(
    island: number,
    x: number,
    y: number,
    z: number,
    text: string,
    tone: CombatFloatTone,
    duration: number,
    rise: number,
    peakScale: number,
  ): boolean {
    const slot = this.#acquireSlot();
    const order = ++this.#spawnOrder;
    // Slight deterministic lateral offset keeps simultaneous hits from overlapping identically.
    const jitterSlot = (order % 5) - 2;
    slot.active = true;
    slot.order = order;
    slot.island = island;
    slot.x = x + jitterSlot * 0.16;
    slot.y = y;
    slot.z = z;
    slot.rise = rise;
    slot.age = 0;
    slot.duration = duration;
    slot.peakScale = peakScale;
    slot.driftX = jitterSlot * 0.14;
    slot.tone = tone;
    slot.el.className = `combat-float tone-${tone}`;
    slot.el.textContent = text;
    slot.el.hidden = false;
    slot.el.style.opacity = '1';
    return true;
  }

  #acquireSlot(): FloatSlot {
    for (const slot of this.#slots) {
      if (!slot.active) return slot;
    }
    if (this.#slots.length < MAX_FLOATING) {
      const el = this.#createNode();
      el.setAttribute('aria-hidden', 'true');
      el.hidden = true;
      this.#parent.appendChild(el);
      const created: FloatSlot = {
        el,
        active: false,
        order: 0,
        island: 0,
        x: 0,
        y: 0,
        z: 0,
        rise: 1.2,
        age: 0,
        duration: 1,
        peakScale: 1.05,
        driftX: 0,
        tone: 'damage',
      };
      this.#slots.push(created);
      return created;
    }
    // Pool is full: recycle the oldest active slot with zero DOM allocation.
    let oldest = this.#slots[0]!;
    for (let i = 1; i < this.#slots.length; i++) {
      const candidate = this.#slots[i];
      if (candidate !== undefined && candidate.order < oldest.order) {
        oldest = candidate;
      }
    }
    return oldest;
  }

  #deactivate(slot: FloatSlot): void {
    slot.active = false;
    slot.el.hidden = true;
    slot.el.style.opacity = '0';
  }
}
