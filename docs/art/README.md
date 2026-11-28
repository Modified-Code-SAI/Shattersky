# Art direction: Highmeadow and the reference corner

Shattersky looks like a painted storybook: chunky shapes, flat hand-picked colour, soft
toon light with cool shadows, and glowing Aether as the only magic light. The full style
guide is a living document: https://claude.ai/artifact/8SuZ76qrkm3DEv4bzvVhCC

![The Highmeadow style sheet: palette, team colours and silhouettes](style-sheet.png)

## Signature shapes

- **Keel roofs.** Roofs are built like upturned sky-ship hulls. The ridge beam sweeps up
  at both ends and finishes in a curl with a hanging Aether lantern.
- **Chunky chalkstone.** Footings and walls are fat, rounded blocks in warm cream, with a
  few cooler and mossier ones so a wall never looks stamped.
- **Bronze rings and floating shards.** Anything magical is a faceted crystal held or
  orbited by bronze rings.

Nothing is perfectly straight: towers lean, timbers bow, walls bulge a little.

## What the models carry

One tile is one metre. A model's origin is the centre of its footprint on the ground and
its front faces +Z. Scripted models have no textures: colour is painted per vertex
(`COLOR_0`) with soft occlusion and lighter edges baked in, and the game shader supplies
the lighting. The material name says what the shader should do.

| Material name   | What it holds                                     | What the shader does                                  |
| --------------- | ------------------------------------------------- | ----------------------------------------------------- |
| `sky_base`      | Painted colour                                    | Toon lighting                                         |
| `sky_team`      | A neutral grey value                              | Multiplies by the player's colour, then toon lighting |
| `sky_glow`      | Aether, lamps, lit windows, amber seams           | Emissive, feeds bloom                                 |
| `sky_metal`     | Bronze and iron                                   | Toon lighting plus one hard highlight                 |
| `sky_crystal`   | Star shards                                       | Faceted toon lighting, inner glow, a pale edge light  |
| `sky_water`     | Streams and waterfalls                            | Scrolling streaks                                     |
| `sky_cloud`     | Clouds                                            | Soft two-tone light, no dark band                     |
| `sky_unit`      | A character's flattened colour texture            | Toon lighting                                         |
| `sky_unit_team` | The same texture, grey where the team colour goes | Multiplies by the player's colour                     |

Moving parts are child nodes with the pivot at the joint. They are listed for each
structure in `apps/client/public/models/manifest.json`, together with the levels of
detail, the animation clips and the moment each attack lands.

## Light and shading

The preview renders use this recipe (`toon_material` in `tools/assets/blender/sky_kit.py`),
and the game shader should match it.

1. Three soft bands of light, with eased edges: shadow, mid and light.
2. Shadows are cool and coloured, never grey or black. The painted colour is multiplied
   by these linear tints: shadow (0.36, 0.40, 0.72), mid (0.78, 0.80, 0.92), light
   (1.02, 0.98, 0.88).
3. A low-frequency noise nudges the band position so edges look brushed.
4. A thin warm rim, toward (1.0, 0.93, 0.78), only where the surface is already lit.
5. One warm sun from the side, colour (1.0, 0.93, 0.78), and a cool sky fill,
   colour (0.62, 0.78, 1.0) at about 40%.
6. Aether is the only local light. Lamps, crystals and windows bloom.
7. Clouds stay airy: white tops, lilac undersides, no dark band.
8. No ink outlines. Shapes separate by value and colour.

## Team colour

Poppy `#E2483F`, cobalt `#2F6FE4`, sunflower `#F5B81F` and orchid `#9A52D9`, always
paired with the player's emblem. Green and teal are never team colours: green is the
meadow and teal is Aether. On structures the team colour goes on roofs, hoods, banners,
shields and wall-post caps. On units it goes on one clear cloth area each.

## Known limits

- The look is waiting for Austin's approval.
- Character bodies are generated from one front view each, so backs are the model's guess,
  skin weights are automatic and long coats stretch at wide poses.
- Animation clips are procedural curves: no foot locking and no finger motion.
- Unit textures are WebP, not KTX2 yet, and their atlases are still the generator's
  fragmented layout.
- The lighter levels of detail for structures save about 30% and 50% of the triangles.
- The frames so far are Blender previews. The in-game check needs the renderer.
