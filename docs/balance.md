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
  empty is left out: nobody would bring it.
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

Content version 10 holds the second tuned set. It is the first that was tuned with
the whole game in the raids: Paragons, Invocations, Warden powers, traps, and the
four buildings every stronghold now has.

The Tuskram, the Vaulter and the Phasewalker came in at the same time, with first
guesses for numbers. They are not in the readings below, and they are the next to
be tuned.

|                      | Hit points   | Damage                          |
| -------------------- | ------------ | ------------------------------- |
| Kindling             | 80           | 13 to 15                        |
| Glintshot            | 30 to 36     | 9 to 11                         |
| Cragback             | 750          | 42 to 45                        |
| Orrin Vale           | 1400 to 800  | 70 to 50                        |
| Bolt Turret          | 700 to 580   | 18                              |
| Watchspire           | 800 to 660   | 54                              |
| Cometcaster (new)    | 740          | 35 to everyone within 1.5 tiles |
| Starheart, tier I    | 2700         |                                 |
| Every other building | a fifth less |                                 |
| Snapmine             |              | 120 to 60                       |
| Starstrike           |              | 300 to 350                      |

What changed, and why:

- **Orrin Vale is "a strong edge".** Austin decided that a Paragon on a raid should
  be worth about one Sigil. At 1,400 hit points he was worth 1.7: he had as many hit
  points as a whole tier I army, and the defenses spent the first half minute on
  him. At 800 and 50 he is worth about one (see below). His powers kept their
  numbers.
- **The Cometcaster** is the splash defense of tier II. It lobs a boulder every
  3.5 seconds at ground troops between 3 and 8 tiles away, and the boulder lands
  where its target stood. So it punishes a packed squad that stands still to fight,
  and misses one that is walking. Its first numbers (range 10, damage 40, every 3
  seconds) took nearly half a Sigil off every tier II raid and won 55 to 58% of its
  comparisons. A second one comes at tier III.
- **Traps are in the strongholds**, so they are in the numbers. They cost a
  raider 0.1 Sigils at tier I and 0.15 at tier II. A tier II stronghold has three
  Snapmines and two Launch Plates. In a raid on it about one mine goes off, and a
  plate in every second raid. The mines fell about one Glintshot and the plates
  throw one troop, most often a Kindling, off the rim, of 26 that landed. A
  Snapmine at 120 could fell a whole squad of Glintshots or Kindlings at a touch,
  which let a thing nobody can see decide a raid. At 60 it fells Glintshots and
  leaves Kindlings standing, so it takes two to stop a squad of those.
- **The general level.** With traps, the Cometcaster and a Paragon that no longer
  soaks up a stronghold's fire, a raid earned 1.1 Sigils at tier I and 0.8 at tier
  II. Buildings a fifth weaker and troops that hit a little harder bring both to
  1.35. One number at a time moves the level very little: 15% more hit points for
  every troop is 0.1 Sigils, 20% more damage is 0.15, and a Starheart with a tenth
  less is nothing.
- **Heights.** Six buildings whose height was a guess now have the height of their
  model, so a tall building that topples falls as far as it looks.

Both readings below are of `--seeds 12` with these numbers and the three units
they were tuned with (Kindling, Glintshot, Cragback): 2,520 raids, veteran bots,
tiers I and II.

### The whole game: Paragons, Invocations, Warden powers and traps

This is what a match is, so this is the reading that counts.

- **An equal raid earns a little under the target.** The veteran averages 1.34
  Sigils at tier I and 1.37 at tier II, against a target of 1.5. A quarter of raids
  earn nothing, and one in ten at tier I and one in six at tier II ends in total
  ruin. The four fights behind the average:

  | Who has a Paragon in the raid | Sigils, tier I | Sigils, tier II |
  | ----------------------------- | -------------- | --------------- |
  | Both sides                    | 1.46           | 1.22            |
  | The raider only               | 2.21           | 2.44            |
  | The stronghold only           | 0.64           | 0.60            |
  | Neither side                  | 1.06           | 1.21            |

- **What a Paragon is worth.** On a raid, 1.2 Sigils against a stronghold whose
  own Paragon is away, and 0.6 to 0.8 against one whose Paragon is at home: about
  one. At home he takes 0.4 to 0.6 off the raider. That is the "central risk
  decision" the design asks for. Sending him is worth more than keeping him, but a
  Warden raided by a Paragon while their own is away is ruined outright in four
  raids in ten at tier I and six in ten at tier II.
- **The three units are within the rule.** Cragback 55%, Glintshot 49%, Kindling
  47%, with margins of 4 to 6. Each has its fight: Glintshots win 57% when only the
  stronghold has a Paragon and 38% when only the raider has one, and Kindlings the
  other way round.
- **The three defenses are within the rule.** Bolt Turret 49%, Cometcaster 50%,
  Watchspire 53%, with margins of 3 to 6.
- **Mixed armies win.** At tier II the best armies are five or six squads of
  Glintshots behind two or three Cragbacks (67 to 69% standing). The worst are seven
  Cragbacks alone (28%) and Glintshots with no Cragback in front of them (32 to
  37%).
- **Packed strongholds still hold too well.** `keep` wins 70% of its comparisons,
  `bastions` 58% and `corner` 57%, against 25% for `outposts` and 36% for `twin`.
  A `keep` at tier I gives up 0.83 Sigils and `outposts` 1.75.
- **Every power gets used.** A raid sees about three boulders and one Ground Slam,
  both Invocations in most raids at tier II, and each Warden power about once.

So `pnpm balance --gate` fails today, on `keep`.

### The same raids without traps, and without powers

For comparison, two more readings of the same strongholds.

With `--no-traps`: 1.44 Sigils at tier I and 1.53 at tier II. The units and the
defenses stand where they stand with traps, to within a point, and the patterns to
within five. So traps make every raid a little harder and favour nobody.

With `--troops-only`, which leaves out every power on both sides:

- 1.61 Sigils at tier I and 0.89 at tier II. At tier II a raider's Paragon and two
  Invocations count for more than a defender's Paragon and Warden powers. At tier
  I, where a raider has no Invocations, it is the other way round.
- Cragback 50%, Glintshot 48%, Kindling 52%, with margins of 4.
- Bolt Turret 48%, Cometcaster 52%, Watchspire 52%.
- `keep` 84%, `corner` 69%, `outposts` 9%. Blasts and Paragons do pull the packed
  patterns down, but not far enough yet.

### What the bot's skill does to the patterns

How well a pattern holds depends on who attacks it. The veteran that only stormed
the Starheart earned half a Sigil from a `corner` stronghold, because the shortest
way to that Starheart is through its walled side. Once it learned to take the
outskirts instead, it earned 1.2. So a pattern is judged with a bot that knows the
well-known plans, and a finding about patterns is checked with `--bot master`
before a number is changed for it.

### What is not tuned yet

- **Tier II has no answer to the Cometcaster yet.** The design gives it two: fast
  troops and anything that gets close. The Magpie is the first, and it is the next
  unit in. Until then a tier II raid is a little harder than it should be.
- **The Stormpiercer** waits for the first flyer: an anti-air defense cannot be
  judged with nothing in the air.
- **Levels 2 to 5** of everything, research costs and times, and the economy
  (what things cost and how fast resources come in) still hold first guesses.
- **The newer buildings** (Muster Field, Sky Dock, Paragon Sanctum, Wisp Lodge,
  Invocation Forge, Research Spire, Garrison Hall) have hit points in line with
  the others and nothing more. A Garrison Hall stands empty in the bots'
  strongholds: no bot garrisons troops yet.

Next for the balance thread: the Magpie, the Flarecaster and the Colossus as data
entries, numbers for the Tuskram, the Vaulter and the Phasewalker when the
simulation has them, then the packed patterns again with a master bot.
