# The three shared interfaces

Shattersky is built by several threads at once. They can work in parallel because
they agree on three interfaces, and only on those. This file explains them. The
types themselves are the reference, and each one carries its own comments.

| Interface                      | What it is                                                                 | Where it lives                                  |
| ------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------- |
| 1. Commands and readable state | What goes into the simulation, and what can be read back out               | `packages/protocol/src/commands.ts`, `state.ts` |
| 2. Game data format            | Every unit, building and power, as plain data                              | `packages/data/src/format.ts`                   |
| 3. Events                      | What happened during a tick, for the renderer, the audio and the interface | `packages/protocol/src/events.ts`               |

Read ["Changing an interface"](#changing-an-interface) before you change any of them.

## The picture

```
   game data (interface 2)
            |
            v
commands -> SIMULATION -> readable state  (interface 1)
(interface 1)     |
                  +-----> events          (interface 3)
```

- The **simulation** (`packages/sim`) is the game. It holds every rule and has no
  graphics, no sound and no networking in it.
- The only way to change anything is to send a **command**.
- Everyone else **reads**: the renderer, the interface, the audio, the bots and the
  server look at the state and listen to the events. They never write.
- The same simulation code runs in every browser and on the server. Given the same
  starting setup and the same commands, it gives the same result everywhere, exactly.
  That promise is called determinism, and the rules below exist to keep it.

## Ground rules for all three

**Numbers are whole numbers.** There are no fractions anywhere in the state, in a
command, in an event or in game data. A missing value is `null`, never `undefined`.
Everything is plain data that survives a trip through JSON unchanged.

**Positions are fixed-point.** A position or distance is a `Fixed`: a whole number
that counts 1/65536ths of a tile. So `65536` means 1.0 and `98304` means 1.5.
`packages/protocol/src/fixed.ts` has the conversions. Use `fixedToFloat` to draw,
and `fixedFromFloat` only to turn a player's click into a position.

**Game data uses friendlier whole numbers**, and the field name says which:

| Field name ends in | Unit                                  | Example                         |
| ------------------ | ------------------------------------- | ------------------------------- |
| `Milli`            | thousandths of a tile                 | `rangeMilli: 4500` is 4.5 tiles |
| `Ms`               | milliseconds, always a multiple of 50 | `cooldownMs: 800` is 16 ticks   |
| `Permille`         | thousandths of a whole                | `breachPermille: 500` is 50%    |

**Where things are.** Every position is local to one island. The island fits in a
square of 44 by 44 tiles with its corner at (0, 0), so its centre is at (22, 22).
One tile is one metre. `x` runs east, `y` runs north, `height` is up. Tile
`(tx, ty)` covers the ground from `(tx, ty)` to `(tx + 1, ty + 1)`. The renderer
maps simulation `(x, y, height)` to three.js `(x, height, y)`.

Structures may stand within 17 tiles of the centre (the build area). From there to
the rim at 22 tiles is the landing ring, where squads come down.

**Directions.** An `Angle` is a whole number from 0 to 65535, with 65536 to the
full turn. 0 points east and 16384 points north. A structure's `Facing` is a
quarter turn: 0 east, 1 north, 2 west, 3 south.

**Time is counted in ticks.** The simulation runs 20 ticks a second, 50 ms each.
`tick` starts at 0 and the first step is tick 1. Every moment in the state is a tick
number, such as `landTick` or `phaseEndsTick`. `packages/protocol/src/time.ts`
converts.

**Ids.** A seat (`PlayerId`) is 0 to 3, and a seat's island has the same number.
Everything the simulation creates gets an `EntityId`: whole numbers from 1, handed
out in order and never reused in a match. Type ids such as `kindling` or
`boltTurret` are lower camel case and unique across all of game data.

**Order.** Every list is in a fixed order, the same on every machine: by seat, or
by rising id.

## Interface 1, first half: commands

A command is one thing a player or a bot asks for. It is a small plain object.
The server wraps it as a `PlayerCommand` with the seat that sent it and that seat's
running count `seq`. A replay is nothing more than the list of commands with the
tick each one ran on.

The simulation checks every command when it runs. One that is not allowed changes
nothing and produces a `commandRejected` event with a `RejectReason`.

| Command             | What it asks for                                                | In the skeleton                   |
| ------------------- | --------------------------------------------------------------- | --------------------------------- |
| `placeStructure`    | Place a new structure on your island                            | Yes, at once and for free         |
| `moveStructure`     | Move one of your structures                                     | Yes                               |
| `upgradeStructure`  | Raise a structure one level. On the Starheart this is Ascension | Not yet                           |
| `setStructureMode`  | Switch a structure's mode                                       | Not yet                           |
| `rearmTraps`        | Re-arm sprung traps                                             | Not yet                           |
| `trainSquad`        | Train one squad                                                 | Not yet                           |
| `prepareInvocation` | Prepare one Invocation                                          | Not yet                           |
| `startResearch`     | Research the next level of a unit or Invocation                 | Not yet                           |
| `garrisonSquad`     | Send a squad to a Garrison Hall                                 | Not yet                           |
| `startRaid`         | Launch the skyship at a rival: scout, then assault              | Yes                               |
| `landSquad`         | Land a squad in the landing ring, with an optional first target | Yes                               |
| `landParagon`       | Land your Paragon                                               | Not yet                           |
| `castInvocation`    | Cast a prepared Invocation at a spot                            | Not yet                           |
| `orderParagon`      | Tell your Paragon to move or attack                             | Not yet                           |
| `useParagonPower`   | Use one of your Paragon's three powers                          | Not yet                           |
| `retreat`           | End your raid now                                               | Yes, for a raid with one attacker |
| `useWardenPower`    | Use a Warden power while defending                              | Not yet                           |

"Not yet" means the command is fully typed and the simulation answers it with the
reason `notImplemented`. Its shape is agreed, so the interface thread can already
build the button for it.

**A squad's first target** is how the player steers a landing, as Austin asked:
you choose where the squad comes down and, if you like, what it goes for first.
`firstTarget` is a structure, a spot to walk to, or `null` to let the squad choose
for itself. After that the squad fights on its own, by its unit type's `seeks` rule.

**Nothing in a command is trusted.** A command's contents come from a player's
machine. The simulation checks every value before using it, and refuses anything
that is not a whole number with the reason `malformed`. The server must still check
that a message has the right shape before it builds a `PlayerCommand`.

## Interface 1, second half: readable state

`Simulation.world` is a `WorldView`: everything there is to read, as of the end of
the latest tick.

| Part          | What it holds                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `tick`        | How many ticks have run                                                                                   |
| `match`       | Mode, length, phase (Founding, Open war, Starfall, ended) and when the phase ends                         |
| `players`     | By seat: team, Renown, tier, resources, army, squads ready, Paragon, Wisps, shield, skyship, current raid |
| `islands`     | By seat: size, centre, build radius, rim radius                                                           |
| `structures`  | Type, owner, tile, facing, level, hit points, state, whether raiders may see it                           |
| `units`       | Kind, type, owner, island, squad, position, height, facing, hit points, state, target                     |
| `landings`    | Squads on their way down as comets, with launch and landing ticks                                         |
| `projectiles` | Shots in flight: from, to, launch and landing ticks, arc height                                           |
| `zones`       | Lasting area effects such as a Mending Light                                                              |
| `raids`       | Every raid of the match: attackers, defender, phase, Sigils, destruction, loot, how it ended              |

Three things to know when reading it:

- **It is live.** The simulation updates these same objects each tick. Read what
  you need after each step and keep no references between steps.
- **To move things smoothly**, copy the positions before a step and blend toward
  the new ones. `apps/client/src/render/entities.ts` shows the pattern.
- **A destroyed structure stays** in the list as rubble with the state `destroyed`.
  **A unit that dies leaves** the list on the same tick, and a `unitDied` event says
  where and how. A structure with `hidden: true` is a trap that raiders must not be
  shown.

## Interface 2: the game data format

Every unit, structure, Paragon, Invocation and Warden power is an entry in a list,
in the format in `packages/data/src/format.ts`. The simulation reads it, the client
shows it, and the balance tools tune it. The content itself is in
`packages/data/src/content/`.

| List                          | One entry describes                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `rules`                       | The numbers of a match: phase lengths, island size, raid timings, Sigils, loot, shields, Renown               |
| `ascension`                   | What each of the five tiers grants: army capacity, structure limit, Wisps                                     |
| `units`                       | Squad size, capacity, speed, size, mass, what it seeks, its attack, its traits, and numbers per level         |
| `structures`                  | Category, footprint, height, limits per tier, its weapon or what it produces or stores, and numbers per level |
| `paragons`                    | A hero: movement, attack, three powers, numbers per level                                                     |
| `invocations`, `wardenPowers` | A power: how it is aimed, cooldown, cost, range, size, duration, and the numbers its rule reads               |

**Adding a unit or a building is a data entry.** A new behaviour needs at most one
new rule in the simulation and one new name here: a `UnitTrait` kind, or an
ability's `behaviour`. An ability's shape lives in the simulation rule named by
`behaviour`, and the numbers that rule reads live in the data, in `params`.

**Attack timing follows the animation.** In an attack, `cooldownMs` is the whole
cycle and `windupMs` is the moment in it when the blow lands or the shot leaves. The
attack clips are made to these numbers, and the models' `manifest.json` records the
hit time of each clip. The data decides the outcome: the renderer plays a clip a
little faster or slower so that its hit lands at `windupMs`. A power with a cast
animation can carry a `windupMs` of its own. If one of these values needs to move by
more than about a quarter, tell the art thread so that the clip can be retimed.

**The data is checked.** `validateGameData` lists everything wrong with a data set:
a fraction, a duration that does not fall on a tick, a repeated id, a defense with
no damage, a missing Starheart. A test runs it on the shipped content, and the
simulation refuses to start on data that fails it.

**What is in it today** is the milestone 1 set: Kindling, Glintshot, Cragback, the
Starheart, walls, five buildings, Orrin Vale, two Invocations and the three Warden
powers. Names, roles, squad sizes, capacities, footprints and the match rules come
from the design. Every other number is a placeholder for the balance thread.

Bump `contentVersion` in `packages/data/src/content/index.ts` whenever a value
changes, so two machines can tell whether they agree.

## Interface 3: events

An event says that something happened during a tick. `Simulation.step` returns the
tick's events in order. The renderer and the audio react to them with effects,
sounds and camera shake. The interface uses them for alerts and the raid log.

Events are output only. They never feed back into the simulation and are not part
of the state or its checksum. Each event carries what a listener needs without
looking anything up, because the thing it is about may already be gone.

| Group            | Events                                                                                            | In the skeleton |
| ---------------- | ------------------------------------------------------------------------------------------------- | --------------- |
| Commands         | `commandRejected`                                                                                 | Yes             |
| The match        | `matchPhaseChanged`, `renownChanged`                                                              | Yes             |
| The stronghold   | `structurePlaced`, `structureMoved`, `structureDamaged`, `structureDestroyed`                     | Yes             |
|                  | `structureCompleted`, `ascended`, `structureRebuilt`, `trapSprung`                                | Not yet         |
| Raids            | `raidStarted`, `raidAssaultStarted`, `sigilEarned`, `raidEnded`, `shieldRaised`                   | Yes             |
|                  | `lootTaken`                                                                                       | Not yet         |
| Squads and units | `squadLaunched`, `squadLanded`, `unitAttacked`, `unitDied`, `projectileFired`, `projectileLanded` | Yes             |
|                  | `unitDamaged`, `unitKnockedBack`                                                                  | Not yet         |
| Powers           | `invocationCast`, `paragonPowerUsed`, `wardenPowerUsed`, `paragonRevived`                         | Not yet         |

The moments that most need a good effect and sound are `squadLanded` (the comet
hits), `unitAttacked` and `structureDamaged` (the swing and the hit),
`structureDestroyed` (the collapse, with the way a tall structure topples) and
`sigilEarned`.

## Running the simulation

```ts
import { createDemoSetup, createSim } from '@shattersky/sim';

const sim = createSim(createDemoSetup(1)); // a MatchSetup: seed, mode, players, layouts
const events = sim.step(commandsForThisTick); // one tick: 50 ms of game time
sim.world; // read the state
sim.checksum(); // one number that sums up the whole state
sim.check(command); // would this command be accepted? null means yes
sim.snapshot(); // a full copy, to save or to send to a late joiner
```

The `Simulation` interface is in `packages/protocol/src/simulation.ts`. Depend on
that, not on the insides of `packages/sim`.

`createDemoSetup` and `createDemoScript` give the Proving ground: seat 0 raids seat
1's small stronghold. The placeholder client, `pnpm raid` and the determinism test
all use it.

## What the skeleton does and does not do

It runs the smallest real raid: a raid starts, squads land as comets after one
second, units pick a target by their `seeks` rule or the player's first target,
walk to it, attack it and destroy it. Structures fall, Sigils and Renown are
awarded, and the raid ends by Ruin, by time, by retreat or when no raiders are
left. The match clock runs Founding, Open war and Starfall. Building and moving
structures are checked against the grid, the build area and the limits.

It does not yet have: pathfinding (units walk in straight lines and through each
other), defenses that shoot, unit damage and death, knockback and falling off the
rim, Paragons, Invocations, Warden powers, traps, the economy (costs, Wisps, build
times, training, loot), rebuilding, survivors returning home, or team raids beyond
joining one. The simulation thread builds these behind the same three interfaces.

## Changing an interface

The interfaces were agreed first so that threads do not collide. After this point
they change only by announcement.

1. **Adding is safe. Changing or removing is not.** A new command, a new event, a
   new optional data field or a new state field breaks nobody. Renaming, removing
   or changing the meaning of something that exists breaks every thread that uses
   it.
2. **Say so before you merge.** Tell the coordinator what changes and why, so the
   other threads hear about it. For an addition, a line is enough. For a change or
   a removal, wait until the threads that use it have answered.
3. **Change everything in one pull request:** the type, its comments, this file,
   the simulation, and the lists that name every member (`COMMAND_TYPES`,
   `EVENT_TYPES`, `REJECT_REASONS`). The compiler points out most of what a change
   touches.
4. **Bump the version when old and new could not play together.** That is
   `PROTOCOL_VERSION` for commands, state, events and the checksum method,
   `DATA_FORMAT_VERSION` for the shape of game data, and `contentVersion` for its
   values.
5. **Keep the rules above.** Whole numbers only, `null` for missing, fixed order,
   plain data. The determinism test and the checksum refuse anything else.

## Open points

These were left for the thread that owns them to settle. Each is marked in the code.

- **Network messages** (`packages/protocol/src/net.ts`) are a first draft. The
  multiplayer thread owns them and may reshape them until the first live match.
- **The structure limit.** The design gives a structure limit per tier (18 at tier
  I) and far more walls than that. The skeleton takes the limit to exclude walls
  and traps, which have their own limit in `maxCount`. The balance thread should
  confirm this reading.
- **Hidden traps.** Every browser's memory holds every trap, although the screen
  hides them. The design accepts this among friends. Before public ranked play, trap
  triggers move to events only the server knows.
- **What raiders may see.** `WorldView` is one view of everything. A per-seat view
  that leaves out what a seat must not see can be added in front of it when the
  interface needs one.
- **Survivors.** Units that are alive when a raid ends leave with a `unitDied`
  event whose cause is `retreated`. Returning them to the army after the 30-second
  heal comes with the economy.
