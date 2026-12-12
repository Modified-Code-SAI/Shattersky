/**
 * Plays a short match on a running match server, the way two players would,
 * and reports whether it worked.
 *
 * This is the proof that the server people really play on is up, runs the
 * same build as this code, and keeps two players in step over real
 * WebSockets: one player makes a match, the other joins it by its code, they
 * play, one of them loses the line and comes back, and both leave. Then one
 * player starts a match alone, against a bot. Each player runs its own copy
 * of the simulation and compares it with the server's checksums, as the game
 * does.
 *
 * It needs no secret. The server is public, and this only plays on it.
 * `check-live.ts` runs it from the command line.
 */
import { GAME_DATA, type GameData } from '@shattersky/data';
import { PROTOCOL_VERSION, type ServerMessage } from '@shattersky/protocol';
import { WebSocket } from 'ws';
import { ScriptedPlayer } from './scripted-player.ts';
import { DEFAULT_ALLOWED_ORIGINS, MATCH_PATH } from './server.ts';

/** Where the live match server is: the address Google Cloud Run gave the service. */
export const LIVE_MATCH_SERVER = 'https://shattersky-match-1042613800890.us-east1.run.app';

export interface LiveCheckOptions {
  /** The server's address with no path, such as `https://…` or `http://localhost:8080`. */
  address: string;
  /**
   * How long to wait for the server to run this code's versions, in
   * milliseconds. The server is rebuilt after every change to main, which
   * takes a few minutes. 0 asks once.
   */
  waitMs?: number;
  /** How long any one step of the match may take, in milliseconds. */
  stepTimeoutMs?: number;
  /**
   * False leaves out the match against a bot, for a server that was started
   * with no bots. The live server has them.
   */
  bots?: boolean;
  /** The game data this code plays with. The game's own when left out. */
  data?: GameData;
  /** The `Origin` header sent on WebSocket upgrades. Defaults to the published game's origin. */
  origin?: string;
  /** Is given a line for each thing that happens. */
  say?: (line: string) => void;
}

/** What a match server says about itself at `/`. */
export interface ServerStatus {
  name: string;
  protocolVersion: number;
  contentVersion: number;
  /** The older builds the server still plays. Not there on a server from before it kept any. */
  alsoPlays?: number[];
  matches: number;
  players: number;
}

export interface LiveReport {
  ok: boolean;
  /** What went wrong, in plain words. Null when all is well. */
  problem: string | null;
  /** What the server said about itself. Null if it never answered as a match server. */
  status: ServerStatus | null;
  /** The code of the match that was played. */
  code: string | null;
  /** The tick the match reached. */
  ticks: number;
  /** True once a match alone against a bot was played too. */
  playedBot: boolean;
  /** How many of the server's checksums a player's own copy agreed with. */
  checksumsAgreed: number;
  /** How many times a player's own copy differed from the server's. */
  checksumsDiffered: number;
  /** Ticks a second as the first player received them. The game runs at 20. */
  ticksPerSecond: number | null;
  /** The time from a ping to its pong, in milliseconds. */
  roundTripMs: number | null;
}

/** One player and the socket it speaks through. */
interface Line {
  player: ScriptedPlayer;
  ws: WebSocket;
  agreed: number;
  differed: number;
  /** When the first and the latest tick arrived, and how many came in between. */
  firstTickAt: number | null;
  lastTickAt: number | null;
  ticksSeen: number;
  pingSentAt: number | null;
  roundTripMs: number | null;
  /** Something this player could not carry on from. */
  broke: string | null;
}

const STATUS_TIMEOUT_MS = 15_000;
const ASK_AGAIN_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function words(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The address a player's socket opens, from the server's own address. */
export function socketAddress(address: string): string {
  const url = new URL(address);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  url.pathname = MATCH_PATH;
  return url.toString();
}

function isStatus(value: unknown): value is ServerStatus {
  if (typeof value !== 'object' || value === null) return false;
  const status = value as Record<string, unknown>;
  return (
    status.name === 'shattersky-match' &&
    typeof status.protocolVersion === 'number' &&
    typeof status.contentVersion === 'number'
  );
}

/** Asks the server what it is. Returns its answer, or why there was none. */
async function askStatus(address: string): Promise<ServerStatus | string> {
  let response: Response;
  try {
    response = await fetch(new URL('/', address), {
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    });
  } catch (error) {
    return `The server at ${address} did not answer (${words(error)}).`;
  }
  if (!response.ok) {
    return `${address} answered ${response.status}, so no match server is running there.`;
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return isStatus(body) ? body : `${address} answered, but not as a Shattersky match server.`;
}

/** Opens a socket and puts a scripted player on it. */
function dial(url: string, data: GameData, timeoutMs: number, origin?: string): Promise<Line> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, {
      handshakeTimeout: timeoutMs,
      ...(origin !== undefined ? { headers: { origin } } : {}),
    });
    const player = new ScriptedPlayer(data);
    const line: Line = {
      player,
      ws,
      agreed: 0,
      differed: 0,
      firstTickAt: null,
      lastTickAt: null,
      ticksSeen: 0,
      pingSentAt: null,
      roundTripMs: null,
      broke: null,
    };
    player.attach((text) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(text);
    });
    ws.on('message', (frame) => {
      const now = performance.now();
      try {
        const text = Buffer.isBuffer(frame)
          ? frame.toString('utf8')
          : Array.isArray(frame)
            ? Buffer.concat(frame).toString('utf8')
            : Buffer.from(frame).toString('utf8');
        const message = JSON.parse(text) as ServerMessage;
        player.take(message);
        if (message.type === 'tick') {
          line.firstTickAt ??= now;
          line.lastTickAt = now;
          line.ticksSeen += 1;
          if (message.checksum !== null && player.sim !== null) {
            if (player.sim.checksum() === message.checksum) line.agreed += 1;
            else line.differed += 1;
          }
        } else if (message.type === 'pong' && line.pingSentAt !== null) {
          line.roundTripMs = Math.round(now - line.pingSentAt);
          line.pingSentAt = null;
        }
      } catch (error) {
        line.broke ??= words(error);
      }
    });
    ws.on('close', (_code, reason) => {
      player.closedBecause = reason.toString('utf8');
    });
    let opened = false;
    ws.on('error', (error) => {
      if (!opened) {
        reject(new Error(`Could not open ${url} (${words(error)}).`));
      } else {
        line.broke ??= words(error);
      }
    });
    ws.once('open', () => {
      opened = true;
      resolve(line);
    });
  });
}

/**
 * Plays the match. Never throws: whatever goes wrong is in the report.
 */
export async function checkLiveServer(options: LiveCheckOptions): Promise<LiveReport> {
  const data = options.data ?? GAME_DATA;
  const say = options.say ?? (() => undefined);
  const stepTimeoutMs = options.stepTimeoutMs ?? 30_000;
  const report: LiveReport = {
    ok: false,
    problem: null,
    status: null,
    code: null,
    ticks: 0,
    playedBot: false,
    checksumsAgreed: 0,
    checksumsDiffered: 0,
    ticksPerSecond: null,
    roundTripMs: null,
  };
  const lines: Line[] = [];

  /** Waits until something is true. Stops early when a player is in trouble. */
  async function until(what: string, check: () => boolean): Promise<void> {
    const started = performance.now();
    while (!check()) {
      for (const line of lines) {
        if (line.broke !== null)
          throw new Error(`A player could not follow the server: ${line.broke}`);
        const refused = line.player.errors[0];
        if (refused !== undefined) throw new Error(`The server refused a player: ${refused}.`);
      }
      if (performance.now() - started > stepTimeoutMs) {
        throw new Error(`Gave up waiting until ${what}.`);
      }
      await sleep(10);
    }
  }

  const origin = options.origin ?? DEFAULT_ALLOWED_ORIGINS[0];

  async function open(url: string): Promise<Line> {
    const line = await dial(url, data, stepTimeoutMs, origin);
    lines.push(line);
    return line;
  }

  try {
    // 1. Is a match server there, and is it this build?
    const deadline = performance.now() + (options.waitMs ?? 0);
    for (;;) {
      const answer = await askStatus(options.address);
      let problem: string;
      if (typeof answer === 'string') {
        problem = answer;
      } else {
        report.status = answer;
        // The server's own build, or an older one it still keeps, will do.
        const plays = [answer.contentVersion, ...(answer.alsoPlays ?? [])];
        if (answer.protocolVersion === PROTOCOL_VERSION && plays.includes(data.contentVersion)) {
          break;
        }
        problem =
          `The server plays content version ${plays.join(', ')} and protocol ` +
          `${answer.protocolVersion}. This code is content version ${data.contentVersion} and ` +
          `protocol ${PROTOCOL_VERSION}, so the game would be turned away.`;
      }
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new Error(problem);
      const waitNext = Math.min(ASK_AGAIN_MS, remaining);
      say(`${problem} Asking again in ${Math.max(1, Math.round(waitNext / 1000))} seconds.`);
      await sleep(waitNext);
    }
    const older = report.status?.alsoPlays ?? [];
    say(
      `The server is up: content version ${report.status?.contentVersion}` +
        (older.length > 0 ? `, and it still plays ${older.join(', ')}` : '') +
        `. ${report.status?.matches} matches and ${report.status?.players} players are on it.`,
    );

    // 2. Two players find each other by a code.
    const url = socketAddress(options.address);
    const first = await open(url);
    const second = await open(url);
    first.player.create('Live check A', 'duel', 2);
    await until('the first player has a seat', () => first.player.lobby !== null);
    const code = first.player.lobby?.code ?? '';
    report.code = code;
    second.player.join('Live check B', code);
    await until(
      'the second player is in the lobby',
      () => first.player.lobby?.seats[1]?.kind === 'human' && second.player.lobby !== null,
    );
    say(`Match ${code}: both players are in the lobby.`);

    // 3. They play, and a command of one reaches both.
    first.player.start();
    await until('the match begins', () => first.player.sim !== null && second.player.sim !== null);
    first.pingSentAt = performance.now();
    first.player.say({ type: 'ping', sentAt: 0 });
    first.player.command({
      type: 'placeStructure',
      structureType: 'quarry',
      tile: { tx: 25, ty: 24 },
      facing: 0,
    });
    await until(
      'both have played three seconds of the match',
      () => first.player.tick > 60 && second.player.tick > 60,
    );
    if (first.player.ran.length !== 1 || second.player.ran.length !== 1) {
      throw new Error('A command of the first player did not reach both players exactly once.');
    }
    say(`Both players are at tick ${Math.min(first.player.tick, second.player.tick)} or later.`);

    // 4. The second player's line goes dead, and they come back on a new one.
    const token = second.player.token ?? '';
    second.ws.terminate();
    await until('the server notices the dropped line', () => {
      return first.player.lobby?.seats[1]?.connected === false;
    });
    const missed = first.player.tick;
    const again = await open(url);
    again.player.comeBack(code, token);
    await until('the second player is back in step', () => again.player.tick > missed + 40);
    if (again.player.seat !== 1) throw new Error('The player who came back got another seat.');
    await until('checksums have gone round', () => first.agreed >= 4 && again.agreed >= 2);
    say(`The second player dropped at tick ${missed} and is back in step.`);

    report.ticks = Math.max(first.player.tick, again.player.tick);
    first.player.say({ type: 'leave' });
    again.player.say({ type: 'leave' });

    // 5. One player starts a match alone, and the server plays the other seat.
    if (options.bots !== false) {
      const alone = await open(url);
      alone.player.create('Live check C', 'duel', 2);
      await until('the lone player has a seat', () => alone.player.lobby !== null);
      alone.player.start();
      try {
        await until('the match against a bot begins', () => alone.player.sim !== null);
      } catch (error) {
        if (alone.player.errors[0] !== 'needsPlayers') throw error;
        throw new Error('The server has no bots: it would not start a match with one player.', {
          cause: error,
        });
      }
      if (alone.player.lobby?.seats[1]?.kind !== 'bot') {
        throw new Error('The seat nobody took was not given to a bot.');
      }
      await until('two seconds are played against the bot', () => alone.agreed >= 2);
      alone.player.say({ type: 'leave' });
      report.playedBot = true;
      say('A player alone was given a bot for a rival, and they played in step.');
    }

    // 6. What was measured.
    for (const line of lines) {
      report.checksumsAgreed += line.agreed;
      report.checksumsDiffered += line.differed + line.player.desyncs;
    }
    if (first.firstTickAt !== null && first.lastTickAt !== null && first.ticksSeen > 1) {
      const seconds = (first.lastTickAt - first.firstTickAt) / 1000;
      if (seconds > 0) {
        report.ticksPerSecond = Math.round(((first.ticksSeen - 1) / seconds) * 10) / 10;
      }
    }
    report.roundTripMs = first.roundTripMs;
    if (report.checksumsDiffered > 0) {
      throw new Error(
        `A player's copy of the match differed from the server's ${report.checksumsDiffered} times.`,
      );
    }
    report.ok = true;
  } catch (error) {
    report.problem = words(error);
  } finally {
    // Give the goodbyes a moment to leave, then hang up cleanly.
    for (const line of lines) {
      if (line.ws.readyState === WebSocket.OPEN) line.ws.close(1000, 'Live check complete.');
    }
    await sleep(50);
    for (const line of lines) line.ws.terminate();
  }
  return report;
}
