# Testing

How Shattersky is tested, what each check proves, and how to run it. The gates
these checks serve are listed in "Testing and quality gates" in
[the technical plan](design/technical-plan.md).

## The checks at a glance

| Check            | Command                          | What it proves                                                                                                                             | When it runs                                                                          |
| ---------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Unit tests       | `pnpm test`                      | The rules, the data, the pinned checksum, and a short soak                                                                                 | Every pull request                                                                    |
| Live match tests | (part of `pnpm test`)            | Several players in one match on the match server stay in step, on real sockets                                                             | Every pull request                                                                    |
| Live server      | `pnpm server:check`              | Two players find each other on the live match server, stay in step, and one comes back after a dropped line. A player alone is given a bot | Every pull request, on the container. On the live server after every change to `main` |
| Headless raid    | `pnpm raid`                      | A raid runs from start to end with no graphics                                                                                             | Every pull request                                                                    |
| Determinism soak | `pnpm soak`                      | Random and hostile commands cannot break or desync the simulation                                                                          | Every pull request, longer nightly                                                    |
| Live match soak  | `pnpm soak:live`                 | Players who drop out, come back, leave and send nonsense stay in step with the match server and its bots                                   | Every pull request                                                                    |
| Server container | (part of CI)                     | The container Cloud Run builds from the `Dockerfile` builds, starts, answers and plays a match                                             | Every pull request                                                                    |
| Release checks   | `pnpm release:check`             | Every asset is in the licence log, no secrets in the files or the build, the build is inside its size                                      | Every pull request                                                                    |
| Browser tests    | `pnpm test:e2e`                  | The built game loads, plays, and works from the folder GitHub Pages gives it                                                               | Every pull request                                                                    |
| Published game   | (part of CI on `main`)           | The play link serves the build just merged, and it works there                                                                             | After every merge to `main`                                                           |
| Engine check     | `pnpm engines`                   | Chrome, Firefox and Safari's engines play every raid exactly as Node does                                                                  | Nightly                                                                               |
| Other browsers   | `E2E_BROWSERS=all pnpm test:e2e` | The game itself runs in Firefox and in Safari's engine, on Linux and on macOS                                                              | Nightly                                                                               |
| WebGPU           | `E2E_GPU=1 pnpm test:e2e`        | The WebGPU renderer runs on a real graphics card                                                                                           | Nightly, on a macOS build server                                                      |
| Performance      | `pnpm perf`                      | Draw calls, triangles and frame time against the design's budgets                                                                          | Nightly, and on the owner's PC                                                        |
| Visual review    | `pnpm visual`                    | The game still looks like the approved reference pictures                                                                                  | On the owner's PC, at each look gate                                                  |
| Release          | (the Release workflow)           | Everything above, then a frozen copy of the game. See [release.md](release.md)                                                             | Each milestone                                                                        |

`pnpm check` runs the type check, the lint, the format check and the unit tests.
Run it before you push. Run `pnpm build` before any command that opens a browser:
they test the built game, the same files that go to GitHub Pages.

The tools live in `tools/quality`. The browser tests that run on every pull request
live with the client, in `apps/client/e2e`.

## What the checks need from the game

The browser checks stay out of the game's code. They rely on a few things the page
must keep, however the renderer and the interface are rebuilt. **If you change one
of these, change the checks in the same pull request.**

| The page must keep                                                                                                                                                                     | Used by             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `?seed=N` in the address chooses the raid                                                                                                                                              | Every browser check |
| `?webgl` forces the WebGL 2 fallback                                                                                                                                                   | Browser tests       |
| An element with `data-testid="backend"` reading `WebGPU` or `WebGL 2` once the 3D view has started                                                                                     | Smoke, performance  |
| An element with `data-testid="selfcheck"` reading `passed` once the reference raid has matched its checksum                                                                            | Smoke               |
| An element with `data-testid="tick"` showing the simulation's tick                                                                                                                     | Smoke               |
| A `<canvas id="scene">` that fills the window                                                                                                                                          | Smoke               |
| A frame loop driven by the browser's frame timer (`requestAnimationFrame`, which is what `renderer.setAnimationLoop` uses)                                                             | Performance, visual |
| The picture quality saved as `quality` (`ultra`, `high`, `medium` or `low`) under `shattersky.settings.v1` in the browser's storage is the one the game draws at, from the first frame | Performance, visual |
| What is drawn depends only on the seed and on the time the frame loop is given. No `Math.random`, `Date.now` or `performance.now` in what the renderer shows.                          | Visual              |
| Every address the page loads from is relative (`./models/...`), never from the top of the site (`/models/...`)                                                                         | Smoke               |

The two rows before the last are what make the visual check possible. Left on
`auto`, the game follows the machine's speed and changes its quality as it goes, so
the checks always name a preset. Effects may be as lively as you like, as long as
their randomness comes from a seeded generator and their motion from the frame
loop's clock. The simulation's own rules about this are
stricter, and are in "Determinism" in [CLAUDE.md](../CLAUDE.md).

It also helps to show the build stamp somewhere in the interface, so a player can
say which build they saw. The page carries it as
`<meta name="shattersky-build" content="version+commit">`.

## Secrets and personal details

The repository is public, and so is every file of the built game. `pnpm release:check`
reads both on every pull request, and fails when it finds:

- an email address, or a path inside someone's user folder;
- a private key, a service account key, or a file that is where keys are kept, going by
  its name: `.env`, `*.pem`, `*.key`, `serviceAccount*.json`,
  `*-firebase-adminsdk-*.json`, `client_secret*.json`, `credentials.json`;
- a key or token of GitHub, Google (an API key, a sign-in client secret, a sign-in
  token), npm, Hugging Face, Anthropic, OpenAI or AWS;
- a chat webhook;
- an address with a password written into it, as a database address can have.

In the built game it looks for the secrets only. A build can pack in a secret that no
file of the repository holds: a value the build server was given, or a file that git
ignores. The rules are in `tools/quality/src/release/privacy.ts`. The scan catches the
common shapes and cannot know every private word, so it is a net and not a promise.

**Where a secret goes instead.**

- On your own machine, in a `.env` file. Git ignores `.env` and `.env.*`. Commit a
  `.env.example` that names every value and holds none.
- On the build server, in the repository's secrets on GitHub, read in a workflow as
  `${{ secrets.NAME }}`. Only the owner can add one, so give him click-by-click steps.
- On the live server, in the service's own settings on Google Cloud. Never in the
  server's code, and never in the image it runs from.
- Never in the client. Everything under `apps/client` is sent to every player, and so
  is any value whose name begins with `VITE_`, because the client may read those.

**The one key that is not a secret** is the web key of the Firebase project, the
`apiKey` of the Firebase settings. Every browser that opens the game is sent it. What
guards the data is the project's security rules and the key's own restrictions, not the
key. It has the shape of Google keys that are secrets, so the check lets it through
only in the files named in `PUBLIC_KEY_FILES` in `privacy.ts`, and in the built game
only the keys found in those files. Add the file to that list in the pull request that
adds the key. In the Google Cloud console the key must be restricted to the game's
addresses and to the Firebase services the game uses.

**When the check finds a secret that was already pushed,** deleting it is not enough.
The history keeps every pushed version and anyone can read it, so the key counts as
known from the moment of the push.

1. Tell the coordinator at once: which service, and which pull request.
2. The owner of the key, usually the owner of the game, replaces it with a new one at
   the service. The old one must stop working.
3. Then take it out of the files and push. Do not rewrite the history to hide it: that
   hides nothing that was already read, and breaks every other thread's branch.

**When the check is wrong.** In a guide or a test, write a stand-in for the secret
(`<password>`, `${NAME}`, `password`), or put the example together from pieces, as
`privacy.test.ts` does. If a rule is wrong, change it in `privacy.ts` with a test, in
the same pull request, and say so in its description.

## The determinism soak

Multiplayer, replays and balance testing all rest on one promise: the same setup
and the same commands give exactly the same state on every machine. The pinned
checksum in `packages/sim/src/determinism.test.ts` checks one raid. The soak checks
thousands.

Each raid is fed commands made up by the soak's own seeded dice. Most are
sensible. About a quarter are damaged on purpose: a fraction where a whole number
belongs, a missing field, a name like `constructor`. For every raid the soak checks
that:

- nothing a player sends makes the simulation throw;
- the same commands replayed from the start give the same checksums all the way
  through;
- a simulation restored from a snapshot carries on exactly as the original;
- `check` agrees with what `step` then does, and changes nothing;
- the state stays plain whole-number data, with every list in id order.

It plays seven kinds of match, listed in `tools/quality/src/soak/scenarios.ts`: the
Proving ground raid; the same raid with Paragons, Invocations and Warden powers, by
a raider who brings Isolde Wren on a stronghold Vessa Kirin defends; two raids at
once on four islands; a quick match on the clock; a raid on a stronghold whose
Garrison Hall has squads inside and whose Paragon is Isolde Wren, by a raider who
brings Sol Maren and aims half her powers at the fight, and blows each Gust where
a shot comes down, so that it bends shots; two teams of two that research, send squads to their own hall and their partner's, and raid
with what they have researched, where the raided team switches its Aether Repeaters
and Sunlances between their modes; and two raids on strongholds with Snapmines and
Launch Plates, one of them by Colossi with Thunder Mantas flying over them, on a
stronghold that also has a Stormpiercer and Skyburst Mines. The Invocations have no
second level yet, so the research match brings game data of its own with levels of
them to research.

It makes up commands of every type in the protocol. A new command type fails the type
check until the soak has a way to make one, in `tools/quality/src/soak/commands.ts`.
Add it in the pull request that adds the command.

The commands lean to what a Warden can do. One that sends a squad somewhere (to land,
into a hall, aboard a siege unit) mostly names a unit the Warden has a squad of ready,
through `squadToSend` in `commands.ts`. One that trains a squad mostly names a unit
their tier has unlocked, through `unitToTrain`. Picked from every unit in the game,
such a command is refused more often with each unit that is added, and the raids thin
out as the game grows: 633 squads landed in a hundred raids when the game had eight
units, and 422 when it had thirteen. A new command that names a unit leans the same
way. One that switches a structure's mode names, half the time, one of the Warden's
own structures that has modes and one of its modes, through `modeToSet`.

A command the soak can make is not yet a rule the soak reaches. A rule that needs a
building, a level or a kind of match that none of the seven has is refused every time
and never runs. When you add such a rule, add what it needs to a match in
`scenarios.ts`, or add a match, and name one of its events in `soak.test.ts`. A test
there fails if its raids stop producing the events it names. `pnpm soak` prints how
many of each event the run produced, which shows what it reached.

Count an event over raids of the match that makes it. The first test plays fifteen
raids of every kind mixed, so it holds only a couple of any one match, and a count
that hangs on those few moves when a new unit changes the roll of the dice. A test
that plays one match alone, as "trains squads and starts raids in the matches on the
clock" does with `seedsThatPlay`, can play enough of them to stand well clear of its
limit. When a count falls to its limit, play more raids before you lower the limit: a
limit is only worth having while it is above what a broken rule would still produce.

To see how far a count stands from its limit, play 36 raids of the match, one at a
time, and add up every run of as many in a row as the test plays. The weakest of those
sums is about what another roll of the dice could leave the test with. The raids a
test plays today are one such run and can be a lucky one. If the weakest sum is at the
limit, the next new unit is likely to break the test: play more raids in it, or lean
the match towards the command the count hangs on, with `lean` in `scenarios.ts`.

The numbers in a test's comments say what was measured when that test was last
changed. They move a little with every unit and every structure that is added, even
in a match the change does not touch, because the dice then pick from a longer list.
Do not edit the comments for that. Measure again, and write the new numbers down,
when you change the match or its test, or when a count has come near its limit.

A new match on the clock gives its Wardens the three buildings every Warden starts
with, through `withMatchStart` in `scenarios.ts`. Without the Muster Field nobody
there has room for an army, and without the Sky Dock nobody raids. Leave a seat
without them only on purpose, as the quick match does, to keep those refusals reached.

A War Hall trains only the troops of its level's tier and below, and the layouts the
matches start from have a War Hall of level 1. A match on the clock gives its Wardens
a War Hall of their tier, through `withHallAtTier`, or the troops of the later tiers
are seldom trained there. The quick match gives it to two of its four Wardens only,
so that a Warden who asks a War Hall of level 1 for more is refused (`needsUpgrade`).

An army a match makes up has to fit its tier's capacity on every roll of the dice, or
the setup is refused. Work out the largest it can be. A short run can miss the one
roll that overflows, and the nightly run, with thousands of raids, will find it.

Give an army something that fights. A raid ends when the raiders have nothing left
that can fight, so an army of healers alone ends its raid at once and reaches nothing.

Give a new match a place in `ROTA` that another match has two of. `ROTA` says which
match each seed plays. Make it longer and every seed plays a different match from
then on, so every count in `soak.test.ts` has to be measured again. The match with
traps took the second of the Proving ground's two places, and no other match's raids
changed.

A building that was never placed is a rule that never ran. Traps were in the game for
most of a day before any match of the soak had one: the unit tests covered them, and nothing
in the soak failed, because nothing in it could. When a pull request adds a kind of
structure, look for its event in what `pnpm soak` prints. If the count is nothing, no
match has it.

Put a thing that works only where raiders step on the tiles they cross. A trap one
tile from a building is stepped on less often than it looks, and a slow unit reaches
it after a faster one has set it off. The traps in `scenarios.ts` stand where a count
of raiders over each tile, across 72 raids, was highest. To count again, hand
`runSoak` an engine that wraps `step` and reads `sim.world.units` after it, as the
test "springs and re-arms the traps of the match that has them" does.

Adding to a match moves what the match already counted, so measure all of its counts
again and not only the new one. Two things did that when the match with traps got its
flyers. A building that is added draws the raiders that go for whatever is nearest:
with a Stormpiercer on the island the Colossi took other ways, and the plates had to
be counted and laid again. And a second kind of unit in an army takes landings from
the first, because a command that lands a squad picks among the kinds that are ready:
with three squads of Thunder Mantas in the second army, about a fifth fewer Colossi
landed in the match.

That test also shows what to do for a rule that has no event of its own. Nothing says
that a Launch Plate left a Colossus where it stood, or that a Warden could pay for
only some of their traps. The test looks at the world on the tick a related event
comes, and counts what it finds there.

```
pnpm soak                          300 raids from seed 1
pnpm soak --raids 5000             a long run
pnpm soak --seed 4242 --raids 1    play one raid again, to look into a failure
```

The run ends in a **digest**, one number that sums up every checksum of every raid.
The same options must print the same digest anywhere. The nightly workflow runs the
soak on Linux (Intel and Arm), Windows and macOS, and on a newer Node, and fails
unless all five digests are equal. `pnpm engines` does the same inside Chrome,
Firefox and Safari's engine, with the simulation built exactly as the game builds
it.

**When the soak fails**, it prints the seed, the tick and what went wrong. Play that
one raid again with the command it gives. A failure here is a real bug in the
simulation or in the data: fix the cause. Do not change the soak to make it pass.

The digest is not pinned anywhere, so changing the rules does not mean updating a
number. Only `DEMO_REFERENCE.checksum` is pinned.

## The soak of a live match

`pnpm soak:live` plays whole matches on the match server, with no sockets and no
clock. It uses the server's own `MatchHost` with the bots the live server has
(`wardenBots`), and a `ScriptedPlayer` for every seat somebody takes, which keeps its
own copy of the match the way a browser does. The determinism soak proves that one
simulation is the same on every machine. This one proves that the server's and every
player's stay the same while a match is played over a network that misbehaves.

The modes take turns: a duel, a team match, a free-for-all with two to four seats.
Between one player and all of them come, and a bot of the server plays every seat
nobody took. In every match the players send made-up commands, some of them damaged,
from the same generator the determinism soak uses. Now and then one loses the
connection and takes the seat back a while later, one sends a wrong checksum, time
stands still or jumps, and often everyone is away at once. In six matches of ten one
player leaves for good. In a match of two or more, one player twice stays away for
long enough that a bot stands in. The soak fails a match when:

- anything stops with an error, on the server or in a player;
- a connected player is not on the server's tick, or is there with another state;
- a player who sent no wrong checksum is told it fell out of step;
- a player who did is not found out within five seconds;
- the lobby shows fewer bots than seats were left open;
- a seat with no player, open from the start or left, is not played by a bot on a tick;
- a player has been away for as long as the rules allow (`rules.disconnect.botTakeoverMs`)
  and no bot stands in on the next tick, or one still plays once the player is back;
- a command a bot made is not sent to the players;
- a bot breaks, or the server gives the match up.

It also counts what the matches held: commands put into a tick, structures built,
squads trained, raids, seats taken back, wrong checksums found out, seats a bot
played, players who left and stand-ins. The test in
`tools/quality/src/soak/live.test.ts` plays twelve matches and fails if those counts
fall away, for the same reason the determinism soak names its events: a check that
nothing went wrong is worth little in a match where nothing happened.

The soak wraps each bot to see on which tick the server asks it and what it answers.
It expects every command a bot returns to be in the tick the players are sent. If the
server ever caps or filters a bot's commands, change that check with it.

A live match starts every Warden with a bare stronghold and no army, so the commands
lean to building, training and raiding (`LIVE_LEAN` in `live.ts`). With the usual
weights most of them land squads that nobody has.

Everything comes from the soak's own dice, the match code and the seat tokens too, so
a seed plays the same match again:

```
pnpm soak:live                          100 matches from seed 1
pnpm soak:live --matches 1000           a long run
pnpm soak:live --seed 42 --matches 1    play one match again, to look into a failure
```

When you change what the server and a browser say to each other, run it. When you add
a message, give `ScriptedPlayer` a way to send or take it, and the soak a moment that
uses it.

## The match server's container

Google Cloud Run builds the `Dockerfile` at the top of the repository after every merge
to `main`, and nothing else builds it before then. So the build server builds it on
every pull request, in the job "Match server container", starts it, asks it how it
is, and plays a short match on it with `pnpm server:check http://localhost:8080`: two
players over real WebSockets, one of whom loses the line and comes back. A change that
breaks the container fails its own pull request, and not the live server after the
merge.

To try what the container runs without Docker, build the one file it holds and start
it. `http://localhost:8080/` then answers with a line that names the server:

```
pnpm --filter @shattersky/server bundle
node apps/server/dist/server.mjs
```

## Browser tests

`apps/client/e2e` holds the tests that run on every pull request, in Chrome, drawing
in software so they work on a build server with no graphics card.

- `placeholder.spec.ts` plays the game as it is today. It belongs to whoever is
  changing the client, and changes with it.
- `smoke.spec.ts` holds what must be true of any build: every file loads, nothing
  logs an error, the build stamp is there, the first download is under its budget
  of 60 MB, the 3D view follows the window, and the game works when served from a
  folder, as it is on GitHub Pages.

A browser on a machine with no graphics card has to be told to draw in software.
Chrome gets its SwiftShader flags. Firefox gets a setting, and is opened in a window
(`E2E_FIREFOX_WINDOW=1`): out of sight it cannot draw 3D at all on Linux, and on
macOS it leaves the graphics card unused. Linux build servers have no screen, so
there the tests run under `xvfb-run`, which gives Firefox a pretend one. The
Playwright configuration and the nightly workflow take care of all of this. The
first smoke test writes what each browser draws with into the run's log.

When a browser test fails, the log shows what the page itself said: its errors and
warnings with the second each came, whether the game started in the end, and the
words that were on the page. That comes from the tests' own `test` in
`apps/client/e2e/helpers.ts`, so a new test file should take `test` from there and
not straight from Playwright.

A test that expects no errors must not leave a page that is still loading. Going to
the page a second time, or reloading it, while it is still fetching models cuts those
downloads off. Chrome says nothing about that. Firefox and Safari's engine report
every one as an error ("Failed to read data from the ReadableStream" in Firefox,
"due to access control checks" in Safari's engine), and `watchForErrors` collects
them. A pull request's own check plays its tests in Chrome only, so such a test
passes there and first fails in the nightly run, or on the next pull request that
runs it. To put something in the browser's storage before the game starts, use
`page.addInitScript` and load the page once. That the game has appeared does not
show that its downloads have finished.

To run the same tests against a published copy, give its address, ending in a
slash:

```
SHATTERSKY_URL=https://modified-code-sai.github.io/Shattersky/ pnpm test:e2e
```

After every merge to `main`, CI publishes the game and then does exactly that, with
the commit it expects the play link to serve. If that job fails, the play link is
broken or stale, and that comes before anything else.

## Performance

`pnpm perf` plays a scripted scene in the real game and measures every frame. It
counts by wrapping the browser's own drawing functions, so it needs nothing from
the renderer's code and counts every pass, shadows and screen effects included.

| Measure               | Budget                       | Judged where                 |
| --------------------- | ---------------------------- | ---------------------------- |
| Draw calls in a frame | Under 500                    | Everywhere                   |
| Triangles in a frame  | Under 1.5 million (estimate) | Everywhere                   |
| Frame time            | 16.6 ms, at most 1% dropped  | Only on a real graphics card |
| Memory of the page    | Reported, no budget yet      |                              |

The game is told to draw at the High preset, which is the one the design's budgets
are for. `SHATTERSKY_QUALITY=ultra` (or `medium`, or `low`) measures another.

On a machine with no graphics card the frame time is reported and not judged. Such
a machine can take a second over one High frame, so the check waits until it has
at least 20 frames to go on.

The design's budget is for a four-raid finale on reference hardware. Add that scene
to `SCENES` in `tools/quality/browser/perf.spec.ts` when the game can play one.

## Visual review

`pnpm visual` takes still pictures of the 3D view at fixed moments of a scripted
scene and compares them with reference pictures. It takes over the page's clock and
steps it by hand, so the same frames are drawn on every run. `pnpm visual:approve`
makes the current look the new reference. Do that only when the owner has approved
the look.

The pictures are taken at the High preset on a real graphics card, and at Low on a
machine that draws in software, where the run only proves that the check works.
`SHATTERSKY_QUALITY` chooses another preset. A reference and the run compared with
it must be taken at the same one.

The pictures only mean something on the machine whose graphics card took the
reference, so the real run is on the owner's PC. Reference pictures are large and
belong to that one machine, so they are not committed. They are kept beside the
checks there, or wherever `SHATTERSKY_VISUAL_DIR` points. The pictures from the
latest run are always left in `tools/quality/reports/visual/`.

### Running the checks on the owner's PC

This needs the PC switched on, a checkout of this repository on it, Node 22 or
newer with pnpm, and Chrome. Only one job may use the graphics card at a time, so
do not run these while the art pipeline is generating.

```
pnpm install
```

Then, against the play link, so nothing has to be built on the PC. In PowerShell:

```
$env:SHATTERSKY_GPU = "1"
$env:SHATTERSKY_URL = "https://modified-code-sai.github.io/Shattersky/"
pnpm perf
pnpm visual
```

`SHATTERSKY_GPU=1` opens the installed Chrome in a window at 1920 by 1080 on the
PC's own graphics card, and the frame time budget is then judged. Post the
pictures from `tools/quality/reports/visual/` to the owner with the result.

## The nightly run

`.github/workflows/nightly.yml` runs every night, and on any pull request that
changes `tools/quality` or the workflow itself. Other pull requests do not wait for
it. When a scheduled run fails it opens an issue called "Nightly checks failed", or
adds to the one already open. Start it by hand from the Actions tab at any time.

The game is played in Firefox and in Safari's engine with one browser to a machine
(`pnpm test:e2e --project=firefox`). Drawing the real game with no graphics card
takes about a second a frame, and three browsers on one machine ran out of time.
Chrome is not played again at night: every pull request plays it on Linux, and the
WebGPU job plays it on macOS.

What each browser draws with decides what a night proves. A Linux build server has
no graphics card, so every browser there draws with WebGL 2 in software. A macOS
build server has one. There Chrome and Firefox draw with WebGPU, and Safari's
engine draws with WebGL 2, because the game does not trust WebGPU in Safari's
engine yet (`trustsWebGpu` in `apps/client/src/render/gpu.ts`). The first nights
showed why: in Safari's engine on WebGPU the game failed to start now and
then, when the browser handed back a graphics buffer shorter than it was asked
for.

### Known slow start

Firefox on a Mac takes 60 to 90 seconds to start the game when it is made to use
WebGL 2 (`?webgl`), against a few seconds on WebGPU. It works, and Firefox uses
WebGPU there unless it is told otherwise, so only a Mac whose Firefox has no WebGPU
meets it. The renderer thread has put it off until the start-up work (preparing the
shaders in steps behind the loading screen). Until then
"falls back to WebGL 2 when asked to" waits three minutes in Firefox on macOS
instead of thirty seconds, and nowhere else. When the start is quick again, take
that allowance out of `placeholder.spec.ts`. It is also on the list in
[release.md](release.md).
