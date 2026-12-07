/**
 * Whole matches played against the host, with no sockets: several players in
 * one room, each with its own copy of the simulation, the way browsers have.
 */
import { createSign, generateKeyPairSync } from 'node:crypto';
import { GAME_DATA } from '@shattersky/data';
import {
  MATCH_CODE_LENGTH,
  PROTOCOL_VERSION,
  TICK_MS,
  type Command,
  type ServerMessage,
} from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { createFirebaseVerifier } from './auth.ts';
import { MatchHost, type HostOptions } from './host.ts';
import {
  CHECKSUM_EVERY,
  CHECKSUM_TIMEOUT_TICKS,
  EMPTY_ROOM_MS,
  LOBBY_SEAT_GRACE_MS,
  OVER_ROOM_MS,
  QUICK_MATCH_WAIT_MS,
} from './room.ts';
import { ScriptedPlayer } from './scripted-player.ts';
import { createOnlineSetup } from './setup.ts';
import { ABANDON_RATING_PENALTY, MIN_RATING, StandingsBook } from './standings.ts';

const QUARRY: Command = {
  type: 'placeStructure',
  structureType: 'quarry',
  tile: { tx: 25, ty: 24 },
  facing: 0,
};
const WAR_HALL: Command = {
  type: 'placeStructure',
  structureType: 'warHall',
  tile: { tx: 20, ty: 13 },
  facing: 0,
};

/** A host, a clock that only moves when told to, and a way to seat players. */
function table(options: HostOptions = {}) {
  let now = 1000;
  const host = new MatchHost({ random: { seed: () => 7 }, ...options });
  const clock = (): number => now;
  return {
    host,
    clock,
    sit: (): ScriptedPlayer => ScriptedPlayer.at(host, clock),
    /** Lets so many ticks' worth of time pass, one tick at a time. */
    run: (ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        now += TICK_MS;
        host.advance(now);
      }
    },
    /** Lets time pass with nothing in between. */
    wait: (ms: number): void => {
      now += ms;
      host.advance(now);
    },
  };
}

/** A duel with both players seated and the match started. */
function duel(options: HostOptions = {}) {
  const t = table(options);
  const anna = t.sit();
  const ben = t.sit();
  anna.create('Anna', 'duel', 2);
  const code = anna.lobby!.code;
  ben.join('Ben', code);
  anna.start();
  return { ...t, anna, ben, code, room: t.host.room(code)! };
}

describe('the lobby', () => {
  it('gives a new match a code, and a second player joins with it', () => {
    const t = table();
    const anna = t.sit();
    anna.create('Anna', 'duel', 2);
    expect(anna.seat).toBe(0);
    expect(anna.token).not.toBeNull();
    const code = anna.lobby!.code;
    expect(code).toMatch(new RegExp(`^[A-Z]{${MATCH_CODE_LENGTH}}$`));

    const ben = t.sit();
    ben.join('  Ben\u0007  ', ` ${code.toLowerCase()} `);
    expect(ben.seat).toBe(1);
    expect(ben.token).not.toBe(anna.token);
    for (const player of [anna, ben]) {
      expect(player.lobby).toEqual({
        code,
        mode: 'duel',
        length: 'quick',
        host: 0,
        started: false,
        seats: [
          { seat: 0, team: 0, kind: 'human', name: 'Anna', connected: true },
          { seat: 1, team: 1, kind: 'human', name: 'Ben', connected: true },
        ],
      });
    }
    expect(t.host.rooms).toBe(1);
    expect(t.host.players).toBe(2);
  });

  it('says why a player cannot come in', () => {
    const t = table();
    const anna = t.sit();
    anna.create('Anna', 'duel', 2);
    const code = anna.lobby!.code;

    const lost = t.sit();
    lost.join('Lost', 'QQQQQ');
    expect(lost.errors).toEqual(['noSuchMatch']);
    // The same connection may try again with the right code.
    lost.join('Lost', code);
    expect(lost.seat).toBe(1);

    const late = t.sit();
    late.join('Late', code);
    expect(late.errors).toEqual(['matchFull']);

    const old = t.sit();
    old.say({
      type: 'joinMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion + 1,
      name: 'Old',
      code,
    });
    expect(old.errors).toEqual(['wrongVersion']);

    const thief = t.sit();
    thief.comeBack(code, 'not-a-token');
    expect(thief.errors).toEqual(['badToken']);

    anna.start();
    const later = t.sit();
    later.join('Later', code);
    expect(later.errors).toEqual(['matchStarted']);
  });

  it('refuses a match with seats its mode cannot have', () => {
    const t = table();
    const anna = t.sit();
    anna.create('Anna', 'duel', 4);
    anna.create('Anna', 'teams', 3);
    expect(anna.errors).toEqual(['badMessage', 'badMessage']);
    expect(t.host.rooms).toBe(0);
  });

  it('lets only the player who made the match start it, and only with enough players', () => {
    const t = table();
    const anna = t.sit();
    const ben = t.sit();
    anna.create('Anna', 'duel', 2);
    anna.start();
    expect(anna.errors).toEqual(['needsPlayers']);
    ben.join('Ben', anna.lobby!.code);
    ben.start();
    expect(ben.errors).toEqual(['notHost']);
    expect(anna.sim).toBeNull();
    anna.start();
    expect(anna.lobby!.started).toBe(true);
    expect(anna.sim).not.toBeNull();
    expect(ben.sim).not.toBeNull();
  });

  it('seats a team match two against two, and lets a player change sides', () => {
    const t = table();
    const players = [t.sit(), t.sit(), t.sit()];
    players[0]!.create('A', 'teams', 4);
    const code = players[0]!.lobby!.code;
    players[1]!.join('B', code);
    players[2]!.join('C', code);
    expect(players[0]!.lobby!.seats.map((seat) => seat.team)).toEqual([0, 0, 1, 1]);

    // B would rather play against A.
    players[1]!.say({ type: 'takeSeat', seat: 3 });
    expect(players[1]!.seat).toBe(3);
    expect(players[0]!.lobby!.seats.map((seat) => seat.name)).toEqual(['A', null, 'C', 'B']);
    players[2]!.say({ type: 'takeSeat', seat: 0 });
    expect(players[2]!.errors).toEqual(['seatTaken']);

    // Without bots, a team match needs all four.
    players[0]!.start();
    expect(players[0]!.errors).toEqual(['needsPlayers']);
    const last = t.sit();
    last.join('D', code);
    expect(last.seat).toBe(1);
    players[0]!.start();
    const world = t.host.room(code)!.world!;
    expect(world.match.mode).toBe('teams');
    expect(world.players.map((player) => player.team)).toEqual([0, 0, 1, 1]);
  });

  it('plays a free-for-all with those who came when the server has no bots', () => {
    const t = table();
    const [anna, ben, cy] = [t.sit(), t.sit(), t.sit()];
    anna.create('Anna', 'freeForAll', 4);
    const code = anna.lobby!.code;
    ben.join('Ben', code);
    cy.join('Cy', code);
    cy.say({ type: 'takeSeat', seat: 3 });
    anna.start();
    // The open seat is gone and Cy has moved up into it.
    expect(cy.seat).toBe(2);
    expect(anna.lobby!.seats.map((seat) => seat.name)).toEqual(['Anna', 'Ben', 'Cy']);
    expect(anna.sim!.world.players).toHaveLength(3);
    expect(anna.sim!.world.match.mode).toBe('freeForAll');
    t.run(60);
    expect(new Set([anna, ben, cy].map((player) => player.sim!.checksum())).size).toBe(1);
  });

  it('frees a seat when its player leaves, and hands the match to who is left', () => {
    const t = table();
    const anna = t.sit();
    const ben = t.sit();
    anna.create('Anna', 'duel', 2);
    const code = anna.lobby!.code;
    ben.join('Ben', code);
    anna.say({ type: 'leave' });
    expect(anna.closedBecause).not.toBeNull();
    expect(ben.lobby!.host).toBe(1);
    expect(ben.lobby!.seats[0]).toMatchObject({ kind: 'open', name: null });

    // The token of a player who left is worth nothing.
    const again = t.sit();
    again.comeBack(code, anna.token!);
    expect(again.errors).toEqual(['badToken']);

    ben.say({ type: 'leave' });
    t.wait(2000);
    expect(t.host.rooms).toBe(0);
  });

  it('keeps a seat for a minute when a connection drops in the lobby', () => {
    const t = table();
    const anna = t.sit();
    const ben = t.sit();
    anna.create('Anna', 'duel', 2);
    const code = anna.lobby!.code;
    ben.join('Ben', code);
    ben.disconnect();
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'human', connected: false });

    // Back in time: the same seat, and the lobby again.
    t.wait(LOBBY_SEAT_GRACE_MS / 2);
    ben.connect(t.host, t.clock);
    ben.comeBack(code, ben.token!);
    expect(ben.seat).toBe(1);
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'human', connected: true });

    // Gone for too long: the seat is open again.
    ben.disconnect();
    t.wait(LOBBY_SEAT_GRACE_MS + 2000);
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'open' });
  });
});

describe('a live match', () => {
  it('runs the same match on the server and in every browser', () => {
    const { anna, ben, room, run } = duel();
    expect(anna.seat).toBe(0);
    expect(ben.seat).toBe(1);

    run(10);
    const first = anna.command(QUARRY);
    ben.command(WAR_HALL);
    run(300);

    expect(room.tickNumber).toBe(310);
    expect(anna.tick).toBe(310);
    expect(ben.tick).toBe(310);
    expect(anna.sim!.checksum()).toBe(room.checksum());
    expect(ben.sim!.checksum()).toBe(room.checksum());
    expect(anna.desyncs + ben.desyncs).toBe(0);
    expect(anna.errors).toEqual([]);

    // Both ran both commands, each under the seat of whoever sent it.
    expect(ben.ran).toEqual([
      { player: 0, seq: first, command: QUARRY },
      { player: 1, seq: 1, command: WAR_HALL },
    ]);
    expect(anna.ran).toEqual(ben.ran);
    const built = room.world!.structures.filter((each) => each.type === 'quarry');
    expect(built.map((each) => each.owner)).toEqual([0]);
  });

  it('never lets a player speak for another seat', () => {
    const { anna, ben, room, run } = duel();
    // Ben claims to be seat 0, in every place a seat could be written.
    ben.sayText(
      JSON.stringify({ type: 'command', seq: 1, player: 0, command: { ...QUARRY, player: 0 } }),
    );
    run(5);
    expect(anna.ran.map((each) => each.player)).toEqual([1]);
    const quarries = room.world!.structures.filter((each) => each.type === 'quarry');
    expect(quarries.map((each) => each.owner)).toEqual([1]);
  });

  it('ignores a command number that does not rise', () => {
    const { anna, ben, run } = duel();
    anna.say({ type: 'command', seq: 5, command: QUARRY });
    anna.say({ type: 'command', seq: 5, command: WAR_HALL });
    anna.say({ type: 'command', seq: 2, command: WAR_HALL });
    run(3);
    expect(ben.ran).toEqual([{ player: 0, seq: 5, command: QUARRY }]);
  });

  it('gives a player who lost the connection the match back', () => {
    const { anna, ben, code, room, run, host, clock } = duel();
    run(50);
    ben.disconnect();
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'human', connected: false });

    // The match does not wait for Ben.
    anna.command(QUARRY);
    run(100);
    expect(room.tickNumber).toBe(150);
    expect(ben.tick).toBe(50);

    ben.connect(host, clock);
    ben.comeBack(code, ben.token!);
    expect(ben.seat).toBe(1);
    expect(ben.tick).toBe(150);
    expect(anna.lobby!.seats[1]).toMatchObject({ connected: true });

    // Ben's commands count from one again on the new connection.
    ben.command(WAR_HALL);
    run(100);
    expect(ben.tick).toBe(250);
    expect(ben.sim!.checksum()).toBe(room.checksum());
    expect(anna.sim!.checksum()).toBe(room.checksum());
    expect(anna.ran.at(-1)).toEqual({ player: 1, seq: 1, command: WAR_HALL });
    expect(ben.desyncs).toBe(0);
  });

  it('hands a seat to the newest connection that proves it is the player', () => {
    const { ben, code, host, clock, run, room } = duel();
    run(20);
    const secondTab = ScriptedPlayer.at(host, clock);
    secondTab.comeBack(code, ben.token!);
    expect(ben.closedBecause).not.toBeNull();
    expect(secondTab.seat).toBe(1);
    run(40);
    expect(ben.tick).toBe(20);
    expect(secondTab.sim!.checksum()).toBe(room.checksum());
  });

  it('sends its state to a browser that has drifted, and cuts off one that keeps drifting', () => {
    const { anna, ben, room, run } = duel();
    ben.lying = true;
    run(CHECKSUM_EVERY);
    expect(ben.desyncs).toBe(1);
    expect(anna.desyncs).toBe(0);
    ben.lying = false;
    run(CHECKSUM_EVERY * 3);
    expect(ben.desyncs).toBe(1);
    expect(ben.sim!.checksum()).toBe(room.checksum());

    ben.lying = true;
    run(CHECKSUM_EVERY * 10);
    expect(ben.closedBecause).not.toBeNull();
    expect(anna.lobby!.seats[1]).toMatchObject({ connected: false });
    // Anna plays on.
    expect(anna.tick).toBe(room.tickNumber);
  });

  it('waits while nobody is connected, and forgets the match if nobody returns', () => {
    const { anna, ben, code, room, run, wait, host, clock } = duel();
    run(30);
    anna.disconnect();
    ben.disconnect();
    run(200);
    expect(room.tickNumber).toBe(30);

    anna.connect(host, clock);
    anna.comeBack(code, anna.token!);
    run(10);
    expect(room.tickNumber).toBe(40);
    expect(anna.sim!.checksum()).toBe(room.checksum());

    anna.disconnect();
    wait(EMPTY_ROOM_MS + 2000);
    wait(2000);
    expect(host.rooms).toBe(0);
    anna.connect(host, clock);
    anna.comeBack(code, anna.token!);
    expect(anna.errors).toEqual(['noSuchMatch']);
  });

  it('lets a Warden who leaves play no more, while the match goes on', () => {
    const { anna, ben, code, room, run, host, clock } = duel();
    run(10);
    ben.say({ type: 'leave' });
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'human', name: 'Ben', connected: false });
    run(10);
    expect(room.tickNumber).toBe(20);
    const back = ScriptedPlayer.at(host, clock);
    back.comeBack(code, ben.token!);
    expect(back.errors).toEqual(['badToken']);
  });

  it('plays a quick match to its end and then stops', () => {
    const { anna, ben, room, run, wait, host } = duel();
    // A quick match is 14 minutes: 16 800 ticks.
    run(17_000);
    expect(room.state).toBe('over');
    expect(room.world!.match.phase).toBe('ended');
    const ended = room.tickNumber;
    expect(anna.sim!.world.match.phase).toBe('ended');
    expect(ben.sim!.checksum()).toBe(room.checksum());
    run(100);
    expect(room.tickNumber).toBe(ended);

    // The room stays a while, for the scoreboard, and then goes.
    expect(host.rooms).toBe(1);
    wait(OVER_ROOM_MS + 2000);
    expect(host.rooms).toBe(0);
    expect(anna.closedBecause).not.toBeNull();
  });

  it('catches up a few ticks at a time when the server was held up', () => {
    const { room, wait } = duel();
    wait(TICK_MS * 3);
    expect(room.tickNumber).toBe(3);
    // A long stall is not replayed in a burst: the match just runs late.
    wait(TICK_MS * 1000);
    expect(room.tickNumber).toBeLessThan(20);
  });

  it('answers a ping', () => {
    const t = table();
    const anna = t.sit();
    anna.say({ type: 'ping', sentAt: 12.5 });
    anna.create('Anna', 'duel', 2);
    anna.say({ type: 'ping', sentAt: 13.5 });
    expect(anna.pongs).toBe(2);
  });
});

describe('seats the server plays', () => {
  it('fills the open seats with bots and runs their commands like anyone else', () => {
    const asked: number[] = [];
    const t = table({
      createBot: (seat) => ({
        act: (world) => {
          asked.push(seat);
          return world.tick === 4 ? [QUARRY] : [];
        },
      }),
    });
    const anna = t.sit();
    anna.create('Anna', 'freeForAll', 3);
    anna.start();
    expect(anna.lobby!.seats.map((seat) => seat.kind)).toEqual(['human', 'bot', 'bot']);
    expect(anna.lobby!.seats[1]).toMatchObject({ connected: true });

    t.run(10);
    expect(asked.slice(0, 4)).toEqual([1, 2, 1, 2]);
    expect(anna.ran).toEqual([
      { player: 1, seq: 1, command: QUARRY },
      { player: 2, seq: 1, command: QUARRY },
    ]);
    expect(anna.sim!.checksum()).toBe(t.host.room(anna.lobby!.code)!.checksum());
  });

  it('puts a bot in the seat of a Warden who leaves a match under way, under their name', () => {
    const made: [number, boolean][] = [];
    const { anna, ben, room, run } = duel({
      createBot: (seat, _seed, standsIn) => {
        made.push([seat, standsIn]);
        return { act: (world) => (world.tick === 30 ? [QUARRY] : []) };
      },
    });
    // Both seats had people in them, so the match began with no bot.
    expect(made).toEqual([]);
    run(10);
    ben.say({ type: 'leave' });
    expect(made).toEqual([[1, false]]);
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'bot', name: 'Ben', connected: true });
    run(30);
    expect(anna.ran).toEqual([{ player: 1, seq: 1, command: QUARRY }]);
    expect(anna.sim!.checksum()).toBe(room.checksum());
  });

  it('lets a stand-in play for a Warden whose line is down, until they are back', () => {
    const made: [number, boolean][] = [];
    const { anna, ben, code, room, run, host, clock } = duel({
      createBot: (seat, _seed, standsIn) => {
        made.push([seat, standsIn]);
        return { act: (world) => (world.tick % 100 === 0 ? [QUARRY] : []) };
      },
    });
    run(10);
    ben.disconnect();
    // Not at once: a line that comes straight back needs nobody to stand in.
    const patience = GAME_DATA.rules.disconnect.botTakeoverMs / TICK_MS;
    run(patience - 1);
    expect(made).toEqual([]);
    run(1);
    expect(made).toEqual([[1, true]]);
    // To the others the Warden is still a person whose line is down.
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'human', name: 'Ben', connected: false });

    run(100);
    expect(anna.ran).toEqual([{ player: 1, seq: 1, command: QUARRY }]);

    // Ben is back, and plays his own seat again.
    const back = ScriptedPlayer.at(host, clock);
    back.comeBack(code, ben.token!);
    expect(anna.lobby!.seats[1]).toMatchObject({ kind: 'human', connected: true });
    run(150);
    expect(anna.ran).toHaveLength(1);
    back.command(WAR_HALL);
    run(2);
    expect(anna.ran[1]).toEqual({ player: 1, seq: 1, command: WAR_HALL });
    expect(back.sim!.checksum()).toBe(room.checksum());
    expect(anna.sim!.checksum()).toBe(room.checksum());

    // A second drop brings a new stand-in.
    back.disconnect();
    run(patience);
    expect(made).toEqual([
      [1, true],
      [1, true],
    ]);
  });

  it('goes on without a bot that breaks', () => {
    const t = table({
      createBot: () => ({
        act: () => {
          throw new Error('The bot tripped.');
        },
      }),
    });
    const anna = t.sit();
    anna.create('Anna', 'duel', 2);
    anna.start();
    t.run(40);
    expect(anna.tick).toBe(40);
  });
});

describe('what no honest browser sends', () => {
  it('refuses nonsense, and closes a connection that sends nothing else', () => {
    const t = table();
    const anna = t.sit();
    anna.sayText('not json');
    anna.sayText('[]');
    anna.sayText('{"type":"startMatch"}');
    anna.sayText('{"type":"command","seq":1,"command":{"type":"trainSquad","unitType":1.5}}');
    // A command of a type the game does not have never reaches the simulation.
    anna.sayText('{"type":"command","seq":1,"command":{"type":"noSuchCommand"}}');
    expect(anna.errors).toEqual(Array.from({ length: 5 }, () => 'badMessage'));
    for (let i = 0; i < 8; i++) anna.sayText('x'.repeat(i));
    expect(anna.closedBecause).not.toBeNull();
    expect(t.host.rooms).toBe(0);
  });

  it('cuts off a player who floods the match with commands', () => {
    const { anna, ben, room, run } = duel();
    for (let seq = 1; seq <= 600; seq++) ben.say({ type: 'command', seq, command: QUARRY });
    expect(ben.closedBecause).not.toBeNull();
    run(20);
    // What was already waiting is dropped with the connection.
    expect(anna.ran).toEqual([]);
    expect(anna.sim!.checksum()).toBe(room.checksum());
  });

  it('survives commands that ask for the impossible', () => {
    const { anna, ben, room, run } = duel();
    const strange: unknown[] = [
      { type: 'placeStructure', structureType: 'starheart', tile: { tx: -5, ty: 9999 }, facing: 7 },
      { type: 'landSquad', unitType: 'nobody', at: null, firstTarget: [1, 2, 3] },
      { type: 'upgradeStructure', structure: 'one' },
      { type: 'startRaid' },
      { type: 'orderParagon', target: { kind: 'move', at: null } },
      { type: 'castInvocation', invocation: 'starstrike', at: { x: -1, y: 2 ** 40 } },
    ];
    strange.forEach((command, index) => {
      ben.sayText(JSON.stringify({ type: 'command', seq: index + 1, command }));
    });
    run(CHECKSUM_EVERY * 2);
    expect(room.state).toBe('running');
    expect(anna.sim!.checksum()).toBe(room.checksum());
    expect(ben.sim!.checksum()).toBe(room.checksum());
    expect(anna.desyncs + ben.desyncs).toBe(0);
  });
});

describe('quick-match matchmaking, verified accounts, and standings', () => {
  it('pairs two Wardens who ask for quick match and starts the duel at once', () => {
    const t = table();
    const anna = t.sit();
    const ben = t.sit();
    anna.say({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Anna',
      mode: 'duel',
      seats: 2,
      length: 'quick',
    });
    expect(anna.lobby?.quickMatch).toBe(true);
    expect(anna.lobby?.started).toBe(false);

    ben.say({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Ben',
      mode: 'duel',
      seats: 2,
      length: 'quick',
    });
    expect(ben.lobby?.code).toBe(anna.lobby?.code);
    expect(anna.lobby?.started).toBe(true);
    expect(ben.lobby?.started).toBe(true);
    expect(anna.sim).not.toBeNull();
    expect(ben.sim).not.toBeNull();
  });

  it('auto-starts a waiting quick-match lobby with bots once the wait window passes', () => {
    const t = table({
      createBot: () => ({ act: () => [] }),
    });
    const anna = t.sit();
    anna.say({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Anna',
      mode: 'duel',
      seats: 2,
      length: 'quick',
    });
    expect(anna.sim).toBeNull();
    t.wait(QUICK_MATCH_WAIT_MS - TICK_MS);
    expect(anna.sim).toBeNull();
    t.wait(TICK_MS * 2);
    expect(anna.sim).not.toBeNull();
    expect(anna.lobby?.seats.map((seat) => seat.kind)).toEqual(['human', 'bot']);
  });

  it('verifies RS256 Firebase tokens and updates Elo standings when a match ends', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = publicKey.export({ type: 'spki', format: 'pem' }) as string;
    const projectId = 'shattersky-5e4a6';
    const verifyToken = createFirebaseVerifier(projectId, () =>
      Promise.resolve({ certs: { k1: pem }, expiresAt: Date.now() + 60_000 }),
    );
    const signJwt = (uid: string): string => {
      const nowSec = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({
          aud: projectId,
          iss: `https://securetoken.google.com/${projectId}`,
          sub: uid,
          iat: nowSec - 5,
          exp: nowSec + 3600,
          name: uid,
          firebase: { sign_in_provider: 'google.com' },
        }),
      ).toString('base64url');
      const signer = createSign('RSA-SHA256');
      signer.update(`${header}.${payload}`);
      signer.end();
      const sig = signer.sign(privateKey).toString('base64url');
      return `${header}.${payload}.${sig}`;
    };

    const t = table({ verifyToken });
    const anna = t.sit();
    const ben = t.sit();
    const flushAsync = () => new Promise<void>((resolve) => setImmediate(resolve));
    anna.say({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Anna',
      mode: 'duel',
      seats: 2,
      length: 'quick',
      idToken: signJwt('uid-anna'),
    });
    await flushAsync();
    expect(anna.lobby?.seats[0]?.verified).toBe(true);

    ben.say({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Ben',
      mode: 'duel',
      seats: 2,
      length: 'quick',
      idToken: signJwt('uid-ben'),
    });
    await flushAsync();

    // Anna builds a Quarry; when time runs out with 0 Renown each, both score a draw (0 wins).
    anna.command(QUARRY);
    t.run(17_000);
    const annaStanding = t.host.standings.get('uid-anna');
    const benStanding = t.host.standings.get('uid-ben');
    expect(annaStanding?.matches).toBe(1);
    expect(benStanding?.matches).toBe(1);
    expect(annaStanding?.won).toBe(0);
    expect(benStanding?.won).toBe(0);

    // Commands arriving after the match has ended are safely ignored.
    const endedTick = anna.sim!.world.tick;
    anna.command(QUARRY);
    t.wait(200);
    expect(anna.sim!.world.tick).toBe(endedTick);
  });

  it('resets member desync count when a player cleanly rejoins', () => {
    const { ben, code, run, host, clock } = duel();

    // Accumulate 4 desyncs (just below MAX_DESYNCS = 5).
    ben.lying = true;
    run(CHECKSUM_EVERY * 4);
    expect(ben.desyncs).toBe(4);
    expect(ben.closedBecause).toBeNull();

    // Clean rejoin resets the server's desync counter to 0.
    ben.lying = false;
    ben.disconnect();
    ben.connect(host, clock);
    ben.comeBack(code, ben.token!);
    expect(ben.closedBecause).toBeNull();

    // Another 4 desyncs after rejoining still stay within MAX_DESYNCS (would have disconnected at 2 before fix).
    ben.lying = true;
    run(CHECKSUM_EVERY * 4);
    expect(ben.closedBecause).toBeNull();
    expect(ben.desyncs).toBe(8);
  });

  it('logs checksumTimeout, sends a resync snapshot, and disconnects silent clients that stay unacknowledged', () => {
    const logs: { event: string; details: Readonly<Record<string, string | number>> }[] = [];
    const t = table({
      log: (event, details) => logs.push({ event, details }),
    });
    const anna = t.sit();
    anna.create('Anna', 'duel', 2);
    const code = anna.lobby!.code;

    // Seat 1 is a raw peer that joins the lobby but never replies with checksums.
    const silentReceived: ServerMessage[] = [];
    let silentClosed: string | null = null;
    const silentLine = t.host.connect({
      send: (message) => silentReceived.push(message),
      close: (reason) => {
        silentClosed = reason;
      },
    });
    silentLine.receive(
      JSON.stringify({
        type: 'joinMatch',
        protocolVersion: PROTOCOL_VERSION,
        contentVersion: GAME_DATA.contentVersion,
        name: 'Silent',
        code,
      }),
      t.clock(),
    );

    anna.start();
    // Advance just past CHECKSUM_TIMEOUT_TICKS (300 -> checked at tick 320).
    t.run(CHECKSUM_TIMEOUT_TICKS + CHECKSUM_EVERY);

    const timeoutsAfterFirst = logs.filter((entry) => entry.event === 'checksumTimeout');
    expect(timeoutsAfterFirst).toHaveLength(1);
    expect(timeoutsAfterFirst[0]?.details.seat).toBe(1);
    expect(silentReceived.some((msg) => msg.type === 'desync')).toBe(true);
    expect(silentClosed).toBeNull();

    // Stay silent for another full timeout window: server escalates and disconnects seat 1.
    t.run(CHECKSUM_TIMEOUT_TICKS + CHECKSUM_EVERY);
    expect(logs.filter((entry) => entry.event === 'checksumTimeout')).toHaveLength(2);
    expect(silentClosed).not.toBeNull();
    // Honest player Anna was never penalized or desynced.
    expect(anna.desyncs).toBe(0);
    expect(anna.closedBecause).toBeNull();
  });

  it('penalizes mid-match leavers and timed-out disconnects in Elo standings, never rewarding bot wins', () => {
    // 1. Direct StandingsBook check: abandoned player on winning team still loses Elo & gets 0 wins/renown.
    const sim = createSim(
      createOnlineSetup({ mode: 'duel', seats: 2, length: 'quick', durationMs: 180_000, seed: 9 }),
      GAME_DATA,
    );
    while (sim.world.match.phase !== 'ended') sim.step([]);
    const fakeWorld = {
      ...sim.world,
      players: sim.world.players.map((player, index) =>
        index === 0 ? { ...player, renown: 250 } : { ...player, renown: 10 },
      ),
    };
    const book = new StandingsBook({
      'uid-leaver': {
        uid: 'uid-leaver',
        rating: 1200,
        league: 'Silver',
        matches: 5,
        won: 3,
        renown: 50,
      },
      'uid-low': {
        uid: 'uid-low',
        rating: MIN_RATING + 5,
        league: 'Copper',
        matches: 1,
        won: 0,
        renown: 0,
      },
    });
    const result = book.recordMatch(
      fakeWorld,
      new Map([
        [0, 'uid-leaver'],
        [1, 'uid-low'],
      ]),
      new Set(['uid-leaver', 'uid-low']),
    );
    // Seat 0 won the match (250 renown vs 10), yet because uid-leaver abandoned, they take a loss and -16 Elo!
    expect(result.get('uid-leaver')).toEqual({
      uid: 'uid-leaver',
      rating: 1200 - ABANDON_RATING_PENALTY,
      league: 'Silver',
      matches: 6,
      won: 3,
      renown: 50,
    });
    // Rating penalty is clamped at MIN_RATING.
    expect(result.get('uid-low')?.rating).toBe(MIN_RATING);

    // 2. End-to-end MatchHost check: explicit mid-match `leave` triggers abandon penalty.
    const verifySync = (token: string) => ({ uid: token, name: token, guest: false });
    const t = table({
      verifyToken: verifySync,
      createBot: () => ({ act: () => [] }),
    });
    const anna = t.sit();
    const ben = t.sit();
    const findMsg = (name: string, uid: string) => ({
      type: 'findMatch' as const,
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name,
      mode: 'duel' as const,
      seats: 2,
      length: 'quick' as const,
      durationMs: 180_000,
      idToken: uid,
    });
    anna.say(findMsg('Anna', 'uid-anna'));
    ben.say(findMsg('Ben', 'uid-ben'));
    t.run(20);
    // Ben explicitly leaves mid-match.
    ben.say({ type: 'leave' });
    // Run to natural match end (3 minutes = 3600 ticks).
    t.run(3700);
    expect(t.host.standings.get('uid-ben')).toMatchObject({
      rating: 1200 - ABANDON_RATING_PENALTY,
      matches: 1,
      won: 0,
    });
    expect(t.host.standings.get('uid-anna')?.rating).toBe(1200);

    // 3. Disconnect past botTakeoverMs and never rejoin also triggers abandon penalty.
    const t2 = table({
      verifyToken: verifySync,
      createBot: () => ({ act: () => [] }),
    });
    const cy = t2.sit();
    const dee = t2.sit();
    cy.say(findMsg('Cy', 'uid-cy'));
    dee.say(findMsg('Dee', 'uid-dee'));
    t2.run(20);
    dee.disconnect();
    // Run past botTakeoverMs and to match end without Dee ever rejoining.
    t2.run(3700);
    expect(t2.host.standings.get('uid-dee')).toMatchObject({
      rating: 1200 - ABANDON_RATING_PENALTY,
      matches: 1,
      won: 0,
    });
  });

  it('pairs quick-match players by closest Elo bucket and widens acceptable gap over wait time', () => {
    const standings = new StandingsBook({
      'uid-mid': {
        uid: 'uid-mid',
        rating: 1200,
        league: 'Silver',
        matches: 10,
        won: 5,
        renown: 0,
      },
      'uid-high': {
        uid: 'uid-high',
        rating: 1700,
        league: 'Sunstone',
        matches: 20,
        won: 16,
        renown: 0,
      },
      'uid-high2': {
        uid: 'uid-high2',
        rating: 1680,
        league: 'Sunstone',
        matches: 18,
        won: 14,
        renown: 0,
      },
      'uid-mid2': {
        uid: 'uid-mid2',
        rating: 1230,
        league: 'Silver',
        matches: 9,
        won: 4,
        renown: 0,
      },
    });
    const t = table({
      standings,
      quickMatchWaitMs: 10_000,
      verifyToken: (token) => ({ uid: token, name: token, guest: false }),
      createBot: () => ({ act: () => [] }),
    });
    const find = (name: string, uid: string) => ({
      type: 'findMatch' as const,
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name,
      mode: 'duel' as const,
      seats: 2,
      length: 'quick' as const,
      idToken: uid,
    });

    // Mid-rated player (1200) opens room 1 first.
    const mid = t.sit();
    mid.say(find('Mid', 'uid-mid'));
    const midCode = mid.lobby!.code;

    // High-rated player (1700) arrives immediately: 500 Elo gap > initial 150, so opens room 2 instead of blind FIFO.
    const high = t.sit();
    high.say(find('High', 'uid-high'));
    const highCode = high.lobby!.code;
    expect(highCode).not.toBe(midCode);

    // Another high-rated player (1680) arrives: chooses the closer 1700 room over the older 1200 room!
    const high2 = t.sit();
    high2.say(find('High2', 'uid-high2'));
    expect(high2.lobby!.code).toBe(highCode);
    expect(high.lobby!.started).toBe(true);

    // Another mid-rated player (1230) arrives: joins the 1200 room.
    const mid2 = t.sit();
    mid2.say(find('Mid2', 'uid-mid2'));
    expect(mid2.lobby!.code).toBe(midCode);
    expect(mid.lobby!.started).toBe(true);

    // Widening window: a 1700 player waits 8s (80% of 10s quickMatchWaitMs) and then matches a 1200 player.
    const t2 = table({
      standings,
      quickMatchWaitMs: 10_000,
      verifyToken: (token) => ({ uid: token, name: token, guest: false }),
      createBot: () => ({ act: () => [] }),
    });
    const veteran = t2.sit();
    veteran.say(find('Veteran', 'uid-high'));
    const vetCode = veteran.lobby!.code;

    t2.wait(8_500);
    expect(veteran.sim).toBeNull();
    const newcomer = t2.sit();
    newcomer.say(find('Newcomer', 'uid-mid'));
    expect(newcomer.lobby!.code).toBe(vetCode);
    expect(veteran.lobby!.started).toBe(true);
  });

  it('uses QUICK_MATCH_WAIT_MS = 15_000ms by default and respects quickMatchWaitMs overrides', () => {
    expect(QUICK_MATCH_WAIT_MS).toBe(15_000);
    const t = table({
      quickMatchWaitMs: 1_500,
      createBot: () => ({ act: () => [] }),
    });
    const anna = t.sit();
    anna.say({
      type: 'findMatch',
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name: 'Anna',
      mode: 'duel',
      seats: 2,
      length: 'quick',
    });
    t.wait(1_400);
    expect(anna.sim).toBeNull();
    t.wait(200);
    expect(anna.sim).not.toBeNull();
  });
});
