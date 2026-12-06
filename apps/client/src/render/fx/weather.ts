/**
 * Atmospheric biome weather: drifting sunlit desert dust, gentle alpine
 * snowfall, rising volcanic embers, and occasional distant storm flashes.
 *
 * Reuses the shared `Particles` pools so weather adds zero extra draw calls
 * and scales cleanly across quality tiers and software WebGL.
 */
import type { BiomeWeather } from '../biomes.ts';
import type { Particles } from './particles.ts';

export class WeatherSystem {
  #weather: BiomeWeather = { kind: 'clear', rate: 0, stormFlash: false };
  #centreX = 22;
  #centreZ = 22;
  #radius = 22;
  #carry = 0;
  #scale = 1;
  #flashCooldown = 6;
  #flash = 0;

  setBiome(weather: BiomeWeather): void {
    this.#weather = weather;
    this.#carry = 0;
    this.#flash = 0;
    this.#flashCooldown = 5;
  }

  setArea(centreX: number, centreZ: number, radius: number): void {
    this.#centreX = centreX;
    this.#centreZ = centreZ;
    this.#radius = radius;
  }

  setScale(scale: number): void {
    this.#scale = Math.max(0.2, Math.min(1, scale));
  }

  /** Brief additive sky/sun flash strength (0..1) during Stormpeak lightning. */
  get flashBoost(): number {
    return this.#flash;
  }

  update(seconds: number, particles: Particles): void {
    if (this.#weather.stormFlash) {
      this.#flash = Math.max(0, this.#flash - seconds * 3.8);
      this.#flashCooldown -= seconds;
      if (this.#flashCooldown <= 0) {
        this.#flash = 0.72 + particles.random() * 0.28;
        this.#flashCooldown = 7 + particles.random() * 11;
      }
    } else {
      this.#flash = 0;
    }

    if (this.#weather.kind === 'clear' || this.#weather.rate <= 0) return;
    // Keep headroom in the shared particle pools for combat VFX.
    if (particles.count > 760) return;

    this.#carry += seconds * this.#weather.rate * this.#scale;
    const spawnCount = Math.min(8, Math.floor(this.#carry));
    this.#carry -= spawnCount;
    if (spawnCount <= 0) return;

    const r = this.#radius + 4;
    for (let i = 0; i < spawnCount; i++) {
      const angle = particles.random() * Math.PI * 2;
      const dist = Math.sqrt(particles.random()) * r;
      const x = this.#centreX + Math.cos(angle) * dist;
      const z = this.#centreZ + Math.sin(angle) * dist;

      if (this.#weather.kind === 'dust') {
        particles.dust({
          x,
          y: 0.4 + particles.random() * 4.5,
          z,
          vx: 1.8 + particles.random() * 1.4,
          vy: (particles.random() - 0.45) * 0.35,
          vz: 0.6 + particles.random() * 0.8,
          size: 0.32 + particles.random() * 0.45,
          grow: 0.75 + particles.random() * 0.5,
          life: 2.4 + particles.random() * 1.8,
          colour: 0xe6bf84,
          alpha: 0.24,
          gravity: -0.02,
          drag: 0.15,
        });
      } else if (this.#weather.kind === 'snow') {
        particles.light({
          x,
          y: 9.5 + particles.random() * 7,
          z,
          vx: 0.55 + (particles.random() - 0.5) * 0.8,
          vy: -1.6 - particles.random() * 0.9,
          vz: 0.35 + (particles.random() - 0.5) * 0.8,
          size: 0.12 + particles.random() * 0.11,
          grow: 0.08,
          life: 4.5 + particles.random() * 2.5,
          colour: 0xe8f6ff,
          bright: 0.95,
          alpha: 0.72,
          gravity: 0.05,
          drag: 0.08,
        });
      } else if (this.#weather.kind === 'embers') {
        const hot = particles.random() > 0.35;
        particles.light({
          x,
          y: 0.2 + particles.random() * 1.6,
          z,
          vx: 0.8 + (particles.random() - 0.5) * 1.2,
          vy: 1.1 + particles.random() * 1.5,
          vz: 0.4 + (particles.random() - 0.5) * 1.2,
          size: 0.11 + particles.random() * 0.12,
          grow: 0.03,
          life: 2.2 + particles.random() * 2.0,
          colour: hot ? 0xff7b2e : 0xffbe55,
          bright: 1.75,
          alpha: 0.88,
          gravity: -0.18,
          drag: 0.12,
        });
      }
    }
  }
}
