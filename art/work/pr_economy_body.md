<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

Models for the three tier II economy buildings, in style B, built by the same scripts as the first set.

| Building | Data id | Footprint | Height in tiles | Triangles | Moving parts |
| --- | --- | --- | --- | --- | --- |
| Aether Well | `aetherWell` | 3 x 3 | 3.5 | 7,046 | `float`: the drop of Aether over the pool bobs |
| Aether Cistern | `aetherCistern` | 3 x 3 | 3.45 | 5,060 | `fill1` to `fill3`: gauge windows light as it fills |
| Shard Reliquary | `shardReliquary` | 2 x 2 | 4.2 | 4,308 | `crystal`: the shard cluster bobs. `fill1` to `fill3`: shards on the plinth |

- Each comes in three levels of detail, with no textures, like the rest of the set. The set is now 95 files and 5.7 MB.
- `manifest.json` lists them under their data ids. The ids exist in the balance thread's game data, which has not merged yet; the entries are harmless until then.
- The heights above are measured from the models. The game data holds guesses (3.0, 3.0 and 3.5) that can now be replaced.
- The corner preview script places the three buildings in the reference base, and the art guide's picture shows them.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` finds every node it lists.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
