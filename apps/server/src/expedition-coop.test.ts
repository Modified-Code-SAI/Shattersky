/**
 * Shattersky 2.0 server tests:
 * 1. 2-Player Co-op Sky-Expedition rooms (3-seat sim: 2 team-0 raiders + team-1 AI Boss stronghold,
 *    biome hazards, stage boss mapping, team comms, quick-match pairing, and disconnect bot stand-in).
 * 2. Live read-only Spectator slots (lobby & mid-match join, lobby spectator count, tick broadcast,
 *    strict command/teamPing/teamChat rejection, and real WebSocket server spectating).
 * 3. Adaptive RTT tick-lead calculation (2..4 ticks) on welcome and changed ticks.
 */
import { GAME_DATA } from '@shattersky/data';
import {
  PROTOCOL_VERSION,
  TICK_MS,
  fixedFromMilli,
  type Command,
  type ServerMessage,
} from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MatchHost, type HostOptions } from './host.ts';
import { CHECKSUM_EVERY, adaptiveLeadTicksForRtt } from './room.ts';
import { ScriptedPlayer } from './scripted-player.ts';
import { MATCH_PATH, startServer, type RunningServer } from './server.ts';
import { createOnlineSetup, expeditionStageInfo, seatsAllowed, teamOf } from './setup.ts';

const QUARRY: Command = {
  type: 'placeStructure',
  structureType: 'quarry',
  tile: { tx: 25, ty: 24 },
  facing: 0,
};

function table(options: HostOptions = {}) {
  let now = 1000;
  const host = new MatchHost({ random: { seed: () => 42 }, ...options });
  const clock = (): number => now;
  return {
    host,
    clock,
    sit: (): ScriptedPlayer => ScriptedPlayer.at(host, clock),
    run: (ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        now += TICK_MS;
        host.advance(now);
      }
    },
    wait: (ms: number): void => {
      now += ms;
      host.advance(now);
    },
    advanceClockOnly: (ms: number): void => {
      now += ms;
    },
  };
}

let runningServer: RunningServer | null = null;
const openSockets: WebSocket[] = [];

afterEach(async () => {
  for (const ws of openSockets.splice(0)) ws.terminate();
  await runningServer?.close();
  runningServer = null;
});

function dial(port: number): Promise<{ player: ScriptedPlayer; ws: WebSocket }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${MATCH_PATH}`);
    openSockets.push(ws);
    const player = new ScriptedPlayer();
    player.attach((text) => ws.send(text));
    ws.on('message', (frame) => {
      player.take(JSON.parse((frame as Buffer).toString('utf8')) as ServerMessage);
    });
    ws.on('close', (_code, reason) => {
      player.closedBecause = reason.toString('utf8');
    });
    ws.once('open', () => resolve({ player, ws }));
    ws.once('error', reject);
  });
}

async function until(what: string, check: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting until ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('2-Player Co-op Sky-Expedition setup & rooms', () => {
  it('validates expedition seat rules and builds a 3-seat co-op vs boss setup for all 5 stages', () => {
    expect(seatsAllowed('expedition', 2)).toBe(true);
    expect(seatsAllowed('expedition', 1)).toBe(false);
    expect(seatsAllowed('expedition', 3)).toBe(false);
    expect(seatsAllowed('expedition', 4)).toBe(false);
    expect(teamOf('expedition', 0)).toBe(0);
    expect(teamOf('expedition', 1)).toBe(0);
    expect(teamOf('expedition', 2)).toBe(1);

    const expected: readonly (readonly [number, string, string])[] = [
      [1, 'highmeadow', 'verdantWarden'],
      [2, 'suncrest', 'solarWyrm'],
      [3, 'frostspire', 'glacialSovereign'],
      [4, 'stormpeak', 'tempestLeviathan'],
      [5, 'stormpeak', 'tempestLeviathan'],
    ];

    for (const [stage, biomeId, bossId] of expected) {
      const setup = createOnlineSetup({
        mode: 'expedition',
        seats: 2,
        length: 'quick',
        expeditionStage: stage,
        seed: 7 + stage,
      });
      expect(setup.mode).toBe('expedition');
      expect(setup.expeditionStage).toBe(stage);
      expect(setup.biomeId).toBe(biomeId);
      expect(setup.bossId).toBe(bossId);
      expect(setup.enableBiomeHazards).toBe(true);
      expect(setup.players).toHaveLength(3);
      expect(setup.players.map((p) => p.team)).toEqual([0, 0, 1]);
      expect(setup.players[0]!.squads.length).toBeGreaterThan(0);
      expect(setup.players[1]!.squads.length).toBeGreaterThan(0);
      expect(setup.players[2]?.tier).toBe(stage);
      expect(setup.openingRaids).toEqual([
        { attacker: 0, defender: 2 },
        { attacker: 1, defender: 2 },
      ]);

      // Setup must instantiate and step cleanly in @shattersky/sim.
      const sim = createSim(setup, GAME_DATA);
      expect(sim.world.match.mode).toBe('expedition');
      expect(sim.world.players).toHaveLength(3);
      expect(sim.world.players.map((p) => p.team)).toEqual([0, 0, 1]);
      expect(sim.world.raids).toHaveLength(1);
      expect(sim.world.raids[0]?.attackers).toEqual([0, 1]);
      sim.step([]);
      expect(sim.world.tick).toBe(1);
    }
  });

  it('runs a 2P co-op expedition room with team-0 comms, AI boss stronghold on seat 2, and stand-in on partner drop', () => {
    const botCalls: { seat: number; standsIn: boolean }[] = [];
    const bossCommandsSent: number[] = [];
    const standInCommandsSent: number[] = [];
    const t = table({
      createBot: (seat, _seed, standsIn) => {
        botCalls.push({ seat, standsIn });
        let standInLanded = false;
        return {
          act: (world) => {
            if (seat === 2 && world.tick === 10) {
              const starheart = world.structures.find(
                (s) => s.island === 2 && s.type === 'starheart',
              );
              if (starheart !== undefined) {
                bossCommandsSent.push(world.tick);
                return [
                  {
                    type: 'useWardenPower',
                    power: 'ward',
                    island: 2,
                    at: null,
                    structure: starheart.id,
                  },
                ];
              }
            }
            if (seat === 1 && standsIn && !standInLanded && world.tick % 25 === 0) {
              standInLanded = true;
              standInCommandsSent.push(world.tick);
              return [
                {
                  type: 'landSquad',
                  unitType: 'kindling',
                  at: { x: fixedFromMilli(22_000), y: fixedFromMilli(41_000) },
                  firstTarget: null,
                },
              ];
            }
            return [];
          },
        };
      },
    });

    const anna = t.sit();
    const ben = t.sit();
    anna.create('Anna', 'expedition', 2, 'quick', 2);
    const code = anna.lobby!.code;
    expect(anna.lobby!.mode).toBe('expedition');
    expect(anna.lobby!.expeditionStage).toBe(2);
    expect(anna.lobby!.seats.map((s) => s.team)).toEqual([0, 0]);

    ben.join('Ben', code);
    expect(ben.seat).toBe(1);

    // 3rd human cannot join a 2-player co-op expedition lobby.
    const extra = t.sit();
    extra.join('Extra', code);
    expect(extra.errors).toEqual(['matchFull']);

    anna.start();
    const room = t.host.room(code)!;
    expect(anna.sim).not.toBeNull();
    expect(ben.sim).not.toBeNull();
    expect(room.world!.match.mode).toBe('expedition');
    expect(room.world!.players).toHaveLength(3);
    expect(room.world!.players.map((p) => p.team)).toEqual([0, 0, 1]);
    expect(room.world!.raids).toHaveLength(1);
    expect(room.world!.raids[0]?.attackers).toEqual([0, 1]);
    // Started lobby exposes seat 2 as the Stage 2 Boss Titan bot.
    expect(anna.lobby!.seats).toHaveLength(3);
    expect(anna.lobby!.seats[2]).toMatchObject({
      seat: 2,
      team: 1,
      kind: 'bot',
      name: expeditionStageInfo(2).boss.name,
      connected: true,
    });
    expect(botCalls).toEqual([{ seat: 2, standsIn: false }]);

    // Co-op partners share team 0 and relay teamPing + teamChat cleanly.
    anna.say({ type: 'teamChat', text: 'Focus solar boss!' });
    anna.say({ type: 'teamPing', kind: 'attack', island: 2, at: null, target: 2 });
    expect(ben.teamChats).toEqual([{ type: 'teamChat', from: 0, text: 'Focus solar boss!' }]);
    expect(ben.teamPings).toHaveLength(1);
    expect(ben.teamPings[0]).toMatchObject({ from: 0, kind: 'attack', island: 2 });

    // Anna lands an opening squad so the raid transitions immediately to active combat.
    anna.command({
      type: 'landSquad',
      unitType: 'kindling',
      at: { x: fixedFromMilli(20_000), y: fixedFromMilli(41_000) },
      firstTarget: null,
    });

    // Run ticks: seat 2 boss bot executes its ward command and both players stay bit-identical.
    t.run(20);
    expect(bossCommandsSent).toEqual([10]);
    expect(anna.ran.some((cmd) => cmd.player === 2)).toBe(true);
    expect(anna.sim!.checksum()).toBe(ben.sim!.checksum());
    expect(anna.sim!.checksum()).toBe(room.checksum());

    // Co-op partner Ben drops: stand-in bot takes over seat 1 after botTakeoverMs.
    ben.disconnect();
    const takeoverTicks = Math.ceil(GAME_DATA.rules.disconnect.botTakeoverMs / TICK_MS) + 30;
    t.run(takeoverTicks);
    expect(botCalls.some((entry) => entry.seat === 1 && entry.standsIn === true)).toBe(true);
    expect(standInCommandsSent.length).toBeGreaterThan(0);

    // Ben reconnects with token: stand-in ends and Ben syncs back into the co-op expedition.
    const benBack = t.sit();
    benBack.comeBack(code, ben.token!);
    expect(benBack.seat).toBe(1);
    expect(benBack.adaptiveLeadTicks).toBe(2);
    t.run(40);
    expect(benBack.sim!.checksum()).toBe(anna.sim!.checksum());
    expect(benBack.sim!.checksum()).toBe(room.checksum());
  });

  it('pairs quick-match co-op expedition players by expeditionStage', () => {
    const t = table({ createBot: () => ({ act: () => [] }) });
    const p1 = t.sit();
    const p2 = t.sit();
    const p3 = t.sit();

    const findExpedition = (name: string, expeditionStage: number) => ({
      type: 'findMatch' as const,
      protocolVersion: PROTOCOL_VERSION,
      contentVersion: GAME_DATA.contentVersion,
      name,
      mode: 'expedition' as const,
      seats: 2,
      length: 'quick' as const,
      expeditionStage,
    });

    p1.say(findExpedition('Aria', 2));
    p2.say(findExpedition('Bram', 4));
    expect(p1.lobby!.code).not.toBe(p2.lobby!.code);
    expect(p1.lobby!.expeditionStage).toBe(2);
    expect(p2.lobby!.expeditionStage).toBe(4);

    // Third player queueing stage 2 pairs with Aria and starts immediately!
    p3.say(findExpedition('Cora', 2));
    expect(p3.lobby!.code).toBe(p1.lobby!.code);
    expect(p1.lobby!.started).toBe(true);
    expect(p1.sim!.world.players).toHaveLength(3);
  });
});

describe('Live read-only spectator slots', () => {
  it('supports spectating in lobby and mid-match, broadcasts lobby/ticks, and strictly rejects mutations', () => {
    const t = table();
    const anna = t.sit();
    const ben = t.sit();
    anna.create('Anna', 'duel', 2);
    const code = anna.lobby!.code;
    ben.join('Ben', code);

    // 1. Spectator connects while still in lobby -> receives seated(spectating: true) & lobby count updates.
    const specLobby = t.sit();
    specLobby.spectate('WatcherOne', code);
    expect(specLobby.spectating).toBe(true);
    expect(specLobby.lobby!.spectators).toBe(1);
    expect(anna.lobby!.spectators).toBe(1);
    expect(ben.lobby!.spectators).toBe(1);
    expect(t.host.spectators).toBe(1);

    // Lobby mutations from spectator are strictly rejected.
    specLobby.say({ type: 'takeSeat', seat: 1 });
    specLobby.say({ type: 'startMatch' });
    expect(specLobby.errors).toEqual(['badMessage', 'badMessage']);
    expect(anna.lobby!.started).toBe(false);

    // Start match: waiting lobby spectator receives welcome(spectating: true) + ticks.
    anna.start();
    expect(specLobby.sim).not.toBeNull();
    expect(specLobby.spectating).toBe(true);
    expect(specLobby.adaptiveLeadTicks).toBe(2);

    anna.command(QUARRY);
    t.run(25);
    expect(specLobby.sim!.checksum()).toBe(anna.sim!.checksum());
    expect(specLobby.ran).toHaveLength(1);

    // 2. Second spectator joins mid-match -> immediate welcome(spectating: true, snapshot) + ticks!
    const specLate = t.sit();
    specLate.spectate('WatcherTwo', code);
    expect(specLate.spectating).toBe(true);
    expect(specLate.sim).not.toBeNull();
    expect(specLate.tick).toBe(25);
    expect(specLate.sim!.checksum()).toBe(anna.sim!.checksum());
    expect(specLate.lobby!.spectators).toBe(2);
    expect(anna.lobby!.spectators).toBe(2);
    expect(t.host.spectators).toBe(2);

    // 3. Strictly reject command / teamPing / teamChat from spectators without mutating state.
    const checksumBefore = t.host.room(code)!.checksum();
    const ranCountBefore = anna.ran.length;
    specLate.command({ type: 'trainSquad', unitType: 'kindling' });
    specLate.say({ type: 'teamPing', kind: 'warning', island: 0, at: null, target: null });
    specLate.say({ type: 'teamChat', text: 'Spectator leak!' });
    expect(specLate.errors).toEqual(['badMessage', 'badMessage', 'badMessage']);
    expect(anna.teamPings).toEqual([]);
    expect(anna.teamChats).toEqual([]);
    expect(ben.teamPings).toEqual([]);
    expect(ben.teamChats).toEqual([]);

    // Step one tick with no player commands: spectator command was NEVER queued or applied.
    t.run(1);
    expect(anna.ran).toHaveLength(ranCountBefore);
    expect(specLate.sim!.checksum()).toBe(anna.sim!.checksum());
    expect(checksumBefore).not.toBeNull();

    // 4. Spectator ping works; leave and disconnect decrement spectators count cleanly.
    specLate.say({ type: 'ping', sentAt: 99 });
    expect(specLate.pongs).toBe(1);
    specLate.say({ type: 'leave' });
    expect(anna.lobby!.spectators).toBe(1);
    expect(t.host.spectators).toBe(1);

    specLobby.disconnect();
    expect(anna.lobby!.spectators).toBeUndefined();
    expect(t.host.spectators).toBe(0);
  });

  it('streams live ticks and spectator metrics over real WebSockets and blocks spectator commands', async () => {
    runningServer = await startServer({ port: 0, tickMs: 2 });
    const { port } = runningServer;

    const anna = await dial(port);
    const ben = await dial(port);
    anna.player.create('Anna', 'expedition', 2, 'quick', 1);
    await until('Anna seated', () => anna.player.lobby !== null);
    const code = anna.player.lobby!.code;
    ben.player.join('Ben', code);
    await until('Ben joined', () => anna.player.lobby!.seats[1]!.kind === 'human');
    anna.player.start();
    await until('match started', () => anna.player.sim !== null && ben.player.sim !== null);

    const watcher = await dial(port);
    watcher.player.spectate('Observer', code);
    await until('watcher synced', () => watcher.player.sim !== null && watcher.player.tick > 10);
    expect(watcher.player.spectating).toBe(true);

    const metrics = (await (await fetch(`http://127.0.0.1:${port}/metrics`)).json()) as Record<
      string,
      unknown
    >;
    expect(metrics.spectators).toBe(1);

    watcher.player.command(QUARRY);
    await until('spectator command rejected', () => watcher.player.errors.length >= 1);
    expect(watcher.player.errors).toEqual(['badMessage']);
  });
});

describe('Adaptive RTT tick-lead', () => {
  it('maps RTT thresholds strictly to 2..4 ticks', () => {
    expect(adaptiveLeadTicksForRtt(null)).toBe(2);
    expect(adaptiveLeadTicksForRtt(0)).toBe(2);
    expect(adaptiveLeadTicksForRtt(90)).toBe(2);
    expect(adaptiveLeadTicksForRtt(91)).toBe(3);
    expect(adaptiveLeadTicksForRtt(180)).toBe(3);
    expect(adaptiveLeadTicksForRtt(181)).toBe(4);
    expect(adaptiveLeadTicksForRtt(999)).toBe(4);
  });

  it('sends adaptiveLeadTicks on welcome and only on ticks where RTT shifts the tier', () => {
    const t = table();
    const anna = t.sit();
    const ben = t.sit();
    anna.create('Anna', 'duel', 2);
    const code = anna.lobby!.code;
    ben.join('Ben', code);
    anna.start();

    expect(anna.adaptiveLeadTicks).toBe(2);
    expect(ben.adaptiveLeadTicks).toBe(2);

    // Steady low RTT: ticks omit adaptiveLeadTicks when unchanged.
    t.run(5);
    expect(anna.leadUpdates).toEqual([]);

    // Ben's RTT rises to 140ms -> adaptiveLeadTicks changes to 3 on the next tick!
    ben.reportRtt(140);
    t.run(3);
    expect(anna.adaptiveLeadTicks).toBe(3);
    expect(ben.adaptiveLeadTicks).toBe(3);
    expect(anna.leadUpdates).toEqual([{ tick: 6, leadTicks: 3 }]);

    // Ben's RTT spikes > 180ms (rolling window average exceeds 180ms) -> jumps to 4!
    ben.reportRtt(250);
    ben.reportRtt(260);
    t.run(2);
    expect(anna.adaptiveLeadTicks).toBe(4);
    expect(anna.leadUpdates).toEqual([
      { tick: 6, leadTicks: 3 },
      { tick: 9, leadTicks: 4 },
    ]);

    // RTT recovers <= 90ms across window -> drops back to 2!
    for (let i = 0; i < 5; i++) ben.reportRtt(35);
    t.run(2);
    expect(anna.adaptiveLeadTicks).toBe(2);
    expect(anna.leadUpdates.at(-1)).toEqual({ tick: 11, leadTicks: 2 });
  });

  it('also derives adaptiveLeadTicks from measured checksum heartbeat round-trip intervals', () => {
    const t = table();
    const anna = t.sit();
    anna.create('Anna', 'duel', 2);
    const code = anna.lobby!.code;

    // Seat 1 is a raw peer that replies to checksum ticks with a controlled 220ms delay.
    const benReceived: ServerMessage[] = [];
    const benLine = t.host.connect({
      send: (message) => benReceived.push(message),
      close: () => undefined,
    });
    benLine.receive(
      JSON.stringify({
        type: 'joinMatch',
        protocolVersion: PROTOCOL_VERSION,
        contentVersion: GAME_DATA.contentVersion,
        name: 'Ben',
        code,
      }),
      t.clock(),
    );
    anna.start();

    // Advance exactly to the first checksum tick (tick 20).
    t.run(CHECKSUM_EVERY);
    const checksumTick = benReceived.find(
      (msg): msg is Extract<ServerMessage, { type: 'tick' }> =>
        msg.type === 'tick' && msg.tick === CHECKSUM_EVERY,
    );
    expect(checksumTick?.checksum).not.toBeNull();

    // Reply 220ms later on the server clock -> checksum RTT = 220ms -> adaptiveLeadTicks = 4!
    benLine.receive(
      JSON.stringify({
        type: 'checksum',
        tick: CHECKSUM_EVERY,
        checksum: checksumTick!.checksum,
      }),
      t.clock() + 220,
    );
    t.run(1);
    expect(t.host.room(code)!.adaptiveLeadTicks).toBe(4);
    expect(anna.adaptiveLeadTicks).toBe(4);
  });
});
