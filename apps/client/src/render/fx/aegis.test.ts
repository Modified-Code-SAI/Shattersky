import type { WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  AEGIS_FADE_SECONDS,
  AEGIS_RISE_SECONDS,
  shieldSeconds,
  stepAegis,
  type AegisPose,
} from './aegis.ts';

/** A world of which only the tick and each seat's shield are filled in. */
function worldWith(tick: number, shields: readonly (number | null)[]): WorldView {
  return {
    tick,
    players: shields.map((shieldEndsTick) => ({ shieldEndsTick })),
  } as unknown as WorldView;
}

describe('how long a shield still holds', () => {
  it('is nothing for a seat without a shield, or one that is not in the match', () => {
    const world = worldWith(100, [null, 400]);
    expect(shieldSeconds(world, 0)).toBeNull();
    expect(shieldSeconds(world, 3)).toBeNull();
  });

  it('counts the seconds to the tick on which it drops', () => {
    expect(shieldSeconds(worldWith(100, [null, 400]), 1)).toBe(15);
  });

  it('is nothing once that tick has come', () => {
    expect(shieldSeconds(worldWith(400, [400]), 0)).toBeNull();
  });

  it('follows the moment being drawn, between two ticks', () => {
    expect(shieldSeconds(worldWith(100, [400]), 0, 99.5)).toBeCloseTo(15.025, 6);
  });
});

describe('the dome', () => {
  it('rises from the rim to its crown and then holds', () => {
    const pose: AegisPose = { raised: 0, shown: 0 };
    stepAegis(pose, AEGIS_RISE_SECONDS / 2, 30);
    expect(pose.raised).toBeCloseTo(0.5, 6);
    expect(pose.shown).toBe(1);
    stepAegis(pose, AEGIS_RISE_SECONDS, 29);
    expect(pose).toEqual({ raised: 1, shown: 1 });
  });

  it('thins away when the shield ends, without sinking', () => {
    const pose: AegisPose = { raised: 1, shown: 1 };
    stepAegis(pose, AEGIS_FADE_SECONDS / 4, null);
    expect(pose.raised).toBe(1);
    expect(pose.shown).toBeCloseTo(0.75, 6);
    stepAegis(pose, AEGIS_FADE_SECONDS, null);
    expect(pose.shown).toBe(0);
  });

  it('starts from the rim again the next time it is raised', () => {
    const pose: AegisPose = { raised: 1, shown: 0 };
    stepAegis(pose, 0.1, 30);
    expect(pose.raised).toBeLessThan(0.2);
    expect(pose.shown).toBeGreaterThan(0);
  });
});
