<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

Three special clips the simulation thread asked for, with names and fields agreed with the renderer thread, and two timing matters that apply to every unit.

| Unit | Clip | Loops | Length | New field | What it shows |
| --- | --- | --- | --- | --- | --- |
| Vaulter | `leap` | no | 1,208 ms | `landMs` 955 | A short plant of the pole (about 100 ms), a tucked forward somersault, legs out to land, then a crouch. Played in place: the simulation moves and lifts the unit |
| Phasewalker | `blink` | no | 417 ms | none | The pose it arrives in: folded small, snapping open, settling. 417 ms is the nearest whole frames to 400 |
| Tuskram | `charge` | yes | 500 ms | `strideTiles` 1.68 | A low gallop with the head down. At 3.4 tiles a second one cycle lasts 495 ms |

## For every unit

- **Clips now start at time 0.** Their keys used to start one frame in, so an engine held the first pose for 42 ms at the start of every clip and once in every cycle of a walk. Attack lengths and hit times are the same as before. The length of a looping clip is now the true cycle, 42 ms shorter than the manifest said: for example the Magpie's walk is 417 ms, not 458.
- **`strideTiles` on every walk**: the ground one cycle covers, so the game can pace the clip by the unit's real speed and the feet do not slide. Kindling 0.33, Glintshot 0.41, Magpie 0.66, Flarecaster 0.53, Phasewalker 0.67, Vaulter 1.01, Cragback 0.64, Colossus 1.32, Tuskram 0.68, Siege Tortoise 0.33, Orrin Vale 0.88. Flyers have none.

Both numbers are measured, not typed in. `unit_animate.py` follows the soles of the skinned feet while it bakes a walk or a charge and writes the stride into the unit's file, with the leap's landing moment; `make_manifest.py` reads them from there.

## What changes for the game

- All fourteen units' files are replaced at all three levels of detail. Skeletons, meshes, sizes and materials are the same; only the animation data changed.
- The manifest gains `leap`, `blink`, `charge`, `strideTiles` and `landMs`. The renderer thread has said the game loads every clip the manifest names and ignores fields it does not know, so this can merge before its side uses them.

## Things to know

- **Austin has not seen these three moves yet.**
- The leap turns the whole body through a full somersault in the air. If the renderer stretches the clip, the turn stretches with it.
- This pull request and the seven later defenses (#39) both rebuild `manifest.json`. Whichever merges second needs main merged in and the manifest rebuilt, which I will do.

## Checks

- Read back from the packed files: every clip's keys start at 0, the three new clips are present at every level of detail, and the stride and landing data survive packing.
- Key frames of the three new clips were rendered and looked at.
- `prettier --check .` passes and `python tools/assets/make_manifest.py` finds every node and clip.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
