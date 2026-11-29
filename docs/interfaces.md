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
| `placeStructure`    | Place a new structure on your island                            | Yes                               |
| `moveStructure`     | Move one of your structures                                     | Yes                               |
| `removeStructure`   | Take one of your structures off the island                      | Yes, for anything but a Starheart |
| `upgradeStructure`  | Raise a structure one level. On the Starheart this is Ascension | Yes                               |
| `setStructureMode`  | Switch a defense to another of its modes                        | Yes                               |
| `rearmTraps`        | Re-arm every sprung trap you can afford                         | Yes                               |
| `trainSquad`        | Train one squad                                                 | Yes                               |
| `prepareInvocation` | Prepare one Invocation at the Invocation Forge                  | Yes                               |
| `startResearch`     | Research the next level of a unit or Invocation                 | Yes                               |
| `garrisonSquad`     | Send a squad to a Garrison Hall                                 | Yes                               |
| `loadSquad`         | Send a squad aboard a siege unit                                | Yes                               |
| `startRaid`         | Launch the skyship at a rival: scout, then assault              | Yes                               |
| `landSquad`         | Land a squad in the landing ring, with an optional first target | Yes                               |
| `landParagon`       | Land your Paragon in the landing ring of the island you raid    | Yes                               |
| `castInvocation`    | Cast a prepared Invocation at a spot                            | Yes                               |
| `orderParagon`      | Tell your Paragon to move or attack, at home or on a raid       | Yes                               |
| `useParagonPower`   | Use one of your Paragon's three powers                          | Yes                               |
| `retreat`           | End your raid now, or leave a raid shared with a partner        | Yes                               |
| `useWardenPower`    | Use a Warden power on your stronghold or a partner's            | Yes                               |

"Not yet" means the command is fully typed and the simulation answers it with the
reason `notImplemented`. Its shape is agreed, so the interface thread can already
build the button for it.

**A squad's first target** is how the player steers a landing, as Austin asked:
you choose where the squad comes down and, if you like, what it goes for first.
`firstTarget` is a structure, a spot to walk to, or `null` to let the squad choose
for itself. After that the squad fights on its own, by its unit type's `seeks` rule.

**Steering a Paragon.** `orderParagon` takes a spot to walk to, or the id of
something to attack: an enemy unit, or on a raid one of the structures there. An
order comes before everything else the Paragon would do, and a move order ends
when it arrives. `useParagonPower` names the power by its slot, with `at` for a
power that is aimed. A spot beyond the power's range is brought back to the edge
of the range, so the button never fails for being a step too far.

**The reasons a power is refused** are the ones a button can explain: `locked`
(the tier is too low), `onCooldown` (still recharging, or the Paragon is fallen,
in the air, stunned or busy with another power), `notEnoughResources`,
`noInvocationReady` (none of that Invocation is prepared), `notRaiding`,
`outsideLandingRing`, `unknownTarget`, `notYours` and `noWreckage` (Isolde Wren's
Hurl, with no fallen building near enough to her to lift).

**Building, upgrading and training cost something in a match.** In a match played
for Renown (`duel`, `freeForAll`, `teams`), `placeStructure` and `upgradeStructure`
are paid for when the command runs, and anything with a build time takes one free
Wisp until it is done. `trainSquad` is paid for at once and joins the training
queue. In the Proving ground and the campaign all three are free and done at once,
so a layout editor can use the same commands. The reasons a button can explain:
`notEnoughResources`, `noWispFree`, `structureBusy` (a Wisp is already at work on
it, or it lies in ruins), `locked` (the tier is too low for that level or that
unit), `limitReached` (no higher level exists, or tier V is reached), `armyFull`,
`needsStructure` (no War Hall stands and works), `needsUpgrade` (the War Hall's
level is below the unit's tier) and `underRaid`. `sim.check` gives
the same answer without running the command, so a card can be greyed out with the
right reason before the player clicks.

**Three buildings a match leans on.** In a match played for Renown, and only
there, a Warden's army has room only while they have a Muster Field: without one
`armyCapacity` is 0 and `trainSquad` answers `armyFull`. `startRaid` needs a Sky
Dock that stands and works, also to join a partner's raid, and answers
`needsStructure` without one. During Founding it still answers `truce` first. A
fallen Paragon comes back to life only while its Warden's Paragon Sanctum stands
and works. In the Proving ground and the campaign none of them is needed.

**Every Warden starts a match with these three already built** (Austin's decision
of 28 November 2026), where their blueprint puts them. Nobody has to build them
first, and nobody can be left with no army or no raids by forgetting one. The
simulation does not add them: whoever writes a match setup puts a Muster Field, a
Sky Dock and a Paragon Sanctum into every Warden's `layout`, as
`createSkirmishSetup` does. They can still fall in a raid and be rebuilt, and a
player may remove one, like any other building.

**Preparing an Invocation** works like training. In a match `prepareInvocation` is
paid for at once, at the Invocation's `cost`, and joins the Forge's queue. It is
refused with `locked` (the tier is too low), `needsStructure` (no Invocation Forge
stands and works), `invocationsFull` (the Warden already carries as many as the
Forge's level allows, counting the queue) or `notEnoughResources`. `needsStructure`
is one reason for every building a command may need, and the `command` of the
`commandRejected` event says which: a War Hall for `trainSquad`, a Sky Dock for
`startRaid`, an Invocation Forge for `prepareInvocation`, a Research Spire for
`startResearch`, a Garrison Hall for `garrisonSquad`.

**Research** raises a unit type or an Invocation one level. `startResearch` names
it in `subject`. In a match it is paid for at once and takes a while, and a Warden
researches one thing at a time. It is refused with `unknownType`, `locked` (the
Warden's tier is below the tier that unlocks the subject, or the next level is
above the tier), `needsStructure` (no Research Spire stands and works),
`alreadyResearching`, `limitReached` (the game data has no higher level) or
`notEnoughResources`. In the Proving ground and the campaign it is free, done at
once and needs no Spire.

**Sending a squad to a Garrison Hall** takes one ready squad out of the sender's
army for good. `garrisonSquad` names the unit type and, in `host`, the seat whose
hall it goes to: the sender's own or a partner's. It is refused with `unknownType`,
`unknownPlayer`, `notYours` (the host is a rival), `noSquadReady`, `needsStructure`
(the host has no hall that stands), `underRaid` (the host's stronghold is being
scouted or raided) or `garrisonFull`. A siege unit always answers `garrisonFull`:
a hall has no room for one.

**A siege unit** is trained with `trainSquad` like any squad, and lands with
`landSquad`. It takes a siege slot and none of the army's capacity. A Warden has
`rules.raid.siegeSlots` of them, one as the game ships, counting the ones in
training, away on a raid and healing. With no slot free, `trainSquad` answers
`siegeSlotTaken`.

**Sending a squad aboard a siege unit** works like the Garrison Hall: it takes one
ready squad out of the sender's army for good. `loadSquad` names the unit type
and, in `host`, the seat whose siege unit takes it: the sender's own or a
partner's. One squad goes to each siege unit that carries. It is refused with
`unknownType`, `unknownPlayer`, `notYours` (the host is a rival), `noSquadReady`,
`noSiegeUnit` (the host has no siege unit that carries standing ready at home, or
is away on a raid and has it along) or `siegeFull` (every siege unit of the host
has a squad already, the squad needs more room than the siege unit's
`carriesSquad` trait gives, or it is a siege unit itself).

**Re-arming traps** is one command for all of them. `rearmTraps` re-arms every
sprung trap the Warden can pay for, in the order of their ids, at once and with no
Wisp. It is refused with `underRaid`, with `nothingToRearm` when no trap has gone
off, and with `notEnoughResources` when not even one can be paid for.

**A raid on ruins is refused** with `targetInRuins` until the Starheart has put
every destroyed structure of that stronghold back.

**Nothing in a command is trusted.** A command's contents come from a player's
machine. The simulation checks every value before using it, and refuses anything
that is not a whole number with the reason `malformed`. The server must still check
that a message has the right shape before it builds a `PlayerCommand`.

## Interface 1, second half: readable state

`Simulation.world` is a `WorldView`: everything there is to read, as of the end of
the latest tick.

| Part          | What it holds                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `tick`        | How many ticks have run                                                                                                               |
| `match`       | Mode, length, phase (Founding, Open war, Starfall, ended) and when the phase ends                                                     |
| `players`     | By seat: team, Renown, tier, resources, storage, army, garrison, the squads aboard siege units, research, Invocations, Wisps, Paragon |
| `islands`     | By seat: size, centre, build radius, rim radius                                                                                       |
| `structures`  | Type, owner, tile, facing, level, hit points, state, whether raiders may see it, a defense's mode and a beam's focus                  |
| `units`       | Kind, type, owner, island, squad, position, height, facing, hit points, state, target                                                 |
| `landings`    | Squads and Paragons on their way down as comets, with launch and landing ticks                                                        |
| `projectiles` | Shots in flight: from, to, launch and landing ticks, arc height, and what it is aimed at                                              |
| `zones`       | Lasting effects: an Invocation that lies on the ground (a Gust has a `direction`), a Mend or a Ward on a structure, a trap's vortex   |
| `raids`       | Every raid of the match: attackers, defender, phase, Sigils and how many earn Renown, destruction, loot, how it ended                 |

Three things to know when reading it:

- **It is live.** The simulation updates these same objects each tick. Read what
  you need after each step and keep no references between steps.
- **To move things smoothly**, copy the positions before a step and blend toward
  the new ones. `apps/client/src/render/entities/crowd.ts` shows the pattern.
- **A destroyed structure stays** in the list as rubble with the state `destroyed`.
  **A unit that dies leaves** the list on the same tick, and a `unitDied` event says
  where and how. A structure with `hidden: true` is a trap, or a defense that lies
  in wait, that raiders must not be shown.
- **A structure's `state` says whether it works.** Only an `active` structure does
  its job. One that is `building` or `upgrading` stands, is solid and can be
  attacked, but does not fire, produce or train, and `stateEndsTick` is the tick
  the Wisp is done. A `destroyed` one has `stateEndsTick` null while the raid that
  broke it lasts, and after that the tick on which the Starheart rebuilds it. A
  progress bar is `stateEndsTick` minus `tick`.
- **The army.** `squads` are the squads ready to land. `training` is the queue at
  the War Hall, first in line first, and only the first one's `ticksLeft` runs
  down. `healing` are survivors of a raid, with the tick they stand ready again.
  `armyUsed` counts all of them and the squads away on a raid, against
  `armyCapacity`. In a match `armyCapacity` is what the Warden's tier gives while
  they have a Muster Field that is built, also while it is being upgraded, and 0
  while they have none or it lies in ruins. It can therefore be below `armyUsed`:
  the squads a Warden has are kept, and no new one can be trained.
- **The skyship.** `skyshipReadyTick` is the tick from which the skyship can fly
  again. After a raid it rests as long as the level of its Warden's Sky Dock says.
- **Invocations.** `invocations` are the ones ready to cast. `preparing` is the
  queue at the Invocation Forge, first in line first, and only the first one's
  `ticksLeft` runs down. A Warden carries both, up to the `invocationSlots` of the
  Forge's level.
- **Research.** `research` lists what a Warden has raised above level 1, as
  `{ subject, level }`. Anything not in the list is at level 1. `researching` is
  the one thing under way, with the level it leads to and its `ticksLeft`, or
  `null`. The clock stands still while the Research Spire is being upgraded or
  lies in ruins.
- **The garrison.** `garrison` lists the squads waiting inside a Warden's Garrison
  Hall, as `{ owner, unitType, count }`: `owner` is the Warden who sent them, the
  host or a partner. The room they take is `count` times the unit's `capacity`,
  added up, against the `garrisonCapacity` of the hall's level in the game data.
  While they are out fighting, `count` is 0 and they are in `units` with the kind
  `defender`, the `owner` who sent them and `squad` `null`. Raiders must not be
  shown a rival's `garrison`: like traps, it is a surprise.
- **A defense with modes**, the Aether Repeater or the Sunlance, has the id of
  the one it fights in as `mode`: one of its `modes` in the game data. Every
  other structure has
  `mode` null. A new one starts in its first mode, or the one its blueprint
  (`StructureSetup.mode`) names. Its Warden switches it with `setStructureMode`
  at any time but while their stronghold is under raid, and a
  `structureModeSet` event says so. It keeps its mode through raids,
  rebuilding and moving.
- **A beam that grows on one raider**, the Sunlance's in its single mode,
  counts its strikes in a row on the raider it is aimed at as `focus`. Each
  strike is stronger than the one before, as its weapon's `focus` in the game
  data says, so a renderer can make the beam brighter as `focus` grows. It is
  0 again as soon as the structure aims at another raider or at nothing, and
  it is 0 on every other structure.
- **Phantoms.** The spectral troops a Phantom Cage releases are in `units` with
  the kind `phantom`, the cage's owner as `owner`, and as `squad` the id of the
  zone the cage left, whose `endTick` is when they fade. They are never in
  `garrison`.
- **Siege units.** A siege unit is in `squads` like any squad, and adds nothing to
  `armyUsed`. `carried` lists the squads aboard a Warden's siege units at home,
  as `{ owner, unitType, count }`: `owner` is the Warden who sent them. When a
  siege unit lands on a raid it takes one of them along, and `count` goes down.
  The squad is nowhere in `units` until the siege unit dies: then its units are
  there with the kind `raider`, the `owner` who sent them and a `squad` of their
  own. When the raid is over, whoever is alive is in `carried` again. A squad can
  wait there with no siege unit, for the next one. Rivals must not be shown
  `carried` either.
- **A trap** has `hidden: true` while it waits. The moment a raider sets it off it
  is no longer hidden, and after its fuse it goes off with a `trapSprung` event.
  From then on its state is `destroyed` with `stateEndsTick` null, for as long as
  it takes its Warden to re-arm it: the Starheart does not rebuild a trap. Re-armed,
  it is `active` and hidden again. A trap is never a `target` and has no hit points
  to lose.
- **A defense that lies in wait**, the Ambush Coil, has `hidden: true` until it
  wakes. While it is hidden it takes up no room: troops of both sides walk over
  it. Raiders cannot pick it as a goal, an order at it is refused as
  `unknownTarget`, and nothing harms it. When it wakes, `hidden` turns false and
  a `structureWoke` event says so. From then on it is a structure like any
  other: it stands in the way, it can be attacked and it fights. It stays so
  until the raid on its island is over, and then `hidden` is true again. One
  that fell lies in sight as rubble, and is hidden again when it is rebuilt.
- **Wisps.** `wisps` is how many a Warden has and `wispsBusy` how many are at work:
  one for each structure being built or upgraded.
- **`storage`** is what the stronghold can hold. A store in ruins or still being
  built holds nothing. What a Warden already has is never taken away when storage
  shrinks, but nothing more comes in until there is room.
- **A unit's `height`** is how far its underside is above the ground. It is zero
  for a unit on its feet. A unit that flies has the height its data entry gives
  (`flyHeightMilli`) from the moment it lands, comes out of a Garrison Hall or a
  siege unit, or stands at home, so draw every unit at its `height` and add
  nothing.
- **A thrown unit** has the state `airborne` and a `height` above the one it rests
  at until it lands. One that comes down past the rim has the state `falling`: it
  keeps moving outward, its `height` goes below zero, and after one second it
  leaves the list with a `unitDied` event whose cause is `fell`. Nothing can aim at
  it meanwhile. A unit that flies is thrown the same way, from the height it flies
  at, and is back at that height when it lands, also beyond the rim: it never
  falls.
- **A Paragon** is a unit of the kind `paragon`, and `players[seat].paragon.unit`
  is its id. It stands on its own island from the first tick. While it falls to a
  raid as a comet it is in `landings` and in no island: `unit` is `null`, and so is
  `revivesTick`. It lands as the same unit, and is home again as the same unit the
  moment the raid ends. A Paragon that falls in battle leaves the list with a
  `unitDied` event, `revivesTick` says when it returns, and it returns as a new
  unit with a new id. In a match `revivesTick` moves on by one each tick that its
  Warden has no Paragon Sanctum standing and at work, so a countdown made from it
  stands still for as long.
- **A Paragon using a power** has the state `attacking` from the
  `paragonPowerUsed` event until the power takes effect. In its Titan form,
  `formEndsTick` is above the current tick: draw it larger by the power's
  `sizePermille`. Vessa Kirin stays `attacking` through the whole of a Tempest
  Run, from the cast to her last leap.
- **A stunned unit** has the state `stunned` and does nothing until it ends. One
  stunned while thrown is `airborne` in the air and `stunned` again from the tick it
  lands, if the stun has not run out by then.
- **Power clocks.** `paragon.powerReadyTicks` has one entry for each of the three
  powers, and `wardenPowerReadyTicks` one for each Warden power in the order of
  the game data's `wardenPowers`: the first tick the power can be used again.
- **A shot** is drawn from its own numbers. It is at `from` on `launchTick` and at
  `to` on `landTick`, and with an `apex` above zero it rises that far above the
  straight line at the midpoint, as a thrown thing does. A shot with a unit as its
  `target` follows that unit, so its `to` moves each tick. A shot with `target`
  `null` is aimed at the ground and hits what is there when it lands. A Gravity
  Well can move a shot's `to` while it flies, to the well's middle on the ground,
  and then its `target` is `null` from that tick on.

## Interface 2: the game data format

Every unit, structure, Paragon, Invocation and Warden power is an entry in a list,
in the format in `packages/data/src/format.ts`. The simulation reads it, the client
shows it, and the balance tools tune it. The content itself is in
`packages/data/src/content/`.

| List                          | One entry describes                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `rules`                       | The numbers of a match: phase lengths, island size, raid timings, Sigils, loot, shields, Renown, physics      |
| `ascension`                   | What each of the five tiers grants (army capacity, structure limit, Wisps), and what reaching it costs        |
| `units`                       | Squad size, capacity, speed, size, mass, layer and flying height, what it seeks, its attack, traits, levels   |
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

**What is in it today**: Kindling, Glintshot, Cragback, Tuskram, the Thunder
Manta, Vaulter, the Mendwing, Phasewalker, the Skywhale, the Siege Tortoise, the Starheart, walls, a
gate, the Bolt Turret, the Watchspire, the Gale Horn, the Shard Scatterer, the Repulsor Pylon, the Ambush Coil, the Prism Tower, the Star Orrery, the Quarry, the Aether Well, the Stone Vault,
the Aether Cistern, the Shard Reliquary, the War Hall, the Muster Field, the Sky
Dock, the Paragon Sanctum, the Wisp Lodge, the Invocation Forge, the Garrison
Hall, the Research Spire, the Snapmine, the Launch Plate, the Skyburst Mine, the Great
Charge, the Whirlwind Snare, Orrin Vale, Vessa Kirin, Isolde Wren, Sol Maren, eight
Invocations (Starstrike, Mending Light, Battle Hymn, Lightstep, Stasis, Tremor, Gust and Veil) and the three Warden powers. Names, roles, squad sizes, capacities, footprints and the match rules come
from the design. The hit points and damage of units and structures are set by the
balance runs: see [balance.md](balance.md). Every other number is still a
placeholder for the balance thread, and so is every number of the Forge, the
Garrison Hall, the Research Spire, the Muster Field, the Sky Dock, the Paragon
Sanctum, the Wisp Lodge, the traps, the Gale Horn, the Shard Scatterer, the Repulsor Pylon, the Ambush Coil, the Prism Tower, the Star Orrery, the Tuskram, the Thunder Manta, the
Vaulter, the Mendwing, the Phasewalker, the Skywhale and the Siege Tortoise.

**A unit's special rule is a trait.** `knockbackResist` and `immuneToLaunch` are
about being thrown. Four are about walls: `chargesBlows` (each tile run since the
last blow adds `perTilePermille` to the next, up to `maxPermille` more),
`leapsWalls` (a leap takes `leapMs`), `blinksThroughWalls` (no attack for
`blinkMs` after a blink) and `walksThroughWalls`. A unit has one way past a wall
at most. A leap's time also sets its height, because the game's gravity pulls on
a leaping unit as on a thrown one: the top of the arc is gravity times the time
squared, over eight. At 20 tiles a second squared that is 2.5 tiles for 1000 ms,
which clears a wall (1.55) and a gate (2.05), and 0.9 tiles for 600 ms, which
does not.

**A siege unit** has `slot: 'siege'` and a `capacity` of 0. The trait
`carriesSquad` lets it take a squad aboard, of up to `capacity` in army
capacity: 10 for the Siege Tortoise, which is any squad of the design but a
Skywhale or a Colossus. Only a unit that is alone in its squad may carry one,
and never a Paragon. `rules.raid.siegeSlots` is how many siege units a Warden
may have.

**A unit that flies** has `layer: 'air'` and a `flyHeightMilli`: how high above
the ground its underside stays. Units and Paragons both have the field. The data
check wants it on everything in the air and refuses it on anything on the ground.
The Thunder Manta flies at 3 tiles, which is above every wall and gate and above
the top of a Vaulter's leap. An attack's `hits` (`ground`, `air` or `both`) says
what it can aim at, and also what its blast can harm: see "Shots" below.

**A unit that mends** has the trait `mendsAllies`, seeks `woundedAllies` and has
no `attack`. The trait holds what an attack would: `rangeMilli` is how near the
ally it tends it has to be, `radiusMilli` is how far round that ally the mend
spreads, and `cooldownMs` and `windupMs` are the rhythm, tied to its clip like an
attack's. How much it gives back is `heal` on each of its levels, which research
raises like `damage`. The data check wants all of that together: a healer with a
weapon, a fighter that seeks the wounded, a `heal` on a unit that fights, or a
Paragon with the trait are all refused. The Mendwing's clip is 1167 ms long with
the mend at 607 ms, so its numbers are 1500 and 600.

**An attack that is a cone** has the delivery `cone`, with a `widthMilli` and a
`visual`. It is a breath or a wave: nothing flies, and at the end of the wind-up
everything in the cone is struck at once. The cone starts at the attacker's
middle, is as long as the attack's `rangeMilli` counted from the attacker's own
edge, and is `widthMilli` wide at its far end. It harms what the attack `hits`,
like a blast. The data check wants a width of at least 1 and refuses a
`splashRadiusMilli` beside it. The Skywhale's clip is 1667 ms long with the
breath at 867 ms, so its wind-up is 850.

**A structure's `weapon` can be a cone** as well. It starts at the structure's
middle and its range is counted from the structure's side, as for any weapon:
from the point of its footprint nearest the raider. With `fixed: true` in the
delivery the cone never turns. It goes the way the structure was built to face
(`facing`), its range is counted from the side it faces, and it goes off only
when a raider it can hit is in that cone. `fixed` is for a structure's weapon
only: the data check refuses it on a unit or a Paragon, set to anything at all.
The Shard Scatterer's cone turns and the Gale Horn's is fixed. A weapon's
`damage` may be 0: the Gale Horn does no harm, and its `knockback` does the work.
With `wind: true` the cone is a wind: when it blows on the air (it `hits` the air
or both), it also bends the shots of its foes in flight through it, straight away
from where it starts, as it throws their units. The Gale Horn's is a wind. A wind
needs a `knockback` above 0, which the data check asks for.

**A structure's `weapon` can be a pulse**: the delivery `pulse`, with a `visual`.
It is a shockwave that goes out all round the structure. Nothing is aimed and
nothing flies. The weapon goes off when a raider it can hit is in its reach, and
at the end of the wind-up everyone in reach is struck at once, each thrown
straight away from the structure's middle. Its reach is a circle round that
middle: the attack's `rangeMilli`, counted from the structure's side (for one
that is not square, from the nearer pair of its sides). It harms the layers the
attack `hits`, like a blast. A pulse is for a structure's weapon only: the data
check refuses it on a unit or a Paragon, and refuses a `splashRadiusMilli` or a
`minRangeMilli` beside it. The Repulsor Pylon has one.

**A structure's `weapon` can be a chain**: the delivery `chain`, with `jumps`,
`jumpRangeMilli` and a `visual`. It is lightning that leaps. The weapon aims as
any other does, at the nearest raider in its range. At the end of the wind-up
it strikes that raider, and from there it leaps to the nearest raider it has
not struck yet whose body is within `jumpRangeMilli` of the middle of the one
before, and so on, `jumps` times at most. Of two as near, it takes the lower
id. Every raider it strikes takes the level's whole `damage`, and it leaps
only to raiders on the layers the attack `hits`. A chain is for a structure's
weapon only: the data check refuses it on a unit or a Paragon, wants at least
one jump and a jump range of at least 1, and refuses a `splashRadiusMilli`
beside it. The Ambush Coil has one. With `fork: true` it is a beam that splits:
every leap starts from the raider the weapon aimed at, so it strikes that one
and the `jumps` raiders nearest to it within `jumpRangeMilli`, and goes no
farther. The Prism Tower has that.

**A defense can lie in wait**: `ambush` on the structure, with `wakeRangeMilli`
and `riseMs`. Such a structure is `hiddenFromRaiders`, as a trap is, and has a
weapon. It wakes when a raider its weapon can harm comes within
`wakeRangeMilli`, counted from its side to the raider's edge as a weapon's
range is, and its weapon can begin an attack `riseMs` later. The data check
wants `ambush` on every hidden structure that is no trap, and refuses it on a
trap, on a structure that is not hidden and on one with no weapon. The Ambush
Coil is the only one today.

**A defense can watch for a mass landing**: `massWatch` on the structure, with
`wakeCapacity`. Such a structure sleeps while the raiders on its island are
worth less army capacity than that, and then aims its weapon at the thick of
them and not at the nearest. The data check wants a weapon with a blast
(`splashRadiusMilli`) on it, a `wakeCapacity` of at least 1, and no `ambush`
beside it. The Star Orrery is the only one today.

**A defense can have modes**: `modes` on the structure, a list of two or more
`{ id, name, weapon? }`. Its Warden picks the one it fights in, and it fights
with that mode's weapon: the structure's own `weapon` in its first mode, which
has no `weapon` of its own, and the mode's in every other. The damage is the
level's in every mode. The data check wants a weapon on the structure, two
modes at least, lower camel case ids that are not used twice on the
structure, no weapon on the first mode and one on every other, and no
`massWatch` beside it. The Aether Repeater and the Sunlance have modes. A
reader that shows a defense's weapon should take the one of its `mode`.

**A defense can burn its Warden's stores**: `shotCost` on the structure, as
`ResourceAmounts`. In a match with an economy it is taken from its Warden's
stores as each attack starts. While they hold less, the defense holds its fire
and aims at nothing. In a match with none it fires for free. The data check
wants a weapon beside it. The Aether Repeater burns Aether.

**A beam can grow on one raider**: `focus` on a structure's weapon, with
`stepPermille` and `maxPermille`. Each attack in a row on the raider the
weapon is aimed at does `stepPermille` more of the attack's damage than the
one before, up to `maxPermille` of it, and it starts again from the attack's
own damage when the structure aims at another raider or at nothing. The data
check wants it on a structure's weapon that aims, so not a unit's or a
Paragon's attack, a pulse, or a cone fixed to the way it faces, a
`stepPermille` of at least 1 and a `maxPermille` above 1000. The Sunlance's
single beam is the only one today.

**A weapon can come with growth**: `weaponFromLevel` on the structure. Its
weapon works from that level on, and below it the structure has none. The data
check wants a weapon beside it, a level after the first that the structure
has, `damage` on every level from it and none on the levels before. The
Starheart has one, from its fourth level, which is Ascension IV.

**A gate** is the structure type `gate`: a wall piece with `passableByOwner: true`.
Its owner's units and a partner's walk through it, and to raiders it is a wall.

**Sizes follow the art.** A tile is about one doorway tall. Heights and body radii
in tiles: Kindling 0.52 and 0.25, Glintshot 0.85 and 0.25, Cragback 1.18 and 0.40,
Orrin Vale 1.35 and 0.50, Thunder Manta 0.84 and 0.60 (it is 1.6 across),
Mendwing 0.89 and 0.40, Skywhale 2.06 and 1.20 (it is 3 long). Nobody
sees over a wall, so the Glintshot's shot is an arc. Every structure's `heightMilli` is measured from its model: Starheart 4.8,
Watchspire 6.9, Shard Reliquary 4.2, Quarry 3.5 (the tip of its derrick), Aether
Well 3.5, War Hall 3.5, Aether Cistern 3.45, Stone Vault 3.35, Bolt Turret 2.9,
gate 2.05, and wall 1.55 (the top of its battlements; its posts reach 2.0). The
Sky Dock is 3.58, the Paragon Sanctum 3.22, the Muster Field 2.38 and the Wisp
Lodge 2.25. The Gale Horn is 2.51, the Shard Scatterer 2.40 and the Repulsor
Pylon 3.46.

**`rules.raid.engageMilli`** is how near an enemy unit must come before a unit
that guards the island goes for it, and how far a raider follows a unit that
attacked it before it lets go. `rules.raid.sallyMilli` is how near a raider must
come to a Garrison Hall, measured to its edge, before the squads inside come out. `rules.raid.survivorHealMs` is also the time a
Paragon at home takes to heal from nothing to full.

**A power's numbers** are in its `params`, and the rule named by `behaviour`
says which it reads. `boulderHurl`: `damage`, `knockback`, `speedMilliPerSec`,
`wallDamagePermille`. `groundSlam`: `damage`, `knockback`. `titanform`:
`sizePermille`, `damagePermille`. `lightningDash`: `damage`, `stunMs`, with its
`radiusMilli` as how far to either side of the line it reaches. `staticField`:
`cooldownPermille` (2000 is twice as long to reload). `tempestRun`: `damage`,
`everyMs` (the time between leaps), `reachMilli` (how far each leap can go) and
`strikes` (how many it strikes at most). `gravityWell`: `pullMilliPerSec` (how
fast it draws a unit in that shrugs off none of it). `wreckageHurl`: `damage`,
`knockback`, `speedMilliPerSec`, `wallDamagePermille`, `reachMilli` (how near her
the wreckage must lie) and `liftMilli` (how high she lifts it before she throws
it). `skyfall`: `damage`, `knockback`, `fallMs`, `wallDamagePermille`.
`hardlightWall` and `dawnbreak`: none; their `radiusMilli` and `durationMs` are
all there is to them. `radiance`: `heal` (the hit points each unit it reaches
gets back at once). `starstrike`: `damage`, `knockback`,
`fallMs`. `mendingLight`: `healPerSecond`. `battleHymn`: `damagePermille`, `speedPermille`
(1300 is three tenths more). `tremor`: `sharePermille` (thousandths of the hit
points a structure has left) and `wallSharePermille` (thousandths of a wall's
full hit points). `stasis` reads only its
`radiusMilli` and `durationMs`, and so does `veil`. `lightstep`: `leapMs` (how
long a bound over a wall takes). `gust`: `push` (as a weapon's `knockback`)
and `everyMs` (the time from one beat of the wind to the next). `mend`:
`repairPermille`. `thunderclap`:
`stunMs`. `ward` reads only its `durationMs`.

**Levels.** A structure's `levels` list its numbers at each level, and a level's
`cost` and `buildMs` are what it takes to reach that level: level 1 to build it,
level 2 for the first upgrade. A structure can be raised to a level only while its
Warden's tier is at least that level. The Starheart is the exception: its level is
always its Warden's tier, the cost and time of Ascension come from the `ascension`
list (`ascendCost`, `ascendMs`), and its `levels` give its hit points, storage and
trickle of Starshards at each tier. Every other structure and every unit has one
level so far. Levels 2 to 5 are numbers for the balance thread to add.

**Research levels.** A unit's `levels` list its hit points, damage and squad cost
at each level. Every level but the first also needs `researchCost` and
`researchMs`: what researching that level costs and how long it takes. The first
level must have neither. An Invocation has its first level in the entry itself,
and its higher levels in `upgrades`, at most four, where index 0 is level 2. An
upgrade holds `researchCost`, `researchMs` and the numbers that level changes:
`params` that take the place of the Invocation's own of the same name, and
optionally `radiusMilli` and `durationMs`. Each level states its own numbers in
full: a level 3 does not build on level 2. A level can be researched only while
its Warden's tier is at least that level, as with structures.

**A structure's `role`** names the rule a building has of its own, the way a unit
trait does. `trainsSquads` is the War Hall. `preparesInvocations` is the Invocation
Forge, and each of its levels says in `invocationSlots` how many Invocations its
Warden may carry. `holdsGarrison` is the Garrison Hall, and each of its levels says
in `garrisonCapacity` how much army capacity of defending squads it holds.
`researches` is the Research Spire, which has no numbers of its own beyond a
building's. `mustersArmy` is the Muster Field, which gives its Warden the army
capacity of their tier and has no numbers of its own either. `launchesRaids` is
the Sky Dock, and each of its levels says in `skyshipRechargeMs` how long the
skyship rests after a raid. `homesParagon` is the Paragon Sanctum. The Wisp Lodge
has no role: no rule looks at it. A collector is any structure with `produces`,
and its `producedPerMinute` goes straight into its Warden's stores.

**A trap** is a structure of the category `trap` with a `trap` entry: which layer
of raiders sets it off and is reached by it (`hits`), how close a raider's middle
must come (`triggerRadiusMilli`), the time from being set off to going off
(`fuseMs`), how far it reaches (`radiusMilli`), what re-arming costs (`rearmCost`)
and its `effect`. An effect names one rule, the way a unit trait does. `blast` does
the level's `damage` to every raider in reach and pushes it away with `knockback`.
`launch` throws every raider in reach the way the trap faces with `push`, does no
damage, and leaves alone a unit with the trait `immuneToLaunch`. `vortex` holds
every raider in reach for `holdMs` and draws it in at `pullMilliPerSec`, and does
no damage. `phantoms` releases `count` spectral copies of the unit `unitType`, which
guard the island for `lifeMs`: the unit must be one of the army's, with an attack.

**An Invocation's `cost` and `prepareMs`** are what preparing one at the Forge
costs and how long it takes. Casting one costs nothing more.

**The economy's rules** are `rules.sigils.starshards` (Starshards each raider gains
for every Sigil), `rules.rebuild` (the Starheart is back after `minMs` and the last
structure after `maxMs`), `rules.starfall.timersPermille` (the share of the usual
rebuild time and skyship recharge during Starfall) and `rules.renown`.
`rules.raid.skyshipRechargeMs` is the skyship's rest for a Warden with no Sky Dock,
which only the Proving ground and the campaign allow. A Warden with a dock goes by
the `skyshipRechargeMs` of its level.

**`rules.physics`** holds the numbers for thrown units and falling towers: gravity,
how steeply a knockback lifts, the slowest throw worth making, how long a fall from
the rim takes, how long a tower takes to come down and how hard it lands. Its
`shotMass` says how hard a wind bends a shot: it pushes the shot as it would push
a unit of that mass that resists nothing, and the shot drifts that way at that
speed for the rest of its flight.

Bump `contentVersion` in `packages/data/src/content/index.ts` whenever a value
changes, so two machines can tell whether they agree.

## Interface 3: events

An event says that something happened during a tick. `Simulation.step` returns the
tick's events in order. The renderer and the audio react to them with effects,
sounds and camera shake. The interface uses them for alerts and the raid log.

Events are output only. They never feed back into the simulation and are not part
of the state or its checksum. Each event carries what a listener needs without
looking anything up, because the thing it is about may already be gone.

| Group            | Events                                                                                                        | In the skeleton |
| ---------------- | ------------------------------------------------------------------------------------------------------------- | --------------- |
| Commands         | `commandRejected`                                                                                             | Yes             |
| The match        | `matchPhaseChanged`, `renownChanged`                                                                          | Yes             |
| The stronghold   | `structurePlaced`, `structureMoved`, `structureRemoved`, `structureDamaged`, `structureDestroyed`             | Yes             |
|                  | `structureUpgradeStarted`, `structureCompleted`, `ascended`, `structureRebuilt`                               | Yes             |
|                  | `trapSprung`, `trapsRearmed`, `structureModeSet`                                                              | Yes             |
| The army at home | `squadTrained`, `squadsReturned`, `invocationPrepared`, `researchCompleted`, `squadGarrisoned`, `squadLoaded` | Yes             |
| Raids            | `raidStarted`, `raidAssaultStarted`, `sigilEarned`, `lootTaken`, `raidEnded`, `shieldRaised`                  | Yes             |
|                  | `raidJoined`, `raidLeft`                                                                                      | Yes             |
| Squads and units | `squadLaunched`, `squadLanded`, `unitAttacked`, `unitDied`, `projectileFired`, `projectileLanded`             | Yes             |
|                  | `unitDamaged`, `unitKnockedBack`, `unitCrossedWall`, `garrisonSallied`, `squadReleased`, `unitMended`         | Yes             |
|                  | `coneStruck`, `pulseStruck`, `structureWindup`, `chainStruck`, `structureWoke`                                | Yes             |
| Powers           | `invocationCast`, `paragonPowerUsed`, `wardenPowerUsed`, `paragonRevived`, `paragonDashed`                    | Yes             |
|                  | `shotBlocked`, `shotBent`                                                                                     | Yes             |

The moments that most need a good effect and sound are `squadLanded` (the comet
hits), `unitAttacked` and `structureDamaged` (the swing and the hit),
`unitKnockedBack` (a unit sent flying, with its direction and speed),
`structureDestroyed` (the collapse, with the way a tall structure topples) and
`sigilEarned`.

A Paragon's comet gives `squadLaunched` and `squadLanded` like any other, with the
Paragon's type as the `unitType` and the Paragon as the one unit that lands.
`paragonPowerUsed` marks the start of the cast, so the animation can play through
the wind-up: the rock, the shockwave or the change of form follows `windupMs`
later, unless the Paragon is thrown or stunned first. A Boulder Hurl and a
Starstrike are shots like any other, with `projectileFired` and
`projectileLanded`, and their `visual` is the power's id. A Starstrike has no
unit or structure behind it, so its `source` is 0.

`paragonDashed` is a Paragon moving from `from` to `to` in a single tick: Vessa
Kirin's Lightning Dash, and each leap of her Tempest Run, with the power's id as
`power`. Draw it as a streak of lightning between the two. `struck` lists what
it struck on the way, each of which has its own `unitDamaged` or
`structureDamaged` as well. A Static Field is a zone, with the power's id as
`ability`, from the tick it goes up until `endTick`.

Isolde Wren's powers give no event of their own. A Gravity Well is a zone, with
the power's id as `ability`, from the tick it goes up until `endTick`: the units it
draws move as they would, and the shots it draws have a new `to`. A Hurl and a
Skyfall are shots, with the power's id as `visual`. The Hurl's starts over the
wreckage she lifted, `liftMilli` above the ground, not from her hands, and flies
on a true arc. The Skyfall's falls straight down from 30 tiles up.

Sol Maren's Hardlight Wall is a zone, with the power's id as `ability`: a ring
of hardlight round `at`, `radius` tiles across from its middle, from the tick it
goes up until `endTick`. It stands as high as any shot flies and is open to the
sky. When it stops a shot, `projectileLanded` comes first, at the spot where the
shot met the ring and at the height it had reached, and `shotBlocked` follows
with the same spot and the wall's `zone`: show the shot breaking on the wall.
The shot does no harm. An instant shot that would cross the wall is stopped the
same way on the tick it is fired, after its `projectileFired`. A Radiance gives
`unitMended`, with her as both `unit` and `target`, at her feet, listing every
unit it healed; none when nobody near her was hurt. A Dawnbreak is a zone round
the spot where she stood, with the power's id as `ability`: while it lies there
the units of her side in it take no `unitDamaged`, the defenses of her foes it
reaches do nothing, and at home the island's buildings it reaches take no
`structureDamaged`. Her own attack is an instant ray, `dawnRay`.

A wind bends a shot in flight with `shotBent`: a Gale Horn's blow bends the
shots of its foes in its cone, and a Gust's beat every shot in it, of both sides.
It gives where the shot was when the wind took it (`at`, at its height), where it
now comes down (`to`) and the way the wind blows (`direction`). From then on the
shot drifts along the wind for the rest of its flight: in the state its `to` is
the new spot, and its `from` has moved the other way, so that the line from
`from` to `to` still runs through where the shot is. Draw it on that line, as
always, and it turns with the wind where the wind took it. It no longer follows what it was fired at,
and strikes whatever is where it comes down. A wind blows again at its next beat
or blow, so a slow shot can be bent more than once.

A Wisp's work gives `structurePlaced` or `structureUpgradeStarted` when it begins
and `structureCompleted` when it ends, with `ascended` as well for a Starheart. A
structure with no build time, such as a wall, gives only `structurePlaced`. As a
raid ends, `squadsReturned` says how many squads of each unit type are flying home
and when they will be ready, and each structure that fell gives `structureRebuilt`
when it is back. Resources have no event: read them from `players`.

A trap gives `trapSprung` when it goes off, at the middle of its tile, a fuse after
a raider set it off. The reveal itself has no event: `hidden` turns false on the
structure. What the trap did follows as `unitDamaged` and `unitKnockedBack`, with
the trap as the `source` of the damage. A vortex has no event of its own: it lies
in `zones` with the trap's type as `ability`, and the raiders it holds are
`stunned`. `trapsRearmed` lists the traps a Warden
re-armed and what it cost in all.

`researchCompleted` gives the Warden, the `subject` and the level it reached.
`squadGarrisoned` gives who sent a squad, of which type, and the `host` whose hall
took it. `garrisonSallied` is the moment a hall's doors open: it names the hall,
the island, the spot `at` which the squads gather in front of the door and the ids
of the `units` that came out, which are in `units` from that tick on. Nothing is
said when they go back in beyond each one's `unitDied`.

`squadLoaded` gives who sent a squad aboard a siege unit, of which type, and the
`host` whose siege unit took it. `squadReleased` is the moment a siege unit dies
with a squad inside: it follows the siege unit's `unitDied` on the same tick,
and names the `carrier` and its type, the `owner` and type of the squad, its new
`squad` number, the spot `at` which the siege unit died and the ids of the
`units` that came out round it, which are in `units` from that tick on. There is
no `squadLanded` for them. When the raid ends each gives a `unitDied` with the
cause `retreated`, and no `squadsReturned` counts them: they are aboard again.

`unitCrossedWall` is a Vaulter's leap or a Phasewalker's blink. It gives the
`way` (`leap` or `blink`), the spot the unit set off `from`, the spot `to` on
open ground beyond the walls, and `landTick`. A leap is an arc: the unit is
`airborne` from the event's tick, its `height` rises and falls in `units` as for
a thrown unit, and it is on the ground at `to` on `landTick`. There is no
`unitKnockedBack` for it. A blink is over at once: the unit is at `to` on the
event's own tick, which is also its `landTick`, so the two spots are where the
effects go.

A healer's turn gives two events. `unitAttacked` marks the start, as for a
blow, so its `attack` clip can play: its `target` is the ally it tends. A
wind-up later `unitMended` says what came of it: the `unit` and its `unitType`,
the `island`, the `target` it tended, the spot `at` where that ally stood, and
the ids of the `units` that got hit points back, in rising order. A mend that
healed nobody gives no `unitMended`: the ally got clear, or the healer was
stunned or thrown first. How much each got back is not in the event: read
`hp` from `units`.

An attack that is a cone gives `unitAttacked` at its start like any other, and
`coneStruck` at the end of the wind-up, on the tick it does its harm. That
event has the `visual` from the data, the `island`, the `source` that breathed,
the spot `from` which the cone starts with its height in `z`, the `direction` it
goes along the ground, its `length` and the `width` of its far end. There is no
`projectileFired` or `projectileLanded` for it, and nothing in `projectiles`.
What it harmed follows as `unitDamaged` and `structureDamaged` on the same tick.
A breath that a stun or a throw cut short, or whose target was gone by the end
of the wind-up, gives no `coneStruck`.

A defense's cone gives the same event, with the structure as its `source` and
`from` at the structure's middle, four fifths of the way up it, where its
shots leave from. A Shard Scatterer whose target fell or got away during the
wind-up gives none. A Gale Horn that still stands gives one at the end of its
wind-up, even when the raider that set it off is gone and nobody is left in
its wind: the horn has blown. Its `direction` is always the way it faces: 0
for east, and a quarter turn more for south, west and north. Whom it shoved
follows as `unitKnockedBack` on the same tick.

A weapon that is a pulse gives `pulseStruck` on the tick its shockwave goes
out and does its harm. The event has the `visual` from the data, the `island`,
the `source` (the structure), the spot `at` on the ground the wave spreads
from, which is the structure's middle, and the `radius` it reaches from there.
The wave is over on that tick: nothing is in `projectiles`, and there is no
`projectileFired` or `projectileLanded` for it. Whom it struck follows as
`unitDamaged` and `unitKnockedBack` on the same tick. A Repulsor Pylon that
still stands gives one at the end of its wind-up, even when the raider that
set it off is gone and nobody is left in reach: its ring has dropped.

A structure's weapon gives `structureWindup` when it begins an attack that has
a wind-up: a defense takes aim, a Gale Horn draws breath, a Repulsor Pylon's
ring starts to drop. It is to a structure what `unitAttacked` is to a unit. It
has the `structure` and its `structureType`, the `island`, the `target` (the
raider it aims at, or for a weapon that does not aim, the nearest raider in
its reach) and `strikeTick`, the tick on which the attack lands: the shot
leaves (`projectileFired`), or the cone or the pulse strikes. Nothing follows
when the structure falls before then, or when a weapon that aims has lost its
target by then. A weapon whose `windupMs` is 0 gives no `structureWindup`.
Every defense in the game today has a wind-up, so every attack of a defense
begins with one.

A weapon that is a chain gives `chainStruck` on the tick its lightning or its
beam strikes. The event has the `visual` from the data, the `island`, the
`source` (the structure) and `links`: everyone it struck, in the order it
reached them. The first link is the raider the weapon was aimed at, and there
is always that one. Each link is one stroke to draw: it has the `unit`, the
point `at`, which is the middle of that unit's body, a flyer's up where it
flies, and the point `from` where the stroke starts. For the first link `from`
is where the structure's shots leave from. For every other it is the `at` of
the raider it leapt from: the link before for lightning that leaps on, and the
first link for a beam that forks. It is over on that tick: nothing is in
`projectiles`, and there is no `projectileFired` or `projectileLanded` for it.
Whom it struck follows as `unitDamaged`, one for each link in the same order.
When the raider it aimed at is gone by the end of the wind-up there is no
lightning and no event, as for any weapon that aims.

A Warden who switches a defense to another of its modes gives
`structureModeSet`, with the `structure`, its `structureType`, `owner` and
`island`, and the `mode` it is in now. Switching it to the mode it is in
already gives nothing. A defense that runs out of what it burns gives no event:
its `target` is null while its Warden's stores hold less than `shotCost`.

A defense that lay in wait gives `structureWoke` on the tick it shows itself.
It has the `structure` and its `structureType`, the `island`, and `readyTick`,
the tick on which it has risen: its weapon can begin an attack from then on.
On the same tick `hidden` turns false on the structure. There is no event when
it hides again as the raid ends: `raidEnded` is that moment.

A `unitDied` event gives the cause: `slain`, `fell` (off the rim), `crushed` (under a
falling tower), `retreated` (alive when the raid ended: a raider flying home, or
a defender going back into its Garrison Hall) or `faded` (a phantom whose time was
up, or whose raid ended). An instant bolt or beam
gives `projectileFired` and `projectileLanded` on the same tick and never appears in
`projectiles`.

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

`createShowcaseSetup` and `createShowcaseScript` give the same raid with
everything in it: Orrin Vale on each side, two Invocations for the raider and the
Aether for all three Warden powers, played by script from both seats. Use it to
see every power at work. `PlayerSetup.paragon` gives a seat its Paragon, and
`PlayerSetup.invocations` the Invocations it starts with.

`createSkirmishSetup` and `createSkirmishScript` give a quick duel played for
Renown with the whole economy in it: seat 0 builds, ascends to tier II, upgrades
its War Hall to train a Cragback, trains an army and raids as the truce ends, and
seat 1 raids back. Each Warden has Orrin
Vale and lands him in its raid. Run it for 4200 ticks to see both raids end, both
strongholds rebuilt and seat 1's fallen Paragon back at its Sanctum.

`matchStandings(sim.world)` gives the teams in order, the leader first: by Renown,
then by the destruction they have dealt, then by the loot they have taken. Use it
for the top bar, the sky chart's crown and the end of the match.

`checkBlueprint(index, { tier, layout })` says what is wrong with a stronghold
blueprint a Warden saved, before it is used. It holds the blueprint to the rules a
Warden builds by at its tier in a match: only what the tier has unlocked, no more of
a kind than `maxCount` allows at the tier and no more than the tier's
`structureLimit` (walls and traps do not count toward it, the Starheart does), at a
level the structure has and no higher than the tier, in a mode the defense has,
inside the build area and on ground no earlier piece stands on, with one Starheart.
It trusts nothing in the blueprint. It gives a list of `{ piece, problem }`: `piece`
is the piece's place in the layout, or `null` for the blueprint as a whole, and
`problem` is one of `BLUEPRINT_PROBLEMS` (`unknownTier`, `malformed`, `unknownType`,
`locked`, `badLevel`, `unknownMode`, `outsideBuildArea`, `tileOccupied`,
`limitReached`, `noStarheart`). Each piece gets its first problem only, and a piece
with a problem is left out of the checks of the pieces after it, so the pieces it
names can be taken away and the rest stands as it is. An empty list means the
blueprint can start a match as a seat's layout at that tier. It does not ask for
the Muster Field, Sky Dock and Paragon Sanctum every Warden starts with: a blueprint
without them is a whole one, and whoever writes the match setup puts in any it leaves
out. `index` is `indexGameData(GAME_DATA)`.

## What the simulation does today

It runs a whole raid, from the first comet to the last Sigil, and around it the
match that the raid is part of: building, upgrading, Ascension, training,
research and the garrison.

- **Finding the way.** A standing structure is solid on every tile of its footprint.
  There is one routing rule for every unit: take the route that costs the least
  time, where a structure in the way can be crossed at the cost of the time it
  takes to break it. So a squad walks around a short wall, breaks through a long
  one at the nearest or the weakest piece, and uses a gap if there is one. Any
  unit fits through a gap one tile wide. A flying unit goes straight over.
- **Choosing a target.** A raider goes for the structure the player pointed at
  first, then stays on its goal until it falls, then picks the nearest structure
  its type `seeks`. Pointing at a spot that a structure stands on means that
  structure, but for a unit that cannot fight, such as a Mendwing, which keeps
  the spot and flies there. A unit's `target` is what it is dealing with right
  now, which is a wall when one stands in its way.
- **Fighting.** An attack starts, lands its blow or lets its shot fly after
  `windupMs`, and can start again after `cooldownMs`. Melee blows need the unit
  within reach of the structure's edge. Ranged units shoot over walls.
- **Defenses.** A defense aims at the nearest raider its weapon can reach, by layer
  and by range from edge to edge, and stays on it until it falls or gets away.
- **Shots.** A straight shot follows its target and always arrives. An arcing shot
  flies a true arc to a spot on the ground and can miss a unit that moved. At a
  unit that flies it comes down where that unit is in the air, so its `to.z` is
  that height. An instant one lands at once. A shot with a splash radius hurts
  everything of the other side around the impact that its weapon `hits`. A blast
  from a weapon for the ground leaves flyers alone, however near they are. One
  from a weapon for the air leaves the units on the ground alone, and the
  structures too. Distance is measured along the ground, so a flyer above the
  spot is as near as a unit standing on it. A sweeping melee blow follows the
  same rule.
- **Knockback.** A blow with `knockback` throws a unit at that push divided by its
  mass, in thousandths of a tile a second, less whatever its `knockbackResist`
  trait takes off. It flies an arc, can do nothing until it lands, and is stopped
  dead by a structure taller than it is flying. Past the rim it falls out of the
  raid. Nobody walks or is jostled off the edge: only a throw does that. A unit
  that flies rises from the height it flies at and catches itself there again. It
  needs no ground under it, so one thrown past the rim flies back and fights on.
- **Units that fly.** A flyer goes straight for its target over walls, buildings
  and other units on the ground, and makes room only for other flyers. Only a
  weapon that hits the air can aim at it: today that is the Watchspire and the
  Glintshot. The Snapmine and the Launch Plate are for the ground and do not
  spring under it, and no falling tower crushes it. Of the powers, Boulder Hurl and Ground Slam reach the ground only, and Starstrike,
  Thunderclap and Mending Light reach the ground and the air alike. The Thunder
  Manta is the first flyer: slow, alone in its squad, and it goes for defenses.
  It hovers all but over its target and drops eggs that burst on everything on
  the ground within 1.2 tiles, walls included. It cannot fight another flyer.
- **The Skywhale and its breath.** The Skywhale is the heavy flyer: alone in its
  squad, slow, and it goes for the nearest building that is no wall. From 2
  tiles off it breathes: 0.85 seconds after it starts, everything on the ground
  in a cone is struck at once, and it breathes again every 2.5 seconds. The cone
  starts at the Skywhale's middle and points at the nearest part of its target,
  or at a defender on the ground that it has turned on. It is 3.3 tiles long
  from there and 3 wide at its far end. It harms every building any part of
  which lies in it, walls and gates among them, and every unit of the other
  side on the ground whose body reaches into it. It does nothing to a flyer, to
  a trap or to its own side. Right above a building, the breath goes towards
  that building's middle. A stun or a throw loses it, and so does a target that
  fell during the wind-up.
- **Defenses whose weapon is a cone.** The Shard Scatterer turns to the nearest
  raider within 4.5 tiles of its side, on the ground or in the air. 0.3 seconds
  later it bursts: every raider whose body reaches into the cone is struck at
  once, on both layers, so a squad behind its tank is hit with the tank. The
  cone starts at the scatterer's middle and is 3.5 tiles wide at its far end.
  It bursts again every 2.2 seconds, and holds its burst when its target is
  gone by the end of the wind-up. The Gale Horn never turns. Its cone goes the
  way the horn was built to face, 5 tiles from the side it faces and 4 wide at
  the end, and the horn waits until a raider is in it. Half a second later it
  blows on whoever is in the cone then, on the ground and in the air, and
  again every 4 seconds while anyone is there. It does no harm. It shoves each
  unit away from the horn's middle, as hard as the unit is light: a Kindling,
  a Glintshot, a Mendwing or a Thunder Manta is thrown back, and one on foot
  goes off the island if the rim is near. A Cragback, a Colossus, a Skywhale
  or a Siege Tortoise does not move. The blow also bends the raiders' shots
  in flight through the cone, away from the horn's middle, so that they come
  down off their mark. A horn is turned by moving it (`moveStructure` with a new
  `facing`). Neither harms a building, a trap or its own side, and neither
  works in ruins or while it is being built.
- **A defense whose weapon is a pulse.** The Repulsor Pylon waits until a
  raider on the ground is within 2.5 tiles of its side. 0.4 seconds later a
  shockwave goes out all round it, and again every 5 seconds while a raider is
  there. The wave is a circle of 3.5 tiles round the pylon's middle. Every
  raider on the ground whose body reaches into it when it goes is struck at
  once, whoever set it off: each takes a little harm (12) and is
  thrown straight away from the pylon's middle, as hard as it is light. A
  Kindling, a Glintshot, a Vaulter or a Tuskram is thrown, and goes off the
  island if the rim is near. A Cragback or a Siege Tortoise takes the harm and
  stands, and so does a Colossus. A flyer is not reached, and a flyer alone
  does not set the pylon off. It harms no building, no trap and nothing of its
  own side, and does not work in ruins or while it is being built. Its `target`
  in the state is the nearest raider in its reach, or `null`.
- **A defense that lies in wait, and lightning that leaps.** The Ambush Coil
  is sunk in the ground and hidden from raiders. It takes up no room there:
  troops walk over it. It cannot be picked as a goal, ordered at or harmed. It
  wakes when a raider on the ground or in the air comes within 3 tiles of its
  side, its own side never wakes it, and it also wakes when there are raiders
  on its island and nothing else that counts toward destruction stands in
  sight, so that a raid can always find it. Waking takes it half a second: it
  can be seen and attacked at once, whoever stands on it is moved aside, and
  its weapon can begin an attack when it has risen. Then it aims at the nearest
  raider within 5 tiles of its side, and 0.2 seconds later its lightning
  strikes that raider and leaps on, up to three times, each time to the nearest
  raider not yet struck within 2.5 tiles of the last. Each takes the full
  damage (40). It strikes again every 1.8 seconds. It leaves its own side and
  buildings alone. It stays awake until the raid is over, whether raiders are
  near or not, and then hides again. One that a Wisp is building or upgrading
  wakes all the same, and does not strike until the work is done.
- **A beam that splits.** The Prism Tower aims at the nearest raider within 3.5
  tiles of its side, on the ground or in the air. A tenth of a second later its
  beam strikes that raider and splits there, to the four raiders nearest that
  one within 2 tiles of it. Each takes the damage (9), and it strikes again
  every half second. Its reach is short: a Glintshot and a Flarecaster shoot it
  from outside. It falls over when it is destroyed, as the Watchspire does.
- **A defense that watches for a mass landing.** The Star Orrery sleeps while
  the raiders that stand on its island are worth less than 40 army capacity.
  Every raider in the fight counts as its share of its squad (a Kindling 1, a
  Cragback 5), on the ground or in the air, under a Veil or not. A Paragon and
  a siege unit take no army capacity and count for nothing, and so do the
  island's own troops. Asleep it has no target and begins no wind-up, and it
  can be seen and attacked like any other defense. Awake it reaches the whole
  island. Before every shot it looks anew for the thick of the raiders: the
  raider on the ground, in its sight, with the most such raiders within its
  blast (2.5 tiles to a raider's edge), and of two with as many the one with
  the lower id. That raider is its `target`. It winds up for a second
  (`structureWindup`), and then a star leaves it for where the raider stands:
  an arced `projectile` with the visual `starRain`, which lands as a blast
  there (70 damage, a knockback of 120,000). It lets a star go every five
  seconds. When the raiders thin out below 40 it sleeps again at once, and
  loses the wind-up it had begun. A star already in the air still lands. It
  does not reach flyers, though they count toward the 40.
- **The Aether Repeater.** A long gun of Ascension IV, 3 by 3, that fires a bolt
  every 0.4 seconds (a `projectile` with the visual `repeaterBolt`, 16 damage
  at level 1) at the nearest raider it can reach. Its Warden picks how it
  fights. In its first mode, `longReach`, it reaches 11 tiles and only troops
  on the ground. In `skyAndGround` it reaches 7 tiles, on the ground and in the
  air. Every shot costs its Warden 2 Aether in a match on the clock, paid as
  the attack starts, and when the stores hold less it holds its fire, aims at
  nothing, and fires again as soon as there is enough. A Stasis silences it
  as it does any defense.
- **The Sunlance.** A tall lens of Ascension IV, 3 by 3, that topples, and
  reaches 8 tiles on the ground and in the air. Its Warden picks how it
  fights. In its first mode, `single`, its beam strikes the nearest raider it
  can reach every 0.5 seconds (an `instant` shot with the visual
  `sunlanceBeam`, 18 damage at level 1) and stays on it while it is in reach.
  Each strike in a row on it does half the damage more than the one before,
  up to four times the damage from the seventh, and `focus` counts them. On
  another raider, or after it has aimed at nothing, it starts again from 18.
  In `split`, every second, its beam strikes the nearest raider and the four
  nearest to that one within 3 tiles of it, each for the whole damage (a
  `chain` that splits, with the visual `sunlanceSplit`, as the Prism Tower's
  does), and does not grow.
- **The Starheart's pulse.** From Ascension IV the Starheart is a defense too:
  when a raider on the ground comes within 3 tiles of its side, it begins a
  wind-up (`structureWindup`, 0.6 seconds) and then sends a wave out all round
  it, as the Repulsor Pylon does (`pulseStruck` with the visual
  `starheartPulse`, out to 5 tiles from its middle). The wave harms every
  raider on the ground in it a little (20 at Ascension IV, 26 at V) and
  throws it back (a knockback of 300,000: a Kindling flies, a Cragback
  stands). It goes again every six seconds. It leaves flyers alone and does
  not go off for them. Below Ascension IV the Starheart has no weapon, and it
  gains it on the tick its Ascension ends. Raiders do not seek it as a
  defense: it is the core still.
- **Units that mend.** A Mendwing has no weapon. It flies to the nearest wounded
  ally on the ground, and of two as near to the one with the lower id. Within
  3 tiles of it, it mends: 0.6 seconds later the ally it tends and every wounded
  ally on the ground within 1.5 tiles of that one get hit points back, up to
  full strength and no further, and it mends again every 1.5 seconds. It heals
  its own side's units and a partner's, Paragons among them, and never a flyer,
  a structure or the other side. The mend misses when the ally it tends got out
  of reach in the meantime, and a stun or a throw loses it. With nobody
  wounded it keeps by the nearest ally on the ground, and with no ally on the
  ground it stays where it is. An order to go to a spot is the only one it
  takes: it flies there first, and an order to attack something is dropped.
  A Mendwing that comes out of a Garrison Hall tends the defenders the same way.
- **Units with their own way with walls.** A Tuskram's blow grows with its
  run-up: each tile it has run since its last blow adds a quarter, up to three
  times the blow after eight tiles. A blow spends the run, and so does a stun or
  a throw. A Vaulter leaps and a Phasewalker blinks: for them a wall costs the
  time of the leap or the blink instead of the time to break it, so they go
  over where others would break through, and still walk round when that is
  quicker. Either sets off near the middle of the last open tile before the
  walls and comes down in the middle of the first open tile beyond them,
  however many walls stand in a row between. A leap is an arc in a straight
  line, so there must be nothing under it but walls and open ground. A blink
  has the unit across at once, and it cannot attack for a moment after. Where
  there is no open ground to come down on, such as a wall right against the
  building it wants, the unit breaks the wall like anyone else. Gates count as
  walls for raiders. Both sides do it: a Vaulter of the island's own side leaps
  its own walls to get at a raider, and never attacks them. No wall stops a
  thrown Vaulter either.
- **Making room.** Units are discs with a mass. They push each other apart, the
  light ones giving way to the heavy ones, and a unit busy attacking stands firm.
- **Toppling.** A structure with `topples` falls away from the blow that destroyed
  it. When it lands, 0.8 seconds later, it crushes ground units of either side and
  walls along its length.
- **Loot.** A share of what the target holds is put on offer when the raid starts.
  Each store that falls gives up its part of that, and it is banked at once, split
  between partners and limited by the raiders' own storage.
- **Team raids.** A partner joins a raid their team has under way with
  `startRaid` at the same stronghold, and everyone hears `raidJoined`. It is
  one raid: every Warden on it earns its Sigils, and its loot is split between
  them. While more than one Warden
  is on a raid, each may land squads worth half the army capacity of their
  Ascension tier, and `landSquad` answers `jointRaidLimit` for a squad that
  would take them past it. It is the tier's capacity, not the Warden's
  `armyCapacity`, which is nothing while their Muster Field is in ruins. What counts is every squad they have landed on that
  raid, alive or not. Siege units take none of the
  army's capacity and are not counted, and neither are Paragons. A Warden alone
  on a raid, from the start or once their partner has left, may land their
  whole army. `retreat` from a shared raid takes that Warden home alone, with
  everything their skyship brought: their squads that landed and the ones still
  falling, their Paragon, their siege units with every squad those carry,
  whoever's it is, and the Invocations they cast. A squad of theirs that came
  out of a partner's siege unit stays and fights on. They keep the loot they
  were given, and their skyship recharges from then. `raidLeft` says who left
  and who is still on the raid, which goes on until it ends in the usual way.
  The last Warden on a raid who retreats ends it.
- **The raid and the match.** Sigils and Renown are awarded, and the raid ends by
  Ruin, by time, by retreat or when no raiders are left. Raiders that cannot
  fight do not keep a raid going: with only healers left on the island and
  among the squads still to land, it is over, and the healers fly home. The match clock runs
  Founding, Open war and Starfall. Building, moving and removing structures are
  checked against the grid, the build area and the limits. A match played for
  Renown also has an economy, described further down. The Proving ground and
  the campaign have none: there, everything is free and done at once.
- **Paragons.** Each Warden's Paragon stands at the door of its Paragon Sanctum
  from the first tick, or just south of its Starheart when the Warden has no
  Sanctum. At home it guards: it goes for the nearest raider that comes within
  `engageMilli` and stays on it. Its owner can steer it at any time. Sent on a
  raid it comes down as a comet and, left to itself, fights like a raider that
  seeks the nearest structure. When the raid ends it is home at once with the hit
  points it has left, and with no raid on its island it heals. A Paragon that
  falls is back at home, at full strength, after `reviveMs`. In a match that wait
  counts only while its Warden's Sanctum stands and works: it stands still while
  the Sanctum lies in ruins or is being built or upgraded, and a Warden with no
  Sanctum does not get a fallen Paragon back. A raid does not end
  for want of raiders while the attacker's Paragon is alive at home and could
  still be sent.
- **Units fight units.** A unit struck by an enemy unit turns on it, and stays on
  it until it falls or gets further away than `engageMilli`. That is how a
  Paragon or a defending squad draws raiders off a building. A Paragon told to
  attack a structure keeps at it whatever hits it. A blow at a unit that has
  stepped out of reach during the wind-up misses.
- **Paragon powers.** A power is paid for and starts to recharge when the cast
  begins. The Paragon stands still for the wind-up, and a throw or a stun in that
  time loses the power. Boulder Hurl throws a rock on a true arc that hurts
  everything of the other side where it lands, and walls four times as much.
  Ground Slam hurts and throws everything of the other side around the Paragon.
  Titanform makes it three times the size and twice as strong for twelve
  seconds, and on a raid every wall it touches comes down.
- **Vessa Kirin's powers.** Lightning Dash takes her in an instant along a
  straight line to the spot, as far as there is room for her on her feet: she
  stops short of the first structure in her way and of the rim, and passes her
  own gates. Every enemy on the ground within the power's `radiusMilli` of the
  line she covered takes its damage and is stunned for `stunMs`. Static Field
  lies where she stood as it went up, for `durationMs`: every defense of the
  island whose footprint it reaches takes `cooldownPermille` thousandths as
  long to reload, if her side is raiding the island. Two fields do not add up.
  Tempest Run takes her, every `everyMs` from the end of the wind-up, to the
  nearest enemy within `reachMilli` that she has not struck yet in this run,
  and she strikes it once for `damage`: units on the ground and in the air,
  and on a raid also the structures a raider can see, but not walls or traps.
  It ends after `strikes` leaps, when nothing is left in her reach, or when she
  is stunned, thrown or falls. She can do nothing else until it is over.
- **Isolde Wren's powers.** Gravity Well lies round the spot she aimed at for
  `durationMs`. Every tick it draws every foe of her side whose body reaches
  into it, on the ground or in the air, `pullMilliPerSec` towards its middle,
  less what the unit shrugs off as it does a knockback, and no farther than the
  middle. One thrown through the air passes over it. On the ground a unit is
  never drawn into a wall or a building, and passes only its own side's gates.
  Every shot her foes have in flight that would come down inside the well comes
  down in its middle instead, at whatever is there when it lands. Hurl lifts
  the nearest fallen building within `reachMilli` of her (not a wall, and not a
  trap that has gone off) and throws its wreckage on an arc at the spot: it
  hurts and throws what is near where it lands, and walls
  `wallDamagePermille` thousandths as much. It is refused with `noWreckage`
  when no wreckage lies near enough, and throws nothing if the wreckage was
  rebuilt during the wind-up. Skyfall pulls a boulder down on the spot after
  `fallMs`: it hurts and throws her foes on the ground and in the air, and
  breaks what stands there, walls harder.
- **Sol Maren's powers.** Hardlight Wall stands round the spot she aimed at
  for `durationMs`: a ring that stops every shot of her foes that would cross
  it, in or out, where the shot meets it. Her own side's shots pass through it
  both ways, and so does a shot of her foes that starts and ends inside it, or
  that comes straight down inside it from the sky. Troops walk through it.
  Breaths, waves and chains of lightning are not shots and pass it. Radiance
  gives every unit of her side within `radiusMilli` of her, on the ground or in
  the air, and herself, `heal` hit points at once, up to full strength.
  Dawnbreak lies round the spot where she stands for `durationMs`: no unit of
  her side whose body reaches into it can be harmed, and every defense of her
  foes whose footprint it reaches is dazzled and does nothing, as in a Stasis.
  At home the island's buildings it reaches cannot be harmed either, as under a
  Ward, and her own defenses are not dazzled.
- **Invocations.** Cast anywhere on the island being raided, during the assault,
  from the caster's stock. Starstrike falls for a second and then hurts and throws
  the defender's structures and units around the impact. Mending Light heals the
  caster's side inside its circle, a little every tick.
- **Battle Hymn, Stasis and Tremor.** A Battle Hymn and a Stasis are zones, in
  `zones` with the Invocation's id as `ability`, from the tick they are cast
  until `endTick`. They give no event beyond `invocationCast`: read the zone.
  - **Battle Hymn** raises the damage and the speed of the caster's side in
    its circle, on the ground and in the air: every blow struck and every shot
    fired by a unit whose body reaches into the circle, and every step it takes
    there. A shot keeps the damage it left with. Two hymns do not add up: the
    stronger counts. It is read at the level its Warden has researched, for as
    long as it lasts.
  - **Stasis** holds still every structure with a weapon whose footprint
    reaches into its circle: it has no target, begins no wind-up, loses the one
    it had begun, and a defense that lies in wait does not wake. Its cooldown
    runs on, so it takes aim again on the tick the zone ends. Shots already in
    the air land. Traps, the Garrison Hall and troops are not held.
  - **Tremor** is over on the tick it is cast. Every structure of the island
    whose footprint reaches into its circle loses `sharePermille` of the hit
    points it has left, so that Tremors alone never bring it down, and a piece
    of wall or a gate `wallSharePermille` of its full hit points, so that they
    crack walls through. Each is a `structureDamaged` with no source. What lies
    hidden is not harmed, and a Ward holds. It harms no unit.
- **Lightstep, Veil and Gust.** All three are zones, in `zones` with the
  Invocation's id as `ability`, from the tick they are cast until `endTick`.
  A unit stands in one when its body reaches into the circle. Lightstep and
  Veil are for the side that cast them only.
  - **Lightstep** carries the caster's ground troops over walls. A unit in it
    whose way runs into a wall walks to the middle of the last open tile and
    bounds over to the first open tile beyond, in `leapMs`, as a Vaulter leaps:
    the same `unitCrossedWall` event with `way: 'leap'`, and the same arc. It
    sets off only when the zone covers where it stands and where it comes
    down, and lies there until it is down again. In the air no wall stops it.
    A unit with a way of its own past walls (a Vaulter, a Phasewalker) keeps
    it, and a unit that walls fall before walks on. The bound is as long as
    the caster's Warden has researched.
  - **Veil** hides the caster's troops from every defense. No structure takes
    aim at a veiled unit, lets a breath or a wave go off for it, or wakes for
    it, and lightning does not leap to it. A wind-up at a unit that steps
    under a Veil is lost. What is already in the air still lands, and a blast,
    a breath or a wave that goes off for another unit harms a veiled one too.
    Traps still spring, and the troops that guard an island still see it.
  - **Gust** blows the way it was cast: `direction` on the zone and on
    `invocationCast`, and a cast with no direction is refused as `malformed`.
    It blows in beats: on the tick it is cast and every `everyMs` after, for
    as long as it lasts. Each beat throws every unit in it along the wind,
    whichever side it is on, on the ground and in the air, as a knockback of
    `push` does: `unitKnockedBack`, light units far, heavy ones not at all.
    Each beat also bends every shot in flight in it, of both sides, along the
    wind (`shotBent`): the shot drifts that way for the rest of its flight,
    and comes down where it now flies to, not on what it was fired at.
- **Warden powers.** Used on your own stronghold or a partner's, at any time, at
  the cost of the one who uses them, each on its own clock for each Warden. Mend
  repairs a structure by a share of its full hit points, spread over its
  duration. Ward lets nothing harm a structure while it lasts. Thunderclap stuns
  the raiders in its circle, and a stun stops whatever they were doing.

- **Collectors and stores.** In a match, every collector that works adds to its
  Warden's stores each tick at its rate per minute, and the Starheart adds a
  trickle of Starshards. What does not fit in the stores is wasted. Every Sigil
  also brings each raider a few Starshards.
- **Building and Wisps.** In a match a new structure is paid for at once. With a
  build time it takes one free Wisp and has the state `building` until it is done:
  it is in the way and can be attacked from the first tick, but it does not work
  and a store does not hold anything yet. Removing a structure pays nothing back.
- **Upgrades and Ascension.** `upgradeStructure` raises a structure one level, up
  to its Warden's tier, for the cost and time of the next level and one Wisp. It
  does not work while it is `upgrading`. It keeps the damage it has taken. On the
  Starheart it is Ascension: when it is done the tier goes up, and with it the
  army capacity, the Wisps, the structure limits, and the Starheart's own hit
  points, storage and trickle. A Starheart gives no trickle while it ascends.
- **Training.** `trainSquad` needs a War Hall that stands and works, room in the
  army and the squad's cost. A War Hall trains only the units whose
  `unlockTier` is no higher than its level, so a Cragback (tier II) needs a War
  Hall of level 2 or more as well as tier II; otherwise the answer is
  `needsUpgrade`. Squads are trained one after another, and the queue waits
  while the War Hall is being upgraded or lies in ruins. A squad already in the
  queue trains whatever happens to the War Hall's level. Outside a match none of
  this applies: training is free and done at once.
- **Squads on a raid.** A squad that lands keeps its place in the army until the
  raid ends. Then the units still alive fly home, every full squad's worth of a
  unit type heals for `survivorHealMs` and stands ready again, and the squads
  that were lost free their capacity. Survivors too few to fill a squad wait at
  home and count toward the next raid's survivors. A squad still falling as a
  comet when the raid ends is ready again at once.
- **After a raid.** What still stands is whole again at once. What fell is rebuilt
  free: the Starheart after `rebuild.minMs`, then the others one by one in the
  order of their ids, evenly spaced, the last after `rebuild.maxMs`. A Wisp that
  was at work on a structure carries on while it lies in ruins. Nobody can raid a
  stronghold until all of it is back. This part runs in every mode.
- **Traps.** A trap that is built and armed waits, hidden. A raider on a layer the
  trap is for sets it off by coming within its trigger radius, measured from the
  middle of the trap to the middle of the raider. A unit thrown through the air
  sets nothing off, and neither does the island's own side. Once set off, raiders
  can see it, and after its fuse it goes off on whoever is within its reach at
  that moment: a Snapmine hurts ground troops and pushes them away, a Great Charge
  does the same harder and wider, and a Launch
  Plate flings them the way it faces, far if they are light and not at all if
  they are heavy, so one near the rim throws light troops off the island. Nothing
  can be aimed at a trap and nothing harms one. It does not count toward
  destruction or the structure limit.
- **The Whirlwind Snare.** When it goes off, a vortex lies over it for `holdMs`, in
  `zones` with `ability: 'whirlwindSnare'`, the trap's owner as `owner` and its
  `radiusMilli` as `radius`. While it lasts, every raider on the ground whose body
  reaches into its circle is held: it is `stunned` until the vortex ends, and a
  blow or a power it had begun is lost. From the tick after it goes off, each
  raider it holds is drawn in towards its middle at `pullMilliPerSec`, straight
  and no farther than the middle, so the ones it catches end up in a knot for
  whatever blasts them next. A raider that walks into it while it lasts is caught
  as well. A unit that takes part of a knockback is drawn in that much slower, and
  the Colossus, which takes none, is held where it stands. It never draws a unit
  into a wall or a building. A unit thrown through the air, a flyer and the
  island's own troops are left alone, and it does no damage.
- **The Phantom Cage.** When it goes off, it releases its `count` phantoms in a
  ring round it, with a zone that lies over it for `lifeMs`: in `zones` with
  `ability: 'phantomCage'`, the trap's owner as `owner` and its `radiusMilli` as
  `radius`. The phantoms are copies of `unitType`, at the level the cage's Warden
  has researched for that unit, with its hit points and its blows. They guard the
  island as its own troops do and go for the nearest raider, from the tick after
  they come out. Raiders fight them as they fight any defender, and one that falls
  is `slain`. When the zone ends they fade, with a `unitDied` whose cause is
  `faded`, and so does the zone when the raid ends. They never go into a Garrison
  Hall.
- **Re-arming.** A trap that has gone off stays as it is when the raid ends: the
  Starheart rebuilds everything else, and a sprung trap does not hold up the next
  raid. `rearmTraps` puts back every sprung trap its Warden can pay for, at once.
  Outside a match it is free.
- **Preparing Invocations.** `prepareInvocation` needs an Invocation Forge that
  stands and works, a free place and the Invocation's cost. Invocations are
  prepared one after another, and the queue waits while the Forge is being
  upgraded or lies in ruins. A Warden carries as many as the Forge's level allows,
  counting the ones in the queue: 2 at levels 1 and 2, then 3, 4 and 5. What is
  prepared is kept from raid to raid until it is cast. In the Proving ground and
  the campaign preparing is free, done at once and needs no Forge, and a Warden
  carries what a Forge of their tier would allow.
- **Research.** A Warden with a Research Spire that stands and works raises one
  unit type or Invocation at a time, one level at a time, no higher than their
  tier. It is paid for when it starts, and its clock waits while the Spire is
  being upgraded or lies in ruins. A level counts from the moment it is done: a
  squad lands, and comes out of a Garrison Hall, at the level its own Warden has
  researched by then, a new squad costs what that level costs, and an Invocation
  is cast with the numbers of its level. Units already on an island keep the
  level they landed with.
- **The garrison.** A Warden sends ready squads into their own Garrison Hall or a
  partner's, up to the capacity of the hall's level. A squad that goes in leaves
  its Warden's army for good and frees its army capacity. Nothing goes in once
  the scout of a raid has begun. During the assault, every squad in the hall
  comes out the moment a raider comes within `sallyMilli` of the hall, or the hall
  falls with them inside. They gather in front of the side the hall faces and
  from then on guard the island as a Paragon at home does: each goes for the
  nearest raider within `engageMilli`, and a raider they hit turns on them. The
  island's own traps and defenses leave them alone. When the raid ends, whoever
  is alive goes back in: every full squad's worth of one Warden's units of one
  type is a squad again, whole and healed, and the few left over wait inside and
  join the survivors of the next raid.
- **Siege units.** A Warden has one siege slot. A Siege Tortoise is trained at
  the War Hall, takes that slot and none of the army's room, and lands like any
  squad. It walks through walls, which break under it, and goes for the
  Starheart. At home it takes one squad aboard, its Warden's own or a partner's,
  and that squad leaves its Warden's army for good. On a raid the squad stays
  inside until the Tortoise dies on the island: then it comes out round that
  spot and fights on as its own Warden's raiders, at the level that Warden has
  researched. A Tortoise thrown over the rim takes the squad down with it. When
  the raid is over the squad is aboard again: whole if it never came out and
  the Tortoise lived or was still a comet, and otherwise whoever is alive, with
  every full squad's worth a squad again and the few left over waiting for the
  next raid. If the Tortoise is gone they wait for the next one, and the slot
  is free to train it.
- **The Muster Field and the Sky Dock.** In a match a Warden has room for an
  army, as much as their tier gives, while they have a Muster Field that is built.
  It still counts while it is being upgraded. While it lies in ruins, and for a
  Warden with none, the room is 0: the squads they have stay, the squad in
  training is finished, and nothing new can be trained. A raid is launched, and a
  partner's raid joined, only from a Sky Dock that stands and works. A raid under
  way goes on when the dock falls. After a raid the skyship rests for as long as
  the dock's level says, whatever state the dock is in by then. The Wisp Lodge is
  a building like any other and no rule looks at it.
- **Renown and Starfall.** A raid that earns two Sigils against the team that led
  in Renown when the raid began, and was ahead of the raiders, earns the leader
  bonus. During Starfall every gain of Renown is doubled, there are no shields,
  and rebuilding and the skyship's recharge take half as long.
- **A stronghold barely built is worth less Renown.** As a raid begins it counts
  the target's buildings (everything but walls and traps, as for the structure
  limit, rebuilding or not) against its tier's structure limit, and fixes
  `renownSigils` on the raid: 3 from `rules.renown.builtUpPermille` of the limit,
  2 below it, and 1 below half of it. Every Sigil is still earned, with its
  Starshards, but one past `renownSigils` earns no Renown and no leader bonus.
  `renownSigilsAgainst(world, data, seat)` from `@shattersky/sim` gives the same
  number for a raid that has not begun, for the sky chart.

## Running a raid without the game

```
pnpm raid              the Proving ground raid with seed 1, told as text
pnpm raid 42 --map     also draws the island as text every five seconds
pnpm raid 42 --json    the whole report as JSON
pnpm raid --showcase   the raid with Paragons, Invocations and Warden powers
```

`@shattersky/balance` exports the same thing for tools and bots: `runRaid` takes a
`MatchSetup`, a script of timed commands and, if you like, your own game data, and
returns a `RaidReport` with the Sigils, destruction, loot, losses by cause, every
structure that fell and the final checksum. `drawIsland` gives the text map.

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

- **Network messages** (`packages/protocol/src/net.ts`) are what a browser and the
  match server say to each other: the lobby, then one `tick` message for every
  tick. The multiplayer thread owns them. How the server uses them is in
  [apps/server/README.md](../apps/server/README.md). The server only passes on a
  command whose `type` is in `COMMAND_TYPES`, because the simulation stops at one
  it does not know.
- **The structure limit.** The design gives a structure limit per tier (18 at tier
  I) and far more walls than that. So the limit leaves out walls and traps, which
  have their own limit in `maxCount`. The balance thread has confirmed this reading:
  `checkLayout` in `tools/balance` holds every bot's stronghold to it.
- **The Whirlwind Snare.** The design says only that it "pulls nearby troops into
  a vortex and holds them for a few seconds". My reading: the vortex is a zone
  that catches whoever comes into it while it lasts, not only those near at the
  moment it goes off; held means stunned, as a Thunderclap stuns; the pull follows
  how much of a knockback a unit takes, so a Colossus is held but not moved; and it
  is for troops on foot, as the Snapmine is.
- **Half an army each in a shared raid.** The design says "each may land up to
  half their army capacity, and it counts as one raid". My reading: half of the
  room an army has at their Ascension tier, not of the squads they happen to
  have, and not nothing while a rival raid has their Muster Field in ruins;
  counted over the whole raid, so that a squad that fell still counts; only
  while a partner is on the raid with them, so a Warden who landed their whole
  army before a partner joined lands no more, and one whose partner left may
  land the rest; and siege units, which take none of the army's capacity, are
  free of it.
- **Leaving a shared raid.** The design does not say. My reading: the horn
  takes home the Warden who sounds it, with what came on their skyship, and
  the raid goes on for the partner.
- **Hidden traps.** Every browser's memory holds every trap, although the screen
  hides them. The design accepts this among friends. Before public ranked play, trap
  triggers move to events only the server knows.
- **What raiders may see.** `WorldView` is one view of everything. A per-seat view
  that leaves out what a seat must not see can be added in front of it when the
  interface needs one.
- **Survivors come home in whole squads.** The design says troops alive at the end
  fly home and heal. The army is counted in squads, so every full squad's worth
  of survivors of one unit type comes back, and the few left over wait for the
  next raid's survivors. Each unit still leaves the island with a `unitDied`
  event whose cause is `retreated`.
- **What still stands is mended the moment a raid ends.** The design only speaks
  of destroyed structures. Without this a damaged turret would stay damaged for
  the rest of the match.
- **No raid on ruins.** A stronghold cannot be raided while any of it is still
  rubble. Otherwise, in Starfall, a second raider could take the three Sigils
  off the Starheart alone, which is back first. In Open war the shield usually
  covers this time anyway.
- **A sprung trap is `destroyed`.** There is no state of its own for it, so that
  nothing that reads `state` had to change. It is told from rubble by its category
  and by `stateEndsTick` staying null. If the interface wants its own word for it,
  a `sprung` flag on the structure is an addition.
- **What the Phantom Cage releases.** The design says only "Releases spectral
  defenders". My reading: copies of a unit that already is in the game, so that
  each looks like a ghost of something the players know and the renderer can
  draw it from that unit's model. Three Phasewalkers for 12 seconds, as
  placeholders for the balance thread. They are as strong as the unit at the
  Warden's level of research, and they fade at the end of the raid rather than
  wait in a hall.
- **Re-arming is instant and needs no Wisp.** The design says only that it costs a
  little Skystone. It waits for the raid to end, like all building.
- **Traps cannot be destroyed.** The design gives them no hit points and leaves
  them out of the destruction count, so no blow or blast touches one, seen or not.
- **A trap has a short fuse.** The Snapmine goes off 0.3 seconds after it is set
  off and the Launch Plate after 0.15, so a fast unit can run clear of a small
  one. The design does not speak of it. The times are the balance thread's, and
  zero makes a trap go off at once.
- **The Launch Plate's direction** is the way it faces: one of four, chosen when
  it is placed or moved. The design says "a direction you choose".
- **The Forge has five levels.** It is unlocked at tier II and the design says its
  level sets how many Invocations you carry, from 2 to 5. So levels 1 and 2 both
  carry 2, and a new Forge at tier II is not behind one raised to level 2.
- **Invocations in the queue count as carried**, so a Warden cannot queue more
  than they may hold. Preparing is allowed while raiding and while under raid.
- **A garrisoned squad cannot be taken back.** The design says squads are held in
  the hall, and names no way out but the fight. So sending one in is for good: it
  leaves the army, and its army capacity is free for a new squad. A command to
  call a squad back would be an addition.
- **The whole garrison comes out at once**, at the first raider within
  `sallyMilli` (6 tiles, a placeholder for the balance thread), out of the side
  the hall faces. The design says "sally out when raiders approach". Facing the
  hall is therefore a choice that matters, and the interface should show which
  side the door is on.
- **A garrison heals between raids.** Survivors go back in as whole squads at
  full strength, and the odd ones wait for the next raid, the same way a raider's
  survivors do. Nothing replaces the fallen but sending new squads.
- **A hall that is gone keeps its squads waiting.** If a Warden removes the hall,
  the squads in it wait until there is a hall again, and nothing more goes in
  meanwhile. They do not come out of a hall that is still being built.
- **A garrison is not hidden by the simulation.** Like traps, `garrison` is in
  every browser's memory, and the interface must not show a rival's.
- **The Research Spire comes with tier II.** The design does not say which tier
  unlocks it. Nothing can be researched at tier I, since a level can be no higher
  than the tier, so tier II is the first tier it is of use.
- **Research is paid for at the start and is one at a time**, with no queue and no
  way to stop it. The design says only that each level costs resources and time.
- **A level counts when a squad lands or comes out**, not when it was trained. So
  finishing a level makes every squad waiting at home stronger at once, and
  squads trained before it cost the old price. The design does not speak of it.
- **The game data has only level 1 of everything so far**, so in the game as it
  ships `startResearch` answers `limitReached` until the balance thread adds
  levels 2 to 5 of the units and the upgrades of the Invocations.
- **Setups can start with a garrison and with research.** `PlayerSetup.garrison`
  puts a seat's own squads in its hall, and `PlayerSetup.research` starts a seat
  with levels already researched. Both are optional, for the Proving ground, the
  bots and tests. `PlayerSetup.carried` does the same for the squads aboard a
  seat's siege units, one for each siege unit at most.
- **One siege slot, and no building for it.** The design gives the Siege Tortoise
  a "siege slot" and says no more. So every Warden has one slot
  (`rules.raid.siegeSlots`), a siege unit is trained at the War Hall like any
  squad, and it needs no building of its own. It costs and takes what its data
  entry says, which are placeholders for the balance thread.
- **A squad goes aboard at home, by command, and for good.** The design says
  "partners send squads to each other's Garrison Hall and Siege Tortoise". So
  `loadSquad` follows `garrisonSquad`: the squad leaves its Warden's army and
  frees its room. A Warden may send their own squads too, or the Tortoise would
  carry nothing in a duel. Nothing calls a squad back out.
- **Which squad fits.** One squad to a Tortoise, of up to 10 in army capacity (a
  placeholder for the balance thread), and never another siege unit. The design
  does not say.
- **Nothing goes aboard while the host is away on a raid**, also before the
  Tortoise has landed: the answer is `noSiegeUnit`. A raid on the host's own
  stronghold does not stop a squad going aboard, since the Tortoise is no part
  of the defense.
- **"When it falls" is read as "when it dies on the island".** The squad comes
  out where the Tortoise is slain or crushed. A Tortoise that goes over the rim
  takes the squad with it, and so does one still on its way down past the rim
  when the raid ends. A Tortoise that lives through the raid never lets the
  squad out, so a squad aboard is a second wave and not a second army.
- **Survivors go back aboard, whole and healed, at once.** Like a garrison, and
  unlike the army's survivors, they do not wait out a healing time: they are no
  use until the next raid anyway. If their Tortoise died they wait for the next
  one, and they take up its room, so no other squad can be sent aboard meanwhile.
- **`carried` is not hidden by the simulation.** Like `garrison`, it is in every
  browser's memory, and the interface must not show a rival's.
- **The client has no way to send a squad aboard yet.** The command, the state
  and the events are there for the game client thread to build on.
- **Wisps work through a raid.** Nothing new can be started while a stronghold is
  raided, but work already under way carries on, and finishes even on rubble.
- **The leader is judged when a raid begins**, by team Renown. A team level with
  another at the top counts as a leader. The design says "the current leader".
- **Starshards for a Sigil** are 2 each, and the Starheart's trickle is 3 a
  minute at tier I. Both are placeholders for the balance thread, as are the
  costs and times of Ascension.
- **Ties in the standings.** "Total destruction dealt" is read as the share of
  each target destroyed, added up over a team's raids. "Loot taken" adds the
  three resources together.
- **The campaign has no economy yet.** It is treated like the Proving ground until
  the campaign is designed.
- **How high a flying unit flies.** The design gives no height. Each flyer has
  its own `flyHeightMilli`, and the Thunder Manta's 3 tiles is a placeholder that
  the art and renderer threads may change for the look of it. It only has to
  stay above the walls for the picture to make sense: no rule compares it with a
  structure's height except a throw, which a building taller than the flyer's
  height stops dead.
- **A blast reaches the layers its weapon hits.** The design says what each
  weapon can aim at and no more. So a Thunder Manta's eggs and Orrin Vale's rock
  and shockwave do nothing to a flyer above them, and a burst made for the air
  does nothing on the ground. Starstrike comes from
  the sky and harms both. Thunderclap stuns both, and Mending Light heals both.
- **A flyer cannot be thrown off the island.** It is thrown like anything else,
  and where it comes back down to its height it flies on. The design's "thrown
  off the island's edge" is read as a fate of the units on foot. The Launch Plate
  does not spring under a flyer in any case.
- **The Thunder Manta's eggs are a shot, not a blow.** They leave its body,
  fall for about half a second and burst on the ground, with the shot visual
  `blastEgg`. Its weapon has a range of half a tile, so it has to be all
  but over what it bombs. Its numbers are placeholders for the balance thread.
- **The shape of the Skywhale's breath.** The design says "breath hits a cone"
  and no more. Read as: a triangle on the ground from the Skywhale's middle,
  as long as its range counted from its own edge and a tenth of a tile more, so
  that what it aimed at from the end of its range is always in it. It strikes
  once, when the wind-up ends, and each thing in it takes the level's `damage`
  once. It reaches the ground only, like the Thunder Manta's eggs, so the two
  heavy flyers need an escort against a Thunder Manta in a Garrison Hall. The
  shot visual is `whaleBreath`. It flies at 3.4 tiles, above the Thunder Manta,
  so that the two do not fly through each other. Every number of it is a
  placeholder for the balance thread.
- **The Gale Horn's wind.** The design says "a wind cone aimed when built.
  Shoves units back", against "air and light ground units". Read as: the cone
  is fixed to the horn's `facing`, and a Warden aims it by placing or moving
  the horn. It hits both layers and does no harm at all. What makes it a
  defense against light units is the push alone: how far a unit goes depends
  on its mass and its `knockbackResist`, as for every push, so nothing in the
  data names who is light. A heavy unit in the cone still sets the horn off,
  and does not move. The push goes away from the horn's middle, so it fans out
  a little, like the cone. The horn blows at the end of its wind-up on whoever
  is in the cone then, not on the raider that set it off. The design also says
  that Gale Horns "bend projectiles", and that "air raids must respect wind
  direction". My reading: as the horn blows, the shots of its foes in flight
  through its cone are bent straight away from its middle, as their units are
  thrown, and drift that way for the rest of their flight (`shotBent`). The
  island's own shots fly through as if it were not there. A horn whose wind
  does not reach the air bends none. The shot visual is `galeWind`. Every
  number of the horn is a placeholder for the balance thread.
- **The Shard Scatterer's burst.** The design says "a cone burst of shrapnel",
  against ground and air, strong against "groups hiding behind a tank". Read
  as: a cone like the Skywhale's, from the scatterer's middle towards its
  target, that strikes once at the end of the wind-up and gives each raider in
  it the level's `damage` once, whoever stands in front of whom. Its range is
  counted from the scatterer's side, and the cone is that long from the side
  and a tenth of a tile more. The shot visual is `shardBurst`. Every number of
  it is a placeholder for the balance thread.
- **The Repulsor Pylon's shockwave.** The design says "a shockwave every few
  seconds that throws troops outward", against the ground, weak against the
  Colossus and flyers. Read as: the pylon is quiet while no raider on the
  ground is in reach, sends a wave out the moment one is, and then every 5
  seconds while one stays. The wave is a circle round the pylon's middle, the
  same for everyone in it: it does not weaken with distance. It does a little
  harm, so that a unit too heavy to throw still has a reason to mind it, and
  its push is what it is for. Nothing in the data names the Colossus: its mass
  and its `knockbackResist` keep it standing, as against every push. Its
  wind-up of 0.4 seconds is the time the model's ring takes to drop: the
  renderer starts the drop on `structureWindup` and the ring lands with the
  wave. It is also the warning a raider gets. The wave strikes whoever is in
  reach when the ring lands, not the raider that set it off. The visual is
  `repulsorWave`. Every number of it is a placeholder for the balance thread.
- **The Ambush Coil.** The design says "hidden until raiders come close, then
  chain lightning", against careless pathing, weak against cheap scouts sent
  first, and that a scout sees everything "except traps, Ambush Coils and the
  contents of the Garrison Hall". Read as follows.
  - **Hidden means out of the game until it wakes.** It takes up no room, so
    that no detour in a squad's path and no bump against thin air gives it
    away. Nothing harms it, as nothing harms a waiting trap. The scout that
    wakes it is "the cheap scout sent first".
  - **It counts toward destruction**, hidden or not, like any defense. So that
    it cannot be tucked away to keep a raid from its third Sigil, it shows
    itself when raiders are on the island and nothing else that counts is left
    standing in sight. With two coils the second waits until the first has
    fallen. This rule is mine, not the design's.
  - **Once awake it stays awake for the raid**, as the renderer thread asked:
    its coil rises once and stays up. It hides again as the raid ends, so the
    next raider finds it hidden. A layout cannot change during a raid, so a
    raider who has seen it knows where it is for the rest of that raid only.
  - **Chain lightning** is read as: the whole damage to each raider it
    reaches, with no weakening from leap to leap, and no raider struck twice by
    one bolt. The leaps and their range are in the data, so the balance thread
    can add a weakening later as a new number.
  - Its wake range (3 tiles) is shorter than its weapon's range (5), so
    whoever wakes it is well inside its reach. The half second it takes to
    rise is the time its model's coil takes to come up. The visual is
    `coilLightning`. Every number of it is a placeholder for the balance
    thread.
- **The Prism Tower's beam.** The design says "a short-range beam that splits
  across a group", against swarms near storage, weak against long-range units.
  Read as: it is the coil's kind of weapon with `fork`. The beam strikes one
  raider and splits there to four more close by, so five in a huddle are all
  struck and five spread out are not. "Beam" is read as many light strikes,
  two a second, each its own `chainStruck`, so the renderer can hold one beam
  on from strike to strike. Its range (3.5 tiles) is below the Glintshot's
  (4.5) and the Flarecaster's (4), which is what makes them its answer. The
  visual is `prismBeam`. Every number of it is a placeholder for the balance
  thread.
- **The Star Orrery.** The design says "wakes after 40 army capacity has
  landed, then calls star-rain on the densest group anywhere", against all-in
  mass landings, weak against staggered landings and small raids. My reading:
  it counts the raiders that stand on the island at that moment, and not all
  that have landed since the raid began. So an army landed in waves of less
  than 40 never wakes it, which is the answer the design names, and it sleeps
  again when a mass has been thinned out. If it should stay awake for the rest
  of the raid once 40 have landed in all, the raid needs a count of what has
  landed, which is a new field in the state. "Star-rain" is read as one star
  every five seconds, each a blast of 2.5 tiles. A star is an arced shot from
  the Orrery at 10 tiles a second, so one for the far rim is in the air for
  some four seconds, and troops that walk on are missed. If the stars should
  fall straight from the sky after a fixed time, that is a new kind of
  delivery. The visual is `starRain`. Every number of it is a placeholder for
  the balance thread.
- **The Aether Repeater's modes and the Aether it burns.** The design says
  "Ground, or ground and air at shorter range", "Very long range, rapid fire.
  Burns Aether", strong against sustained pushes, and weak against an empty
  Aether store and Stasis. My reading: two modes its Warden switches between
  at home, as the Sunlance has, and not one weapon that does both at once. The
  switch is free and instant, and is locked while the stronghold is under
  raid, as building is, so it is a choice made before the raid and not during
  it. The Aether is paid per shot from its Warden's stores, which a raid also
  loots, so a long push drains them and the Repeater falls silent. In a match
  with no economy it fires for free, as everything there is free. If the
  Aether should be paid only while it fires at a flyer, or the switch should
  take time or cost something, that is its data and a small change to the
  rule. Every number of it is a placeholder for the balance thread.
- **The Sunlance's two modes.** The design says "A beam that grows stronger on
  one target, or a split mode across five", strong against tanks and Paragons
  in single mode and swarms in split mode, and weak against the opposite of
  its chosen mode. My reading: the same modes as the Repeater's, switched at
  home and kept through raids, so the choice is made before the raid. The
  single beam grows by half its damage with every strike in a row on one
  raider, to four times its damage from the seventh, three seconds after the
  first, and loses all of it when it aims at another. The split beam strikes
  five raiders at once, every second rather than every half second, so it is
  worth more than the single beam against five raiders and less against one.
  If the beam should keep part of its growth when it changes raider, or grow
  for as long as it fires at anyone, that is a small change to the rule.
  Every number of it is a placeholder for the balance thread.
- **Vessa Kirin.** The design gives her Lightning Dash ("streaks through a line
  and stuns what it hits"), Static Field ("slows the fire rate of nearby
  defenses"), Tempest Run ("strikes up to ten targets across the base in
  seconds") and, at home, "Reaches any landing within a second". My reading:
  she is the fastest thing on foot, twice Orrin Vale's speed, and her dash
  covers ten tiles at once, which is how she reaches a landing in time; no
  rule of its own makes her faster at home. The dash stops at structures and
  hits only troops on the ground, so it is for getting somewhere and breaking
  up a group, not for opening walls, which is Orrin's. The field stays where
  she raised it rather than following her, and it slows only how often a
  defense fires, not how far it reaches. The run strikes each target once,
  ten at most, a quarter of a second apart, flyers included, and on a raid
  buildings but not walls. If the field should move with her, or the dash
  should stun defenses too, that is a small change to the rule. Every number
  of hers is a placeholder for the balance thread, and her size waits for her
  model.
- **Isolde Wren.** The design gives her Gravity Well ("drags troops and
  projectiles to a point"), Hurl ("lifts the wreckage of a fallen building and
  throws it"), Skyfall ("pulls down a floating boulder for a huge crater") and,
  at home, "Clumps raiders together for splash defenses". My reading: the well
  is a short-lived zone that drags her foes in, as the Whirlwind Snare's vortex
  does but without holding them, and makes the shots aimed at things inside it
  come down in its middle, so on a raid it shields her troops and at home it
  gathers the raiders under the defenses' splash; no rule of its own is needed
  for the clumping at home. The Hurl needs a fallen building near her, so it
  grows stronger as a raid goes on, and the same ruin can be thrown again when
  the power is ready: there is no state to say a ruin was used. Skyfall is the
  ultimate, a bigger blast than a Starstrike that reaches the air. The crater
  is a look, not a hole in the ground. If the well should hold its foes as the
  vortex does, or a ruin should be thrown only once, that is a small change to
  the rule. Every number of hers is a placeholder for the balance thread, and
  her size waits for her model.
- **Sol Maren.** The design gives her Hardlight Wall ("a barrier that blocks
  shots for 6 seconds"), Radiance ("a healing pulse"), Dawnbreak ("nearby
  allies cannot be harmed for 4 seconds and defenses are dazzled") and, at
  home, "Shields a chosen building". My reading: the wall is a ring round the
  spot she aims at, so that it shields whatever stands inside it from the
  shots of everything outside, and the Warden chooses the building it shields
  by where it is raised; no rule of its own is needed at home. It stops shots,
  not troops. The Radiance heals at once, round her. The Dawnbreak lies round
  where she stood when she called it, and does not follow her; a dazzled
  defense does what one in a Stasis does, nothing, and at home, where no
  defense of her foes stands, it keeps the buildings near her from harm as a
  Ward does. Its reach is a little more than hers, so that it dazzles the
  defense she is fighting. If the wall should be a straight line, stop troops,
  or the dawn should follow her, that is a small change to the rule. Every
  number of hers is a placeholder for the balance thread, and her size waits
  for her model.
- **The Starheart's pulse weapon.** The design gives it only a name, in the
  list of what Ascension IV unlocks. My reading: a wave like the Repulsor
  Pylon's, round the Starheart, so the raiders who reach the core are pushed
  back from it and harmed a little, and flyers are not. It is a weapon of the
  Starheart from that level, with no building of its own and nothing to
  research. If it should strike harder, reach the air, or be a beam or a shot
  instead, that is its data. Every number of it is a placeholder for the
  balance thread.
- **Whom a Mendwing tends.** The design says "flying healer" and that it seeks
  wounded allies. Read as: the nearest wounded ally, not the weakest, so that it
  does not cross the island for one unit while the squad under it bleeds. It
  heals units on the ground only, so two Mendwings cannot keep each other alive
  for ever, and a Thunder Manta has to look after itself.
- **A mend is a small area, not a beam.** It heals the ally it tends and the
  wounded within `radiusMilli` of it, each by the level's `heal`. One Mendwing
  over a squad of five Kindlings would otherwise be worth a fifth of one over a
  Cragback. The numbers (45 hit points every 1.5 seconds, within 1.5 tiles) are
  placeholders for the balance thread.
- **A raid with only healers left is over.** Nothing they do can earn a Sigil,
  and a Warden could otherwise hold a raid open to its last second, and keep
  the defender's Wisps and shield waiting, with one Mendwing in a corner. A
  Paragon at home still to be sent keeps the raid open, as before.
- **Where a Paragon lives.** A Paragon's home is the doorstep of its Warden's
  Paragon Sanctum: half a tile out from the middle of the side the Sanctum faces,
  facing the same way. That is where it starts, comes home to and revives, also
  while the Sanctum lies in ruins. A Warden with no Sanctum has it just south of
  the Starheart. When something is built on that spot, it stands on the nearest
  free ground instead, which may be outside its own walls. At home it stays where
  it was last sent or where its last fight left it: nothing walks it back to its
  post, and a Sanctum built or moved later does not fetch it.
- **No Sanctum, no return.** The design says the Sanctum "revives a fallen Paragon
  in 45 seconds". So in a match the 45 seconds count only while a Sanctum stands
  and works, and a Warden who never builds one has a Paragon with one life.
  Destroying a Sanctum in a raid therefore keeps a fallen Paragon away for longer.
  Every Warden still has their Paragon from the first tick, Sanctum or not.
- **The Muster Field gives the tier's army capacity, all or nothing.** The design
  says it "sets army capacity", and the Ascension table gives the capacity of each
  tier. So the field's level does not change the number: a field of any level
  gives the whole capacity of its Warden's tier, and Ascension raises it at once.
  Upgrading a field only makes it sturdier. If its level should set the capacity
  instead, that is one field in the data format and one line in the simulation.
- **Losing the Muster Field loses no squads.** While it lies in ruins the army has
  no room, so nothing new is trained, but nobody is sent away.
- **A Sky Dock that is being upgraded launches nothing**, like every building at
  which a Wisp is at work. The recharge after a raid goes by the dock's level even
  when the dock has fallen meanwhile.
- **The Wisp Lodge has no rule.** The design says it houses the Wisps, and that a
  Warden starts with two and gains more by Ascension. So Wisps come with the tier
  and the Lodge is a building to defend and nothing more, until Austin wants it to
  matter.
- **What a Warden starts a match with** was not in the design. Austin decided it
  on 28 November 2026: a Muster Field, a Sky Dock and a Paragon Sanctum, already
  built. See "Three buildings a match leans on" above. Until blueprints exist,
  the skirmish puts them on fixed tiles: (14, 20), (28, 20) and (25, 13).
- **A Tuskram's charge is the ground it ran since its last blow**, however it
  turned on the way, and whatever it hits with it: the design says only that its
  damage grows with the length of its charge. Being shoved by other units does
  not count, only its own steps.
- **A Tuskram goes for the nearest wall**, whether or not anything is behind it.
  The design says it seeks walls. A smarter choice, such as the wall in the way
  of the squads behind it, would be a new rule.
- **A leap clears any run of walls in one go**, and takes the same time whether
  it is one wall or three. The design says only "leaps walls". If thick walls
  should stop a Vaulter, that is one number in the data and one line here.
- **A unit in the air can be shot**, a leaping Vaulter like a thrown Kindling.
- **Lightstep.** The design says "a low-gravity zone in which ground troops
  bound over walls". My reading: the caster's ground troops only, and only
  over a wall that their way runs into: a unit whose shortest way is round the
  walls still walks round. The bound takes a second, whatever the unit.
- **Veil.** The design says "hides troops in a zone from defenses". My reading:
  the caster's troops, from structures only. Traps still spring under them,
  guards and a Paragon at home still see them, and a blast aimed at a unit in
  the open still harms the veiled beside it.
- **Gust.** The design says "a wind you aim. It pushes troops along and
  deflects projectiles." What is built pushes troops, of both sides, in beats
  that throw them as a knockback does, so a heavy unit stands through it.
  Each beat also bends the shots flying through it, of both sides, along the
  wind: a shot is pushed as a unit of `rules.physics.shotMass` that resists
  nothing would be, and drifts that way at that speed for the rest of its
  flight. A shot early on its way is carried far, one about to come down
  hardly at all, and a bent shot no longer follows what it was fired at: it
  strikes whatever is where it comes down. If the wind should carry troops
  smoothly instead of in throws, spare the caster's own, or bend shots only
  of the other side, that is a change to one rule.
- **Battle Hymn.** The design says "a zone that raises damage and speed". My
  reading: the caster's side only, flyers too, by one share for damage and one
  for speed, and hymns that overlap do not add up. A healer's mending is not
  raised, nor a Paragon's powers, only its blows.
- **Stasis.** The design says "freezes defenses in a zone for 4 seconds". My
  reading: everything with a weapon, the Starheart's too once it has one, and
  nothing else. A frozen defense can still be harmed. Its cooldown is not
  frozen with it, which keeps the rule to one line: say so if a defense should
  come out of a Stasis as it went in.
- **Tremor.** The design says "damages structures by a share of their health
  and cracks walls". My reading: a share of the health a building has left, so
  that Tremors soften a stronghold for the troops and never bring a building
  down by themselves, and a share of a wall's full health, so that they do crack
  walls (two at six tenths). It was a share of the full health at first, and
  three Tremors at 42% then destroyed anything, the Starheart included, with no
  troops at all.
- **The War Hall's level sets which units can be trained.** The design says "Its
  level sets which units are available". My reading: a War Hall of level N
  trains the units of tier N and below, the same tiers the Ascension tiers
  unlock, so a Warden who ascends has to upgrade the War Hall too before the
  new units can be trained. The highest War Hall that stands and works counts.
  A squad in the queue is not taken off it. If a War Hall's level should
  unlock units another way, it is one comparison in `packages/sim/src/army.ts`.
- **A Paragon heals at home** at the rate of raid survivors (`survivorHealMs` from
  nothing to full), whenever no raid is on its island. The design gives no number
  for this, so it is a reading for Austin and the balance thread to confirm.
- **Warden powers work outside a raid too**, so a Mend can patch up a stronghold
  between raids for its Aether. The design calls them defending powers. If they
  should need a raid in progress, it is one line in the simulation.
- **A guard does not answer what it cannot reach.** A Paragon at home that is shot
  from further away than `engageMilli` stands and takes it until it is steered.
- **Orrin Vale fells a Kindling in one blow**, so his knockback shows only on
  heavier units. The numbers are placeholders for the balance thread.
- **Crowds.** Units push each other apart but do not plan around each other, so a
  heavy unit is slowed when it shoulders through a squad at a corner. The balance
  thread should watch for places where that looks wrong.
- **Route maps are kept, not stored.** `packages/sim/src/nav.ts` keeps its route
  maps outside the state and rebuilds them when an island's `navRevision` changes.
  Anything new that changes what blocks the way must call `touchRoutes`.
