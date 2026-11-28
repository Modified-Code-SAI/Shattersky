/**
 * A match where the server plays the seats nobody took, with the real bots.
 */
import { TICK_MS } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { wardenBots } from './bots.ts';
import { MatchHost } from './host.ts';
import { ScriptedPlayer } from './scripted-player.ts';

describe('a match with Wardens the server plays', () => {
  it('lets one person play a free-for-all against three bots, in step to the end', () => {
    let now = 0;
    const host = new MatchHost({ createBot: wardenBots(), random: { seed: () => 11 } });
    const anna = ScriptedPlayer.at(host, () => now);
    anna.create('Anna', 'freeForAll', 4);
    anna.start();
    expect(anna.lobby!.seats.map((seat) => seat.kind)).toEqual(['human', 'bot', 'bot', 'bot']);

    const room = host.room(anna.lobby!.code)!;
    while (room.state === 'running') host.advance((now += TICK_MS));

    expect(room.world!.match.phase).toBe('ended');
    expect(anna.tick).toBe(room.tickNumber);
    expect(anna.sim!.checksum()).toBe(room.checksum());
    expect(anna.desyncs).toBe(0);
    // The bots built, trained and raided: each of them sent commands, and raids were flown.
    const senders = new Set(anna.ran.map((each) => each.player));
    expect([...senders].sort()).toEqual([1, 2, 3]);
    expect(anna.ran.some((each) => each.command.type === 'startRaid')).toBe(true);
  }, 60_000);

  it('stands in for a Warden whose line is down without building on their stronghold', () => {
    let now = 0;
    const host = new MatchHost({ createBot: wardenBots(), random: { seed: () => 5 } });
    const anna = ScriptedPlayer.at(host, () => now);
    const ben = ScriptedPlayer.at(host, () => now);
    anna.create('Anna', 'duel', 2);
    ben.join('Ben', anna.lobby!.code);
    anna.start();
    // Ben builds the hall that trains troops, then his line goes dead.
    ben.command({
      type: 'placeStructure',
      structureType: 'warHall',
      tile: { tx: 20, ty: 13 },
      facing: 0,
    });
    for (let tick = 0; tick < 600; tick++) host.advance((now += TICK_MS));
    ben.disconnect();
    for (let tick = 0; tick < 4000; tick++) host.advance((now += TICK_MS));

    const room = host.room(anna.lobby!.code)!;
    expect(anna.sim!.checksum()).toBe(room.checksum());
    const bens = anna.ran.filter((each) => each.player === 1).map((each) => each.command.type);
    // The stand-in trained an army for him and raided with it.
    expect(bens).toContain('trainSquad');
    expect(bens).toContain('startRaid');
    // The only building command from his seat is the one he gave himself.
    expect(bens.filter((type) => type.includes('Structure'))).toEqual(['placeStructure']);
  }, 60_000);

  it('gives the two bots of a team match seeds of their own', () => {
    let now = 0;
    const host = new MatchHost({ createBot: wardenBots('novice'), random: { seed: () => 3 } });
    const anna = ScriptedPlayer.at(host, () => now);
    const ben = ScriptedPlayer.at(host, () => now);
    anna.create('Anna', 'teams', 4);
    ben.join('Ben', anna.lobby!.code);
    // Ben moves across to play against Anna, each with a bot for a partner.
    ben.say({ type: 'takeSeat', seat: 2 });
    anna.start();
    expect(anna.lobby!.seats.map((seat) => seat.kind)).toEqual(['human', 'bot', 'human', 'bot']);
    for (let tick = 0; tick < 1500; tick++) host.advance((now += TICK_MS));
    const room = host.room(anna.lobby!.code)!;
    expect(ben.sim!.checksum()).toBe(room.checksum());
    expect(anna.sim!.checksum()).toBe(room.checksum());
    const built = (seat: number): string =>
      JSON.stringify(
        room.world!.structures.filter((each) => each.owner === seat).map((each) => each.tile),
      );
    expect(built(1)).not.toBe(built(3));
  }, 60_000);
});
