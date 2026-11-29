# Shattersky art licence log

Written 27 November 2026 by the art thread. Copy these rows into `docs/licences.md` in the
repository when the foundations layout exists. Nothing here was downloaded from an asset library
or bought; no asset from another game, film or comic was used as a reference image.

| Asset | Files | How it was made | Licence position | Check before public release |
| --- | --- | --- | --- | --- |
| Buildings and walls (Starheart, War Hall, Stone Vault, Quarry, Watchspire, Bolt Turret, wall post, wall arm, straight wall, gate) | `models/web/buildings/*.glb` | Built from nothing by our own Blender scripts (`scripts/sky_kit.py`, `sky_parts.py`, `sky_buildings.py`). No textures, no third-party meshes. | Original work, owned by the project. | None. |
| Highmeadow island, trees, bushes, rocks, clouds, islets, grass, flower, waterfall | `models/web/terrain/*.glb` | Our own Blender scripts (`sky_island.py`). | Original work, owned by the project. | None. |
| Weapons and attachments (mallet, glint-caster, crag plates, pennant, rock gauntlets) | inside `models/web/units/*.glb` | Our own Blender scripts (`sky_units.py`). | Original work, owned by the project. | None. |
| Character concept images (Kindling, Glintshot, Cragback, Orrin Vale) | `concepts/*.png` | Generated on Austin's PC with Stable Diffusion XL base 1.0 through ComfyUI, from our own text prompts (`scripts/gen_concepts.ps1`). The prompts name no existing game, studio, artist or character. | SDXL base 1.0 is released under the CreativeML Open RAIL++-M licence, which allows commercial use of outputs with use restrictions. | Read the current licence text once more; confirm the checkpoint file on the PC is the official one. |
| Character bodies (mesh and colour texture) | `models/web/units/*.glb` | Generated on Austin's PC with Tencent Hunyuan3D-2 (commit f8db630) from the concept images, then cleaned, re-coloured, rigged and animated by our scripts. | **Not cleared.** The Hunyuan3D-2 community licence has territory limits and scale conditions (`C:\GameDev\apps\hunyuan3d\LICENSE`). | **Required:** read the licence against where the game will be published and how it will be used. If it does not fit, the four bodies must be re-made another way; everything else is unaffected. |
| Skeletons, skin weights, animation clips | inside `models/web/units/*.glb`, `rigs/*.json` | Our own joint files and procedural animation script (`unit_rig.py`, `unit_animate.py`). `unit_rig.py` calls Austin's own `C:\GameDev\tools\rig_from_joints.py`. | Original work, owned by the project. | None. |
| Tools | Blender 5.2.4 LTS (GPL: applies to the program, not to what it makes), glTF-Transform 4.5.1 (MIT), ComfyUI (GPL-3.0, program only) | Used as tools only. | No obligation on our output. | None. |

Originality notes

- Building language (keel roofs, chalkstone, bronze rings and star-shard crystals) was designed
  for Shattersky in the style guide. It does not copy a building from any existing game.
- Paragon Orrin Vale: a bearded mountain man with rock gauntlets and a fur mantle. No name,
  costume, emblem or signature move is taken from an existing hero.
