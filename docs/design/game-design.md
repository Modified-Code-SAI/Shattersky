# Game design: Shattersky

Shattersky is a 20-minute live match in which up to four Wardens build island strongholds and raid each other with autonomous squads, spells and one directly controlled hero. This tab is the full design for version 1.0. Every number is a starting value to be tuned in playtests.

## Design pillars

1. **A base is a puzzle with an author.** Every stronghold is one player's answer to the question "how will they attack me?" Every raid is an attempt to solve it.
2. **Plan, land, commit.** Skill lives in reading a base, choosing where and when squads land, and timing powers. Troops are not micromanaged.
3. **Everyone is live.** Attack and defense happen at once, against people who can respond.
4. **Physics you can plan around.** Mass, momentum, wind and gravity follow consistent rules. Knocking troops off an island is a tactic, not luck.
5. **Heroes feel super.** One Paragon per player, steered directly, with powers that visibly change a fight.
6. **Nobody is eliminated.** Strongholds rebuild, scores swing and the finale counts double.
7. **Readable beauty.** A player understands the battlefield at a glance from any camera angle.

## World and tone

The Shattersky is a world of drifting islands around the wound where a star fell. Shards of that star still rain down. They carry Aether, a liquid light that powers machines, spells and people.

- **Wardens** are the players. Each holds one island stronghold bonded to a **Starheart**, a great crystal grown from a star shard. The Starheart knits back whatever is destroyed, which is why strongholds recover after raids.
- **Paragons** are people the starlight changed. Each has one extraordinary power in the spirit of comic-book heroes, set in a fantasy world.
- **Skyfall raids.** Raiders launch from a skyship and land as comets around the enemy rim.
- **Tone.** Bright, adventurous and a little mischievous. Wardens raid for shards and renown. Beaten troops are flung, stunned or sent home in a puff of starlight. Nothing is grim.

Three island biomes ship in 1.0 as cosmetic choices: Highmeadow (grass and waterfalls), Emberreach (volcanic rock and forge light) and Frosthollow (snow and aurora).

## Modes

| Mode | Players | Notes |
| --- | --- | --- |
| Free-for-all | 3 or 4 | Everyone raids everyone. The core mode. |
| Duel | 2 | One against one. |
| Teams | 2 v 2 | Shared Renown, reinforcements and joint raids. |
| Skirmish | 1 plus computer Wardens | Any mode above against bots at three difficulty levels. Bots also fill empty seats. |
| Campaign | 1 | 30 handcrafted strongholds to raid, each scored 0 to 3 Sigils. It teaches the game. |
| Proving ground | 1 or friends | Raid your own blueprint or a friend's with nothing at stake. |

## Match structure

A standard match is 20 minutes and a quick match is 12. Both have the same three phases.

| Phase | Standard | Quick | Rules |
| --- | --- | --- | --- |
| Founding | 0:00 to 2:00 | 0:00 to 1:00 | Truce. Build and train. |
| Open war | 2:00 to 16:00 | 1:00 to 9:30 | Raids allowed. Shields apply. |
| Starfall | 16:00 to 20:00 | 9:30 to 12:00 | No shields. Renown doubled. Rebuild time and skyship recharge halved. |

**Renown decides the match.**

- 1 Renown per Sigil earned in a raid, to a maximum of 3 per raid.
- 1 Renown to a defender who concedes no Sigils.
- 1 bonus Renown for earning two or more Sigils against the current leader.
- Ties break on total destruction dealt, then on loot taken.

**Shields and fairness.**

- A stronghold can be under only one raid at a time.
- After a raid the target gets an Aegis shield: 30 seconds per Sigil conceded, with a minimum of 20 seconds.
- Loot on offer scales with what the target holds, so the richest Warden is the best target.
- The leader bonus and the shield together stop three players from farming the weakest.
- A bot takes over a disconnected seat after 20 seconds. The player can rejoin at any time.

## Economy

Three resources drive every choice. There is no premium currency and nothing is for sale.

| Resource | Made by | Stored in | Spent on |
| --- | --- | --- | --- |
| Skystone | Quarries | Stone Vaults, Starheart | Buildings, defenses, walls, upgrades, re-arming traps |
| Aether | Aether Wells | Aether Cisterns, Starheart | Squads, Invocations, research, defender powers |
| Starshards | A slow trickle from the Starheart, Sigils earned, and theft from rivals | Shard Reliquary | Ascension IV and V, top-tier units, Paragon ultimates |

- **Collectors feed storage automatically.** Full storage wastes production, so a rich Warden must spend or become a target.
- **Wisps are your builders.** You start with two, gain a third at Ascension II and a fourth at Ascension IV. Each build or upgrade occupies one Wisp for 5 to 45 seconds.
- **Structure levels** run from 1 to your current Ascension tier. A structure changes its look at levels 1, 3 and 5.
- **The Research Spire** upgrades one unit type or Invocation at a time, up to your tier.

## Ascension

Upgrading the Starheart raises your Ascension tier, and the tier unlocks everything else. Ascending early buys stronger tools but leaves less for defenses. That is the greed-versus-safety choice the genre is built on.

| Tier | Typical time | New units | New defenses and traps | Other unlocks | Army capacity | Structure limit |
| --- | --- | --- | --- | --- | --- | --- |
| I | Start | Kindlings, Glintshots | Bolt Turret, Watchspire, walls, Snapmines | Paragon with first power | 20 | 18 |
| II | 2:30 | Cragbacks, Magpies, Tuskrams | Cometcaster, Stormpiercer, Launch Plates | Invocation Forge (Starstrike, Mending Light), second Paragon power, third Wisp | 35 | 28 |
| III | 6:00 | Flarecasters, Thunder Mantas, Vaulters | Prism Tower, Ambush Coil, Gale Horn, Skyburst Mines, Great Charges | Garrison Hall, Battle Hymn, Lightstep, Paragon ultimate | 50 | 38 |
| IV | 10:00 | Mendwings, Phasewalkers, Skywhale | Aether Repeater, Repulsor Pylon, Sunlance, Whirlwind Snares | Stasis, Tremor, fourth Wisp, Starheart pulse weapon | 70 | 48 |
| V | 14:00 | Colossus, Siege Tortoise | Shard Scatterer, Star Orrery, Phantom Cages | Gust, Veil | 90 | 58 |

Typical times assume a player who invests steadily. Ascending takes 30 to 60 seconds.

## The stronghold

Each stronghold sits on a round island about 44 tiles across. Structures snap to a grid: walls take one tile, most buildings 2 by 2 or 3 by 3, and the Starheart 4 by 4. The outer ring is the landing zone, where nothing can be built. Island edges are real. Anything pushed past the rim falls and is out of the fight.

### Economy and army buildings

| Building | Purpose |
| --- | --- |
| Starheart | The core. Sets your Ascension tier, stores some of every resource and rebuilds the stronghold. Its fall is one Sigil. |
| Quarry | Produces Skystone. |
| Aether Well | Produces Aether. |
| Stone Vault | Stores Skystone. Lootable. |
| Aether Cistern | Stores Aether. Lootable. |
| Shard Reliquary | Stores Starshards. One per stronghold. The prize target. |
| War Hall | Trains squads. Its level sets which units are available. |
| Muster Field | Sets army capacity. Trained squads stand here, visible to scouts. |
| Sky Dock | Launches raids. Higher levels shorten the skyship recharge. |
| Invocation Forge | Prepares Invocations. Its level sets how many you carry, from 2 to 5. |
| Paragon Sanctum | Home of your Paragon. Revives a fallen Paragon in 45 seconds. |
| Research Spire | Upgrades unit types and Invocations during the match. |
| Wisp Lodge | Houses your builder Wisps. |
| Garrison Hall | Holds defending squads, yours or an ally's, which sally out when raiders come close. |

### Defenses

| Defense | Hits | Behaviour | Strong against | Weak against |
| --- | --- | --- | --- | --- |
| Bolt Turret | Ground | Fast single shots. Cheap. | Lone raiders | Swarms, tanks |
| Watchspire | Ground and air | Long-range single shots | Light flyers, ranged squads | Tanks |
| Cometcaster | Ground | Slow arcing boulders with splash and knockback. Blind spot up close. | Packed swarms | Fast units, anything adjacent |
| Stormpiercer | Air | Heavy single bolts | Thunder Mantas, Skywhales | Ground armies |
| Prism Tower | Ground and air | Short-range beam that splits across a group | Swarms near storage | Long-range units |
| Ambush Coil | Ground and air | Hidden until raiders come close, then chain lightning | Careless pathing | Cheap scouts sent first |
| Gale Horn | Air and light ground units | A wind cone aimed when built. Shoves units back. | Slow flyers, light squads near the rim | Heavy units |
| Aether Repeater | Ground, or ground and air at shorter range | Very long range, rapid fire. Burns Aether. | Sustained pushes | An empty Aether store, Stasis |
| Repulsor Pylon | Ground | A shockwave every few seconds that throws troops outward | Melee clusters, anything near an edge | Colossus, flyers |
| Sunlance | Ground and air | A beam that grows stronger on one target, or a split mode across five | Tanks and Paragons in single mode, swarms in split mode | The opposite of its chosen mode |
| Shard Scatterer | Ground and air | A cone burst of shrapnel | Groups hiding behind a tank | Spread-out armies |
| Star Orrery | Ground | Wakes after 40 army capacity has landed, then calls star-rain on the densest group anywhere | All-in mass landings | Staggered landings, small raids |

### Traps and walls

| Trap | Effect |
| --- | --- |
| Snapmine | A small blast against ground troops. |
| Launch Plate | Flings light troops into the air in a direction you choose. Near the rim it throws them off the island. |
| Skyburst Mine | A blast against flyers. |
| Great Charge | A large blast with heavy knockback. |
| Whirlwind Snare | Pulls nearby troops into a vortex and holds them for a few seconds. |
| Phantom Cage | Releases spectral defenders. |

Traps are invisible to raiders until sprung. Re-arming one costs a little Skystone.

Walls come as segments that join automatically, with gates that let your own units through. Ground troops path around walls and attack them only when the detour is too long. Tall structures topple when destroyed and crush whatever stands in their fall line, walls included.

## The army

Units are trained and landed in squads, so one click places a meaningful force. Every unit has one clear job and one clear fear.

| Unit | Squad size | Capacity | Role | Seeks | Special rule | Fears |
| --- | --- | --- | --- | --- | --- | --- |
| Kindling | 5 | 5 | Melee swarm | Nearest structure | Cheap and fast | Splash damage |
| Glintshot | 4 | 4 | Ranged | Nearest structure | Shoots over walls | Cometcasters |
| Cragback | 1 | 5 | Tank | Defenses | Heavy. Resists knockback. | Sunlance |
| Magpie | 4 | 4 | Looter | Resource buildings | Double damage to them. Very fast. | Any defense in range |
| Tuskram | 1 | 3 | Wall breaker | Walls | Damage grows with the length of its charge | Snapmines, garrison squads |
| Thunder Manta | 1 | 5 | Air bomber | Defenses | Slow. Drops blast eggs. | Stormpiercer, Gale Horn |
| Flarecaster | 1 | 4 | Splash caster | Nearest structure | Blast with light knockback | Bolt Turrets, Ambush Coils |
| Vaulter | 1 | 5 | Wall jumper | Defenses | Leaps walls | Great Charges, Launch Plates |
| Mendwing | 1 | 10 | Flying healer | Wounded ground allies | Does not attack | Stormpiercer, Skyburst Mines |
| Phasewalker | 1 | 6 | Infiltrator | Nearest structure | Blinks through walls | Prism Tower |
| Skywhale | 1 | 20 | Heavy flyer | Nearest structure | Breath hits a cone | Stormpiercer |
| Colossus | 1 | 25 | Heavy armour | Nearest structure | Immune to knockback and Launch Plates | Sunlance |
| Siege Tortoise | 1 | Siege slot | Siege | Starheart | Walks through walls. Releases a carried squad when it falls. | Sunlance, Star Orrery |

## Invocations

Invocations are the Warden's spells, cast anywhere during a raid. You carry 2 to 5, depending on your Invocation Forge.

| Invocation | Effect | Tier |
| --- | --- | --- |
| Starstrike | A falling shard: damage and a knockback crater | II |
| Mending Light | A zone that heals your troops | II |
| Battle Hymn | A zone that raises damage and speed | III |
| Lightstep | A low-gravity zone in which ground troops bound over walls | III |
| Stasis | Freezes defenses in a zone for 4 seconds | IV |
| Tremor | Damages structures by a share of their health and cracks walls | IV |
| Gust | A wind you aim. It pushes troops along and deflects projectiles. | V |
| Veil | Hides troops in a zone from defenses | V |

## Paragons

Each Warden brings one Paragon into a match and steers it directly with move and attack orders. A Paragon fights from the first minute, gains its second power at Ascension II and its ultimate at Ascension III.

Sending your Paragon on a raid leaves your stronghold without it. That is the central risk decision of every match.

| Paragon | Archetype | First power | Second power | Ultimate | When defending at home |
| --- | --- | --- | --- | --- | --- |
| Orrin Vale, the Mountain | Titan bruiser | Boulder Hurl: throws a rock that smashes a line of walls | Ground Slam: a shockwave that throws enemies back | Titanform: triples in size for 12 seconds and walks through walls | Hurls raiders off the island |
| Vessa Kirin, Stormstride | Lightning speedster | Lightning Dash: streaks through a line and stuns what it hits | Static Field: slows the fire rate of nearby defenses | Tempest Run: strikes up to ten targets across the base in seconds | Reaches any landing within a second |
| Isolde Wren, the Weightless | Gravity mage | Gravity Well: drags troops and projectiles to a point | Hurl: lifts the wreckage of a fallen building and throws it | Skyfall: pulls down a floating boulder for a huge crater | Clumps raiders together for splash defenses |
| Sol Maren, Daybreak | Light guardian | Hardlight Wall: a barrier that blocks shots for 6 seconds | Radiance: a healing pulse | Dawnbreak: nearby allies cannot be harmed for 4 seconds and defenses are dazzled | Shields a chosen building |

A fallen Paragon revives at the Sanctum after 45 seconds. A fifth Paragon, a shapeshifter, is the first planned addition after 1.0.

All four are original characters. None borrows a name, costume, emblem or signature move from an existing hero.

## Raid rules

1. **Target.** The sky chart shows each rival's Renown, shield, visible army and the loot on offer.
2. **Scout, 15 seconds.** Your camera flies to their island. You see everything except traps, Ambush Coils and the contents of the Garrison Hall. The target's layout locks the moment scouting begins, and the target hears a horn.
3. **Assault, up to 120 seconds.** Pick a squad card, then click anywhere in the landing ring to drop it. Squads land as comets after a one-second fall. Drag from the landing point to a building or a spot to give the squad a first target. Cast Invocations anywhere. Order your Paragon with a right click.
4. **End.** The raid ends on time, on total ruin, when no raiders remain, or when you sound the retreat.

**Troop behaviour.** A squad that was given a first target goes there and attacks it first. Otherwise, and afterwards, each unit walks to the nearest structure of the kind it seeks and attacks it. When that falls, it picks the next. Defending squads and an enemy Paragon draw the attention of whatever they attack. Walls are attacked only when going around costs too much.

**Sigils.** Breach: half the structures destroyed. Heartfall: the Starheart destroyed. Ruin: everything destroyed. Walls and traps do not count toward the percentage.

**Loot.** Each store that falls gives up a share of what it holds. A raid that destroys every store takes 20% of the target's Skystone and Aether and 10% of its Starshards. Loot is banked the moment a store falls.

**Survivors.** Troops alive at the end fly home wounded and heal over 30 seconds. Troops that fall are lost. Retreating early saves an army from a failing raid.

**Aftermath.** Destroyed structures rebuild free in 20 to 40 seconds, the Starheart first. Traps need re-arming. The target gains its Aegis shield. Your skyship recharges for 60 seconds.

## Defending live

Being raided is active play, not a notification.

- Your defenses and garrison fight on their own.
- You steer your Paragon if it is home.
- You have three Warden powers, paid in Aether, each on a cooldown.

| Warden power | Effect |
| --- | --- |
| Mend | Repairs one structure by 40% over 5 seconds |
| Ward | One structure cannot be harmed for 4 seconds |
| Thunderclap | Stuns raiders in a small circle for 1.5 seconds |

- You cannot build or move structures while under raid.
- A horn, a screen-edge marker and the Space key bring you home from your own raid in an instant.

You can be raiding and raided at the same moment. Deciding where to look is part of the game.

## Team play

- Renown is shared between partners.
- Partners send squads to each other's Garrison Hall and Siege Tortoise.
- Partners can land in the same raid. Each may land up to half their army capacity, and it counts as one raid.
- Partners can cast Warden powers on each other's stronghold.

## Physics as gameplay

Physics follows fixed rules that both players can learn and exploit. All of it is computed identically for every player, so outcomes never differ between screens and replays are exact.

| Mechanic | Rule | Why it matters |
| --- | --- | --- |
| Mass and knockback | Every unit has a mass. Blasts push light units far and heavy units barely. | Kindlings scatter. A Colossus holds the line. |
| The rim | Any unit pushed past the island edge falls and is out of the raid. | Defenders put Repulsors and Launch Plates near edges. Attackers avoid landing light squads beside them. |
| Ballistic shots | Boulders and thrown rocks fly real arcs and take time to land. | Fast units outrun them. Slow clumps do not. |
| Toppling | A tall structure falls away from the blow that destroyed it and crushes units and walls in its path. | Attackers can fell a tower through a wall. Defenders space tall towers with care. |
| Momentum | A Tuskram's damage grows with its run-up. | Landing distance matters. |
| Low gravity | Lightstep zones let ground troops bound over walls. | A spell that changes movement, not numbers. |
| Wind | Gale Horns and Gust push units and bend projectiles. | Air raids must respect wind direction. |
| Gravity wells | Isolde's well and the Whirlwind Snare drag units together. | Either side can set up splash damage. |

## Game feel

- Comet landings shake the ground and throw dust.
- Big impacts get a brief hit-pause, camera shake scaled by distance, and debris that bounces and settles.
- Destroyed buildings break along authored fracture lines. Rubble glows as the Starheart knits it back.
- Beaten troops tumble as ragdolls and vanish in a puff of starlight.
- Every power has a clear wind-up, strike and afterglow, so both players can read it.

## Camera and controls

The camera orbits freely. It zooms from a near view over your Paragon's shoulder out to the whole island, and tilts as it zooms. Buildings between the camera and the cursor fade so nothing hides the fight.

| Action | Default input |
| --- | --- |
| Pan | W A S D or the screen edges |
| Rotate | Q and E, or drag with the middle button |
| Zoom | Mouse wheel |
| Pick a building, squad card or power | Click it, or number keys 1 to 9 |
| Place, land or cast | Left click. Drag to paint walls. When landing a squad, drag to point it at a first target. Hold Shift and drag to land several squads in a line. |
| Order the Paragon | Right click to move or attack |
| Paragon powers | F, G and R |
| Invocations | Z, X, C, V, B |
| Warden powers | T, Y, U |
| Jump to the latest alert | Space |
| Swap between home and your raid | Tab |

Every key can be rebound.

## Interface

- **Top bar.** Resources, Ascension tier, match clock and phase, and every player's Renown.
- **Sky chart.** Each rival with shield timer and loot on offer. One click starts a scout.
- **Build drawer.** Buildings by category, plus a "Build next" button that places the next piece of your saved blueprint.
- **Raid deck.** Squad cards with counts, Invocations, Paragon portrait with cooldowns, raid clock, Sigils earned and loot taken.
- **Alerts.** A horn and a screen-edge marker when you are scouted, and a small live view of your stronghold while you are away.
- **After the match.** Scoreboard, awards and a replay of the best raid.
- **First session.** A ten-minute guided match against a bot, then the campaign.
- **Accessibility.** Team colours paired with emblems, rebindable keys, scalable text, sliders for screen shake and flashes, and subtitles for every voice line.

## What persists between sessions

Your account carries everything except raw power. Inside a competitive match, every Warden starts equal.

| System | What it holds |
| --- | --- |
| Account | Warden name, banner, friends, match history and statistics. |
| Blueprints | Your stronghold layouts, one per Ascension tier, edited in peace outside matches. In a match, "Build next" follows your blueprint, and you can still move anything by hand. |
| Home Hold | Your own island on the main menu: your tier V blueprint fully built, with your trophies and cosmetics. Friends can visit and test-raid it. |
| Codex | Units, defenses, Invocations and Paragons unlock as you play. Everything is earned and nothing is sold. Unlocks add options, never bigger numbers. Private matches can switch everything on. |
| Rating and leagues | A skill rating per mode drives matchmaking and your league: Ember, Iron, Silver, Gold, Aurora, Zenith. |
| Quests and seasons | Daily and weekly quests, and a free seasonal track that grants cosmetics. |
| Campaign | Sigils earned on each of the 30 campaign strongholds. |
| Replays | Every match can be rewatched from any camera. A replay stores only the players' commands, so it is a few kilobytes. |

**Planned expansion: the Long War.** A persistent mode in which your Home Hold grows over days, gathers resources while you are away and can be raided offline, the way the reference game works. It reuses the same raid rules and content. This is decision 2 on the Overview tab.

## Art direction

The look is painterly storybook heroism: hand-painted colour, soft toon shading, strong silhouettes and light used as magic.

- **Shapes.** Chunky, exaggerated proportions. Every unit reads as a silhouette from the highest zoom. Buildings lean and bulge slightly, and nothing is perfectly straight.
- **Colour.** Each biome has a restrained palette. Saturated colour is reserved for team colours, Aether glow and danger.
- **Team identity.** Banners, roofs and trims take the player's colour and emblem.
- **Light.** One warm sun, cool sky fill, soft shadows, glowing Aether and light shafts through cloud. The sun moves with the match: morning at the start, golden hour in Open war, and a meteor-streaked dusk for Starfall.
- **Motion.** Nothing is still. Banners, grass, waterfalls, drifting cloud, idle troops and floating rocks all move.
- **Effects.** Each power has its own colour and shape so players read it at once: amber stone for Orrin, blue-white arcs for Vessa, violet distortion for Isolde, gold hard-edged light for Sol.
- **Finish.** The standard of finish is the best Nintendo-style adventure games: clean, bright and cohesive. We match the standard, not anyone's designs.

## Audio direction

- **Music.** An orchestral score with a theme for each Paragon. Layers follow play: calm while building, tense when scouted, full during an assault, choir and drums for Starfall.
- **Sound.** Heavy, satisfying impacts. Each defense has its own audio signature, so you can hear what is firing. Sound is positioned in 3D around the camera.
- **Signals.** One horn for being scouted, another for a landing, and a chime for each Sigil.
- **Voice.** Short lines for each Paragon and for the match announcer.

## Content in 1.0

| Category | Count |
| --- | --- |
| Units | 13 |
| Paragons | 4 |
| Invocations | 8 |
| Defenses | 12 |
| Traps | 6 |
| Economy and army buildings | 14 |
| Island biomes | 3 |
| Modes | 6 |
| Campaign strongholds | 30 |
| Bot difficulty levels | 3 |

## Balance method

- Every unit and defense is costed from one baseline: damage per second and health per point of army capacity.
- Thousands of automated raids run between bot attackers and stored layouts. No unit, defense or layout pattern may win more than 55% across the field.
- Live playtests then tune what numbers cannot: feel, clarity and fun.

## Originality rules

1. No name, character, building design, layout, icon, sound or music from Clash of Clans or any other game.
2. No recognisable superhero from comics or film: no borrowed names, costumes, emblems or signature moves.
3. Shared genre mechanics are fair to use: grids, walls, autonomous troops, three-step raid results, loot and shields.
4. Every generated or purchased asset has its licence checked and logged before it enters the game.
5. The final title gets a trademark search before any public release.
