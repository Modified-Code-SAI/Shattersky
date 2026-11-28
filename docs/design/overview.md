# Game design document and technical plan

Nov 27, 2026 · Austin

## The pitch

**Shattersky** (working title) is a live base-building and raiding game for 1 to 4 players, set on floating islands and played in full 3D in a desktop browser.

A fallen star shattered the world into islands that drift through an endless sky. Its fragments woke extraordinary powers in ordinary people. You are a Warden. You rule one island stronghold built around a Starheart crystal, you command a Paragon (a hero with superhero-scale powers), and you raid your rivals while they raid you.

The game keeps what makes the genre work and changes how it is played:

- **Your base is a puzzle you design.** Walls, defenses and hidden traps decide whether a raid breaks on your stronghold or tears through it.
- **Raids are short and decisive.** You choose where squads land and what they hit first, when to cast powers and where to send your Paragon. Troops then fight on their own.
- **Everything happens live.** Up to four players build, raid and defend in the same 20-minute match, in a free-for-all or as two teams of two.
- **Physics is part of the fight.** Shockwaves throw troops off the island edge, towers topple onto whatever stands beside them, and boulders fly on real arcs.

Everything in it is original: the world, the names, the heroes, the units, the art and the music.

## How a match plays

A standard match lasts 20 minutes and is won on Renown, the match score.

> *The design document shows this as a diagram. Here it is written out.*
>
> **A 20-minute match has three phases, and raids repeat through the last two.**

| Phase | Clock | What happens |
| --- | --- | --- |
| Founding | 0:00 to 2:00 | Truce. Nobody can raid. Lay out walls and defenses. Start your economy. |
| Open war | 2:00 to 16:00 | Raid any rival, any time. Grow from Ascension I to V. Defend live when raided. |
| Starfall | 16:00 to 20:00 | No shields. Double Renown. Buildings rebuild faster. Most Renown at 20:00 wins. |

A raid, start to finish:

1. **Pick a target.** Compare loot, shield and Renown.
2. **Scout, 15 s.** Fly over their base. Their layout locks.
3. **Assault, 2 min.** Land squads, cast powers, lead a hero.
4. **Aftermath.** Loot comes home. Target is shielded.

The skyship recharges for 60 s, then you can raid again.

Raids open after a two-minute truce. The last four minutes remove shields and double the score, so matches end on a climax.

- **Scoring.** Each raid earns up to three Sigils: one for destroying half the stronghold, one for destroying its Starheart, one for total ruin. Each Sigil is one Renown. A defender who concedes no Sigils earns one Renown.
- **Loot.** Raids steal Skystone, Aether and Starshards from the target's stores, and stolen resources feed your own growth. Destroyed buildings rebuild free within 40 seconds, so nobody is knocked out of a match.
- **Players.** Four-player free-for-all, two against two, one against one, or solo against computer-controlled Wardens. A quick match runs 12 minutes.
- **Teams.** In two against two, partners send each other reinforcements and can land in the same raid.

## What AAA quality means in a browser

A stylised look in the class of the best Nintendo-style games is achievable in a desktop browser. The limit is how much art we can produce to that standard, not what the browser can draw.

**What we can match**

- Lighting, shadows, water, clouds, particles and screen effects at the level of top stylised console games. All major desktop browsers now ship WebGPU, the modern graphics interface that makes this possible.
- 60 frames per second on a gaming PC with hundreds of animated troops on screen.
- Responsive real-time multiplayer for four players.

**What we cannot match, and how we respond**

| Limit | What it means | Our answer |
| --- | --- | --- |
| Art volume | A AAA studio has hundreds of artists. We have the AI modelling pipeline on your PC, scripted Blender work and procedural techniques. | A small roster finished to a high standard: 13 units, 4 Paragons and about 35 structures. |
| Character animation | Hand-animated heroes are the hardest thing to produce without animators. | Stylised proportions, motion libraries, physics-driven movement and extra iteration time on the four Paragons. |
| Download size | A browser game must load in seconds. It cannot install 80 GB. | Compressed models and textures that stream in the background, with a first load under about 60 MB. |
| Film-grade effects | Ray tracing and similar effects are not dependable in browsers. | A painterly style that does not need them. |
| Cinematics and voice acting | Out of reach at film quality. | Short in-game hero moments and brief voiced lines. |

**How we protect the quality bar**

We build one finished corner of the game first: one island, a few buildings, three units and one Paragon at final visual quality. You approve that look before we produce the rest, and nothing ships below it.

## Your decisions

Six choices shape the build. You answered all six on 27 November 2026, and your answers are in the last column.

| # | Decision | My recommendation | Why | Your answer |
| --- | --- | --- | --- | --- |
| 1 | When to create the GitHub repository | Now, before the build starts. An empty repository is enough. | Several threads will build in parallel. They need one shared, versioned home or they overwrite each other. It is also the backup. Free GitHub Pages needs a public repository; a private one needs GitHub Pro. | **Done.** You created [Modified-Code-SAI/Shattersky](https://github.com/Modified-Code-SAI/Shattersky) on 27 November 2026. It is public, so free GitHub Pages works. |
| 2 | How your base persists | Every match starts fair. Your account keeps your stronghold blueprints, unlocks, rank and cosmetics. A base that grows over weeks and can be raided offline comes as an expansion after 1.0. | Bases that grow for weeks make live matches unfair between friends who play different amounts. | **Approved.** Saved data lives in Firebase on your Google Cloud account. |
| 3 | Where the game server runs once we go online | One small always-on server at about $2 to $7 a month. The game itself still loads from GitHub Pages. | Pages only hands out files. Live matches and accounts need a program running somewhere. A free option exists (Cloudflare) with more engineering limits. No host is needed while we test on your PC. | **Google Cloud.** Live matches run on Cloud Run, and accounts and saved data on Firebase. The expected cost sits inside your monthly credits. See the Technical plan. |
| 4 | Paid tools for art and audio | About $40 to $60 a month during production: one 3D generation service and one audio service. | Paid plans give full usage rights and far better output. A zero-cost route exists (scripted Blender work and free asset packs) but looks less distinctive. | **No paid tools.** 3D art comes from the pipeline on your PC in C:\\GameDev (Hunyuan 3D and Blender). Audio is free sources only, plus anything you record. |
| 5 | How much you control in a raid | Troops fight on their own. You steer your Paragon directly and trigger every power. | It keeps the genre's skill of planning and timing, and adds the hero fantasy you asked for. | **Approved.** You also asked to tell a unit where to attack. When you land a squad you can now point it at a first target. After that it follows its own instincts. |
| 6 | The name | Shattersky as the working title. | A quick search found no existing game under that name. It needs a proper trademark check before any public release. | **Approved** as the working title. |

One more item: the live Blender connection asked a question on your PC again on 27 November and got no answer. It only works while Blender is open there. It does not block anything, because the asset pipeline in C:\\GameDev runs Blender in the background by script.

## Where the detail lives

- Genre research covers how the reference game works and what we keep, change and drop.
- Game design is the full design: match rules, economy, every building, unit, hero and power.
- Technical plan explains the engine, multiplayer, physics, hosting and how art and audio get made.
- Build plan lists the milestones and the workstreams that separate threads will take.
