import { createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import {
  EXPEDITION_BEST_STORAGE_KEY,
  EXPEDITION_MAX_STAGES,
  ascendEndless,
  buildStageSetup,
  createExpeditionRun,
  currentStageSpec,
  emptyExpeditionBest,
  loadExpeditionBest,
  onRelicDrafted,
  onStageLost,
  onStageWon,
  sanitiseExpeditionBest,
  saveExpeditionBest,
  stageSeedOf,
  toExpeditionView,
} from './expedition-run.ts';
import type { KeyValueStore } from './settings.ts';

function memoryStore(start: Record<string, string> = {}): KeyValueStore & {
  items: Record<string, string>;
} {
  const items = { ...start };
  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => {
      items[key] = value;
    },
    removeItem: (key) => {
      delete items[key];
    },
  };
}

describe('ExpeditionRun state machine', () => {
  it('initializes Solo and Co-op runs with distinct partner Paragons and valid defaults', () => {
    const solo = createExpeditionRun({ seed: 1337 });
    expect(solo).toEqual({
      seed: 1337,
      stage: 1,
      maxStages: EXPEDITION_MAX_STAGES,
      coop: false,
      paragon: 'orrinVale',
      partnerParagon: 'vessaKirin',
      activeRelics: [],
      pendingChoices: [],
      clearedStages: 0,
      status: 'active',
    });

    const coop = createExpeditionRun({
      seed: 42,
      coop: true,
      paragon: 'vessaKirin',
      activeRelics: ['meadowSigil', 'meadowSigil', 'notARealRelic', 'foundryRivets'],
    });
    expect(coop.coop).toBe(true);
    expect(coop.paragon).toBe('vessaKirin');
    expect(coop.partnerParagon).not.toBe('vessaKirin');
    expect(coop.activeRelics).toEqual(['meadowSigil', 'foundryRivets']);
  });

  it('builds valid createSim-accepted MatchSetups across all 5 stages in Solo and 2P Co-op', () => {
    for (const coop of [false, true]) {
      let run = createExpeditionRun({
        seed: 2026,
        coop,
        paragon: 'isoldeWren',
        partnerParagon: 'solMaren',
      });
      const relics = ['meadowSigil', 'foundryRivets', 'skyshipReinforce', 'aetherSatchel'];
      const seenSeeds = new Set<number>();

      for (let stage = 1; stage <= 5; stage += 1) {
        const spec = currentStageSpec(run);
        expect(spec.stage).toBe(stage);

        const setup = buildStageSetup(run);
        expect(setup.mode).toBe('expedition');
        expect(setup.expeditionStage).toBe(stage);
        expect(setup.biomeId).toBe(spec.biomeId);
        expect(setup.islandTopology).toBe(spec.islandTopology);
        expect(setup.bossId).toBe(spec.bossId);
        expect(setup.relicIds).toEqual(run.activeRelics);
        expect(setup.players).toHaveLength(coop ? 3 : 2);
        expect(setup.players[0]?.paragon).toBe('isoldeWren');
        if (coop) {
          expect(setup.players[1]?.paragon).toBe('solMaren');
        }
        seenSeeds.add(setup.seed);

        const sim = createSim(setup);
        expect(sim.world.expedition?.stage).toBe(stage);
        expect(() => sim.checksum()).not.toThrow();

        if (stage < 5) {
          const picked = relics[stage - 1]!;
          const drafting = onStageWon(run, [picked, 'titanbaneSpear', 'galeCompass']);
          expect(drafting.status).toBe('drafting');
          expect(drafting.clearedStages).toBe(stage);
          expect(drafting.pendingChoices).toContain(picked);
          expect(toExpeditionView(drafting).stageCleared).toBe(true);

          run = onRelicDrafted(drafting, picked);
          expect(run.status).toBe('active');
          expect(run.stage).toBe(stage + 1);
          expect(run.activeRelics).toContain(picked);
          expect(run.pendingChoices).toEqual([]);
        } else {
          run = onStageWon(run, []);
          expect(run.status).toBe('victory');
          expect(run.clearedStages).toBe(5);
          expect(run.stage).toBe(5);
          expect(run.pendingChoices).toEqual([]);
        }
      }

      // Every stage derives a distinct deterministic seed from the base run seed.
      expect(seenSeeds.size).toBe(5);
      expect(stageSeedOf(2026, 1)).toBe(2026);
    }
  });

  it('marks victory after Stage 5 relic draft when pendingChoices are offered on Stage 5', () => {
    const stage5 = createExpeditionRun({ seed: 99, startStage: 5, activeRelics: ['meadowSigil'] });
    const drafting = onStageWon(stage5, ['titanbaneSpear', 'singularityCore', 'aegisMirror']);
    expect(drafting.status).toBe('drafting');
    expect(drafting.stage).toBe(5);
    expect(drafting.clearedStages).toBe(5);

    // Rejecting an unoffered relic leaves state untouched.
    expect(onRelicDrafted(drafting, 'foundryRivets')).toBe(drafting);

    const won = onRelicDrafted(drafting, 'titanbaneSpear');
    expect(won.status).toBe('victory');
    expect(won.stage).toBe(5);
    expect(won.clearedStages).toBe(5);
    expect(won.activeRelics).toEqual(['meadowSigil', 'titanbaneSpear']);
    expect(won.pendingChoices).toEqual([]);
  });

  it('filters already-owned and unknown relics from pendingChoices and advances if pool is empty', () => {
    const run = createExpeditionRun({ seed: 7, activeRelics: ['meadowSigil'] });
    const filtered = onStageWon(run, ['meadowSigil', 'bogusId', 'foundryRivets', 'foundryRivets']);
    expect(filtered.status).toBe('drafting');
    expect(filtered.pendingChoices).toEqual(['foundryRivets']);

    // Empty valid choices on Stage 1..4 advances directly without getting stuck drafting.
    const skipped = onStageWon(run, ['meadowSigil', 'bogusId']);
    expect(skipped.status).toBe('active');
    expect(skipped.stage).toBe(2);
    expect(skipped.clearedStages).toBe(1);
  });

  it('handles defeat and guards invalid transitions without mutating prior snapshots', () => {
    const active = createExpeditionRun({ seed: 55 });
    // Cannot draft while still active.
    expect(onRelicDrafted(active, 'meadowSigil')).toBe(active);

    const lost = onStageLost(active);
    expect(lost.status).toBe('defeat');
    expect(lost.clearedStages).toBe(0);
    // Original object remained immutable.
    expect(active.status).toBe('active');

    // Once defeated, winning or losing again is a no-op.
    expect(onStageWon(lost, ['meadowSigil'])).toBe(lost);
    expect(onStageLost(lost)).toBe(lost);
  });
});

describe('Sky-Expedition best-stage persistence', () => {
  it('falls back cleanly to zeros when storage is absent, corrupt, or throws', () => {
    expect(loadExpeditionBest(null)).toEqual(emptyExpeditionBest());
    expect(loadExpeditionBest(memoryStore())).toEqual(emptyExpeditionBest());
    expect(loadExpeditionBest(memoryStore({ [EXPEDITION_BEST_STORAGE_KEY]: '{corrupt' }))).toEqual(
      emptyExpeditionBest(),
    );

    const refusing: KeyValueStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => undefined,
    };
    expect(loadExpeditionBest(refusing)).toEqual(emptyExpeditionBest());
    const run = onStageWon(createExpeditionRun({ seed: 1, startStage: 5 }), []);
    expect(() => saveExpeditionBest(refusing, run)).not.toThrow();
  });

  it('tracks Solo and Co-op high-water marks monotonically and counts victories', () => {
    const store = memoryStore();

    // Solo run clears 2 stages then loses Stage 3.
    let soloRun = createExpeditionRun({ seed: 10, coop: false });
    soloRun = onRelicDrafted(onStageWon(soloRun, ['meadowSigil']), 'meadowSigil');
    soloRun = onRelicDrafted(onStageWon(soloRun, ['foundryRivets']), 'foundryRivets');
    soloRun = onStageLost(soloRun);

    const afterSolo = saveExpeditionBest(store, soloRun);
    expect(afterSolo).toEqual({ soloStage: 2, coopStage: 0, bestStage: 2, victories: 0 });
    expect(loadExpeditionBest(store)).toEqual(afterSolo);

    // Shorter Solo defeat never regresses soloStage.
    const shortSolo = onStageLost(createExpeditionRun({ seed: 11, coop: false }));
    expect(saveExpeditionBest(store, shortSolo)).toEqual(afterSolo);

    // Co-op victory clears all 5 stages and increments victories.
    const coopWin = onStageWon(createExpeditionRun({ seed: 12, coop: true, startStage: 5 }), []);
    const afterCoop = saveExpeditionBest(store, coopWin);
    expect(afterCoop).toEqual({ soloStage: 2, coopStage: 5, bestStage: 5, victories: 1 });
    expect(loadExpeditionBest(store)).toEqual(afterCoop);
  });

  it('sanitises out-of-range and legacy numeric best records safely', () => {
    expect(sanitiseExpeditionBest(4)).toEqual({
      soloStage: 4,
      coopStage: 0,
      bestStage: 4,
      victories: 0,
    });
    expect(
      sanitiseExpeditionBest({ soloStage: 99, coopStage: -2, bestStage: 1, victories: -5 }),
    ).toEqual({
      soloStage: 5,
      coopStage: 0,
      bestStage: 5,
      victories: 0,
    });
  });

  it('ascends Stage 5 victory runs cleanly into Endless Sky-Ascension Stages 6+ with escalated setups', () => {
    const won = onStageWon(
      createExpeditionRun({
        seed: 777,
        startStage: 5,
        activeRelics: ['meadowSigil', 'foundryRivets'],
      }),
      [],
    );
    expect(won.status).toBe('victory');

    const stage6 = ascendEndless(won);
    expect(stage6.status).toBe('active');
    expect(stage6.stage).toBe(6);
    expect(stage6.maxStages).toBe(6);
    const setup6 = buildStageSetup(stage6);
    expect(setup6.mutators).toContain('overchargedSpires');
    expect(setup6.mutators).toContain('bossEnrage');
    const sim6 = createSim(setup6);
    expect(() => sim6.checksum()).not.toThrow();

    const won6 = onStageWon(stage6, []);
    expect(won6.status).toBe('victory');
    const stage7 = ascendEndless(won6);
    expect(stage7.stage).toBe(7);
    expect(stageSeedOf(777, 7)).not.toBe(stageSeedOf(777, 6));
  });
});
