"""One-off patch: looks by level. Every building gets two add-on nodes, level_3 and level_5, which the game shows
once the building reaches that level (agreed with the renderer thread: same file, one node per step, inside the
footprint). Level 3 lights the corners: stone bollards with bronze caps and Aether lamps, and a bronze ring round the
top where the building has a clear top. Level 5 adds team standards at the front, floating Starshards at the back and
a crown of shards round the top."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")

HELPER = '''# ----------------------------------------------------------------------------- looks by level
def _dress(a, points=None, crown=None, crown_r=0.22):
    """Add the two level looks as nodes "level_3" and "level_5" (one node each: one more draw call per step).

    points: where the corner dressing stands, as (x, y) or (x, y, ground height); default is just inside the four
    corners of the footprint. Points with y < 0 are at the front. crown: (x, y, z) of a clear top to ring, if any.
    Everything stays inside the footprint and below the building's own top, so sizes in the manifest do not change.
    """
    fx, fy = a.footprint
    if points is None:
        px, py = fx / 2 - 0.14, fy / 2 - 0.14
        points = [(sx * px, sy * py) for sx in (-1, 1) for sy in (-1, 1)]
    n3 = a.node("level_3", (0, 0, 0))
    n5 = a.node("level_5", (0, 0, 0))
    rnd = random.Random(sum(ord(c) for c in a.name))
    for k, pt in enumerate(points):
        x, y = pt[0], pt[1]
        z0 = pt[2] if len(pt) > 2 else 0.0
        sx = 1 if x >= 0 else -1
        # level 3: a stone bollard with a bronze cap and an Aether lamp
        a.add(stone_block(0.20, 0.20, 0.34, rnd, "stone", "stone_hi", seg=1, bevel=0.2), "base", n3, T(x, y, z0), smooth=32)
        a.add(lathe([(0.11, 0.0), (0.12, 0.03), (0.05, 0.08)], sides=8, color=P["bronze"]), "metal", n3, T(x, y, z0 + 0.33), smooth=40)
        a.add(icosphere(0.055, 2, color=P["aether"]), "glow", n3, T(x, y, z0 + 0.45), smooth=60)
        if y < 0:   # level 5, front: a team standard rising from the bollard
            a.add(_timber(beam((x, y, z0 + 0.40), (x, y, z0 + 1.50), 0.05, 0.05, 0.01)), "base", n5)
            a.add(_timber(beam((x, y, z0 + 1.42), (x - sx * 0.30, y, z0 + 1.45), 0.035, 0.035, 0.008)), "base", n5)
            a.add(banner(0.24, 0.62, wave=0.04, split=True, nx=3, ny=5, seed=k + 11), "team", n5, T(x - sx * 0.17, y, z0 + 1.44), smooth=60)
            a.add(lathe([(0.03, 0.0), (0.05, 0.03), (0.0, 0.12)], sides=6, color=P["bronze_hi"]), "metal", n5, T(x, y, z0 + 1.50), smooth=40)
        else:       # level 5, back: a Starshard floating in a bronze ring
            sh = crystal(0.06, 0.26, sides=5, tip=0.38, base_tip=0.38, seed=k + 3, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
            a.add(sh, "crystal", n5, T(x, y, z0 + 0.60), smooth=None)
            a.add(torus(0.10, 0.014, n=10, m=4, color=P["bronze_hi"]), "metal", n5, T(x, y, z0 + 0.73) @ R('X', 70), smooth=60)
    if crown is not None:
        cx, cy, cz = crown
        ring = torus(crown_r, 0.028, n=18, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", n3, T(cx, cy, cz), smooth=60)
        for i in range(3):
            sh = crystal(0.05, 0.24, sides=5, tip=0.40, base_tip=0.40, seed=20 + i, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
            a.add(sh, "crystal", n5, T(cx, cy, cz) @ R('Z', 120 * i + 20) @ T(crown_r + 0.07, 0, -0.10) @ R('Y', 14), smooth=None)
        a.add(icosphere(0.045, 2, color=P["aether_core"]), "glow", n5, T(cx, cy, cz) @ R('Z', 80) @ T(crown_r + 0.07, 0, 0.06), smooth=60)


# ----------------------------------------------------------------------------- walls
'''

# builder name -> the _dress call placed just before its final "return a.finish("
CALLS = {
    "build_bolt_turret": "    _dress(a)\n",
    "build_watchspire": "    _dress(a)\n",
    "build_starheart": "    _dress(a)\n",
    "build_quarry": "    _dress(a, crown=(0.0, 0.05, 2.96), crown_r=0.26)\n",
    "build_stone_vault": "    _dress(a, points=[(-0.86, -1.38), (0.86, -1.38), (-0.86, 1.38), (0.86, 1.38)])\n",
    "build_war_hall": "    _dress(a)\n",
    "build_aether_well": "    _dress(a)\n",
    "build_aether_cistern": "    _dress(a, crown=(0.0, 0.0, 2.86), crown_r=0.24)\n",
    "build_shard_reliquary": "    _dress(a, points=[(-0.84, 0.84, 0.28), (0.84, 0.84, 0.28)], crown=(0.0, 0.0, 3.36), crown_r=0.20)\n",
    "build_invocation_forge": "    _dress(a)\n",
    "build_paragon_sanctum": "    _dress(a)\n",
    "build_garrison_hall": "    _dress(a)\n",
    "build_muster_field": "    _dress(a, points=[(-1.86, -0.90), (1.86, -0.90), (-1.86, 0.90), (1.86, 0.90)])\n",
    "build_sky_dock": "    _dress(a, points=[(-1.86, -1.86), (1.86, -1.86), (-1.58, 1.62, 0.44), (1.58, 1.62, 0.44)])\n",
    "build_research_spire": "    _dress(a)\n",
    "build_wisp_lodge": "    _dress(a)\n",
}

p = os.path.join(D, "sky_buildings.py")
s = open(p, encoding="utf-8").read()
anchor = "# ----------------------------------------------------------------------------- walls\n"
if anchor not in s:
    raise SystemExit("walls header not found")
s = s.replace(anchor, HELPER, 1)
for name, call in CALLS.items():
    i = s.find(f"def {name}(")
    if i < 0:
        raise SystemExit(f"{name} not found")
    j = s.find("    return a.finish(", i)
    nxt = s.find("\ndef ", i + 5)
    if j < 0 or (nxt > 0 and j > nxt):
        raise SystemExit(f"{name}: no finish found")
    s = s[:j] + call + s[j:]
# the Garrison Hall's own lamp post stood where a corner bollard goes
lamp = "    lamp_post(a, T(1.20, -1.16, 0) @ R('Z', 180), h=0.90)\n"
if lamp not in s:
    raise SystemExit("garrison lamp not found")
s = s.replace(lamp, "", 1)
open(p, "w", encoding="utf-8", newline="\n").write(s)
print("level looks added to", len(CALLS), "buildings")
