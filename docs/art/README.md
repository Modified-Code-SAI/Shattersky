# Art direction: style B, stylised realism

Austin chose this look on 27 November 2026 from five painted options. The reference
is the picture below, and his words for it are the brief: soft, not grainy or sharp,
pleasant to look at, "almost like a painting of nature". Getting there must not make
the game noticeably heavier to draw.

![The style B reference painting](style-b-reference.png)

The reference corner built from the models in this repository, as a Blender preview:

![The reference corner in style B](style-b-corner.jpg)

The earlier storybook look, with flat toon colour, is retired.

## The rule: check every pass against the painting

No frame is shown or merged before it has been compared with the reference, side by
side and by numbers.

1. Render the corner and tile it under the painting
   (`tools/assets/contact_sheet.py`). Look at both.
2. Sample the same surfaces in both pictures (`tools/assets/sample_colors.py`):
   grass, tree tops, roofs, rock, sky.
3. Where a colour is off, fix the model's paint, not the lighting. The paint is
   set by measurement: `tools/assets/blender/measure_roles.py` prints the average
   painted colour of every surface, and the grade for a surface is the painting's
   mid tone divided by that average.

## Measured colours

These are the painting's mid tones and what the models carry in their vertex
colours after the grade.

| Surface          | The painting | In the models                          | Material      |
| ---------------- | ------------ | -------------------------------------- | ------------- |
| Meadow           | `#717a29`    | `#727c29`                              | `sky_foliage` |
| Tree tops        | `#696f22`    | `#6b7430`                              | `sky_foliage` |
| Roof tiles       | `#c86950`    | `#c37660`                              | `sky_roof`    |
| Stone and walls  | `#b9a083`    | `#af9a79`                              | `sky_stone`   |
| Timber           | dark brown   | `#6e4324`                              | `sky_timber`  |
| Sky near the top | `#7799a4`    | set in the renderer, not in the models |               |

The greens are a yellow olive, not an emerald: red is almost as high as green. That
single fact was the largest difference between our first passes and the painting.

## What makes it soft

- **Paint, not texture.** Every surface is a painted colour with broad, gentle
  variation. Moss creeps up stone from the ground, roofs have older, darker patches,
  and walls carry soft washes of tone. All of it is baked into the vertex colours,
  so it costs nothing to draw.
- **Round natural forms.** Rocks, cliffs, islets and clouds are smooth shaded. Tree
  tops are low clusters of soft clumps on a leaning trunk, light on top and dark
  underneath.
- **No specks.** There are no grass blades or flowers. At game distance they read
  as dark noise. The lawn is a painted carpet with low mounds of meadow in drifts
  outside the walls.
- **Soft light.** One warm sun with wide, soft shadows and a gentle, nearly neutral
  sky fill.

## Signature shapes

- **Keel roofs.** Roofs are built like upturned sky-ship hulls. The ridge beam sweeps
  up at both ends and finishes in a curl with a hanging Aether lantern.
- **Chunky stone.** Footings and walls are fat, rounded blocks in warm beige.
- **Timber frames.** Dark, slightly bowed posts and braces over pale plaster.
- **Bronze rings and floating shards.** Anything magical is a faceted crystal held or
  orbited by bronze rings.

Nothing is perfectly straight: towers lean, timbers bow, walls bulge a little.

## Scale

Everything is sized against the characters. One tile is one metre in the files.

- A normal person is about 0.85 of a tile tall, and a doorway about one tile.
- Kindling 0.5, Magpie 0.6, Glintshot 0.85, Flarecaster 0.95, Phasewalker 0.95, Vaulter
  1.0, Cragback 1.2 and Orrin Vale 1.35 tiles tall. Staffs and poles reach higher.
- The creatures, measured from their files: the Mendwing is 0.9 tall and 0.67 across its
  wings. The Thunder Manta is 1.6 across and 1.1 long. The Tuskram is 0.9 at the
  shoulder, 1.1 to its horn tips and 1.13 long. The Siege Tortoise is 2.05 long, 1.2
  wide, 1.3 to the top of its shell and 1.7 with its howdah. The Colossus is 2.4 tall
  and 1.8 across its shoulders. The Skywhale is 3.0 long, 1.75 across and 2.05 high.
- Walls are about 1.3 tiles to the walkway and 1.5 to the top of the battlements.
  A gate is about 1.75.

Measured heights of the structures, in tiles: Cometcaster 2.2, Wisp Lodge 2.25, Muster
Field 2.4, Bolt Turret 2.9, Garrison Hall 3.05, Paragon Sanctum 3.2,
Stone Vault 3.25, War Hall 3.3, Invocation Forge 3.35, Aether Cistern 3.45, Aether Well
3.5, Quarry 3.5 (the tip of its derrick), Stormpiercer 3.55, Sky Dock 3.6, Shard
Reliquary 4.2, Starheart 4.8, Prism Tower 5.2, Watchspire 6.9 and Research Spire 7.0. The manifest
records each one's height and extent, measured from the file.

The later defenses: Ambush Coil 2.34 risen and 0.14 while it hides, Shard Scatterer 2.4,
Gale Horn 2.5, Aether Repeater 3.05, Repulsor Pylon 3.45, Star Orrery 4.85 and Sunlance
6.1.

**Every structure stays inside its footprint**, roofs included, because the simulation
treats the footprint as the whole building. `make_manifest.py` fails if one does not.

## What the models carry

A model's origin is the centre of its footprint on the ground and its front faces
+Z. **No model has a texture.** Colour is painted per vertex (`COLOR_0`) with the
colour grade, soft occlusion and weathering baked in. The renderer lights it and
adds its own faint grain. The material name says what kind of surface it is.

| Material name   | What it holds                               | What the renderer does                 |
| --------------- | ------------------------------------------- | -------------------------------------- |
| `sky_stone`     | Stone blocks, plaster, rock, cliffs         | Stone grain                            |
| `sky_timber`    | Beams, planks, tree trunks                  | Timber grain                           |
| `sky_roof`      | Clay roof tiles, already salmon coloured    | Roof grain                             |
| `sky_foliage`   | Meadow, tree tops, bushes, mounds           | Grass grain                            |
| `sky_base`      | Painted colour that is none of the above    | Plain                                  |
| `sky_team`      | A neutral grey value                        | Multiplies by the player's colour      |
| `sky_glow`      | Aether, lamps, lit windows, amber seams     | Emissive, feeds bloom                  |
| `sky_metal`     | Bronze and iron                             | Metal, one soft highlight              |
| `sky_crystal`   | Star shards                                 | Faceted, inner glow, a pale edge light |
| `sky_water`     | Streams and waterfalls, turquoise with foam | Scrolling streaks                      |
| `sky_cloud`     | Clouds                                      | Soft two-tone light, no dark band      |
| `sky_unit`      | A character's body, in painted colours      | Plain                                  |
| `sky_unit_team` | The character's team cloth, as a grey value | Multiplies by the player's colour      |

Moving parts are child nodes, listed for each structure in
`apps/client/public/models/manifest.json` together with the levels of detail, the
animation clips and the moment each attack lands. Each part's `pivot` there is its
joint. The optimiser moves a part's node to the middle of the part, so the game turns
a part about the pivot, not about the node.

## Looks by level

![The same base at level 1, level 3 and level 5](levels-1-3-5.png)

A building's look grows at level 3 and at level 5. The dressing is two add-on nodes in
the same file, `level_3` and `level_5`, listed in the manifest as parts with the motion
`show` and a `fromLevel` number. The game draws a node once the building's level is at
least that number, so a higher level costs no extra download and one more draw call a
step.

- **Level 3** lights the corners: stone bollards with bronze caps and Aether lamps, and
  a bronze ring round the top where the building has a clear top.
- **Level 5** adds team standards at the front, floating Starshards at the back and a
  crown of shards round the top.

The dressing stays inside the footprint and below the building's own top, so the
measured sizes do not change with level. `_dress` in
`tools/assets/blender/sky_buildings.py` builds it. Walls and traps have no level looks,
and nor does the Ambush Coil: anything standing at its corners would give the hatch away.

## The later defenses

![The seven later defenses outside the walls](defenses-2.jpg)

Back row, left to right: the Aether Repeater, the Sunlance and the Star Orrery. Front
row: an Ambush Coil while it hides, an Ambush Coil risen, the Gale Horn, the Repulsor
Pylon and the Shard Scatterer.

- **Ambush Coil.** While it hides, all that shows is a ring of flagstones round a bronze
  lid, no more than 0.15 of a tile high. The lid is the top of a lightning coil. The
  file holds the coil risen; the part's motion is `rise`, and the game draws it `travel`
  tiles lower while the building hides, which leaves the lid flush in the ring.
- **Gale Horn.** A great horn on a timber trestle, fed by a bellows at the back. It
  never turns: the player aims it by the way the building faces.
- **Aether Repeater.** Three long bronze barrels in a bundle on a turning cradle, fed
  from a glowing drum and a tall hopper.
- **Repulsor Pylon.** A stone pylon with a heavy bronze ring hung round it. The ring's
  motion is `drop`: to fire, the game moves it down by `travel` onto the iron striking
  plate and lets it climb back.
- **Sunlance.** A tall tower. A bronze fork on its turning head holds a great amber lens
  with a mirror dish behind it. Amber is kept for this one weapon and for Orrin Vale's
  gauntlets; every other light in the game is Aether teal.
- **Shard Scatterer.** A squat bronze bell packed with Starshards, on a turning cradle.
- **Star Orrery.** Three bronze rings at different slants round a great Starshard, each
  carrying an orb. Each ring is a spin part about its own slanted `axis`, with its own
  `speed`, so its orb travels round it like a planet.

Where the game needs a place to aim from, the manifest gives it as a point: the coil's
`tip`, the horn's `mouth`, a gun's `muzzle`, the Sunlance's `lens`.

**A barrel must lean toward the front.** In the build scripts, turning an upright part
about the side-to-side axis by a positive angle tips it toward the front of the model
and a negative angle tips it backward. The Cometcaster and the Stormpiercer were first
built with their barrels leaning backward because of that sign. Check a new weapon by
measuring where its muzzle is, not by looking at one render.

## Traps

Traps are one tile and lie flat, about a tenth of a tile high, so a raider can overlook
them. The Snapmine is a bronze dish of teeth round an Aether core. The Launch Plate is a
sprung timber plate in a stone frame; its chevrons point to the front, which is the way
it throws.
The Skyburst Mine is a bronze star round a lens that looks straight up. The Great
Charge is the iron-bound lid of a buried powder cask. The Whirlwind Snare is a bronze
spiral winding in to a small crystal. The Phantom Cage is a stone-framed pit under an
iron grate, with a cold light rising through the bars.

## Characters

Each character is skinned to at most two bones a vertex and has these clips: `idle`,
`walk`, `attack`, `die`, `land` (the comet landing), `stunned`, `airborne` and
`falling`. Orrin Vale also has `boulder_hurl`, `ground_slam` and `titanform`. The
files are at game size already, so they need no scaling.

Three units have a special move of their own:

- **Vaulter, `leap`.** A short plant of the pole, a tucked forward somersault and a
  landing crouch, played in place: the simulation carries the body up and over. The
  manifest gives `landMs`, the moment the feet touch, so the game can stretch the clip
  to meet the real landing.
- **Phasewalker, `blink`.** The pose it arrives in: folded small, snapping open and
  settling in 417 ms, the nearest whole frames to the 400 ms in which it cannot attack.
- **Tuskram, `charge`.** A low gallop with the head down, 500 ms a cycle.

Every clip starts at time 0 and lasts a whole number of frames at 24 a second. A walk,
a run or a charge also gives `strideTiles`: the ground one cycle covers, measured from
the soles of the skinned feet while the clip is baked. The game paces the clip by the
unit's real speed over that distance, so the feet do not slide. Flyers have no stride.

**Every walking unit has a `run`, and it is what the game plays when the unit moves.**
A unit has one speed in the game data, and the walks cover only a half to a quarter of
the ground the troops really cross, so with walks alone their feet slid. Each run is
timed to its unit's speed: the ground one cycle covers, divided by the cycle's length,
is that speed to within a hundredth or two, so the clip plays at its own pace.

| Unit           | Speed in tiles a second | Run cycle | Ground a cycle |
| -------------- | ----------------------- | --------- | -------------- |
| Kindling       | 3.0                     | 250 ms    | 0.75           |
| Glintshot      | 2.2                     | 417 ms    | 0.92           |
| Cragback       | 1.4                     | 583 ms    | 0.81           |
| Magpie         | 4.5                     | 333 ms    | 1.50           |
| Flarecaster    | 2.0                     | 417 ms    | 0.83           |
| Vaulter        | 2.6                     | 417 ms    | 1.08           |
| Phasewalker    | 2.8                     | 417 ms    | 1.16           |
| Colossus       | 1.1                     | 1,250 ms  | 1.38           |
| Tuskram        | 3.4                     | 500 ms    | 1.70           |
| Siege Tortoise | 1.4                     | 583 ms    | 0.82           |
| Orrin Vale     | 2.4                     | 500 ms    | 1.20           |

The Tuskram's run is its `charge`. The Colossus's run is its walk played quicker,
because its long tread already covers the ground. In a run a foot is on the ground for
a few frames and the leg sweeps back at an even rate in that time; the speeds and each
run's settings are the `SPEED` and `RUN` tables in `tools/assets/blender/unit_animate.py`.
If a speed changes in the game data, change it there, tune the swing until the script
prints the same speed for the run, and export the unit again. The walks stay in the
files; nothing in the rules uses them now.

The second batch of troops follows the same recipe: the Magpie is a bird-headed thief
with a loot sack and a hooked blade, the Flarecaster a stout fire mage with a caged flame
on a staff, the Vaulter a lean athlete with a pole taller than itself, and the
Phasewalker a masked mystic with a pair of phase blades. On the Flarecaster the team
colour takes the hat, robe and cape; on the others it is the cape, the bands or the sash.

### Creatures

![The six creatures outside the walls, with a Glintshot for scale](creatures.jpg)

From left to right: the Skywhale, the Siege Tortoise, the Colossus (with a Glintshot at
its feet for scale), the Mendwing, two Tuskrams and the Thunder Manta.

- **Colossus.** An armoured giant, taller than the walls. Its tabard and belt carry the
  team colour. It uses the troops' clips and attacks with both fists from overhead.
- **Tuskram.** A woolly ram-ox with heavy curled horns. Its blanket trim and head cloth
  carry the team colour. It attacks by dropping its head and driving forward.
- **Siege Tortoise.** Its whole shell is the team colour. It carries a howdah built by
  script: a timber deck with plank walls on a padded saddle, team cloths over the
  sides and Aether lamps on the front posts. The shell is one bone, so it never bends.
  It does not topple when it dies: its legs splay and the shell settles.
- **Thunder Manta.** Raised crescent wings with membranes hanging from them, team
  coloured underneath. Three glowing storm eggs hang under its belly in a bronze ring.
- **Mendwing.** A white moth that hovers upright and leans forward. Its wing bands
  carry the team colour and it carries a healing lamp. Its wings close behind its back.
- **Skywhale.** A deep, blunt sky fish in a bronze harness, with a broad team saddle
  cloth over its back and two Aether lamps.

The three flyers rest on the ground in their files, with the origin under the middle
of the body, so the game decides how high they fly. Their flying cycle is the clip
named `walk` and their hover is `idle`, so the game treats every unit alike. None of
the creatures has a special clip yet (charge, heal, breath).

A creature's joints cannot be read from a front and a side view alone. The helpers
`top_view.py`, `yaw_check.py`, `leg_centres.py` and `surface_probe.py` in
`tools/assets/blender/` draw it from above, measure how far it is turned from straight
ahead, find its legs and measure the surface where gear has to sit.

The character bodies are machine generated (Tencent Hunyuan3D-2, from our own concept
images). See [the licence log](../licences.md).

## Team colour

Poppy `#E2483F`, cobalt `#2F6FE4`, sunflower `#F5B81F` and orchid `#9A52D9`, always
paired with the player's emblem. Green and teal are never team colours: green is the
meadow and teal is Aether. On structures the team colour goes on banners, shields and
wall-post caps. Roofs are natural clay and do not carry it. On units it goes on one
clear cloth area each.

## Size

Measured with `tools/assets/model_stats.py` on the files in the repository:

- All 196 model files together are 15.0 MB, with no textures. The budget for the first
  download is 60 MB.
- The reference corner (six structures, the wall ring, the island with 43 trees and
  its bushes, mounds and rocks, and a raiding party of 41) is about 643,000 triangles
  at full detail, 405,000 at the middle level and 209,000 at the lowest. The budget is
  1.5 million.
- Drawn one model at a time, that corner would be about 1,000 draw calls, over the
  budget of 500. Drawn with copies of a model together (instancing), it is 98 with
  buildings at level 1 and 134 with every building at level 5. Walls, trees, mounds
  and troops must be instanced.
- A structure is 2,000 to 10,300 triangles with its level looks, a tree 2,100 to 2,900, a troop 6,000 to
  11,000 and Orrin Vale 15,500 at full detail. At the lightest level a troop is 1,450
  to 1,750 triangles, a wall arm 118 and a wall post 188. Structures save about a fifth
  and about 40% at their two lighter levels.
- A creature is 6,200 to 12,000 triangles at full detail and 1,560 to 2,340 at the
  lightest level.

## Known limits

- Austin answered "Good" when he was shown the style B corner on 28 November 2026. He
  has not yet seen the six creatures in the game.
- The creatures were generated from one three-quarter view each. The Siege Tortoise was
  generated in mid step, so its legs are not symmetric. The Thunder Manta's wings and
  the Mendwing's wings are stiff sheets. The Skywhale's shape is plain.
- The painting is denser than a playable base: bigger trees, taller houses, more
  clutter. The base keeps its lawn clear so that troops and buildings read cleanly.
- Character bodies are generated from one front view each, so backs are the model's
  guess, skin weights are automatic and long coats stretch at wide poses.
- Animation clips are procedural curves: no foot locking and no finger motion.
- The comparison frames are Blender previews. The game's own renderer sets the final
  light, sky and filter.
