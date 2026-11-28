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
pnpm balance --set units.glintshot.levels.0.hp=40
                              try a number without editing the data
pnpm balance --gate           exit with an error when the 55% rule is surely broken
```

The same options always print the same report, on any machine.

## The pieces

| Piece               | Where                                 | What it is                                                             |
| ------------------- | ------------------------------------- | ---------------------------------------------------------------------- |
| Raid runner         | `src/raid.ts`                         | Plays a raid with no graphics and reports what happened                |
| Raiding bot         | `src/bots/`                           | A computer Warden's attack, at three levels                            |
| Stronghold patterns | `src/layouts/`                        | Six ways to lay out a stronghold, and the check that a layout is legal |
| The field           | `src/balance/field.ts`                | Every raid a balance run plays                                         |
| The reading         | `src/balance/analyse.ts`, `report.ts` | Win rates, findings and the printed report                             |

Everything is exported from `@shattersky/balance`.

## The raiding bot

A bot plays the way a player does. It looks at the stronghold it is raiding, decides
where each squad lands and what it goes for first, and sends the same `landSquad`
commands a player's clicks would. After that the troops fight on their own, as they
do for everyone.

| Level   | How it plays                                                                                                                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Novice  | Picks a side at random and trickles its squads in one at a time, in no order, with no targets.                                                                                                        |
| Veteran | Comes from the side that looks cheapest, tanks first, the rest in a tight group, one squad round the back. Then it plays that plan and three other well-known ones out in its head and uses the best. |
| Master  | The same with 24 plans, the last of them fine-tuning the best: the timing, the spacing, who leads.                                                                                                    |

"In its head" means on a copy of the stronghold built only from what a raider can
see, with dice of its own. So a bot knows nothing a careful player could not work
out. It does not see hidden traps, and the real raid does not unfold exactly as the
imagined one did.

To seat one:

```ts
import { createRaidBot } from '@shattersky/balance';

const bot = createRaidBot({ seat: 2, difficulty: 'veteran', seed: 7 });
// Once every tick, before the simulation steps:
const commands = bot.act(sim.world); // Command[] for seat 2
```

- A bot only acts while its seat has a raid going. Something else must send
  `startRaid`. Choosing when to raid, and whom, comes with the economy.
- A bot thinks during the 15 seconds of scouting. In a game, pass `trialsPerAct: 1`
  so that it plays out one plan a tick and never stalls a frame. The balance tools
  let it think all at once.
- The same seed and the same raid give the same play on every machine. The bot's
  own sums use only whole-number maths and the simulation's `fx` functions.
- `driveBots([bot, ...])` numbers the commands of several bots for `runRaid`.

Bots do not yet land a Paragon or cast Invocations. That is the next step for them.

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
at the same tier.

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

The field is built from the game data alone. A new unit or defense joins it the
moment it is added to the data.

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

A run on these numbers (`pnpm balance --seeds 12`: 1,944 raids, veteran bot, tiers
I and II) says:

- **An equal raid is a fair fight.** The veteran bot averages 1.47 Sigils at tier
  I and 1.27 at tier II, and takes all three in about one raid in forty. Raids
  last about 80 seconds of the 120. That is a little under the target of 1.5 on
  purpose: the bots do not use a Paragon or Invocations yet, and those will add
  to every attack.
- **The units are even.** Cragback 48%, Glintshot 50%, Kindling 51%, each within
  its margin of 50%. Their best armies are mixed ones: five squads of Glintshots
  behind three Cragbacks does best at tier II, and seven Cragbacks alone does
  worst.
- **At tier I alone the Glintshot leads the Kindling**, 58% to 42% with a margin
  of 8 either way. There is no tank at tier I, so Kindlings have nobody to walk
  behind. A Paragon is that tank, so this is measured again when the bots land
  one.
- **The defenses are even.** Bolt Turret 49%, Watchspire 51% for their Skystone.
- **Packed strongholds still hold far too well.** `corner` wins 87% of its
  comparisons and `keep` 80%, against 10% for `outposts`. A veteran earns half a
  Sigil from a `keep` and two from `outposts`. No change to these numbers mends
  that. Packing is meant to be punished by blasts (Starstrike, Boulder Hurl, the
  Cometcaster), and no bot throws one yet. So `pnpm balance --gate` fails today,
  on the patterns only.

Next for the balance thread: bots that land a Paragon, use its powers and cast
Invocations, and a defending bot that uses the Warden powers. Then the patterns
are judged again, and the numbers are tuned again with everything in play.
