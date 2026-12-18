/**
 * Shattersky 2.0 tactical agency & physics-combat upgrades:
 * - Perfect-Ward Parry (250ms = 5 ticks, Aether refund, relic scaling, knockback)
 * - 1-charge Mid-Raid Rally Flare (squad retasking, relic duration bonus)
 * - 1-click Instant Founding Quick-Blueprint deploy
 * - Domino Chain-Topples (1.15x topple reach + chainTopple event)
 * - Destructible Rim Crumbles (capped at 4/island) + pastRim knockoff hazard notches
 */
import { GAME_DATA } from '@shattersky/data';
import {
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type QuickBlueprintCommand,
  type RallyFlareCommand,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  CHAIN_TOPPLE_REACH_PERMILLE,
  MAX_RIM_CRUMBLES_PER_ISLAND,
  advanceTopples,
  damageStructure,
  strikeArea,
} from './combat.ts';
import * as fx from './fx.ts';
import { hashState } from './hash.ts';
import {
  PERFECT_WARD_MIN_DAMAGE,
  PERFECT_WARD_WINDOW_TICKS,
  RALLY_FLARE_DURATION_TICKS,
  applyQuickBlueprint,
  applyRallyFlare,
  checkQuickBlueprint,
  checkRallyFlare,
  tryPerfectWardParry,
} from './parry-rally.ts';
import { advancePhysics, pastRim } from './physics.ts';
import { at, ctxFor, gather, matchOf, ofType, raidSetup, raiderAt, spot } from './testing.ts';

describe('Perfect-Ward Parry', () => {
  it('triggers via damageStructure on a heavy hit within 5 ticks: refunds 50% Aether, knocks raiders back, and emits perfectWard', () => {
    const ctx = ctxFor(
      raidSetup([at('boltTurret', 20, 20)], [{ unitType: 'kindling', count: 1 }], {
        skystone: 0,
        aether: 100,
        starshards: 0,
      }),
    );
    const turret = ctx.state.structures[0]!;
    const turretDef = ctx.index.structure(turret.type)!;
    const defender = ctx.state.players[1]!;

    ctx.state.tick = 20;
    turret.wardStartTick = 20;
    turret.wardedUntilTick = 100;
    turret.wardParried = false;

    const nearRaider = raiderAt(ctx, 'kindling', 23_000, 21_000);
    const farRaider = raiderAt(ctx, 'kindling', 34_000, 21_000);
    gather(ctx);

    // Heavy hit at +3 ticks (within PERFECT_WARD_WINDOW_TICKS = 5).
    ctx.state.tick = 23;
    damageStructure(ctx, turret, turretDef, PERFECT_WARD_MIN_DAMAGE, nearRaider.id, 0);

    // Structure takes zero damage, parried flag set, 50% of 100 Aether refunded (+50).
    expect(turret.hp).toBe(turret.maxHp);
    expect(turret.wardParried).toBe(true);
    expect(defender.resources.aether).toBe(150);

    // Nearby raider knocked back, far raider untouched.
    expect(nearRaider.state).toBe('airborne');
    expect(farRaider.state).toBe('idle');

    const parryEvents = ofType(ctx.events, 'perfectWard');
    expect(parryEvents).toEqual([
      expect.objectContaining({
        defender: 1,
        island: 1,
        structure: turret.id,
        refundedAether: 50,
        knockedBack: [nearRaider.id],
      }),
    ]);

    // A second heavy hit on the same Ward cannot parry twice.
    ctx.events = [];
    ctx.state.tick = 24;
    damageStructure(ctx, turret, turretDef, 120, nearRaider.id, 0);
    expect(ofType(ctx.events, 'perfectWard')).toHaveLength(0);
    expect(defender.resources.aether).toBe(150);
  });

  it('scales Aether refund with perfectWardRefundPermille relic (aegisMirror +40%)', () => {
    const ctx = ctxFor(
      raidSetup([at('boltTurret', 20, 20)], [], { skystone: 0, aether: 100, starshards: 0 }),
    );
    ctx.state.expedition = {
      stage: 2,
      maxStages: 5,
      activeRelics: ['aegisMirror'], // +400 permille -> 50 * 1.4 = 70 Aether
      pendingChoices: [],
      stageCleared: false,
    };
    const turret = ctx.state.structures[0]!;
    ctx.state.tick = 10;
    turret.wardStartTick = 10;
    turret.wardedUntilTick = 90;

    const ok = tryPerfectWardParry(ctx, turret, 100, null);
    expect(ok).toBe(true);
    expect(ctx.state.players[1]!.resources.aether).toBe(170);
    expect(ofType(ctx.events, 'perfectWard')[0]?.refundedAether).toBe(70);
  });

  it('ignores light hits (< 60) and hits arriving past the 5-tick parry window', () => {
    const ctx = ctxFor(raidSetup([at('boltTurret', 20, 20)]));
    const turret = ctx.state.structures[0]!;
    turret.wardStartTick = 10;
    turret.wardedUntilTick = 90;

    // Light hit inside window -> no parry.
    ctx.state.tick = 12;
    expect(tryPerfectWardParry(ctx, turret, PERFECT_WARD_MIN_DAMAGE - 1, null)).toBe(false);
    expect(turret.wardParried).toBe(false);

    // Heavy hit past window (10 + 6 = 16 > 5 ticks elapsed) -> no parry.
    ctx.state.tick = 10 + PERFECT_WARD_WINDOW_TICKS + 1;
    expect(tryPerfectWardParry(ctx, turret, 120, null)).toBe(false);
    expect(turret.wardParried).toBe(false);
    expect(ofType(ctx.events, 'perfectWard')).toHaveLength(0);
  });
});

describe('Mid-Raid Rally Flare', () => {
  it('validates raid state, target validity, rim bounds, and 1-charge limit', () => {
    const ctx = ctxFor(raidSetup([at('starheart', 20, 20), at('snapmine', 15, 15)]));
    const attacker = ctx.state.players[0]!;
    const defender = ctx.state.players[1]!;
    const starheart = ctx.state.structures[0]!;
    const trap = ctx.state.structures[1]!;

    const validCmd: RallyFlareCommand = {
      type: 'rallyFlare',
      at: spot(22_000, 22_000),
      target: starheart.id,
    };

    expect(checkRallyFlare(ctx, defender, validCmd)).toBe('notRaiding');
    expect(
      checkRallyFlare(ctx, attacker, {
        type: 'rallyFlare',
        at: spot(90_000, 22_000),
        target: null,
      }),
    ).toBe('unknownTarget');
    expect(
      checkRallyFlare(ctx, attacker, {
        type: 'rallyFlare',
        at: spot(15_500, 15_500),
        target: trap.id,
      }),
    ).toBe('unknownTarget');
    expect(checkRallyFlare(ctx, attacker, validCmd)).toBeNull();
  });

  it('retasks all living raiding squads toward target or point, honors rallyDurationBonusMs relic, and spends charge', () => {
    const ctx = ctxFor(raidSetup([at('starheart', 20, 20), at('quarry', 12, 12)]));
    ctx.state.tick = 50;
    ctx.state.expedition = {
      stage: 1,
      maxStages: 5,
      activeRelics: ['rallyHornBrass'], // +4000ms = +80 ticks
      pendingChoices: [],
      stageCleared: false,
    };
    const attacker = ctx.state.players[0]!;
    const raid = ctx.state.raids[0]!;
    const starheart = ctx.state.structures[0]!;

    const fighter = raiderAt(ctx, 'kindling', 10_000, 10_000);
    fighter.goal = ctx.state.structures[1]!.id;
    fighter.foe = 999;
    const healer = raiderAt(ctx, 'mendwing', 10_000, 11_000);
    const defenderUnit = raiderAt(ctx, 'kindling', 20_000, 20_000);
    defenderUnit.kind = 'defender';
    defenderUnit.owner = 1;
    gather(ctx);

    const cmd: RallyFlareCommand = {
      type: 'rallyFlare',
      at: spot(22_000, 22_000),
      target: starheart.id,
    };
    applyRallyFlare(ctx, attacker, cmd);

    expect(raid.rallyFlareUsed).toBe(true);
    expect(raid.rallyTarget).toEqual(spot(22_000, 22_000));
    expect(raid.rallyExpiresTick).toBe(50 + RALLY_FLARE_DURATION_TICKS + ticksFromMs(4000));
    expect(fighter.order).toEqual({ kind: 'structure', structure: starheart.id });
    expect(fighter.goal).toBe(starheart.id);
    expect(fighter.foe).toBeNull();
    // Non-combat healer gets a point order toward the rallied structure's centre.
    expect(healer.order?.kind).toBe('point');
    // Defenders on the island are untouched.
    expect(defenderUnit.order).toBeNull();

    expect(ofType(ctx.events, 'rallyFlareUsed')).toEqual([
      expect.objectContaining({
        player: attacker.id,
        raid: raid.id,
        island: raid.island,
        target: starheart.id,
      }),
    ]);

    // Second rally attempt is rejected as 'rallyUsed'.
    expect(checkRallyFlare(ctx, attacker, cmd)).toBe('rallyUsed');
  });
});

describe('Instant Founding Quick-Blueprint', () => {
  it('places affordable valid structures during Founding, skips invalid/unaffordable entries, and runs only once', () => {
    const ctx = ctxFor(
      matchOf(
        {
          tier: 1,
          resources: { skystone: 200, aether: 100, starshards: 0 },
          layout: [at('starheart', 20, 20)],
        },
        {
          tier: 1,
          resources: { skystone: 200, aether: 100, starshards: 0 },
          layout: [at('starheart', 20, 20)],
        },
      ),
    );
    const player = ctx.state.players[0]!;
    const cmd: QuickBlueprintCommand = {
      type: 'quickBlueprint',
      structures: [
        // Occupied by Starheart -> skipped cleanly.
        { structureType: 'wall', tile: { tx: 20, ty: 20 }, facing: 0 },
        // Outside build area -> skipped cleanly.
        { structureType: 'wall', tile: { tx: 1, ty: 1 }, facing: 0 },
        // Valid affordable walls & quarry.
        { structureType: 'wall', tile: { tx: 18, ty: 20 }, facing: 0 },
        { structureType: 'wall', tile: { tx: 18, ty: 21 }, facing: 0 },
        { structureType: 'quarry', tile: { tx: 14, ty: 20 }, facing: 0 },
      ],
    };

    expect(checkQuickBlueprint(ctx, player, cmd)).toBeNull();
    applyQuickBlueprint(ctx, player, cmd);

    expect(player.blueprintQuickDeployed).toBe(true);
    const placed = ofType(ctx.events, 'structurePlaced');
    expect(placed.map((e) => e.structureType)).toEqual(['wall', 'wall', 'quarry']);
    expect(player.resources.skystone).toBeLessThan(200);
    expect(() => hashState(ctx.state)).not.toThrow();

    // Cannot deploy a second time in the same match.
    expect(checkQuickBlueprint(ctx, player, cmd)).toBe('limitReached');
  });

  it('rejects quickBlueprint outside the Founding phase', () => {
    const ctx = ctxFor(raidSetup([at('starheart', 20, 20)]));
    // provingGround starts in openWar.
    const cmd: QuickBlueprintCommand = {
      type: 'quickBlueprint',
      structures: [{ structureType: 'wall', tile: { tx: 18, ty: 20 }, facing: 0 }],
    };
    expect(checkQuickBlueprint(ctx, ctx.state.players[0]!, cmd)).toBe('notFounding');
  });
});

describe('Domino Chain-Topples & Destructible Rim Crumbles', () => {
  const TOPPLE_TICKS = ticksFromMs(GAME_DATA.rules.physics.toppleMs);
  const WATCHSPIRE = GAME_DATA.structures.find((def) => def.id === 'watchspire')!;

  it('chains a falling tall structure into an adjacent tall structure with 1.15x reach and emits chainTopple', () => {
    // Two Watchspires lined up along East (x = 20..21 and x = 25..26).
    const ctx = ctxFor(raidSetup([at('watchspire', 20, 20), at('watchspire', 25, 20)]));
    const first = ctx.state.structures[0]!;
    const second = ctx.state.structures[1]!;

    // Fell the first Watchspire eastward (direction 0).
    damageStructure(ctx, first, WATCHSPIRE, first.hp, null, 0);
    expect(ctx.state.topples).toHaveLength(1);
    const baseReach = ctx.state.topples[0]!.reach;

    ctx.events = [];
    ctx.state.tick += TOPPLE_TICKS;
    gather(ctx);
    advanceTopples(ctx);

    // Second Watchspire was destroyed and chain-toppled with 1.15x reach!
    expect(second.state).toBe('destroyed');
    expect(ofType(ctx.events, 'chainTopple')).toEqual([
      expect.objectContaining({
        fromStructure: first.id,
        toStructure: second.id,
        island: 1,
        direction: 0,
      }),
    ]);
    expect(ctx.state.topples).toHaveLength(1);
    expect(ctx.state.topples[0]!.structure).toBe(second.id);
    expect(ctx.state.topples[0]!.reach).toBe(
      fx.scale(baseReach, CHAIN_TOPPLE_REACH_PERMILLE, 1000),
    );
  });

  it('spawns Destructible Rim Crumbles near the rim from heavy blasts & topples, capped at 4 per island', () => {
    const ctx = ctxFor(raidSetup([at('watchspire', 34, 21)]));
    const island = ctx.state.islands[1]!;
    const heavyBlow = { damage: 250, bonus: [], knockback: 300_000, source: null };

    // Center blast (> 3 tiles inside rim) does NOT spawn a rim crumble.
    strikeArea(ctx, 1, spot(22_000, 22_000), fixedFromInt(2), 'ground', heavyBlow, false, 0);
    expect(island.rimCrumbles).toHaveLength(0);

    // Topple landing within 3 tiles of rimRadius (34..35 base -> tip at ~42.89, dist ~20.89 vs rim 22).
    const spire = ctx.state.structures[0]!;
    damageStructure(ctx, spire, WATCHSPIRE, spire.hp, null, 0);
    ctx.state.tick += TOPPLE_TICKS;
    gather(ctx);
    advanceTopples(ctx);
    expect(island.rimCrumbles).toHaveLength(1);

    // Five more heavy blasts near the rim -> capped strictly at 4 per island!
    for (let i = 0; i < 5; i++) {
      strikeArea(
        ctx,
        1,
        spot(42_500, 20_000 + i * 1_000),
        fixedFromInt(2),
        'ground',
        heavyBlow,
        false,
        0,
      );
    }
    expect(island.rimCrumbles).toHaveLength(MAX_RIM_CRUMBLES_PER_ISLAND);
    expect(ofType(ctx.events, 'rimCrumble')).toHaveLength(MAX_RIM_CRUMBLES_PER_ISLAND);
    expect(() => hashState(ctx.state)).not.toThrow();
  });

  it('pastRim treats rimCrumbles gap circles as real knockoff hazards for ground units, not flyers', () => {
    const ctx = ctxFor(raidSetup([]));
    const island = ctx.state.islands[1]!;
    // Create a rim crumble centered at (41, 22) with radius 2 tiles (still inside rimRadius = 22 -> x = 44!).
    strikeArea(
      ctx,
      1,
      spot(41_000, 22_000),
      fixedFromInt(2),
      'ground',
      { damage: 300, bonus: [], knockback: 300_000, source: null },
      false,
      0,
    );
    expect(island.rimCrumbles).toHaveLength(1);

    // Ground unit landing right inside the crumble notch (41, 22 is inside rimRadius 22!).
    const ground = raiderAt(ctx, 'kindling', 40_500, 22_000);
    expect(pastRim(island, ground)).toBe(true);
    ground.state = 'airborne';
    ground.vel.x = fixedFromMilli(100);
    ground.climb = fixedFromMilli(100);

    // Flyer landing over the exact same crumble notch hovers safely.
    const flyer = raiderAt(ctx, 'thunderManta', 40_500, 22_000);
    flyer.state = 'airborne';
    flyer.vel.x = fixedFromMilli(100);
    flyer.climb = fixedFromMilli(100);

    for (let i = 0; i < 30; i++) {
      ctx.state.tick += 1;
      gather(ctx);
      advancePhysics(ctx);
    }

    expect(ground.hp).toBe(0);
    expect(ofType(ctx.events, 'unitDied')).toEqual([
      expect.objectContaining({ unit: ground.id, cause: 'fell' }),
    ]);
    expect(flyer.hp).toBe(flyer.maxHp);
    expect(flyer.state).toBe('idle');
  });
});
