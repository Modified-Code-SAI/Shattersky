import { EXPEDITION_RELICS, GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromInt } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { strikeUnit } from './combat.ts';
import {
  EXPEDITION_STAGE_SPECS,
  applyDraftRelic,
  checkDraftRelic,
  createExpeditionStageSetup,
  offerExpeditionRelics,
} from './expedition.ts';
import { footprintOf } from './geometry.ts';
import { hashState } from './hash.ts';
import { createSim } from './sim.ts';
import { ctxFor, ofType } from './testing.ts';
import { isFootprintWalkableInTopology } from './topologies.ts';

describe('Roguelite Sky-Expedition Ladder', () => {
  it('defines 5 escalating stages cycling Highmeadow -> Suncrest -> Frostspire -> Stormpeak -> Apex Fortress', () => {
    expect(EXPEDITION_STAGE_SPECS).toHaveLength(5);
    expect(EXPEDITION_STAGE_SPECS.map((s) => s.stage)).toEqual([1, 2, 3, 4, 5]);
    expect(EXPEDITION_STAGE_SPECS.map((s) => s.biomeId)).toEqual([
      'highmeadow',
      'suncrest',
      'frostspire',
      'stormpeak',
      'stormpeak',
    ]);
    expect(EXPEDITION_STAGE_SPECS.map((s) => s.defenderTier)).toEqual([1, 2, 3, 4, 5]);
    expect(EXPEDITION_STAGE_SPECS[4]?.name).toContain('Apex Boss Fortress');
    expect(EXPEDITION_STAGE_SPECS[4]?.mutators).toContain('bossEnrage');

    const index = indexGameData(GAME_DATA);
    const sizeTiles = GAME_DATA.rules.island.sizeTiles;
    for (const spec of EXPEDITION_STAGE_SPECS) {
      for (const structure of spec.defenderLayout) {
        const def = index.structure(structure.type);
        expect(def).toBeDefined();
        expect(structure.level).toBeLessThanOrEqual(spec.defenderTier);
        const size = footprintOf(def!, structure.facing);
        expect(
          isFootprintWalkableInTopology(spec.islandTopology, sizeTiles, structure.tile, size),
        ).toBe(true);
      }
    }
  });

  it('builds valid MatchSetups for all 5 stages in both Solo and 2P Co-op modes', () => {
    for (const stage of [1, 2, 3, 4, 5]) {
      const soloSetup = createExpeditionStageSetup({ seed: 100 + stage, stage, coop: false });
      expect(soloSetup.mode).toBe('expedition');
      expect(soloSetup.players).toHaveLength(2);
      expect(soloSetup.players[0]?.team).toBe(0);
      expect(soloSetup.players[1]?.team).toBe(1);
      expect(soloSetup.openingRaids).toEqual([{ attacker: 0, defender: 1 }]);
      const soloSim = createSim(soloSetup);
      expect(soloSim.world.expedition?.stage).toBe(stage);
      expect(soloSim.world.raids[0]?.attackers).toEqual([0]);
      expect(() => soloSim.checksum()).not.toThrow();

      const coopSetup = createExpeditionStageSetup({ seed: 200 + stage, stage, coop: true });
      expect(coopSetup.players).toHaveLength(3);
      expect(coopSetup.players[0]?.team).toBe(0);
      expect(coopSetup.players[1]?.team).toBe(0);
      expect(coopSetup.players[2]?.team).toBe(1);
      expect(coopSetup.openingRaids).toEqual([
        { attacker: 0, defender: 2 },
        { attacker: 1, defender: 2 },
      ]);
      const coopSim = createSim(coopSetup);
      expect(coopSim.world.raids[0]?.attackers).toEqual([0, 1]);
      expect(() => coopSim.checksum()).not.toThrow();
    }
  });

  it('applies relic bonusSquadCount and bonusInvocationCharges while respecting tier capacity', () => {
    const base = createExpeditionStageSetup({ seed: 77, stage: 1 });
    const boosted = createExpeditionStageSetup({
      seed: 77,
      stage: 1,
      // +1 squad from skyshipReinforce, +1 squad & +1 invocation from starfallCharter,
      // +2 squads from leviathanSails, +2 invocations from celestialOrrery
      relicIds: ['skyshipReinforce', 'starfallCharter', 'leviathanSails', 'celestialOrrery'],
    });

    const baseSquadTotal = base.players[0]!.squads.reduce((sum, s) => sum + s.count, 0);
    const boostedSquadTotal = boosted.players[0]!.squads.reduce((sum, s) => sum + s.count, 0);
    expect(boostedSquadTotal).toBeGreaterThan(baseSquadTotal);

    // Every prepared invocation received +3 charges (+1 from starfallCharter, +2 from celestialOrrery).
    for (let i = 0; i < base.players[0]!.invocations!.length; i += 1) {
      expect(boosted.players[0]!.invocations![i]!.count).toBe(
        base.players[0]!.invocations![i]!.count + 3,
      );
    }

    // Must still pass strict createSim capacity validation!
    expect(() => createSim(boosted)).not.toThrow();
  });

  it('offers 3 distinct deterministic relics excluding already-active relics', () => {
    const setup = createExpeditionStageSetup({
      seed: 4242,
      stage: 2,
      relicIds: ['meadowSigil', 'foundryRivets', 'titanbaneSpear'],
    });
    const ctxA = ctxFor(setup);
    const ctxB = ctxFor(setup);

    const choicesA = offerExpeditionRelics(ctxA.state);
    const choicesB = offerExpeditionRelics(ctxB.state);

    expect(choicesA).toHaveLength(3);
    expect(new Set(choicesA).size).toBe(3);
    expect(choicesA).toEqual(choicesB);
    expect(ctxA.state.expedition?.pendingChoices).toEqual(choicesA);

    for (const id of choicesA) {
      expect(['meadowSigil', 'foundryRivets', 'titanbaneSpear']).not.toContain(id);
      expect(EXPEDITION_RELICS.some((r) => r.id === id)).toBe(true);
    }

    // Edge case: when only 2 relics remain unowned, offer exactly those 2.
    ctxA.state.expedition!.activeRelics = EXPEDITION_RELICS.slice(0, -2).map((r) => r.id);
    const finalTwo = offerExpeditionRelics(ctxA.state);
    expect(finalTwo).toHaveLength(2);
    expect(new Set(finalTwo)).toEqual(new Set(EXPEDITION_RELICS.slice(-2).map((r) => r.id)));
  });

  it('validates and applies draftRelic commands and emits relicDrafted', () => {
    const ctx = ctxFor(createExpeditionStageSetup({ seed: 99, stage: 1 }));
    const attacker = ctx.state.players[0]!;
    const defender = ctx.state.players[1]!;

    // No offering open yet -> rejected with noRelicChoice.
    expect(checkDraftRelic(ctx, attacker, { type: 'draftRelic', relicId: 'meadowSigil' })).toBe(
      'noRelicChoice',
    );
    expect(checkDraftRelic(ctx, attacker, { type: 'draftRelic', relicId: '' })).toBe('malformed');

    const choices = offerExpeditionRelics(ctx.state);
    const chosen = choices[1]!;
    const unoffered = EXPEDITION_RELICS.find((r) => !choices.includes(r.id))!.id;

    // Unoffered relic or defender seat rejected.
    expect(checkDraftRelic(ctx, attacker, { type: 'draftRelic', relicId: unoffered })).toBe(
      'noRelicChoice',
    );
    expect(checkDraftRelic(ctx, defender, { type: 'draftRelic', relicId: chosen })).toBe(
      'notYours',
    );

    // Offered relic accepted for team-0 attacker.
    expect(checkDraftRelic(ctx, attacker, { type: 'draftRelic', relicId: chosen })).toBeNull();
    ctx.state.tick = 50;
    applyDraftRelic(ctx, attacker, { type: 'draftRelic', relicId: chosen });

    expect(ctx.state.expedition?.activeRelics).toContain(chosen);
    expect(ctx.state.expedition?.pendingChoices).toEqual([]);
    const draftedEvents = ofType(ctx.events, 'relicDrafted');
    expect(draftedEvents).toEqual([
      { tick: 50, type: 'relicDrafted', player: 0, relicId: chosen, stage: 1 },
    ]);

    // Cannot draft a second time once choices are cleared.
    expect(checkDraftRelic(ctx, attacker, { type: 'draftRelic', relicId: chosen })).toBe(
      'noRelicChoice',
    );
    expect(() => hashState(ctx.state)).not.toThrow();
  });

  it('applies raiderHp, raiderSpeed, raiderDamage, paragonCooldown, and knockback Expedition relics deterministically', () => {
    const landing = { x: fixedFromInt(22), y: fixedFromInt(41) };

    // 1. raiderHpPermille + raiderSpeedPermille (meadowSigil: +15% HP, +10% speed)
    const baseSim = createSim(createExpeditionStageSetup({ seed: 501, stage: 1 }));
    const fastTankSim = createSim(
      createExpeditionStageSetup({ seed: 501, stage: 1, relicIds: ['meadowSigil'] }),
    );
    baseSim.step([
      {
        player: 0,
        seq: 1,
        command: { type: 'landSquad', unitType: 'cragback', at: landing, firstTarget: null },
      },
    ]);
    fastTankSim.step([
      {
        player: 0,
        seq: 1,
        command: { type: 'landSquad', unitType: 'cragback', at: landing, firstTarget: null },
      },
    ]);
    // Step past drop-pod touchdown so both squads are on the island.
    for (let i = 0; i < 30; i += 1) {
      baseSim.step([]);
      fastTankSim.step([]);
    }
    const baseUnit = baseSim.world.units.find((u) => u.owner === 0 && u.type === 'cragback')!;
    const boostedUnit = fastTankSim.world.units.find(
      (u) => u.owner === 0 && u.type === 'cragback',
    )!;
    expect(baseUnit).toBeDefined();
    expect(boostedUnit).toBeDefined();
    expect(boostedUnit.maxHp).toBe(Math.trunc((baseUnit.maxHp * 1150) / 1000));
    expect(boostedUnit.hp).toBe(boostedUnit.maxHp);

    // Advance 25 more ticks and confirm the speed-boosted unit travelled farther north toward defenses.
    for (let i = 0; i < 25; i += 1) {
      baseSim.step([]);
      fastTankSim.step([]);
    }
    const baseMoved = baseSim.world.units.find((u) => u.id === baseUnit.id)!;
    const fastMoved = fastTankSim.world.units.find((u) => u.id === boostedUnit.id)!;
    expect(fastMoved.pos.y).toBeLessThan(baseMoved.pos.y);

    // 2. paragonCooldownPermille (prismLens: -15% Paragon CD)
    const cdBaseSim = createSim(createExpeditionStageSetup({ seed: 502, stage: 1 }));
    const cdRelicSim = createSim(
      createExpeditionStageSetup({ seed: 502, stage: 1, relicIds: ['prismLens'] }),
    );
    cdBaseSim.step([{ player: 0, seq: 1, command: { type: 'landParagon', at: landing } }]);
    cdRelicSim.step([{ player: 0, seq: 1, command: { type: 'landParagon', at: landing } }]);
    for (let i = 0; i < 30; i += 1) {
      cdBaseSim.step([]);
      cdRelicSim.step([]);
    }
    const castCmd = {
      type: 'useParagonPower' as const,
      slot: 0 as const,
      at: { x: fixedFromInt(22), y: fixedFromInt(38) },
      target: null,
    };
    cdBaseSim.step([{ player: 0, seq: 2, command: castCmd }]);
    cdRelicSim.step([{ player: 0, seq: 2, command: castCmd }]);
    const baseReady = cdBaseSim.world.players[0]!.paragon!.powerReadyTicks[0]!;
    const relicReady = cdRelicSim.world.players[0]!.paragon!.powerReadyTicks[0]!;
    expect(baseReady).toBeGreaterThan(cdBaseSim.world.tick);
    expect(relicReady).toBeLessThan(baseReady);

    // 3. raiderDamagePermille against structures (foundryRivets: +18% raider damage)
    const westLanding = { x: fixedFromInt(5), y: fixedFromInt(28) };
    const dmgBaseSim = createSim(createExpeditionStageSetup({ seed: 503, stage: 1 }));
    const dmgRelicSim = createSim(
      createExpeditionStageSetup({ seed: 503, stage: 1, relicIds: ['foundryRivets'] }),
    );
    dmgBaseSim.step([
      {
        player: 0,
        seq: 1,
        command: {
          type: 'landSquad',
          unitType: 'cragback',
          at: westLanding,
          firstTarget: null,
        },
      },
    ]);
    dmgRelicSim.step([
      {
        player: 0,
        seq: 1,
        command: {
          type: 'landSquad',
          unitType: 'cragback',
          at: westLanding,
          firstTarget: null,
        },
      },
    ]);
    let baseDmgTotal = 0;
    let relicDmgTotal = 0;
    for (let i = 0; i < 240; i += 1) {
      for (const ev of dmgBaseSim.step([])) {
        if (ev.type === 'structureDamaged') baseDmgTotal += ev.amount;
      }
      for (const ev of dmgRelicSim.step([])) {
        if (ev.type === 'structureDamaged') relicDmgTotal += ev.amount;
      }
    }
    expect(baseDmgTotal).toBeGreaterThan(0);
    expect(relicDmgTotal).toBeGreaterThan(baseDmgTotal);

    // 4. knockbackPermille against defenders (galeCompass: +20% knockback)
    const kbBase = ctxFor(createExpeditionStageSetup({ seed: 504, stage: 3 }));
    const kbRelic = ctxFor(
      createExpeditionStageSetup({ seed: 504, stage: 3, relicIds: ['galeCompass'] }),
    );
    const baseDef = kbBase.state.units.find((u) => u.owner === 1)!;
    const relicDef = kbRelic.state.units.find((u) => u.owner === 1)!;
    expect(baseDef).toBeDefined();
    expect(relicDef).toBeDefined();
    const blow = { damage: 10, bonus: [], knockback: 400_000, source: null };
    kbBase.state.tick = 5;
    kbRelic.state.tick = 5;
    strikeUnit(kbBase, baseDef, blow, 0);
    strikeUnit(kbRelic, relicDef, blow, 0);
    const baseKb = ofType(kbBase.events, 'unitKnockedBack')[0];
    const relicKb = ofType(kbRelic.events, 'unitKnockedBack')[0];
    expect(baseKb).toBeDefined();
    expect(relicKb).toBeDefined();
    expect(relicKb!.speed).toBeGreaterThan(baseKb!.speed);
    expect(() => hashState(kbRelic.state)).not.toThrow();
  });
});
