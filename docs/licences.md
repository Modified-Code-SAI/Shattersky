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

CC0 means the author has given the work to the public domain: it may be used in
a released game, changed, and shipped without credit. We credit the authors here
anyway.

| Asset                 | Files                                              | Made with or taken from                                                           | Author                          | Licence | Link                                 | Added      |
| --------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------- | ------- | ------------------------------------ | ---------- |
| Ground texture: grass | `apps/client/public/textures/terrain/grass_*.webp` | ambientCG "Grass 004", resized and repacked by `tools/assets/terrain_textures.py` | Lennart Demes (ambientCG)       | CC0 1.0 | https://ambientcg.com/a/Grass004     | 2026-11-28 |
| Ground texture: soil  | `apps/client/public/textures/terrain/soil_*.webp`  | Poly Haven "Dirt", resized and repacked by the same script                        | Charlotte Baglioni              | CC0 1.0 | https://polyhaven.com/a/dirt         | 2026-11-28 |
| Ground texture: sand  | `apps/client/public/textures/terrain/sand_*.webp`  | Poly Haven "Sand 01", resized and repacked by the same script                     | Rob Tuytel                      | CC0 1.0 | https://polyhaven.com/a/sand_01      | 2026-11-28 |
| Ground texture: rock  | `apps/client/public/textures/terrain/rock_*.webp`  | Poly Haven "Rock Face 03", resized and repacked by the same script                | Dario Barresi and Rico Cilliers | CC0 1.0 | https://polyhaven.com/a/rock_face_03 | 2026-11-28 |

## Code we depend on

The game's code libraries are listed in each `package.json`, and their licences
come with them in `node_modules`. The ones that ship to players are:

| Library  | Used for             | Licence |
| -------- | -------------------- | ------- |
| three.js | Drawing the 3D world | MIT     |
| Preact   | The interface        | MIT     |
