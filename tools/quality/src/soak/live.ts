/**
 * The soak of a live match.
 *
 * The determinism soak plays raids on one simulation. A live match has one
 * simulation on the match server and one in every browser, and they must stay
 * the same while players send commands, lose their connection, come back and
 * send nonsense. This soak plays such matches with no sockets and no clock:
 * the server's own `MatchHost`, and a `ScriptedPlayer` for every seat, which
 * keeps its own copy of the match the way a browser does.
 *
 * In every match it checks that:
 *
 * - nothing stops with an error, on the server or in a player;
 * - every connected player is on the server's tick, with the server's checksum;
 * - a player who never lied about a checksum is never told it fell out of step;
 * - a player who did lie is found out within a few seconds, is sent the match
 *   again and is in step from then on;
 * - a player who lost the connection and came back is in step again;
 * - the server never gives a match up.
 *
 * Everything in it comes from the soak's own dice, the match code and the
 * seat tokens too, so a seed plays the same match on every machine.
 */
import { MAX_PLAYERS, TICK_MS, type OnlineMode } from '@shattersky/protocol';
import { MatchHost, ScriptedPlayer } from '@shattersky/server';
import { createCommandSource, type CommandSourceOptions, type Weights } from './commands.ts';
import { createDice, fold, type Dice } from './dice.ts';

export interface LiveSoakOptions {
  /** The first seed. Each match uses the next one. */
  readonly firstSeed: number;
  /** How many matches to play. */
  readonly matches: number;
  /** How many ticks of each match to play. 2400 by default: two minutes. */
  readonly ticks?: number;
}

export interface LiveSoakFailure {
  /** Play this seed alone to see it again. */
  readonly seed: number;
  readonly mode: OnlineMode;
  readonly tick: number;
  readonly what: string;
}

export interface LiveSoakReport {
  readonly matches: number;
  /** Ticks the server played, over every match. */
  readonly ticks: number;
  /** Commands the players sent, the damaged ones too. */
  readonly sent: number;
  /** Commands the server put into a tick and sent to everyone. */
  readonly ran: number;
  /** How often a player lost the connection, or was cut off by the server. */
  readonly drops: number;
  /** How often a player took their seat back and got the match as it stood. */
  readonly comebacks: number;
  /** How often a match stood still because nobody was connected. */
  readonly waits: number;
  /** How often a player sent a wrong checksum and was sent the match again. */
  readonly lies: number;
  /** Structures built after the start, squads trained and raids started: what the matches held. */
  readonly built: number;
  readonly trained: number;
  readonly raids: number;
  /** How often the server ended a connection, by the reason it gave. */
  readonly closed: Readonly<Record<string, number>>;
  /** What the server refused, by reason. */
  readonly refused: Readonly<Record<string, number>>;
  /** How many matches of each mode were played. */
  readonly modes: Readonly<Record<string, number>>;
  /** One number for the whole run. The same options give the same one on any machine. */
  readonly digest: number;
  readonly failureCount: number;
  /** The first few failures, each with the seed that brings it back. */
  readonly failures: readonly LiveSoakFailure[];
}

/**
 * A player who sends wrong checksums is found out at the latest this many
 * ticks later. The server compares once a second, and a player who has just
 * been sent the match is not compared until the second after.
 */
const FOUND_OUT_WITHIN = 100;

/** How many failures the report lists in full. */
const FAILURES_KEPT = 10;

/**
 * Players of a live match send fewer damaged commands than the raids of the
 * determinism soak do. The server closes a connection that keeps sending
 * what it cannot read, and a match where everyone is closed all the time
 * reaches little else.
 */
const LIVE_SOURCE: CommandSourceOptions = {
  busyPermille: 350,
  burstPermille: 20,
  hostilePermille: 60,
};

/**
 * A live match starts every Warden with a bare stronghold and no army, so the
 * commands lean to what gets a match going: building, training and raiding.
 * With the usual weights most commands land squads nobody has.
 */
const LIVE_LEAN: Partial<Weights> = { placeStructure: 80, trainSquad: 120, startRaid: 60 };

/** The letters the server's own match codes are made of. */
const CODE_LETTERS = 'BCDFGHJKMNPQRSTVWXZ';

interface Counts {
  ticks: number;
  sent: number;
  ran: number;
  drops: number;
  comebacks: number;
  waits: number;
  lies: number;
  built: number;
  trained: number;
  raids: number;
  closed: Map<string, number>;
  refused: Map<string, number>;
  modes: Map<string, number>;
}

function count(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function sorted(map: Map<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of [...map.keys()].sort()) out[key] = map.get(key) ?? 0;
  return out;
}

/** One seat of the match, and what the soak knows about its player. */
interface Guest {
  readonly player: ScriptedPlayer;
  /** The tick of the soak's loop on which a player who is away comes back. Null while connected. */
  backAt: number | null;
  /** True once this player has sent a wrong checksum: from then on a desync is no surprise. */
  lied: boolean;
  /** The server's tick when this player began to lie. Null while it tells the truth. */
  lyingSince: number | null;
  /** How many desyncs the soak has seen this player get. */
  desyncsSeen: number;
  /** How many refusals of this player are counted already. */
  errorsSeen: number;
}

/**
 * The mode of a match and how many seats it has. The modes take turns by
 * seed, so any three matches in a row hold all three.
 */
function shapeOf(seed: number, dice: Dice): { mode: OnlineMode; seats: number; present: number } {
  const turn = seed % 3;
  if (turn === 0) return { mode: 'duel', seats: 2, present: 2 };
  if (turn === 1) return { mode: 'teams', seats: MAX_PLAYERS, present: MAX_PLAYERS };
  // A free-for-all is played by those who came, if two did.
  const seats = dice.between(2, MAX_PLAYERS);
  return { mode: 'freeForAll', seats, present: dice.between(2, seats) };
}

/** Plays one live match. Returns the server's last checksum, or 0 when the match never began. */
function playMatch(
  seed: number,
  ticks: number,
  counts: Counts,
  fail: (failure: LiveSoakFailure) => void,
): number {
  const dice = createDice(seed);
  const { mode, seats, present } = shapeOf(seed, dice);
  count(counts.modes, mode);

  let now = 0;
  let step = 0;
  let failed = false;
  const report = (what: string): void => {
    failed = true;
    fail({ seed, mode, tick: step, what });
  };

  let tokens = 0;
  const host = new MatchHost({
    random: {
      code: () => Array.from({ length: 5 }, () => dice.pick([...CODE_LETTERS])).join(''),
      token: () => `soak-${seed}-${(tokens += 1)}-${dice.u32()}`,
      seed: () => seed,
    },
    log: (event, details) => {
      if (event === 'simulationFailed') {
        report(`the server gave the match up: ${String(details.error)}`);
      }
    },
  });
  const clock = (): number => now;

  const guests: Guest[] = [];
  const seat = (): Guest => {
    const guest: Guest = {
      player: ScriptedPlayer.at(host, clock),
      backAt: null,
      lied: false,
      lyingSince: null,
      desyncsSeen: 0,
      errorsSeen: 0,
    };
    guests.push(guest);
    return guest;
  };

  // The lobby: one player opens the match, the others join with its code.
  const first = seat().player;
  first.create('Soak 1', mode, seats, dice.chance(500) ? 'quick' : 'standard');
  const code = first.lobby?.code;
  if (code === undefined) {
    report('the server opened no match');
    return 0;
  }
  for (let i = 1; i < present; i++) seat().player.join(`Soak ${i + 1}`, code);
  first.start();
  const room = host.room(code);
  if (room?.state !== 'running') {
    report(`the match did not start: ${first.errors.join(', ')}`);
    return 0;
  }
  for (const [i, guest] of guests.entries()) {
    if (guest.player.sim === null) report(`player ${i + 1} was not sent the match`);
  }

  const source = createCommandSource(dice, LIVE_LEAN, LIVE_SOURCE);
  const structuresAtStart = room.world?.structures.length ?? 0;
  /** Squads a Warden has ready, over every seat: it rises by one when a squad is trained. */
  const squadsReady = (): number => {
    let ready = 0;
    for (const warden of room.world?.players ?? []) {
      for (const stock of warden.squads) ready += stock.count;
    }
    return ready;
  };
  let squadsBefore = squadsReady();

  /** Takes the seat back on a new connection. */
  const comeBack = (guest: Guest): void => {
    const token = guest.player.token;
    guest.backAt = null;
    if (token === null) return;
    guest.player.connect(host, clock);
    guest.player.comeBack(code, token);
    counts.comebacks += 1;
  };

  try {
    for (step = 1; step <= ticks && !failed && room.state === 'running'; step++) {
      // Players come and go.
      for (const guest of guests) {
        if (guest.backAt !== null) {
          if (step >= guest.backAt) comeBack(guest);
        } else if (guest.player.closedBecause !== null) {
          // The server ended the connection. The player opens the game again
          // in a while, and that one tells the truth.
          count(counts.closed, guest.player.closedBecause);
          counts.drops += 1;
          guest.player.lying = false;
          guest.lyingSince = null;
          guest.backAt = step + dice.between(1, 60);
        } else if (dice.chance(2)) {
          guest.player.disconnect();
          counts.drops += 1;
          guest.player.lying = false;
          guest.lyingSince = null;
          guest.backAt = step + dice.between(1, 80);
        } else if (!guest.player.lying && dice.chance(1)) {
          // Until it is found out, this player's checksums are wrong.
          guest.player.lying = true;
          guest.lied = true;
          guest.lyingSince = room.tickNumber;
        }
      }

      // Commands, made up from the match as the server has it. Each is sent
      // by the player in the seat it was made up for, if that one is connected.
      const world = room.world;
      if (world !== null) {
        for (const made of source.next(world)) {
          const index = Math.max(0, Math.min(made.player, guests.length - 1));
          const guest = guests.find((each) => each.player.seat === index);
          if (guest?.backAt !== null) continue;
          guest.player.command(made.command);
          counts.sent += 1;
        }
      }

      // Time moves on: mostly one tick, now and then none, a few at once, or
      // so many that the server lets the match run late.
      const roll = dice.below(100);
      now += roll < 4 ? 0 : roll < 8 ? TICK_MS * dice.between(2, 6) : roll < 9 ? 1500 : TICK_MS;
      const before = room.tickNumber;
      const connected = room.connected;
      host.advance(now);
      counts.ticks += room.tickNumber - before;
      if (connected === 0) counts.waits += 1;
      const squadsNow = squadsReady();
      if (squadsNow > squadsBefore) counts.trained += squadsNow - squadsBefore;
      squadsBefore = squadsNow;

      for (const [i, guest] of guests.entries()) {
        const { player } = guest;
        for (const reason of player.errors.slice(guest.errorsSeen)) count(counts.refused, reason);
        guest.errorsSeen = player.errors.length;

        if (player.desyncs > guest.desyncsSeen) {
          guest.desyncsSeen = player.desyncs;
          if (!guest.lied) {
            report(`player ${i + 1}, who sent no wrong checksum, was told it fell out of step`);
          }
          // Found out and put right: it tells the truth again.
          if (player.lying) counts.lies += 1;
          player.lying = false;
          guest.lyingSince = null;
        }
        if (guest.lyingSince !== null && room.tickNumber - guest.lyingSince > FOUND_OUT_WITHIN) {
          report(`player ${i + 1} has sent wrong checksums for seconds and was not found out`);
        }

        if (guest.backAt !== null || player.closedBecause !== null) continue;
        if (player.sim === null) {
          report(`player ${i + 1} is connected and has no match`);
        } else if (player.tick !== room.tickNumber) {
          report(`player ${i + 1} is at tick ${player.tick}, the server at ${room.tickNumber}`);
        }
      }

      // The whole state, once a second and at the end. It costs too much for every tick.
      if (step % 20 === 0 || step === ticks || room.state !== 'running') {
        const servers = room.checksum();
        for (const [i, guest] of guests.entries()) {
          const { player } = guest;
          if (guest.backAt !== null || player.closedBecause !== null || player.sim === null) {
            continue;
          }
          if (player.tick === room.tickNumber && player.sim.checksum() !== servers) {
            report(`player ${i + 1} is at the server's tick with another state`);
          }
        }
      }
    }
  } catch (error) {
    report(`stopped with an error: ${error instanceof Error ? error.message : String(error)}`);
  }

  counts.ran += Math.max(0, ...guests.map((guest) => guest.player.ran.length));
  counts.built += Math.max(0, (room.world?.structures.length ?? 0) - structuresAtStart);
  counts.raids += room.world?.raids.length ?? 0;
  return fold(room.checksum() ?? 0, room.tickNumber);
}

/** Plays live matches, one seed after another, and reports what it found. */
export function runLiveSoak(options: LiveSoakOptions): LiveSoakReport {
  const ticks = options.ticks ?? 2400;
  const counts: Counts = {
    ticks: 0,
    sent: 0,
    ran: 0,
    drops: 0,
    comebacks: 0,
    waits: 0,
    lies: 0,
    built: 0,
    trained: 0,
    raids: 0,
    closed: new Map(),
    refused: new Map(),
    modes: new Map(),
  };
  const failures: LiveSoakFailure[] = [];
  let failureCount = 0;
  let digest = 0;

  for (let i = 0; i < options.matches; i++) {
    const seed = (options.firstSeed + i) >>> 0;
    let broke = false;
    const end = playMatch(seed, ticks, counts, (failure) => {
      // One match is one failure, however many things went wrong in it.
      if (broke) return;
      broke = true;
      failureCount += 1;
      if (failures.length < FAILURES_KEPT) failures.push(failure);
    });
    digest = fold(digest, end);
  }

  return {
    matches: options.matches,
    ticks: counts.ticks,
    sent: counts.sent,
    ran: counts.ran,
    drops: counts.drops,
    comebacks: counts.comebacks,
    waits: counts.waits,
    lies: counts.lies,
    built: counts.built,
    trained: counts.trained,
    raids: counts.raids,
    closed: sorted(counts.closed),
    refused: sorted(counts.refused),
    modes: sorted(counts.modes),
    digest,
    failureCount,
    failures,
  };
}
