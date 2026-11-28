# Shattersky

A live base-building and raiding game for 1 to 4 players, set on floating islands
and played in full 3D in a desktop browser. Shattersky is the working title.

A fallen star shattered the world into islands that drift through an endless sky.
You are a Warden. You build a stronghold around your Starheart crystal, and you raid
your rivals while they raid you.

**Play the latest build:** https://modified-code-sai.github.io/Shattersky/

## Where it stands

The game is early. The link above opens the main menu over a raid that plays itself.
The island is still drawn with simple shapes, while the real look is being built, but
the controls and the interface are the real ones.

**Raid the Proving ground.** Land your squads on a sample stronghold.

- Pick a squad card at the bottom, or press its number, then click the sandy ring
  around the island to land it. The squad fights on its own.
- Drag from the landing spot to a building, and the squad goes for that building
  first.
- Hold Shift and drag to land every squad of that kind in a line.
- Your Paragon, Orrin Vale, lands the same way, once in a raid. Right click the ground
  to send him there, or a building to attack it. His three powers are on F, G and R.
  A power that needs a target waits for a click, and the ring around him shows how
  far it reaches.
- Two Invocations are ready on Z and X: pick one, then click where it should fall.
- Right click or Esc puts the card down.

**Build a stronghold.** Pick a piece from the drawer and click the grid to place it.
Walls are painted: press and drag. Click a building to select it, drag it to move it,
and press Delete or the Remove button to take it off the island. Save the layout as
a blueprint, then raid it yourself.

**The camera.** W A S D or the arrow keys slide the view, and so does resting the
pointer on an edge of the window. Q and E turn it. The wheel zooms toward the
pointer. Hold the middle button, or Alt and the left button, and drag to turn and
tilt. Home shows the whole island again.

Every key can be changed under Settings, and "How to play" lists them all.

The real look and the rest of the game come in the milestones described in
[docs/design/build-plan.md](docs/design/build-plan.md).

## Read more

| Document                                 | What it covers                                        |
| ---------------------------------------- | ----------------------------------------------------- |
| [docs/design/](docs/design/README.md)    | The design of the game and the technical plan         |
| [docs/interfaces.md](docs/interfaces.md) | The three interfaces every part of the game agrees on |
| [docs/balance.md](docs/balance.md)       | The bots, and how the game's numbers are tested       |
| [docs/licences.md](docs/licences.md)     | Where every asset comes from                          |
| [docs/testing.md](docs/testing.md)       | How the game is tested, and how to run each check     |
| [docs/release.md](docs/release.md)       | How a release is made, and what 1.0 needs             |
| [CLAUDE.md](CLAUDE.md)                   | The conventions for working in this repository        |

## For developers

You need Node 22 and pnpm 10.

```
pnpm install
pnpm dev        # the client, at http://localhost:5173
pnpm check      # type check, lint, format check and unit tests
pnpm raid       # a raid with no graphics, printed as text
```

| Folder              | Contents                               |
| ------------------- | -------------------------------------- |
| `packages/sim`      | The deterministic simulation           |
| `packages/data`     | Every unit, building and power as data |
| `packages/protocol` | Commands, readable state and events    |
| `apps/client`       | Renderer, interface, audio and input   |
| `apps/server`       | The match server, built later          |
| `tools/assets`      | The asset pipeline                     |
| `tools/balance`     | The headless raid runner and the bots  |
| `tools/quality`     | The soak and the release checks        |

Add `?webgl` to the address to force the WebGL 2 fallback. `?seed=7` skips the menu
and plays the Proving ground raid with that seed by itself, and `?auto=0` skips the
menu and hands you the raid. F3 shows the technical readout: renderer, tick and
checksum.

## Credits and notices

The bodies of the character models (every troop, and Orrin Vale) are machine
generated. They were made with Tencent Hunyuan3D-2 from our own concept images, which
were made with Stable Diffusion XL, then painted, rigged and animated by our own
scripts. Neither Tencent nor Stability AI has any part in this game, and neither
endorses it. Everything else in the game is made by our own scripts or comes from
public domain (CC0) sources. The full list is in [docs/licences.md](docs/licences.md).

The game says the same to its players, in the Credits window on the main menu.
