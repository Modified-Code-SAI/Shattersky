"""One-off: write the joint files for the creature batch, read off their gridded views
(work/units/<name>_ortho.png, <name>_top.png) and the leg positions printed by leg_centres.py.

Bone names follow the troops, so the clip code can drive every body the same way:
  pelvis (at the rear on four-legged bodies, mid-body on flyers), spine_01..03 toward the front, neck, head;
  front legs or wings = upperarm / forearm / hand; hind legs = thigh / shin / foot; tail_01..03.
Blender space: Z up, the body faces -Y, its left side is +X, metres at authoring size (twice game size).
"""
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


def sided(names, side):
    return [n + side for n in names]


ROOT = {"name": "root", "parent": None, "head": [0, 0, 0], "tail": [0, 0.2, 0], "deform": False}
SPINE = ["pelvis", "spine_01", "spine_02", "spine_03", "neck", "head"]
ARM = ["clavicle", "upperarm", "forearm", "hand"]
LEG = ["thigh", "shin", "foot", "toe"]
FRONT = ["upperarm", "forearm", "hand"]
HIND = ["thigh", "shin", "foot"]
WING = ["upperarm", "forearm", "hand"]


def colossus():
    spine = [(0, 0.05, 2.00), (0, 0.05, 2.35), (0, 0.05, 2.75), (0, 0.05, 3.20), (0, 0.0, 3.85), (0, -0.10, 4.10), (0, -0.15, 4.75)]
    arm = [(0.25, 0.03, 3.78), (0.95, 0.03, 3.72), (1.36, 0.0, 2.95), (1.30, -0.08, 2.10), (1.08, -0.22, 1.62)]
    leg = [(0.50, 0.05, 1.95), (0.53, 0.03, 1.02), (0.54, 0.06, 0.28), (0.55, -0.30, 0.08), (0.55, -0.58, 0.08)]
    bones = [ROOT] + chain(SPINE, spine, "root")
    bones += chain(sided(ARM, ".L"), arm, "spine_03", mirror=True)
    bones += chain(sided(LEG, ".L"), leg, "pelvis", mirror=True)
    return "Colossus, 4.80 m at authoring size. Short legs, long heavy arms held a little out.", bones


def tuskram():
    x = 0.04   # the body sits a little to its left of the origin
    spine = [(x, 0.75, 1.25), (x, 0.40, 1.22), (x, 0.05, 1.20), (x, -0.30, 1.22), (x, -0.56, 1.30), (x, -0.75, 1.47), (x, -1.08, 1.27)]
    fl = [(0.28, -0.42, 0.84), (0.28, -0.44, 0.46), (0.28, -0.56, 0.20), (0.28, -0.66, 0.03)]
    fr = [(-0.20, -0.38, 0.84), (-0.21, -0.39, 0.46), (-0.19, -0.52, 0.20), (-0.19, -0.60, 0.03)]
    hl = [(0.30, 0.78, 0.86), (0.31, 0.82, 0.54), (0.33, 0.80, 0.28), (0.34, 0.64, 0.03)]
    hr = [(-0.20, 0.80, 0.86), (-0.20, 0.85, 0.54), (-0.20, 0.86, 0.28), (-0.20, 0.72, 0.03)]
    bones = [ROOT] + chain(SPINE, spine, "root")
    bones += chain(sided(FRONT, ".L"), fl, "spine_03") + chain(sided(FRONT, ".R"), fr, "spine_03")
    bones += chain(sided(HIND, ".L"), hl, "pelvis") + chain(sided(HIND, ".R"), hr, "pelvis")
    return "Tuskram, 2.26 m long and 1.8 m at the shoulder at authoring size. The legs are written out a side, because the body is not quite symmetric.", bones


def siegetortoise():
    # The shell must not bend, so the whole body is one bone from the rear to the front of the shell.
    body = [(0, 1.30, 1.10), (0, -0.95, 1.05)]
    neck = [(0, -1.02, 1.00), (-0.12, -1.58, 1.62), (-0.20, -2.03, 1.76)]
    fl = [(0.66, -0.85, 0.75), (0.66, -0.92, 0.40), (0.65, -1.02, 0.14), (0.65, -1.32, 0.04)]
    fr = [(-0.60, -0.75, 0.72), (-1.04, -0.66, 0.36), (-0.98, -0.55, 0.15), (-0.92, -0.76, 0.04)]
    hl = [(0.72, 1.25, 0.75), (0.72, 1.35, 0.42), (0.70, 1.30, 0.16), (0.70, 0.98, 0.04)]
    hr = [(-0.78, 1.25, 0.75), (-0.80, 1.35, 0.42), (-0.82, 1.28, 0.16), (-0.84, 1.02, 0.04)]
    bones = [ROOT, {"name": "pelvis", "parent": "root", "head": list(body[0]), "tail": list(body[1])}]
    bones += chain(["neck", "head"], neck, "pelvis")
    bones += [{"name": "tail_01", "parent": "pelvis", "head": [0, 1.75, 0.95], "tail": [0, 2.05, 0.88]}]
    bones += chain(sided(FRONT, ".L"), fl, "pelvis") + chain(sided(FRONT, ".R"), fr, "pelvis")
    bones += chain(sided(HIND, ".L"), hl, "pelvis") + chain(sided(HIND, ".R"), hr, "pelvis")
    return "Siege Tortoise, 4.1 m long and 2.64 m to the top of the shell at authoring size. It was generated in mid step, so every leg is written out.", bones


def thundermanta():
    """Body in the middle, a fan-shaped head in front, a raised tail spike behind. Each wing is a raised crescent arm
    with a membrane hanging from it like a curtain: the arm is upperarm / forearm / hand, the curtain thigh / shin."""
    body = [(0, 0.25, 0.95), (0, -0.05, 0.95), (0, -0.35, 0.93), (0, -0.60, 0.90), (0, -1.02, 0.74)]
    bones = [ROOT] + chain(["pelvis", "spine_01", "neck", "head"], body, "root")
    bones += chain(["tail_01", "tail_02"], [(0, 0.42, 1.28), (0, 0.75, 1.50), (0, 1.07, 1.66)], "pelvis")
    arm = [(0.25, 0.42, 1.45), (0.85, 0.50, 1.62), (1.35, 0.30, 1.45), (1.57, 0.02, 0.92)]
    bones += chain(sided(WING, ".L"), arm, "pelvis", mirror=True)
    curtain = [(0.72, 0.55, 1.25), (0.88, 0.62, 0.62), (0.97, 0.69, 0.02)]
    bones += chain(["thigh.L", "shin.L"], curtain, "upperarm.L", mirror=True)
    return "Thunder Manta, 3.2 m across at authoring size, resting on the tips of its wing membranes.", bones


def mendwing():
    """An upright moth leaning forward. The wings are one sheet a side, hinged along the back."""
    body = [(0, 0.10, 0.75), (0, -0.02, 0.92), (0, -0.12, 1.05), (0, -0.20, 1.12), (0, -0.32, 1.40)]
    bones = [ROOT] + chain(["pelvis", "spine_01", "neck", "head"], body, "root")
    bones += chain(["tail_01", "tail_02"], [(0, 0.10, 0.75), (0, 0.15, 0.50), (0, 0.20, 0.28)], "pelvis")
    wing = [(0.06, -0.18, 1.16), (0.33, -0.20, 1.30), (0.62, -0.26, 1.44)]
    bones += chain(["upperarm.L", "forearm.L"], wing, "spine_01", mirror=True)
    leg = [(0.25, 0.14, 0.70), (0.27, 0.22, 0.42), (0.25, 0.29, 0.20), (0.25, 0.26, 0.02)]
    bones += chain(sided(HIND, ".L"), leg, "pelvis", mirror=True)
    return "Mendwing, 1.78 m tall and 1.34 m across at authoring size.", bones


def skywhale():
    """A deep, blunt body. The side frills along the rear half are its wings; the fins hanging under the chest
    are thigh / shin, so they can paddle."""
    front = [(0, 0.30, 2.20), (0, -0.40, 2.20), (0, -1.10, 2.18), (0, -1.70, 2.12), (0, -2.20, 2.05), (0, -2.95, 1.90)]
    bones = [ROOT] + chain(["pelvis", "spine_01", "spine_02", "neck", "head"], front, "root")
    bones += chain(["tail_01", "tail_02", "tail_03"], [(0, 0.30, 2.20), (0, 1.20, 2.20), (0, 2.10, 2.15), (0, 2.95, 2.10)], "pelvis")
    frill = [(1.05, 0.90, 2.00), (1.45, 0.80, 1.95), (1.72, 0.70, 1.90)]
    bones += chain(["upperarm.L", "forearm.L"], frill, "tail_01", mirror=True)
    fin = [(0.95, -0.30, 1.25), (1.20, -0.42, 0.65), (1.42, -0.55, 0.05)]
    bones += chain(["thigh.L", "shin.L"], fin, "spine_01", mirror=True)
    return "Skywhale, 6.0 m long, 3.5 m across and 3.95 m high at authoring size, resting on its fin tips.", bones


UNITS = {"colossus": colossus, "tuskram": tuskram, "siegetortoise": siegetortoise,
         "thundermanta": thundermanta, "mendwing": mendwing, "skywhale": skywhale}

only = sys.argv[1:]
for name, make in UNITS.items():
    if only and name not in only:
        continue
    comment, bones = make()
    doc = {"comment": comment + " Blender space: Z up, faces -Y, left side +X. Read from the gridded views on 2026-11-28.", "bones": bones}
    json.dump(doc, open(os.path.join(RIGS, name + ".joints.json"), "w", encoding="utf-8"), indent=1)
    print("WROTE", name, len(bones), "bones")
