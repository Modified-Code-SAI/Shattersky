import type { RaidEndedEvent, RaidStartedEvent, SquadLoadedEvent } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  homeRaidEndedLine,
  otherRaidEndedLine,
  paragonName,
  raidStartedLine,
  sigilLostLine,
  squadLoadedLine,
  squadReleasedLine,
  wardenName,
} from './news.ts';

function started(attackers: readonly number[], defender: number): RaidStartedEvent {
  return { type: 'raidStarted', tick: 1300, raid: 1, attackers, defender, island: defender };
}

function ended(attackers: readonly number[], defender: number, sigils: number): RaidEndedEvent {
  return {
    type: 'raidEnded',
    tick: 3000,
    raid: 1,
    attackers,
    defender,
    island: defender,
    reason: 'timeUp',
    sigils: (['breach', 'heartfall', 'ruin'] as const).slice(0, sigils),
    loot: { skystone: 0, aether: 0, starshards: 0 },
  };
}

describe('the log in a duel', () => {
  it('calls the one other Warden the rival', () => {
    expect(wardenName(1, 2)).toBe('the rival');
    expect(raidStartedLine(started([0], 1), 0, 2)).toBe(
      'Your skyship is over the rival. Scouting before the assault.',
    );
    expect(raidStartedLine(started([1], 0), 0, 2)).toBe(
      'A rival skyship is scouting your stronghold.',
    );
    expect(sigilLostLine([1], 'Breach', 2)).toBe('The rival earned the Breach Sigil.');
    expect(homeRaidEndedLine([1], '', 2)).toBe(
      'The raid on your stronghold is over. The rival took nothing. What fell will be rebuilt.',
    );
    expect(homeRaidEndedLine([1], '180 Skystone', 2)).toBe(
      'The raid on your stronghold is over. The rival took 180 Skystone. What fell will be rebuilt.',
    );
  });
});

describe('the log among several Wardens', () => {
  it('names each Warden by their seat', () => {
    expect(wardenName(2, 4)).toBe('Warden 3');
    expect(raidStartedLine(started([0], 2), 0, 4)).toBe(
      "Your skyship is over Warden 3's stronghold. Scouting before the assault.",
    );
    expect(raidStartedLine(started([3], 0), 0, 4)).toBe(
      "Warden 4's skyship is scouting your stronghold.",
    );
    expect(sigilLostLine([3], 'Ruin', 4)).toBe('Warden 4 earned the Ruin Sigil.');
    expect(homeRaidEndedLine([3], '180 Skystone and 100 Aether', 4)).toBe(
      'The raid on your stronghold is over. Warden 4 took 180 Skystone and 100 Aether. What fell will be rebuilt.',
    );
  });

  it('tells of a raid between two others, when it sets out and when it ends', () => {
    expect(raidStartedLine(started([1], 2), 0, 4)).toBe(
      "Warden 2's skyship set out for Warden 3's stronghold.",
    );
    expect(otherRaidEndedLine(ended([1], 2, 0), 4)).toBe(
      "Warden 2's raid on Warden 3 is over: no Sigils.",
    );
    expect(otherRaidEndedLine(ended([1], 2, 1), 4)).toBe(
      "Warden 2's raid on Warden 3 is over: 1 Sigil.",
    );
    expect(otherRaidEndedLine(ended([1], 2, 3), 4)).toBe(
      "Warden 2's raid on Warden 3 is over: 3 Sigils.",
    );
  });

  it('names partners in one raid together', () => {
    expect(raidStartedLine(started([1, 2], 0), 0, 4)).toBe(
      "Warden 2 and Warden 3's skyship is scouting your stronghold.",
    );
    expect(otherRaidEndedLine(ended([1, 2], 3, 2), 4)).toBe(
      "Warden 2 and Warden 3's raid on Warden 4 is over: 2 Sigils.",
    );
  });
});

describe('the log of a siege unit', () => {
  function loaded(player: number, host: number): SquadLoadedEvent {
    return { type: 'squadLoaded', tick: 900, player, host, unitType: 'kindling' };
  }

  it('tells of a squad that went aboard, and whose siege unit it is', () => {
    expect(squadLoadedLine(loaded(0, 0), 0, 'Kindling', 'Siege Tortoise')).toBe(
      'A Kindling squad went aboard your Siege Tortoise. It rides along on your next raid.',
    );
    // Between partners: the player's squad in a partner's, and a partner's in the player's.
    expect(squadLoadedLine(loaded(0, 2), 0, 'Kindling', 'Siege Tortoise')).toBe(
      "Your Kindling squad went aboard Warden 3's Siege Tortoise.",
    );
    expect(squadLoadedLine(loaded(2, 0), 0, 'Kindling', 'Siege Tortoise')).toBe(
      'Warden 3 sent a Kindling squad aboard your Siege Tortoise.',
    );
  });

  it('tells of the squad that came out where the siege unit died', () => {
    expect(squadReleasedLine('Siege Tortoise', 'Kindling')).toBe(
      'The Siege Tortoise has fallen, and its Kindling squad came out to fight.',
    );
  });
});

describe('the log of the Paragons', () => {
  it('names the player’s own Paragon alone, and says whose any other is', () => {
    expect(paragonName('Orrin Vale', null)).toBe('Orrin Vale');
    expect(paragonName('Orrin Vale', wardenName(1, 2))).toBe("The rival's Orrin Vale");
    expect(paragonName('Orrin Vale', wardenName(2, 4))).toBe("Warden 3's Orrin Vale");
    expect(paragonName('Orrin Vale', 'the defender')).toBe("The defender's Orrin Vale");
  });
});
