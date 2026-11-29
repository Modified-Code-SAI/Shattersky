<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

Models for the four later traps, in style B, built like the Snapmine and the Launch Plate.

| Trap | Data id | Height in tiles | Triangles | What it is |
| --- | --- | --- | --- | --- |
| Skyburst Mine | `skyburstMine` | 0.11 | 168 | A bronze star round a lens that looks straight up |
| Great Charge | `greatCharge` | 0.14 | 536 | The iron-bound lid of a buried powder cask, with glowing vents |
| Whirlwind Snare | `whirlwindSnare` | 0.14 | 570 | A bronze spiral winding in to a small crystal |
| Phantom Cage | `phantomCage` | 0.14 | 928 | A stone-framed pit under an iron grate, with a cold light below |

Each is one tile, stays inside its footprint, has three levels of detail and no textures. The manifest lists them under the ids above.

## Order

**This branch is stacked on pull request 17.** Merge that one first. Until then this pull request also shows its changes. It stays a draft until then.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` confirms every footprint.
- All 136 model files pass `gltf-transform validate` with no errors.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
