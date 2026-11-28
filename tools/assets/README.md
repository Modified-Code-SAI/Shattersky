# Asset tools

The asset pipeline lives here: the scripts that build models, textures and
sounds and turn them into the files the game loads. The art thread owns it.

## Where things go

| What                                                     | Where                                     |
| -------------------------------------------------------- | ----------------------------------------- |
| Build scripts: Blender Python, export and optimise steps | `tools/assets/`                           |
| Finished models, ready for the web                       | `apps/client/public/models/`              |
| The list of those models                                 | `apps/client/public/models/manifest.json` |

The client serves everything under `apps/client/public/` as it is, so a model at
`apps/client/public/models/structures/bolt_turret.glb` is loaded in the game from
`./models/structures/bolt_turret.glb`. Always load with a relative address like
that one, because the game is published in a folder, not at the top of a site.

The game's surfaces are painted colours. Photo scans only add a faint, blurred
grain on top, so the scans are small: one 512 pixel colour picture each. They
live in `apps/client/public/textures/`, in two groups: `terrain/` (grass and
rock) and `surfaces/` (stone, masonry, timber, roof tiles, plaster and metal,
for buildings). Each group has a list, `<group>.json`, with every scan's name,
repeat size and average colour. The scans come from Poly Haven and ambientCG,
which publish everything under CC0. `tools/assets/surface_textures.py`
downloads them and writes the files. Run it again only to change which scans
are used; its results are committed.

Inside `models/`, use one folder per kind: `structures/`, `terrain/`, `units/`.
Each model comes at three levels of detail: `name.glb`, `name_lod1.glb` and
`name_lod2.glb`.

## Rules

- **Only finished, web-ready files go in the repository.** Working files, raw
  generator output and anything large stay on the machine that made them.
- **No Git LFS.** GitHub Pages does not serve files stored that way, so the game
  could not load them.
- **The manifest ties models to the game data.** Units, structures and Paragons
  have ids in `packages/data`, in lower camel case, such as `boltTurret` and
  `orrinVale`. The manifest says which files, moving parts and animation clips
  belong to each id, so file names are free to follow the pipeline's own style.
- **An attack clip lands its hit when the game data says.** In `packages/data`,
  an attack's `windupMs` is the time from its start to the blow, and `cooldownMs`
  is the whole cycle. Make each attack and power clip to those numbers and record
  its hit time in the manifest. The renderer adjusts the playing speed to close a
  small gap. A large gap means the clip or the data should change.
- **Every asset is logged** in [docs/licences.md](../../docs/licences.md), in the
  same pull request that adds it.
- The formatter leaves `apps/client/public/models/` alone.

## What is here

The first batch is the reference corner for milestone 1: one Highmeadow island, the
Starheart, five structures, four wall pieces, three units and one Paragon. The look and
the rules behind it are in [docs/art/README.md](../../docs/art/README.md).

| File                                                                             | What it does                                                                                 |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `blender/sky_kit.py`                                                             | The palette, mesh helpers, baked vertex painting, the toon preview shader and the GLB export |
| `blender/sky_parts.py`                                                           | Shared building parts: keel roofs, chalkstone courses, doors, windows, banners               |
| `blender/sky_buildings.py`, `blender/build.py`                                   | The structures and walls, and the script that builds and exports them                        |
| `blender/sky_island.py`, `blender/export_terrain.py`                             | The island, trees, rocks, clouds, waterfall, and their export                                |
| `gen_concepts.ps1`, `gen_characters.ps1`                                         | Character concept images, then 3D bodies, on the art PC's graphics card                      |
| `blender/unit_texture.py`                                                        | Flattens a generated texture to painted colour and splits off the team-colour faces          |
| `blender/unit_rig.py`, `rigs/*.joints.json`, `blender/sky_units.py`              | Skeleton, skin weights and the scripted weapons and attachments                              |
| `blender/unit_animate.py`                                                        | The animation clips                                                                          |
| `make_web.sh`                                                                    | Three levels of detail and Meshopt compression for every model                               |
| `make_manifest.py`                                                               | Writes `apps/client/public/models/manifest.json` from the files in that folder               |
| `blender/compose_corner.py`, `blender/unit_preview.py`, `blender/silhouettes.py` | Preview renders: the corner, a unit's clips, the silhouette row                              |
| `contact_sheet.py`, `style_sheet.py`                                             | Tile images into one sheet, and draw the style sheet                                         |

## Rebuilding

Structures and terrain need only Blender 5.2 and take seconds. Give Blender absolute
paths: it resolves relative ones against the drive, not the folder you are in.

```bash
blender -b --factory-startup -P tools/assets/blender/build.py -- --assets all --export <work>/models/_raw/buildings
blender -b --factory-startup -P tools/assets/blender/export_terrain.py -- --out <work>/models/_raw/terrain
SKY_ART_DIR=<work> SKY_WEB_OUT=<repository>/apps/client/public/models bash tools/assets/make_web.sh
python tools/assets/make_manifest.py
```

The characters need the art PC: its image and 3D generators and its pipeline tools.
Those scripts read three environment variables instead of fixed paths: `SKY_ART_DIR`
(the work folder), `SKY_PIPELINE_TOOLS` (the pipeline's tools folder) and
`SKY_HUNYUAN3D_DIR` (the 3D generator). Sizes, triangle budgets and team-colour settings
for each unit are in `UNITS` in `blender/sky_units.py`. `make_web.sh` needs
`gltf-transform` (`npm i -g @gltf-transform/cli`).

Nothing is edited by hand, so every model can be rebuilt from these scripts. Generated
bodies will differ slightly each time they are generated again; the ones in the
repository are the set shown to Austin.
