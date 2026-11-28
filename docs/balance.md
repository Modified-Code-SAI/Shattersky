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
  more unit types it is every army of one type, every half-and-half pair, and one
  even mix. Each army fills the tier's capacity as nearly as it can. Squads come in
  whole numbers, so some mixes cannot fill it. A mix that leaves more than a tenth
  of the capacity empty is left out: nobody would bring it.
- **Full strongholds.** Every army raids every pattern with everything the tier
  allows built. These raids give the unit and pattern win rates.
- **Defense duels.** Two sets of one defense each that cost the same Skystone, say
  three Bolt Turrets against two Watchspires, are built into otherwise identical
  strongholds and raided by the same armies. These raids give the defense win rates.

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
  destruction, length and losses, for each tier. This is the feel of the game. The
  target at equal tier is about 1.5 Sigils for the veteran bot: a novice should
  usually fall short of a win and a master should usually get one.
- **Armies.** The same for each army, with its standing.
- **Units, defenses, layout patterns.** The win rate, its margin and a verdict.
  - `TOO STRONG`: over 55% by more than the margin. The design does not allow it.
  - `over the limit, not surely`: over 55%, but chance could explain it.
  - `weak`: under 45%. Not against the rule, but nobody would choose it.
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
   ticks it runs for, has to change with the numbers.
5. Attack cooldowns and wind-ups are tied to animation clips. Tell the art thread
   before changing one by more than a quarter.

## Where the numbers stand

Content version 5 holds the first tuned set: hit points and damage for the three
units, the two defenses and every building.

|                   | Hit points   | Damage   |
| ----------------- | ------------ | -------- |
| Kindling          | 60 to 80     | 12 to 13 |
| Glintshot         | 45 to 30     | 14 to 9  |
| Cragback          | 900 to 750   | 60 to 42 |
| Bolt Turret       | 500 to 700   | 18       |
| Watchspire        | 420 to 800   | 40 to 54 |
| Starheart, tier I | 2400 to 2700 |          |
| Quarry            | 400 to 450   |          |

The Stone Vault (600) and the War Hall (700) kept their hit points. The three
buildings that are new in this version have 450 (Aether Well), 600 (Aether Cistern)
and 500 (Shard Reliquary).

These numbers were tuned with squads against buildings alone, before the bots
could use powers. Nothing has been tuned since: Orrin Vale, the Invocations and
the Warden powers still have their first-guess numbers, and so do the buildings
that came after version 5 (the Invocation Forge and the Research Spire, which the
patterns build at tier II, the Garrison Hall of tier III, and the two traps, which
no pattern lays yet).

Both readings below are of `--seeds 12` on content version 7: 1,944 raids, veteran
bots, tiers I and II.

### The whole game: Paragons, Invocations and Warden powers

This is what a match is, so this is the reading that counts.

- **Over the whole field an equal raid is a fair fight.** The veteran averages 1.52
  Sigils at tier I and 1.53 at tier II, against a target of 1.5. But that average
  hides four very different fights:

  | Who has a Paragon in the raid | Sigils, tier I | Sigils, tier II |
  | ----------------------------- | -------------- | --------------- |
  | Both sides                    | 1.76           | 1.33            |
  | The raider only               | 2.90           | 2.80            |
  | The stronghold only           | 0.46           | 0.77            |
  | Neither side                  | 0.94           | 1.24            |

- **A Paragon decides too much.** Orrin Vale on a raid adds about 1.7 Sigils. With
  the stronghold's own Paragon away, nine such raids in ten at tier I and eight in
  ten at tier II end in total ruin, whatever the army and whatever the layout, and
  more than half the raider's troops come home. At home he takes away about half a
  Sigil. The design calls sending a Paragon raiding "the central risk decision of
  every match". With these numbers it is not a decision: the raid gains more than
  three times what the stronghold loses.
- **Why.** Sigils follow the size of the army steeply: a tier II army with 14%
  more capacity earns half a Sigil more. Orrin Vale has as many hit points as most
  tier I armies, so the defenses spend the first half minute on him. Tried with
  `--paragons raider` on content version 6, with Boulder Hurl at 70 damage: 1,000
  hit points and 50 damage still give 2.3 and 2.4 Sigils, 800 and 40 give 2.0 and
  2.2, 600 and 30 give 1.8 and 2.0. His toughness counts for far more than his
  damage, and Boulder Hurl's damage for hardly anything.
- **At home it is not his hit points**, because he is hardly ever hurt: raiders
  turn on him only when he has hit them and they lived. It is the boulder on a
  huddle of Kindlings, often held still by a Thunderclap first, his knockback, and
  the raiders he draws off the buildings. At tier I even a Paragon that does no
  damage at all costs the raider a fifth of a Sigil.
- **The three units are within the rule.** Kindling 54%, Glintshot 47%, Cragback
  49%, with margins of 4 to 6. Each has its fight: Glintshots win 58% when a
  Paragon is at home and 38% when neither side has one, and Kindlings the other
  way round. That is what the design asks of units, and it gives a scouting raider
  something to decide.
- **The defenses are close.** Bolt Turret 45%, Watchspire 55%, with margins of 6.
- **Packed strongholds still hold too well.** `keep` wins 69% of its comparisons,
  `corner` 61% and `sprawl` 58%, against 30% for `outposts` and 34% for `twin`.
- **A defender's powers are worth the Aether.** With no Paragon on either side a
  tier I raid earns 0.94 Sigils against 1.53 with nobody watching: the defender's
  300 Aether of Warden powers has no answer at tier I, where a raider has no
  Invocations yet. At tier II the raider's two Invocations cancel it (1.24 against
  1.25).
- **Every power gets used.** A raid sees about three boulders and one Ground Slam,
  both Invocations in most raids at tier II, and each Warden power about once.

So `pnpm balance --gate` fails today, on `keep`.

### Squads against buildings (`--troops-only`)

For comparison, the same raids with no powers on either side:

- 1.53 Sigils at tier I and 1.25 at tier II.
- Kindling 57%, Glintshot 46%, Cragback 46%, with margins of 3. With nobody
  watching, a huddle of Kindlings is the quickest way through a building.
- Bolt Turret 50%, Watchspire 50%.
- `keep` 80%, `corner` 80%, `outposts` 8%. Blasts do pull the packed patterns
  down, but not far enough yet.

### What the bot's skill does to the patterns

How well a pattern holds depends on who attacks it. The veteran that only stormed
the Starheart earned half a Sigil from a `corner` stronghold, because the shortest
way to that Starheart is through its walled side. Once it learned to take the
outskirts instead, it earned 1.2. So a pattern is judged with a bot that knows the
well-known plans, and a finding about patterns is checked with `--bot master`
before a number is changed for it.

Part of the lead is real all the same. On content version 5 a master earned 1.4
Sigils from a `keep` or a `corner` at tier II, and 2.2 from `outposts`.

Next for the balance thread: bring Orrin Vale down to what a Paragon should be
worth (that is a design choice, and it has been put to Austin), then give the
powers, the traps and the newer buildings their first tuned numbers and add the
Cometcaster, the splash defense of tier II. The packed patterns are judged again
after that: what is left of their lead is for the blasts to answer.
