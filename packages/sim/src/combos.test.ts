/**
 * Deterministic Elemental Cross-Ability Combos:
 * Singularity, Arc Overload, and Firestorm Sweep.
 */
import { fixedFromInt, fixedFromMilli } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  ARC_OVERLOAD_BONUS_DAMAGE,
  ARC_OVERLOAD_MAX_TARGETS,
  ARC_OVERLOAD_STUN_TICKS,
  FIRESTORM_BONUS_DAMAGE,
  SINGULARITY_BASE_KNOCKBACK,
  SINGULARITY_BONUS_DAMAGE,
  SINGULARITY_KNOCKBACK_PERMILLE,
  SINGULARITY_WINDOW_TICKS,
  checkAndTriggerCombo,
} from './combos.ts';
import { newEntityId } from './context.ts';
import * as fx from './fx.ts';
import { hashState } from './hash.ts';
import { at, ctxFor, gather, ofType, raidSetup, raiderAt, spot } from './testing.ts';

function addZone(
  ctx: ReturnType<typeof ctxFor>,
  opts: {
    ability: string;
    behaviour: string;
    owner: number;
    island: number;
    x: number;
    y: number;
    radiusMilli: number;
    startTick: number;
    endTick: number;
    direction?: number | null;
  },
) {
  const zone = {
    id: newEntityId(ctx.state),
    ability: opts.ability,
    owner: opts.owner,
    island: opts.island,
    at: spot(opts.x, opts.y),
    radius: fixedFromMilli(opts.radiusMilli),
    direction: opts.direction ?? null,
    startTick: opts.startTick,
    endTick: opts.endTick,
    behaviour: opts.behaviour,
    structure: null,
    amount: 4000,
  };
  ctx.state.zones.push(zone);
  return zone;
}

describe('singularity combo (Starstrike + Gravity Well)', () => {
  it('triggers within 50 ticks & overlapping radius: pulls inward, deals bonus damage, +60% rim knockback, and emits comboTriggered', () => {
    const ctx = ctxFor(raidSetup([at('boltTurret', 25, 22)]));
    ctx.state.tick = 40;
    addZone(ctx, {
      ability: 'gravityWell',
      behaviour: 'gravityWell',
      owner: 0,
      island: 1,
      x: 26_000,
      y: 22_000,
      radiusMilli: 3000,
      startTick: 10,
      endTick: 90,
    });

    // Defending vaulter standing near the combo zone.
    const defender = raiderAt(ctx, 'vaulter', 28_500, 22_000);
    defender.kind = 'defender';
    defender.owner = 1;
    const beforeHp = defender.hp;
    const beforeDist = fx.length(
      fx.sub(defender.pos.x, fixedFromMilli(26_000)),
      fx.sub(defender.pos.y, fixedFromMilli(22_000)),
    );
    const turret = ctx.state.structures[0]!;
    const turretBeforeHp = turret.hp;

    gather(ctx);
    const triggered = checkAndTriggerCombo(
      ctx,
      'starstrike',
      0,
      1,
      spot(26_000, 22_000),
      fixedFromMilli(2500),
    );

    expect(triggered).toBe('singularity');
    const afterDist = fx.length(
      fx.sub(defender.pos.x, fixedFromMilli(26_000)),
      fx.sub(defender.pos.y, fixedFromMilli(22_000)),
    );
    // Pulled inward toward the singularity core.
    expect(afterDist).toBeLessThan(beforeDist);
    // Dealt bonus damage to both enemy unit and structure.
    expect(defender.hp).toBe(beforeHp - SINGULARITY_BONUS_DAMAGE);
    expect(turret.hp).toBe(turretBeforeHp - SINGULARITY_BONUS_DAMAGE);

    // +60% rim knockback: push = 400_000 * 1.6 = 640_000 over vaulter mass 90.
    const expectedPush = Math.trunc(
      (SINGULARITY_BASE_KNOCKBACK * SINGULARITY_KNOCKBACK_PERMILLE) / 1000,
    );
    const expectedSpeed = fixedFromMilli(Math.trunc(expectedPush / 90));
    expect(defender.state).toBe('airborne');
    expect(ofType(ctx.events, 'unitKnockedBack')).toEqual([
      expect.objectContaining({ unit: defender.id, speed: expectedSpeed }),
    ]);

    const comboEvents = ofType(ctx.events, 'comboTriggered');
    expect(comboEvents).toHaveLength(1);
    expect(comboEvents[0]).toMatchObject({
      kind: 'singularity',
      owner: 0,
      island: 1,
      affected: [turret.id, defender.id].sort((a, b) => a - b),
    });
    expect(() => hashState(ctx.state)).not.toThrow();
  });

  it('does not trigger past the 50-tick (2.5s) window or without overlap', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20)]));
    addZone(ctx, {
      ability: 'gravityWell',
      behaviour: 'gravityWell',
      owner: 0,
      island: 1,
      x: 22_000,
      y: 22_000,
      radiusMilli: 3000,
      startTick: 10,
      endTick: 90,
    });

    // Past 50-tick window (tick 61 -> elapsed 51).
    ctx.state.tick = 10 + SINGULARITY_WINDOW_TICKS + 1;
    expect(
      checkAndTriggerCombo(ctx, 'starstrike', 0, 1, spot(22_000, 22_000), fixedFromMilli(2500)),
    ).toBeNull();

    // Inside window, but far away (no overlap).
    ctx.state.tick = 20;
    expect(
      checkAndTriggerCombo(ctx, 'starstrike', 0, 1, spot(35_000, 22_000), fixedFromMilli(2500)),
    ).toBeNull();
    expect(ofType(ctx.events, 'comboTriggered')).toHaveLength(0);
  });

  it('triggers in reverse order when Gravity Well overlaps an in-flight Starstrike', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 20, 20)]));
    ctx.state.tick = 15;
    ctx.state.projectiles.push({
      id: newEntityId(ctx.state),
      visual: 'starstrike',
      owner: 0,
      island: 1,
      from: { x: fixedFromInt(21), y: fixedFromInt(21), z: fixedFromInt(20) },
      to: { x: fixedFromInt(21), y: fixedFromInt(21), z: fx.ZERO },
      launchTick: 10,
      landTick: 30,
      apex: fx.ZERO,
      target: null,
      source: 0,
      fromDefender: false,
      damage: 350,
      bonus: [],
      splash: fixedFromMilli(2500),
      hits: 'both',
      knockback: 400_000,
    });

    const triggered = checkAndTriggerCombo(
      ctx,
      'gravityWell',
      0,
      1,
      spot(22_000, 21_000),
      fixedFromMilli(3000),
    );
    expect(triggered).toBe('singularity');
    expect(ofType(ctx.events, 'comboTriggered')).toHaveLength(1);
  });

  it('scales bonus damage with expedition comboDamagePermille relics', () => {
    const ctx = ctxFor(raidSetup([at('boltTurret', 21, 21)]));
    ctx.state.tick = 12;
    ctx.state.expedition = {
      stage: 2,
      maxStages: 5,
      // cinderOil (+250) + celestialOrrery (+750) = +1000 permille (2.0x damage).
      activeRelics: ['cinderOil', 'celestialOrrery'],
      pendingChoices: [],
      stageCleared: false,
    };
    addZone(ctx, {
      ability: 'gravityWell',
      behaviour: 'gravityWell',
      owner: 0,
      island: 1,
      x: 22_000,
      y: 22_000,
      radiusMilli: 3000,
      startTick: 10,
      endTick: 90,
    });
    const turret = ctx.state.structures[0]!;
    const beforeHp = turret.hp;

    checkAndTriggerCombo(ctx, 'starstrike', 0, 1, spot(22_000, 22_000), fixedFromMilli(2500));
    expect(turret.hp).toBe(beforeHp - SINGULARITY_BONUS_DAMAGE * 2);
  });
});

describe('arcOverload combo (Lightning Dash / Stormpiercer + Static Field)', () => {
  it('chains 24-tick stun + bonus damage across at most 4 enemy units/structures on Lightning Dash', () => {
    const ctx = ctxFor(raidSetup([at('boltTurret', 21, 21), at('quarry', 23, 21)]));
    ctx.state.tick = 30;
    addZone(ctx, {
      ability: 'staticField',
      behaviour: 'staticField',
      owner: 0,
      island: 1,
      x: 22_000,
      y: 22_000,
      radiusMilli: 4000,
      startTick: 20,
      endTick: 140,
    });

    // Place 4 defending vaulters + 2 structures nearby = 6 enemies total -> must cap at 4!
    const defenders = [
      raiderAt(ctx, 'vaulter', 22_100, 22_000),
      raiderAt(ctx, 'vaulter', 22_300, 22_000),
      raiderAt(ctx, 'vaulter', 22_500, 22_000),
      raiderAt(ctx, 'vaulter', 22_700, 22_000),
    ];
    for (const d of defenders) {
      d.kind = 'defender';
      d.owner = 1;
    }

    gather(ctx);
    const triggered = checkAndTriggerCombo(
      ctx,
      'lightningDash',
      0,
      1,
      spot(22_000, 22_000),
      fixedFromMilli(900),
    );

    expect(triggered).toBe('arcOverload');
    const event = ofType(ctx.events, 'comboTriggered')[0]!;
    expect(event.kind).toBe('arcOverload');
    expect(event.affected).toHaveLength(ARC_OVERLOAD_MAX_TARGETS);

    const stunnedCount = defenders.filter(
      (d) => d.stunnedUntilTick === 30 + ARC_OVERLOAD_STUN_TICKS && d.state === 'stunned',
    ).length;
    expect(stunnedCount).toBeGreaterThanOrEqual(2);

    const damagedTotal =
      defenders.filter((d) => d.hp === d.maxHp - ARC_OVERLOAD_BONUS_DAMAGE).length +
      ctx.state.structures.filter((s) => s.hp === s.maxHp - ARC_OVERLOAD_BONUS_DAMAGE).length;
    expect(damagedTotal).toBe(ARC_OVERLOAD_MAX_TARGETS);
  });

  it('triggers from Stormpiercer hitting near Static Field and stuns enemy raiders', () => {
    const ctx = ctxFor(raidSetup([at('stormpiercer', 20, 20)]));
    ctx.state.tick = 25;
    addZone(ctx, {
      ability: 'staticField',
      behaviour: 'staticField',
      owner: 1,
      island: 1,
      x: 24_000,
      y: 22_000,
      radiusMilli: 4000,
      startTick: 20,
      endTick: 140,
    });
    const raiderA = raiderAt(ctx, 'vaulter', 25_000, 22_000);
    const raiderB = raiderAt(ctx, 'vaulter', 25_500, 22_500);
    gather(ctx);

    const triggered = checkAndTriggerCombo(
      ctx,
      'stormpiercer',
      1,
      1,
      spot(25_000, 22_000),
      fixedFromMilli(500),
    );
    expect(triggered).toBe('arcOverload');
    expect(raiderA.stunnedUntilTick).toBe(25 + ARC_OVERLOAD_STUN_TICKS);
    expect(raiderB.stunnedUntilTick).toBe(25 + ARC_OVERLOAD_STUN_TICKS);
    expect(raiderA.hp).toBe(raiderA.maxHp - ARC_OVERLOAD_BONUS_DAMAGE);
    expect(raiderB.hp).toBe(raiderB.maxHp - ARC_OVERLOAD_BONUS_DAMAGE);
  });

  it('scales Arc Overload damage with comboDamagePermille relic', () => {
    const ctx = ctxFor(raidSetup([]));
    ctx.state.tick = 25;
    ctx.state.expedition = {
      stage: 3,
      maxStages: 5,
      activeRelics: ['cinderOil'], // +250 permille -> 1.25x
      pendingChoices: [],
      stageCleared: false,
    };
    addZone(ctx, {
      ability: 'staticField',
      behaviour: 'staticField',
      owner: 1,
      island: 1,
      x: 22_000,
      y: 22_000,
      radiusMilli: 4000,
      startTick: 20,
      endTick: 140,
    });
    const raider = raiderAt(ctx, 'vaulter', 22_500, 22_000);
    gather(ctx);

    checkAndTriggerCombo(ctx, 'stormpiercer', 1, 1, spot(22_500, 22_000), fixedFromMilli(500));
    const expected = Math.trunc((ARC_OVERLOAD_BONUS_DAMAGE * 1250) / 1000);
    expect(raider.hp).toBe(raider.maxHp - expected);
  });
});

describe('firestormSweep combo (Gust + Flarecaster / Sunlance / magmaFissure)', () => {
  it('ignites from a Flarecaster, scorches along the widening lane, and strips Ward shields', () => {
    const ctx = ctxFor(raidSetup([at('boltTurret', 25, 21)]));
    ctx.state.tick = 50;
    const turret = ctx.state.structures[0]!;
    turret.wardedUntilTick = 120;
    turret.wardStartTick = 48;
    const beforeHp = turret.hp;

    // Raider Flarecaster at Gust origin.
    raiderAt(ctx, 'flarecaster', 20_500, 22_000);
    // Enemy defender downrange in the widening lane (East, direction 0).
    const defender = raiderAt(ctx, 'vaulter', 26_000, 22_500);
    defender.kind = 'defender';
    defender.owner = 1;
    gather(ctx);

    const triggered = checkAndTriggerCombo(
      ctx,
      'gust',
      0,
      1,
      spot(20_000, 22_000),
      fixedFromMilli(4500),
      0,
    );

    expect(triggered).toBe('firestormSweep');
    // Ward shield stripped and scorching damage dealt right through it!
    expect(turret.wardedUntilTick).toBe(0);
    expect(turret.hp).toBe(beforeHp - FIRESTORM_BONUS_DAMAGE);
    expect(defender.hp).toBe(defender.maxHp - FIRESTORM_BONUS_DAMAGE);
    expect(ofType(ctx.events, 'comboTriggered')).toEqual([
      expect.objectContaining({ kind: 'firestormSweep', owner: 0, island: 1 }),
    ]);
  });

  it('ignites from a Sunlance structure or an active magmaFissure hazard', () => {
    // 1. Sunlance trigger.
    const ctxSun = ctxFor(raidSetup([at('sunlance', 22, 21)]));
    ctxSun.state.tick = 10;
    const sunlance = ctxSun.state.structures[0]!;
    sunlance.wardedUntilTick = 100;
    const resSun = checkAndTriggerCombo(
      ctxSun,
      'gust',
      0,
      1,
      spot(20_000, 22_000),
      fixedFromMilli(4500),
      0,
    );
    expect(resSun).toBe('firestormSweep');
    expect(sunlance.wardedUntilTick).toBe(0);
    expect(sunlance.hp).toBe(sunlance.maxHp - FIRESTORM_BONUS_DAMAGE);

    // 2. magmaFissure biome hazard trigger.
    const ctxMagma = ctxFor(raidSetup([at('quarry', 24, 21)]));
    ctxMagma.state.tick = 10;
    ctxMagma.state.hazards.push({
      id: newEntityId(ctxMagma.state),
      island: 1,
      kind: 'magmaFissure',
      at: spot(21_000, 22_000),
      radius: fixedFromMilli(3200),
      direction: null,
      activeUntilTick: 160,
    });
    const resMagma = checkAndTriggerCombo(
      ctxMagma,
      'gust',
      0,
      1,
      spot(20_000, 22_000),
      fixedFromMilli(4500),
      0,
    );
    expect(resMagma).toBe('firestormSweep');
    expect(ctxMagma.state.structures[0]!.hp).toBe(
      ctxMagma.state.structures[0]!.maxHp - FIRESTORM_BONUS_DAMAGE,
    );
  });

  it('does not trigger Gust firestorm when no fire source is present', () => {
    const ctx = ctxFor(raidSetup([at('quarry', 24, 21)]));
    ctx.state.tick = 10;
    const res = checkAndTriggerCombo(
      ctx,
      'gust',
      0,
      1,
      spot(20_000, 22_000),
      fixedFromMilli(4500),
      0,
    );
    expect(res).toBeNull();
    expect(ofType(ctx.events, 'comboTriggered')).toHaveLength(0);
  });

  it('is 100% deterministic across repeated runs', () => {
    const runOnce = () => {
      const ctx = ctxFor(raidSetup([at('boltTurret', 25, 22)]));
      ctx.state.tick = 25;
      addZone(ctx, {
        ability: 'gravityWell',
        behaviour: 'gravityWell',
        owner: 0,
        island: 1,
        x: 25_000,
        y: 22_000,
        radiusMilli: 3000,
        startTick: 10,
        endTick: 90,
      });
      const def = raiderAt(ctx, 'vaulter', 26_500, 22_000);
      def.kind = 'defender';
      def.owner = 1;
      gather(ctx);
      checkAndTriggerCombo(ctx, 'starstrike', 0, 1, spot(25_000, 22_000), fixedFromMilli(2500));
      return { hash: hashState(ctx.state), events: ctx.events };
    };
    const first = runOnce();
    const second = runOnce();
    expect(second.hash).toBe(first.hash);
    expect(second.events).toEqual(first.events);
  });
});
