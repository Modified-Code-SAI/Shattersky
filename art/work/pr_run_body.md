<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

A looping `run` clip for every walking unit, timed to its speed in the game data, so its feet hold the ground. The renderer thread found that with `strideTiles` known, every walk covered only a half to a quarter of the ground its troop really crosses, so feet slid.

Speeds are the ones the balance thread fixed on 28 November 2026. Stride and length are read from the packed files.

| Unit | Speed (tiles a second) | Run cycle | `strideTiles` | Pace of the clip | Plays at |
| --- | --- | --- | --- | --- | --- |
| Kindling | 3.0 | 250 ms | 0.75 | 3.00 | 1.00 |
| Glintshot | 2.2 | 417 ms | 0.92 | 2.21 | 1.00 |
| Cragback | 1.4 | 583 ms | 0.81 | 1.39 | 1.01 |
| Magpie | 4.5 | 333 ms | 1.50 | 4.50 | 1.00 |
| Flarecaster | 2.0 | 417 ms | 0.83 | 1.99 | 1.00 |
| Vaulter | 2.6 | 417 ms | 1.08 | 2.59 | 1.00 |
| Phasewalker | 2.8 | 417 ms | 1.16 | 2.78 | 1.01 |
| Colossus | 1.1 | 1,250 ms | 1.38 | 1.10 | 1.00 |
| Siege Tortoise | 1.4 | 583 ms | 0.82 | 1.41 | 1.00 |
| Orrin Vale | 2.4 | 500 ms | 1.20 | 2.40 | 1.00 |
| Tuskram (`charge`) | 3.4 | 500 ms | 1.70 | 3.40 | 1.00 |

- The Tuskram gets no `run`: its `charge` is its run, re-tuned here from 1.68 to 1.70.
- The Colossus's `run` is its walk played over 30 frames: its long tread already covers the ground.
- The three flyers get none. Their flying cycle is `walk` and has no stride.
- The walks stay in the files. Nothing in the rules uses them now, since a unit has one speed.

## How a run is built

A foot is on the ground for a whole number of frames, and the leg sweeps from ahead of the body to behind it at an even rate in that time; then the knee folds and the leg comes through while the other foot lands, with the body in the air between. The swing sets the ground covered. It was tuned until the measured stride divided by the cycle's length was the unit's speed.

The stride of a run is measured over exactly the frames its feet are planted, which the gait knows. Counting every frame in which a sole moves backward, as for the walks, would take in the heel's kick-up after it has left the ground. `unit_animate.py` prints each stride as a pace beside the unit's speed, so a run that no longer fits shows at once. The speeds and gaits are its `SPEED` and `RUN` tables.

## What changes for the game

- The eleven walking units' files are replaced at all three levels of detail. Only animation data changed.
- The manifest gains `run` on ten units. The renderer thread's pull request 49, already merged, plays whichever of walk, run and charge has the pace nearest the troop's speed, so the runs are picked up when this lands.
- The set is 196 files and 15.0 MB.

## Things to know

- **Austin has not seen the runs yet.**
- The Kindling's legs are very short, so at 3 tiles a second its foot is down for one frame in six: a scamper.
- Feet are still not locked to the ground. A run holds the ground on average over each contact, not at every instant.

## Checks

- Read back from the packed files: every unit's run or charge gives a pace within 0.02 of its speed.
- Key frames of all eleven runs were rendered from the side and looked at.
- `prettier --check .` passes and `python tools/assets/make_manifest.py` finds every node and clip.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
