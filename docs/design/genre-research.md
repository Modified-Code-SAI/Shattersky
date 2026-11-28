# Genre research: how base-raiding games work

Clash of Clans runs on one loop: collect, build, train, raid, upgrade. This tab records how each system in the reference game works and what Shattersky takes from it. Mechanics without a link are described from long-standing public knowledge of the game.

## The core loop

1. **Collect.** Collector buildings produce resources around the clock.
2. **Build.** Resources buy buildings and upgrades. A small number of builders limits how many run at once, and each takes real time.
3. **Train.** Army buildings produce troops, spells and heroes within a capacity limit.
4. **Raid.** A three-minute attack on another player's village wins loot and trophies.
5. **Upgrade.** Loot funds the next upgrades, which make the village a richer target.

The tension that powers the loop: everything you own is both your progress and someone else's loot.

## Economy

- **Three resources with different jobs.** Gold pays mainly for defenses and walls. Elixir pays for army buildings and research. Dark Elixir arrives mid-game and pays for heroes and special troops. A premium currency, Gems, skips timers.
- **Collectors and storages.** Collectors fill slowly and hold little. Storages hold the bank. Both can be looted, under different rules.
- **Builders are the real bottleneck.** There are five or six, and each is locked to one upgrade for hours or days.
- **Timers stretch with level.** Seconds at the start and many days near the top. Timers are both the business model (pay to skip) and the reason to return (something has finished).
- **The trend is toward less waiting.** Supercell first removed the cost of training troops. In March 2025 it removed training time entirely, so players can attack as often as they like. It reported that removing costs had led to more varied attacks and more enjoyment ([Supercell, March 2025](https://supercell.com/en/games/clashofclans/blog/news/troop-training-the-wait-is-over/)).

**Lesson for us.** The waiting was never the fun. The cycle of plan, raid and improve is.

## Progression

- **The Town Hall gates everything.** Its level decides which buildings exist, how many, and how far they upgrade. The game now runs to Town Hall 18.
- **Rushing is punished.** A player who upgrades the Town Hall before the defenses faces stronger attackers behind weak walls.
- **Parallel tracks.** A laboratory upgrades troops, heroes level separately, walls soak up spare resources, and side modes add their own ladders.

## Defense roles

| Role | Behaviour | Punishes |
| --- | --- | --- |
| Point defense | Cheap, fast, single target, ground only | Lone units |
| Ground-and-air tower | Long range, single target | Light flyers |
| Mortar | Slow arcing splash with a blind spot | Massed weak troops |
| Anti-air | Heavy single shots at flyers only | Air armies |
| Splash caster | Short range, hits groups on the ground and in the air | Swarms near storage |
| Hidden turret | Invisible until attackers come close | Plans built on visible defenses |
| Air pusher | A wind that shoves flyers back | Slow air units |
| Long-range repeater | Covers most of the base and needs reloading | Sustained pushes |
| Ramp-up beam | Damage climbs on one target, or splits across several | Tanks and heroes, or swarms |
| Base-wide artillery | Wakes once enough troops are deployed | All-in mass attacks |
| Traps | Hidden bombs, springs, air mines, tornadoes, summoned defenders | Predictable pathing |
| Walls | Shape paths. Troops attack them only when blocked. | Ground armies without a breach plan |
| Reinforcement building | Holds troops donated by clanmates, which defend | The first troops in |

## Army roles

| Role | Behaviour | Typical use |
| --- | --- | --- |
| Cheap melee | Attacks the nearest building | Distraction and clean-up |
| Cheap ranged | Shoots over walls | Clean-up behind tanks |
| Tank | Targets defenses and soaks fire | Front line |
| Looter | Targets resource buildings for double damage | Farming |
| Wall breaker | Targets walls | Opening compartments |
| Air bomber | A slow flyer that targets defenses | Air attacks |
| Splash caster | Fragile, high damage | Behind tanks |
| Healer | Flies and heals ground troops | Sustaining a hero push |
| Heavy flyer | Splash breath | The core of air armies |
| Heavy armour | Huge single-target damage | Breaking the core |
| Wall bypassers | Jump, tunnel or ride over walls | Ignoring the wall puzzle |
| Summoners | Spawn extra bodies | Overwhelming single-target defenses |
| Siege machines | Carry clan troops toward the Town Hall | Delivering reinforcements into the core |
| Spells | Damage, heal, rage, jump, freeze, haste, poison, quake, invisibility | Timing windows |
| Heroes | Persistent units with an activated ability and equipment | The centrepiece of most attacks |

Every unit has a housing-space cost, so an army is a budget.

## How a raid works

- **Scout, then commit.** The attacker gets 30 seconds to study the village and then 3 minutes to attack ([Clash of Clans Wiki](https://clashofclans.fandom.com/wiki/Raids)).
- **Deploy at the edge.** Troops can be placed anywhere outside the zone around buildings. Once placed, they cannot be controlled.
- **Troops think for themselves.** Each goes to the nearest building of the kind it prefers and picks again when that falls. Walls are attacked only when the path is blocked. Defending troops and heroes pull attention.
- **Three stars.** One for 50% destruction, one for the Town Hall and one for 100%. Walls and traps do not count toward the percentage.
- **Loot and aftermath.** Loot is taken as storages and collectors fall. A defender who loses enough gets a shield and can take revenge within 12 hours.

## Attack strategy

- **Funnelling.** Clear the outer buildings on both flanks first, so the main force walks into the core instead of circling the outside.
- **Sequencing.** Tanks first, damage dealers behind, and the wall breach timed so nobody stalls.
- **Baiting.** Pull out and kill the defending reinforcements before the real attack.
- **Spell timing.** Rage in the core, freeze on the most dangerous defense, heal where splash damage lands.
- **Reading the base.** Weak anti-air invites an air attack. Exposed storage invites looters.
- **The clock.** Three minutes is tight. Slow armies fail on time, not on strength.

## Defense strategy

- **Core or spread.** Protect the Town Hall deep in the core, or spread buildings wide to deny the 50% star.
- **Compartments.** Many walled cells, so one breach does not open the whole base.
- **Coverage.** Splash defenses near storage, anti-air well inside, point defenses on the rim.
- **Trap logic.** Traps go where specific troops must walk, such as between two defenses.
- **Anti-funnel shapes.** Asymmetry, dead zones and bait buildings pull troops off course.
- **Purpose-built layouts.** Different bases protect loot, trophies or war stars.

## Matchmaking, trophies and shields

- Opponents are matched mainly by Town Hall level. The game now separates casual battles from Ranked Battles ([Clash of Clans Wiki](https://clashofclans.fandom.com/wiki/Raids)).
- Trophies rise with wins and fall with defenses. Leagues add bonus loot, paid in full at 70% destruction.
- A shield follows an attack that takes at least 30% of the available loot.
- Even with a vast player base the game can run out of bases to attack, so it serves snapshots of real bases ([Supercell, March 2025](https://supercell.com/en/games/clashofclans/blog/news/troop-training-the-wait-is-over/)).

**Lesson for us.** With four players we cannot rely on a pool of strangers. Live rivals, bots and a handcrafted campaign fill that role.

## Clans

- A clan holds up to 50 players who chat and donate troops to each other.
- Clan Wars pair two clans. Each member gets two attacks, and total stars decide the war.
- Monthly leagues, clan-wide task events and a shared clan base add group goals.
- Social obligation is the genre's strongest retention force. People log in because their clan is counting on them.

## Pacing and retention hooks

| Hook | How it works |
| --- | --- |
| Nested loops | A three-minute raid inside upgrades that take days |
| Always something finishing | Builders, research and collectors all complete on their own clocks |
| Loss aversion | Unspent loot can be stolen, and shields run out |
| Daily and seasonal goals | A daily star bonus, a season pass and rotating events |
| Visible mastery | Three-star attacks, replays and pride in a base design |
| Social duty | War attacks owed to the clan |
| Fresh content | New Town Hall levels, troops and defenses arrive regularly |

## What we keep, change and drop

| System | In the reference game | In Shattersky |
| --- | --- | --- |
| The base as a puzzle | The heart of the game | Kept |
| Autonomous troops with preferences | The heart of every raid | Kept, plus direct control of one hero |
| Three-step raid result | Stars | Kept as Sigils, feeding a live score |
| Loot from storage | A percentage with caps | Kept, simplified and transferred live |
| Upgrade timers and paid skips | Hours to days, monetised | Dropped. Progress is compressed into a 20-minute match. |
| Who you raid | Offline strangers | Live rivals who can respond |
| Defending | Passive | Active, with defender powers and a hero at home |
| Shields | Hours | Seconds |
| Clans and donations | Up to 50 players | Two-player teams with reinforcements |
| Trophies and leagues | Trophy count | Skill rating and leagues |
| Long-term growth | Years of upgrades | Unlocks, blueprints and cosmetics. A long-term base mode is a planned expansion. |
| Combat physics | A flat field | Mass, knockback, edges, toppling and wind |
| Names, characters, art, music, layouts | Supercell's own | None reused |

## Sources

Both pages were opened on 27 November 2026.

- [Troop Training: The Wait is OVER!](https://supercell.com/en/games/clashofclans/blog/news/troop-training-the-wait-is-over/), Supercell, 11 March 2025
- [Multiplayer Battles](https://clashofclans.fandom.com/wiki/Raids), Clash of Clans Wiki
