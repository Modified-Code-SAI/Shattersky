import { bossTitanById } from '@shattersky/data';
import { BOSS_TITAN_IDS, fixedFromInt, fixedFromMilli, ticksFromMs } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  BOSS_INITIAL_ATTACK_DELAY_TICKS,
  advanceBossTitans,
  damageBossTitan,
  pickDensestRaiderCluster,
  spawnBossTitan,
} from './bosses.ts';
import { hashState } from './hash.ts';
import { at, ctxFor, duel, gather, ofType, raiderAt } from './testing.ts';

describe('Multi-Phase Biome Boss Titans', () => {
  it('spawns all 4 Boss Titans anchored at Starheart centre with deterministic hashable state', () => {
    for (const bossId of BOSS_TITAN_IDS) {
      const ctx = ctxFor(duel({}, { layout: [at('starheart', 20, 28)] }));
      const boss = spawnBossTitan(ctx.state, bossId, 1);
      const def = bossTitanById(bossId);

      expect(boss.bossId).toBe(bossId);
      expect(boss.island).toBe(1);
      expect(boss.hp).toBe(def.baseHp);
      expect(boss.maxHp).toBe(def.baseHp);
      expect(boss.phase).toBe(1);
      expect(boss.weakPointExposed).toBe(false);
      expect(boss.defeated).toBe(false);
      // Anchored at Starheart (20, 28) centre -> (22, 30).
      expect(boss.pos).toEqual({ x: fixedFromInt(22), y: fixedFromInt(30) });
      expect(ctx.state.bosses).toHaveLength(1);
      expect(() => hashState(ctx.state)).not.toThrow();
    }
  });

  it('scales Boss Titan max HP by +35% under the bossEnrage mutator', () => {
    const setup = {
      ...duel({}, { layout: [at('starheart', 20, 20)] }),
      mutators: ['bossEnrage' as const],
    };
    const ctx = ctxFor(setup);
    const boss = spawnBossTitan(ctx.state, 'solarWyrm', 1);
    const expectedHp = Math.trunc((bossTitanById('solarWyrm').baseHp * 1350) / 1000);
    expect(boss.maxHp).toBe(expectedHp);
    expect(boss.hp).toBe(expectedHp);
  });

  it('applies relic bossDamagePermille and weakPointBonusPermille multipliers accurately', () => {
    const ctx = ctxFor({
      ...duel({}, { layout: [at('starheart', 20, 20)] }),
      mode: 'expedition',
      expeditionStage: 2,
      relicIds: ['titanbaneSpear'], // +300 bossDamagePermille, +350 weakPointBonusPermille
    });
    const boss = spawnBossTitan(ctx.state, 'verdantWarden', 1);
    const def = bossTitanById('verdantWarden'); // weakPointBonusPermille = 1750

    // Normal hit: 100 * 1.30 = 130.
    const normalApplied = damageBossTitan(ctx, boss, 100, null);
    expect(normalApplied).toBe(130);
    expect(boss.hp).toBe(def.baseHp - 130);

    // Weak-point exposed hit: 100 * 1.30 = 130 -> 130 * (1750 + 350) / 1000 = 273.
    boss.weakPointExposed = true;
    boss.weakPointEndsTick = 100;
    const weakApplied = damageBossTitan(ctx, boss, 100, null);
    expect(weakApplied).toBe(273);
    expect(boss.hp).toBe(def.baseHp - 130 - 273);
  });

  it('triggers 70% (phase 2) and 35% (phase 3) shifts with knockback bursts and marks defeated at 0 HP', () => {
    const ctx = ctxFor(duel({}, { layout: [at('starheart', 20, 20)] }));
    const boss = spawnBossTitan(ctx.state, 'verdantWarden', 1); // baseHp = 4200
    // Place one raider near the boss (within 5-tile phase burst) and one far away.
    const nearRaider = raiderAt(ctx, 'kindling', 24_000, 22_000);
    const farRaider = raiderAt(ctx, 'kindling', 35_000, 22_000);
    gather(ctx);

    // Drop HP from 4200 to 2940 (exact 70% threshold) -> phase 2!
    damageBossTitan(ctx, boss, 1260, nearRaider.id);
    expect(boss.phase).toBe(2);
    expect(ofType(ctx.events, 'bossPhaseShift')).toHaveLength(1);
    expect(ofType(ctx.events, 'bossPhaseShift')[0]).toMatchObject({
      boss: boss.id,
      bossId: 'verdantWarden',
      phase: 2,
    });
    const knocked = ofType(ctx.events, 'unitKnockedBack').map((e) => e.unit);
    expect(knocked).toContain(nearRaider.id);
    expect(knocked).not.toContain(farRaider.id);
    expect(nearRaider.state).toBe('airborne');

    // Reset near raider to ground and drop below 35% (1470 HP) -> phase 3!
    ctx.events = [];
    nearRaider.state = 'idle';
    damageBossTitan(ctx, boss, 1500, nearRaider.id);
    expect(boss.phase).toBe(3);
    expect(ofType(ctx.events, 'bossPhaseShift')).toHaveLength(1);
    expect(ofType(ctx.events, 'bossPhaseShift')[0]?.phase).toBe(3);
    expect(ofType(ctx.events, 'unitKnockedBack').map((e) => e.unit)).toContain(nearRaider.id);

    // Lethal blow -> defeated = true, hp = 0, further damage ignored.
    ctx.events = [];
    damageBossTitan(ctx, boss, 5000, nearRaider.id);
    expect(boss.hp).toBe(0);
    expect(boss.defeated).toBe(true);
    expect(boss.telegraph).toBeNull();
    expect(damageBossTitan(ctx, boss, 500, nearRaider.id)).toBe(0);
  });

  it('schedules telegraphs on the densest raider cluster, impacts on impactTick, and exposes weak point', () => {
    const ctx = ctxFor(duel({}, { layout: [at('starheart', 20, 20)] }));
    const boss = spawnBossTitan(ctx.state, 'verdantWarden', 1);
    const attack = bossTitanById('verdantWarden').phaseAttacks[0]; // hexSlam

    // Lone raider west, dense cluster of 3 Cragbacks (high HP so they survive impact) east.
    const lone = raiderAt(ctx, 'cragback', 12_000, 22_000);
    const c1 = raiderAt(ctx, 'cragback', 28_000, 22_000);
    const c2 = raiderAt(ctx, 'cragback', 29_000, 22_500);
    const c3 = raiderAt(ctx, 'cragback', 28_500, 21_500);
    gather(ctx);

    const centroid = pickDensestRaiderCluster([lone, c1, c2, c3], boss.pos, fixedFromMilli(4200));
    expect(centroid.x).toBeGreaterThan(fixedFromInt(27));

    // Advance to initial attack tick -> telegraph scheduled on the east cluster.
    ctx.state.tick = BOSS_INITIAL_ATTACK_DELAY_TICKS;
    advanceBossTitans(ctx);
    expect(boss.telegraph).not.toBeNull();
    expect(boss.telegraph?.kind).toBe('hexSlam');
    expect(boss.telegraph?.at).toEqual(centroid);
    const impactTick = boss.telegraph!.impactTick;
    expect(impactTick).toBe(ctx.state.tick + ticksFromMs(attack.windupMs));

    // Advance to impactTick -> east cluster takes damage, west lone raider unharmed, weak point opens!
    ctx.events = [];
    ctx.state.tick = impactTick;
    advanceBossTitans(ctx);
    expect(boss.telegraph).toBeNull();
    expect(boss.weakPointExposed).toBe(true);
    expect(boss.weakPointEndsTick).toBe(impactTick + ticksFromMs(attack.weakPointMs));
    expect(c1.hp).toBe(c1.maxHp - attack.damage);
    expect(c2.hp).toBe(c2.maxHp - attack.damage);
    expect(c3.hp).toBe(c3.maxHp - attack.damage);
    expect(lone.hp).toBe(lone.maxHp);

    const shifts = ofType(ctx.events, 'bossPhaseShift');
    expect(shifts).toHaveLength(1);
    expect(shifts[0]?.weakPointExposed).toBe(true);

    // Advance to weakPointEndsTick -> weak point closes cleanly.
    ctx.events = [];
    ctx.state.tick = boss.weakPointEndsTick;
    advanceBossTitans(ctx);
    expect(boss.weakPointExposed).toBe(false);
    expect(ofType(ctx.events, 'bossPhaseShift')[0]?.weakPointExposed).toBe(false);
    expect(() => hashState(ctx.state)).not.toThrow();
  });

  it('executes lineSweep telegraphs along directional lanes (Solar Wyrm Furnace Lance)', () => {
    const ctx = ctxFor(duel({}, { layout: [at('starheart', 20, 20)] }));
    const boss = spawnBossTitan(ctx.state, 'solarWyrm', 1); // phase 1 = lineSweep
    const inLane = raiderAt(ctx, 'cragback', 28_000, 22_000);
    const offLane = raiderAt(ctx, 'cragback', 22_000, 32_000);
    gather(ctx);

    ctx.state.tick = BOSS_INITIAL_ATTACK_DELAY_TICKS;
    advanceBossTitans(ctx);
    expect(boss.telegraph?.kind).toBe('lineSweep');
    expect(boss.telegraph?.direction).not.toBeNull();

    // Target was east (inLane); verify inLane takes lineSweep damage and offLane does not.
    ctx.state.tick = boss.telegraph!.impactTick;
    advanceBossTitans(ctx);
    expect(inLane.hp).toBeLessThan(inLane.maxHp);
    expect(offLane.hp).toBe(offLane.maxHp);
  });

  it('executes ringNova and meteorSalvo telegraphs with damage, knockback, and weak-point windows', () => {
    // ringNova: Glacial Sovereign phase 1 (Permafrost Decree)
    const novaCtx = ctxFor(duel({}, { layout: [at('starheart', 20, 20)] }));
    const novaBoss = spawnBossTitan(novaCtx.state, 'glacialSovereign', 1);
    const novaTarget = raiderAt(novaCtx, 'cragback', 25_000, 22_000);
    gather(novaCtx);

    novaCtx.state.tick = BOSS_INITIAL_ATTACK_DELAY_TICKS;
    advanceBossTitans(novaCtx);
    expect(novaBoss.telegraph?.kind).toBe('ringNova');
    expect(novaBoss.telegraph?.direction).toBeNull();

    novaCtx.events = [];
    novaCtx.state.tick = novaBoss.telegraph!.impactTick;
    advanceBossTitans(novaCtx);
    expect(novaTarget.hp).toBe(
      novaTarget.maxHp - bossTitanById('glacialSovereign').phaseAttacks[0].damage,
    );
    expect(novaBoss.weakPointExposed).toBe(true);
    expect(ofType(novaCtx.events, 'bossPhaseShift')[0]?.weakPointExposed).toBe(true);

    // meteorSalvo: Solar Wyrm phase 2 (Cinder Crucible)
    const salvoCtx = ctxFor(duel({}, { layout: [at('starheart', 20, 20)] }));
    const salvoBoss = spawnBossTitan(salvoCtx.state, 'solarWyrm', 1);
    salvoBoss.phase = 2;
    const salvoTarget = raiderAt(salvoCtx, 'cragback', 26_000, 22_000);
    const salvoLight = raiderAt(salvoCtx, 'kindling', 26_500, 22_000);
    gather(salvoCtx);

    salvoCtx.state.tick = BOSS_INITIAL_ATTACK_DELAY_TICKS;
    advanceBossTitans(salvoCtx);
    expect(salvoBoss.telegraph?.kind).toBe('meteorSalvo');

    salvoCtx.events = [];
    salvoCtx.state.tick = salvoBoss.telegraph!.impactTick;
    advanceBossTitans(salvoCtx);
    expect(salvoTarget.hp).toBe(
      salvoTarget.maxHp - bossTitanById('solarWyrm').phaseAttacks[1].damage,
    );
    // Light Kindling (80 HP) dies to 295-damage meteorSalvo impact.
    expect(salvoLight.hp).toBe(0);
    expect(salvoBoss.weakPointExposed).toBe(true);
  });

  it('allows raiders attacking the Starheart or standing in boss vicinity to damage the boss', () => {
    const ctx = ctxFor(duel({}, { layout: [at('starheart', 20, 20)] }));
    const starheart = ctx.state.structures[0]!;
    const boss = spawnBossTitan(ctx.state, 'glacialSovereign', 1);
    const startHp = boss.hp;

    // 1. Raider in vicinity deals damage on attack cadence without needing structureDamaged.
    const nearRaider = raiderAt(ctx, 'kindling', 23_000, 22_000);
    const farRaider = raiderAt(ctx, 'kindling', 36_000, 22_000);
    gather(ctx);

    ctx.state.tick = 1;
    advanceBossTitans(ctx);
    expect(boss.hp).toBe(startHp - 15); // Kindling level 1 damage = 15
    expect(nearRaider.attackReadyTick).toBeGreaterThan(1);
    expect(farRaider.attackReadyTick).toBe(0);

    // 2. structureDamaged on the Starheart also transfers damage to the boss.
    const hpAfterVicinity = boss.hp;
    ctx.events = [
      {
        tick: 2,
        type: 'structureDamaged',
        structure: starheart.id,
        island: 1,
        amount: 200,
        hp: starheart.hp - 200,
        source: farRaider.id,
      },
    ];
    ctx.state.tick = 2;
    advanceBossTitans(ctx);
    expect(boss.hp).toBe(hpAfterVicinity - 200);
  });

  it('produces identical state hashes across repeated deterministic runs', () => {
    const run = () => {
      const ctx = ctxFor(duel({}, { layout: [at('starheart', 20, 20)] }));
      const boss = spawnBossTitan(ctx.state, 'tempestLeviathan', 1);
      raiderAt(ctx, 'cragback', 24_000, 22_000);
      raiderAt(ctx, 'kindling', 24_500, 22_500);
      gather(ctx);
      for (let t = 1; t <= 120; t += 1) {
        ctx.events = [];
        ctx.state.tick = t;
        advanceBossTitans(ctx);
      }
      return { hash: hashState(ctx.state), hp: boss.hp, phase: boss.phase };
    };
    expect(run()).toEqual(run());
  });
});
