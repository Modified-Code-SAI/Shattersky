"""One-off: a looping "run" clip for every walking unit, timed to its speed in the game data, so its feet hold
the ground. The walks cover a half to a quarter of the ground the troops really cross.

Each run is a gait with a short ground contact and a flight between steps. The contact lasts a whole number of
frames; the swing of the leg in that time sets the ground it covers, and is tuned until the measured stride
divided by the cycle's length is the unit's speed.
"""
import io
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "unit_animate.py")
s = io.open(p, encoding="utf-8").read()
assert "def run(" not in s

a = '''LEAP_LAND = 0.79   # the part of the leap clip at which the feet touch the ground
'''
b = '''# Movement speed of every walking unit in the game data, in tiles a second (from the balance thread, 28 November
# 2026: fixed, any later change stays within a tenth). A unit has one speed, so its run is the clip the game plays
# whenever it moves.
SPEED = {"kindling": 3.0, "glintshot": 2.2, "cragback": 1.4, "orrin": 2.4, "magpie": 4.5, "flarecaster": 2.0,
         "colossus": 1.1, "tuskram": 3.4, "vaulter": 2.6, "phasewalker": 2.8, "siegetortoise": 1.4}
# The run of each unit: frames in a cycle, frames a foot is on the ground, how far the leg swings each way while it
# is (degrees: this sets the ground covered, and was tuned until stride / cycle = SPEED), how far the knee folds
# in the air, the arm swing, the forward lean, and the height of the bound as a share of the body's height.
RUN = {
    "kindling": dict(frames=8, stance=2, swing=35.0, fold=75, arm=50, lean=18, bound=0.050),
    "glintshot": dict(frames=10, stance=3, swing=20.0, fold=62, arm=18, lean=11, bound=0.030),
    "cragback": dict(frames=14, stance=5, swing=17.0, fold=46, arm=22, lean=12, bound=0.022),
    "orrin": dict(frames=12, stance=4, swing=20.0, fold=56, arm=26, lean=10, bound=0.026),
    "magpie": dict(frames=8, stance=2, swing=46.0, fold=84, arm=44, lean=20, bound=0.050),
    "flarecaster": dict(frames=10, stance=3, swing=18.0, fold=50, arm=14, lean=8, bound=0.024),
    "vaulter": dict(frames=10, stance=3, swing=19.0, fold=66, arm=34, lean=12, bound=0.034),
    "phasewalker": dict(frames=10, stance=3, swing=25.0, fold=54, arm=14, lean=8, bound=0.022),
    "siegetortoise": dict(frames=14, stance=7, swing=33.0, fold=40, arm=0, lean=0, bound=0.010),
}
COLOSSUS_RUN_FRAMES = 29   # its walk already covers 1.32 tiles a cycle: played over 29 frames that is 1.1 a second


def run(S, t, unit):
    """A two-legged run. Each foot is on the ground for RUN["stance"] frames and sweeps from ahead of the body to
    behind it in that time; then the knee folds and the leg comes through while the other foot lands. Between the
    two contacts the body is in the air."""
    G = RUN[unit]
    p = 2 * pi * t
    f, A = G["stance"] / G["frames"], G["swing"]
    lean = G["lean"]
    pose = base_pose(S, t, breathe=0.0)
    add(pose, {"pelvis": (lean * 0.5, S["sway"] * 0.5 * sin(p), -8 * sin(p)),
               "spine_01": (lean * 0.6, 0, 4 * sin(p)), "spine_02": (lean * 0.3, 0, 6 * sin(p)),
               "spine_03": (0, 0, 5 * sin(p)), "neck": (-lean * 0.6, 0, -5 * sin(p)),
               "head": (-lean * 0.4 + 2 * cos(2 * p), 0, -4 * sin(p))})
    for side, ph in ((".L", 0.0), (".R", 0.5)):
        u = (t + ph + 1e-9) % 1.0
        if u < f:                       # planted: the leg sweeps from forward to back, nearly straight
            k = u / f
            thigh, fold, foot = -A * cos(pi * k), 8 + 10 * sin(pi * k), 12 * k
        else:                           # in the air: the heel kicks up behind and the knee drives through
            k = (u - f) / (1 - f)
            thigh = A * cos(pi * k) - 22 * sin(pi * k)
            fold, foot = 8 + G["fold"] * sin(pi * k) ** 0.8, -22 * sin(pi * k)
        add(pose, {"thigh" + side: (thigh, 0, 0), "shin" + side: (fold, 0, 0), "foot" + side: (foot, 0, 0)})
        arm = 2 * pi * (t + ph) + 1.5 * pi          # an arm goes back as the leg on its side comes forward
        sign = 1 if side == ".L" else -1
        add(pose, {"clavicle" + side: (0, 0, sign * 4 * sin(arm)),
                   "upperarm" + side: (-G["arm"] * sin(arm), 0, 0),
                   "forearm" + side: (-46 - 0.5 * G["arm"] * max(0.0, sin(arm)), 0, 0),
                   "hand" + side: (-8 * sin(arm - 0.5), 0, 0)})
    if unit == "kindling":              # the mallet held high, as in its walk
        pose["upperarm.R"] = (-135 + 12 * sin(2 * p), -S["arm_in"], 0)
        pose["forearm.R"] = (-30, 0, 0)
        pose["hand.R"] = (10 * sin(2 * p), 0, 0)
    if unit == "glintshot":             # the caster carried level
        pose["upperarm.R"] = (-12 - 5 * sin(2 * p), -S["arm_in"], 0)
        pose["forearm.R"] = (-28, 0, 0)
        pose["hand.R"] = (34, 0, 0)
    if unit in ("flarecaster", "vaulter"):   # a staff or a pole held steady in front, not pumped
        pose["upperarm.R"] = (-22 - 4 * sin(2 * p), -S["arm_in"], 0)
        pose["forearm.R"] = (-34, 0, 0)
        pose["hand.R"] = (0, 0, 0)
    # the body is lowest in the middle of each contact and highest in the middle of each flight
    rise = 0.5 - 0.5 * cos(4 * pi * (t - f / 2))
    return pose, Vector((0, 0, G["bound"] * S["h"] * rise))


LEAP_LAND = 0.79   # the part of the leap clip at which the feet touch the ground
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''def q_die(S, t, unit):
'''
b = '''def q_run(S, t, unit):
    """A four-legged hurry for a heavy body: the diagonal pairs of the walk, but each foot sweeps much further
    while it is planted, and the body barely rises."""
    G = RUN[unit]
    f, A = G["stance"] / G["frames"], G["swing"]
    pose = q_base(S, t, breathe=0.0)
    for (up, low, _), side, ph in ((HIND, ".L", 0.0), (FRONT, ".R", 0.0), (HIND, ".R", 0.5), (FRONT, ".L", 0.5)):
        u = (t + ph + 1e-9) % 1.0
        if u < f:
            ang, lift = -A * cos(pi * u / f), 0.0
        else:
            k = (u - f) / (1 - f)
            ang, lift = A * cos(pi * k), sin(pi * k)
        pose[up + side] = (ang, 0, 0)
        pose[low + side] = (G["fold"] * lift, 0, 0)
    p = 2 * pi * t
    add(pose, {"pelvis": (0, S["sway"] * 1.5 * sin(p), 0), "neck": (4 + 3 * sin(2 * p), 0, 0), "head": (2 * sin(2 * p + 0.6), 0, 0),
               "tail_01": (0, 0, 12 * sin(p))})
    return pose, Vector((0, 0, G["bound"] * S["h"] * abs(sin(p))))


def q_die(S, t, unit):
'''
assert s.count(a) == 1
s = s.replace(a, b, 1)

a = '''        if unit == "tuskram":
            clips["charge"] = (q_charge, 12, True)     # 500 ms a cycle
        return clips
'''
b = '''        if unit == "tuskram":
            clips["charge"] = (q_charge, 12, True)     # 500 ms a cycle; it is the Tuskram's run
        if unit in RUN:
            clips["run"] = (q_run, RUN[unit]["frames"], True)
        return clips
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''    if unit == "vaulter":
        clips["leap"] = (leap, 29, False)              # 1,208 ms, landing at 954
'''
b = '''    if unit in RUN:
        clips["run"] = (run, RUN[unit]["frames"], True)
    if unit == "colossus":
        clips["run"] = (move, COLOSSUS_RUN_FRAMES, True)   # the same heavy tread as its walk, quicker
    if unit == "vaulter":
        clips["leap"] = (leap, 29, False)              # 1,208 ms, landing at 954
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''STRIDE_CLIPS = ("walk", "charge")
'''
b = '''STRIDE_CLIPS = ("walk", "charge", "run")
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''    for name, metres in strides.items():
        rig["sky_stride_" + name] = round(metres * args.scale, 3)
        print(f"STRIDE {unit} {name}: {metres * args.scale:.2f} tiles a cycle")
'''
b = '''    for name, metres in strides.items():
        rig["sky_stride_" + name] = round(metres * args.scale, 3)
        frames = clip_table(unit)[name][1]
        pace = metres * args.scale / (frames / FPS)
        print(f"STRIDE {unit} {name}: {metres * args.scale:.3f} tiles a cycle of {frames} frames = {pace:.2f} tiles a second"
              + (f" (the unit moves at {SPEED[unit]})" if unit in SPEED else ""))
'''
assert s.count(a) == 1
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("unit_animate.py patched")
