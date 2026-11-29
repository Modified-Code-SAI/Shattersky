<!-- claude-projects-attribution: {"github_login":"<removed>"} -->
_Requested by **Austin** · [project thread](https://claude.ai/code/project/chan_013h2UXN7QUyW8QxbYbN5JPm?thread=cmsg_013h2UXN7QUyW8QxbYbN5JPmS8f1mgVJuHsL2mWcoDpsjc)_

## What this adds

Models for the next four troops, in style B, made by the same pipeline as the first three: our own concept image, a generated body, colours painted into the vertices, the shared skeleton, scripted gear and the shared clips.

| Troop | Data id | Height in tiles | Triangles (full, lightest) | Attack clip, hit | Gear and team colour |
| --- | --- | --- | --- | --- | --- |
| Magpie | `magpie` | 0.60 | 6,248 and 1,531 | 667 ms, hit at 307 | A bird-headed thief with a loot sack and a hooked blade. Team colour on the cape |
| Flarecaster | `flarecaster` | 0.95 (1.10 with its staff) | 7,298 and 1,771 | 1,250 ms, hit at 725 | A stout fire mage with a caged flame on a staff. Team colour on the hat, robe and cape |
| Vaulter | `vaulter` | 1.00 (1.24 with its pole) | 7,158 and 1,604 | 917 ms, hit at 458 | A lean athlete with a pole taller than itself. Team colour on the bands and socks |
| Phasewalker | `phasewalker` | 0.95 | 7,160 and 1,591 | 833 ms, hit at 383 | A masked mystic with a pair of phase blades. Team colour on the sash |

- Each has the eight clips of the first troops (`idle`, `walk`, `attack`, `die`, `land`, `stunned`, `airborne`, `falling`), two bones a vertex, three levels of detail and no textures.
- The manifest lists them under the ids above, with clip lengths and hit times read from the files.
- The set is now 157 files and 10.5 MB.

## The licence

The bodies are machine generated with Tencent Hunyuan3D-2 from our own concept images, like the first characters. They fall under the same row of the licence log, which records Austin's decision of 27 November 2026 to include such characters in the public play link.

## Things to know

- **Austin has seen the four concept images but has not commented on them.** If he wants one changed, it is regenerated and this folder is replaced.
- The Vaulter's arms hang close to its body, so its arm movement is plainer than the others'.
- No special clips yet (charge, leap, blink): the simulation thread will say when a rule needs one.

## Checks

- `prettier --check .` passes.
- `python tools/assets/make_manifest.py` finds every node and clip it lists.
- Sizes were measured by loading the exported files back.
- No code in `packages/` or `apps/client/src` is changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
