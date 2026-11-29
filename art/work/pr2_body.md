<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

The models for milestone 1's reference corner in style B, the look Austin chose, and the pipeline that builds them.

- **Models** in `apps/client/public/models/`: 86 GLB files, 5.0 MB in total, each in up to three levels of detail with Meshopt compression. **No model has a texture.**
  - `structures/`: Starheart, War Hall, Stone Vault, Quarry, Watchspire, Bolt Turret, wall post, wall arm, straight wall, gate.
  - `terrain/`: the Highmeadow island (44 tiles across), four trees, three bushes, three meadow mounds, four rocks, clouds, islets and a waterfall.
  - `units/`: Kindling, Glintshot, Cragback and the Paragon Orrin Vale, rigged and animated, at game size.
- **`manifest.json`**: maps the game data ids (`boltTurret`, `stoneVault`, `warHall`, `gate`, `orrinVale`, ...) to files, levels of detail, moving parts and animation clips, with the moment each attack lands. `tools/assets/make_manifest.py` writes it from the files.
- **`tools/assets/`**: the Blender scripts that build every model from nothing, the character steps, the web export, the joint files, and the tools that check a pass against the style B painting.
- **`docs/art/`**: the look, the measured colours, the scale rule, the material names and the sizes.
- **`docs/licences.md`**: a row for each batch, and a notice in the README that the character bodies are machine generated.

## For the renderer

- Colour is `COLOR_0`, with the style B grade, soft occlusion and weathering baked in. The material name says what the surface is: `sky_stone`, `sky_timber`, `sky_roof`, `sky_foliage`, `sky_base`, `sky_team`, `sky_glow`, `sky_metal`, `sky_crystal`, `sky_water`, `sky_cloud`, `sky_unit`, `sky_unit_team`.
- `sky_team` and `sky_unit_team` hold a grey value to multiply by the player's colour. Roofs are natural clay (`sky_roof`) and do not carry the team colour.
- Units are skinned to at most two bones a vertex. Clips: `idle`, `walk`, `attack`, `die`, `land`, `stunned`, `airborne`, `falling`. Orrin Vale also has `boulder_hurl`, `ground_slam` and `titanform`.
- Moving parts are child nodes with the pivot at the joint, listed per structure in the manifest.
- One tile is one metre, the origin is the footprint centre on the ground, and the front faces +Z.

## Sizes, measured with `tools/assets/model_stats.py`

- The reference corner (six structures, the wall ring, the island with 43 trees, bushes, mounds and rocks, and 41 troops) is about 635,000 triangles at full detail and 271,000 at the lowest. The budget is 1.5 million.
- Drawn one model at a time it would be 962 draw calls, over the budget of 500. With copies of a model drawn together it is 98, so walls, trees, mounds and troops need instancing.

## The characters and their licence

The character bodies were generated with Tencent Hunyuan3D-2 from our own concept images. Its licence does not apply in the European Union, the United Kingdom or South Korea. Austin was told and decided on 27 November 2026 to include the characters in the public play link. The licence log records that decision. This replaces the separate characters pull request (#3), which is closed.

The first commit of this branch also holds the earlier character files. They are replaced here by the style B set.

## Things to know

- **Austin has not approved the look yet.** He has the comparison with the style B painting. If he asks for changes, the models are rebuilt from the scripts and this folder is replaced.
- The comparison frames are Blender previews. The game's own renderer sets the final light, sky and filter.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` finds every node and clip it lists.
- No code in `packages/` or `apps/client/src` is changed by this branch. The full `pnpm check` and the browser tests were not run locally; the pull request's checks cover them.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
