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
| `server.ts`          | The real thing: WebSockets and the machine's clock, plugged into a host  |
| `main.ts`            | Starts the server. The container runs this                               |
| `scripted-player.ts` | A player with no browser, for tests and scripts                          |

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

## Running it

| Command                                   | What it does                                   |
| ----------------------------------------- | ---------------------------------------------- |
| `pnpm server`                             | Runs the server at `ws://localhost:8080/match` |
| `pnpm exec vitest run apps/server`        | Its tests, on real sockets too                 |
| `pnpm --filter @shattersky/server bundle` | Builds the one file the container runs         |

Open http://localhost:8080/ to see that it is up. To play against it, run the
game with `pnpm dev` and open
`http://localhost:5173/?server=ws://localhost:8080/match`.

Two settings come from the environment. Neither is a secret:

| Name              | What it is                                                            |
| ----------------- | --------------------------------------------------------------------- |
| `PORT`            | The port to listen on. Google Cloud Run sets it. 8080 otherwise       |
| `ALLOWED_ORIGINS` | The sites whose pages may connect, separated by commas. Left out, it  |
|                   | is the game's address on GitHub Pages. A page on localhost always may |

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

## What it does not do yet

- **Matches do not survive a restart.** When a new build is swapped in, matches
  under way carry on on the old machine until their players leave, but a player
  who drops out of one cannot come back to it.
- **No accounts.** A player is the name they typed. A seat is proved by a token
  the server hands out when the player sits down.
- **No bots yet.** `MatchHost` takes a `createBot` for the seats left open. Until
  one is plugged in, a duel needs two people, a team match four, and a
  free-for-all is played by those who came.
- **Everyone holds the whole state.** That is what lockstep means: a browser
  that was changed on purpose could read a rival's hidden traps. See "Open
  points" in [docs/interfaces.md](../../docs/interfaces.md).
