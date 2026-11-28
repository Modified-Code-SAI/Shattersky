# Build plan

The build runs in seven milestones, each ending in something playable, with nine workstreams that separate threads can take in parallel. The first gate is a finished-looking raid on one island, which you approve before content production scales up.

## Milestones

> *The design document shows this as a diagram. Here it is written out.*
>
> **Setup, then seven playable milestones. Your approval of the look comes first.** Each step closes at its gate.

| Step | Name | What it delivers | Its gate |
| --- | --- | --- | --- |
| Setup | Foundations | Repository, tools, simulation skeleton, style guide | Tests run green |
| Milestone 1 | First raid | One island, 3 units, one Paragon, at final visual quality | You approve the look |
| Milestone 2 | Stronghold | Building, economy, blueprints, Ascension tiers I to III | Solo loop is fun |
| Milestone 3 | Live match | Server, lobby, 2 to 4 players, Renown, shields, bots | 4-player playtest |
| Milestone 4 | Full roster | All units, defenses, Paragons, tiers IV and V, team play | Balance within 55% |
| Milestone 5 | Accounts | Sign-in, saved data, Codex, leagues, replays, campaign | Saves persist |
| Milestone 6 | Polish | Audio, effects, menus, tutorial, performance presets | Budgets all met |
| Milestone 7 | Online launch | GitHub Pages, cloud server, open playtest, bug bash | Version 1.0 |

Art production scales up only after you approve the look at the end of milestone 1. Milestones 4 to 6 overlap in practice, because content, accounts, audio and polish run in separate threads.

I have not put dates on the milestones. The pace of art production is the main unknown, and milestone 1 measures it. Each milestone ends when its gate is met.

## Workstreams

Nine workstreams can each be taken by a separate thread. Each works on its own branch and merges through review.

| Workstream | Owns | Needs first | Active in |
| --- | --- | --- | --- |
| A. Simulation core | The rules engine: entities, combat, targeting, pathfinding, gameplay physics, economy, scoring | Nothing. It is the spine. | Setup to milestone 4 |
| B. Rendering and tech art | Renderer, shaders, lighting, sky, terrain, crowd system, effects, performance | Style guide | Setup to milestone 6 |
| C. Art production | Style guide, concept art, models, rigs, animation, export pipeline | Your PC switched on, with the C:\\GameDev pipeline | Setup to milestone 6 |
| D. Game client | Camera, input, build mode, raid controls, interface, menus | The simulation interface | Milestones 1 to 6 |
| E. Multiplayer and server | Match rooms, lockstep, reconnects, lobby, bot hosting, deployment | The simulation interface | Milestones 3 to 7 |
| F. Accounts and saved data | Sign-in, database, blueprints, Codex, ratings, replays | The server skeleton | Milestone 5 |
| G. Game data and balance | Stats for every unit and building, bots, balance runs, campaign strongholds | The simulation core | Milestones 2 to 6 |
| H. Audio | Music, sound effects, voice, adaptive mixing | Nothing. Free sources only. | Milestones 4 to 6 |
| I. Quality and release | Test harness, visual review loop, performance checks, builds, releases | The repository | Setup to milestone 7 |

**How threads stay out of each other's way.** Three interfaces are agreed during Setup and afterwards change only by announcement:

1. The simulation's commands and readable state.
2. The game data format for units, buildings and powers.
3. The list of events that the renderer and audio react to, such as a landing, a hit, a collapse or a Sigil.

With those fixed, the renderer, the client and the server can all build against a stub simulation while the real one grows.

## Order of work

1. **Setup, one thread.** Repository, tooling and folder layout. The three interfaces. A simulation with no graphics that can run a trivial raid. The first version of the style guide.
2. **Toward milestone 1, three threads.** Simulation core, rendering and art for the reference corner run in parallel. The game client joins as soon as the simulation can run a raid.
3. **The look gate.** You open the reference corner in your browser and react. We revise until you approve it.
4. **Milestones 2 and 3.** Simulation, client and balance build the stronghold loop. The server thread starts live matches in parallel. Art production scales up.
5. **Milestones 4 to 6, overlapping.** Content, accounts, audio and polish each run in their own thread.
6. **Milestone 7, one integration thread.** Deploy online, run the open playtest and work through the fix list.

**Status on 27 November 2026.** All six decisions are answered and the repository exists. Setup starts now, and the art thread starts beside it because the style guide needs no code.

## Definition of done for 1.0

- [ ] Every item on the 1.0 content list is in the game at the approved visual standard
- [ ] Four players finish a 20-minute online match with no desync and with reconnects working
- [ ] Free-for-all, Duel, Teams, Skirmish, Campaign and Proving ground are all playable
- [ ] Accounts, blueprints, unlocks, ratings and replays survive across sessions
- [ ] The High preset holds 60 frames a second in a four-raid finale on reference hardware
- [ ] The first download is under 60 MB and the whole game under 400 MB
- [ ] No unit, defense or layout pattern wins more than 55% across automated balance runs
- [ ] The tutorial takes a new player to a first raid in under ten minutes
- [ ] Every asset is in the licence log and the title has had a trademark search
- [ ] You have played three full sessions with friends and signed off

## What I need from you

| Need | When | Your effort |
| --- | --- | --- |
| GitHub Pages switched on for the repository, so playtest builds have a web address | During Setup. The repository itself is done. | Two minutes, guided |
| Your PC on, with the Claude desktop app open, for art production and visual reviews | Throughout | Leaving it on |
| Nothing to install. Node.js, Blender, Hunyuan 3D and the image generator are already in C:\\GameDev | Setup | None |
| Answers to the six decisions | Done on 27 November 2026 | A few minutes |
| Voice recordings for the Paragons, if you want to voice them yourself | Milestone 6 | About an hour with a microphone |
| A Firebase project linked to your Google Cloud credits, with Google sign-in switched on | Milestone 3 | About 20 minutes, guided |
| Playtests and honest reactions | Every milestone | 30 to 60 minutes each |
