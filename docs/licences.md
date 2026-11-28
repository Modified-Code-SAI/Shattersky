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

| Asset                   | Files                                                      | Made with or taken from                                              | Author                            | Licence | Link                                           | Added      |
| ----------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------- | ------- | ---------------------------------------------- | ---------- |
| Ground grain: grass     | `apps/client/public/textures/terrain/grass_colour.webp`    | ambientCG "Grass 004", resized by `tools/assets/surface_textures.py` | Lennart Demes (ambientCG)         | CC0 1.0 | https://ambientcg.com/a/Grass004               | 2026-11-28 |
| Ground grain: rock      | `apps/client/public/textures/terrain/rock_colour.webp`     | Poly Haven "Rock Face 03", resized by the same script                | Dario Barresi and Rico Cilliers   | CC0 1.0 | https://polyhaven.com/a/rock_face_03           | 2026-11-28 |
| Building grain: stone   | `apps/client/public/textures/surfaces/stone_colour.webp`   | Poly Haven "Sandstone Cracks", resized by the same script            | Rob Tuytel                        | CC0 1.0 | https://polyhaven.com/a/sandstone_cracks       | 2026-11-28 |
| Building grain: masonry | `apps/client/public/textures/surfaces/masonry_colour.webp` | Poly Haven "Castle Wall Slates", resized by the same script          | Rob Tuytel                        | CC0 1.0 | https://polyhaven.com/a/castle_wall_slates     | 2026-11-28 |
| Building grain: timber  | `apps/client/public/textures/surfaces/timber_colour.webp`  | Poly Haven "Weathered Brown Planks", resized by the same script      | Dimitrios Savva and Rico Cilliers | CC0 1.0 | https://polyhaven.com/a/weathered_brown_planks | 2026-11-28 |
| Building grain: roof    | `apps/client/public/textures/surfaces/roof_colour.webp`    | Poly Haven "Clay Roof Tiles 02", resized by the same script          | Amal Kumar                        | CC0 1.0 | https://polyhaven.com/a/clay_roof_tiles_02     | 2026-11-28 |
| Building grain: plaster | `apps/client/public/textures/surfaces/plaster_colour.webp` | Poly Haven "White Rough Plaster", resized by the same script         | Rob Tuytel                        | CC0 1.0 | https://polyhaven.com/a/white_rough_plaster    | 2026-11-28 |
| Building grain: metal   | `apps/client/public/textures/surfaces/metal_colour.webp`   | Poly Haven "Rusty Metal 02", resized by the same script              | Rob Tuytel                        | CC0 1.0 | https://polyhaven.com/a/rusty_metal_02         | 2026-11-28 |

## Code we depend on

The game's code libraries are listed in each `package.json`, and their licences
come with them in `node_modules`. The ones that ship to players are:

| Library  | Used for             | Licence |
| -------- | -------------------- | ------- |
| three.js | Drawing the 3D world | MIT     |
| Preact   | The interface        | MIT     |

## The interface

The interface ships no image or font files. Its icons are simple shapes of our own,
drawn in code in `apps/client/src/ui/Icons.tsx`, and its text uses the fonts already
on the player's machine.
