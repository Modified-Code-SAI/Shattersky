"""One-off patch: match the renderer thread's conventions. Clips are named walk and die (were move and death), a
land clip is added, and skin weights use at most two bones a vertex."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def patch(name, pairs):
    p = os.path.join(D, name)
    s = open(p, encoding="utf-8").read()
    for a, b in pairs:
        if a not in s:
            raise SystemExit(f"{name}: anchor not found: {a[:70]}")
        s = s.replace(a, b)
    open(p, "w", encoding="utf-8", newline="\n").write(s)


LAND = '''def land(S, t, unit):
    """Comet landing: hits the ground in a deep crouch, then rises ready."""
    hit = 1.0 - ease(min(1.0, t / 0.55))
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (18 * hit, 0, 0), "spine_01": (16 * hit, 0, 0), "spine_02": (10 * hit, 0, 0), "head": (-14 * hit, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (20 * hit, -sign * 30 * hit, 0), "forearm" + side: (-30 * hit, 0, 0),
                   "thigh" + side: (-50 * hit, -sign * 8 * hit, 0), "shin" + side: (80 * hit, 0, 0), "foot" + side: (-28 * hit, 0, 0)})
    return pose, Vector((0, 0, -0.22 * S["pelvis_z"] * hit))


ATTACKS = {'''
patch("unit_animate.py", [
    ("ATTACKS = {", LAND),
    ("clips = {\"idle\": (idle, 48, True), \"move\": (move, MOVE_FRAMES[unit], True),", "clips = {\"idle\": (idle, 48, True), \"walk\": (move, MOVE_FRAMES[unit], True),"),
    ("\"death\": (death, 22, False),", "\"die\": (death, 22, False), \"land\": (land, 14, False),"),
    ("Clips for every unit: idle (loop), move (loop, in place), attack, death, and the looping states",
     "Clips for every unit, named as the renderer looks for them: idle (loop), walk (loop, in place), attack, die,\nland (the comet landing), and the looping states"),
])
patch("unit_rig.py", [
    ("    RJ.limit_influences(mesh)\n", "    RJ.limit_influences(mesh, 2)   # the renderer skins with at most two bones a vertex\n"),
])
patch("compose_corner.py", [("\"move\", ", "\"walk\", ")])
print("renderer conventions matched")
