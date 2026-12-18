import { BOSS_TITANS, GAME_DATA, bossTitanById, indexGameData } from '@shattersky/data';
import {
  ANGLE_TURN,
  FIXED_ONE,
  fixedFromInt,
  type BossTitanId,
  type BossTitanView,
  type Fixed,
  type IslandView,
  type UnitView,
  type WorldView,
} from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import {
  bossPhasePressure,
  chooseBossTelegraphForWorld,
  chooseBossTelegraphTarget,
} from './boss-ai.ts';
import { startingMatch } from './bot-match.ts';
import { distance, toTiles } from './scout.ts';

const INDEX = indexGameData(GAME_DATA);

function makeIsland(overrides: Partial<IslandView> = {}): IslandView {
  return {
    id: 1,
    owner: 1,
    sizeTiles: 44,
    centre: { x: fixedFromInt(22), y: fixedFromInt(22) },
    buildRadius: fixedFromInt(16),
    rimRadius: fixedFromInt(21),
    topology: 'plateau',
    rimCrumbles: [],
    ...overrides,
  };
}

function makeBoss(
  bossId: BossTitanId,
  phase: 1 | 2 | 3 = 1,
  overrides: Partial<BossTitanView> = {},
): BossTitanView {
  const def = bossTitanById(bossId);
  const hpFraction = phase === 1 ? 0.9 : phase === 2 ? 0.55 : 0.2;
  return {
    id: 900,
    bossId,
    island: 1,
    pos: { x: fixedFromInt(22), y: fixedFromInt(22) },
    facing: 0,
    hp: Math.round(def.baseHp * hpFraction),
    maxHp: def.baseHp,
    phase,
    weakPointExposed: false,
    weakPointEndsTick: 0,
    telegraph: null,
    defeated: false,
    ...overrides,
  };
}

function makeRaider(id: number, x: number, y: number, overrides: Partial<UnitView> = {}): UnitView {
  return {
    id,
    kind: 'raider',
    type: 'kindling',
    level: 1,
    owner: 0,
    island: 1,
    squad: 10,
    pos: { x: Math.round(x * FIXED_ONE) as Fixed, y: Math.round(y * FIXED_ONE) as Fixed },
    height: 0 as Fixed,
    facing: 0,
    hp: 80,
    maxHp: 80,
    state: 'attacking',
    target: 1,
    formEndsTick: 0,
    bondUntilTick: 0,
    ...overrides,
  };
}

describe('Boss Titan AI targeting and phase pressure', () => {
  it('supports all four Biome Boss Titans across all three phases deterministically', () => {
    const island = makeIsland();
    const raiders = [
      makeRaider(1, 26, 22, { type: 'cragback', hp: 750, maxHp: 750 }),
      makeRaider(2, 27, 23, { type: 'kindling' }),
      makeRaider(3, 26.5, 21.5, { type: 'glintshot', hp: 36, maxHp: 36 }),
      makeRaider(4, 15, 22, { type: 'kindling' }),
    ];

    for (const def of BOSS_TITANS) {
      let prevPressure = 0;
      let prevCooldownScale = Infinity;
      for (const phase of [1, 2, 3] as const) {
        const boss = makeBoss(def.id, phase);
        const pressure = bossPhasePressure(boss);
        expect(pressure.pressurePermille, `${def.id} p${phase}`).toBeGreaterThan(prevPressure);
        expect(pressure.cooldownScalePermille, `${def.id} p${phase}`).toBeLessThan(
          prevCooldownScale,
        );
        prevPressure = pressure.pressurePermille;
        prevCooldownScale = pressure.cooldownScalePermille;

        const decisionA = chooseBossTelegraphTarget({ boss, island, raiders, index: INDEX });
        const decisionB = chooseBossTelegraphTarget({ boss, island, raiders, index: INDEX });
        expect(decisionA, `${def.id} p${phase}`).not.toBeNull();
        expect(decisionA).toEqual(decisionB);

        const expectedAttack = def.phaseAttacks[phase - 1]!;
        expect(decisionA!.kind).toBe(expectedAttack.kind);
        expect(decisionA!.attackName).toBe(expectedAttack.name);
        expect(Number.isSafeInteger(decisionA!.at.x)).toBe(true);
        expect(Number.isSafeInteger(decisionA!.at.y)).toBe(true);
        expect(decisionA!.raidersHit).toBeGreaterThanOrEqual(1);
        expect(decisionA!.score).toBeGreaterThan(0);

        // Aim center always stays safely inside the island rim.
        const distFromCentre = distance(
          { x: toTiles(decisionA!.at.x), y: toTiles(decisionA!.at.y) },
          { x: 22, y: 22 },
        );
        expect(distFromCentre).toBeLessThanOrEqual(20.6);

        if (expectedAttack.kind === 'lineSweep') {
          expect(decisionA!.direction).not.toBeNull();
          expect(decisionA!.direction!).toBeGreaterThanOrEqual(0);
          expect(decisionA!.direction!).toBeLessThan(ANGLE_TURN);
        } else {
          expect(decisionA!.direction).toBeNull();
        }
      }
    }
  });

  it('targets the denser raider cluster over an isolated lone raider', () => {
    const island = makeIsland();
    const boss = makeBoss('verdantWarden', 1); // hexSlam
    const raiders = [
      makeRaider(1, 12, 22), // lone straggler west
      makeRaider(2, 30, 22), // dense 4-raider cluster east
      makeRaider(3, 30.8, 22.5),
      makeRaider(4, 29.5, 21.5),
      makeRaider(5, 30.2, 23.0, { kind: 'paragon', type: 'orrinVale', hp: 800, maxHp: 800 }),
    ];

    const decision = chooseBossTelegraphTarget({ boss, island, raiders, index: INDEX });
    expect(decision).not.toBeNull();
    expect(decision!.raidersHit).toBe(4);
    expect(toTiles(decision!.at.x)).toBeGreaterThan(28);
  });

  it('aims lineSweep down the densest column of raiders', () => {
    const island = makeIsland();
    const boss = makeBoss('solarWyrm', 1); // Furnace Lance (lineSweep)
    // 3 raiders lined up due east of the boss at (22, 22), 1 lone raider due north.
    const raiders = [
      makeRaider(1, 22, 29),
      makeRaider(2, 26, 22),
      makeRaider(3, 29, 22.2),
      makeRaider(4, 32, 21.8),
    ];

    const decision = chooseBossTelegraphTarget({ boss, island, raiders, index: INDEX });
    expect(decision).not.toBeNull();
    expect(decision!.kind).toBe('lineSweep');
    expect(decision!.raidersHit).toBe(3);
    // Direction near 0 (due east, wrapping around ANGLE_TURN).
    const dir = decision!.direction!;
    const offsetFromEast = Math.min(dir, ANGLE_TURN - dir);
    expect(offsetFromEast).toBeLessThan(ANGLE_TURN / 16);
  });

  it('prioritizes cliff-rim knockoff opportunities near rim crumbles', () => {
    const island = makeIsland({
      rimCrumbles: [
        {
          id: 77,
          island: 1,
          at: { x: fixedFromInt(42), y: fixedFromInt(22) },
          radius: fixedFromInt(2),
          createdTick: 100,
        },
      ],
    });
    const boss = makeBoss('verdantWarden', 1); // high-knockback hexSlam
    // Two equal pairs of Kindlings: one safe inland at (22, 16), one right beside the eastern rim crumble!
    const raiders = [
      makeRaider(1, 22, 16),
      makeRaider(2, 22.5, 16),
      makeRaider(3, 40.5, 22),
      makeRaider(4, 41.0, 22),
    ];

    const decision = chooseBossTelegraphTarget({ boss, island, raiders, index: INDEX });
    expect(decision).not.toBeNull();
    expect(toTiles(decision!.at.x)).toBeGreaterThan(38);
  });

  it('returns null when the boss is defeated or no active raiders remain, and ignores friendly defenders in WorldView', () => {
    const island = makeIsland();
    const defeatedBoss = makeBoss('glacialSovereign', 3, { defeated: true });
    expect(
      chooseBossTelegraphTarget({
        boss: defeatedBoss,
        island,
        raiders: [makeRaider(1, 25, 22)],
        index: INDEX,
      }),
    ).toBeNull();

    const aliveBoss = makeBoss('tempestLeviathan', 2);
    expect(
      chooseBossTelegraphTarget({
        boss: aliveBoss,
        island,
        raiders: [makeRaider(1, 25, 22, { state: 'falling' })],
        index: INDEX,
      }),
    ).toBeNull();

    // WorldView wrapper ignores seat 1's own defenders and only targets seat 0's raiders.
    const sim = createSim(startingMatch(3, 'duel', 'quick', [0, 1]), GAME_DATA);
    const defenderUnit = makeRaider(50, 22, 22, { owner: 1, kind: 'defender' });
    const worldWithOnlyDefender: WorldView = {
      ...sim.world,
      units: [defenderUnit],
    };
    expect(chooseBossTelegraphForWorld(worldWithOnlyDefender, aliveBoss, INDEX)).toBeNull();

    const worldWithRaider: WorldView = {
      ...sim.world,
      units: [defenderUnit, makeRaider(51, 28, 22, { owner: 0, kind: 'raider' })],
    };
    const decision = chooseBossTelegraphForWorld(worldWithRaider, aliveBoss, INDEX);
    expect(decision).not.toBeNull();
    expect(decision!.raidersHit).toBe(1);
    expect(toTiles(decision!.at.x)).toBeCloseTo(28, 0);
  });
});
