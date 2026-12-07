/**
 * The match server's lobby in miniature, in this page, for tests of the
 * "Play online" screens and for trying them with no server (`?server=loopback`).
 * It answers the lobby's messages the way the real server does. Since no
 * second person can reach a server inside one page, a made-up Warden called
 * Brindle fills in: Brindle takes one seat of a match the player makes, and has
 * made every match the player joins. As on the real server, a seat still open
 * when the match starts is played by the server (here it only keeps the seat).
 */
import {
  TICK_MS,
  type ClientMessage,
  type LobbyView,
  type MatchSetup,
  type SeatView,
  type ServerMessage,
} from '@shattersky/protocol';
import type { MatchLink } from './live-session.ts';
import { createLoopback } from './loopback.ts';
import { freeForAllScenario, skirmishScenario, teamScenario } from './scenarios.ts';

/** The code of every match the loopback makes. */
export const LOOPBACK_CODE = 'SKYAB';
/** A code the loopback has no match for. */
export const LOOPBACK_NO_MATCH = 'NOONE';
/** The Warden who takes a seat of the player's match. */
export const LOOPBACK_GUEST = 'Brindle';

export interface LoopbackLobbyOptions {
  /** How long Brindle takes to sit down, or to start a match of their own, in milliseconds. */
  readonly guestAfterMs?: number;
  /** For tests: runs `callback` later. The default is the page's own timer. */
  readonly later?: (callback: () => void, milliseconds: number) => void;
  /** For tests: called with a function that runs one tick of a started match. */
  readonly onStart?: (tick: () => void) => void;
}

function setupFor(view: LobbyView): MatchSetup {
  if (view.mode === 'teams') return teamScenario(1, view.durationMs).setup;
  if (view.mode === 'freeForAll')
    return freeForAllScenario(1, view.seats.length === 3 ? 3 : 4, view.durationMs).setup;
  return skirmishScenario(1, view.durationMs).setup;
}

/** Returns what opens a line to the loopback's lobby. Each line is a lobby of its own. */
export function createLoopbackLobby(options: LoopbackLobbyOptions = {}): () => Promise<MatchLink> {
  const wait = options.guestAfterMs ?? 600;
  const later =
    options.later ?? ((callback, milliseconds) => void window.setTimeout(callback, milliseconds));

  return () => {
    let open = true;
    let view: LobbyView | null = null;
    let seat = 0;
    /** Once the match runs, what the player sends goes to it. */
    let toMatch: ((message: ClientMessage) => void) | null = null;
    let tickTimer: number | null = null;

    const cleanup = (): void => {
      open = false;
      if (tickTimer !== null) {
        window.clearInterval(tickTimer);
        tickTimer = null;
      }
    };

    const say = (message: ServerMessage): void => {
      if (open) link.onMessage(message);
    };
    const show = (next: LobbyView): void => {
      view = next;
      say({ type: 'lobby', lobby: next });
    };
    const seatsOf = (count: number, teams: boolean): SeatView[] =>
      Array.from({ length: count }, (_, i) => ({
        seat: i,
        team: teams ? (i < 2 ? 0 : 1) : i,
        kind: 'open' as const,
        name: null,
        connected: false,
      }));
    const sit = (seats: readonly SeatView[], at: number, name: string): SeatView[] =>
      seats.map((entry) =>
        entry.seat === at ? { ...entry, kind: 'human' as const, name, connected: true } : entry,
      );

    const start = (): void => {
      if (!open || view === null || view.started) return;
      const setup = setupFor(view);
      const server = createLoopback(setup);
      const joined = server.join(seat);
      joined.link.onMessage = (message) => say(message);
      toMatch = (message) => {
        if (message.type === 'command') joined.link.send(message);
      };
      view = { ...view, started: true, seats: toBots(view.seats) };
      say({ type: 'lobby', lobby: view });
      say(joined.welcome);
      if (options.onStart !== undefined) options.onStart(() => server.tick());
      else tickTimer = window.setInterval(() => server.tick(), TICK_MS);
    };

    /**
     * Brindle takes the first open seat, a moment after the match is made. The
     * other seats stay open for the player to move to, and the server plays
     * them once the match starts.
     */
    const fill = (): void => {
      later(() => {
        if (!open || view === null || view.started) return;
        const empty = view.seats.find((entry) => entry.kind === 'open');
        if (empty === undefined) return;
        show({ ...view, seats: sit(view.seats, empty.seat, LOOPBACK_GUEST) });
      }, wait);
    };
    /** The seats still open when the match starts, as the server's own players. */
    const toBots = (seats: readonly SeatView[]): SeatView[] =>
      seats.map((entry) =>
        entry.kind === 'open'
          ? { ...entry, kind: 'bot' as const, name: `Rival ${entry.seat + 1}`, connected: true }
          : entry,
      );

    const link: MatchLink = {
      send: (message) => {
        if (!open) return;
        if (toMatch !== null) {
          toMatch(message);
          return;
        }
        const sitWithToken = (
          seats: readonly SeatView[],
          at: number,
          name: string,
          idToken?: string,
        ): SeatView[] =>
          seats.map((entry) =>
            entry.seat === at
              ? {
                  ...entry,
                  kind: 'human' as const,
                  name,
                  connected: true,
                  ...(idToken === undefined ? {} : { verified: true }),
                }
              : entry,
          );

        switch (message.type) {
          case 'createMatch': {
            seat = 0;
            const seats = sitWithToken(
              seatsOf(message.seats, message.mode === 'teams'),
              0,
              message.name,
              message.idToken,
            );
            view = {
              code: LOOPBACK_CODE,
              mode: message.mode,
              length: message.length,
              ...(message.durationMs === undefined ? {} : { durationMs: message.durationMs }),
              host: 0,
              started: false,
              seats,
            };
            say({ type: 'seated', player: 0, token: 'loopback', lobby: view });
            fill();
            break;
          }
          case 'findMatch': {
            seat = 0;
            const seats = sitWithToken(
              seatsOf(message.seats, message.mode === 'teams'),
              0,
              message.name,
              message.idToken,
            );
            view = {
              code: LOOPBACK_CODE,
              mode: message.mode,
              length: message.length,
              ...(message.durationMs === undefined ? {} : { durationMs: message.durationMs }),
              quickMatch: true,
              host: 0,
              started: false,
              seats,
            };
            say({ type: 'seated', player: 0, token: 'loopback', lobby: view });
            fill();
            later(start, wait * 2);
            break;
          }
          case 'joinMatch': {
            if (message.code === LOOPBACK_NO_MATCH) {
              say({ type: 'error', reason: 'noSuchMatch' });
              break;
            }
            // Brindle made this match, and starts it a moment after the player sits down.
            seat = 1;
            const seats = sitWithToken(
              sit(seatsOf(2, false), 0, LOOPBACK_GUEST),
              1,
              message.name,
              message.idToken,
            );
            view = {
              code: message.code,
              mode: 'duel',
              length: 'quick',
              host: 0,
              started: false,
              seats,
            };
            say({ type: 'seated', player: 1, token: 'loopback', lobby: view });
            later(start, wait * 2);
            break;
          }
          case 'takeSeat': {
            if (view === null) break;
            const wanted = view.seats.find((entry) => entry.seat === message.seat);
            const mine = view.seats.find((entry) => entry.seat === seat);
            if (wanted?.kind !== 'open' || mine === undefined) {
              say({ type: 'error', reason: 'seatTaken' });
              break;
            }
            const from = seat;
            seat = wanted.seat;
            view = {
              ...view,
              // Whoever made the match still starts it, from wherever they sit.
              host: view.host === from ? seat : view.host,
              seats: view.seats.map((entry) =>
                entry.seat === seat
                  ? { ...mine, seat, team: entry.team }
                  : entry.seat === from
                    ? { ...wanted, seat: from, team: entry.team }
                    : entry,
              ),
            };
            say({ type: 'seated', player: seat, token: 'loopback', lobby: view });
            break;
          }
          // A stand-in match lives as long as its line: there is none to come back to.
          case 'hello':
            say({ type: 'error', reason: 'noSuchMatch' });
            break;
          case 'startMatch':
            if (view === null) break;
            if (view.host !== seat) say({ type: 'error', reason: 'notHost' });
            else start();
            break;
          case 'leave':
            cleanup();
            break;
          default:
            break;
        }
      },
      onMessage: () => undefined,
      onClose: () => undefined,
      close: () => {
        cleanup();
      },
    };
    return Promise.resolve(link);
  };
}
