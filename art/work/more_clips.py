"""One-off patch: three more clips for every unit (stunned, airborne, falling), all looping and in place."""
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "unit_animate.py")
s = open(p, encoding="utf-8").read()
NEW = '''# ----------------------------------------------------------------------------- states the simulation uses
def stunned(S, t, unit):
    """Dazed on its feet: swaying, head rolling, arms limp."""
    p = 2 * pi * t
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (4 * sin(p), 5 * cos(p), 0), "spine_01": (8 + 4 * sin(p), 4 * cos(p), 0), "spine_02": (6, 4 * cos(p + 0.5), 0),
               "neck": (10, 0, 8 * sin(p)), "head": (14 + 6 * sin(2 * p), 10 * cos(p), 12 * sin(p)),
               "upperarm.L": (6 * sin(p), 0, 0), "upperarm.R": (6 * sin(p + 1), 0, 0),
               "forearm.L": (-12, 0, 0), "forearm.R": (-12, 0, 0),
               "thigh.L": (-6, 0, 0), "shin.L": (12, 0, 0), "thigh.R": (-6, 0, 0), "shin.R": (12, 0, 0)})
    return pose, Vector((0.01 * S["h"] * sin(p), 0, -0.02 * S["h"]))


def airborne(S, t, unit):
    """Flung into the air: leaning back, arms and legs flailing. The game moves the body."""
    p = 2 * pi * t
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-14 + 6 * sin(p), 0, 8 * sin(p)), "spine_02": (-8, 0, 0), "head": (-10, 0, 0)})
    for side, sign, ph in ((".L", 1, 0.0), (".R", -1, pi)):
        add(pose, {"upperarm" + side: (-60 + 30 * sin(p + ph), -sign * 50, 0), "forearm" + side: (-40 + 20 * sin(p + ph + 1), 0, 0),
                   "thigh" + side: (-35 + 25 * sin(p + ph + pi), -sign * 8, 0), "shin" + side: (50 + 20 * sin(p + ph), 0, 0)})
    return pose, Vector((0, 0, 0))


def falling(S, t, unit):
    """Dropping off the island edge: pitched forward, arms thrown up, legs trailing."""
    p = 2 * pi * t
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (30 + 10 * sin(p), 0, 12 * sin(p)), "spine_02": (10, 0, 0), "neck": (-20, 0, 0), "head": (-16, 0, 0)})
    for side, sign, ph in ((".L", 1, 0.0), (".R", -1, pi)):
        add(pose, {"upperarm" + side: (-150 + 14 * sin(2 * p + ph), -sign * 30, 0), "forearm" + side: (-20 + 10 * sin(2 * p + ph), 0, 0),
                   "thigh" + side: (-20 + 14 * sin(2 * p + ph + pi), -sign * 10, 0), "shin" + side: (60 + 14 * sin(2 * p + ph), 0, 0)})
    return pose, Vector((0, 0, 0))


ATTACKS = {'''
if "def stunned(" in s:
    raise SystemExit("already patched")
a = "ATTACKS = {"
b = "\"attack\": (ATTACKS[unit][0], ATTACKS[unit][1], False), \"death\": (death, 22, False)}"
if a not in s or b not in s:
    raise SystemExit("anchor not found")
s = s.replace(a, NEW, 1)
s = s.replace(b, "\"attack\": (ATTACKS[unit][0], ATTACKS[unit][1], False), \"death\": (death, 22, False),\n"
                 "             \"stunned\": (stunned, 24, True), \"airborne\": (airborne, 16, True), \"falling\": (falling, 16, True)}", 1)
s = s.replace("Clips for every unit: idle (loop), move (loop, in place), attack, death.",
              "Clips for every unit: idle (loop), move (loop, in place), attack, death, and the looping states\nstunned, airborne and falling.", 1)
open(p, "w", encoding="utf-8", newline="\n").write(s)
print("clips added")
