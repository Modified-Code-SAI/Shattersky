# Balance and bots

How Shattersky's numbers are tested, and how its computer Wardens play. The code is
in `tools/balance`. It runs with no graphics, and everything in it except the two
command-line tools also runs in a browser.

The design's rule is short: **no unit, defense or layout pattern may win more than
55% across the field**, measured over thousands of automated raids. This page says
what that means here, how to run those raids, and how to read the answer.

## The short version

```
pnpm balance                  play the field and print who wins too often
pnpm balance --seeds 12       more variations of each stronghold, for a steadier answer
pnpm balance --bot master     the strongest raider (several minutes)
pnpm balance --troops-only    no Paragons, Invocations or Warden powers
pnpm balance --paragons home  every raid with a Paragon at the stronghold only
pnpm balance --paragon vessaKirin
                              every Paragon is this one, to judge one against another
pnpm balance --invocations tremor,stasis
                              only these Invocations are in the game, to judge one pair
pnpm balance --no-traps       strongholds without any traps
pnpm balance --no-duels       leave out the defense duels: quicker, for judging units
pnpm balance --without thunderManta
                              leave a unit out of every army, to judge the others
pnpm balance --set units.glintshot.levels.0.hp=40
                              try a number without editing the data
pnpm balance --gate           exit with an error when the 55% rule is surely broken
```

The same options always print the same report, on any machine.

## The pieces

| Piece               | Where                                 | What it is                                                             |
| ------------------- | ------------------------------------- | ---------------------------------------------------------------------- |
| Raid runner         | `src/raid.ts`                         | Plays a raid with no graphics and reports what happened                |
| The bots            | `src/bots/`                           | A computer Warden: its attack, its defense, its stronghold, its match  |
| Stronghold patterns | `src/layouts/`                        | Six ways to lay out a stronghold, and the check that a layout is legal |
| The field           | `src/balance/field.ts`                | Every raid a balance run plays                                         |
| The reading         | `src/balance/analyse.ts`, `report.ts` | Win rates, findings and the printed report                             |

Everything is exported from `@shattersky/balance`.

## The raiding bot

A bot plays the way a player does. It looks at the stronghold it is raiding, decides
where each squad lands and what it goes for first, and sends the same `landSquad`
commands a player's clicks would. After that the troops fight on their own, as they
do for everyone.

| Level   | How it plays                                                                                                                                                                                                                                                                                                                  |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Novice  | Picks a side at random and trickles its squads in one at a time, in no order, with no targets.                                                                                                                                                                                                                                |
| Veteran | Comes from the side that looks cheapest for reaching the Starheart, tanks first, the rest in a tight group, one squad round the back. Then it plays that plan and three others out in its head and uses the best: taking the outskirts from the side where half the buildings are easiest, and storming from two other sides. |
| Master  | The same with 24 plans, the later ones fine-tuning the best: who goes round the back, the spacing, the timing, who leads.                                                                                                                                                                                                     |

"In its head" means on a copy of the stronghold built only from what a raider can
see, with dice of its own. So a bot knows nothing a careful player could not work
out. It does not see hidden traps, and the real raid does not unfold exactly as the
imagined one did.

**The part each unit plays.** The bot reads it from the unit's data, so a new unit
needs no new code:

| Part    | Which units                                                                                         | How the bot lands them                                                                                                |
| ------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Tank    | 100 hit points or more for each point of capacity: the Cragback, the Colossus, the Skywhale         | First, each at a defense of its own, to take the fire.                                                                |
| Breaker | Seeks walls: the Tuskram                                                                            | First of those behind the tanks, and left to itself. It outruns the others and has the wall open when they arrive.    |
| Melee   | Everything else that fights up close: the Kindling, the Vaulter, the Phasewalker, the Thunder Manta | Behind the tanks, in a tight group.                                                                                   |
| Ranged  | A reach of two tiles or more: the Glintshot, the Flarecaster                                        | After the melee squads.                                                                                               |
| Healer  | No attack: the Mendwing                                                                             | After everyone who fights. It finds the wounded by itself.                                                            |
| Looter  | Seeks resources: the Magpie                                                                         | Away from the fight, beside the collectors and stores that no defense covers, once the tanks have the defenses' eyes. |

A Vaulter seeks defenses as a Cragback does, but it is too slight to stand in front
of anyone, so it is not a tank. A Skywhale's breath carries two tiles, and it is a
tank all the same: whatever is heavy goes in first. A healer is never the unit a
side is picked for. A
unit that flies, leaps, blinks or walks through walls does not count walls as being
in its way when the bot picks a side, and the fire it expects is only that of the
defenses that can reach its layer.

When it weighs how dangerous a defense is, a shot that bursts counts as hitting
several troops of a squad: one more for every half tile of its burst. So a
Cometcaster, whose boulders are few and weak one by one, is read as the threat to
a squad that it is.

**Its Paragon and its Invocations.** If the bot's Paragon is at home when the raid
is planned, it comes along, and the bot casts whatever Invocations it carries. The
rules are in `src/bots/tactics.ts`, and each is chosen by the `behaviour` of the
power in the game data, so a power with new numbers needs no new code.

|                     | A veteran or a master                                                                                             | A novice                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Landing the Paragon | Ahead of the squads, to take the defenses' first shots. In its head it also tries it behind the tanks.            | At once, on the side its squads come from.                    |
| Steering it         | At the nearest defense, and at the next one when that falls.                                                      | Not at all: it fights like any raider.                        |
| Boulder Hurl        | Where it does the most harm within reach: on a defense, or on the walls between the Paragon and what it is after. | At whatever it is walking to, once in reach.                  |
| Ground Slam         | When the shockwave catches a defense and something else, or three buildings.                                      | When it catches anything.                                     |
| Titanform           | When a defense is within five tiles, or none is left standing.                                                    | The same.                                                     |
| Starstrike          | Where its whole damage lands on a defense, or on two other buildings.                                             | On a building picked at random, at a moment picked at random. |
| Mending Light       | On three troops or more, once they have lost a fair share of their hit points.                                    | At the first scratch.                                         |
| Tremor              | Where it shakes two defenses, or a defense and two more buildings that count.                                     | Where it does the most, at a moment picked at random.         |
| Stasis              | On the defenses firing at its troops: two at once, or the one that does half the harm.                            | On whatever is firing, at a moment picked at random.          |
| Battle Hymn         | On three troops or more that stand and strike at defenses.                                                        | On troops at work, at a moment picked at random.              |
| Veil                | On three troops or more that a defense can reach.                                                                 | On troops under fire, at a moment picked at random.           |
| Lightstep           | On three troops or more held up by one wall.                                                                      | On troops at a wall, at a moment picked at random.            |
| Gust                | On the island's own fighters, blowing outwards; else on a defense that shoots at its troops, across its shots.    | On a defense firing at its troops, blowing any way.           |

The copy in the bot's head plays these too, and it plays the defender's side: it
takes the defender to be watching, with Aether to spend, and with its Paragon
fighting if that Paragon was seen at home. Pass `expectDefender: false` to plan
for a stronghold nobody is watching.

To seat one:

```ts
import { createRaidBot } from '@shattersky/balance';

const bot = createRaidBot({ seat: 2, difficulty: 'veteran', seed: 7 });
// Once every tick, before the simulation steps:
const commands = bot.act(sim.world); // Command[] for seat 2
```

- A bot only acts while its seat has a raid going. Something else must send
  `startRaid`. The Warden bot below chooses when to raid, and whom.
- A bot thinks during the 15 seconds of scouting. One imagined raid takes from a
  fiftieth to a third of a second, which is too long for a match that people are
  playing. In a game, pass `ticksPerAct`: the bot then plays that many ticks of an
  imagined raid in each call and never a whole one. With 30 a veteran gets through
  three plans while it scouts, and with 80 a master gets through eight. Whatever
  thinking is left when the assault opens is dropped. The balance tools let it
  think all at once.
- The same seed and the same raid give the same play on every machine. The bot's
  own sums use only whole-number maths and the simulation's `fx` functions.
- `driveBots([bot, ...])` numbers the commands of several bots for `runRaid`.
- A bot never sends a command the simulation refuses. The tests and every balance
  run count refusals, and one is a mistake in the bot.

## The defending bot

The buildings shoot on their own. What a watching Warden adds is the three Warden
powers, paid for in Aether, and the powers of a Paragon that stayed at home.
`createDefenseBot({ seat, difficulty })` plays them, and does nothing unless its
island is under assault.

|                     | A veteran or a master                                                                            | A novice                                    |
| ------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| Ward                | On a defense, or the Starheart, that is under attack and down to half.                           | Never.                                      |
| Mend                | On the structure it just warded. Otherwise on the most dangerous one that is down to six tenths. | Only on one that is down to three tenths.   |
| Thunderclap         | Where the most raiders stand within reach of a defense: a quarter of the attack, or a Paragon.   | Never.                                      |
| Its Paragon's blows | Boulder Hurl at the thickest group in reach, Ground Slam when raiders crowd round it.            | Never. The Paragon still fights on its own. |

It rolls no dice, so the same raid always meets the same defense.

## The builder bot

`createBuilderBot({ seat, difficulty, seed })` grows a stronghold through a match,
from the four buildings a Warden starts with to a full tier V island. It only
builds: it never trains and never raids.

When it is created it draws one stronghold for each tier from the patterns below, a
weaker pattern for a novice and a stronger one for a master (`BUILDER_PATTERNS`).
During the match it looks at its island every second or so and does the next useful
thing:

1. It moves what stands to where the plan for its tier wants it. Moving is free, so
   the stronghold changes shape the moment it ascends.
2. It buys what is missing: collectors first, then the War Hall, the defenses, the
   other buildings, the traps and the walls. It saves for a building it cannot pay
   for yet, and arms sprung traps again.
3. When every building of the tier stands and the time has come, it ascends. A
   veteran ascends at the times the design calls usual (2:30, 6:00, 10:00 and 14:00
   in a standard match), a master a fifth sooner, a novice a third later.
4. With what is left over, a veteran or a master raises its buildings' levels, one
   Wisp at a time, without touching the price of the next tier once that is due.

It does nothing while its island is raided, because nothing may be built then.
`bot.saving()` says what it is keeping for the next tier, so that whoever spends
for the same seat can leave that much alone. No call takes more than a few
milliseconds: the drawing is done when the bot is created, which takes about a
twentieth of a second.

## The Warden bot

`createWardenBot({ seat, difficulty, seed })` plays a seat's whole match. Seat it
wherever a match needs a player and has none: beside a lone player in the browser,
or in an empty seat of an online match on the server. It runs in both, and all it
needs is the world as of the latest tick:

```ts
import { createWardenBot } from '@shattersky/balance';

const bot = createWardenBot({ seat: 3, difficulty: 'veteran', seed: 7 });
// Once every tick, before the simulation steps:
const commands = bot.act(sim.world); // Command[] for seat 3
```

It is four bots at one seat: the builder, the raiding bot, the defending bot, and a
general that does what lies between.

|                 | A veteran or a master                                                                                 | A novice                                     |
| --------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Troops          | The mix that does well at its tier in the balance runs (`ARMY_MIX`): a tank, ranged troops, a healer. | Whatever its tier has, in no order.          |
| Research        | The troop it fields most, when it has Aether to spare.                                                | None.                                        |
| Invocations     | One of each of a pair its seed picks, when it has Aether to spare: see "Powers" under the field.      | None.                                        |
| When it raids   | With nine tenths of its army ready and the skyship home. A veteran waits 20 seconds after the truce.  | With half an army, a minute after the truce. |
| Whom it raids   | Whoever leads in Renown and can be raided now. Among equals the dice choose. Never its own team.      | Anyone who is not on its team.               |
| Before it lands | It plays three plans (a master eight) out in its head, a few ticks in every call.                     | Nothing: it picks a side and trickles in.    |
| The next tier   | Past half an army, it leaves the Aether the next tier costs alone until the builder has ascended.     | The same.                                    |

Two of them play a whole standard match against each other in about six seconds,
raid each other about a dozen times and reach tier IV. Hardly anything they send is
refused: a building placed on the very tick a raid begins, a raid asked for on the
tick another Warden took the same rival, a Paragon's power asked for a moment early.
A call takes a tenth of a millisecond on average. About one call in five hundred
takes more than 10 milliseconds, all of them while a bot scouts, and the longest
take about 60, a few times a match.

Pass `builds: false` for a seat whose player has gone and may come back: the bot
then trains, raids and defends with what stands, and builds, moves and upgrades
nothing. Without it the builder moves the whole stronghold to its own plan.

What it does not do yet: it brings no Siege Tortoise, sends no squads to a Garrison
Hall, brings no Battle Hymn, Lightstep or Gust, and takes no account of what its
rival has built when it chooses its troops.

`playBotMatch(startingMatch(seed, mode, length, teams), bots, ticks)` plays a match
between bots with no graphics and counts what was refused. The tests use it.

## Stronghold patterns

A pattern is a way of laying out the buildings a tier allows. `buildStronghold`
builds one from a pattern, a tier and a seed. Different seeds turn it, mirror it and
shuffle which building goes where, the way two players with the same idea build
differently. The result is always legal for the tier.

| Pattern    | The idea                                                                       |
| ---------- | ------------------------------------------------------------------------------ |
| `keep`     | Defenses packed tight against the Starheart, all inside one wall.              |
| `bastions` | The Starheart walled in the middle, each defense in a small fort of its own.   |
| `sprawl`   | Buildings spread wide to cost raiders time, defenses in a loose ring.          |
| `outposts` | Defenses pushed out to shoot at the landing ring, everything else behind them. |
| `corner`   | The whole stronghold packed against one edge of the island.                    |
| `twin`     | Two clusters far apart: the Starheart in one, the stores in the other.         |

Four things are the same in every pattern, because any careful Warden would do them:

- **The Paragon Sanctum and the Garrison Hall stand close to the Starheart.** A
  Paragon at home starts at its Sanctum's door and a garrison comes out of its
  hall, so where those two stand decides where the stronghold's own fighters meet
  the raid.
- **No defense against flyers while nothing flies.** A Stormpiercer can be built
  at tier II, a tier before the first flyer, and it does nothing to an army on
  foot. A stronghold has none until its own tier has a unit that flies.
- **A weapon that does not turn is aimed.** A Gale Horn blows the way it was built
  to face. Once every building stands, `aimFixedWeapons` turns each one outward,
  over as many buildings as its wind can cover, a defense counting twice: raiders
  stand still in front of what they attack, and the wind must shove them away from
  the stronghold and never further in. Aiming moves no building.
- **Traps.** Once the buildings and walls stand, `layTraps` hides every trap the
  tier allows. A Snapmine goes on open ground right beside a building that
  raiders can walk to, the outermost buildings first, since raiders reach those
  first and bunch up to attack them. A Launch Plate goes at the edge of the
  build area, on the way in to an outer building, and faces whichever way throws
  light troops over the rim. A Skyburst Mine, which only reaches flyers, goes
  beside a defense, inside the walls or outside: defenses are what a Thunder
  Manta makes for, and no wall keeps a flyer from one. No two traps lie within
  three tiles of each other.
  Laying traps moves no building: `buildStronghold({ ..., traps: false })` gives
  the same stronghold without them.

`checkLayout(layout, tier)` lists everything about a layout that the game would not
let a Warden of that tier build: a piece off the build area or on top of another,
too many of one structure, more structures than the tier's limit (walls and traps
are not counted in that limit), a missing Starheart. The simulation itself only
checks that a starting layout fits on the island, so anything that hands it a
stronghold should check it here first. `drawLayout` prints one as text.

## How a balance run works

**The field.** For each Ascension tier, a run builds every pattern in a number of
variations and raids each with a spread of armies. Attacker and defender are always
at the same tier, and each is played by a bot of the same level.

- **Armies.** With up to three unit types the spread is every mix in quarter steps:
  all of one unit, three quarters and a quarter, half and half, and so on. With
  more unit types it is every army of one type, every pair of types in quarter
  steps (three to one, even, one to three), and one even mix of everything. Each
  army fills the tier's capacity as nearly as it can. Squads come in whole numbers,
  so some mixes cannot fill it. A mix that leaves more than a tenth of the capacity
  empty is left out: nobody would bring it. So is an army with no squad that can
  attack, such as healers alone: its raid is over the moment it lands.
- **Full strongholds.** Every army raids every pattern with everything the tier
  allows built. These raids give the unit and pattern win rates.
- **Defense duels.** Two sets of one defense each that cost the same Skystone, say
  three Bolt Turrets against two Watchspires, are built into otherwise identical
  strongholds and raided by the same armies. These raids give the defense win rates.
  A defense that shoots only at the air, such as the Stormpiercer, is not in the
  duels: against an army on foot it does nothing, and a duel would only say so. It
  is judged by how the flyers do against strongholds that have it.

- **Traps.** Every stronghold has the traps its tier allows, laid as described
  under "Stronghold patterns". `--no-traps` leaves them out, and the difference
  between the two runs is what the traps are worth.
- **Powers.** Both sides play what their tier has. The raider carries as many
  Invocations as its Invocation Forge holds, shared out evenly between a pair: one
  strike, a Starstrike or a Tremor, and one aid, a Mending Light, a Stasis or a
  Veil, of those its tier unlocks and the bots can cast. At tiers II and III that
  is always a Starstrike and a Mending Light. From tier IV the variation picks the
  pair, in an order that has every pair meet every Paragon on both sides over
  sixteen variations at tier IV. `--invocations tremor,stasis` leaves only the Invocations named in
  the game, so every raid brings that pair. The defender has 300
  Aether, which pays for each Warden power once. `--troops-only` leaves all of it
  out, and the Paragons with it, to see what the squads and the buildings do on
  their own.
- **Paragons.** A Warden has one Paragon, and sending it on a raid leaves the
  stronghold without it. So a raid can have a Paragon on both sides, with the
  raider only, at the stronghold only, or on neither side, and a run plays an even
  share of all four. Each variation of a stronghold is raided one way by every
  army, the next variation the next way, so two armies are always compared in the
  same fight. `--paragons both`, `raider`, `home` or `neither` plays every raid
  one way. With more than one Paragon in the data, the variation also picks who
  meets whom.

The field is built from the game data alone. A new unit, defense, Paragon or
Invocation joins it the moment it is added to the data.

**Winning.** Two things of the same kind are put in the same situation: the same
opposition, the same budget, the same seed. The one whose raid goes better for its
side wins the comparison. A raid is judged by its Sigils first and its destruction
second. An equal result is half a win each. A thing's win rate is its share of its
comparisons. So 50% means "no better and no worse than the alternatives", and the
rates of one kind always average 50%.

- **A unit** is compared through its armies: armies with more of the unit against
  armies with less, on the same stronghold. A comparison counts by how much more of
  the unit one army holds.
- **A unit, a few at a time.** Some units are not meant to be half an army. A wall
  breaker opens the way for the others, and an army of nothing else has nobody to
  open it for. So each unit has a second rate. Among the armies that are mostly one
  unit, say three quarters Kindlings, the one that fills the rest with Tuskrams is
  compared with the ones that fill it with Glintshots, with Cragbacks, or with more
  Kindlings. That is the unit judged as the smaller part of an army, and like every
  rate it averages 50%.
- **A looter** makes for the stores and not for the fight, and nobody brings one to
  win Sigils. The units that fight are compared among the armies that hold no
  looter. A looter is compared with everything, and judged by a third rate as well:
  how often the army with more of it takes more of the loot.
- **A defense** is compared in its duels.
- **A pattern** is compared with the other patterns under the same army.

**Standing.** A live game's win rates only ever hold the armies players choose, and
not every army is worth choosing. An army of nothing but tanks loses to nearly
everything, and that says nothing about tanks in a mixed army. So each army has a
standing: how often it does better than another army of its tier. A comparison
counts by the standing of the armies in it. The worst army counts for about a tenth
of what the best does.

**Chance.** Every rate comes with a margin: how far it could be off by luck alone,
19 times in 20. It is worked out from how much the rate changes from one variation
of the strongholds to the next. With the default of four variations the margins are
wide. Use `--seeds 12` or more before believing a close call.

## Reading the report

- **How raids go.** Average Sigils, how often raids earn none, one, two or three,
  destruction, loot, length and losses, for each tier. This is the feel of the
  game. There are two rows: every army of the field, and the better half of them
  by standing. Players bring the armies that work, so the better half is nearer to
  what a match feels like, and the more unit types a tier has, the more of its
  field is armies nobody would bring. The target at equal tier is about 1.5 Sigils
  for the veteran bot with an army from the better half: a novice should usually
  fall short of a win and a master should usually get one. "Loot" is the share of
  the Skystone on offer that the raid took.
- **Armies.** The same for each army, with its standing.
- **Units, defenses, layout patterns.** The win rate, its margin and a verdict.
  - `TOO STRONG`: over 55% by more than the margin. The design does not allow it.
  - `over the limit, not surely`: over 55%, but chance could explain it.
  - `weak`: under 45%. Not against the rule, but nobody would choose it.
  - `ok, a few at a time`: under 45% by "more against less", and 45% or more as
    the smaller part of an army (the column "A few"). A specialist doing its job.
  - `looter`: a unit that seeks resources, wins few raids and takes more of the
    loot than the others in more than 55% of its comparisons.
  - "Damage per capacity point" and "damage per Skystone" show what a unit or a
    defense did for what it cost.
- **Powers.** How many times a raid sees each power used. A power that is hardly
  ever used is one whose rule or whose numbers never make it worth using.
- **Paragons.** How raids go, and each unit's win rate, by who had a Paragon in
  the raid. The gap between the rows is what a Paragon is worth: to a raider who
  brings it, and to a Warden who keeps it at home. The 55% rule is judged on the
  whole field, because a player meets all four. A unit that is strong in one row
  and weak in another is the answer to something, which is what the design asks
  of every unit. A unit that is strong in every row is simply too strong.
- **Findings.** The same verdicts as sentences.

`--gate` makes the command fail when something is `TOO STRONG`, or when a bot sent
a command the simulation refused. It is meant for a nightly run. A run on every
pull request would mostly fail on numbers that pull request did not touch.

`--json` prints the whole report as data.

## Changing numbers

The balance thread owns the numbers in `packages/data/src/content/`. The
simulation thread owns the format and adds new entries with placeholder numbers.

1. Try the change: `pnpm balance --set structures.boltTurret.levels.0.hp=650`. A
   path names an entry by its id or its position. `--set` can be given many times.
2. Look at how raids go and at the win rates, at both tiers, with enough variations.
3. Edit the data, raise `contentVersion`, and re-pin the checksum as
   [CLAUDE.md](../CLAUDE.md) says under "Determinism". The inline snapshots in
   `packages/sim/src/determinism.test.ts` are pinned again with
   `pnpm exec vitest run packages/sim/src/determinism.test.ts -u`.
4. Run every test. The simulation's tests read hit points and damage from the data,
   so a new number does not break them. The scripted matches in
   `packages/sim/src/demo.ts` are different: each tells a story (the Proving ground
   raid ends in Ruin, the skirmish's builder wins its raid and brings troops home),
   and a big enough change can break the story. Then the script, or the number of
   ticks it runs for, has to change with the numbers. The browser tests play the
   same matches, so run `pnpm build` and `pnpm test:e2e` as well: `pnpm check` does
   not.
5. Attack cooldowns and wind-ups are tied to animation clips. Tell the art thread
   before changing one by more than a quarter.

## Where the numbers stand

Content version 17 holds the fourth tuned set. It keeps the third (content
version 14: walls that are worth breaking, and first tuned numbers for the six units
that came after the reference corner) and adds what answers a flyer: the
Stormpiercer and the Skyburst Mine, with first tuned numbers for the three flyers.
Content version 19 gave every unit and structure its levels 2 to 5 by one rule,
content version 20 brought the Ambush Coil and the Prism Tower with first guesses,
content version 21 has the Gale Horn's first tuned numbers, content version 23
the first tuned numbers of the Ambush Coil and the Prism Tower, content version
27 those of the Star Orrery, content version 29 those of the Great Charge, and
content version 31 those of the Tremor and the Stasis, content version 34 those
of the Aether Repeater, the Sunlance and the Phantom Cage, content version 38
those of Vessa Kirin, content version 39 more army room at tiers IV and V, and
content version 40 the Tremor and the Stasis tuned again, content version 41 a
bigger Veil, content version 42 a weaker Siege Tortoise, and content version 43
a truce of three minutes and less Renown from a stronghold barely built: see the
sections on them below.

|                     | Hit points   | Damage                                                              |
| ------------------- | ------------ | ------------------------------------------------------------------- |
| Kindling            | 80           | 15                                                                  |
| Glintshot           | 36           | 11                                                                  |
| Cragback            | 750          | 45                                                                  |
| Tuskram             | 400          | 40, and six times that to a wall                                    |
| Magpie              | 60           | 12, and twice that to collectors and stores                         |
| Thunder Manta       | 420          | 110 to every building and defender within 1.2 tiles                 |
| Vaulter             | 320          | 38                                                                  |
| Flarecaster         | 160          | 34 to every building and defender within 1.2 tiles                  |
| Mendwing            | 300 to 480   | None. It mends 45 to 60 every 1.5 seconds, from 3 to 4.5 tiles away |
| Phasewalker         | 340          | 50                                                                  |
| Skywhale            | 1600 to 2000 | 90 to 150 to everything in its breath                               |
| Colossus            | 2700         | 180                                                                 |
| Orrin Vale          | 800          | 50                                                                  |
| Wall                | 600          |                                                                     |
| Gate                | 720          |                                                                     |
| Bolt Turret         | 580          | 18                                                                  |
| Watchspire          | 660          | 54, to troops on foot and to flyers                                 |
| Cometcaster         | 740          | 35 to everyone within 1.5 tiles                                     |
| Stormpiercer (new)  | 620          | 140 to one flyer, from up to 7 tiles                                |
| Starheart, tier I   | 2700         |                                                                     |
| Snapmine            |              | 60                                                                  |
| Skyburst Mine (new) |              | 150 to every flyer within 3 tiles                                   |
| Starstrike          |              | 350                                                                 |

The Siege Tortoise has first tuned numbers (see "The Siege Tortoise" below), and
no bot fields one yet. The Gale Horn and the Shard Scatterer came into the data as this set was
finished. They hold first guesses too, and the readings below were made just before
them.

**Movement speeds are settled.** The art times each unit's running clip to its
speed, so a changed speed makes feet slide. Units are tuned with hit points,
damage, capacity and cost. In tiles a second: Kindling 3.0, Glintshot 2.2, Cragback
1.4, Tuskram 3.4, Magpie 4.5, Vaulter 2.6, Flarecaster 2.0, Phasewalker 2.8,
Colossus 1.1, Siege Tortoise 1.4. The flyers keep the speeds they came with:
Thunder Manta 1.6, Skywhale 1.8, Mendwing 2.6.

What changed in this set, and why:

- **Flyers had no answer.** Only a Watchspire could shoot at the air. The Thunder
  Manta won 82% of its comparisons at tier III and 78% at tier V, and an army with
  seven or more of them took three Sigils in nearly every raid. No change to its
  own numbers mends that: it needs something that shoots back.
- **The Stormpiercer brings flyers down one at a time.** One heavy bolt every two
  seconds, three for a Thunder Manta, and nothing at all for an army on foot. A
  Warden may build 1, 2, 3 and 4 of them at tiers II to V: the number of Mantas an
  army can hold grows with the tier, and the Stormpiercer has no levels yet to
  grow with it. It reaches 7 tiles, two short of a Watchspire. At 9 tiles three of
  them covered a whole stronghold, and a Mendwing was shot down within seconds of
  landing wherever it flew.
- **The Skyburst Mine is the answer to a flock.** One bolt at a time cannot stop
  eighteen Thunder Mantas. With the Stormpiercer alone they were the best army of
  tier V (85% standing, 2.6 Sigils a raid) and the Manta won 62% of its
  comparisons there. A mine does 150 to every flyer within three tiles of it, so
  it hurts a flock eighteen times and a lone Skywhale once. A Warden may hide 2, 2
  and 3 at tiers III to V. The bots lay them beside defenses, where a flock
  gathers.
- **The Thunder Manta keeps the numbers it came with.** What was wrong was what
  stood against it. With both answers in every stronghold it wins 51%, 49% and
  55% of its comparisons at tiers III to V.
- **The Mendwing is sturdier and stands further back.** It cannot fight, so half
  an army of them is half an army: as an equal share it wins 41% at tier IV and
  35% at tier V. A few of them behind troops that live long enough to be mended
  are another matter: three behind ten Flarecasters are the third best army of
  tier IV, and four behind eight Phasewalkers the fourth best of tier V. It has
  480 hit points where it had 300, mends 60 where it mended 45, and does so from
  four and a half tiles back, which keeps it out of a Stormpiercer's reach while
  its troops work on the outer buildings.
- **The Skywhale is the flyer that goes in first.** One body for the room of four
  Thunder Mantas: a mine hurts it once, a Stormpiercer needs fifteen bolts for it,
  and its breath rolls over everything in a cone three tiles wide. At its first
  numbers (1600 hit points, 90 damage) it won 29% of its comparisons and every
  army was worse for having one. At 2400 and 220 it won 69%, and seven of the
  eight best armies of tier IV held two or three of them. At 2000 and 150 it wins
  47% at tier IV and 51% at tier V.

What changed in the third set (content version 14), and why:

- **Walls are twice as strong.** At 300 hit points a squad of Kindlings was through
  a wall in three seconds. A wall bought its owner nothing, and nobody needed a wall
  breaker: an army with a few Tuskrams did worse than the same army without. The
  design has a whole family of answers to walls (the Tuskram, the Vaulter, the
  Phasewalker, Orrin Vale's boulder, Lightstep, Tremor), and they only matter if
  walls do. At 600 the same squad needs six seconds under fire. The level of the
  game hardly moved: over the same armies a tier II raid earned 1.15 Sigils before
  and 1.12 after, and a tier I raid 1.34 and 1.35.
- **The Tuskram opens walls and does little else.** Its blow does 240 to a wall,
  and 720 at the end of a run of eight tiles, so one charged blow breaks a wall and
  three plain ones do the same. To a building it does 40. At its first numbers (60,
  and four times that to walls) an army of nothing but Tuskrams razed every wall in
  a quarter of a minute and then flattened the stronghold in three raids in ten.
- **The Vaulter and the Phasewalker are slighter than they look they should be.**
  One body that no wall slows, and that no burst catches five at a time, is worth
  far more than its hit points and damage say. At the simulation thread's first
  guesses the Vaulter won 70% of its comparisons and the Phasewalker 69%. Ten
  Vaulters leap every wall and fell the defenses one after another, because
  defenses are all they go for. The traps meant to stop that (the Great Charge) are
  not in the game yet, so for now the numbers do it.
- **The Magpie** is the looter: four to a squad, the fastest thing on the ground,
  twice its damage to collectors and stores. A boulder from a Cometcaster lands
  where it was a second ago. Any defense that reaches it makes short work of it.
- **The Flarecaster** is the splash caster of tier III: one body that lobs a flare
  four tiles, onto every building and every defender within 1.2 tiles of where it
  lands. It is worth the most where buildings stand packed, and behind a tank.
- **The Colossus** is the heavy of tier V: one body that takes 25 points of
  capacity and cannot be knocked back or launched. A burst hits it once where it
  hits five Cragbacks five times, so it has fewer hit points than the Cragbacks that
  would fill its room. At 4,200 hit points and 280 damage it won 73% of its
  comparisons and was in every winning army. At 3,000 and 210 it won 59%. At
  2,700 and 180 it wins 54%.

### Tiers I and II

The reading that counts: the whole game, 12 variations of each stronghold at tier I
and 8 at tier II, veteran bots, 3,168 raids. It was made at content version 14, and
nothing at these two tiers has changed since: no flyer and no Skyburst Mine comes
before tier III, and a stronghold builds no Stormpiercer while nothing flies.

- **An equal raid earns less than the target, most of all at tier II.** The target
  is about 1.5 Sigils for the veteran with an army from the better half.

  |                         | Tier I | Tier II |
  | ----------------------- | ------ | ------- |
  | Every army              | 1.35   | 1.12    |
  | The better half         | 1.34   | 1.26    |
  | The best army           | 1.39   | 1.65    |
  | Raids that earn nothing | 22%    | 34%     |

  Tier II reads lower than in the last set (1.37) mostly because the field is
  wider: it now holds 36 armies, and many of them are armies nobody would bring,
  such as eleven Tuskrams. The twelve armies of the three first units earn 1.29.
  The rest of the gap is in the patterns: a `keep` or `bastions` stronghold gives up
  0.8 to 0.9 Sigils and `outposts` 1.7.

- **What a Paragon is worth** has not moved. Sigils by who has a Paragon in the raid:

  | Who has a Paragon in the raid | Tier I | Tier II |
  | ----------------------------- | ------ | ------- |
  | Both sides                    | 1.43   | 1.07    |
  | The raider only               | 2.24   | 2.17    |
  | The stronghold only           | 0.64   | 0.38    |
  | Neither side                  | 1.10   | 0.88    |

  On a raid he is worth 1.1 to 1.3 Sigils against a stronghold whose own Paragon is
  away, and 0.7 to 0.8 against one whose Paragon is at home: about one. At home he
  takes about 0.5 off a raider who comes without one, and 0.8 to 1.1 off one who
  brings his own.

- **The units.** No unit is over the limit.

  | Unit      | Tier I     | Tier II    | A few at a time, tier II | Verdict                                 |
  | --------- | ---------- | ---------- | ------------------------ | --------------------------------------- |
  | Kindling  | 54% +/- 12 | 53% +/- 7  | 57%                      | ok                                      |
  | Glintshot | 46% +/- 12 | 52% +/- 13 | 58%                      | ok                                      |
  | Cragback  |            | 53% +/- 6  | 55%                      | ok                                      |
  | Tuskram   |            | 42% +/- 14 | 45% +/- 12               | ok, a few at a time                     |
  | Magpie    |            | 42% +/- 8  | 31%                      | weak as a fighter, as it is meant to be |

  The Tuskram is the unit this set was made for. Eleven of them alone stand at 38%.
  Three to five of them with Kindlings stand at 60 to 61%, fifth and sixth of the 36
  armies. Before the walls were doubled no army was better for having one.

- **The three defenses are within the rule.** Bolt Turret, Cometcaster and
  Watchspire each win 50% of their duels, with margins of 3 to 5.
- **Mixed armies win.** At tier II the best armies are five or six squads of
  Glintshots behind two or three Cragbacks (69 to 76% standing, 1.63 to 1.65
  Sigils). The worst are Magpies beside anything slow (28%), seven Cragbacks alone
  and eleven Tuskrams alone (38%).
- **The patterns are still apart.** At tier I `keep` wins 73% of its comparisons
  and `corner` 71%, against 21% for `outposts`. At tier II `keep` and `bastions`
  win 65%, against 27% for `outposts` and 32% for `twin`.
- **Every power gets used.** A tier II raid sees about three boulders and one
  Ground Slam, each Invocation about once, and each Warden power about once.

So `pnpm balance --gate` fails today, on the patterns.

### Tiers III to V: a first look

These tiers are not finished. Their strongholds have the three defenses of tiers I
and II, the Stormpiercer and the Skyburst Mine, all at level 1, and none of the
later defenses. The patterns were never judged there either, and two of them are
badly off: from tier III up a `keep` falls in seven raids of ten and `bastions` in
hardly any. What these runs are good for is setting the units against each other in
the same strongholds.

Four variations of each stronghold, veteran bots, every unit in the armies:

|                         | Tier III   | Tier IV    | Tier V     |
| ----------------------- | ---------- | ---------- | ---------- |
| Sigils, every army      | 1.43       | 1.53       | 1.65       |
| Sigils, the better half | 1.63       | 1.82       | 1.94       |
| Kindling                | 52% +/- 12 | 57% +/- 14 | 55% +/- 21 |
| Glintshot               | 54% +/- 10 | 51% +/- 12 | 52% +/- 7  |
| Cragback                | 57% +/- 5  | 51% +/- 2  | 49% +/- 2  |
| Tuskram                 | 36% +/- 13 | 45% +/- 16 | 49% +/- 14 |
| Magpie                  | 38% +/- 5  | 33% +/- 13 | 32% +/- 10 |
| Thunder Manta           | 51% +/- 8  | 49% +/- 16 | 55% +/- 11 |
| Vaulter                 | 48% +/- 2  | 51% +/- 10 | 48% +/- 4  |
| Flarecaster             | 49% +/- 4  | 49% +/- 17 | 50% +/- 10 |
| Mendwing                |            | 41% +/- 23 | 35% +/- 21 |
| Phasewalker             |            | 54% +/- 4  | 50% +/- 5  |
| Skywhale                |            | 47% +/- 14 | 51% +/- 22 |
| Colossus                |            |            | 51% +/- 6  |

Tier III was played on all six patterns, tier IV on `keep`, `bastions`, `outposts`
and `twin`, and tier V on the first three of those, to keep each run short.

- **The three flyers are inside the rule.** The Thunder Manta wins 51%, 49% and
  55% at tiers III, IV and V, where it won about 80% with nothing to answer it.
  A whole army of them is a good army and no longer the only one: ten stand at
  55% among the armies of tier III, fourteen at 65% at tier IV, and eighteen at
  74% at tier V, seventh of the 197 armies there. The best army with flyers at
  tier IV is ten Mantas behind five squads of Glintshots (77%, second of all).
- **The Mendwing is brought a few at a time.** Half an army of them loses. Three
  of them behind ten Flarecasters stand third of the 166 armies of tier IV (75%),
  and four behind five Phasewalkers fourth (73%). In armies that are mostly one
  unit, a few Mendwings as the rest win 49% of their comparisons at tier IV and
  44% at tier V. The worst pairing is the Mendwing with the Thunder Manta: it
  mends only troops on foot.
- **The Skywhale is worth its room, no more.** One with ten squads of Kindlings
  stands at 58%, and two with Cragbacks or Flarecasters at 60%.
- **The Tuskram and the Flarecaster are still brought a few at a time**, and the
  Vaulter, the Phasewalker and the Colossus are where the last set left them.
- **The Cragback is over the limit at tier III** (57%), and only there. A tier III
  stronghold has more of the same three defenses and nothing new that is made to
  hurt a tank. It is left alone until the later defenses are in. The Kindling
  reads 57% at tier IV with a margin of 14, and 52% and 55% on either side of it.
- **A raid earns a little less than before the flyers' answers came.** A
  Stormpiercer and a Skyburst Mine do nothing to an army on foot, but a
  Stormpiercer is one more building to bring down. A tier IV raid earned 1.65
  Sigils in the last set, with the Manta left out, and earns 1.53 now with every
  flyer in.
- **The bot does not yet do what a careful player would with flyers**: bring the
  Stormpiercers down with troops on foot first, and land the flyers after. So a
  flyer reads a little weaker here than it will be in good hands, and the numbers
  lean that way on purpose.

### What the bot's skill does to the patterns

How well a pattern holds depends on who attacks it. The veteran that only stormed
the Starheart earned half a Sigil from a `corner` stronghold, because the shortest
way to that Starheart is through its walled side. Once it learned to take the
outskirts instead, it earned 1.2. So a pattern is judged with a bot that knows the
well-known plans, and a finding about patterns is checked with `--bot master`
before a number is changed for it.

### The Gale Horn, the Shard Scatterer and the Repulsor Pylon

These three came into the data after the fourth set with first guesses for numbers.
None can be judged in a duel of defenses, so each was read by playing the same
strongholds against the same armies twice: once as it is, and once silenced with
`--set` (its knockback and its damage at nothing).

| Reading                                                   | Sigils, every army |
| --------------------------------------------------------- | ------------------ |
| Tier III, one Gale Horn silenced                          | 1.49               |
| Tier III, the first guess (300,000 every 4 seconds)       | 1.49               |
| Tier III, far stronger (440,000 every 2.5 seconds, wider) | 1.48               |
| Tier IV, one Repulsor Pylon silenced                      | 1.32               |
| Tier IV, the first guess (400,000 every 5 seconds)        | 1.31               |
| Tier V before the horns and the scatterers                | 1.65               |
| Tier V with two aimed horns and two Shard Scatterers      | 1.49               |

What they show:

- **A knockback defense tips no raid by itself.** What it does is cost a swarm of
  light troops a raid now and then. Ten Kindling squads earn 1.50 Sigils against a
  silent horn and 1.33 against the strong one; fourteen earn 1.33 against a silent
  pylon and 1.17 against a working one, and Tuskrams 1.42 and 1.17. Everything
  heavier reads the same either way.
- **So the Gale Horn is made stronger** than its first guess, inside what was read:
  420,000 every 3 seconds, where it was 300,000 every 4. A Kindling now lands 5
  tiles away instead of 3. Its reach and width stay. It stays under 450,000, where a
  Skywhale would begin to move, and a Thunder Manta (mass 200) is only nudged: a horn
  that pushes Mantas off their run would need a lighter Manta, and the Manta is
  balanced where it is.
- **The Repulsor Pylon keeps its numbers.** They do the job they were written for.
- **The Shard Scatterer keeps its numbers.** With it tier V comes down to the level
  the other tiers are tuned to. The Colossus and the Flarecaster read 58% there with
  ten points of doubt either way, which wants a longer run before a number moves.

### The Ambush Coil and the Prism Tower

Both came into the data at tier III with first guesses, and the bots' strongholds
build every defense the tier allows, so they stood in every raid from tier III up as
soon as they arrived. They were read as the three before them were: the same
strongholds and armies, with one or both silenced (their damage at nothing).

| Tier III reading                                  | Every army | The better half |
| ------------------------------------------------- | ---------- | --------------- |
| Before the two came                               | 1.49       | 1.67            |
| Both silenced                                     | 1.35       | 1.56            |
| The Ambush Coil silenced, the Prism Tower working | 1.28       | 1.49            |
| The Prism Tower silenced, the Ambush Coil working | 1.11       | 1.32            |
| Both at their first guesses                       | 1.06       | 1.28            |
| Both with the tuned numbers below                 | 1.22       | 1.44            |

At tier IV, where a stronghold has two coils and one tower, the better half read
1.59 before the two came and reads 1.39 with the tuned numbers. At tier V, with two
of each, it read 1.62 and reads 1.27.

What they show:

- **The Ambush Coil was the strong one.** By itself it cost a raid a quarter of a
  Sigil, most of all to armies of Tuskrams and Cragbacks, which walk up close in a
  bunch. The Prism Tower cost less than a tenth.
- **So the coil strikes half as hard and is quicker to bring down**: 20 a stroke
  where it was 40, and 380 hit points where it was 600. It still leaps to three more
  raiders, so a squad that walks in bunched up still pays for it. **The Prism Tower
  is a little lighter**: 7 a stroke where it was 9, and 480 hit points where it was 620.
- **Some of what they cost is that they are there.** Silenced, the two still cost a
  tenth of a Sigil: two more buildings that count toward destruction, one of them
  hidden. A step gentler again (14 and 320 for the coil, 6 and 420 for the tower)
  reads 1.42 at tier IV, no better than the noise, so the numbers stop here. The
  level of tiers III and IV is now a little under the target, as tiers I and II
  are, and is lifted for all of them together when the stronghold patterns are
  tuned.
- **Tier V falls furthest.** See the next section.

### Tier V and the Star Orrery

Tier V gained six defenses in one day: two Ambush Coils, two Prism Towers, the Star
Orrery and the Starheart's pulse. The better half, tier V, veteran bot:

| Tier V reading                                                  | Sigils |
| --------------------------------------------------------------- | ------ |
| Before any of them                                              | 1.62   |
| With the coils and the towers, tuned                            | 1.27   |
| With the Orrery and the pulse at their first guesses as well    | 0.80   |
| The same with the Orrery silenced                               | 1.17   |
| The Orrery at 30 a star and 700 hit points                      | 1.04   |
| The Orrery at 20 a star in a blast of 1.8 tiles                 | 1.06   |
| The Orrery at 30 a star with no push                            | 1.04   |
| The Orrery at 20 a star and 700 hit points (content version 27) | 1.06   |

What they show:

- **The Star Orrery was far too strong.** At its first guess, 70 a star every 5
  seconds anywhere on the island, it cost a raid more than a third of a Sigil, and
  almost no raid took two Sigils. Its push and the size of its blast cost nothing
  that can be read: what costs is its damage, and from 20 a star down to nothing
  costs another tenth.
- **So it strikes 20 a star and has 700 hit points**, where it struck 70 and had 900. Its blast, its push, its cooldown and the 40 army capacity that wakes it stay.
- **The Starheart's pulse costs little**: a tenth at most, with the Orrery's being
  there.
- **These readings were made just before the Great Charge and the Whirlwind
  Snare**, two traps of tiers III and IV with first guesses, came into the data.
  They are read in the next section.
- **Tier V is still well under the target**, at 1.06 where 1.5 is the aim, and the
  Colossus, the Flarecaster and the Skywhale hold up best there. Each new defense
  costs little by itself once tuned; together they cost half a Sigil. What lifts it
  wants a reading of its own: fewer of them at tier V, a larger tier V army, or the
  stronghold patterns.

### The Great Charge and the Whirlwind Snare

Two traps came into the data with first guesses as the Orrery was tuned: the Great
Charge at tier III (one, and two at tier V), a blast of 2.5 tiles that throws hard,
and the Whirlwind Snare at tier IV (one, and two at tier V), which holds the troops
on foot near it for 3 seconds. The better half, veteran bot, content version 27 and
28:

| Reading                                              | Tier | Sigils |
| ---------------------------------------------------- | ---- | ------ |
| Before the Great Charge (the coils and the towers)   | III  | 1.44   |
| The Great Charge at its first guess, 140 damage      | III  | 1.34   |
| The same with no throw                               | III  | 1.35   |
| The same with half the throw                         | III  | 1.34   |
| The Great Charge at 80 damage                        | III  | 1.35   |
| The Great Charge at 65 damage (content version 28)   | III  | 1.38   |
| The Great Charge at 40 damage                        | III  | 1.39   |
| The Great Charge at 25 damage                        | III  | 1.42   |
| The Great Charge silenced                            | III  | 1.43   |
| The Whirlwind Snare as it came, the Charge at 40     | IV   | 1.37   |
| The same with the Snare silenced                     | IV   | 1.37   |
| Both traps in, at their numbers (content version 28) | V    | 1.00   |

What they show:

- **The Great Charge's damage is what costs, not its throw.** Thrown or not, a
  charge of 140 costs a raid a tenth of a Sigil. Below 80 damage the cost falls
  quickly: that is about where a blast stops killing a Kindling, which has 80 hit
  points.
- **So it does 65 damage**, where it did 140. It keeps its size, its throw and its
  fuse, and it still hits harder than a Snapmine (60), as a trap called great
  should and as the simulation's tests ask. It costs a raid about a twentieth of a
  Sigil at tier III.
- **The Whirlwind Snare keeps its numbers.** It changes how raids go, army by army,
  but what it costs in all is nothing that can be read. Its work is to hold troops
  for whatever fires next, and that is worth reading again when the raiding bot
  plans round hidden traps.
- **Tier V falls to 1.00**, from 1.06, with two of each trap. It is still the tier
  furthest from the target.

### The Tremor and the Stasis

The two Invocations of tier IV came with first guesses. The bots have only ever
brought Starstrikes and Mending Lights, so these readings were made with bots taught
to cast the new two as well: a Tremor where it shakes two defenses, or one and three
buildings that count; a Stasis where it holds two firing defenses, or half of what
is firing. Tier IV, the better half, veteran bot:

| The raider's four Invocations                                 | Sigils |
| ------------------------------------------------------------- | ------ |
| Two Starstrikes and two Mending Lights (as before)\*          | 1.37   |
| Two Tremors at their first guess, 25%, and two Mending Lights | 0.94   |
| The same with Tremors at 40%                                  | 1.31   |
| The same with Tremors at 42% (content version 31)             | 1.37   |
| The same with Tremors at 45%                                  | 1.48   |
| Two Starstrikes and two Stases at their first guess, 3 tiles  | 1.29   |
| The same with Stases of 3.5 tiles (content version 31)        | 1.33   |
| One of each of the four, at content version 31's numbers      | 1.19   |

\* Read with the Great Charge at 40 damage; the others with it at 65, as it is now.

What they show:

- **The Tremor was worth almost nothing.** Two of them at a quarter of a
  structure's strength left raids nearly half a Sigil poorer than two Starstrikes.
  The share matters sharply: two Tremors at 45% leave a defense with a tenth of its
  strength, and from 40% to 45% a raid gains a sixth of a Sigil.
- **So a Tremor takes 42%**, where it took 25%, and two of them are worth two
  Starstrikes. A piece of wall still loses 60%.
- **The Stasis was a little weak, and reaches 3.5 tiles**, as a Mending Light does,
  where it reached 3. Its 4 seconds are the design's. Two of them are worth about as
  much as two Mending Lights, a little less.
- **Two of a kind beat one of each.** With one of each of the four a raid earns 1.19,
  less than any pair. Most likely two Starstrikes or two Tremors on one knot of
  defenses destroy it, and one of each, cast where each likes best, often does
  not. So the bots now bring pairs: see "Pairs of Invocations" below.

### The Aether Repeater, the Sunlance and the Phantom Cage

Three more pieces came into the data with first guesses: the Aether Repeater and
the Sunlance at tier IV, two of each at tier V, and the Phantom Cage at tier V. The
better half, veteran bot. Each was read against itself silenced on the same data.

The Aether Repeater, tier V, before the Phantom Cage:

| Reading                                      | Sigils |
| -------------------------------------------- | ------ |
| Two at their first guess, 16 a bolt          | 0.67   |
| Two at 8 a bolt                              | 0.85   |
| Two at 8 a bolt that reach 9.5 tiles, not 11 | 0.87   |
| Two at 5 a bolt                              | 0.90   |
| Two at 1 a bolt                              | 0.99   |
| Two silenced                                 | 1.06   |
| One at 8 a bolt (content version 34)         | 0.90   |

The Sunlance, tier IV, the Repeater at 8 a bolt:

| Reading                                               | Sigils |
| ----------------------------------------------------- | ------ |
| At its first guess, 18 a strike growing to four times | 0.75   |
| 18 a strike growing to twice                          | 0.86   |
| 6 a strike growing to four times                      | 0.99   |
| 6 a strike growing to two and a half times            | 1.03   |
| 3 a strike growing to four times (content version 34) | 1.10   |
| Silenced                                              | 1.24   |

The Phantom Cage, tier V, the Repeater and the Sunlance at their new numbers, with
Vessa Kirin among the Paragons:

| Reading                                           | Sigils |
| ------------------------------------------------- | ------ |
| No cages                                          | 0.83   |
| Two at their first guess, three phantoms for 12 s | 0.67   |
| Two of two phantoms for 8 s (content version 34)  | 0.73   |

What they show:

- **What cost was their damage.** The Repeater's reach costs nothing that can be
  read, and neither does how far the Sunlance's beam grows. Even a little damage
  costs a good deal: a Repeater at 1 a bolt still costs a raid a twentieth of a
  Sigil, because its 11 tiles reach nearly every troop for the whole raid.
- **So the Repeater does 8 a bolt and the Sunlance 3 a strike**, where they did 16
  and 18. Both keep their reach and their rate of fire, and the Sunlance still grows
  to four times its strength on one raider.
- **One of each at tier V, where it was two.** The first Repeater costs most of what
  two cost, and with one of each, a tier V stronghold that builds everything the
  data allows is one building over its limit of 58, not three.
- **The Phantom Cage sends two phantoms for 8 seconds**, where it sent three for 12.
- **Tier V is far under the target**, at 0.73 where 1.5 is the aim. Each piece
  costs a tenth or so of a Sigil once tuned, and tier V has gained ten of them since
  the morning. What lifts it is in the next section.

### Army room at tiers IV and V

With every defense the design gives tiers IV and V, a good army there earned far
less than at the tiers below. The army room is what lifts it. The better half,
veteran bot, content version 34 with the room changed:

| Tier | Army room                | Sigils |
| ---- | ------------------------ | ------ |
| IV   | 70, the design's         | 0.99   |
| IV   | 90 (content version 39)  | 1.53   |
| V    | 90, the design's         | 0.73   |
| V    | 110                      | 1.12   |
| V    | 130 (content version 39) | 1.49   |

- **Ten more points of room are worth about a quarter of a Sigil at tier IV** and a
  fifth at tier V. Nothing else read today lifts both tiers to the target while
  every defense of the design stays.
- **So tier IV has 90 and tier V 130**, where the design gives 70 and 90. The
  design's numbers are Austin's to change, and he chose these on 29 November 2026,
  out of 80 and 115 or the design's own. A larger army also costs more Aether to
  fill.

### The four Paragons

Vessa Kirin, Isolde Wren and Sol Maren came with first guesses, beside Orrin Vale.
Each was read alone, with `--paragon`, at tier III, the better half, veteran bot.
With no Paragon on either side a raid earns 1.32 Sigils.

| Paragon                                                                  | With the raider only | With the stronghold only |
| ------------------------------------------------------------------------ | -------------------- | ------------------------ |
| Orrin Vale                                                               | 2.05                 | 0.86                     |
| Vessa Kirin as she came, 600 hit points, 30 damage                       | 1.77                 |                          |
| Vessa Kirin at 850 hit points                                            | 1.88                 |                          |
| Vessa Kirin at 800 and 36, with a harder Dash and a quicker Static Field | 1.87                 |                          |
| Vessa Kirin at 1000 and 36 (content version 38)                          | 1.96                 | 0.89                     |
| Isolde Wren                                                              | 2.17                 | 0.81                     |
| Isolde Wren with a Skyfall of 320, not 450                               | 2.16                 |                          |
| Isolde Wren at 30 damage, not 40                                         | 2.14                 |                          |
| Sol Maren                                                                | 2.10                 | 0.89                     |

What they show:

- **Every Paragon is a strong edge**, as Austin chose: on a raid each is worth two
  thirds to five sixths of a Sigil, and at home each takes away about half of one.
- **Vessa Kirin was the weakest on a raid**, and what lifted her was toughness, as it
  was for Orrin. Stronger powers hardly counted. So she has 1000 hit points and 36
  damage, where she had 600 and 30, and her powers are as they came.
- **Isolde Wren and Sol Maren keep their numbers.** Isolde is a little stronger than
  Orrin on a raid, and neither her Skyfall nor her damage moves that much.

### Pairs of Invocations, and the Tremor on what is left

The bots now bring a pair of Invocations, one strike and one aid, where they
brought only Starstrikes and Mending Lights. Reading the pairs at tier V showed two
things.

- **Tremors stacked into a certain kill.** A Tremor took a share of a building's
  full strength, so three at 42% destroyed anything in their circle, the Starheart
  too, with no troops at all, and a Forge holds four at tier IV and five at tier V.
  At 50%, two did, and every raid that brought them took a Sigil. Since the
  simulation's pull request 155 a Tremor takes a share of the strength a building
  has left, so Tremors alone never bring one down. A piece of wall still loses a
  share of its full strength.
- **The new pair was a quarter of a Sigil short at tier V.** With the army room
  then, the Tremor and the Stasis together earned 0.67 where a Starstrike and a
  Mending Light earned 0.92. Each fell a little short alone: 0.86 with a Tremor
  and a Mending Light, 0.81 with a Starstrike and a Stasis. Making the bots cast
  them sooner changed nothing: they already cast every one they carry.

Tier V with 130 army room, three strongholds, three variations, the better half,
veteran bot, each pair brought by every raid (`--invocations`):

| The raider's pair                                  | Sigils |
| -------------------------------------------------- | ------ |
| Starstrikes and Mending Lights                     | 1.58   |
| Tremors at 50% of what is left, Stases of 4 tiles  | 0.63\* |
| Tremors at 60% of what is left, Stases of 4 tiles  | 1.46   |
| Tremors at 70% of what is left, Stases of 4 tiles  | 1.60   |
| Tremors at 70% of what is left, and Mending Lights | 1.68   |
| Starstrikes, and Stases of 4.5 tiles               | 1.51   |
| The pairs by variation, at content version 40      | 1.54   |

\* Read with 90 army room, before Austin's choice of 130.

And tier IV with 90 army room, the same strongholds:

| The raider's pairs                                   | Sigils |
| ---------------------------------------------------- | ------ |
| Starstrikes and Mending Lights                       | 1.64   |
| The pairs by variation, a wall losing 60%            | 1.65   |
| The same with a wall losing 75% (content version 40) | 1.67   |

What they show:

- **A Tremor takes 70% of what a building has left**, where it took 42% of its
  full strength. One Tremor leaves a fresh building with less than a third, two
  with less than a tenth, and none brings it down. With it, Tremors earn what
  Starstrikes do, a little more, as they cost more Aether.
- **A piece of wall loses 75% of its full strength**, where it lost 60%, so that a
  wall still loses more than a building, as the design's "cracks walls" asks, and
  two Tremors still break it. It hardly moves a raid.
- **The Stasis reaches 4 tiles**, where it reached 3.5. Its reach moves a raid
  only a little: even at 4.5 tiles a Starstrike and Stasis pair earns a little
  less than a Starstrike and Mending Light pair. It costs 180 Aether, where a
  Mending Light costs 100, and what it costs is still a first guess.
- **The pairs by variation earn what Starstrikes and Mending Lights do**, 1.67
  against 1.64 at tier IV and 1.54 against 1.58 at tier V, so the bots bring all
  four Invocations from tier IV without changing what a raid earns.

### The Battle Hymn, the Lightstep and the Veil

The bots were taught these three (the rules are in the raiding bot's table), and
each was read as the aid beside Starstrikes, with `--invocations`. All six
stronghold patterns, three variations, the better half, veteran bot. Tier III,
where a Forge holds three, so two Starstrikes and the aid:

| The raider's Invocations                                              | Sigils |
| --------------------------------------------------------------------- | ------ |
| Two Starstrikes and nothing else                                      | 1.24   |
| Three Starstrikes                                                     | 1.41   |
| Two Starstrikes and a Mending Light                                   | 1.40   |
| Two Starstrikes and a Battle Hymn, on troops at defenses              | 1.29   |
| The same Battle Hymn at 60% more damage, for 12 seconds, over 4 tiles | 1.34   |
| A Battle Hymn on any troops that strike, at double damage             | 1.33   |
| Two Starstrikes and a Lightstep                                       | 1.25   |

And tier V with 130 army room, three strongholds, where a Forge holds five, so
three Starstrikes and two of the aid:

| The raider's aid | Sigils |
| ---------------- | ------ |
| Mending Lights   | 1.58   |
| Stases           | 1.51\* |
| Veils            | 1.38   |

\* Of 4.5 tiles.

What they show:

- **A Mending Light is worth a sixth of a Sigil at tier III**, as much as a third
  Starstrike. A Battle Hymn as it is adds a twentieth, and a Lightstep nothing.
  A Veil at tier V is worth a fifth of a Sigil less than a Mending Light.
- **Stronger numbers hardly help the Battle Hymn.** Even at double damage, or 60%
  more for 12 seconds over 4 tiles, it adds only half of what a Mending Light does.
- **Nor does letting it stay with the troops.** A trial rule, never merged, let a
  troop keep a Battle Hymn or a Veil for the zone's whole time once it had stood
  in it, wherever it walked. The Battle Hymn read 1.29 again, and the Veil 1.42
  where it read 1.38. So troops walking out of the zone is not what holds them
  back. A heal keeps troops alive, which is what wins raids; more damage, more
  speed or a few seconds unseen help a raid that is going well already.
- **The Lightstep is seldom cast**, about once in every two or three raids: three
  troops at one wall together is rare, as the troops find the gaps.
- **So the bots do not bring the Battle Hymn or the Lightstep** while another aid
  is in the game, and their numbers stay as they came. A player may still choose
  them. The Veil was made bigger instead: see the next section.

### A bigger Veil, and the Gust

Content version 41. Read at tier V with 130 army room, the three strongholds,
three variations, the better half, veteran bot, as the aid beside three
Starstrikes (or Tremors where it says), two of the aid:

| The raider's aid                                     | Sigils |
| ---------------------------------------------------- | ------ |
| Mending Lights                                       | 1.58   |
| Veils as they came, 3 tiles for 6 seconds            | 1.38   |
| Veils of 4.5 tiles for 10 seconds                    | 1.48   |
| Veils of 5 tiles for 12 seconds                      | 1.54   |
| With Tremors: Mending Lights                         | 1.68   |
| With Tremors: Veils of 5 tiles for 12 seconds        | 1.78   |
| A Gust that does nothing (its push set to 0)         | 1.35   |
| Gusts on defenses shooting at the troops             | 1.34   |
| Gusts on the island's fighters first, then on those  | 1.35   |
| The same, three times as strong                      | 1.35   |
| Gusts that carry the walking troops to their targets | 1.27   |

What they show:

- **A Veil of 5 tiles for 12 seconds is worth about a Mending Light**: a little
  less beside Starstrikes, more beside Tremors. So it now has those numbers
  (it reached 3 tiles for 6 seconds), and the bots bring it in turn with the
  Mending Light and the Stasis from tier V: six pairs where there were four.
  It still costs 220 Aether, where a Mending Light costs 100.
- **A Gust is worth nothing in a raid, however it is aimed.** There is little for
  it to work on. Measured over 70 tier V raids, the island has about one fighter
  of its own at any moment, nearly always its Paragon. Orrin Vale shrugs a Gust
  off, and a beat throws the other three Paragons only a fraction of a tile. About one
  defender's shot is in the air at any moment, and few have long to fly, so
  there is little to bend. Blowing the raid's own troops along breaks off their
  blows, as every throw does, and costs them more than the walk it saves.
- **So the bots do not bring the Gust** while another aid is in the game, and
  its numbers stay as they came. Making it worth a slot would take a new job for
  it, which is a rule, not a number.

### The Siege Tortoise

Content version 42. Read with a trial switch, not kept in the tools, that gave
every tier V raider a Siege Tortoise on top of its army, with one squad aboard:
the army's largest squad of 10 capacity or less. Tier V, 130 army room, the three
strongholds, three variations, the better half, veteran bot:

| The Tortoise                                 | Sigils |
| -------------------------------------------- | ------ |
| None                                         | 1.54   |
| As it came: 2600 hit points, 150 damage      | 2.21   |
| 2600 hit points, 40 damage                   | 2.01   |
| 1500 hit points, 80 damage (its numbers now) | 1.92   |

- **As it came it was worth two thirds of a Sigil**, and hardly a raid that
  brought one earned nothing. It walks through walls straight to the Starheart,
  and it soaks up the defenses' fire for the troops behind it. Less damage
  alone left most of that.
- **At 1500 hit points and 80 damage it is worth about two fifths of a Sigil**,
  about two Cragbacks' worth that take no army room, and its squad comes out
  sooner, deep in the stronghold. That is still a strong edge for the siege
  slot and its cost (300 Skystone and 300 Aether). It has not been read further.

### A three minute truce, and strongholds barely built

Content version 43, by Austin's decision on 29 November 2026 after he played
online with friends: he won a quick match in about two raids, because a raid one
minute in found a stronghold with no walls or defenses yet.

- **The Founding truce is three minutes** in a quick match and a standard one
  (`rules.match`, was one and two). Open war and Starfall are as long as before,
  so the match has as many rounds of raids: a quick match is 14 minutes now and
  a standard one 21.
- **A raid on a stronghold barely built earns less Renown.** A stronghold with
  fewer than half the buildings its tier allows earns its raiders Renown for two
  Sigils at most, and one with fewer than a quarter for one
  (`rules.renown.builtUpPermille`, 500). Walls and traps are not buildings. At
  tier I that is 8 buildings or fewer for two and 4 for one: the stronghold a
  match starts with. The Sigils are still earned. The rule counts buildings and
  not defenses, so that leaving out the defenses does not pay: a Warden would have
  to leave out their economy as well to be counted as barely built.

Read with `playBotMatch`, six quick matches each, before (a truce of one minute,
every Sigil earning Renown) and after:

| Match                      | Raids     | Lead settled at         | Renown from Sigils |
| -------------------------- | --------- | ----------------------- | ------------------ |
| Two veterans               | 7.2 → 7.2 | 10.0 of 12 → 11.3 of 14 | 13.0 → 13.7        |
| A master and a newcomer    | 6.8 → 7.3 | 1.5 → 3.6 minutes       | 17.8 → 15.0        |
| A master and two newcomers | 7.3 → 7.8 | 1.5 → 3.6 minutes       | 18.0 → 16.5        |

A newcomer is a novice bot that places one building every 20 seconds at most.
"Lead settled at" is the last moment the winner was not ahead of everyone.

- **Between equals the match stays open to the end**, as before, with as many raids.
- **A master still beats a newcomer every time**, and no rule should stop that.
  The truce keeps the first raid off until three minutes in, and the newcomer's
  stronghold, barely built, gives up about a sixth less Renown.
- **The bots build faster than a new player.** A novice bot has 16 to 19
  buildings when the truce ends, so the rule almost never touches bots. It is for
  people: the guide now says to put up defenses and walls during the truce, and
  the sky chart says when a rival is barely built.

### A whole match between bots

Since the Warden bot, a number can also be read from whole matches:
`playBotMatch` with two or four of them. First readings, standard matches:

- **No seat has an edge.** Two veterans with the same pattern earn 62 and 60 Renown
  over six matches.
- **The pattern matters more than anything else a bot chooses.** A veteran that builds
  `twin` out-earns one that builds `outposts` by 80 Renown to 55.
- **Building comes before the next tier.** A bot that ascends the moment it can pay,
  before its tier's buildings stand, reaches each tier two or three minutes sooner
  and earns less: 78 Renown to 108 over eight duels.
- **A match moves more slowly than the design expects.** The design's usual times for
  tiers II to V are 2:30, 6:00, 10:00 and 14:00. A veteran reaches them at about
  4:45, 12:00 and 17:00, and tier V hardly ever. In a quick match the
  bots end at tier II or III. Raids are why: a raided stronghold collects nothing for
  two minutes. With half as much income again (Quarry 360 a minute, Aether Well 300,
  five Starshards) the times are about 4:45, 8:30, 12:45 and 17:30. Austin was asked
  on 28 November 2026 and chose to keep today's pace, so income stays as it is.

### What is not tuned yet

- **Flyers in good hands.** The raiding bot lands flyers with everyone else. A
  plan that takes the Stormpiercers down first is still to be written, and the
  flyers' numbers want another look once it is.
- **The Magpie has no job yet.** Every pattern but one leaves its stores outside
  the walls, so every army takes two thirds of the loot and a Magpie takes hardly
  more: it takes more loot than the army beside it in 53% of comparisons at tier
  II. Its worth is loot for little Aether and little time, and that can only be
  judged with stores that are guarded and an economy that prices an army. Until
  then it reads as weak, which as a fighter it is meant to be.
- **The stronghold patterns, and with them the level of tier II.** At tiers I and
  II `keep` and `bastions` hold too well and `outposts` and `twin` too badly. From
  tier III up `keep` falls and `bastions` holds. This is next, with stores inside
  the walls in some patterns and with a master bot.
- **The Siege Tortoise.** No bot fields one yet. Its first tuned numbers were
  read with a trial switch only: see "The Siege Tortoise".
- **Levels 2 to 5 follow one rule and are not tuned one by one.** Every unit and
  every structure but the Launch Plate has five levels, one for each tier
  (`packages/data/src/content/levels.ts`). A level adds a tenth of the first
  level's hit points, damage and healing. A structure's level 2 costs what
  building it cost and each level after that half as much again, and a Wisp is
  busy half the first build time longer each time. A squad costs the same to
  train at every level; researching a level costs the Aether of fifteen points
  of army room of that troop for each step, and takes 30, 45, 60 and 75 seconds.
  A Quarry and an Aether Well give about a fifth more a level, a store holds 500
  more, a Sky Dock's skyship is back 5 seconds sooner and a Garrison Hall holds
  2 more. Both sides grow alike, so a raid between an army and a stronghold of
  the same level goes much as the readings here say, which are all at level 1.
  What does not grow yet: the Paragon, the Invocations, the Warden powers and
  what a knockback throws. No reading has been made above level 1.
- **The later Invocations and the economy.** The Battle Hymn, the Lightstep and
  the Gust hold first guesses. The bots can cast all three but do not bring them:
  see "The Battle Hymn, the Lightstep and the Veil" and "A bigger Veil, and the
  Gust". The economy holds first guesses too: what things cost and how
  fast resources come in. Its pace is Austin's choice: see the match readings
  above.
- **The newer buildings** (Muster Field, Sky Dock, Paragon Sanctum, Wisp Lodge,
  Invocation Forge, Research Spire, Garrison Hall) have hit points in line with
  the others and nothing more. A Garrison Hall stands empty in the bots'
  strongholds: no bot garrisons troops yet.

Next for the balance thread: the stronghold patterns with a master bot, the campaign
strongholds, then teaching the bots the Siege Tortoise and the later Invocations.
