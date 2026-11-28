# Shattersky

An original, browser-based, live base-building and raiding game for 1 to 4 players.
Each Warden builds an island stronghold in full 3D and raids the others in real time.
Shattersky is the working title.

This file holds the conventions every thread follows. Read it before you change
anything.

## Start here

- **The design is the spec.** It is in [docs/design/](docs/design/README.md): overview,
  genre research, game design, technical plan and build plan. The design document it
  was copied from is the source of truth:
  https://claude.ai/artifact/ACHdD4bPvw56F8MPVwMTbY
- **The three shared interfaces** are explained in
  [docs/interfaces.md](docs/interfaces.md). They are how threads work in parallel
  without colliding.
- **The owner is Austin.** He is not technical. Explain choices in plain words, and
  give exact click-by-click steps whenever he has to do something himself. He wants a
  fully finished game with top-tier stylised graphics. Design decisions are his.

## Originality

Everything is our own: names, characters, art, music, maps and look. Nothing comes
from Clash of Clans or from any other existing game or film, and nothing from Marvel.
The genre's mechanics are the only thing we share with other games.

## The stack

- TypeScript everywhere, in strict mode.
- three.js r187 (pinned), with its WebGPU renderer and TSL node shaders, and the
  automatic WebGL 2 fallback. Import from `three/webgpu` and `three/tsl`.
- A deterministic simulation at 20 ticks a second in fixed-point maths, shared by the
  browser and the server.
- Command lockstep over WebSocket with an authoritative Node.js server.
- Rapier (WASM) for visual physics only, in the client. It never affects the game.
- A Preact HTML interface over the 3D canvas. Web Audio. glTF with Meshopt and KTX2.
- Vite, pnpm workspaces, Vitest, Playwright, ESLint and Prettier.

## Layout

| Folder              | Contents                                                             |
| ------------------- | -------------------------------------------------------------------- |
| `packages/sim`      | The deterministic simulation. No graphics and no networking.         |
| `packages/data`     | Every unit, building and power as data, with validation.             |
| `packages/protocol` | Commands, readable state, events and network messages.               |
| `apps/client`       | Renderer, interface, audio and input.                                |
| `apps/server`       | Lobby, match rooms, accounts and database. Built at milestone 3.     |
| `tools/assets`      | Blender scripts and the export pipeline.                             |
| `tools/balance`     | The headless raid runner, the bots and the balance runs.             |
| `tools/quality`     | The soak, the release checks and the browser checks.                 |
| `docs/`             | The design, the interfaces and the licence log.                      |
| `firestore.rules`   | Who may read and write what in the database. See `docs/accounts.md`. |

`packages/sim` depends on `data` and `protocol` only. Nothing in `packages/` may
depend on `apps/` or on three.js, the browser or Node.

## Commands

Use Node 22 and pnpm 10. Run everything from the repository root.

| Command          | What it does                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `pnpm install`   | Installs everything                                                                           |
| `pnpm dev`       | Runs the client at http://localhost:5173 and reloads as you edit                              |
| `pnpm check`     | Type check, lint, format check and unit tests. Run it before you push                         |
| `pnpm test`      | Unit tests only. `pnpm exec vitest run packages/sim` runs one package                         |
| `pnpm build`     | Builds the client into `apps/client/dist`                                                     |
| `pnpm test:e2e`  | Browser tests against the built client. Run `pnpm build` first                                |
| `pnpm balance`   | Plays hundreds of raids between bots and prints who wins too often                            |
| `pnpm raid`      | Runs a raid with no graphics and prints what happened. `pnpm raid 42` picks the seed          |
| `pnpm soak`      | Plays hundreds of raids with random and hostile commands, to prove determinism                |
| `pnpm format`    | Formats every file                                                                            |
| `pnpm portraits` | Draws the troops' pictures for their cards again, from the models. Commit what it writes      |
| `pnpm rules`     | Tests the database's security rules and the sign-in code on the Firebase emulator. Needs Java |

## Determinism

The same setup and the same commands must give the same state on every machine,
exactly. Multiplayer, replays and balance testing all rest on it. Inside
`packages/sim`, and in anything it calls:

- **Whole numbers only.** Positions and distances are `Fixed` (1/65536ths of a tile).
  Do the maths with `fx` from `packages/sim/src/fx.ts`. No fractions ever reach the
  state.
- **No machine-dependent maths.** Never call `Math.sin`, `Math.cos`, `Math.atan2`,
  `Math.pow`, `Math.exp`, `Math.log` or their relatives. Their last digits differ
  between machines. Use `fx.sin`, `fx.cos`, `fx.atan2` and `fx.sqrt`.
- **No outside randomness.** Never call `Math.random`. Take random numbers from the
  seeded generator in the state (`rng.ts`).
- **No clock.** Never read `Date` or `performance`. Count ticks.
- **Fixed order.** Keep lists in rising id order and walk them in order. Do not rely
  on the order of object keys, a `Map` or a `Set` to decide an outcome.
- **Plain data.** The state is numbers, strings, booleans, `null`, lists and plain
  objects. A missing value is `null`, never `undefined`.
- **Trust nothing in a command.** Check every value a player sent before using it.

ESLint blocks most of these, the checksum refuses fractions and `undefined`, and
`packages/sim/src/determinism.test.ts` pins a checksum that the build server checks on
a different machine. If that test fails and you did not mean to change the rules or
the data, do not update the number: find the cause.

If you do mean to change behaviour, update `DEMO_REFERENCE.checksum` in
`packages/sim/src/demo.ts` in the same pull request, and say so in its description.

The trig tables in `packages/sim/src/trig-tables.ts` are committed on purpose. Do not
regenerate them.

## The three interfaces

1. Commands and readable state: `packages/protocol/src/commands.ts` and `state.ts`.
2. The game data format: `packages/data/src/format.ts`.
3. Events: `packages/protocol/src/events.ts`.

They change only by announcement. Adding to them is safe. Changing or removing
something that exists breaks other threads. Before you do either, follow "Changing an
interface" in [docs/interfaces.md](docs/interfaces.md) and tell the coordinator.

New units, buildings and powers are data entries in `packages/data/src/content/`,
with at most one new behaviour rule in the simulation. Game data holds whole numbers
only: distances in thousandths of a tile (`Milli`), durations in milliseconds that
are multiples of 50 (`Ms`), shares in thousandths (`Permille`).

## Code conventions

- **Relative imports end in `.ts` or `.tsx`**: `import { mul } from './fx.ts'`. The
  packages are used straight from their source, with no build step in between.
- **Import from a package by its name** (`@shattersky/protocol`), never by a path into
  another package's folder.
- **Only erasable TypeScript.** No enums, no namespaces, no constructor parameter
  properties. Use unions of strings and `as const` lists instead.
- **TypeScript stays on 6.0.x** until typescript-eslint supports a newer version.
- **three.js stays pinned** to one exact version. Upgrade it deliberately, between
  milestones, in a pull request of its own.
- Tests sit next to the code as `*.test.ts`. Browser tests are in `apps/client/e2e`.
- The browser checks rely on a few things the page must keep, such as its test ids
  and `?seed=N`. They are listed in [docs/testing.md](docs/testing.md). If you change
  one, change the checks in the same pull request.
- Write comments and documents in plain words. Say what something is for.
- British spelling in names the design uses: `licences`, `centre`, `colour`. The
  design's own word `defense` keeps its spelling.

## Hosting

- The game files are on GitHub Pages:
  https://modified-code-sai.github.io/Shattersky/
- Every merge to `main` publishes the client there, so playtesting means opening a
  link. Solo play against bots must run entirely in the browser, with no server.
- Live matches will run on Google Cloud Run. Sign-in will use Firebase
  Authentication, and saved data Cloud Firestore. Austin creates the Firebase project
  at milestone 3, with guidance.
- The client is built with relative paths, so it works from any folder.

## Assets and licences

- No paid tools. Art comes from the pipeline on Austin's PC. Audio comes from free
  sources only, or is recorded by Austin.
- **Every asset goes in [docs/licences.md](docs/licences.md)**, in the same pull
  request that adds it. `pnpm release:check` fails the build if one is missing. Write
  the files a row covers inside backticks, so the check can read them.
- Web-ready models go in `apps/client/public/models/`, with a `manifest.json` that
  ties them to the ids in the game data. The scripts that build them go in
  `tools/assets/`. See [tools/assets/README.md](tools/assets/README.md). Do not use
  Git LFS: GitHub Pages cannot serve it.
- This repository is public. Keep personal details out of it: no email addresses, no
  machine names, no account details. Notes about Austin's PC and its art pipeline
  live in the project's memory and in the pipeline's own folder, not here.

## Working in the repository

- Work on a branch, one per thread. Open a draft pull request. Keep `main` green.
- A pull request merges when its checks pass: type check, lint, format, unit tests,
  headless raid, determinism soak, build, release checks and browser tests. What each
  one proves is in [docs/testing.md](docs/testing.md).
- Never skip or disable a test to get a pull request through.
- The quality gate: milestone 1 ends when Austin approves the look of one finished
  corner of the game. Nothing ships below that bar.
