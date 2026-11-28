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

Tiling surface textures (grass, soil, sand, rock) live in
`apps/client/public/textures/`. They are photo scans from Poly Haven and
ambientCG, which publish everything under CC0. `tools/assets/terrain_textures.py`
downloads them and writes three WebP files for each: colour, bumps, and one that
packs shading, roughness and height together. Run it again only to change which
scans are used; its results are committed.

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
