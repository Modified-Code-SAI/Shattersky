import type { RaidView, WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { skirmishScenario } from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import {
  bestRaidInWords,
  bestRaidModelOf,
  bestRaidOf,
  nextReplaySpeed,
  raidInWords,
  replayOf,
} from './replay.ts';

/** A raid that is over, with only what a test cares about said. */
function raid(id: number, more: Partial<RaidView>): RaidView {
  return {
    id,
    attackers: [0],
    defender: 1,
    island: more.defender ?? 1,
    phase: 'ended',
    phaseEndsTick: null,
    sigils: [],
    renownSigils: 3,
    destroyed: 0,
    destructible: 10,
    loot: { skystone: 0, aether: 0, starshards: 0 },
    endReason: 'timeUp',
    teamBondCharge: 0,
    teamBondActive: false,
    teamComboCount: 0,
    ...more,
  };
}

/** The skirmish's world with these raids in it. */
function withRaids(raids: readonly RaidView[], tick = 0): WorldView {
  const session = new Session(
    { ...skirmishScenario(1), autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  return { ...session.sim.world, tick, raids };
}

describe('the best raid of a match', () => {
  it('is none when nobody raided, or when no raid is over yet', () => {
    expect(bestRaidOf(withRaids([]))).toBeNull();
    const fought = raid(1, { phase: 'assault', phaseEndsTick: 900, sigils: ['breach'] });
    expect(bestRaidOf(withRaids([fought]))).toBeNull();
    expect(bestRaidModelOf(withRaids([fought]), 0)).toBeNull();
  });

  it('is the one that earned the most Sigils', () => {
    const world = withRaids([
      raid(1, { sigils: ['breach'], destroyed: 9 }),
      raid(2, { attackers: [1], defender: 0, sigils: ['breach', 'heartfall'], destroyed: 5 }),
      raid(3, { sigils: ['breach'], destroyed: 8 }),
    ]);
    expect(bestRaidOf(world)?.id).toBe(2);
  });

  it('is settled by buildings brought down, then by loot, then by which came first', () => {
    const level = { sigils: ['breach'] as const, destroyed: 5 };
    expect(
      bestRaidOf(withRaids([raid(1, level), raid(2, { ...level, destroyed: 6 }), raid(3, level)]))
        ?.id,
    ).toBe(2);
    expect(
      bestRaidOf(
        withRaids([
          raid(1, level),
          raid(2, { ...level, loot: { skystone: 10, aether: 0, starshards: 0 } }),
          raid(3, { ...level, loot: { skystone: 0, aether: 4, starshards: 1 } }),
        ]),
      )?.id,
    ).toBe(2);
    expect(bestRaidOf(withRaids([raid(4, level), raid(7, level)]))?.id).toBe(4);
  });

  it('is offered with who flew it and whose stronghold it hit', () => {
    const world = withRaids([
      raid(3, {
        attackers: [1],
        defender: 0,
        sigils: ['breach', 'heartfall', 'ruin'],
        destroyed: 4,
        destructible: 4,
      }),
    ]);
    const mine = bestRaidModelOf(world, 0);
    expect(mine).toEqual({
      raid: 3,
      attackers: [{ seat: 1, local: false, partner: false }],
      defender: { seat: 0, local: true, partner: false },
      sigils: 3,
      destroyed: 4,
      destructible: 4,
    });
    expect(mine === null ? '' : bestRaidInWords(mine)).toBe(
      'Warden 2 raided your stronghold and earned 3 Sigils.',
    );
    const theirs = bestRaidModelOf(world, 1);
    expect(theirs === null ? '' : bestRaidInWords(theirs)).toBe(
      'You raided Warden 1 and earned 3 Sigils.',
    );
  });

  it('says what a raid brought down when it earned no Sigil', () => {
    const world = withRaids([raid(1, { destroyed: 2, destructible: 9 })]);
    const best = bestRaidModelOf(world, 0);
    expect(best === null ? '' : bestRaidInWords(best)).toBe(
      'You raided Warden 2 and brought down 2 of 9 buildings.',
    );
    const one = bestRaidModelOf(withRaids([raid(1, { sigils: ['breach'] })]), 0);
    expect(one === null ? '' : bestRaidInWords(one)).toBe(
      'You raided Warden 2 and earned 1 Sigil.',
    );
  });
});

describe('a raid in words', () => {
  it('names partners together, and a third Warden by seat', () => {
    expect(
      raidInWords({
        attackers: [
          { seat: 0, local: true, partner: false },
          { seat: 2, local: false, partner: false },
        ],
        defender: { seat: 3, local: false, partner: false },
      }),
    ).toBe('You and Warden 3 raided Warden 4');
    expect(
      raidInWords({
        attackers: [{ seat: 1, local: false, partner: false }],
        defender: { seat: 2, local: false, partner: false },
      }),
    ).toBe('Warden 2 raided Warden 3');
  });

  it('calls the other Wardens by the names they gave', () => {
    const names = ['Ansel', 'Brindle', null];
    expect(
      raidInWords(
        {
          attackers: [{ seat: 1, local: false, partner: false }],
          defender: { seat: 2, local: false, partner: false },
        },
        names,
      ),
    ).toBe('Brindle raided Warden 3');
    // The reader stays "you", whatever name they gave.
    expect(
      raidInWords(
        {
          attackers: [{ seat: 0, local: true, partner: false }],
          defender: { seat: 1, local: false, partner: false },
        },
        names,
      ),
    ).toBe('You raided Brindle');
  });

  it('calls a Warden of the reader’s own team their partner', () => {
    const partner = { seat: 1, local: false, partner: true };
    const you = { seat: 0, local: true, partner: false };
    const rival = { seat: 3, local: false, partner: false };
    expect(raidInWords({ attackers: [you, partner], defender: rival })).toBe(
      'You and your partner raided Warden 4',
    );
    expect(raidInWords({ attackers: [partner], defender: rival })).toBe(
      'Your partner raided Warden 4',
    );
    expect(raidInWords({ attackers: [{ ...rival, seat: 2 }, rival], defender: partner })).toBe(
      "Warden 3 and Warden 4 raided your partner's stronghold",
    );
  });
});

describe('what a replay shows', () => {
  it('is nothing before its raid has set out', () => {
    expect(replayOf(withRaids([]), 1, 0, { paused: false, speed: 1 })).toBeNull();
  });

  it('is the raid as it stands: its clock, what has fallen and what it has earned', () => {
    const world = withRaids(
      [
        raid(1, {
          attackers: [1],
          defender: 0,
          phase: 'assault',
          phaseEndsTick: 1000,
          sigils: ['breach'],
          destroyed: 2,
          destructible: 4,
          loot: { skystone: 30, aether: 0, starshards: 0 },
          endReason: null,
        }),
      ],
      // Thirty and a half seconds before the assault's end: the clock rounds up.
      390,
    );
    expect(replayOf(world, 1, 0, { paused: true, speed: 2 })).toEqual({
      attackers: [{ seat: 1, local: false, partner: false }],
      defender: { seat: 0, local: true, partner: false },
      phase: 'assault',
      secondsLeft: 31,
      destroyed: 2,
      destructible: 4,
      sigils: ['breach'],
      endReason: null,
      loot: { skystone: 30, aether: 0, starshards: 0 },
      paused: true,
      speed: 2,
      currentTick: 390,
      startTick: 0,
      endTick: 390,
    });
  });

  it('goes through its speeds and round again', () => {
    expect(nextReplaySpeed(1)).toBe(2);
    expect(nextReplaySpeed(2)).toBe(4);
    expect(nextReplaySpeed(4)).toBe(1);
  });
});
