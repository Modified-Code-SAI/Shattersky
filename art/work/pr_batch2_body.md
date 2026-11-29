<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

Seven more buildings, looks by level, the first two traps, and the changes the renderer and simulation threads asked for. All in style B, all built by the same scripts.

| Building | Data id | Footprint | Height in tiles | Moving parts |
| --- | --- | --- | --- | --- |
| Invocation Forge | `invocationForge` | 3 x 3 | 3.37 | `float`: the rune crystal over the chimney bobs |
| Paragon Sanctum | `paragonSanctum` | 3 x 3 | 3.22 | none. Clear door on the front |
| Garrison Hall | `garrisonHall` | 3 x 3 | 3.05 | none. Clear door on the front |
| Muster Field | `musterField` | 4 x 4 | 2.38 | none. Flat and empty in the middle |
| Sky Dock | `skyDock` | 4 x 4 | 3.58 | none. The pier and mooring masts are on the front |
| Research Spire | `researchSpire` | 3 x 3 | 6.96 | `rings` spin, `crystal` bobs |
| Wisp Lodge | `wispLodge` | 2 x 2 | 2.25 | `float`: two Wisps bob beside it |
| Snapmine (trap) | `snapmine` | 1 x 1 | 0.10 | none |
| Launch Plate (trap) | `launchPlate` | 1 x 1 | 0.12 | none. Its chevrons point to the front, the way it throws |

## Looks by level

As agreed with the renderer thread: each of the sixteen buildings has two add-on nodes in the same file, `level_3` and `level_5`, listed in the manifest as parts with the motion `show` and a `fromLevel` number.

- Level 3 lights the corners: stone bollards with bronze caps and Aether lamps, and a bronze ring round the top where a building has a clear top.
- Level 5 adds team standards at the front, floating Starshards at the back and a crown of shards.
- Each step is one node with three materials, so three draw calls. It stays inside the footprint and below the building's own top, so the measured sizes do not change with level.
- Walls and traps have no level looks. The lightest level of detail keeps the add-on nodes for now.

## For the renderer

- **Lighter far levels.** Wall arm 476, 238, 118 triangles. Wall post 626, 334, 188. Straight wall 1,232, 616, 308. Cragback's lightest level 1,740 (was 4,680), Kindling 1,447, Glintshot 1,640.
- **Why the troops got lighter.** Character bodies arrived with one vertex per texture corner, about twice what they need. They are now welded before their colours are painted in.
- **Part joints.** The manifest gives each moving part a `pivot`: its joint in the model's own space. The optimiser moves a part's node to the middle of the part, so turn a part about the pivot, not about the node.

## For the simulation

- The manifest (version 4) records each structure's measured `height` and `size` in tiles.
- **Every structure stays inside its footprint, checked on every side.** `make_manifest.py` fails if one does not. Checking each side caught the Quarry's shed, which stuck out on one side while the total width looked right. The War Hall, Stone Vault, Watchspire, Aether Cistern and Shard Reliquary roofs are trimmed too. Heights that changed: War Hall 3.32, Stone Vault 3.24.

## Sizes

The set is 124 files and 7.9 MB, with no textures. The reference corner is 643,000 triangles at full detail and 209,000 at the lowest level. Drawn with copies of a model together it is 98 draw calls at level 1 and 134 with every building at level 5.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` finds every node it lists and confirms every footprint.
- Every structure and unit file passes `gltf-transform validate` with no errors.
- No code in `packages/` or `apps/client/src` is changed. The first check run on this branch failed in two browser tests (`build.spec.ts:18` on a page reload, `placeholder.spec.ts:13` on a raid that had not finished in time). Neither touches models. This push brings in main's fix for the slow build server.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
