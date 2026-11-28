# Releases

How a build of Shattersky becomes a release, what has to be true before version 1.0
goes public, and where the open questions about the launch stand: the licence of
the character models, browsers on a Mac, and the name.

How each check works is in [testing.md](testing.md).

## The play link and a release are different things

- **The play link** always shows the newest build of `main`:
  https://modified-code-sai.github.io/Shattersky/. Every merge replaces it. It is
  for playtesting.
- **A release** is a frozen copy of the game at one commit, kept for good on the
  repository's Releases page as a zip file with notes on what changed. It is made at
  the end of each milestone, and it is how we can always go back and play an
  earlier state of the game.

Every build carries a stamp, such as `0.1.0+3f9c2ab41d07`: the version, then the
commit it was built from. It is in the page as
`<meta name="shattersky-build">` and beside it as `version.json`. When someone
reports a problem, the stamp says which build they saw.

## Versions

The version is the `version` line in the top `package.json`.

| Version | Meaning                                                    |
| ------- | ---------------------------------------------------------- |
| `0.N.0` | The build that closed milestone N. `0.1.0` is "First raid" |
| `0.N.1` | A fix to that build                                        |
| `1.0.0` | The public launch, at the end of milestone 7               |

Versions that start with `0.` are published as pre-releases, so nobody takes one
for the finished game.

## Making a release

1. Make sure `main` is green, and that the milestone's gate has been met. The gates
   are in [the build plan](design/build-plan.md).
2. Raise `version` in the top `package.json`, in a pull request of its own. Merge
   it.
3. On GitHub, open **Actions**, choose **Release** on the left, press **Run
   workflow**, leave the branch as `main`, tick **Publish the release**, and press
   the green **Run workflow** button.
4. The workflow runs every check, builds the game, packs it into
   `shattersky-<version>.zip` with a copy of the licence log, and publishes it under
   the tag `v<version>`. It takes about fifteen minutes.

With **Publish the release** left unticked, the workflow only checks and builds. The
zip file is then kept for 30 days on the run's own page. Use that for a rehearsal.

The workflow refuses to publish from any branch but `main`, and refuses to publish a
version that already has a release.

What the workflow checks before it packs anything: the type check, lint, format and
unit tests; a 500-raid determinism soak; a soak of 500 live matches; the release
checks (licence log, personal details and secrets in the files and in the built game,
size); the browser tests; and the draw-call and triangle budgets.

## What must be true for 1.0

The list is the design's, from "Definition of done for 1.0" in
[the build plan](design/build-plan.md). This table says how each line is proved,
and where it stands.

| The design says                                                                      | How it is proved                                                                                                             | Today                                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every item on the 1.0 content list is in the game at the approved visual standard    | The owner's review at each look gate, with `pnpm visual` guarding what he approved                                           | The check is ready. No approved look yet                                                                                                                   |
| Four players finish a 20-minute online match with no desync, with reconnects working | A soak of live matches against the server, and a real four-player playtest                                                   | `pnpm soak:live` plays two-minute matches of every mode with reconnects, leavers and the server's bots. A 20-minute match and the playtest are still to do |
| Free-for-all, Duel, Teams, Skirmish, Campaign and Proving ground are all playable    | A browser test that starts and finishes each mode                                                                            | Proving ground only                                                                                                                                        |
| Accounts, blueprints, unlocks, ratings and replays survive across sessions           | A browser test that signs in, saves, closes, and opens again                                                                 | Waits for accounts, at milestone 5                                                                                                                         |
| The High preset holds 60 frames a second in a four-raid finale on reference hardware | `pnpm perf` on the owner's PC, with the finale scene                                                                         | The check is ready, with the Proving ground scene. The finale scene comes later                                                                            |
| The first download is under 60 MB and the whole game under 400 MB                    | The smoke test measures the first download. `pnpm release:check --built` measures the whole game. Both on every pull request | Both pass. The game is about 2 MB today                                                                                                                    |
| No unit, defense or layout pattern wins more than 55% across automated balance runs  | The balance thread's runs, in `tools/balance`                                                                                | Waits for the balance thread                                                                                                                               |
| The tutorial takes a new player to a first raid in under ten minutes                 | A timed playtest with someone new to the game                                                                                | Waits for the tutorial, at milestone 6                                                                                                                     |
| Every asset is in the licence log and the title has had a trademark search           | `pnpm release:check` on every pull request. The name search is below                                                         | The log is checked. A first name search is done. Two points are open, below                                                                                |
| You have played three full sessions with friends and signed off                      | The owner                                                                                                                    | Not yet                                                                                                                                                    |

Version 1.0 is released when every line reads "Done". Update the last column as
lines close.

## Open before the public launch

### The character models and where they may be shown

The character bodies are made with Tencent's Hunyuan3D-2. Its terms, and the
owner's decision to put the characters in the play link, are under "Licences with
conditions" in [the licence log](licences.md). Two things follow. The first is
still open before a public 1.0, and the second is done:

1. **The licence leaves out the European Union, the United Kingdom and South
   Korea**, and does not allow what the tool made to be shown there. GitHub Pages
   cannot turn visitors away by country. A play link shared among friends is one
   thing. A public launch that anyone can open is another, and the owner should
   decide it again with that in view. The ways through are: remake the characters
   by a route with no such limit; put the public game behind a host that can block
   those countries; or accept the risk knowingly.
2. **Done: the game says the character models are machine generated**, where
   players can see it, and suggests no link with Tencent. The Credits window on the
   main menu says both, and so does the README. A browser test in
   `apps/client/e2e/menus.spec.ts` fails if either sentence goes. When a model made
   with Hunyuan3D is added that is neither a troop nor a Paragon, widen the
   sentence in the same pull request.

### Browsers on a Mac

The nightly run plays the game in Firefox and in Safari's engine on a Mac build
server. Two things it found are still open. Neither stops the game being played.

1. **Safari draws with WebGL 2, not WebGPU.** On WebGPU the game failed to start
   in Safari's engine now and then, so the game does not use it there.
   WebGL 2 works and looks the same. Before the launch, try WebGPU in Safari again
   (the look lab's `?webgpu` asks for it), and add a way back to WebGL 2 for when a
   graphics card stops answering in the middle of a game.
2. **Firefox on a Mac with no WebGPU starts slowly**: 60 to 90 seconds. See
   "Known slow start" in [testing.md](testing.md).

Nobody has yet played the game in Safari on a real Mac. The build server's Mac is a
rented one with a shared graphics card. A playtest on a real one is worth having
before the launch.

### The name

"Shattersky" is the working title. A first search was made on 27 November 2026.
This is a screening by the team, not a lawyer's opinion.

**United States trade mark register (USPTO), word marks:**

| Searched for      | Found                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| "shattersky"      | Nothing                                                                                                   |
| "shatter sky"     | Nothing                                                                                                   |
| "shattered sky"   | One live application, SHATTERED SKY FIREWORKS, for firework displays (serial 99606351). A different trade |
| "shattered skies" | One dead mark, SHATTERED SKIES, for video games (serial 86942267), abandoned in December 2016             |

**In use, without a registration we could find:**

- **"Shatter Sky"**, an unreleased flight game by a solo developer, listed on Steam
  as "Coming soon" (app 1602340), with little sign of activity since early 2023.
  This is the closest: the same two words, and also a game. It is the one to watch.
- "Shattered Skies", a 2016 online shooter whose trade mark was abandoned, and
  "Ace Combat 04: Shattered Skies" from 2001, where the words are a subtitle.
- "The Shattersky Empire", a web serial, and scattered user names.

**What it means.** Nothing registered in the United States stands in the way of
"Shattersky" for a game, and it is fine as a working title. The unreleased Steam
game is a reason to settle the final name before launch day and not on it.

**Still to check before 1.0:** the European Union (EUIPO), United Kingdom (UK IPO)
and international (WIPO) registers; the Steam listing again; app stores and web
addresses for the final name. If the game is ever sold, a trade mark lawyer should
look at the final name first.
