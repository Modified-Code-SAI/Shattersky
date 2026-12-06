import { GAME_DATA, indexGameData } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import {
  computeIslandSynergies,
  previewPlacementSynergies,
  type SynergyStructure,
} from './synergies.ts';

const index = indexGameData(GAME_DATA);

function make(
  id: number,
  type: string,
  tx: number,
  ty: number,
  island = 0,
  state: SynergyStructure['state'] = 'active',
): SynergyStructure {
  return { id, type, island, tile: { tx, ty }, facing: 0, state };
}

describe('computeIslandSynergies', () => {
  it('activates Forge Link (+15% fire rate) when an Invocation Forge sits within 1 tile of a defense', () => {
    const structures = [
      make(1, 'invocationForge', 18, 18), // 3x3 -> 18..21
      make(2, 'boltTurret', 22, 18), // gap 1 tile -> linked
      make(3, 'watchspire', 25, 18), // gap 4 tiles -> not linked
    ];
    const result = computeIslandSynergies(structures, index, 0);
    expect(result.byId.get(2)?.reloadPermille).toBe(850);
    expect(result.byId.get(2)?.badges[0]?.kind).toBe('forgeLink');
    expect(result.byId.get(3)).toBeUndefined();
    expect(result.links).toHaveLength(1);
  });

  it('activates Bastion Rampart (-20% damage on touching walls/gates, -12% on anchored bastion)', () => {
    const structures = [
      make(1, 'bastionTower', 20, 20), // 2x2 -> 20..22
      make(2, 'wall', 19, 20), // touches west face
      make(3, 'gate', 22, 20), // touches east face
      make(4, 'wall', 24, 20), // separated -> no bonus
    ];
    const result = computeIslandSynergies(structures, index, 0);
    expect(result.byId.get(2)?.damageTakenPermille).toBe(800);
    expect(result.byId.get(3)?.damageTakenPermille).toBe(800);
    expect(result.byId.get(1)?.damageTakenPermille).toBe(880);
    expect(result.byId.get(4)).toBeUndefined();
  });

  it('activates Reinforced Gatehouse when a Gate is directly flanked by two Walls', () => {
    const structures = [make(1, 'wall', 19, 20), make(2, 'gate', 20, 20), make(3, 'wall', 21, 20)];
    const result = computeIslandSynergies(structures, index, 0);
    expect(result.byId.get(2)?.damageTakenPermille).toBe(800);
    expect(result.byId.get(2)?.badges[0]?.name).toBe('Reinforced Gatehouse');
  });

  it('activates Heartwell Aura (+15% output) only when collectors directly touch Starheart or matching storage', () => {
    const structures = [
      make(1, 'starheart', 20, 20), // 4x4 -> 20..24
      make(2, 'quarry', 24, 20), // directly touches east face -> +15%
      make(3, 'quarry', 25, 24), // 1 tile gap -> untouched (matches legacy economy test)
      make(4, 'aetherCistern', 14, 14), // 2x2 -> 14..16
      make(5, 'aetherWell', 16, 14), // directly touches cistern -> +15%
    ];
    const result = computeIslandSynergies(structures, index, 0);
    expect(result.byId.get(2)?.yieldPermille).toBe(1150);
    expect(result.byId.get(3)).toBeUndefined();
    expect(result.byId.get(5)?.yieldPermille).toBe(1150);
  });

  it('stacks Forge Link and Garrison Watch multiplicatively on a Bastion Tower with safe cap', () => {
    const structures = [
      make(1, 'bastionTower', 20, 20),
      make(2, 'invocationForge', 17, 20),
      make(3, 'warHall', 22, 20),
    ];
    const result = computeIslandSynergies(structures, index, 0);
    // 850 * 900 / 1000 = 765
    expect(result.byId.get(1)?.reloadPermille).toBe(765);
    expect(result.byId.get(1)?.badges).toHaveLength(2);
  });

  it('previews live synergy links for a candidate placement before dropping', () => {
    const existing = [make(1, 'starheart', 20, 20), make(2, 'invocationForge', 16, 20)];
    const preview = previewPlacementSynergies(existing, index, 0, {
      type: 'boltTurret',
      tile: { tx: 19, ty: 18 },
      facing: 0,
    });
    expect(preview).toHaveLength(1);
    expect(preview[0]?.kind).toBe('forgeLink');
  });

  it('ignores structures still under construction until they finish building', () => {
    const underConstruction = [
      make(1, 'invocationForge', 18, 18, 0, 'building'),
      make(2, 'boltTurret', 22, 18, 0, 'active'),
    ];
    expect(computeIslandSynergies(underConstruction, index, 0).links).toHaveLength(0);

    const finished = [
      make(1, 'invocationForge', 18, 18, 0, 'active'),
      make(2, 'boltTurret', 22, 18, 0, 'active'),
    ];
    expect(computeIslandSynergies(finished, index, 0).links).toHaveLength(1);
  });
});
