import {
  TICK_MS,
  fixedFromMilli,
  type ClientMessage,
  type LobbyView,
  type ServerMessage,
} from '@shattersky/protocol';
import { createSim, createSkirmishSetup } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import {
  LiveSession,
  type LinkStatus,
  type MatchLink,
  type OptimisticGhost,
  type Welcome,
} from './live-session.ts';
import { createLoopback } from './loopback.ts';

const SETUP = createSkirmishSetup(7);

/** A link with nobody at the other end: the test plays the server by hand. */
function deadLink() {
  const sent: ClientMessage[] = [];
  let closed = false;
  const link: MatchLink = {
    send: (message) => sent.push(message),
    onMessage: () => undefined,
    onClose: () => undefined,
    close: () => {
      closed = true;
    },
  };
  return { link, sent, isClosed: () => closed };
}

function welcomeFor(seat: number): Welcome {
  return { type: 'welcome', player: seat, setup: SETUP, snapshot: null };
}

function live(link: MatchLink, welcome: Welcome) {
  const said: LinkStatus[] = [];
  let events = 0;
  const session = new LiveSession(
    { link, welcome },
    {
      beforeStep: () => undefined,
      onEvent: () => {
        events += 1;
      },
      onLink: (status) => said.push(status),
    },
  );
  return { session, said, events: () => events };
}

/** An empty tick, as the server sends when nobody did anything. */
function emptyTick(tick: number): ServerMessage {
  return { type: 'tick', tick, commands: [], checksum: null };
}

describe('LiveSession', () => {
  it('takes the seat the server gave, and never runs a tick the server has not sent', () => {
    const { link } = deadLink();
    const { session } = live(link, welcomeFor(1));
    expect(session.localPlayer).toBe(1);
    expect(session.fromStart).toBe(true);
    // Seconds pass with no word from the server: the match stands at its first moment.
    expect(session.advance(3000)).toBe(1);
    expect(session.sim.world.tick).toBe(0);

    link.onMessage(emptyTick(1));
    session.advance(TICK_MS);
    expect(session.sim.world.tick).toBe(1);
    session.advance(TICK_MS * 10);
    expect(session.sim.world.tick).toBe(1);
  });

  it('runs the ticks at the pace of the match while they keep coming', () => {
    const { link } = deadLink();
    const { session } = live(link, welcomeFor(0));
    link.onMessage(emptyTick(1));
    link.onMessage(emptyTick(2));
    // Two in hand is what a network's unevenness looks like: no hurry.
    expect(session.advance(TICK_MS / 2)).toBe(0.5);
    expect(session.sim.world.tick).toBe(0);
    expect(session.advance(TICK_MS / 2)).toBe(0);
    expect(session.sim.world.tick).toBe(1);
    session.advance(TICK_MS);
    expect(session.sim.world.tick).toBe(2);
  });

  it('catches up at once after falling behind, a hundred ticks a call at the most', () => {
    const { link } = deadLink();
    const { session } = live(link, welcomeFor(0));
    for (let tick = 1; tick <= 250; tick++) link.onMessage(emptyTick(tick));
    expect(session.behind).toBe(250);
    session.advance(0);
    expect(session.sim.world.tick).toBe(100);
    session.advance(0);
    session.advance(0);
    // All but the two it keeps in hand, which follow at the match's own pace.
    expect(session.sim.world.tick).toBe(248);
    session.advance(TICK_MS * 2);
    expect(session.sim.world.tick).toBe(250);
  });

  it('sends a command to the server and runs it only when the server sends it back', () => {
    // Seat 1 of the skirmish has a War Hall, so it can train from the first tick.
    const { link, sent } = deadLink();
    const { session } = live(link, welcomeFor(1));
    const command = { type: 'trainSquad', unitType: 'kindling' } as const;
    expect(session.check(command)).toBeNull();
    expect(session.send(command)).toBe(1);
    expect(session.send(command)).toBe(2);
    expect(sent).toEqual([
      { type: 'command', seq: 1, command },
      { type: 'command', seq: 2, command },
    ]);

    // Nothing has happened here yet: the server has the say.
    link.onMessage(emptyTick(1));
    session.settle();
    expect(session.sim.world.players[1]?.training).toHaveLength(0);
    link.onMessage({
      type: 'tick',
      tick: 2,
      commands: [{ player: 1, seq: 1, command }],
      checksum: null,
    });
    session.settle();
    expect(session.sim.world.players[1]?.training).toHaveLength(1);
    expect(session.record).toEqual([{ tick: 2, command: { player: 1, seq: 1, command } }]);
  });

  it('answers a tick that carries the server’s checksum with its own', () => {
    const { link, sent } = deadLink();
    const { session } = live(link, welcomeFor(0));
    const server = createSim(SETUP);
    server.step([]);
    link.onMessage({ type: 'tick', tick: 1, commands: [], checksum: server.checksum() });
    session.settle();
    expect(sent).toEqual([{ type: 'checksum', tick: 1, checksum: server.checksum() }]);
  });

  it('joins a match that is under way from the server’s snapshot', () => {
    const server = createLoopback(SETUP);
    for (let i = 0; i < 60; i++) server.tick();
    const { link, welcome } = server.join(1);
    expect(welcome.snapshot).not.toBeNull();
    const { session } = live(link, welcome);
    expect(session.sim.world.tick).toBe(60);
    expect(session.fromStart).toBe(false);
    server.tick();
    session.settle();
    expect(session.sim.world.tick).toBe(61);
    expect(session.sim.checksum()).toBe(server.sim.checksum());
  });

  it('is set right by the server when it has drifted', () => {
    const { link } = deadLink();
    const { session, said } = live(link, welcomeFor(0));
    // The server ran a command on tick 1 that this session never heard of.
    const server = createSim(SETUP);
    server.step([{ player: 1, seq: 1, command: { type: 'trainSquad', unitType: 'kindling' } }]);
    server.step([]);
    link.onMessage(emptyTick(1));
    link.onMessage(emptyTick(2));
    link.onMessage(emptyTick(3));
    session.skip(1);
    expect(session.sim.checksum()).not.toBe(server.checksum());

    link.onMessage({ type: 'desync', tick: 2, snapshot: server.snapshot() });
    expect(said).toEqual([{ state: 'resynced', tick: 2 }]);
    expect(session.sim.world.tick).toBe(2);
    expect(session.sim.checksum()).toBe(server.checksum());
    // Of the ticks that were waiting, the one after the snapshot still fits.
    expect(session.behind).toBe(1);
    server.step([]);
    session.settle();
    expect(session.sim.checksum()).toBe(server.checksum());
  });

  it('drops a tick it already has, will not run past one that went missing, and asks to be caught up', () => {
    const { link, sent } = deadLink();
    const { session, said } = live(link, welcomeFor(0));
    link.onMessage(emptyTick(1));
    link.onMessage(emptyTick(1));
    expect(session.behind).toBe(1);
    link.onMessage(emptyTick(3));
    expect(session.behind).toBe(1);
    expect(said).toHaveLength(1);
    expect(said[0]?.state).toBe('error');
    session.settle();
    expect(session.sim.world.tick).toBe(1);

    // When a checksum tick arrives during the gap, the session asks the server to resync it.
    const server = createSim(SETUP);
    for (let i = 0; i < 4; i++) server.step([]);
    link.onMessage({ type: 'tick', tick: 4, commands: [], checksum: server.checksum() });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'checksum', tick: 4 });
    const snapshot = server.snapshot();
    server.step([]);
    link.onMessage(emptyTick(5));
    link.onMessage({ type: 'desync', tick: 4, snapshot });
    session.settle();
    expect(session.sim.world.tick).toBe(5);
    expect(session.sim.checksum()).toBe(server.checksum());
  });

  it('passes on what the server refuses, and says so when the line is lost', () => {
    const { link, sent } = deadLink();
    const { session, said } = live(link, welcomeFor(0));
    link.onMessage({ type: 'error', reason: 'matchFull' });
    link.onClose('the server went away');
    link.onClose('the server went away');
    expect(said).toEqual([
      { state: 'error', reason: 'That match is full.' },
      { state: 'closed', reason: 'the server went away' },
    ]);
    expect(session.closed).toBe(true);
    // A click after that goes nowhere, and breaks nothing.
    session.send({ type: 'retreat' });
    expect(sent).toEqual([]);
  });

  it('gives up the seat and closes the line when the player leaves, and tells nobody', () => {
    const { link, sent, isClosed } = deadLink();
    const { session, said } = live(link, welcomeFor(0));
    session.leave();
    expect(sent).toEqual([{ type: 'leave' }]);
    expect(isClosed()).toBe(true);
    expect(said).toEqual([]);
    // Leaving twice says it once.
    session.leave();
    expect(sent).toHaveLength(1);
  });

  it('keeps the seat when it was the line that dropped', () => {
    const { link, sent } = deadLink();
    const { session, said } = live(link, welcomeFor(0));
    link.onClose('the connection closed');
    expect(said).toEqual([{ state: 'closed', reason: 'the connection closed' }]);
    session.leave();
    expect(sent).toEqual([]);
  });

  it('passes on who is in the match, as the server goes on saying', () => {
    const { link } = deadLink();
    const seen: LobbyView[] = [];
    new LiveSession(
      { link, welcome: welcomeFor(0) },
      {
        beforeStep: () => undefined,
        onEvent: () => undefined,
        onLink: () => undefined,
        onLobby: (lobby) => seen.push(lobby),
      },
    );
    const lobby: LobbyView = {
      code: 'SKYAB',
      mode: 'duel',
      length: 'quick',
      host: 0,
      started: true,
      seats: [
        { seat: 0, team: 0, kind: 'human', name: 'Ash', connected: true },
        { seat: 1, team: 1, kind: 'human', name: 'Brindle', connected: false },
      ],
    };
    link.onMessage({ type: 'lobby', lobby });
    expect(seen).toEqual([lobby]);
    // A session nobody asked to pass it on takes it in silence.
    const quiet = deadLink();
    live(quiet.link, welcomeFor(0));
    quiet.link.onMessage({ type: 'lobby', lobby });
  });

  it('cannot be held: the other Wardens play on', () => {
    const { link } = deadLink();
    const { session } = live(link, welcomeFor(0));
    session.paused = true;
    expect(session.paused).toBe(false);
    link.onMessage(emptyTick(1));
    session.advance(TICK_MS);
    expect(session.sim.world.tick).toBe(1);
  });

  it('keeps two players and the server the same, to the last number', () => {
    const server = createLoopback(SETUP);
    const first = server.join(0);
    const second = server.join(1);
    const a = live(first.link, first.welcome);
    const b = live(second.link, second.welcome);
    for (let tick = 1; tick <= 400; tick++) {
      if (tick === 5) b.session.send({ type: 'trainSquad', unitType: 'kindling' });
      if (tick === 9) b.session.send({ type: 'trainSquad', unitType: 'glintshot' });
      if (tick === 40) {
        a.session.send({
          type: 'placeStructure',
          structureType: 'quarry',
          tile: { tx: 25, ty: 24 },
          facing: 0,
        });
      }
      server.tick();
      // One plays every frame, the other only now and then.
      a.session.advance(TICK_MS);
      if (tick % 37 === 0) b.session.advance(TICK_MS * 37);
    }
    a.session.settle();
    b.session.settle();
    expect(a.session.sim.world.tick).toBe(400);
    expect(b.session.sim.world.tick).toBe(400);
    expect(a.session.sim.checksum()).toBe(server.sim.checksum());
    expect(b.session.sim.checksum()).toBe(server.sim.checksum());
    // Both saw the same things happen, and each built what it asked for.
    expect(a.events()).toBe(b.events());
    expect(a.events()).toBeGreaterThan(0);
    expect(server.sim.world.structures.some((entry) => entry.type === 'quarry')).toBe(true);
    expect(server.sim.world.players[1]?.squads.map((stock) => stock.unitType)).toEqual(
      expect.arrayContaining(['kindling', 'glintshot']),
    );
    expect(a.session.record).toEqual(b.session.record);
    expect(a.session.record).toHaveLength(3);
  });

  it('tracks adaptiveLeadTicks from welcome and tick updates and adjusts jitter buffer depth', () => {
    const { link } = deadLink();
    const leadChanges: number[] = [];
    const session = new LiveSession(
      {
        link,
        welcome: { ...welcomeFor(0), adaptiveLeadTicks: 3 },
      },
      {
        beforeStep: () => undefined,
        onEvent: () => undefined,
        onLink: () => undefined,
        onAdaptiveLeadChange: (lead) => leadChanges.push(lead),
      },
    );
    expect(session.adaptiveLeadTicks).toBe(3);

    // Server elevates adaptiveLeadTicks to 4 on tick 1.
    link.onMessage({ type: 'tick', tick: 1, commands: [], checksum: null, adaptiveLeadTicks: 4 });
    expect(session.adaptiveLeadTicks).toBe(4);
    expect(leadChanges).toEqual([4]);

    // With adaptiveLeadTicks=4, up to 4 buffered ticks stay smooth without hurrying.
    link.onMessage(emptyTick(2));
    link.onMessage(emptyTick(3));
    link.onMessage(emptyTick(4));
    expect(session.advance(0)).toBe(0);
    expect(session.sim.world.tick).toBe(0);
    // A 5th tick exceeds adaptiveLeadTicks=4 so it steps once immediately.
    link.onMessage(emptyTick(5));
    session.advance(0);
    expect(session.sim.world.tick).toBe(1);

    // Out-of-bounds server values are clamped safely to 2..4.
    link.onMessage({ type: 'tick', tick: 6, commands: [], checksum: null, adaptiveLeadTicks: 99 });
    expect(session.adaptiveLeadTicks).toBe(4);
    link.onMessage({ type: 'tick', tick: 7, commands: [], checksum: null, adaptiveLeadTicks: 1 });
    expect(session.adaptiveLeadTicks).toBe(2);
    expect(leadChanges).toEqual([4, 2]);
  });

  it('emits optimistic local ghost hooks for instant landing/ward feedback and confirms or clears them', () => {
    const { link } = deadLink();
    const listenerGhosts: OptimisticGhost[] = [];
    const confirmed: { seq: number; tick: number }[] = [];
    const expired: number[] = [];
    const hookGhosts: OptimisticGhost[] = [];

    const session = new LiveSession(
      {
        link,
        welcome: { ...welcomeFor(0), adaptiveLeadTicks: 3 },
      },
      {
        beforeStep: () => undefined,
        onEvent: () => undefined,
        onLink: () => undefined,
        onOptimisticGhost: (ghost) => listenerGhosts.push(ghost),
        onGhostConfirmed: (seq, tick) => confirmed.push({ seq, tick }),
        onGhostExpired: (seq) => expired.push(seq),
      },
    );
    session.setGhostHooks({ onGhost: (ghost) => hookGhosts.push(ghost) });

    const landCmd = {
      type: 'landSquad',
      unitType: 'kindling',
      at: { x: fixedFromMilli(22_000), y: fixedFromMilli(41_000) },
      firstTarget: null,
    } as const;
    const wardCmd = {
      type: 'useWardenPower',
      power: 'ward',
      island: 0,
      at: null,
      structure: 1,
    } as const;

    const seq1 = session.send(landCmd);
    const seq2 = session.send(wardCmd);
    expect(listenerGhosts).toEqual([
      { seq: seq1, player: 0, kind: 'landSquad', command: landCmd, leadTicks: 3 },
      { seq: seq2, player: 0, kind: 'ward', command: wardCmd, leadTicks: 3 },
    ]);
    expect(hookGhosts).toEqual(listenerGhosts);
    expect(session.pendingGhosts).toHaveLength(2);

    // Server confirms seq1 on tick 1.
    link.onMessage({
      type: 'tick',
      tick: 1,
      commands: [{ player: 0, seq: seq1, command: landCmd }],
      checksum: null,
    });
    session.settle();
    expect(confirmed).toEqual([{ seq: seq1, tick: 1 }]);
    expect(session.pendingGhosts.map((g) => g.seq)).toEqual([seq2]);

    // Closing the session clears remaining pending ghosts cleanly.
    session.leave();
    expect(session.pendingGhosts).toEqual([]);
    expect(expired).toEqual([seq2]);
  });

  it('blocks outgoing commands and team comms when connected as a spectator', () => {
    const { link, sent } = deadLink();
    const ghosts: OptimisticGhost[] = [];
    const session = new LiveSession(
      {
        link,
        welcome: { ...welcomeFor(0), spectating: true },
      },
      {
        beforeStep: () => undefined,
        onEvent: () => undefined,
        onLink: () => undefined,
        onOptimisticGhost: (ghost) => ghosts.push(ghost),
      },
    );
    expect(session.spectating).toBe(true);
    session.send({ type: 'retreat' });
    session.sendTeamPing('attack', 0, null);
    session.sendTeamChat('Hello');
    expect(sent).toEqual([]);
    expect(ghosts).toEqual([]);
  });
});
