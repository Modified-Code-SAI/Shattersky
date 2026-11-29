"""One-off: teach tools/assets/make_manifest.py the special clips (leap, blink, charge), the ground a walk or a
charge covers in one cycle (strideTiles) and the moment the leap lands (landMs). Both numbers are read from the
unit's file, where unit_animate.py wrote them.

  python manifest_clips.py <repository>
"""
import io
import os
import sys

p = os.path.join(sys.argv[1], "tools", "assets", "make_manifest.py")
s = io.open(p, encoding="utf-8").read()
assert "strideTiles" not in s
pairs = [
    ('''CLIPS = {"idle": "idle", "walk": "walk", "attack": "attack", "die": "die", "land": "land", "stunned": "stunned",
         "airborne": "airborne", "falling": "falling",
''',
     '''CLIPS = {"idle": "idle", "walk": "walk", "attack": "attack", "die": "die", "land": "land", "stunned": "stunned",
         "airborne": "airborne", "falling": "falling",
         # special moves: the Vaulter's leap, the Phasewalker's arrival out of a blink, the Tuskram's charging run
         "leap": "leap", "blink": "blink", "charge": "charge",
'''),
    ('''LOOPS = {"idle", "walk", "stunned", "airborne", "falling"}
''',
     '''LOOPS = {"idle", "walk", "stunned", "airborne", "falling", "charge"}
'''),
    ('''        by_name[anim.get("name", "")] = length
    clips = {}
''',
     '''        by_name[anim.get("name", "")] = length
    # unit_animate.py writes two things about clips into the file: the ground one cycle of a walk or a charge
    # covers, in tiles (sky_stride_<clip>), and the moment a leap's feet touch down, in seconds (sky_land_<clip>)
    stride, landing = {}, {}
    for node in doc.get("nodes", []):
        for key, value in (node.get("extras") or {}).items():
            if key.startswith("sky_stride_"):
                stride[key[len("sky_stride_"):]] = value
            elif key.startswith("sky_land_"):
                landing[key[len("sky_land_"):]] = value
    clips = {}
'''),
    ('''        if (stem, name) in HIT:
            entry["hitMs"] = round(by_name[name] * 1000 * HIT[(stem, name)])
''',
     '''        if (stem, name) in HIT:
            entry["hitMs"] = round(by_name[name] * 1000 * HIT[(stem, name)])
        if name in stride:
            entry["strideTiles"] = round(stride[name], 2)
        if name in landing:
            entry["landMs"] = round(landing[name] * 1000)
'''),
    ('''                "sky_metal, sky_crystal, sky_water, sky_cloud, sky_unit, sky_unit_team (grey, multiply by the "
                "player colour). Units are at game size and skinned to at most two bones a vertex. A structure's "
''',
     '''                "sky_metal, sky_crystal, sky_water, sky_cloud, sky_unit, sky_unit_team (grey, multiply by the "
                "player colour). Units are at game size and skinned to at most two bones a vertex. Every clip "
                "starts at time 0. A walk or a charge gives strideTiles, the ground one cycle covers, so the "
                "clip can be paced by the unit's speed; a leap gives landMs, the moment the feet touch. A structure's "
'''),
]
for a, b in pairs:
    assert s.count(a) == 1, a
    s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("make_manifest.py patched")
