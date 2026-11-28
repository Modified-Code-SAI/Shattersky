# The match server

This is what lets real people play one live match together. A browser opens a
WebSocket to it, makes a match or joins one with a five-letter code, and plays.

## What it does

Shattersky is played by **command lockstep**. Every browser runs the whole
simulation. The server runs it too, and is the authority:

1. A player's click travels to the server as a command.
2. The server decides which tick the command runs on, writes down which seat sent
   it (a browser cannot choose that), and runs it in its own simulation.
3. For every tick, 20 a second, it sends every browser the same list of commands.
   Each browser steps its simulation once with exactly that list.
4. Once a second the server sends its checksum along. A browser answers with its
   own. If they differ, the server sends that browser its whole state, and the
   browser carries on from it.

The messages are in `packages/protocol/src/net.ts`.

## The pieces

| File                 | What it is                                                               |
| -------------------- | ------------------------------------------------------------------------ |
| `room.ts`            | One match: its lobby, its seats and its simulation. No sockets, no clock |
| `host.ts`            | Every room, match codes, and how a new connection finds its room         |
| `parse.ts`           | Reads what a browser sent, and refuses anything that is not a message    |
| `setup.ts`           | The match a live game starts from: the same start for every Warden       |
| `bots.ts`            | The Wardens the server plays in the seats nobody took                    |
| `server.ts`          | The real thing: WebSockets and the machine's clock, plugged into a host  |
| `main.ts`            | Starts the server. The container runs this                               |
| `scripted-player.ts` | A player with no browser, for tests and scripts                          |
| `live-check.ts`      | Plays a short match on a running server, to prove it works               |

`MatchHost` and `ScriptedPlayer` play a whole match with no network at all:

```ts
import { MatchHost, ScriptedPlayer } from '@shattersky/server';

let now = 0;
const host = new MatchHost();
const anna = ScriptedPlayer.at(host, () => now);
const ben = ScriptedPlayer.at(host, () => now);
anna.create('Anna', 'duel', 2);
ben.join('Ben', anna.lobby!.code);
anna.start();
anna.command({ type: 'trainSquad', unitType: 'kindling' });
for (let tick = 0; tick < 200; tick++) host.advance((now += 50));
anna.sim!.checksum() === host.room(anna.lobby!.code)!.checksum(); // true
```

## Seats nobody takes

A seat that is still open when the match starts is played by the server, with
the balance thread's Warden bot (`createWardenBot` in `@shattersky/balance`).
So one person can start a free-for-all against three bots, and two friends can
play a team match with a bot each for a partner, or together against two.
The bot is asked for its commands before every tick, and they run through the
same door as a player's. `MatchHost` only has bots when it is given `createBot`:
without it a duel needs two people, a team match four, and a free-for-all is
played by those who came.

A bot also takes a seat that a person held:

- **A Warden who leaves a match under way** (`leave`) is gone for good. A bot
  plays the seat from then on. The lobby shows the seat as `kind: 'bot'`, still
  under the Warden's name.
- **A Warden whose connection drops** may come back. The lobby keeps showing
  `kind: 'human'` with `connected: false`. After the time the game's rules give
  (`rules.disconnect.botTakeoverMs`, 20 seconds) a stand-in plays the seat: it
  trains, raids and defends, and builds, moves and upgrades nothing. It stops the
  moment the Warden says `hello` again.

## Running it

| Command                                         | What it does                                   |
| ----------------------------------------------- | ---------------------------------------------- |
| `pnpm server`                                   | Runs the server at `ws://localhost:8080/match` |
| `pnpm exec vitest run apps/server`              | Its tests, on real sockets too                 |
| `pnpm --filter @shattersky/server bundle`       | Builds the one file the container runs         |
| `pnpm --filter @shattersky/server older-builds` | Builds the engines of older versions, below    |
| `pnpm server:check`                             | Plays a short match on the live server         |

Open http://localhost:8080/ to see that it is up. To play against it, run the
game with `pnpm dev` and open
`http://localhost:5173/?server=ws://localhost:8080/match`.

Two settings come from the environment. Neither is a secret:

| Name               | What it is                                                            |
| ------------------ | --------------------------------------------------------------------- |
| `PORT`             | The port to listen on. Google Cloud Run sets it. 8080 otherwise       |
| `ALLOWED_ORIGINS`  | The sites whose pages may connect, separated by commas. Left out, it  |
|                    | is the game's address on GitHub Pages. A page on localhost always may |
| `OLDER_BUILDS_DIR` | The folder of older engines. Left out, it is `engines` beside the     |
|                    | server's file. A folder that is not there holds none                  |

## On Google Cloud Run

The `Dockerfile` at the top of the repository builds the server into one file
and runs it on Node. Cloud Run builds it again on every merge to `main` and
swaps the new server in.

The service needs these settings:

- **Allow unauthenticated invocations.** Players are not Google users.
- **At most 1 instance.** A match lives in the memory of one machine, so every
  player of a match must reach the same one.
- **Request timeout 3600 seconds.** A WebSocket is one long request. After an
  hour Cloud Run ends it, and the game comes back with `hello` and a snapshot.
- **Maximum concurrent requests 1000.** Each player is one request.
- **Minimum instances 0.** With nobody playing, nothing runs and nothing is paid.

## Pages a build behind

A page and the server must play the same game data, or their simulations part
ways, so a page that names another `contentVersion` is turned away with
`wrongVersion`. But Google rebuilds the server a few minutes after a change to
`main`, and the game on the play link is published later, after all of main's
checks. For that while, often 15 to 35 minutes, the play link is a build behind.

So the server keeps the match engines of the last five content versions too.
When the container is built, `older-builds.ts` reads main's history, finds the
last commit of each older version, and bundles that commit's own `MatchHost`
(with its bots, if it had them) into `dist/engines/v<version>.mjs`. When a page
connects, its first message names its version, and the server hands it to the
engine of that version, loading the file the first time it is needed. Matches of
every version run on the same clock. `GET /` lists the older versions under
`alsoPlays`.

A version whose engine cannot be built or does not start is left out, and the
build says so. A version from before the match server has none. Nothing here
changes the game or a page: an older page simply finds a server that plays its
game. The engines are built from the names `MatchHost` (`host.ts`) and
`wardenBots` (`bots.ts`), so keep those two names.

## Checking the live server

`pnpm server:check` plays a short match on the live server, the way two players
would: one makes a match, the other joins it by its code, they play, one loses the
line and comes back, and both leave. Then one player starts a match alone and is
given a bot for a rival. Each player runs its own copy of the simulation and
compares it with the server's checksums. It prints what it measured, and ends with
an error if a match could not be played.

`pnpm server:check http://localhost:8080` does the same on a server on this
machine. `--wait 15` waits up to 15 minutes for the server to run this code's
build, and `--tries 2` plays a second time if the first fails.

The workflow `.github/workflows/match-server.yml` runs it on a build server, which
can reach the live server from outside, after every change to `main`. It can also
be started by hand (Actions, "Match server", "Run workflow"). It needs no secret.
A cloud thread cannot run it against the live server itself: its network does not
pass WebSockets.

## What it does not do yet

- **Matches do not survive a restart.** When a new build is swapped in, matches
  under way carry on on the old machine until their players leave, but a player
  who drops out of one cannot come back to it.
- **No accounts.** A player is the name they typed. A seat is proved by a token
  the server hands out when the player sits down.
- **Everyone holds the whole state.** That is what lockstep means: a browser
  that was changed on purpose could read a rival's hidden traps. See "Open
  points" in [docs/interfaces.md](../../docs/interfaces.md).
