/**
 * What a raid wins and what falling towers do: loot, and toppling.
 */
import { GAME_DATA } from '@shattersky/data';
import { ticksFromMs, type MatchSetup, type ResourcesView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { advanceTopples, damageStructure } from './combat.ts';
import { findById, type Ctx } from './context.ts';
import { createSim } from './sim.ts';
import {
  NOTHING,
  at,
  ctxFor,
  from,
  gather,
  land,
  ofType,
  raidSetup,
  raiderAt,
  runRaid,
} from './testing.ts';

/** Destroys a structure with one blow from the west, so anything tall falls east. */
function fell(ctx: Ctx, id: number): void {
  const structure = findById(ctx.state.structures, id)!;
  damageStructure(ctx, structure, ctx.index.structure(structure.type)!, 1_000_000, null, 0);
}

describe('loot', () => {
  const HELD: ResourcesView = { skystone: 400, aether: 300, starshards: 10 };
  /** Every Sigil brings the raider a few Starshards of its own, on top of the loot. */
  const SHARDS = GAME_DATA.rules.sigils.starshards;

  /**
   * Seat 0, with a Starheart to bank loot in, raids seat 1, who holds `HELD`
   * in a Stone Vault (id 2) and a Starheart (id 3).
   */
  function lootSetup(players = 2): MatchSetup {
    const raider = {
      team: 0,
      tier: 1,
      resources: NOTHING,
      layout: [at('starheart', 20, 20)],
      squads: [],
      paragon: null,
    };
    const target = {
      team: 1,
      tier: 1,
      resources: HELD,
      layout: [at('stoneVault', 14, 20), at('starheart', 20, 20)],
      squads: [],
      paragon: null,
    };
    return {
      seed: 1,
      mode: 'provingGround',
      length: 'standard',
      players: players === 2 ? [raider, target] : [raider, target, { ...raider, layout: [] }],
      openingRaids: [{ attacker: 0, defender: 1 }],
    };
  }

  it('puts a share of what the target holds on offer when the raid begins', () => {
    const ctx = ctxFor(lootSetup());
    // A fifth of the Skystone and Aether, a tenth of the Starshards.
    expect(ctx.state.raids[0]).toMatchObject({
      lootOnOffer: { skystone: 80, aether: 60, starshards: 1 },
      storeCapacity: { skystone: 2000, aether: 500, starshards: 50 },
      loot: NOTHING,
    });
  });

  it('gives up each store share as it falls, and banks it at once', () => {
    const ctx = ctxFor(lootSetup());
    const [raider, target] = ctx.state.players;

    // The vault is three quarters of the Skystone storage.
    fell(ctx, 2);
    expect(ofType(ctx.events, 'lootTaken')).toEqual([
      expect.objectContaining({ structure: 2, resource: 'skystone', amount: 60 }),
    ]);
    // Half the structures are down, which is the Breach Sigil.
    expect(raider!.resources).toEqual({ skystone: 60, aether: 0, starshards: SHARDS });
    expect(target!.resources).toEqual({ skystone: 340, aether: 300, starshards: 10 });
    expect(target!.storage).toEqual({ skystone: 500, aether: 500, starshards: 50 });

    // The Starheart is all the rest.
    fell(ctx, 3);
    expect(ctx.state.raids[0]!.loot).toEqual({ skystone: 80, aether: 60, starshards: 1 });
    expect(raider!.resources).toEqual({ skystone: 80, aether: 60, starshards: 1 + 3 * SHARDS });
    expect(target!.resources).toEqual({ skystone: 320, aether: 240, starshards: 9 });
    expect(ofType(ctx.events, 'lootTaken').map((event) => [event.resource, event.amount])).toEqual([
      ['skystone', 60],
      ['skystone', 20],
      ['aether', 60],
      ['starshards', 1],
    ]);
  });

  it('cannot take what the target has spent since the raid began', () => {
    const ctx = ctxFor(lootSetup());
    ctx.state.players[1]!.resources.skystone = 25;
    fell(ctx, 2);
    expect(ctx.state.raids[0]!.loot.skystone).toBe(25);
    expect(ctx.state.players[1]!.resources.skystone).toBe(0);
    fell(ctx, 3);
    expect(ctx.state.raids[0]!.loot.skystone).toBe(25);
  });

  it('loses what will not fit in the raider own stores', () => {
    const ctx = ctxFor(lootSetup());
    const raider = ctx.state.players[0]!;
    raider.resources.skystone = 470;
    fell(ctx, 2);
    // 60 was taken, and only 30 of it found room.
    expect(raider.resources.skystone).toBe(500);
    expect(ctx.state.players[1]!.resources.skystone).toBe(340);
    expect(ctx.state.raids[0]!.loot.skystone).toBe(60);
  });

  it('splits it evenly between partners, the odd one to the first', () => {
    const ctx = ctxFor(lootSetup(3));
    ctx.state.raids[0]!.attackers = [0, 2];
    // The partner needs somewhere to keep it.
    ctx.state.players[2]!.storage = { skystone: 500, aether: 500, starshards: 50 };
    fell(ctx, 2);
    fell(ctx, 3);
    const sigils = 3 * SHARDS;
    expect(ctx.state.players[0]!.resources).toEqual({
      skystone: 40,
      aether: 30,
      starshards: 1 + sigils,
    });
    expect(ctx.state.players[2]!.resources).toEqual({
      skystone: 40,
      aether: 30,
      starshards: sigils,
    });
  });

  it('gives nothing for a structure that falls with no raid on', () => {
    const setup = { ...lootSetup(), openingRaids: [] };
    const ctx = ctxFor(setup);
    fell(ctx, 2);
    expect(ofType(ctx.events, 'lootTaken')).toHaveLength(0);
    expect(ctx.state.players[1]!.resources).toEqual(HELD);
    // Its storage is gone all the same.
    expect(ctx.state.players[1]!.storage.skystone).toBe(500);
  });

  it('reports the loot of a whole raid when it ends', () => {
    const sim = createSim({
      ...lootSetup(),
      players: lootSetup().players.map((player, seat) =>
        seat === 0 ? { ...player, squads: [{ unitType: 'kindling', count: 3 }] } : player,
      ),
    });
    const events = runRaid(sim, [
      from(0, land('kindling', 3_000, 21_500)),
      from(0, land('kindling', 21_500, 3_000)),
      from(0, land('kindling', 41_000, 21_500)),
    ]);
    expect(ofType(events, 'raidEnded')[0]).toMatchObject({
      reason: 'ruin',
      sigils: ['breach', 'heartfall', 'ruin'],
      loot: { skystone: 80, aether: 60, starshards: 1 },
    });
    expect(sim.world.players[0]!.resources).toEqual({
      skystone: 80,
      aether: 60,
      starshards: 1 + 3 * SHARDS,
    });
  });
});

describe('a toppling tower', () => {
  const TOPPLE_TICKS = ticksFromMs(GAME_DATA.rules.physics.toppleMs);
  const SPIRE = GAME_DATA.structures.find((def) => def.id === 'watchspire')!;
  const SPIRE_HP = SPIRE.levels[0]!.hp;
  /** How far east the top of the spire lands: its base ends at x 22. */
  const TIP = 22_000 + SPIRE.heightMilli;
  const QUARRY_HP = GAME_DATA.structures.find((def) => def.id === 'quarry')!.levels[0]!.hp;

  /** A Watchspire (id 1) on tiles 20 to 21, with walls to its east and its north. */
  function toppleCtx(): Ctx {
    return ctxFor(
      raidSetup([
        at('watchspire', 20, 20),
        at('wall', 24, 20),
        at('wall', 26, 21),
        at('wall', 30, 20),
        at('wall', 20, 24),
      ]),
    );
  }

  function comeDown(ctx: Ctx): void {
    ctx.state.tick += TOPPLE_TICKS;
    gather(ctx);
    advanceTopples(ctx);
  }

  it('falls the way the blow that broke it was going', () => {
    const ctx = toppleCtx();
    fell(ctx, 1);
    expect(ofType(ctx.events, 'structureDestroyed')[0]).toMatchObject({
      structure: 1,
      toppleDirection: 0,
    });
    expect(ctx.state.topples).toEqual([
      expect.objectContaining({ structure: 1, direction: 0, damage: SPIRE_HP }),
    ]);
  });

  it('does nothing until it has come down', () => {
    const ctx = toppleCtx();
    const unit = raiderAt(ctx, 'kindling', 24_500, 21_500);
    fell(ctx, 1);
    ctx.events = [];
    ctx.state.tick += TOPPLE_TICKS - 1;
    gather(ctx);
    advanceTopples(ctx);
    expect(ctx.events).toHaveLength(0);
    expect(unit.hp).toBe(unit.maxHp);
    expect(ctx.state.topples).toHaveLength(1);
  });

  it('crushes units and walls along its length, and nothing to either side', () => {
    const ctx = toppleCtx();
    // It falls east from its base, so it covers the ground from x 22 to its tip.
    const under = raiderAt(ctx, 'kindling', 24_500, 21_500);
    const farEnd = raiderAt(ctx, 'kindling', TIP - 200, 20_300);
    const beyond = raiderAt(ctx, 'kindling', TIP + 1_000, 21_000);
    const beside = raiderAt(ctx, 'kindling', 24_500, 23_000);
    const behind = raiderAt(ctx, 'kindling', 18_500, 21_000);
    fell(ctx, 1);
    ctx.events = [];
    comeDown(ctx);

    expect(ofType(ctx.events, 'unitDied')).toEqual([
      expect.objectContaining({ unit: under.id, cause: 'crushed' }),
      expect.objectContaining({ unit: farEnd.id, cause: 'crushed' }),
    ]);
    for (const unit of [beyond, beside, behind]) expect(unit.hp).toBe(unit.maxHp);

    // The two walls under it are gone. The ones past its tip and off to the side stand.
    const walls = ctx.state.structures.filter((structure) => structure.type === 'wall');
    expect(walls.map((wall) => wall.state)).toEqual(['destroyed', 'destroyed', 'active', 'active']);
    expect(ofType(ctx.events, 'structureDamaged').every((event) => event.source === 1)).toBe(true);
    expect(ctx.state.topples).toHaveLength(0);
  });

  it('crushes units of either side, and passes over one in the air', () => {
    const ctx = toppleCtx();
    const guard = raiderAt(ctx, 'kindling', 24_500, 21_500);
    guard.kind = 'defender';
    guard.owner = 1;
    const thrown = raiderAt(ctx, 'kindling', 25_500, 21_500);
    thrown.state = 'falling';
    fell(ctx, 1);
    comeDown(ctx);
    expect(guard.hp).toBe(0);
    expect(thrown.hp).toBe(thrown.maxHp);
  });

  it('leaves buildings that are not walls alone', () => {
    const ctx = ctxFor(raidSetup([at('watchspire', 20, 20), at('quarry', 23, 20)]));
    fell(ctx, 1);
    comeDown(ctx);
    expect(ctx.state.structures[1]).toMatchObject({ state: 'active', hp: QUARRY_HP });
  });

  it('falls away from the raiders who brought it down, in a real raid', () => {
    const sim = createSim(
      raidSetup([at('watchspire', 20, 20)], [{ unitType: 'kindling', count: 2 }]),
    );
    const events = runRaid(sim, [
      from(0, land('kindling', 3_000, 21_000)),
      from(0, land('kindling', 3_500, 22_500)),
    ]);
    // The squads came from the west, so the tower falls east.
    const direction = ofType(events, 'structureDestroyed')[0]?.toppleDirection ?? 32768;
    expect(Math.min(direction, 65536 - direction)).toBeLessThan(8192);
  });
});
