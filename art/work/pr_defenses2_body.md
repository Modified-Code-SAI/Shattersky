<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

> The renderer's pull request for the `rise` and `drop` motions (#37) merged at 15:02Z, so this one can merge when its check passes.

## What this adds

Models for the seven later defenses, in style B, built by script like every other structure, to the footprints and sizes the simulation thread gave.

![The seven later defenses outside the walls](https://github.com/Modified-Code-SAI/Shattersky/blob/art/defenses-2/docs/art/defenses-2.jpg?raw=true)

Back row: Aether Repeater, Sunlance, Star Orrery. Front row: an Ambush Coil while it hides, an Ambush Coil risen, Gale Horn, Repulsor Pylon, Shard Scatterer.

| Defense | Data id | Footprint | Height in tiles | Moving parts | Points (x, up, front) |
| --- | --- | --- | --- | --- | --- |
| Ambush Coil | `ambushCoil` | 2 x 2 | 2.34 risen, 0.14 while hidden | `coil`: `rise`, travel 2.2 | `tip` 0, 2.342, 0 |
| Gale Horn | `galeHorn` | 2 x 2 | 2.51 | none | `mouth` 0, 2.05, 0.64 |
| Aether Repeater | `aetherRepeater` | 3 x 3 | 3.06 | `head`: `yaw`, pivot 1.64 up | `muzzle` 0, 2.403, 1.386 |
| Repulsor Pylon | `repulsorPylon` | 2 x 2 | 3.46 | `ring`: `drop`, travel 1.6, pivot 2.45 up | none |
| Sunlance | `sunlance` | 3 x 3 | 6.11 | `head`: `yaw`, pivot 4.5 up | `lens` 0, 5.3, 0.19 |
| Shard Scatterer | `shardScatterer` | 2 x 2 | 2.40 | `head`: `yaw`, pivot 1.06 up | `muzzle` 0, 1.885, 0.631 |
| Star Orrery | `starOrrery` | 3 x 3 | 4.87 | `ring1`, `ring2`, `ring3`: `spin`, each with its own `axis` and `speed`, pivot 3.55 up | none |

- Each has three levels of detail, no textures, and the level 3 and level 5 looks, except the Ambush Coil, which must stay flat while it hides.
- 2,100 to 8,400 triangles at full detail. The set is now 196 files and 14.5 MB.

## New in the manifest (version 5)

Agreed with the renderer thread through the coordinator:

- **`rise`** (Ambush Coil): the file holds the part risen. The game draws it `travel` tiles lower while the structure hides. Lowered, the coil's lid sits flush in the hatch, 0.07 to 0.14 above the ground, and everything else is below it.
- **`drop`** (Repulsor Pylon): the file holds the ring raised. To fire, the game moves it down by `travel` onto the striking plate and lets it climb back.
- **`axis`** and **`speed`** on a `spin` part (Star Orrery): each ring turns about its own slanted axis, so its orb travels round it. Left out, they mean the up axis and the renderer's own speed, as before.
- **`points`** on a structure: places the game aims from, in the model's space with every part where the file has it.

The build scripts write these into the model (`Asset.extra`, `Asset.point`), and `make_manifest.py` reads them from the file, like the pivots. It fails if a `rise` or `drop` part has no travel.

## Also in here

- The Prism Tower's glowing slits were buried inside the corners of its six-sided shaft. They now sit on the sides. Its size and pivot are unchanged.
- `compose_corner.py` can stand extra structures outside the walls (`--extra`) and has a `defs` shot for them. It was used for the picture above and to check the seven against the style B painting.

## Things to know

- **Austin has not seen these seven yet.** If he wants one changed, it is rebuilt and its files are replaced.
- The points for turning heads are given with the head facing the front.
- Amber light is used on the Sunlance's lens and one of the Orrery's orbs. Every other light in the game is Aether teal.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` finds every node, and every structure fits its footprint on each side.
- Muzzles and the horn's mouth were measured to be in front of their pivots.
- The seven were rendered from the front and the back, and in the reference corner beside the style B painting. Their painted stone, timber and metal measure in the same range as the approved structures.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
