"""One-off: write the joint files for the style B character bodies (read off work/ortho_b_sheet.png) and move the
Cragback's crag plates to its new back. First-look joint files are kept as rigs/v1/*.joints.json."""
import json
import os
import shutil

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RIGS = os.path.join(ART, "rigs")
os.makedirs(os.path.join(RIGS, "v1"), exist_ok=True)
for f in os.listdir(RIGS):
    if f.endswith(".joints.json") and not os.path.isfile(os.path.join(RIGS, "v1", f)):
        shutil.copy(os.path.join(RIGS, f), os.path.join(RIGS, "v1", f))


def chain(names, pts, parent, mirror=False):
    out = []
    for i, name in enumerate(names):
        b = {"name": name, "parent": parent if i == 0 else names[i - 1], "head": list(pts[i]), "tail": list(pts[i + 1])}
        if mirror:
            b["mirror"] = True
        out.append(b)
    return out


SPINE = ["pelvis", "spine_01", "spine_02", "spine_03", "neck", "head"]
ARM = ["clavicle.L", "upperarm.L", "forearm.L", "hand.L"]
LEG = ["thigh.L", "shin.L", "foot.L", "toe.L"]
UNITS = {
    "kindling": ("Kindling (style B), 1.05 m at authoring size.",
                 [(0, 0.02, 0.27), (0, 0.02, 0.36), (0, 0.02, 0.42), (0, 0.02, 0.48), (0, 0.02, 0.54), (0, 0.01, 0.61), (0, -0.01, 0.98)],
                 [(0.05, 0.02, 0.53), (0.18, 0.02, 0.52), (0.215, 0.03, 0.41), (0.21, 0.03, 0.33), (0.205, 0.03, 0.26)],
                 [(0.09, 0.02, 0.27), (0.11, 0.02, 0.18), (0.135, 0.03, 0.09), (0.14, -0.02, 0.03), (0.14, -0.05, 0.03)]),
    "glintshot": ("Glintshot (style B), 1.70 m at authoring size.",
                  [(0, 0.02, 0.84), (0, 0.02, 0.96), (0, 0.02, 1.08), (0, 0.02, 1.21), (0, 0.02, 1.36), (0, -0.01, 1.49), (0, -0.04, 1.68)],
                  [(0.05, 0.02, 1.38), (0.19, 0.02, 1.38), (0.25, 0.02, 1.03), (0.255, 0.0, 0.79), (0.255, -0.01, 0.67)],
                  [(0.07, 0.02, 0.84), (0.06, 0.02, 0.47), (0.056, 0.03, 0.12), (0.056, -0.07, 0.03), (0.056, -0.12, 0.03)]),
    "cragback": ("Cragback (style B), 2.35 m at authoring size. Hunched: the head sits forward of the chest.",
                 [(0, -0.08, 0.68), (0, -0.10, 0.88), (0, -0.13, 1.10), (0, -0.16, 1.32), (0, -0.20, 1.60), (0, -0.34, 1.85), (0, -0.44, 2.25)],
                 [(0.15, -0.22, 1.62), (0.62, -0.26, 1.66), (0.78, -0.31, 1.12), (0.68, -0.34, 0.86), (0.60, -0.36, 0.64)],
                 [(0.25, -0.06, 0.68), (0.32, -0.10, 0.42), (0.36, -0.03, 0.19), (0.36, -0.26, 0.06), (0.36, -0.36, 0.05)]),
    "orrin": ("Orrin Vale (style B), 2.70 m at authoring size.",
              [(0, 0.06, 0.90), (0, 0.06, 1.12), (0, 0.05, 1.38), (0, 0.04, 1.64), (0, 0.02, 1.95), (0, -0.04, 2.18), (0, -0.09, 2.65)],
              [(0.12, 0.02, 1.98), (0.52, 0.0, 1.98), (0.68, -0.06, 1.52), (0.655, -0.11, 1.26), (0.63, -0.15, 1.04)],
              [(0.20, 0.10, 0.90), (0.24, 0.11, 0.51), (0.27, 0.10, 0.19), (0.27, -0.12, 0.06), (0.27, -0.21, 0.05)]),
}
for name, (comment, spine, arm, leg) in UNITS.items():
    bones = [{"name": "root", "parent": None, "head": [0, 0, 0], "tail": [0, 0.2, 0], "deform": False}]
    bones += chain(SPINE, spine, "root")
    bones += chain(ARM, arm, "spine_03", mirror=True)
    bones += chain(LEG, leg, "pelvis", mirror=True)
    doc = {"comment": comment + " Blender space: Z up, faces -Y, left side +X. Read from the ortho render on 2026-11-27.", "bones": bones}
    json.dump(doc, open(os.path.join(RIGS, name + ".joints.json"), "w", encoding="utf-8"), indent=1)
    print("WROTE", name)

p = os.path.join(ART, "scripts", "sky_units.py")
s = open(p, encoding="utf-8").read()
old_a = s[s.index("    spots = [  # x, y, z, radius, bone"):s.index("    for i, (x, y, z, r, bone) in enumerate(spots):")]
new_a = '''    spots = [  # x, y, z, radius, bone
        (0.0, 0.24, 1.48, 0.36, "spine_03"), (-0.38, 0.18, 1.58, 0.28, "spine_03"), (0.38, 0.18, 1.58, 0.28, "spine_03"),
        (0.0, 0.30, 1.06, 0.30, "spine_01"), (-0.32, 0.22, 1.24, 0.24, "spine_02"), (0.32, 0.22, 1.24, 0.24, "spine_02"),
        (-0.72, -0.26, 1.76, 0.20, "clavicle.R"), (0.72, -0.26, 1.76, 0.20, "clavicle.L"),
    ]
'''
s = s.replace(old_a, new_a)
s = s.replace("pole = _timber(beam((0.20, 0.30, 1.15), (0.30, 0.52, 2.72), 0.045, 0.045, 0.01))",
              "pole = _timber(beam((0.20, 0.36, 1.40), (0.30, 0.56, 2.95), 0.045, 0.045, 0.01))")
s = s.replace("transform(flag, T(0.30, 0.52, 2.70) @ R('Z', 90) @ T(0.23, 0, 0))", "transform(flag, T(0.30, 0.56, 2.93) @ R('Z', 90) @ T(0.23, 0, 0))")
s = s.replace("transform(knob, T(0.30, 0.52, 2.74))", "transform(knob, T(0.30, 0.56, 2.97))")
open(p, "w", encoding="utf-8", newline="\n").write(s)
print("crag plates moved")
