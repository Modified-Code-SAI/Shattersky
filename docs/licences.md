# Licence log

Every model, texture, sound, piece of music, font and other asset that goes into
Shattersky is listed here, with where it came from and what its licence allows.
Add the row in the same pull request that adds the asset.

The rules:

- **Everything is our own or free to use.** No paid tools and no paid assets.
- **Nothing from another game or film.** No names, characters, art, music or
  sounds from Clash of Clans or any other existing work.
- **Audio** comes only from sources whose licence allows use in a released game,
  or is recorded by Austin.
- **Generated art** is logged like anything else: name the tool and its licence.
  The licence of Hunyuan 3D must be read, and its terms met, before any public
  release.
- **When in doubt, leave it out** and ask.

## Assets

| Asset                                                                                                                             | Files                                   | Made with or taken from                                                                                                                        | Author         | Licence                             | Link | Added            |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------- | ---- | ---------------- |
| Structures and walls: Starheart, War Hall, Stone Vault, Quarry, Watchspire, Bolt Turret, wall post, wall arm, straight wall, gate | `apps/client/public/models/structures/` | Built from nothing by our own Blender scripts in `tools/assets/blender/`. Colour is painted per vertex. No textures and no third-party meshes. | The art thread | Original work, owned by the project | None | 27 November 2026 |
| Highmeadow island, trees, bushes, rocks, clouds, islets, grass, flower, waterfall                                                 | `apps/client/public/models/terrain/`    | Our own Blender scripts (`sky_island.py`).                                                                                                     | The art thread | Original work, owned by the project | None | 27 November 2026 |

Tools used to make them, which place no obligation on what they produce: Blender
(GPL, the program only), glTF-Transform (MIT) and ComfyUI (GPL-3.0, the program only).

## Code we depend on

The game's code libraries are listed in each `package.json`, and their licences
come with them in `node_modules`. The ones that ship to players are:

| Library  | Used for             | Licence |
| -------- | -------------------- | ------- |
| three.js | Drawing the 3D world | MIT     |
| Preact   | The interface        | MIT     |
