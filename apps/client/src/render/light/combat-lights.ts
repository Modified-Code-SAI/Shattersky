/**
 * Dynamic combat point lights: a fixed pool of reusable PointLights attached
 * to the scene that flash brightly and decay smoothly on explosions, Starstrike,
 * Skyfall, Ground Slam, Heartfall, Sunlance beams, and Paragon ultimates.
 *
 * Quality-scaled so Low pays zero extra per-pixel lighting cost, Medium gets
 * 3 simultaneous flashes, and High/Ultra get the full 6-light pool.
 */
import { PointLight, type Scene } from 'three/webgpu';
import type { QualityName } from '../quality.ts';

/** Maximum number of simultaneous dynamic combat point lights in the pool. */
export const MAX_COMBAT_LIGHTS = 6;

interface LightSlot {
  readonly light: PointLight;
  age: number;
  duration: number;
  peak: number;
  active: boolean;
}

/** How many combat point lights are allowed at a given quality tier. */
export function combatLightLimit(quality: QualityName): number {
  if (quality === 'ultra' || quality === 'high') return MAX_COMBAT_LIGHTS;
  if (quality === 'medium') return 3;
  return 0;
}

export class CombatLights {
  readonly #slots: LightSlot[] = [];
  #limit: number;

  constructor(scene: Scene, quality: QualityName = 'high') {
    this.#limit = combatLightLimit(quality);
    for (let i = 0; i < MAX_COMBAT_LIGHTS; i++) {
      const light = new PointLight(0xffffff, 0, 12, 2);
      light.name = `combat light ${i}`;
      light.castShadow = false;
      light.visible = false;
      scene.add(light);
      this.#slots.push({ light, age: 0, duration: 0.3, peak: 0, active: false });
    }
  }

  /** Maximum simultaneous lights allowed by the active quality tier. */
  get limit(): number {
    return this.#limit;
  }

  /** How many lights are currently shining. */
  get activeCount(): number {
    let count = 0;
    for (const slot of this.#slots) if (slot.active) count++;
    return count;
  }

  /** Adjusts the active light pool size for a quality preset change. */
  setQuality(quality: QualityName): void {
    this.#limit = combatLightLimit(quality);
    for (let i = this.#limit; i < this.#slots.length; i++) {
      const slot = this.#slots[i];
      if (slot === undefined) continue;
      slot.active = false;
      slot.light.intensity = 0;
      slot.light.visible = false;
    }
  }

  /**
   * Triggers a dynamic combat point light flash at `(x, y, z)` that peaks
   * immediately and decays smoothly to zero over `duration` seconds.
   */
  flash(
    x: number,
    y: number,
    z: number,
    colour: number,
    intensity = 18,
    distance = 14,
    duration = 0.42,
  ): void {
    if (this.#limit <= 0 || intensity <= 0 || duration <= 0) return;

    // Pick a free slot first; otherwise steal the dimmest active slot.
    let chosen: LightSlot | null = null;
    let dimmest = Infinity;
    for (let i = 0; i < this.#limit; i++) {
      const slot = this.#slots[i];
      if (slot === undefined) continue;
      if (!slot.active) {
        chosen = slot;
        break;
      }
      if (slot.light.intensity < dimmest) {
        dimmest = slot.light.intensity;
        chosen = slot;
      }
    }
    if (chosen === null) return;

    chosen.active = true;
    chosen.age = 0;
    chosen.duration = Math.max(0.05, duration);
    chosen.peak = intensity;
    chosen.light.color.setHex(colour);
    chosen.light.position.set(x, Math.max(0.35, y), z);
    chosen.light.distance = Math.max(2, distance);
    chosen.light.intensity = intensity;
    chosen.light.visible = true;
  }

  /** Smoothly decays active point lights and turns off finished ones. */
  update(seconds: number): void {
    const dt = Math.max(0, seconds);
    for (let i = 0; i < this.#limit; i++) {
      const slot = this.#slots[i];
      if (!slot?.active) continue;
      slot.age += dt;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.light.intensity = 0;
        slot.light.visible = false;
        continue;
      }
      const left = 1 - slot.age / slot.duration;
      // Smooth quadratic falloff: bright initial punch, soft lingering afterglow.
      slot.light.intensity = slot.peak * left * left;
    }
  }

  /** Extinguishes all active combat flashes (for switching islands). */
  clear(): void {
    for (const slot of this.#slots) {
      slot.active = false;
      slot.light.intensity = 0;
      slot.light.visible = false;
    }
  }

  dispose(): void {
    for (const slot of this.#slots) {
      slot.light.removeFromParent();
      slot.light.dispose();
    }
    this.#slots.length = 0;
  }
}
