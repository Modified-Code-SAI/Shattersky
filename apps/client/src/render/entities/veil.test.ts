import { fixedFromFloat as tiles, type ZoneView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { veiledBy } from './crowd.ts';

function veil(owner: number, x: number, y: number, radius: number): ZoneView {
  return {
    id: 1,
    ability: 'veil',
    owner,
    island: 0,
    at: { x: tiles(x), y: tiles(y) },
    radius: tiles(radius),
    direction: null,
    startTick: 0,
    endTick: 120,
  };
}

describe('a troop under a veil', () => {
  const veils = [veil(1, 10, 10, 2.5)];

  it('is hidden in a veil of its own side', () => {
    expect(veiledBy({ x: 10, z: 10, owner: 1 }, veils)).toBe(true);
    expect(veiledBy({ x: 11.5, z: 10.5, owner: 1 }, veils)).toBe(true);
  });

  it('is hidden while its body still reaches in past the edge', () => {
    expect(veiledBy({ x: 12.7, z: 10, owner: 1 }, veils)).toBe(true);
    expect(veiledBy({ x: 13, z: 10, owner: 1 }, veils)).toBe(false);
  });

  it('is not hidden by a veil of another side', () => {
    expect(veiledBy({ x: 10, z: 10, owner: 2 }, veils)).toBe(false);
  });

  it('is not hidden where there is no veil', () => {
    expect(veiledBy({ x: 10, z: 10, owner: 1 }, [])).toBe(false);
  });
});
