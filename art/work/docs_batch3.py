"""One-off patch for the repository's docs (run from the repository root): looks by level and the traps."""
p = "docs/art/README.md"
s = open(p, encoding="utf-8").read()
a = "## Characters\n"
if a not in s:
    raise SystemExit("Characters heading not found")
new = """## Looks by level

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
`tools/assets/blender/sky_buildings.py` builds it. Walls and traps have no level looks.

## Traps

Traps are one tile and lie flat, about a tenth of a tile high, so a raider can overlook
them. The Snapmine is a bronze dish of teeth round an Aether core. The Launch Plate is a
sprung timber plate in a stone frame; its chevrons point to the front, which is the way
it throws.

"""
s = s.replace(a, new + a, 1)
open(p, "w", encoding="utf-8", newline="\n").write(s)

p = "docs/licences.md"
s = open(p, encoding="utf-8").read()
a = "Sky Dock, Research Spire, Wisp Lodge, wall post, wall arm, straight wall, gate"
if a not in s:
    raise SystemExit("licence row not found")
s = s.replace(a, "Sky Dock, Research Spire, Wisp Lodge, Snapmine, Launch Plate, wall post, wall arm, straight wall, gate", 1)
open(p, "w", encoding="utf-8", newline="\n").write(s)
print("docs updated for batch 3")
