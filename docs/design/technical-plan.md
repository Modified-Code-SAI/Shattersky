# Technical plan

Shattersky is written in TypeScript on three.js with WebGPU. One deterministic simulation runs on every player's machine and on an authoritative server. The game loads from GitHub Pages. Live matches run on Google Cloud Run, and accounts and saved data live in Firebase. This tab gives each choice and its reason.

## The stack at a glance

| Area | Choice | Why |
| --- | --- | --- |
| Language | TypeScript everywhere | One language for the game, the server and the tools, with code shared between them. |
| Rendering | three.js r187 with its WebGPU renderer and node shader system. Automatic WebGL 2 fallback. | The largest web 3D ecosystem, code-first, and the library AI-written code is most reliable in. WebGPU now ships in Chrome, Edge, Firefox and Safari on desktop ([three.js in 2026](https://www.utsubo.com/blog/threejs-2026-what-changed)). |
| Simulation | Our own deterministic game simulation at a fixed 20 ticks a second, in integer maths | Identical results on every machine. That gives fair multiplayer, exact replays and automated balance testing. |
| Gameplay physics | Our own, inside the simulation | Predictable, fast for hundreds of units and fully under our control. |
| Visual physics | Rapier (WebAssembly), in the browser only | Debris, rubble and ragdolls that look rich and do not need to match between players. |
| Networking | WebSocket, command lockstep with an authoritative server | Tiny bandwidth, cheat resistance and easy reconnects. |
| Server | Node.js, one program hosting many matches | Runs unchanged on a development machine and in a Google Cloud Run container. |
| Saved data | Firebase Authentication and Cloud Firestore | Run by Google and free at our scale, with no database for us to maintain. |
| Interface | HTML and CSS over the 3D canvas, built with Preact | Crisp text, fast iteration and real accessibility support. |
| Audio | Web Audio with layered music stems | Adaptive music and positional sound. |
| Asset formats | glTF models with Meshopt compression, KTX2 textures | The web standards: small downloads and fast loading onto the graphics card. |
| Tooling | Vite, pnpm workspaces, Vitest, Playwright, Blender | Fast builds, automated tests and scripted art production. |
| Hosting | GitHub Pages for the game files. Google Cloud Run for live matches. Firebase for accounts and saved data. | It matches your plan and runs on your Google Cloud credits. Details under hosting below. |

**Alternatives considered.** Unity and Godot export to the web but ship large downloads, run slower in browsers and depend on visual editors that our threads cannot drive well. Babylon.js is a capable engine with more built in, but a smaller ecosystem. PlayCanvas is tied to its online editor.

## Architecture

> *The design document shows this as a diagram. Here it is written out.*
>
> **The same simulation runs in every browser and on the game server.**

| Where | Part | What it does |
| --- | --- | --- |
| GitHub Pages | Game files | Hands out the game files: code, models, textures and sound. No game logic runs here. |
| Browser, one per player | Interface | Menus, HUD and build tools in HTML. |
| Browser, one per player | Renderer | three.js on WebGPU, 60 frames a second. |
| Browser, one per player | Visual physics | Rapier: debris and ragdolls, local only. |
| Browser, one per player | **Simulation (shared)** | Runs every confirmed command, 20 ticks/s. |
| Google Cloud | Accounts API | Sign-in, blueprints, ratings, replays. |
| Google Cloud | Firestore | Saved data, hosted and run by Google. |
| Google Cloud | Lobby | Invites, matchmaking, bots for empty seats. |
| Google Cloud | **Match rooms (shared)** | Check each command, run the simulation. |

Google Cloud here means the match server on Cloud Run, with accounts and saved data in Firebase.

What travels between them:

- GitHub Pages to the browser: game files, loaded once and cached.
- Browser to the Accounts API, over HTTPS: sign-in, blueprints, ratings, replays. The Accounts API keeps them in Firestore.
- Browser to the match rooms, over WebSocket: commands to the server.
- Match rooms to the browser: confirmed commands and checksums back.

The shared simulation is identical code in the browser and on the server.

GitHub Pages only delivers files. Each browser and the server run the same simulation, and only commands and checksums travel between them.

## Simulation and networking

**The simulation is the game.** All rules live in one TypeScript package with no graphics in it: buildings, troops, combat, pathing, physics, economy and scoring. It advances in fixed steps of 50 milliseconds. The renderer only draws what the simulation says, smoothed to the screen's frame rate.

**It is deterministic.** Given the same starting state and the same commands, it produces the same result on every machine, bit for bit. Three rules guarantee that:

- Gameplay maths uses integers and fixed-point numbers, never the browser's trigonometry functions.
- Randomness comes from our own seeded generator.
- Objects are processed in a fixed order.

**How a command travels.**

1. You click. Your browser shows instant feedback, such as a landing marker or a ghost building, and sends the command to the server.
2. The server checks it: enough resources, cooldown ready, legal position. It stamps the command with a tick two or three steps ahead and sends it to every player.
3. Every browser and the server apply the command on that tick. The delay of 100 to 150 milliseconds hides inside the comet's fall or the Wisp's flight.
4. Once a second the server sends a checksum of its state. A browser that disagrees receives a fresh snapshot and carries on.

**What this design buys.**

| Benefit | Because |
| --- | --- |
| Fair play | The server decides what is legal. A modified browser cannot grant itself resources or troops. |
| Tiny bandwidth | Only commands travel: a few hundred bytes a second, however many troops are fighting. |
| Smooth motion | Each browser holds the full state, so nothing rubber-bands. |
| Reconnects | A returning player receives a snapshot and the commands since. |
| Replays and spectating | A replay is the starting seed plus the command list. |
| Automated balance | The same simulation runs thousands of raids an hour with no graphics. |

**Known trade-off: hidden information.** In this design each browser's memory holds every player's traps, even though the screen hides them. A determined cheat could read them. That is acceptable among friends. Before public ranked play, trap triggers move to server-only events, which the design leaves room for.

**Scale.** A four-player match holds under 1,000 simulated objects at its peak. I estimate one tick at well under a millisecond, so one small server should host dozens of matches. The first milestone measures this.

**Bots.** Computer Wardens run inside the server and issue the same commands a player would.

## Physics

Physics runs in two layers with a hard line between them.

| Layer | Where it runs | Engine | What it covers | Same for every player |
| --- | --- | --- | --- | --- |
| Gameplay physics | Inside the simulation, on the server and in every browser | Our own | Knockback by mass, falling off the rim, arcing projectiles, toppling structures, momentum charges, wind, gravity wells, low-gravity zones | Yes, exactly |
| Visual physics | In each browser only | Rapier | Debris, rubble, ragdolls, swinging banners and chains | No, and it does not need to be |

Gameplay physics is deliberately simple. Units are discs with a height, a mass and a velocity. Projectiles follow exact arcs. Structures topple along one line. That keeps it fast, predictable and easy for players to read.

Rapier's WebAssembly build is itself deterministic across machines ([Rapier documentation](https://rapier.rs/docs/user_guides/javascript/determinism)). It is our fallback for gameplay physics if we later want richer collisions.

## Pathfinding and troop behaviour

- **One routing rule.** Each unit finds the cheapest route to its target, where a wall can be crossed at the cost of the time needed to break it. That single rule produces the genre's behaviour: troops walk around short walls and break long ones.
- **Shared flow fields.** Units of the same kind heading for the same target share one route map, so hundreds of units path at almost no cost.
- **Local steering.** Units avoid stacking and squeeze through breaches.
- **Target choice.** A small rule per unit type: seek defenses, seek resources, seek walls, or nearest. It is re-evaluated when the target dies or a defender attacks.
- **Data-driven.** A new unit is a data entry plus, at most, one new behaviour rule.

## Rendering

The renderer is three.js with its WebGPU renderer, and every material is written in its node shader language. Where WebGPU is missing, the same code falls back to WebGL 2 at reduced settings.

| Feature | Approach |
| --- | --- |
| Shading | One custom material for the whole game: painted colour, a stepped light ramp, soft highlights, rim light, team-colour masks and Aether glow |
| Sun and shadows | One sun with cascaded shadow maps. Its angle and colour change through the match. |
| Ambient light | Baked light probes per island, plus sky fill |
| Many small lights | Clustered lighting, so dozens of spell and torch lights stay cheap |
| Sky and atmosphere | A painted sky dome, height fog, a rolling cloud sea below the islands, light shafts, and meteor streaks in Starfall |
| Terrain and nature | Sculpted island meshes, wind-blown instanced grass, waterfalls with flow maps |
| Crowds | Hundreds of troops drawn in a few batches, with animation baked into textures and played on the graphics card |
| Effects | GPU particles, trails, shockwave distortion, scorch decals and pre-fractured destruction |
| Screen effects | Bloom, ambient occlusion, colour grading, temporal anti-aliasing with upscaling, optional outlines |

Cascaded shadows, clustered lighting, light probe grids and upscaling all arrived as official three.js features during 2026 ([release notes summary](https://www.utsubo.com/blog/threejs-2026-what-changed)).

### Target hardware

| Preset | Example hardware | Target |
| --- | --- | --- |
| Ultra | Recent gaming PC or laptop, RTX 4060 class and above | 1440p at 60 frames a second or more, everything on |
| High | RTX 2060 or RX 6600 class | 1080p at 60 frames a second |
| Medium | GTX 1650 class or recent integrated graphics | 1080p at 45 to 60, shorter shadows and fewer particles |
| Low | Older integrated graphics on the WebGL 2 fallback | 720p to 900p at 30 |

*(A sentence about the owner's own PC is left out of this public copy.)*

### Budgets

| Budget | Limit |
| --- | --- |
| Frame time | 16.6 ms on the High preset during a four-raid finale |
| Draw calls | Under 500 a frame |
| Visible triangles | Under 1.5 million |
| First download | Under 60 MB to reach the main menu |
| Whole game | Under 400 MB, inside GitHub Pages' 1 GB site limit |

## How art gets made

Every asset follows the same six steps, and none enters the game without passing the style check.

1. **Style guide first.** Palettes, proportions, material rules and silhouette sheets for every unit and building. Concept images are generated on your PC with the image generator already installed there, then curated and locked.
2. **Model.** Buildings and props are built in Blender by script from a kit of shared parts. That keeps them consistent and exactly on the grid. Characters and creatures come from Hunyuan 3D on your PC, fed with front, side and back views of our concept art, then cleaned up, re-proportioned and reduced in Blender.
3. **Texture.** Generated models arrive with soft colours and lighting baked in. We flatten those to the palette and let the shared game shader supply the lighting, outlines and material response, so assets from different sources still look like one game.
4. **Rig and animate.** Your pipeline's joint-file rigging gives each character a skeleton. Motion is written by script in Blender and tuned by eye, with extra time on attacks and hero powers. Simple units use procedural animation inside the game.
5. **Export.** Compressed glTF with three levels of detail and animations baked for the crowd system.
6. **Review.** Each asset is checked inside the real game, on your PC's graphics card, beside the approved reference corner.

**Tools.** Everything is free and already on your PC in C:\\GameDev: Hunyuan 3D 2 for models, SDXL through ComfyUI for concept images, Blender 5.2 for cleanup, rigging and export, and one script that runs the whole chain. There are no subscriptions. Godot stays in that pipeline as a quick model viewer, and the game itself does not use it. Art work runs on your PC's graphics card, so the PC has to be on while an art thread works.

**Honest limits.** The pipeline's own notes rate its output as good prototype quality, not AAA: soft textures, dense untidy geometry and approximate skinning. Three things close the gap for this game. The camera sits high above the island, so units are small on screen. The style is painterly, and the shader does the lighting. Buildings, which fill most of the screen, are scripted in Blender and not generated. The four Paragons are seen closest and will take more iteration than anything else in the project. If one cannot reach the bar, the options are a paid generator or a commissioned model for that one hero, and I would ask you first.

**Licence.** Hunyuan 3D's licence carries territory and scale conditions. Reading it and meeting its terms is on the checklist before the game opens to the public.

## How audio gets made

Audio uses free sources only.

- **Music.** Written as notes and rendered with free instruments, or generated on your PC with open-source music models whose licences allow use in a released game. It is delivered as separate layers so the game can mix them live.
- **Sound effects.** Synthesised in code, generated on your PC, and layered from public-domain libraries, then mixed in the game.
- **Voice.** Short lines for each Paragon and the announcer. You can record them yourself, or we use a free voice model with original voices. No real person's voice is cloned.
- **Licence log.** Every asset is recorded with its source and licence. Nothing enters the game unless its licence allows release.

## Hosting alongside GitHub Pages

GitHub Pages can deliver the game but cannot run it. Pages only hands out files. Live matches, accounts and saved data need a program that stays running, so the game has two halves.

| Half | What it is | Where it lives | Cost |
| --- | --- | --- | --- |
| Game client | Code, models, textures and sound | GitHub Pages | Free. Limits are a 1 GB site and about 100 GB of traffic a month ([GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)). |
| Game server | Matches, accounts and saved data | Google Cloud Run for live matches. Firebase for accounts and saved data. | Expected to be nothing or a few dollars a month, covered by your Google Cloud credits. |

### The Google setup

You asked whether Google Cloud and Firebase could host the live matches. They can, and they suit the game better than my first recommendation. Firebase on its own stores and syncs data but cannot run our simulation, so the match server runs on Cloud Run, the Google Cloud service that runs a program on demand. Both sit in one Google project and draw on the same credits.

| Piece | Google service | What it does | Cost at our scale |
| --- | --- | --- | --- |
| Match server | Cloud Run | Runs lobbies and live matches over WebSocket. It starts when the first player connects and shuts down when the last one leaves. | The monthly free allowance covers about 66 hours of running time. Beyond that it costs about 7 cents an hour ([Cloud Run pricing](https://cloud.google.com/run/pricing)). |
| Sign-in | Firebase Authentication | Google sign-in and guest accounts | Free up to 50,000 players a month ([Firebase pricing](https://firebase.google.com/pricing)) |
| Saved data | Cloud Firestore | Accounts, blueprints, unlocks, ratings, match results and replays | Free up to 1 GB stored, with a daily allowance far above what four-player matches produce |
| Game files | GitHub Pages | The game client | Free |

**What it should cost.** Playing with friends a few evenings a week stays inside the free allowances. *(A sentence about the owner's own cloud credits is left out of this public copy.)* Round-the-clock public play on Cloud Run would cost about $45 a month. If the game gets that busy, the server moves to an always-on machine, and Google's free tier includes one small machine of that kind ([Google Cloud free tier](https://docs.cloud.google.com/free)).

**Limits we design around.** A Cloud Run connection lasts at most 60 minutes ([Cloud Run WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets)). Matches last 20, and the game reconnects by itself, which the lockstep design already supports. The server is billed while any connection is open, so the game connects only while you are in a lobby or a match. We start with one server instance so that every player in a match reaches the same program, and one instance can host hundreds of matches. After a quiet spell the first player waits a few seconds while the server wakes.

**What you would do.** When live matches begin at milestone 3, about 20 minutes with me guiding: create one Firebase project, link the billing account that carries your credits, switch on Google sign-in and give the build permission to deploy. We set a budget alert at a few dollars so nothing can surprise you. Friends then play by opening your GitHub Pages address. Nothing is needed before then, because solo play against computer Wardens runs entirely in the browser.

**Options set aside.** A small rented server such as Fly.io costs $2 to $7 a month and needs another account. Cloudflare is free but runs a different kind of program with tighter limits. Peer to peer, with one player hosting, lets the host cheat and fails on some networks.

**Two GitHub details.** Your repository is public, so free GitHub Pages works. Pages cannot set certain security headers, which rules out multi-threaded WebAssembly. The design does not depend on it.

## Accounts and saved data

- **Sign-in.** Firebase Authentication. Players sign in with Google, or start as a guest and link an account later, so we never store passwords. Until the Firebase project exists, a local stand-in is used and players type a name.
- **Database.** Cloud Firestore holds accounts, blueprints, unlocks, ratings, match results and replays. Google runs it, and a scheduled export keeps a backup.
- **Who may write.** A player's browser can read that player's own data. Only the match server can record results, ratings and unlocks, so progress cannot be faked from the browser.
- **Validation.** The server checks every blueprint for legal sizes, counts and positions before storing or using it.
- **Privacy.** We store a display name, a sign-in identifier and game data. There is no payment data, because nothing is sold.

## Working on your PC

- The code lives in your GitHub repository, [Modified-Code-SAI/Shattersky](https://github.com/Modified-Code-SAI/Shattersky). Build threads work in cloud sessions and merge through pull requests, so the repository always holds the latest working game.
- You playtest by opening a web address. Each merged change publishes a fresh build to GitHub Pages. Solo play against computer Wardens runs entirely in the browser, so it works before any server exists.
- Your PC is the art studio. C:\\GameDev already holds Blender, Hunyuan 3D, the image generator and Node.js, so nothing needs installing. Art threads run the pipeline there and commit finished assets to the repository.
- Your PC needs to be on, with the Claude desktop app open, while art is produced and for visual reviews on a real graphics card.

| Folder | Contents |
| --- | --- |
| `packages/sim` | The deterministic simulation. No graphics and no networking. |
| `packages/data` | Every unit, building and power as data, with validation. |
| `packages/protocol` | Message formats shared by browser and server. |
| `apps/client` | Renderer, interface, audio and input. |
| `apps/server` | Lobby, match rooms, accounts and database. |
| `tools/assets` | Blender scripts and the export pipeline. |
| `tools/balance` | The headless raid runner and the bots. |

## Testing and quality gates

| Gate | What it checks | When |
| --- | --- | --- |
| Simulation tests | The rules, determinism across machines, and replays that reproduce exactly | Every change |
| Balance runs | Win rates across units, defenses and layouts | Nightly, once content exists |
| Visual review | Screenshots and short captures from your PC's graphics card, compared with the approved reference | Every art or rendering change |
| Performance | Frame time and memory in a scripted four-raid finale | Every milestone |
| Multiplayer soak | Four bots playing full matches through the real server, with forced disconnects | Before each milestone closes |
| Playtest | You and friends play. Your notes outrank every other gate. | Every milestone |

Visual review needs your PC switched on with the Claude desktop app open, because the cloud machines have no graphics card.

## Risks

| Risk | Likelihood | What goes wrong | Response |
| --- | --- | --- | --- |
| Art falls short of the bar, especially heroes and animation | High | The game looks amateur | Finished reference corner first. Shader-led style. Small roster. Scripted buildings. For a hero that cannot reach the bar, a paid generator or a commissioned model, with your agreement. |
| Scope grows | High | The game is never finished | A fixed 1.0 content list. Expansions are parked by name. |
| Simulations drift apart | Medium | Players see different outcomes | Integer maths, a checksum every second, automatic resync and determinism tests from the first day. |
| Weak PCs struggle | Medium | Stutter | Quality presets, the WebGL 2 fallback and budgets checked every milestone. |
| Parallel threads collide | Medium | Lost or broken work | A repository with branches and reviews. Interfaces between workstreams agreed first. |
| Raiding and defending at once overwhelms players | Medium | Confusion and stress | Strong alerts, the picture-in-picture view and bots to learn against. If playtests demand it, raids move to shared raid windows. |
| three.js changes between releases | Medium | Rework after upgrades | Pin the version. Upgrade deliberately between milestones. |
| Asset licences | Low | Legal exposure | A licence log. Hunyuan 3D's licence is read and its terms met before public release. Audio comes only from sources that allow use in a released game. |
| Hidden-information cheating | Low among friends | Unfair ranked play | Server-only trap events before public ranked play. |

## Sources

All pages were opened on 27 November 2026.

- [Three.js in 2026: latest version and releases since r182](https://www.utsubo.com/blog/threejs-2026-what-changed), for the three.js version, features by release and WebGPU browser support
- [Rapier: determinism](https://rapier.rs/docs/user_guides/javascript/determinism)
- [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- [Fly.io resource pricing](https://docs.fly.io/about/pricing)
- [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Best AI 3D model generators for games](https://ai-game.dev/blog/best-ai-3d-model-generators-for-games)

Added on 27 November 2026 for the Google hosting plan:

- [Cloud Run pricing](https://cloud.google.com/run/pricing)
- [Cloud Run: using WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets)
- [Google Cloud free tier](https://docs.cloud.google.com/free)
- [Firebase pricing](https://firebase.google.com/pricing)
- *(One source about the owner's own subscription is left out of this public copy.)*
- The pipeline notes in C:\\GameDev on your PC, for the art tools and their limits
