# Shattersky art (reference corner, Highmeadow)

Work folder of the art thread (Brief 2). It lives here until the repository layout exists, then
`scripts` moves to `tools/assets` and `models/web` to the client's asset folder.
Style guide: https://claude.ai/artifact/8SuZ76qrkm3DEv4bzvVhCC

## Style B (current, since 28 November 2026)

The look is style B, checked against `style/targets/B_stylised_realism_s101.png` on every pass. The
scripts are also in the repository (`tools/assets`), which is now the place of record; this folder is
the work area on the art PC.

```bash
bash work/export_all_b.sh                       # units, buildings, terrain, then the web set in models/web_b
python scripts/model_stats.py models/web_b      # triangles, draw calls, size
# a pass and its check against the painting (Blender wants absolute paths)
"$B" -b --factory-startup -P scripts/compose_corner.py -- --out "$A/renders/styles" --shots play,bwide     --look b --unit-scale 0.5 --tag _bNN --units "$A/work/anim"
python -I scripts/contact_sheet.py work/compare.png 1 1100 style/targets/B_stylised_realism_s101.png renders/styles/corner_play_bNN.png
python -I scripts/sample_colors.py renders/styles/corner_play_bNN.png grass=0.30,0.52,0.40,0.60
```

Useful switches on `compose_corner.py`: `--level 1|3|5` shows the buildings at that level, `--orbit 72` also
renders a slow camera arc (encode with ffmpeg), `--light sun,fill` tries other light strengths, and
`--probe "x,y"` names the object under a point of the frame. `SKY_ONLY="name name"` makes `make_web.sh`
pack only those models. Buildings, traps and their level looks are in `scripts/sky_buildings.py`
(`BUILDERS`); `work/model_bounds.py` prints how far each one reaches, to check it against its footprint.

`models/web` and `models/_raw` hold the first, storybook export and are no longer used. The sections
below describe the original flow; add `--style b` (the default) where a script takes it.

## Folders

| Folder | What is in it |
| --- | --- |
| `scripts` | Everything that builds the art. Nothing is edited by hand, so every asset can be rebuilt. |
| `models/web` | The web-ready set: GLB, Meshopt, three levels of detail (`name`, `name_lod1`, `name_lod2`). |
| `models/_raw` | The same assets before compression. |
| `rigs` | One joint file per character (read off `work/units/<name>_ortho.png`). |
| `concepts` | Character concept images; `concepts/picked` are the four that were used. |
| `renders`, `preview`, `style` | Style frames, images posted to Austin, the style sheet. |
| `docs` | `licences-art.md`. |
| `work` | Intermediate files (generated meshes, cleaned meshes, rigged and animated units, test renders). Safe to delete; everything in it can be regenerated. |

## Rebuild from nothing

Run from Git Bash. Blender is `C:/GameDev/apps/blender/blender.exe` (`$B` below). Only one GPU job
at a time (see `C:\GameDev\CLAUDE.md`).

```bash
A="C:/GameDev/projects/shattersky/art"
# 1. Buildings, walls, island, props (seconds, no GPU)
"$B" -b --factory-startup -P scripts/build.py -- --assets all --export "$A/models/_raw/buildings"
"$B" -b --factory-startup -P scripts/export_terrain.py -- --out "$A/models/_raw/terrain"
# 2. Characters: concepts (SDXL), 3D (Hunyuan3D-2, about 2.5 minutes each), then per unit:
powershell -File scripts/gen_concepts.ps1          # optional, concepts already picked
powershell -File scripts/gen_characters.ps1
"$B" -b --factory-startup -P C:/GameDev/tools/clean_asset.py -- --in work/gen/<n>/<n>.glb --out work/clean/<n>.glb --height <m> --tris <n>
"$B" -b --factory-startup -P scripts/unit_texture.py -- --in work/clean/<n>.glb --out work/units/<n>.glb --team-hue <lo,hi> ...
"$B" -b --factory-startup -P scripts/unit_rig.py -- --name <n> --in work/units/<n>.glb --joints rigs/<n>.joints.json --out work/units/<n>_rigged.glb
"$B" -b --factory-startup -P scripts/unit_animate.py -- --name <n> --in work/units/<n>_rigged.glb --out work/anim/<n>.glb
#    heights, triangle budgets and team-colour settings per unit are in scripts/sky_units.py (UNITS)
# 3. Web set (needs gltf-transform on PATH)
bash scripts/make_web.sh
# 4. Style frames
"$B" -b --factory-startup -P scripts/compose_corner.py -- --out "$A/renders" --shots hero,close,play --units "$A/work/anim"
```

Always pass absolute paths to `--out`: Blender resolves relative paths against the drive root.

## Checks

- `scripts/unit_preview.py` renders a unit's turnaround or key frames of its clips with the toon shader.
- `scripts/silhouettes.py` and `scripts/style_sheet.py` rebuild the style sheet.
- `gltf-transform inspect models/web/<...>.glb` lists materials, clips and sizes.
