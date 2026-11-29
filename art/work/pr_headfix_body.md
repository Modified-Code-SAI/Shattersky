<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this fixes

The Cometcaster's mortar and the Stormpiercer's bolt leaned toward the **back** of their models. A turning head faces its target with the model's front, so both would have aimed away from what they shoot at.

The cause was one sign in `sky_buildings.py`: turning an upright part about the side-to-side axis by a negative angle tips it backward, not forward. Both barrel assemblies are now turned half a turn about the upright axis, which brings them to the front and keeps every part along them in place. The Cometcaster's prop moves to the front with its barrel.

## What changes for the game

- `cometcaster` and `stormpiercer`: new files at all three levels of detail. Heights, sizes, footprints and head pivots are unchanged (2.21 and 3.53 tall, pivots at 0.76 and 1.64).
- Nothing else in the manifest changes apart from the total size.

## Checks

- Measured in the rebuilt files: the comet in the Cometcaster's mouth is now 0.42 in front of the head's pivot (it was 0.42 behind), and the Stormpiercer's bolt is in front of its pivot.
- Both were rendered from the side and looked at: the barrels lean toward the side with the team standards, which is the front.
- The Bolt Turret, the Watchspire and the Prism Tower were checked for the same mistake and do not have it.
- `prettier --check .` passes and `python tools/assets/make_manifest.py` finds every node, with every structure inside its footprint.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
