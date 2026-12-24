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
  #meteorCarry = 0;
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

  update(seconds: number, particles: Particles, dayTime = 0): void {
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

    // Scale headroom cleanly with the active particle pool size.
    const cap = typeof particles.capacity === 'number' ? particles.capacity : 1408;
    const headroom = Math.max(760, Math.floor(cap * 0.58));

    // As dusk approaches Starfall (dayTime >= 0.85), blazing meteors streak across the upper sky.
    if (dayTime >= 0.85 && particles.count < headroom) {
      const intensity = Math.min(1, (dayTime - 0.85) / 0.15);
      const meteorRate = (0.45 + intensity * 1.4) * this.#scale;
      this.#meteorCarry += seconds * meteorRate;
      if (this.#meteorCarry >= 1) {
        this.#meteorCarry -= 1;
        this.#spawnMeteor(particles);
      }
    } else {
      this.#meteorCarry = 0;
    }

    // Keep headroom in the shared particle pools for combat VFX.
    if (particles.count > headroom) return;

    // Even in Highmeadow's clear weather, gentle sunlit pollen & Aether motes drift across
    // the meadow so the air feels alive rather than static.
    const clearMotes = this.#weather.kind === 'clear';
    const effectiveRate = clearMotes ? 6.5 : this.#weather.rate;
    if (effectiveRate <= 0) return;

    this.#carry += seconds * effectiveRate * this.#scale;
    const spawnCount = Math.min(8, Math.floor(this.#carry));
    this.#carry -= spawnCount;
    if (spawnCount <= 0) return;

    const r = this.#radius + 4;
    for (let i = 0; i < spawnCount; i++) {
      const angle = particles.random() * Math.PI * 2;
      const dist = Math.sqrt(particles.random()) * r;
      const x = this.#centreX + Math.cos(angle) * dist;
      const z = this.#centreZ + Math.sin(angle) * dist;

      if (clearMotes) {
        const aetherGlint = particles.random() < 0.24;
        particles.light({
          x,
          y: 0.6 + particles.random() * 6.5,
          z,
          vx: 0.45 + (particles.random() - 0.35) * 0.6,
          vy: 0.14 + (particles.random() - 0.4) * 0.25,
          vz: 0.25 + (particles.random() - 0.35) * 0.5,
          size: aetherGlint ? 0.12 + particles.random() * 0.08 : 0.08 + particles.random() * 0.06,
          grow: 0.01,
          life: 3.6 + particles.random() * 2.8,
          colour: aetherGlint ? 0x9be8ff : 0xffe9a6,
          bright: aetherGlint ? 1.45 : 1.05,
          alpha: 0.42,
          gravity: -0.02,
          drag: 0.18,
        });
      } else if (this.#weather.kind === 'dust') {
        if (particles.random() < 0.28) {
          // Sun-baked gilded desert motes & foundry sparks drifting across Suncrest Mesa.
          particles.light({
            x,
            y: 0.7 + particles.random() * 5.2,
            z,
            vx: 1.5 + particles.random() * 1.1,
            vy: 0.18 + (particles.random() - 0.35) * 0.35,
            vz: 0.5 + particles.random() * 0.7,
            size: 0.1 + particles.random() * 0.09,
            grow: 0.02,
            life: 2.8 + particles.random() * 2.0,
            colour: particles.random() < 0.55 ? 0xffe096 : 0xffb652,
            bright: 1.45,
            alpha: 0.62,
            gravity: -0.03,
            drag: 0.14,
          });
        } else {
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
        }
      } else if (this.#weather.kind === 'snow') {
        if (particles.random() < 0.24) {
          // Sunlit Frostspire diamond-ice crystal glints sparkling slowly across the alpine air.
          particles.light({
            x,
            y: 1.2 + particles.random() * 6.5,
            z,
            vx: 0.4 + (particles.random() - 0.5) * 0.65,
            vy: -0.35 - particles.random() * 0.35,
            vz: 0.28 + (particles.random() - 0.5) * 0.65,
            size: 0.1 + particles.random() * 0.08,
            grow: 0.02,
            life: 3.2 + particles.random() * 2.1,
            colour: particles.random() < 0.6 ? 0x9ef0ff : 0xeaf8ff,
            bright: 1.55,
            alpha: 0.68,
            gravity: 0.01,
            drag: 0.14,
          });
        } else {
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
        }
      } else if (this.#weather.kind === 'embers') {
        if (particles.random() < 0.32) {
          // Dark rising basalt volcanic ash plumes contrasting against incandescent Stormpeak embers.
          particles.dust({
            x,
            y: 0.4 + particles.random() * 2.8,
            z,
            vx: 0.75 + (particles.random() - 0.45) * 1.1,
            vy: 0.65 + particles.random() * 0.75,
            vz: 0.35 + (particles.random() - 0.45) * 1.1,
            size: 0.34 + particles.random() * 0.42,
            grow: 0.82 + particles.random() * 0.48,
            life: 2.8 + particles.random() * 2.0,
            colour: 0x2d272a,
            alpha: 0.28,
            gravity: -0.06,
            drag: 0.16,
          });
        } else {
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

  /** Spawns a high-altitude Starfall meteor streaking diagonally across the dusk sky. */
  #spawnMeteor(particles: Particles): void {
    const random = particles.random;
    const azimuth = random() * Math.PI * 2;
    const dist = this.#radius * (1.25 + random() * 1.8);
    const startX = this.#centreX + Math.cos(azimuth) * dist;
    const startZ = this.#centreZ + Math.sin(azimuth) * dist;
    const startY = 28 + random() * 22;
    const heading = azimuth + Math.PI * (0.55 + random() * 0.55);
    const speed = 34 + random() * 18;
    const vx = Math.cos(heading) * speed;
    const vz = Math.sin(heading) * speed;
    const vy = -(10 + random() * 8);
    const life = 0.75 + random() * 0.45;
    const golden = random() > 0.35;
    const tailColour = golden ? 0xffc670 : 0x9ce8ff;

    // Bright meteor head plus a stepped luminous streak tail moving together across the sky.
    const knots = 6;
    for (let k = 0; k < knots; k++) {
      const lag = k * 0.035;
      const fade = 1 - k / knots;
      particles.light({
        x: startX - vx * lag,
        y: startY - vy * lag,
        z: startZ - vz * lag,
        vx,
        vy,
        vz,
        size: k === 0 ? 0.85 : 0.55 * fade + 0.15,
        grow: k === 0 ? 0.2 : 0.06,
        life: life * (0.72 + 0.28 * fade),
        colour: k === 0 ? 0xfff8e2 : tailColour,
        bright: k === 0 ? 5.2 : 2.8 * fade + 0.8,
        alpha: 0.92 * fade + 0.08,
        drag: 0.04,
      });
    }
  }
}
