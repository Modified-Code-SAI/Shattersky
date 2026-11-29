import { GAME_DATA, type StructureDef } from '@shattersky/data';
import type { RaidEndedEvent, RaidStartedEvent, SquadLoadedEvent } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  castOf,
  garrisonSalliedLine,
  homeRaidEndedLine,
  otherRaidEndedLine,
  ownRaidEndedLine,
  paragonName,
  raidJoinedLine,
  raidLeftLine,
  raidStartedLine,
  sigilLostLine,
  squadGarrisonedLine,
  squadLoadedLine,
  squadName,
  squadReleasedLine,
  trapSprungLine,
  wardenName,
  wardenUsedLine,
  type Cast,
} from './news.ts';

/** A duel, a match of four with every Warden alone, and two teams of two with seat 1 as the partner. */
const DUEL: Cast = { seats: 2, partners: [] };
const FOUR: Cast = { seats: 4, partners: [] };
const TEAMS: Cast = { seats: 4, partners: [1] };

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
    expect(wardenName(1, DUEL)).toBe('the rival');
    expect(raidStartedLine(started([0], 1), 0, DUEL)).toBe(
      'Your skyship is over the rival. Scouting before the assault.',
    );
    expect(raidStartedLine(started([1], 0), 0, DUEL)).toBe(
      'A rival skyship is scouting your stronghold.',
    );
    expect(sigilLostLine([1], 'Breach', DUEL)).toBe('The rival earned the Breach Sigil.');
    expect(homeRaidEndedLine([1], '', DUEL)).toBe(
      'The raid on your stronghold is over. The rival took nothing. What fell will be rebuilt.',
    );
    expect(homeRaidEndedLine([1], '180 Skystone', DUEL)).toBe(
      'The raid on your stronghold is over. The rival took 180 Skystone. What fell will be rebuilt.',
    );
  });
});

describe('the log of a match with other people', () => {
  it('calls the other Wardens by the names they gave', () => {
    const duel = castOf(
      [
        { id: 0, team: 0 },
        { id: 1, team: 1 },
      ],
      0,
      ['Ash', 'Brindle'],
    );
    expect(wardenName(1, duel)).toBe('Brindle');
    expect(raidStartedLine(started([0], 1), 0, duel)).toBe(
      "Your skyship is over Brindle's stronghold. Scouting before the assault.",
    );
    expect(raidStartedLine(started([1], 0), 0, duel)).toBe(
      "Brindle's skyship is scouting your stronghold.",
    );
    expect(sigilLostLine([1], 'Breach', duel)).toBe('Brindle earned the Breach Sigil.');
  });

  it('falls back on the seat for a Warden with no name, and a partner stays a partner', () => {
    const four: Cast = { seats: 4, partners: [1], names: ['Ash', 'Brindle', null, ''] };
    expect(wardenName(1, four)).toBe('your partner');
    expect(wardenName(2, four)).toBe('Warden 3');
    expect(wardenName(3, four)).toBe('Warden 4');
    // A duel with a seat the server plays has names, and none for that seat.
    expect(wardenName(1, { seats: 2, partners: [], names: ['Ash', null] })).toBe('the rival');
  });
});

describe('the log among several Wardens', () => {
  it('names each Warden by their seat', () => {
    expect(wardenName(2, FOUR)).toBe('Warden 3');
    expect(raidStartedLine(started([0], 2), 0, FOUR)).toBe(
      "Your skyship is over Warden 3's stronghold. Scouting before the assault.",
    );
    expect(raidStartedLine(started([3], 0), 0, FOUR)).toBe(
      "Warden 4's skyship is scouting your stronghold.",
    );
    expect(sigilLostLine([3], 'Ruin', FOUR)).toBe('Warden 4 earned the Ruin Sigil.');
    expect(homeRaidEndedLine([3], '180 Skystone and 100 Aether', FOUR)).toBe(
      'The raid on your stronghold is over. Warden 4 took 180 Skystone and 100 Aether. What fell will be rebuilt.',
    );
  });

  it('tells of a raid between two others, when it sets out and when it ends', () => {
    expect(raidStartedLine(started([1], 2), 0, FOUR)).toBe(
      "Warden 2's skyship set out for Warden 3's stronghold.",
    );
    expect(otherRaidEndedLine(ended([1], 2, 0), FOUR)).toBe(
      "Warden 2's raid on Warden 3 is over: no Sigils.",
    );
    expect(otherRaidEndedLine(ended([1], 2, 1), FOUR)).toBe(
      "Warden 2's raid on Warden 3 is over: 1 Sigil.",
    );
    expect(otherRaidEndedLine(ended([1], 2, 3), FOUR)).toBe(
      "Warden 2's raid on Warden 3 is over: 3 Sigils.",
    );
  });

  it('names partners in one raid together', () => {
    expect(raidStartedLine(started([1, 2], 0), 0, FOUR)).toBe(
      "Warden 2 and Warden 3's skyship is scouting your stronghold.",
    );
    expect(otherRaidEndedLine(ended([1, 2], 3, 2), FOUR)).toBe(
      "Warden 2 and Warden 3's raid on Warden 4 is over: 2 Sigils.",
    );
  });
});

describe('the log of a team match', () => {
  it('knows the cast from the seats and their teams', () => {
    const players = [
      { id: 0, team: 0 },
      { id: 1, team: 0 },
      { id: 2, team: 1 },
      { id: 3, team: 1 },
    ];
    expect(castOf(players, 0)).toEqual(TEAMS);
    expect(castOf(players, 2)).toEqual({ seats: 4, partners: [3] });
    expect(
      castOf(
        [
          { id: 0, team: 0 },
          { id: 1, team: 1 },
        ],
        0,
      ),
    ).toEqual(DUEL);
  });

  it('calls the Warden on the player’s side their partner', () => {
    expect(wardenName(1, TEAMS)).toBe('your partner');
    expect(wardenName(2, TEAMS)).toBe('Warden 3');
    expect(raidStartedLine(started([1], 2), 0, TEAMS)).toBe(
      "Your partner's skyship set out for Warden 3's stronghold.",
    );
    expect(raidStartedLine(started([3], 1), 0, TEAMS)).toBe(
      "Warden 4's skyship set out for your partner's stronghold.",
    );
    expect(otherRaidEndedLine(ended([1], 2, 2), TEAMS)).toBe(
      "Your partner's raid on Warden 3 is over: 2 Sigils.",
    );
    expect(raidStartedLine(started([2, 3], 0), 0, TEAMS)).toBe(
      "Warden 3 and Warden 4's skyship is scouting your stronghold.",
    );
  });

  it('tells of a skyship that joined a raid under way', () => {
    const shared = { attackers: [0, 1], defender: 2 };
    expect(raidJoinedLine(0, shared, 0, TEAMS)).toBe(
      "Your skyship joined your partner's raid on Warden 3.",
    );
    expect(raidJoinedLine(1, { attackers: [0, 1], defender: 3 }, 0, TEAMS)).toBe(
      "Your partner's skyship joined your raid on Warden 4.",
    );
    expect(raidJoinedLine(3, { attackers: [2, 3], defender: 0 }, 0, TEAMS)).toBe(
      "Warden 4's skyship joined the raid on your stronghold.",
    );
    expect(raidJoinedLine(3, { attackers: [2, 3], defender: 1 }, 0, TEAMS)).toBe(
      "Warden 4's skyship joined the raid on your partner's stronghold.",
    );
  });

  it('tells of a Warden who left a shared raid, which goes on', () => {
    // `attackers` are those still on the raid.
    expect(raidLeftLine(0, { attackers: [1], defender: 2 }, 0, TEAMS)).toBe(
      'You left the raid on Warden 3. Your troops fly home, and your partner raids on.',
    );
    expect(raidLeftLine(1, { attackers: [0], defender: 2 }, 0, TEAMS)).toBe(
      'Your partner left the raid and went home. You raid on, and can land your whole army now.',
    );
    expect(raidLeftLine(3, { attackers: [2], defender: 0 }, 0, TEAMS)).toBe(
      'Warden 4 pulled out of the raid on your stronghold. Warden 3 raids on.',
    );
    expect(raidLeftLine(3, { attackers: [2], defender: 1 }, 0, TEAMS)).toBe(
      "Warden 4 left the raid on your partner's stronghold.",
    );
  });

  it('says whose squad landed when it is the partner’s', () => {
    expect(squadName('Kindling', 1, TEAMS)).toBe("Your partner's Kindling squad");
    expect(squadName('Kindling', 0, TEAMS)).toBe('A Kindling squad');
    expect(squadName('Kindling', 3, TEAMS)).toBe('A Kindling squad');
    expect(squadName('Kindling', 1, DUEL)).toBe('A Kindling squad');
  });

  it('says who used a Warden power, and on whose stronghold', () => {
    const used = (player: number, island: number) => ({ player, island });
    // The player's own, at home and on the partner's island.
    expect(wardenUsedLine(used(0, 0), 'Mend', 'Quarry', 0, TEAMS)).toBe(
      'You used Mend on your Quarry.',
    );
    expect(wardenUsedLine(used(0, 0), 'Thunderclap', undefined, 0, TEAMS)).toBe(
      'You used Thunderclap.',
    );
    expect(wardenUsedLine(used(0, 1), 'Ward', 'Starheart', 0, TEAMS)).toBe(
      "You used Ward on your partner's Starheart.",
    );
    expect(wardenUsedLine(used(0, 1), 'Thunderclap', undefined, 0, TEAMS)).toBe(
      "You used Thunderclap on your partner's stronghold.",
    );
    // The partner's, for the player and for themselves.
    expect(wardenUsedLine(used(1, 0), 'Mend', 'Quarry', 0, TEAMS)).toBe(
      'Your partner used Mend on your Quarry.',
    );
    expect(wardenUsedLine(used(1, 0), 'Thunderclap', undefined, 0, TEAMS)).toBe(
      'Your partner used Thunderclap on your stronghold.',
    );
    expect(wardenUsedLine(used(1, 1), 'Ward', 'Bolt Turret', 0, TEAMS)).toBe(
      'Your partner used Ward on their Bolt Turret.',
    );
    // A rival's, seen from the raid on its stronghold.
    expect(wardenUsedLine(used(2, 2), 'Ward', 'Starheart', 0, TEAMS)).toBe(
      'The defending Warden used Ward.',
    );
    expect(wardenUsedLine(used(1, 1), 'Ward', 'Starheart', 0, DUEL)).toBe(
      'The defending Warden used Ward.',
    );
  });

  it('says a shared raid’s loot is the team’s', () => {
    expect(ownRaidEndedLine([0], '')).toBe('The raid is over.');
    expect(ownRaidEndedLine([0], '180 Skystone')).toBe('The raid is over. You took 180 Skystone.');
    expect(ownRaidEndedLine([0, 1], '180 Skystone')).toBe(
      'The raid is over. Your team took 180 Skystone.',
    );
  });
});

describe('the log of a siege unit', () => {
  function loaded(player: number, host: number): SquadLoadedEvent {
    return { type: 'squadLoaded', tick: 900, player, host, unitType: 'kindling' };
  }

  it('tells of a squad that went aboard, and whose siege unit it is', () => {
    expect(squadLoadedLine(loaded(0, 0), 0, 'Kindling', 'Siege Tortoise', TEAMS)).toBe(
      'A Kindling squad went aboard your Siege Tortoise. It rides along on your next raid.',
    );
    // Between partners: the player's squad in a partner's, and a partner's in the player's.
    expect(squadLoadedLine(loaded(0, 1), 0, 'Kindling', 'Siege Tortoise', TEAMS)).toBe(
      "Your Kindling squad went aboard your partner's Siege Tortoise.",
    );
    expect(squadLoadedLine(loaded(1, 0), 0, 'Kindling', 'Siege Tortoise', TEAMS)).toBe(
      'Your partner sent a Kindling squad aboard your Siege Tortoise.',
    );
  });

  it('tells of a squad that went into a Garrison Hall, and whose hall it is', () => {
    const sent = (player: number, host: number) =>
      ({ type: 'squadGarrisoned', tick: 900, player, host, unitType: 'kindling' }) as const;
    expect(squadGarrisonedLine(sent(0, 0), 0, 'Kindling', TEAMS)).toBe(
      'A Kindling squad went into the Garrison Hall.',
    );
    // Between partners: the player's squad in a partner's hall, and a partner's in the player's.
    expect(squadGarrisonedLine(sent(0, 1), 0, 'Kindling', TEAMS)).toBe(
      "Your Kindling squad went into your partner's Garrison Hall. It stays there to defend.",
    );
    expect(squadGarrisonedLine(sent(1, 0), 0, 'Kindling', TEAMS)).toBe(
      'Your partner sent a Kindling squad into your Garrison Hall.',
    );
    // What goes into any other hall is not the player's to know.
    expect(squadGarrisonedLine(sent(2, 2), 0, 'Kindling', TEAMS)).toBeNull();
    expect(squadGarrisonedLine(sent(2, 3), 0, 'Kindling', TEAMS)).toBeNull();
    expect(squadGarrisonedLine(sent(1, 1), 0, 'Kindling', TEAMS)).toBeNull();
  });

  it('tells of a garrison that came out, the player’s team’s always and a rival’s when in view', () => {
    expect(garrisonSalliedLine(0, 0, TEAMS, true)).toBe('Your garrison came out to fight.');
    expect(garrisonSalliedLine(1, 0, TEAMS, false)).toBe(
      "Your partner's garrison came out to fight.",
    );
    expect(garrisonSalliedLine(2, 0, TEAMS, true)).toBe(
      'The garrison came out of its hall to fight.',
    );
    expect(garrisonSalliedLine(2, 0, TEAMS, false)).toBeNull();
    // With every Warden alone, seat 1 is a rival like any other.
    expect(garrisonSalliedLine(1, 0, FOUR, false)).toBeNull();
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
    expect(paragonName('Orrin Vale', wardenName(1, DUEL))).toBe("The rival's Orrin Vale");
    expect(paragonName('Orrin Vale', wardenName(2, FOUR))).toBe("Warden 3's Orrin Vale");
    expect(paragonName('Orrin Vale', 'the defender')).toBe("The defender's Orrin Vale");
  });
});

describe('the log of a trap', () => {
  function structure(id: string): StructureDef {
    const found = GAME_DATA.structures.find((entry) => entry.id === id);
    if (found?.trap === undefined) throw new Error(`The game data has no trap ${id}.`);
    return found;
  }

  /** The Phantom Cage with numbers of the test's own, which the balance cannot move. */
  function cage(count: number, lifeMs: number): StructureDef {
    const def = structure('phantomCage');
    if (def.trap === undefined) throw new Error('The Phantom Cage is not a trap.');
    const effect = { kind: 'phantoms', unitType: 'phasewalker', count, lifeMs } as const;
    return { ...def, trap: { ...def.trap, effect } };
  }

  it('says whose trap went off', () => {
    expect(trapSprungLine(structure('snapmine'), 'snapmine', true)).toBe('Your Snapmine went off.');
    expect(trapSprungLine(structure('snapmine'), 'snapmine', false)).toBe('A Snapmine went off.');
    // A trap the data does not know yet is named by its id.
    expect(trapSprungLine(undefined, 'newTrap', false)).toBe('A newTrap went off.');
  });

  it('says what the phantoms of a cage are for, and how long they last', () => {
    expect(trapSprungLine(cage(3, 12_000), 'phantomCage', true)).toBe(
      'Your Phantom Cage went off: three phantoms rise to guard your stronghold for 12 seconds.',
    );
    expect(trapSprungLine(cage(3, 12_000), 'phantomCage', false)).toBe(
      'A Phantom Cage went off: three phantoms rise to fight the raiders for 12 seconds.',
    );
    expect(trapSprungLine(cage(1, 1000), 'phantomCage', true)).toBe(
      'Your Phantom Cage went off: one phantom rises to guard your stronghold for 1 second.',
    );
  });
});
