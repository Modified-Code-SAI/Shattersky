"""One-off: write the joint files for the next four troops, read off their gridded front and side views
(work/units/<name>_ortho.png). Same bone names as the first troops, so the same clips drive them.
The Flarecaster's arms differ (its right arm is raised to the side), so its right arm is written out
instead of mirrored."""
import json
import os
import sys

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RIGS = os.path.join(ART, "rigs")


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
ARM_R = ["clavicle.R", "upperarm.R", "forearm.R", "hand.R"]
LEG = ["thigh.L", "shin.L", "foot.L", "toe.L"]
UNITS = {
    # name: (comment, spine, left arm, leg, right arm or None for a mirrored one)
    "magpie": ("Magpie, 1.20 m at authoring size.",
               [(0, -0.03, 0.52), (0, -0.03, 0.62), (0, -0.03, 0.72), (0, -0.04, 0.82), (0, -0.05, 0.93), (0, -0.07, 1.00), (0, -0.10, 1.19)],
               [(0.06, -0.04, 0.90), (0.20, -0.04, 0.89), (0.30, -0.05, 0.765), (0.35, -0.07, 0.675), (0.375, -0.08, 0.58)],
               [(0.10, -0.03, 0.52), (0.15, -0.04, 0.30), (0.165, -0.02, 0.08), (0.17, -0.10, 0.03), (0.17, -0.15, 0.03)], None),
    "flarecaster": ("Flarecaster, 1.90 m at authoring size with its hat. The body leans forward of the origin because of the cape.",
                    [(0, -0.10, 0.72), (0, -0.12, 0.86), (0, -0.14, 1.00), (0, -0.16, 1.14), (0, -0.18, 1.30), (0, -0.20, 1.42), (0, -0.22, 1.62)],
                    [(0.07, -0.17, 1.30), (0.24, -0.17, 1.28), (0.38, -0.20, 1.10), (0.45, -0.24, 0.95), (0.46, -0.27, 0.845)],
                    [(0.11, -0.10, 0.72), (0.12, -0.08, 0.38), (0.12, -0.05, 0.10), (0.12, -0.13, 0.03), (0.12, -0.19, 0.03)],
                    [(-0.07, -0.17, 1.30), (-0.24, -0.17, 1.28), (-0.31, -0.20, 1.20), (-0.43, -0.25, 1.11), (-0.50, -0.28, 1.07)]),
    "vaulter": ("Vaulter, 2.00 m at authoring size. Arms hang close to the body.",
                [(0, 0.02, 1.02), (0, 0.02, 1.14), (0, 0.01, 1.27), (0, 0.0, 1.40), (0, -0.01, 1.56), (0, -0.03, 1.70), (0, -0.06, 1.98)],
                [(0.06, 0.0, 1.56), (0.20, 0.0, 1.545), (0.275, -0.01, 1.25), (0.28, -0.03, 1.01), (0.27, -0.04, 0.84)],
                [(0.10, 0.03, 0.98), (0.125, 0.04, 0.50), (0.13, 0.08, 0.12), (0.13, -0.04, 0.04), (0.13, -0.11, 0.04)], None),
}
if os.path.isfile(os.path.join(ART, "work", "joints_phasewalker.json")):
    UNITS["phasewalker"] = tuple(json.load(open(os.path.join(ART, "work", "joints_phasewalker.json"), encoding="utf-8")))

only = sys.argv[1:]
for name, (comment, spine, arm, leg, arm_r) in UNITS.items():
    if only and name not in only:
        continue
    bones = [{"name": "root", "parent": None, "head": [0, 0, 0], "tail": [0, 0.2, 0], "deform": False}]
    bones += chain(SPINE, spine, "root")
    bones += chain(ARM, arm, "spine_03", mirror=arm_r is None)
    if arm_r is not None:
        bones += chain(ARM_R, arm_r, "spine_03")
    bones += chain(LEG, leg, "pelvis", mirror=True)
    doc = {"comment": comment + " Blender space: Z up, faces -Y, left side +X. Read from the ortho render on 2026-11-28.", "bones": bones}
    json.dump(doc, open(os.path.join(RIGS, name + ".joints.json"), "w", encoding="utf-8"), indent=1)
    print("WROTE", name)
