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
- **A troop's card shows a picture drawn from its model.** After adding or changing a
  troop or a Paragon, run `pnpm portraits` from the repository root and commit the
  files it writes in `apps/client/src/ui/portraits/`. It needs no graphics card. How
  it works is in [apps/client/README.md](../../apps/client/README.md), under "The
  pictures on the cards".
- The formatter leaves `apps/client/public/models/` alone.

## What is here

The set so far is the reference corner for milestone 1 (one Highmeadow island, the
Starheart, five structures, four wall pieces, three units and one Paragon) and the ten
economy and army buildings that followed, all in style B. After them came the traps,
three more defenses, four more troops, six creatures (the Colossus, the Tuskram, the
Siege Tortoise, the Thunder Manta, the Mendwing and the Skywhale) and the seven later
defenses.
The look and the rules behind it are in [docs/art/README.md](../../docs/art/README.md).

| File                                                                                                | What it does                                                                                                                                |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `blender/sky_kit.py`                                                                                | The palette, mesh helpers, the baked vertex painting (colour grade, occlusion, weathering), the preview materials and the GLB export        |
| `blender/sky_parts.py`                                                                              | Shared building parts: keel roofs, stone courses, doors, windows, banners                                                                   |
| `blender/sky_buildings.py`, `blender/build.py`                                                      | The structures and walls, and the script that builds and exports them                                                                       |
| `blender/sky_island.py`, `blender/export_terrain.py`                                                | The island, trees, bushes, mounds, rocks, clouds, waterfall, and their export                                                               |
| `gen_style_targets.ps1`                                                                             | The five painted style options Austin chose from                                                                                            |
| `gen_concepts.ps1`, `gen_characters.ps1`                                                            | Character concept images, then 3D bodies, on the art PC's graphics card                                                                     |
| `blender/unit_texture.py`                                                                           | Flattens a generated texture to painted colour and splits off the team-colour faces                                                         |
| `blender/unit_rig.py`, `rigs/*.joints.json`, `blender/sky_units.py`                                 | Skeleton, skin weights (two bones a vertex) and the scripted weapons and attachments                                                        |
| `blender/unit_animate.py`                                                                           | The animation clips. It also paints the body texture into the vertex colours and drops the image                                            |
| `blender/top_view.py`, `blender/yaw_check.py`, `blender/leg_centres.py`, `blender/surface_probe.py` | Measuring a creature before it is rigged: a view from above, how far it is turned, where its legs are, and the surface its gear sits on     |
| `make_web.sh`                                                                                       | Three levels of detail and Meshopt compression for every model                                                                              |
| `make_manifest.py`                                                                                  | Writes `apps/client/public/models/manifest.json` from the files in that folder                                                              |
| `model_stats.py`                                                                                    | Counts triangles, draw calls and bytes, for the models and for one reference corner                                                         |
| `blender/compose_corner.py`, `blender/unit_preview.py`, `blender/silhouettes.py`                    | Preview renders: the corner, a unit's clips, the silhouette row                                                                             |
| `contact_sheet.py`, `sample_colors.py`, `blender/measure_roles.py`                                  | Checking a pass against the style B painting: tile the two pictures, sample colours in both, and measure the painted colour of each surface |
| `style_sheet.py`                                                                                    | Draws a palette and silhouette sheet                                                                                                        |

`voice/` is not art. It holds the words of the game's voice lines (`lines.json`) and the
tool that speaks them with a free voice model (`make_voices.py`, which says at its top
what it needs and how to run it). It runs on any computer and needs no graphics card.

## Rebuilding

Structures and terrain need only Blender 5.2 and take seconds. Give Blender absolute
paths: it resolves relative ones against the drive, not the folder you are in.

```bash
blender -b --factory-startup -P tools/assets/blender/build.py -- --assets all --style b --export <work>/models/_raw/buildings
blender -b --factory-startup -P tools/assets/blender/export_terrain.py -- --out <work>/models/_raw/terrain --style b
SKY_ART_DIR=<work> SKY_UNIT_DIR=<work>/work/anim_game SKY_WEB_OUT=<repository>/apps/client/public/models bash tools/assets/make_web.sh
python tools/assets/make_manifest.py
python tools/assets/model_stats.py apps/client/public/models
```

The characters need the art PC: its image and 3D generators and its pipeline tools.
Those scripts read three environment variables instead of fixed paths: `SKY_ART_DIR`
(the work folder), `SKY_PIPELINE_TOOLS` (the pipeline's tools folder) and
`SKY_HUNYUAN3D_DIR` (the 3D generator). Sizes, triangle budgets and team-colour settings
for each unit are in `UNITS` in `blender/sky_units.py`. Export the units for the game
with `unit_animate.py --scale 0.5`: they are modelled at twice their game size.
`make_web.sh` needs `gltf-transform` (`npm i -g @gltf-transform/cli`). Set
`SKY_ONLY="name name"` to pack only those models when adding or replacing a few.

Creatures take a few more steps than troops, because a generated creature seldom faces
straight ahead and has no standard skeleton:

1. Clean it to its longest side (`clean_asset.py --max-dim`), not to a height.
2. Measure how far it is turned with `yaw_check.py`, then turn, lean, resize and centre
   it in `unit_texture.py` (`--rot-z`, `--rot-x`, `--scale`, `--recenter`). The values
   used are in `UNITS`.
3. Read its joints from the gridded front and side views, the view from above
   (`top_view.py`) and the leg positions (`leg_centres.py`). Keep the troops' bone
   names so the clips can drive it: `pelvis` at the rear of a four-legged body or in the
   middle of a flyer, front legs or wings as `upperarm`, `forearm`, `hand`, hind legs
   as `thigh`, `shin`, `foot`, and `tail_01` onward.
4. Measure where its gear sits with `surface_probe.py` before building the gear in
   `sky_units.py`.

A flyer rests on the ground in its file with the origin under the middle of its body,
and its flying cycle is the clip named `walk`.

`unit_animate.py` writes two things about clips into the unit's file, and the manifest
reads them from there: `strideTiles`, the ground one cycle of a walk or a charge covers,
and `landMs`, the moment a leap's feet touch down. The stride is measured while the
clip is baked, from the lowest vertices that the foot bones hold. Clips start at time 0:
keys run from frame 0 to the clip's last frame.

Each walking unit's `run` is timed to its speed in the game data. `SPEED` and `RUN` in
`unit_animate.py` hold the speeds and the gaits, and the script prints every stride it
measures as a pace beside the unit's speed, so a run that no longer fits shows at once.

Nothing is edited by hand, so every model can be rebuilt from these scripts. Generated
bodies will differ slightly each time they are generated again; the ones in the
repository are the set shown to Austin.

## What the manifest records

`make_manifest.py` reads the finished files, so the manifest never drifts from them.
For every structure it writes the levels of detail, the footprint, the measured
`height` and `size` in tiles, and the moving parts. A part has the name of its node,
how the game moves it (`yaw`, `spin`, `bob` or `show`) and its `pivot`: the joint, in
the model's own space. The optimiser moves a part's node to the middle of the part, so
the game must turn a part about the pivot, not about the node. The script fails if a
structure does not fit inside its footprint, because the simulation treats the
footprint as the whole building.

Two more kinds of motion move a part straight up or down. A `rise` part is in its risen
place in the file, and the game draws it `travel` tiles lower while the structure hides.
A `drop` part is in its raised place, and the game moves it down by `travel` to fire. A
`spin` part may carry an `axis` (left out means the up axis) and a `speed` in radians a
second. A structure may also list `points`: places the game aims from, such as a muzzle
or a lens. The build scripts write all of these into the model with `Asset.extra` and
`Asset.point` in `blender/sky_kit.py`, so the manifest reads them from the file like the
pivots.

## Checking the look

Every pass is compared with the style B painting before it is shown or merged:

```bash
blender -b --factory-startup -P tools/assets/blender/compose_corner.py -- --out <work>/renders --shots bwide,play --look b --unit-scale 0.5 --units <work>/work/anim
python tools/assets/contact_sheet.py <work>/compare.png 1 1100 docs/art/style-b-reference.png <work>/renders/corner_play.png
python tools/assets/sample_colors.py <work>/renders/corner_play.png grass=0.50,0.80,0.64,0.90
blender -b --factory-startup -P tools/assets/blender/measure_roles.py -- --style b --graded
```

`compose_corner.py --probe "x,y"` names the object under a point of the frame, for
tracking down a shape that should not be there.
