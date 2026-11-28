# Shattersky

A live base-building and raiding game for 1 to 4 players, set on floating islands
and played in full 3D in a desktop browser. Shattersky is the working title.

A fallen star shattered the world into islands that drift through an endless sky.
You are a Warden. You build a stronghold around your Starheart crystal, and you raid
your rivals while they raid you.

**Play the latest build:** https://modified-code-sai.github.io/Shattersky/

## Where it stands

The game is at its first step, the foundations. The link above shows a placeholder
scene, not the game: one island drawn with simple shapes, where squads land from the
sky and tear down a small stronghold. It is there to prove that the pieces fit
together.

- Pick a squad at the bottom of the screen, then click the sandy ring around the
  island to land it. The squad fights on its own.
- Drag to turn the camera. Scroll to zoom. Press R to start again.
- Leave it alone and the raid plays itself.

The real look, the real controls and the rest of the game come in the milestones
described in [docs/design/build-plan.md](docs/design/build-plan.md).

## Read more

| Document                                 | What it covers                                        |
| ---------------------------------------- | ----------------------------------------------------- |
| [docs/design/](docs/design/README.md)    | The design of the game and the technical plan         |
| [docs/interfaces.md](docs/interfaces.md) | The three interfaces every part of the game agrees on |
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

Add `?webgl` to the address to force the WebGL 2 fallback, and `?seed=7` to choose
the raid's seed.
