/**
 * Deterministic Interactive Biome Hazards:
 * Highmeadow tailwindGust, Suncrest magmaFissure, Frostspire frostSquall, Stormpeak lightningConduit.
 */
import { fixedFromMilli } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { newEntityId } from './context.ts';
import {
  FROST_SQUALL_DAMAGE,
  FROST_SQUALL_SLOW_TICKS,
  FROST_SQUALL_STUN_TICKS,
  HAZARD_DURATION_TICKS,
  HAZARD_PULSE_INTERVAL_TICKS,
  HAZARD_SPAWN_INTERVAL_TICKS,
  LIGHTNING_CONDUIT_DAMAGE,
  LIGHTNING_CONDUIT_MAX_TARGETS,
  LIGHTNING_CONDUIT_STUN_TICKS,
  MAGMA_FISSURE_DAMAGE,
  MAX_HAZARDS_PER_ISLAND,
  advanceBiomeHazards,
  hazardKindForBiome,
  pulseBiomeHazard,
} from './hazards.ts';
import { hashState } from './hash.ts';
import type { SimBiomeHazard, SimState } from './state.ts';
import { ctxFor, gather, ofType, raidSetup, raiderAt, spot } from './testing.ts';

function setupWithBiome(biomeId: SimState['biomeId'], enableBiomeHazards = true) {
  return ctxFor({
    ...raidSetup([]),
    biomeId,
    enableBiomeHazards,
  });
}

describe('biome hazards', () => {
  it('does nothing when enableBiomeHazards is false', () => {
    const ctx = setupWithBiome('highmeadow', false);
    ctx.state.tick = 500;
    advanceBiomeHazards(ctx);
    expect(ctx.state.hazards).toHaveLength(0);
    expect(ofType(ctx.events, 'biomeHazardPulse')).toHaveLength(0);
  });

  it('maps each biomeId to its signature hazard kind', () => {
    expect(hazardKindForBiome('highmeadow')).toBe('tailwindGust');
    expect(hazardKindForBiome('suncrest')).toBe('magmaFissure');
    expect(hazardKindForBiome('frostspire')).toBe('frostSquall');
    expect(hazardKindForBiome('stormpeak')).toBe('lightningConduit');
  });

  it('spawns periodic deterministic hazards, pulses on cadence, caps per island, and expires cleanly', () => {
    const ctx = setupWithBiome('suncrest', true);
    const spawnTick = ctx.state.nextHazardTick;

    // Before spawn tick: nothing spawned yet.
    ctx.state.tick = spawnTick - 1;
    advanceBiomeHazards(ctx);
    expect(ctx.state.hazards).toHaveLength(0);

    // On spawn tick: spawns 1 magmaFissure on the raided island and immediately pulses.
    ctx.state.tick = spawnTick;
    advanceBiomeHazards(ctx);
    expect(ctx.state.hazards).toHaveLength(1);
    const hazard = ctx.state.hazards[0]!;
    expect(hazard.kind).toBe('magmaFissure');
    expect(hazard.island).toBe(1);
    expect(hazard.activeUntilTick).toBe(spawnTick + HAZARD_DURATION_TICKS);
    expect(ctx.state.nextHazardTick).toBe(spawnTick + HAZARD_SPAWN_INTERVAL_TICKS);
    expect(ofType(ctx.events, 'biomeHazardPulse')).toHaveLength(1);

    // Pulse again 20 ticks later, not on off-cadence ticks.
    ctx.events = [];
    ctx.state.tick = spawnTick + 1;
    advanceBiomeHazards(ctx);
    expect(ofType(ctx.events, 'biomeHazardPulse')).toHaveLength(0);

    ctx.state.tick = spawnTick + HAZARD_PULSE_INTERVAL_TICKS;
    advanceBiomeHazards(ctx);
    expect(ofType(ctx.events, 'biomeHazardPulse')).toHaveLength(1);

    // Expires cleanly on activeUntilTick.
    ctx.events = [];
    ctx.state.tick = hazard.activeUntilTick;
    advanceBiomeHazards(ctx);
    expect(ctx.state.hazards).toHaveLength(0);
    expect(ofType(ctx.events, 'biomeHazardPulse')).toHaveLength(0);

    // Caps at MAX_HAZARDS_PER_ISLAND when forced spawns occur rapidly.
    for (let i = 0; i < 4; i++) {
      ctx.state.tick += 1;
      ctx.state.nextHazardTick = ctx.state.tick;
      advanceBiomeHazards(ctx);
    }
    expect(ctx.state.hazards.filter((h) => h.island === 1)).toHaveLength(MAX_HAZARDS_PER_ISLAND);
  });

  it('highmeadow tailwindGust pushes units along its wind direction and bends projectiles', () => {
    const ctx = setupWithBiome('highmeadow', true);
    ctx.state.tick = 100;
    const unit = raiderAt(ctx, 'kindling', 22_000, 22_000);
    ctx.state.projectiles.push({
      id: newEntityId(ctx.state),
      visual: 'glintBolt',
      owner: 0,
      island: 1,
      from: { x: fixedFromMilli(21_000), y: fixedFromMilli(22_000), z: fixedFromMilli(1000) },
      to: { x: fixedFromMilli(25_000), y: fixedFromMilli(22_000), z: fixedFromMilli(1000) },
      launchTick: 95,
      landTick: 115,
      apex: fixedFromMilli(0),
      target: null,
      source: unit.id,
      fromDefender: false,
      damage: 20,
      bonus: [],
      splash: fixedFromMilli(0),
      hits: 'ground',
      knockback: 0,
    });
    const hazard: SimBiomeHazard = {
      id: newEntityId(ctx.state),
      island: 1,
      kind: 'tailwindGust',
      at: spot(22_000, 22_000),
      radius: fixedFromMilli(4200),
      direction: 16384, // North
      activeUntilTick: 260,
    };
    gather(ctx);
    pulseBiomeHazard(ctx, hazard);

    expect(ofType(ctx.events, 'biomeHazardPulse')).toHaveLength(1);
    expect(unit.state).toBe('airborne');
    expect(ofType(ctx.events, 'unitKnockedBack')[0]).toMatchObject({
      unit: unit.id,
      direction: 16384,
    });
    expect(ofType(ctx.events, 'shotBent')).toHaveLength(1);
  });

  it('suncrest magmaFissure scorches ground units and passes beneath flyers', () => {
    const ctx = setupWithBiome('suncrest', true);
    ctx.state.tick = 100;
    const ground = raiderAt(ctx, 'vaulter', 22_000, 22_000);
    const flyer = raiderAt(ctx, 'thunderManta', 22_000, 22_000);
    const hazard: SimBiomeHazard = {
      id: newEntityId(ctx.state),
      island: 1,
      kind: 'magmaFissure',
      at: spot(22_000, 22_000),
      radius: fixedFromMilli(3200),
      direction: null,
      activeUntilTick: 260,
    };
    gather(ctx);
    pulseBiomeHazard(ctx, hazard);

    expect(ground.hp).toBe(ground.maxHp - MAGMA_FISSURE_DAMAGE);
    expect(flyer.hp).toBe(flyer.maxHp);
  });

  it('frostspire frostSquall chills, slows attack readiness, and briefly stuns units', () => {
    const ctx = setupWithBiome('frostspire', true);
    ctx.state.tick = 100;
    const unit = raiderAt(ctx, 'vaulter', 22_000, 22_000);
    const hazard: SimBiomeHazard = {
      id: newEntityId(ctx.state),
      island: 1,
      kind: 'frostSquall',
      at: spot(22_000, 22_000),
      radius: fixedFromMilli(3800),
      direction: null,
      activeUntilTick: 260,
    };
    gather(ctx);
    pulseBiomeHazard(ctx, hazard);

    expect(unit.hp).toBe(unit.maxHp - FROST_SQUALL_DAMAGE);
    expect(unit.state).toBe('stunned');
    expect(unit.stunnedUntilTick).toBe(100 + FROST_SQUALL_STUN_TICKS);
    expect(unit.attackReadyTick).toBe(100 + FROST_SQUALL_SLOW_TICKS);
  });

  it('stormpeak lightningConduit chains damage + shock across up to 3 nearest units', () => {
    const ctx = setupWithBiome('stormpeak', true);
    ctx.state.tick = 100;
    const units = [
      raiderAt(ctx, 'vaulter', 22_100, 22_000),
      raiderAt(ctx, 'vaulter', 22_300, 22_000),
      raiderAt(ctx, 'vaulter', 22_600, 22_000),
      raiderAt(ctx, 'vaulter', 23_500, 22_000),
      raiderAt(ctx, 'vaulter', 24_000, 22_000),
    ];
    const hazard: SimBiomeHazard = {
      id: newEntityId(ctx.state),
      island: 1,
      kind: 'lightningConduit',
      at: spot(22_000, 22_000),
      radius: fixedFromMilli(3600),
      direction: null,
      activeUntilTick: 260,
    };
    gather(ctx);
    pulseBiomeHazard(ctx, hazard);

    const struck = units.filter((u) => u.hp === u.maxHp - LIGHTNING_CONDUIT_DAMAGE);
    expect(struck).toHaveLength(LIGHTNING_CONDUIT_MAX_TARGETS);
    expect(struck.map((u) => u.id)).toEqual(units.slice(0, 3).map((u) => u.id));
    for (const u of struck) {
      expect(u.stunnedUntilTick).toBe(100 + LIGHTNING_CONDUIT_STUN_TICKS);
    }
    expect(units[3]!.hp).toBe(units[3]!.maxHp);
    expect(units[4]!.hp).toBe(units[4]!.maxHp);
  });

  it('produces identical checksums and events across repeated deterministic runs', () => {
    const run = () => {
      const ctx = setupWithBiome('stormpeak', true);
      raiderAt(ctx, 'cragback', 22_000, 22_000);
      for (let t = 1; t <= 600; t++) {
        ctx.state.tick = t;
        gather(ctx);
        advanceBiomeHazards(ctx);
      }
      return { hash: hashState(ctx.state), pulses: ofType(ctx.events, 'biomeHazardPulse').length };
    };
    const first = run();
    const second = run();
    expect(first.pulses).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });
});
