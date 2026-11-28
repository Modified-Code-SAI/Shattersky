/**
 * Whether the match server is there, asked over plain HTTP when the "Play
 * online" window opens.
 *
 * The asking does two things. It tells the player, before they make a match,
 * that the server answers and whether the game on it is the same as theirs.
 * And it wakes a server that went to sleep because nobody played, so that the
 * first match is not the one that waits for it.
 */

/** What is known of the match server. */
export type ServerStatus =
  /** Nobody has asked, or there is nothing to ask: no server, or the stand-in. */
  | { readonly state: 'unknown' }
  | { readonly state: 'asking' }
  /** It answered, with the same game as this page has. */
  | { readonly state: 'up'; readonly matches: number; readonly players: number }
  /** It answered, and plays no version of the game this page has: one of the two is being updated. */
  | { readonly state: 'updating' }
  /** It did not answer. */
  | { readonly state: 'silent' };

/** The versions a server must share with the page for a match between them. */
export interface Versions {
  readonly protocolVersion: number;
  readonly contentVersion: number;
}

/**
 * Where a match server answers plain questions: the address of its line with
 * `https` for `wss` and nothing after the host. Null for an address that is
 * no line, such as the stand-in.
 */
export function statusAddress(server: string | null): string | null {
  if (server === null) return null;
  const found = /^(wss?):\/\/([^/\s]+)/.exec(server);
  if (found === null) return null;
  return `${found[1] === 'wss' ? 'https' : 'http'}://${found[2]}/`;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * Reads the server's answer. Anything that is not its answer counts as silence.
 * The server also plays a few older versions of the game (`alsoPlays`), so a
 * page a build behind it still plays.
 */
export function readStatus(body: unknown, versions: Versions): ServerStatus {
  if (typeof body !== 'object' || body === null) return { state: 'silent' };
  const answer = body as Record<string, unknown>;
  if (typeof answer.protocolVersion !== 'number' || typeof answer.contentVersion !== 'number') {
    return { state: 'silent' };
  }
  const older = Array.isArray(answer.alsoPlays) ? (answer.alsoPlays as unknown[]) : [];
  const plays =
    answer.contentVersion === versions.contentVersion || older.includes(versions.contentVersion);
  if (answer.protocolVersion !== versions.protocolVersion || !plays) {
    return { state: 'updating' };
  }
  return { state: 'up', matches: count(answer.matches), players: count(answer.players) };
}

/** The part of the browser's `fetch` this file needs. Tests pass their own. */
export type Ask = (address: string) => Promise<unknown>;

/** Asks with the browser's own `fetch`, and gives up after a while. */
export const askWithFetch: Ask = async (address) => {
  const response = await fetch(address, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`The match server answered ${response.status}.`);
  return (await response.json()) as unknown;
};

/** Keeps what is known of one match server, and asks again when told to. */
export class ServerWatch {
  readonly #address: string | null;
  readonly #versions: Versions;
  readonly #ask: Ask;
  readonly #changed: () => void;
  #status: ServerStatus = { state: 'unknown' };
  /** Counts the questions, so that an old answer never overwrites a newer one. */
  #asked = 0;

  constructor(server: string | null, versions: Versions, changed: () => void, ask?: Ask) {
    this.#address = statusAddress(server);
    this.#versions = versions;
    this.#changed = changed;
    this.#ask = ask ?? askWithFetch;
  }

  get status(): ServerStatus {
    return this.#status;
  }

  /** Asks the server how it is. Does nothing while an answer is awaited. */
  ask(): void {
    const address = this.#address;
    if (address === null || this.#status.state === 'asking') return;
    const mine = ++this.#asked;
    this.#set({ state: 'asking' });
    this.#ask(address).then(
      (body) => {
        if (mine === this.#asked) this.#set(readStatus(body, this.#versions));
      },
      () => {
        if (mine === this.#asked) this.#set({ state: 'silent' });
      },
    );
  }

  #set(status: ServerStatus): void {
    this.#status = status;
    this.#changed();
  }
}
