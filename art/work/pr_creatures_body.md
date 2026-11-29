<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

Models for the last six units on the list, in style B: the giant, the two four-legged beasts and the three flyers. Each is our own concept image, a generated body, colours painted into the vertices, a skeleton of its own, scripted gear and eight clips.

![The six creatures outside the walls](https://github.com/Modified-Code-SAI/Shattersky/blob/art/creatures/docs/art/creatures.jpg?raw=true)

From left to right: Skywhale, Siege Tortoise, Colossus (a Glintshot at its feet for scale), Mendwing, two Tuskrams, Thunder Manta.

| Unit | Data id, file | Size in tiles | Triangles (full, lightest) | Move cycle | Attack clip, hit | Gear and team colour |
| --- | --- | --- | --- | --- | --- | --- |
| Colossus | `colossus` | 2.40 tall, 1.77 across | 12,000 and 1,558 | 1,708 ms | 1,833 ms, hit at 1,027 | An armoured giant. Team colour on the tabard and belt |
| Tuskram | `tuskram` | 0.90 at the shoulder, 1.09 to the horns, 1.13 long, 0.64 wide | 8,000 and 1,750 | 708 ms | 1,000 ms, hit at 500 | A woolly ram-ox. Team colour on the blanket trim and head cloth |
| Siege Tortoise | `siegeTortoise`, `siegetortoise` | 2.05 long, 1.20 wide, 1.32 to the shell, 1.72 with the howdah | 11,128 and 2,339 | 1,875 ms | 1,500 ms, hit at 750 | A scripted howdah on a padded saddle. The whole shell and the howdah cloths are team colour |
| Thunder Manta | `thunderManta`, `thundermanta` | 1.60 across, 1.08 long, 0.84 high | 6,380 and 1,902 | 1,542 ms | 1,167 ms, hit at 607 | Three glowing storm eggs under the belly. Team colour under the wings |
| Mendwing | `mendwing` | 0.89 tall, 0.67 across | 6,204 and 1,842 | 1,042 ms | 1,167 ms, hit at 607 | A healing lamp. Team colour on the wing bands |
| Skywhale | `skywhale` | 3.00 long, 1.73 across, 2.06 high | 11,028 and 1,789 | 2,042 ms | 1,667 ms, hit at 867 | A broad team saddle cloth and two Aether lamps |

- Every unit has the eight clips of the troops (`idle`, `walk`, `attack`, `die`, `land`, `stunned`, `airborne`, `falling`), two bones a vertex, three levels of detail and no textures.
- **Flyers** rest on the ground in their files with the origin under the middle of the body, so the game sets how high they fly. Their flying cycle is the clip named `walk` and their hover is `idle`.
- The Siege Tortoise's shell is one bone, so the howdah never bends. It settles onto the ground when it dies instead of toppling.
- The manifest lists the six with clip lengths and hit times read from the files. The set is now 175 files and 12.9 MB.

## The pipeline

- `unit_texture.py` can turn, lean, resize and centre a body, because a generated creature seldom faces straight ahead.
- `unit_animate.py` has clips for four-legged bodies and for flyers. A flyer's wings can roll about the body's length or close behind its back.
- Four small helpers measure a creature before it is rigged: `top_view.py`, `yaw_check.py`, `leg_centres.py` and `surface_probe.py`.
- `compose_corner.py` has a `raid` shot that stands the six outside the walls. It was used to check them against the style B painting.

## The licence

The bodies are machine generated with Tencent Hunyuan3D-2 from our own concept images, like the other characters. They fall under the same row of the licence log, which records Austin's decision of 27 November 2026 to include such characters in the public play link.

## Things to know

- **Austin has seen the six concept images but has not commented on them.** If he wants one changed, it is regenerated and its files are replaced.
- The data ids `siegeTortoise` and `thunderManta` are not in the game data yet, so the game does not draw these six until the simulation thread adds them.
- The Siege Tortoise was generated in mid step, so its legs are not symmetric. The Skywhale's shape is plain. The wings of the Thunder Manta and the Mendwing are stiff sheets.
- No special clips yet (charge, heal, breath): the simulation thread will say when a rule needs one.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` finds every node and clip it lists, and every structure still fits its footprint.
- Sizes were measured by loading the exported files back.
- Each unit's clips were rendered and looked at, and the six were rendered in the reference corner beside the style B painting.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
