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
pnpm balance --no-traps       strongholds without their Snapmines and Launch Plates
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
| The bots            | `src/bots/`                           | A computer Warden's attack and its defense, at three levels            |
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
| Tank    | 100 hit points or more for each point of capacity: the Cragback, the Colossus                       | First, each at a defense of its own, to take the fire.                                                                |
| Breaker | Seeks walls: the Tuskram                                                                            | First of those behind the tanks, and left to itself. It outruns the others and has the wall open when they arrive.    |
| Melee   | Everything else that fights up close: the Kindling, the Vaulter, the Phasewalker, the Thunder Manta | Behind the tanks, in a tight group.                                                                                   |
| Ranged  | A reach of two tiles or more: the Glintshot, the Flarecaster                                        | After the melee squads.                                                                                               |
| Looter  | Seeks resources: the Magpie                                                                         | Away from the fight, beside the collectors and stores that no defense covers, once the tanks have the defenses' eyes. |

A Vaulter seeks defenses as a Cragback does, but it is too slight to stand in front
of anyone, so it is not a tank. A unit that flies, leaps, blinks or walks through
walls does not count walls as being in its way when the bot picks a side, and the
fire it expects is only that of the defenses that can reach its layer.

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
  `startRaid`. Choosing when to raid, and whom, comes with the match-level bot.
- A bot thinks during the 15 seconds of scouting. In a game, pass `trialsPerAct: 1`
  so that it plays out one plan a tick and never stalls a frame. The balance tools
  let it think all at once.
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

Two things are the same in every pattern, because any careful Warden would do them:

- **The Paragon Sanctum and the Garrison Hall stand close to the Starheart.** A
  Paragon at home starts at its Sanctum's door and a garrison comes out of its
  hall, so where those two stand decides where the stronghold's own fighters meet
  the raid.
- **Traps.** Once the buildings and walls stand, `layTraps` hides every trap the
  tier allows. A Snapmine goes on open ground right beside a building that
  raiders can walk to, the outermost buildings first, since raiders reach those
  first and bunch up to attack them. A Launch Plate goes at the edge of the
  build area, on the way in to an outer building, and faces whichever way throws
  light troops over the rim. No two traps lie within three tiles of each other.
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

- **Traps.** Every stronghold has the traps its tier allows, laid as described
  under "Stronghold patterns". `--no-traps` leaves them out, and the difference
  between the two runs is what the traps are worth.
- **Powers.** Both sides play what their tier has. The raider carries as many
  Invocations as its Invocation Forge holds, shared out evenly among those its tier
  unlocks: at tier II, one Starstrike and one Mending Light. The defender has 300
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

Content version 14 holds the third tuned set. It keeps the second set (content
version 10: the whole game in the raids, Orrin Vale as "a strong edge", the
Cometcaster, traps in every stronghold) and adds two things: walls that are worth
breaking, and first tuned numbers for the six units that came after the reference
corner.

|                   | Hit points | Damage                                             |
| ----------------- | ---------- | -------------------------------------------------- |
| Kindling          | 80         | 15                                                 |
| Glintshot         | 36         | 11                                                 |
| Cragback          | 750        | 45                                                 |
| Tuskram           | 320 to 400 | 60 to 40, and six times that to a wall (was four)  |
| Magpie (new)      | 60         | 12, and twice that to collectors and stores        |
| Vaulter           | 380 to 320 | 55 to 38                                           |
| Flarecaster (new) | 160        | 34 to every building and defender within 1.2 tiles |
| Phasewalker       | 420 to 340 | 70 to 50                                           |
| Colossus (new)    | 2700       | 180                                                |
| Orrin Vale        | 800        | 50                                                 |
| Wall              | 300 to 600 |                                                    |
| Gate              | 360 to 720 |                                                    |
| Bolt Turret       | 580        | 18                                                 |
| Watchspire        | 660        | 54                                                 |
| Cometcaster       | 740        | 35 to everyone within 1.5 tiles                    |
| Starheart, tier I | 2700       |                                                    |
| Snapmine          |            | 60                                                 |
| Starstrike        |            | 350                                                |

The Thunder Manta, the Mendwing and the Siege Tortoise hold the simulation thread's
first guesses. With them the Manta is far too strong, for a reason that its numbers
alone will not mend (see "Tiers III to V" below). No bot fields a Siege Tortoise
yet.

**Movement speeds are settled.** The art times each unit's running clip to its
speed, so a changed speed makes feet slide. Units are tuned with hit points,
damage, capacity and cost. In tiles a second: Kindling 3.0, Glintshot 2.2, Cragback
1.4, Tuskram 3.4, Magpie 4.5, Vaulter 2.6, Flarecaster 2.0, Phasewalker 2.8,
Colossus 1.1, Siege Tortoise 1.4.

What changed in this set, and why:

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
and 8 at tier II, veteran bots, 3,168 raids.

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

These tiers are not finished. Their strongholds have only the three defenses of
tiers I and II, more of them, all at level 1, and none of the seven later defenses.
The patterns were never judged there either, and two of them are badly off: from
tier III up a `keep` falls in seven raids of ten and `bastions` in hardly any. What
these runs are good for is setting the new units against each other in the same
strongholds.

**The Thunder Manta breaks these tiers as it stands.** With its first numbers it
wins 82% of its comparisons at tier III and 78% at tier V, and an army with seven
or more of them takes three Sigils in nearly every raid. Only a Watchspire can shoot at
the air, a tier III stronghold has three of them, and the Manta's eggs burst on
everything within 1.2 tiles. No change to its hit points mends that: it needs
something that shoots back. So the next pull request brings the Stormpiercer, the
anti-air defense of tier II, and tunes the two together.

Until then the other units are read with the Manta left out of every army
(`--without thunderManta`), four variations of each stronghold. The readings were
made just before the Mendwing came into the data, so no army in them holds one:

|                         | Tier III   | Tier IV    | Tier V     |
| ----------------------- | ---------- | ---------- | ---------- |
| Sigils, every army      | 1.42       | 1.65       | 1.86       |
| Sigils, the better half | 1.60       | 1.85       | 2.10       |
| Kindling                | 55% +/- 12 | 53% +/- 18 | 50% +/- 9  |
| Glintshot               | 51% +/- 12 | 49% +/- 12 | 50% +/- 11 |
| Cragback                | 59% +/- 3  | 54% +/- 3  | 48% +/- 5  |
| Tuskram                 | 38% +/- 21 | 49% +/- 15 | 54% +/- 13 |
| Magpie                  | 41% +/- 9  | 37% +/- 8  | 33% +/- 1  |
| Vaulter                 | 49% +/- 7  | 47% +/- 6  | 53% +/- 9  |
| Flarecaster             | 46% +/- 6  | 43% +/- 8  | 43% +/- 12 |
| Phasewalker             |            | 53% +/- 5  | 49% +/- 7  |
| Colossus                |            |            | 54% +/- 7  |

Tier III was played on all six patterns, tier IV on `keep`, `bastions`, `outposts`
and `twin`, and tier V on the first three of those, to keep each run short.

- **The three that were far too strong are inside the rule**: the Vaulter at 47 to
  53%, the Phasewalker at 49 to 53% and the Colossus at 54%.
- **The Tuskram and the Flarecaster are brought a few at a time.** In armies that
  are mostly one unit, the Tuskram wins 49 to 53% of its comparisons as the rest
  and the Flarecaster 47 to 49%. The best armies of tier V include ten
  Flarecasters behind two Colossi, and nine Kindlings with fifteen Tuskrams.
- **The Cragback is over the limit at tier III** (59%), and only there. A tier III
  stronghold has more of the same three defenses and nothing new that is made to
  hurt a tank. It is left alone until the later defenses are in.
- **A raid earns more with every tier**, because the armies grow and the defenses
  only multiply. The later defenses and levels 2 to 5 are what will bring that
  back to the target.

### What the bot's skill does to the patterns

How well a pattern holds depends on who attacks it. The veteran that only stormed
the Starheart earned half a Sigil from a `corner` stronghold, because the shortest
way to that Starheart is through its walled side. Once it learned to take the
outskirts instead, it earned 1.2. So a pattern is judged with a bot that knows the
well-known plans, and a finding about patterns is checked with `--bot master`
before a number is changed for it.

### What is not tuned yet

- **The Thunder Manta, the Mendwing and the Stormpiercer.** The Manta is as said
  above. The Mendwing, the flying healer of tier IV, came into the data as this set
  was finished and has not been read properly yet. Like the Manta it can only be
  shot at by a Watchspire, and the bots land it with the melee squads for want of
  a better plan. All three are next.
- **The Magpie has no job yet.** Every pattern but one leaves its stores outside
  the walls, so every army takes two thirds of the loot and a Magpie takes hardly
  more: it takes more loot than the army beside it in 53% of comparisons at tier
  II. Its worth is loot for little Aether and little time, and that can only be
  judged with stores that are guarded and an economy that prices an army. Until
  then it reads as weak, which as a fighter it is meant to be.
- **The stronghold patterns, and with them the level of tier II.** At tiers I and
  II `keep` and `bastions` hold too well and `outposts` and `twin` too badly. From
  tier III up `keep` falls and `bastions` holds. This comes after the Manta, with
  stores inside the walls in some patterns and with a master bot.
- **The Siege Tortoise.** No bot fields one yet.
- **Levels 2 to 5** of everything, the seven later defenses, research costs and
  times, and the economy (what things cost and how fast resources come in) still
  hold first guesses or are missing.
- **The newer buildings** (Muster Field, Sky Dock, Paragon Sanctum, Wisp Lodge,
  Invocation Forge, Research Spire, Garrison Hall) have hit points in line with
  the others and nothing more. A Garrison Hall stands empty in the bots'
  strongholds: no bot garrisons troops yet.

Next for the balance thread: the Stormpiercer with the Thunder Manta and the
Mendwing, then the stronghold patterns, then the campaign strongholds.
