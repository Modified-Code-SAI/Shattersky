<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

Models for the three defenses the design names that had none, in style B.

| Defense | Data id | Footprint | Height in tiles | Triangles | Moving parts |
| --- | --- | --- | --- | --- | --- |
| Cometcaster | `cometcaster` | 3 x 3 | 2.21 | 5,142 | `head` yaws: a bronze mortar on a timber cradle, pivot [0, 0.76, 0] |
| Stormpiercer | `stormpiercer` | 2 x 2 | 3.53 | 4,156 | `head` yaws: a sky-aimed harpoon thrower, pivot [0, 1.64, 0] |
| Prism Tower | `prismTower` | 2 x 2 | 5.20 | 3,616 | `head` yaws: the prism, clear on every side at the top, pivot [0, 4.58, 0]. Built to topple in one piece |

- Each has the two level looks (`level_3`, `level_5`), three levels of detail and no textures.
- Each stays inside its footprint whichever way the head points.
- The ids and footprints are the ones the simulation thread fixed on 28 November.

## Order

**This branch is stacked on pull requests 17 and 20.** Merge those first. It stays a draft until then.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` finds every node it lists and confirms every footprint.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
