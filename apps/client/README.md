# The game client

Everything a player sees and touches: the 3D view, the camera, the controls and the
interface. The simulation in `packages/sim` decides what happens. The client shows it
and turns the player's hands into commands.

## How it is put together

| Folder or file               | What it is for                                                          |
| ---------------------------- | ----------------------------------------------------------------------- |
| `src/main.tsx`               | Starts everything. Short on purpose                                     |
| `src/game/game.ts`           | The centre: owns the match, the camera, the controls and the interface  |
| `src/game/session.ts`        | One match running in this browser, at 20 ticks a second                 |
| `src/game/live-session.ts`   | One match the match server runs: its ticks, and nothing ahead of them   |
| `src/game/match-link.ts`     | The line to the match server: a WebSocket                               |
| `src/game/lobby.ts`          | Making a match or joining one by its code, the seats, and starting      |
| `src/game/online.ts`         | Where the match server is, the name, and the seat kept for coming back  |
| `src/game/rivals.ts`         | The computer's Wardens: a bot at every other seat, at the level picked  |
| `src/game/loopback.ts`       | A match server in miniature, in the page, for tests of the live path    |
| `src/game/loopback-lobby.ts` | The server's lobby in miniature, for tests of the "Play online" window  |
| `src/game/stage.ts`          | Everything the client asks of the renderer, in one place                |
| `src/game/camera-rig.ts`     | Where the camera is and how it glides. Plain arithmetic                 |
| `src/game/input/`            | Keys that can be rebound, the pointer, panning at the screen edges      |
| `src/game/tools/`            | The raid controls and the build controls                                |
| `src/game/overlay.ts`        | The marks the controls draw on the world: rings, arrows, ghosts         |
| `src/game/scenarios.ts`      | The matches a player can start alone: Proving ground, builder, skirmish |
| `src/game/news.ts`           | How the log names the other Wardens and tells of their raids            |
| `src/game/work-labels.ts`    | The labels over buildings at work, and over traps that have gone off    |
| `src/game/blueprint.ts`      | Saved stronghold layouts                                                |
| `src/game/settings.ts`       | The player's settings, kept in the browser                              |
| `src/account/`               | The Warden's account, kept in the browser and in the cloud              |
| `src/ui/`                    | The interface, in Preact. It draws a model and calls actions            |
| `src/ui/economy.ts`          | What the interface shows of the economy: prices, work, army, skyship    |
| `src/ui/sky-chart.ts`        | The sky chart: every rival, and what a raid there would find            |
| `src/ui/guide.ts`            | The guide: its steps, each ticked off by what the match shows           |
| `src/ui/names.ts`            | The Wardens' names in a match with other people, for every panel        |
| `src/ui/home-paragon.ts`     | The player's own Paragon in the stronghold panel                        |
| `src/ui/powers.ts`           | A Paragon's powers as cards, for the raid deck and the defense          |
| `src/ui/portraits.ts`        | The pictures of the troops on their cards. The files are beside it      |
| `src/ui/signs.ts`            | The sign of what a troop does, worked out from its rules                |
| `src/ui/weapons.ts`          | What a defense's weapon does, in one line of words                      |
| `src/portraits/`             | The portrait studio: a workshop page that draws those pictures          |
| `src/ui/match-over.ts`       | The end of a match: the scoreboard and the awards                       |
| `src/ui/replay.ts`           | The best raid of a match, and what its replay shows                     |
| `src/ui/services.ts`         | The Forge, the Research Spire, the Garrison Hall and re-arming traps    |
| `src/audio/`                 | The sound and the music. See "Sound and music" below                    |
| `src/style.css`              | The interface's look                                                    |
| `src/render/`                | The renderer. It belongs to the renderer's own work                     |
| `e2e/`                       | Browser tests                                                           |

Three rules keep the parts apart:

1. **The interface never touches the simulation.** `game.ts` builds one plain
   `UiModel` (`src/ui/model.ts`) and hands it to Preact. The interface calls
   `UiActions` (`src/ui/actions.ts`) and nothing else.
2. **The controls never see pixels.** A tool in `src/game/tools/` is told what the
   pointer touches on the ground, in tiles. It asks the simulation whether a command
   would be accepted (`session.check`) before it sends it, so what the player is shown
   and what the game allows are always the same thing. This is also why the controls
   are tested with the real simulation and no browser.
3. **The client reaches the renderer only through the stage.** `createStage` in
   `src/game/stage.ts` is the whole list of what the client needs: a camera to place,
   the island to show, the state and events to draw, and the spot on the ground under
   the pointer.

## The skirmish

"Play a skirmish" on the menu is a whole match with the economy, played alone: a duel
on the simulation's quick clock (`createSkirmishSetup`). The player has seat 0 and
starts with a Starheart and the three buildings every Warden has from the start: a
Muster Field, which gives the army its room, a Sky Dock, which raids are launched
from, and a Paragon Sanctum, where a Paragon lives. Seat 1 is the rival.

**The rivals.** The main menu has a row, "Rivals", for how well the computer's
Wardens play in the three matches above it. It is a setting (`rivals`), so it is kept.

- **Novice** (a first visit starts here), **Veteran** and **Master** seat a Warden bot
  of `@shattersky/balance` (`createWardenBot`) at every computer seat. A bot plays the
  whole match as a person does: it builds, ascends, trains, raids whom it chooses and
  defends. Each starts as the player starts, with the same four buildings and the same
  stores, so the match is an even one. `withRivals` in `src/game/rivals.ts` turns a
  scenario into that match, and the session asks every bot once a tick what its seat
  does (`SessionOptions.bots`). What a bot did goes into the match's record like any
  command, so the replay of the best raid plays it back with no bot at the table. In a
  team match the partner is a bot as well.
- **Practice** is the rival that follows a script, as before. In the duel its moves
  come from the simulation's own script (`createSkirmishScript`): it has a stronghold
  from the start, trains a squad and raids once, with its Paragon. The browser tests
  count on what that rival does and when, so `e2e/helpers.ts` starts every test page
  at this level. `e2e/rivals.spec.ts` picks another.

A match on the match server seats no bot here: there the server plays the open seats.

Both Wardens have a Paragon, and it is the same hero. So:

- The skyship can go with the Paragon alone. On the raid the deck is the Proving
  ground's: the Paragon's card lands it, a right click orders it, and its powers are on
  its card. When no squad is left to land, the hint under the island points at the
  Paragon (`raidHint` in `src/ui/model.ts`).
- The log says whose Paragon it tells of whenever it is not the player's own: "The
  rival's Orrin Vale landed on your stronghold." (`paragonName` in `src/game/news.ts`).
- The stronghold panel has a line for the player's Paragon: at home, away on the raid,
  healing, defending, or fallen with the time until it is back. A fallen Paragon's
  wait stands still while no Paragon Sanctum stands and works, and the line then says
  so in place of a clock (`src/ui/home-paragon.ts`).

Everything the player is shown about the economy is worked out in `src/ui/economy.ts`
from the readable state, and whether a button is lit is always the simulation's answer
to `session.check`: a card is dim because `placeStructure` would be refused, Ascend is
dim because `upgradeStructure` would be, and the sentence under it is that refusal in
words (`REJECTIONS` in `src/game/tools/tool.ts`). Nothing in the client keeps count of
Skystone, Wisps or build times by itself.

### The free-for-all

"Play a free-for-all" is the same match among four Wardens, each for themselves
(`freeForAllScenario` in `src/game/scenarios.ts`, which can also seat three). It has the
scenario kind `skirmish`, so everything a match has works in it as it is.

- The rivals have the skirmish rival's stronghold, the second and third as its mirror
  image. Until the bots can play a whole match they follow a written plan: three rounds,
  in each of which a rival trains a few squads and raids a stronghold no other rival
  picked that round (`rivalTarget`), the player's among them. A move the simulation
  refuses is simply not made.
- The log names the Wardens by seat when there are more than two, and tells of a raid
  between two others when it sets out and when it ends (`src/game/news.ts`). What happens
  blow by blow on a third island is left out.
- The sky chart's cards are small when it has more than one, so that three of them leave
  the stronghold panel room for the army.

### The team match

"Play a team match" is the same match two against two (`teamScenario` in
`src/game/scenarios.ts`): the player in seat 0 with a partner in seat 1, against seats 2
and 3. It has the scenario kind `skirmish` too, and the simulation's mode `teams`.

- The partner and the rivals follow a written plan, as in the free-for-all
  (`teamTarget`). The partner raids one rival and then the other, so that the player can
  join a raid of their own team. The rivals take a stronghold each in the first two
  rounds, the player's and the partner's by turns, and fly together in the last.
- **Renown is the team's.** The top bar has one number for each side, with both
  partners' emblems beside it (`renownRow` in `src/ui/model.ts`), and the scoreboard gives
  the two partners one place and one Renown between them (`teamRenown` and `teamRows`
  in `src/ui/match-over.ts`). What each Warden did is still told row by row.
- **The sky chart** lists the partner first, on a card with nothing to press: at home,
  raiding, or under raid and by whom (`PartnerModel` in `src/ui/sky-chart.ts`). While a
  partner is over a rival, that rival's button reads "Join the raid" (`joins` on the
  launch, in `src/ui/economy.ts`). The simulation takes the same `startRaid` and adds
  the player to the raid that is under way.
- **A shared raid** says so under its loot, and its Retreat button is dim: the
  simulation refuses a retreat while two fly the raid, so it ends for both together
  (`partners` on the raid's model).
- **The log** names the partner as "your partner" and tells of a raid that was joined.
  The simulation sends no event for a second skyship, so `Game` watches the raids' crews
  each tick (`#noteJoins` in `src/game/game.ts`) and `src/game/news.ts` puts it in words.

- **Names.** Wherever a Warden is named, the one on the player's own team is "your
  partner": in the log, on the scoreboard, in the awards and in the line about the best
  raid (`partner` on a `SeatName` in `src/ui/replay.ts`).
- The test ids: `menu-team`, `partner-1` and `partner-doing-1` on the sky chart,
  `renown-0` and `renown-2` for the two sides in the top bar, `raid-together` on a
  shared raid, and `standing-renown-0` for a team's Renown on the scoreboard.
  `e2e/team.spec.ts` plays one match through.

**Helping a partner to defend.** While a rival raids a partner, from the scouting on,
the partner's card has the button "Help defend it" (`aid-1`), and the log offers it
when the raid sets out. It opens a screen of its own, `aid` in `Screen`: the partner's
stronghold, with the player's own three Warden powers. The simulation takes a Warden
power on the player's own stronghold or a partner's, pays for it from the player's own
Aether and rests it on the player's own time.

- `AidTool` (`src/game/tools/aid-tool.ts`) is the tool on that screen. It only aims a
  power, as the build tool does at home, and the two share the aim (`wardenAim` and
  `wardable` in `src/game/tools/warden.ts`). Nothing can be built, moved or picked
  there.
- `aidOf` in `src/ui/defense.ts` works the screen out: how the raid there is going, who
  flies it, and the same three cards as at home (`wardenCards`). It is null unless the
  island on screen is a partner's and is raided. `src/ui/AidHud.tsx` draws it.
- The way home is the button `aid-home` or the `swapView` key. The view also goes home
  by itself when the raid there ends, and the call home still shows if the player's own
  stronghold is raided meanwhile.
- The log says whose stronghold a power was used on (`wardenUsedLine` in
  `src/game/news.ts`), and that a squad landed on the partner's stronghold.
- The test ids: `aid-1` on the partner's card, and `aid`, `aid-clock`, `aid-raiders`
  and `aid-home` on the screen. The second test in `e2e/team.spec.ts` uses Ward on the
  partner's Starheart and comes home both ways.

**Sending squads to a partner.** The partner's card has a line for their Garrison Hall
and one for their siege unit at home, each only while the partner has one. Under it is a
small button for each kind of squad the player has ready, with its picture and how many
there are. A click sends one: `garrisonSquad` or `loadSquad` with the partner's seat as
`host`. The squad leaves the player's army for good.

- `partnerHallOf` in `src/ui/services.ts` works the hall out: its room, how many of the
  squads inside are the player's, and the cards. `siegeOf` in `src/ui/economy.ts` takes
  the partner as `host` for the siege unit. Both are on `PartnerModel` (`hall` and
  `siege`), and `src/ui/SkyChart.tsx` draws them. Neither is ever built for a rival.
- The simulation takes nothing into a hall whose stronghold is under raid, and nothing
  aboard while that Warden's skyship is out. The cards say so.
- The log tells of a squad that went into a partner's hall or the player's own
  (`squadGarrisonedLine` in `src/game/news.ts`), and that a partner's garrison came out
  to fight, wherever the player is looking (`garrisonSalliedLine`).
- **The partner of the team match starts with a Garrison Hall** (`PARTNER_HALL` in
  `src/game/scenarios.ts`), though a Warden cannot build one before tier III. The partner
  follows a written plan and builds nothing, and this way the player has a hall to send
  squads to. The partner has no siege unit, so that line is only seen in the tests of
  the model.
- The test ids: `partner-hall-1`, `partner-hall-room-1`, `partner-hall-note-1` and
  `send-hall-1-kindling`, and the same with `siege` for the siege unit
  (`partner-siege-aboard-1` for who is aboard). The third test in `e2e/team.spec.ts`
  fills the partner's hall and sees the squads come out.

### The blueprint in a match

A blueprint saved in the builder is followed in a match too. Under the count of
buildings the stronghold panel has "Build next", with the `buildNext` key: it takes the
next step toward the blueprint.

- `nextStep` in `src/game/blueprint.ts` finds it: the first piece not standing where
  the blueprint has it that the simulation would take right now. So in a match it skips
  what the Warden cannot pay for, has no Wisp for or has not unlocked, and keeps
  building what it can. When the simulation would take none, the button is dim and says
  why the first one is refused.
- A piece the Warden has all they may have of, such as the Starheart or the Muster
  Field every Warden starts with, is not built: the one standing somewhere the blueprint
  does not have it is moved there.
- The builder's own "Build next" follows the same step.

### The sky chart

Under the army, the stronghold panel has the sky chart: one card for each rival, with
its Renown and tier, its Aegis shield while it has one, the squads it has ready, and the
loot a raid there would carry home if every store fell. The button on a card sends the
skyship to that rival, or leads to the raid when the skyship is already there.

- `skyChartOf` in `src/ui/sky-chart.ts` works it out, for every Warden of another team,
  so it is ready for matches with more than two seats. `src/ui/SkyChart.tsx` draws it.
- The loot on offer is the share in the game data's rules of what the rival holds now
  (`lootOnOffer`), which is how the simulation fixes it when a raid begins.
- Whether the skyship may go is the simulation's answer to `startRaid` for that seat
  (`buildLaunch` in `src/ui/economy.ts`), and the sentence on the button is its refusal.
- The test ids carry the seat: `rival-1`, `scout-1` and `scout-why-1` for the rival of
  the skirmish.

### The end of the match

When the clock runs out a window says how it went and shows the scoreboard: a row for
each Warden, the leader first, with their Renown and what they did in the match. That
is the raids they flew, the Sigils those raids earned, the buildings they brought down,
the loot they took, and the raids on their own stronghold that earned no Sigil. Under it
is an award for each of those things that one Warden did more of than everyone else.

- `matchOverOf` in `src/ui/match-over.ts` works it out from the raids of the match,
  which are all still in the readable state at its end. The order and the places are
  the simulation's own (`matchStandings`).
- A thing nobody did, or that two Wardens did equally, has no award.
- The awards have plain names for now (`AWARD_NAMES` in `src/ui/Menus.tsx`). Names in
  the game's own voice are a design choice still to be made.

### The replay of the best raid

The scoreboard names the best raid of the match and offers to play it again. The
watcher sees the island that was raided from a few seconds before the assault to a few
seconds after the raid's end, and moves the camera as they like. The replay can be
stopped, and played at twice or four times the match's speed. There is nothing to hold:
no drawer, no deck, and no top bar.

- A replay is the match run again. `Session` keeps every command it gave the simulation,
  from every seat, with its tick (`record`). The same setup with that record as its
  `rivals` comes out the same on every machine, which is what the simulation promises.
- `watchBestRaid` in `src/game/game.ts` sets the finished match aside, runs such a
  session unseen up to the raid, and shows it on the screen `replay`. `leaveReplay` puts
  the finished match back, and with it the scoreboard.
- While a replay plays it takes no command (`#send` refuses), the keys only move the
  view, and the log tells only what happens on the island it shows.
- The best raid is the one with the most Sigils, then the most buildings brought down,
  then the most loot, then the earliest (`bestRaidOf` in `src/ui/replay.ts`).
  `src/ui/ReplayHud.tsx` draws the panel.
- A replay of a whole match, from any raid or from the start, needs nothing more from
  the simulation: the record is all there is to keep.

### Buildings with a panel of their own, and traps

A building that does a job for its Warden shows its panel when it is clicked, under its
own buttons: the Invocation Forge prepares Invocations, the Research Spire raises a unit
type or an Invocation a level, and the Garrison Hall takes ready squads inside to
defend. `src/ui/services.ts` works the panels out and `src/ui/Services.tsx` draws them.
The same rule holds as for the economy: a card is lit when `session.check` says the
command would be taken, and otherwise says why.

- The Research Spire's cards are built from whatever levels the game data has. Every
  troop has five, one for each tier. An Invocation has only level 1 for now, so its
  card says "Highest level". When nothing on the panel can go higher, the panel says
  that more levels are on their way. Nothing in the client needs changing when levels
  are added: `services.test.ts` proves it with game data of its own.
- Only the player's own Garrison Hall is ever read. A scout cannot see inside a rival's
  hall, so nothing in `src/ui/` or `src/game/` may read another seat's `garrison`, and
  a test in `services.test.ts` checks that the raid screen does not.
- A trap that has gone off is `destroyed` with no rebuild clock. The stronghold panel
  counts them and offers "Re-arm" for what `rearmTraps` would cost, and each has a
  "Gone off" label over it (`src/game/work-labels.ts`).
- A piece whose front matters has an arrow at its front, in hand and when selected: a
  Launch Plate throws the way it faces, a Garrison Hall's squads come out of its door,
  and a Gale Horn blows the way it was built to face. `frontMeaningOf` in
  `src/game/tools/build-tool.ts` says which pieces those are, and `FrontMark` in
  `src/game/overlay.ts` is the arrow. The turn key turns the piece in hand, and also a
  building that is selected.
- A weapon that never turns, such as the Gale Horn's wind, also shows all the ground it
  reaches as a wedge, in hand and when selected (`ConeMark` in `src/game/overlay.ts`).
  `fixedReachOf` in `src/game/ground.ts` works the wedge out as the simulation does:
  from the middle of the structure, with the weapon's range counted from the side it
  faces. A weapon that turns to its target has no wedge.
- A weapon that turns to its target shows how far it reaches as a line around its
  structure, in hand and when selected (`ReachMark` in `src/game/overlay.ts`). The
  simulation counts a range from the structure's edge, so the line is the footprint
  grown by the range, with round corners, and `reachOf` in `src/game/ground.ts` works
  it out. A weapon with a blind spot, such as the Cometcaster's, has a second, fainter
  line where the blind spot ends.
- What a defense's weapon does is said in one line, such as "Reach 6 tiles · ground
  only · 18 damage every 0.6s": on its card when the pointer rests there, and in the
  panel when it is selected. `weaponLine` in `src/ui/weapons.ts` writes the line from
  the game data, so a new defense or a change to the numbers needs nothing here.

The stronghold panel has the right edge of the screen to itself and the build drawer
keeps clear of it (`--plan-width` in `src/style.css`), so a long panel and the drawer
never cover each other.

### The army list

The stronghold panel lists the troops under "Army" (`Army` in `src/ui/BuildHud.tsx`).

- A troop the Warden can train at this tier has a whole card, one to a row: its
  picture, its name, its price and how many squads stand ready. So has any troop with
  a squad standing ready, whatever its tier (`inReach` in `src/ui/economy.ts`).
- Under the cards come the lines of what is going on: why nothing can be trained, the
  Paragon, the squad in training, the squads healing, the siege unit.
- Last come the troops of later tiers, small: a row for each tier with a picture for
  each troop (`laterTiers`, shown under "Later tiers"). The name, what the troop does
  and its price are under the pointer. A whole card for each of them pushed the
  training and the healing off the panel, which scrolls.
- When the Warden reaches a tier, its troops move up among the whole cards and its row
  goes. At tier V the block is gone.

A troop keeps the test id `train-<unit>` in both places, and a tier's row is
`later-tier-<tier>`.

### The siege unit and its squad

A siege unit, such as the Siege Tortoise, is trained at the War Hall like any squad,
but it takes the siege slot and none of the army's capacity, and it has no building of
its own. So its panel is part of the army's, in the stronghold panel
(`siegeOf` in `src/ui/economy.ts`, `Siege` in `src/ui/BuildHud.tsx`):

- The panel appears once a siege unit that carries stands ready at home. It says what
  is aboard, and offers every kind of squad that stands ready and fits. "Send" is
  `loadSquad` with the player's own seat as the host. One squad goes to a siege unit,
  so once it is aboard no other is offered.
- A squad whose siege unit did not come home stays aboard for the next one, and the
  panel says that it waits.
- On a raid, the siege unit's card on the deck says who rides in it ("With Kindling"):
  the first squad aboard that fits, which is the one the simulation takes along.
- The log tells of a squad that went aboard, and of the squad that came out where the
  siege unit died (`squadLoadedLine` and `squadReleasedLine` in `src/game/news.ts`).
- Only the player's own `carried` is ever read. A rival must not be shown what rides in
  a siege unit, and the log says nothing of a squad that neither came from the player
  nor went aboard the player's own siege unit.
- A partner's siege unit waits for matches with teams, like a partner's Garrison Hall.

The Siege Tortoise needs Ascension tier V, which a browser test of a skirmish does not
reach. So its panel is tested against the simulation, in `src/ui/economy.test.ts`.

### Troops that only mend

A troop with no attack, such as the Mendwing, heals its own side and harms nobody.
`fights` in `src/game/tools/raid-tool.ts` tells the two kinds apart as the simulation
does, by whether the unit has an attack.

- The only order it takes is to go to a spot. A drag from its landing spot gives it
  that spot and lights no building, even when the drag ends on one.
- Its card on the raid deck says in its tooltip that it fights nothing, and the hint
  while it is in hand speaks of a spot (`LAND_A_MENDER` in `src/ui/model.ts`).
- The simulation ends a raid as soon as nobody who fights is left on the island, on the
  way down or still to land. So the Raid button stays dim while every ready squad only
  mends and no Paragon can come along (`NO_FIGHTER_TO_RAID` and `NO_FIGHTER_YET` in
  `src/ui/economy.ts`). Joining a raid a partner flies is left open: there a healer has
  the partner's troops to tend.

### The drawer's tabs

The drawer shows one tab of pieces at a time: Defenses, Later defenses, Walls and
traps, Economy, Army. `DRAWER_TABS` in `src/game/tools/build-tool.ts` says which
categories of the game data are under which tab. A new category must be put under a
tab there, and a test fails until it is.

The defenses have two tabs, because they are too many for one row and for the nine
number keys: "Defenses" holds the ones that unlock at tiers I to III, and "Later
defenses" the ones of tiers IV and V (`tiers` on a tab). A new defense goes under its
tier's tab by itself. A test fails when a tab holds more than nine cards.

- The number keys count along the open tab, so every piece has a key. `[` and `]`
  step through the tabs (`prevDrawerTab` and `nextDrawerTab` in the bindings).
- The game keeps the open tab while the player is away on a raid. A skirmish opens at
  Economy, because a Quarry is the first thing to build, and the builder at Defenses.
- The drawer has one width for every tab and its tabs run along its bottom edge, so
  a tab never moves under the pointer. A tab too long for one row is broken into rows
  of about the same length (`text-wrap: balance` on `.drawer .group`).
- A browser test that picks a piece opens its tab first, with `openTab` from
  `e2e/helpers.ts`.

### Defending the stronghold

While the player's own island is raided, from the rival's scouting to the raid's end,
the simulation refuses every build command. The build screen then shows the defense in
the drawer's place: how the raid is going, the three Warden powers as cards (Mend,
Ward and Thunderclap, on `wardenPower1` to `3` in the bindings), and the player's
Paragon with its own powers.

- `src/game/tools/warden.ts` is the plain part: which raid is on (`raidOn`), the
  `useWardenPower` command, and the sentence for a refusal. `src/ui/defense.ts` works
  the cards out, and `Defend` in `src/ui/BuildHud.tsx` draws them.
- The build tool aims a power, because it already owns the pointer on this screen. A
  power is taken in hand, then used where the button comes up: on one of the player's
  buildings for Mend and Ward, on a spot for Thunderclap. A click that misses leaves the
  power in hand. The overlay marks the building under the pointer, or draws the circle.
- A card is lit when `session.check` would take the power at a spot that is surely
  good (`wardenProbe`), so only the price and the cooldown can dim it. What a power
  does is said with the numbers of the game data (`wardenDoes`).
- The game empties the build tool's hand when a raid on the stronghold begins and when
  it ends (`putAway`), and the number keys pick no piece while it lasts.
- The simulation would take a Warden power at any time. The client offers them only
  during a raid, as the design does.

- The call home is the marker at the edge of the screen while the player looks at
  another island and their own is raided (`homeCallOf` in `src/ui/defense.ts`,
  `src/ui/HomeCall.tsx`). A click on it, or the `jumpToAlert` key, goes home, and the
  view flies to where the raiders last did something there. The horn that goes with it
  in the design belongs to the sound thread.

- The Paragon that stands guard at home is steered as on a raid, while a raid on the
  stronghold lasts. `src/game/tools/paragon.ts` holds what the raid tool and the build
  tool share: the order a right click gives (`paragonOrderAt`), the command that uses
  a power where it is aimed (`paragonPowerCommand`) and the rings that show its reach
  and where it will strike (`powerRings`). The build tool keeps the power in hand
  (`pickHeroPower`, `heroPower`), on the same keys as on a raid, and holds one power at
  a time: the Paragon's and the Warden's give way to each other. At peace the keys
  sleep and a right click orders nobody, though the simulation would take both.
- The drawer shows the Paragon under the Warden powers (`Defender` in
  `src/ui/BuildHud.tsx`): its health, or where it is when it is away or fallen, and its
  three power cards, built by the same `paragonPowerCards` (`src/ui/powers.ts`) as the
  raid deck's. No card is lit while the Paragon is not on the island.

Using a power on a partner's island is told under "The team match".

## The guide

Every match has a guide in its corner, above the log, while the setting `guide` is on
(it is at first). It says one step at a time, with how to take it in a sentence or two:
build a Quarry, an Aether Well and a War Hall, train two squads, build a defense, send
the skyship on a raid, bring down a building there, and raise the Starheart to tier II.

- The steps are in `src/ui/guide.ts`. Each has a `done` that reads only the readable
  state, so nothing on the guide is clicked: placing the Quarry ticks the Quarry off.
  A step taken out of turn is ticked all the same, and the guide stays at the first
  step still to do. It works the same in a match on the match server.
- "Hide the guide" turns the setting off, and the switch in Settings turns it on again.
  The log says so. Austin asked on 2026-11-28 for the guide in every match, not only
  the first, with that switch.
- The browser tests start with the guide put away, beside the scripted rivals in
  `e2e/helpers.ts`, since its panel sits over a corner of the island. `e2e/guide.spec.ts`
  switches it on.

## A live match

A match with other people in it runs on the match server, and the client follows it.
The controls and the interface never know the difference: they talk to a
`MatchSession` (`src/game/session.ts`), which is either the `Session` of a match on
this machine or a `LiveSession` (`src/game/live-session.ts`).

- **The server is the clock.** A `LiveSession` builds the simulation from the server's
  `welcome` (its setup, or its snapshot for a match that is under way) and then runs
  exactly one tick for each `tick` message, in order, with that message's commands.
  It never runs a tick the server has not sent. The player's clicks go to the server
  as `command` messages and take effect when they come back in a tick.
- **It keeps pace.** A tick or two waiting is a network's unevenness and is run at the
  match's own speed. More than that is a session that fell behind, after a hidden tab
  or a slow frame, and it runs what it missed at once, a hundred ticks a call at most.
- **It checks itself.** A tick that carries the server's checksum is answered with
  this session's own. If the two had drifted, the server sends `desync` with a
  snapshot, the session carries on from it, and the log says so.
- **It cannot be held.** The pause menu opens over a match that plays on.
- **The line** is a `MatchLink`: `send`, `onMessage`, `onClose` and `close`.
  `webSocketLink(url)` in `src/game/match-link.ts` makes one from a WebSocket, with one
  message of `packages/protocol/src/net.ts` in each frame as JSON text.
  What is said on it first is the lobby's business: see "Playing online" below.
- **Starting one** is a single call: `game.playLive(link, welcome, early, lobby)`. The
  lobby makes it when the server's `welcome` comes. The match
  then plays as a skirmish does, from the seat the server gave. `liveScenario` in
  `src/game/scenarios.ts` is its scenario, with `live: true`, so "Play again" leads to
  the menu and not to a match on this machine.
- **The replay of the best raid** runs the match again from its first tick, so only a
  player who was there from the start (`LiveSession.fromStart`) can watch it.

`createLoopback` in `src/game/loopback.ts` is a match server in miniature that runs in
the page: it confirms each command on its next tick and sends every seat the same
ticks. The unit tests use it, and `?live=loopback` plays the skirmish through it, so
the whole live path can be tried and tested with no server. `e2e/live.spec.ts` does
that from the second seat, which also proves that nothing leans on the player having
the first.

## Playing online

"Play online" on the main menu opens a window (`src/ui/Online.tsx`) that asks for a
name and then makes a match or joins one by its code. The messages are the multiplayer
thread's, in `packages/protocol/src/net.ts`. The client's side of them is in three
files, each of which can be tested with no browser and no server.

- **`Lobby`** (`src/game/lobby.ts`) speaks to the server on one line: `createMatch`,
  `joinMatch` or `hello` first, then `takeSeat` and `startMatch`. The server answers
  with `seated`, which gives the seat and a token, and sends `lobby` whenever the seats
  change. When `welcome` comes the lobby hands the line to the game, with whatever the
  server sent in between. `welcome.player` is the last word on the seat: the server may
  renumber the seats when a match starts with some still open.
- **`Online`** (`src/game/online.ts`) keeps what goes on around it: the server's
  address, the name (in the browser's storage, for the next visit), the code being
  typed, and the code and token of the seat (in the tab's storage, as long as the tab
  lives). It builds the window's model with `onlineOf` in `src/ui/online.ts`.
- **A refusal** from the server is a short word. `src/game/reasons.ts` has the sentence
  for each, in a list that is exhaustive on purpose: a new `NetErrorReason` fails the
  type check until it has its sentence.

**Where the server is.** `?server=wss://…` in the address bar, or else the address the
game was built with: `VITE_MATCH_SERVER` at build time, or else `MATCH_SERVER` in
`src/game/online.ts`, which is the published game's own server. Each holds the whole
address with its path. With an address that is none, such as `?server=off`, the window
says that there is no match server to call, and offers the lobby with a stand-in. A
line gets 15 seconds to open, since the server sleeps when nobody plays and takes a
few seconds to wake. The link the lobby shows for a friend is the page's own address
with `?join=CODE`, which opens the window with the code filled in.

**Leaving and coming back.** Leaving the lobby, or walking out of a running match to
the menu, sends `leave`: the seat is given up for good and forgotten. A line that
drops is another matter. In a running match the game says so in the log and tries by
itself to come back, with `hello` on a new line, after 1, 2, 4, 8 and 15 seconds. The
server answers with a snapshot and the match carries on from it. If that fails the
seat is still kept, and the window offers "Go back to match" for as long as the tab
lives, after a reload too. The seat is forgotten when the server says the match is
gone (`noSuchMatch`, `badToken`, `matchOver`).

**Names.** The other Wardens go by the names they gave in the lobby: in the log, which
also says when one of them loses the line or comes back, on the sky chart, in the
top bar, on the scoreboard and in the replay. Two Wardens who gave the same name, or
none, are told apart by their seats: "Warden 1" and "Warden 2" (`distinctNames` in
`src/ui/names.ts`). The game puts the names in `UiModel.names`, `App` hands them to
every panel through the `Names` context, and a panel names a seat with `seatName`.
Against the computer there are no names, and a Warden is "Warden 2".

`createLoopbackLobby` in `src/game/loopback-lobby.ts` is the server's lobby in
miniature, in the page. A Warden called Brindle takes one seat of a match the player
makes, and has made every match the player joins. As on the real server, the seats
still open at the start go to the server's own players ("Rival 3"), who here only
keep their seats. `?server=loopback` uses it, and `e2e/online.spec.ts`
plays the window through it. It has no match to come back to, so a seat with it is
never written down.

## The pictures on the cards

Every card for a troop shows the troop itself: on the raid deck, in the army list, at
the Garrison Hall and beside the siege unit. The Paragon's cards show the Paragon. Every
card in the build drawer shows its building, defense, trap or wall, as it is first built
(Austin asked for these on 28 November 2026).

- **The picture** is a small file in `src/ui/portraits/`, named by the id in the game
  data (`kindling.webp`). A building's is in `src/ui/buildings/` (`quarry.webp`): its
  model is our own work, where a troop's body shape is machine generated, so the two
  folders have a licence row each. The folder is the list: `portraitOf` in `src/ui/portraits.ts`
  finds whatever is there, and a troop with no file shows its sign alone.
- **The sign** over the picture's corner says what the troop does: a swarm, a shot, a
  wall breaker, a flyer and so on. `signOf` in `src/ui/signs.ts` works it out from the
  troop's own rules in the game data, so a new troop needs no entry anywhere. The help
  window lists every sign with its meaning.
- **The key** that picks a card sits on the picture's other corner.

`pnpm portraits` draws the pictures again, from the models in `public/models/`. Run it
when the art pipeline adds or changes a troop or a building, and commit the files it
writes. A unit test fails when a troop, Paragon or building that has a model has no
picture. It opens
the portrait studio (`portraits.html`, `src/portraits/studio.ts`) in a browser out of
sight. The studio is a workshop page, not part of the published game. Open
`http://localhost:5173/portraits.html` while `pnpm dev` runs to see every picture on
one sheet, and add `?poses` to see each model in several stances. The stance each one
is drawn in is in `POSES` in the studio: mostly the moment of its own attack that
shows best what it does. The light is plain studio light, not the renderer's, so that
a picture reads at the size of a button, and cloth is in the first seat's colour. A
building is seen from higher up than a troop, as on the island, and a trap from higher
still; a wall is drawn as a straight run of it.

## Sound and music

Everything the player hears is in `src/audio/`. Every sound effect and every note is
made in the browser, from recipes and a score that are our own. The only sound files
the game ships are its voice lines, in `public/audio/voice/`. The game reaches the sound through one small door, `GameSounds` in
`src/audio/index.ts`: it says what happened (`onEvent`), what is on screen (`frame`)
and how loud the player wants it (`setLevels`).

| File             | What it is for                                                                |
| ---------------- | ----------------------------------------------------------------------------- |
| `index.ts`       | The door. Works out where a sound is heard from, and which mood the music has |
| `cues.ts`        | Which sound goes with which event. Start here to give something a voice       |
| `sounds.ts`      | Every sound effect, as a recipe                                               |
| `dsp.ts`         | The maths the recipes are made of: tones, noise, filters, envelopes           |
| `engine.ts`      | The browser's audio: volume, mute, the limit on how many sounds play at once  |
| `score.ts`       | The music, written out as notes: one theme, bright at home, dark under a raid |
| `instruments.ts` | The instruments the music is played on, each built as a few notes             |
| `music.ts`       | Plays the score in time and follows the mood                                  |
| `ambience.ts`    | The wind over the island, and the birds that sing while it is at peace        |
| `lines.ts`       | Every line the game speaks, and who speaks it                                 |
| `speech.ts`      | Who says what, and when. Start here to give a Paragon its lines               |
| `voice.ts`       | Speaks the lines one at a time, and hands the game their words to show        |
| `builder.ts`     | Builds sounds on a thread of their own (`builder.worker.ts`), off the page    |

What to know before changing anything:

- **A browser plays no sound before the player's first click or key.** Until then, and
  where there is no audio at all, every call into `src/audio/` does nothing and returns.
  Nothing there may throw, log an error or hold up a frame. The browser tests start the
  game without a click and count the page's errors.
- **Sounds with a place and signals without one.** A hit, a shot or a collapse is heard
  only on the island on screen, from where it happened: to one side if it is to one
  side, softer if the camera is far. A signal (the horn when your stronghold is scouted,
  the chime of a Sigil, the end of a raid) is heard wherever the player is looking.
- **Each defense has its own voice.** A shot is matched by the `visual` name in the game
  data: `SHOT_SOUNDS`, `IMPACT_SOUNDS`, `CONE_SOUNDS` and `PULSE_SOUNDS` in `cues.ts`,
  and `WINDUP_SOUNDS` for the sound it makes as it gets ready. A name that is not there
  is not an error: it gets a plain sound of its kind, so a new defense can merge first
  and be given its voice after. The same goes for Invocations and powers.
- **To add a sound:** write its recipe in `sounds.ts`, then name it in `cues.ts`.
  `sounds.test.ts` builds every recipe and checks that it is neither silent nor too loud.
  Its `gap` is the shortest time between two starts of it: twenty Glintshots on one tick
  play one bow string, not twenty.
- **The music follows play** (`moodOf` in `index.ts`): the menu, calm at home, tense
  while a scout is over an island the player cares about, the assault, and Starfall.
  A new mood starts the theme from the top within half a second.
- **Each Paragon has a theme** (`PARAGON_THEMES` in `score.ts`), over the same chords as
  the main one. While a Paragon fights on the island on screen (`heroOf` in `index.ts`),
  the horns play its theme in the assault and in Starfall, from the next phrase. A
  Paragon with no theme yet fights to the main one.
- **No frame waits for a sound to be made.** Every sound and instrument note is built by
  a worker, a thread of its own (`builder.ts`), one at a time after the first click.
  Where a browser has no worker, or it fails, they are built on the page as before.
- **The air follows play too** (`airOf` in `index.ts`). The wind is fullest high over a
  calm island and falls back under a battle. Birds sing only while the island is at
  peace. Both are effects, so the Sound effects setting turns them down.
- **The voices.** The announcer tells a player the news of their own match, and a Paragon
  speaks for itself on the island on screen (`linesFor` in `speech.ts`). One voice speaks
  at a time. News that comes while a line is said waits its turn, and is left out if it
  has waited four seconds. While a line is spoken the music steps back and the words are
  on screen (`caption` in the interface's model), unless the player has turned them off.
  A Paragon with no lines says nothing, so a new one can merge first.
- **To change or add a line:** change `lines.ts` and `tools/assets/voice/lines.json`
  together, run `tools/assets/voice/make_voices.py` and commit the files it writes.
  `lines.test.ts` fails if the words, the script and the files disagree. The owner can
  also replace any line's file with his own recording of the same name.
- **Settings.** Volume, Music, Sound effects, Voices, Mute and the words of voice lines
  are in the Settings window and are saved with the other settings (`volume`,
  `musicVolume`, `effectsVolume`, `voiceVolume`, `muted`, `subtitles`). The M key turns
  the sound off and back on, and like every key it can be changed.
- `window.shattersky.sound()` tells a test whether the audio has started and how many
  sounds, notes and lines it has played. `window.shattersky.say('assault')` speaks one
  line by its name.

A voice line that is not ready, or whose file is missing, is simply not said: nothing
throws and nothing is logged.

Nobody can check a sound by reading its recipe. When you change one, listen to it in
the game, and say in the pull request that you could not if you could not.

## The credits

"Credits" on the main menu opens a window that says what the game is made with
(`CreditsPanel` in `src/ui/Menus.tsx`). Two of its sentences are there because a licence
asks for them wherever the public sees the game: that the bodies of the troops and of
the Paragon are machine generated, and that the maker of the tool has no part in the
game. The terms are in `docs/licences.md`, under "Tencent Hunyuan3D-2". A browser test
keeps both sentences in the window. When an asset from a new source goes into the game,
give it a line here as well as its row in the licence log.

## Changing the look of the interface

Every colour, corner, shadow and font is a named value in the first block of
`src/style.css`. Change those to reskin the interface. Sizes are in `rem`, and one
`rem` follows the player's "Interface size" setting. The icons are drawn in code in
`src/ui/Icons.tsx`.

## The address bar

| Address           | What it does                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| no extras         | The main menu, over a raid that plays itself                                                              |
| `?seed=7`         | Skips the menu. The Proving ground raid with that seed plays itself                                       |
| `?auto=0`         | Skips the menu and hands the player the raid                                                              |
| `?webgl`          | Forces the WebGL 2 fallback                                                                               |
| `?live=loopback`  | Plays the skirmish as a live match, against a match server in the page. `&seat=1` takes the second seat   |
| `?server=wss://…` | Where the match server is, with its path, for "Play online". `?server=loopback` is a stand-in in the page |
| `?join=SKYAB`     | Opens "Play online" with that code filled in                                                              |

## For tests and scripts

- Buttons and readouts carry a `data-testid`. The technical readout (`backend`,
  `tick`, `units`, `checksum`, `selfcheck`, `fps`) is always on the page, shown or
  hidden. F3 shows it.
- `window.shattersky` answers four questions (`TestHooks` in `src/game/game.ts`):
  `screenOf(x, z)` gives the window position of a spot on the ground in tiles,
  `drawnAt(x, z)` names the kind of structure the picture shows there (what was
  drawn, which the state cannot tell: a moved building must be drawn where it went),
  `cameraView()` gives where the camera is, and `screen()` names the screen.
  It also takes two orders: `skip(ticks)` runs the match on by so many ticks at once,
  twenty to a second, so a test does not sit through a build time or the truce, and
  `holdClock()` leaves `skip` as the only way time passes (see below).
  `e2e/helpers.ts` wraps them (`skipTicks` and `holdClock` for the last two).
  `device('lost' | 'restored' | 'gone')` acts as if the graphics card did that: the
  stage brings the picture back by itself when the card is lost (`stage.onDevice`),
  and the notice under the top bar says so, or offers a reload when it cannot.
- Settings are saved under `shattersky.settings.v1` and the blueprint under
  `shattersky.blueprint.v1`, in the browser's local storage.
- The controls must not depend on the frame rate. A drag ends where the button comes
  up, and a held key counts for as long as it was held, however few frames were drawn
  meanwhile. To check, import `test` from `e2e/helpers.ts` and run the browser tests
  slowly: `SHATTERSKY_FRAME_MS=400 pnpm test:e2e` draws one frame every 400
  milliseconds while the mouse and keys arrive as fast as ever, which is how a busy
  build server behaves.
- The controls must not trust the time a frame is told either. A browser that has
  fallen behind tells a frame a time that is already old, so a key can seem to go down
  and come up between two frames drawn one after the other. Time a key by its own
  presses and releases, never by the time between two frames.
  `SHATTERSKY_FRAME_LATE_MS=3000 pnpm test:e2e` tells every frame a time three seconds
  old. The build server does this now and then, and that is how it once counted 17 of
  the 400 milliseconds a key was held.
- The match keeps real time however slowly the machine draws: a frame that took two
  seconds is followed by two seconds of ticks, up to five seconds at once. Only what
  is drawn (the camera, the marks on the ground) moves a quarter of a second a frame at
  most. So a test may wait for the match by the clock on the wall. `e2e/clock.spec.ts`
  checks this by handing the page its frames itself, one at a time with a time of its
  choosing, which is also the way to test anything else that depends on frame times
  without depending on the machine's speed.
- A test that counts ticks holds the clock. `holdClock` from `e2e/helpers.ts`
  (`window.shattersky.holdClock()`) stops the wall clock from moving the match: time
  then passes only with `skipTicks`, and a command still gets the one tick that takes
  it, so a click has its answer at once. Call it before the match starts. Without it
  two clocks run side by side, and a busy build server adds seconds of its own between
  two steps of the test: a test once expected a War Hall to be half built four seconds
  after a Quarry was done, and failed whenever the server took longer than that over
  the steps between. Under a held clock, anything that takes time has to be skipped
  through, such as the second a squad takes to come down.
- A command goes into the simulation with the next tick. A test that acts on the
  result of one waits for it first, with `commandsTaken` from `e2e/helpers.ts` or by
  waiting for something on the page to change.
