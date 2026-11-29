"""One-off patch: clips for creatures. The four-legged ones (Tuskram, Siege Tortoise) and the flyers (Thunder Manta,
Mendwing, Skywhale) get their own idle, walk, attack, die, land, stunned, airborne and falling, under the same names
the renderer looks for (the flying cycle is "walk"). The Colossus is two-legged and uses the troop clips, slow and
heavy. Bone names reuse the troop names so the baking and export code is shared: front legs and wings are
upperarm / forearm / hand, hind legs are thigh / shin / foot, the body runs pelvis, spine_01..03, neck, head."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def patch(name, pairs):
    p = os.path.join(D, name)
    s = open(p, encoding="utf-8").read()
    for a, b in pairs:
        if a not in s:
            raise SystemExit(f"{name}: anchor not found: {a[:70]}")
        s = s.replace(a, b, 1)
    open(p, "w", encoding="utf-8", newline="\n").write(s)


CREATURES = '''# ----------------------------------------------------------------------------- four-legged creatures
QUADS = {"tuskram", "siegetortoise"}
FLYERS = {"thundermanta", "mendwing", "skywhale"}
CREATURE_ATTACK = {"tuskram": 24, "siegetortoise": 36, "thundermanta": 28, "mendwing": 28, "skywhale": 40}
FRONT, HIND = ("upperarm", "forearm", "hand"), ("thigh", "shin", "foot")


def q_base(S, t=0.0, breathe=1.0):
    p = 2 * pi * t
    pose = {"spine_02": (1.2 * sin(p) * breathe, 0, 0), "neck": (2.0 * sin(p) * breathe, 0, 0)}
    for i in (1, 2):
        pose[f"tail_0{i}"] = (0, 0, 8 * sin(p - i * 0.8) * breathe)
    return pose


def q_idle(S, t, unit):
    p = 2 * pi * t
    pose = q_base(S, t)
    add(pose, {"head": (3 * sin(p * 2), 0, 4 * sin(p)), "neck": (0, 0, 3 * sin(p))})
    return pose, Vector((0, 0, 0.008 * S["h"] * sin(p)))


def q_walk(S, t, unit):
    """Diagonal gait: the left hind leg moves with the right front leg. A lifted leg folds at its lower joint."""
    p = 2 * pi * t
    A = S["stride"]
    pose = q_base(S, t, breathe=0.3)
    for (up, low, _), side, ph in ((HIND, ".L", 0.0), (FRONT, ".R", 0.0), (HIND, ".R", pi), (FRONT, ".L", pi)):
        swing = sin(p + ph)
        lift = max(0.0, cos(p + ph))
        pose[up + side] = (-A * swing, 0, 0)
        pose[low + side] = (A * 0.9 * lift, 0, 0)
    add(pose, {"pelvis": (0, S["sway"] * sin(p), 0), "neck": (S["lean"] * 0.3 * sin(2 * p), 0, 0), "head": (2 * sin(2 * p + 0.6), 0, 0)})
    return pose, Vector((0, 0, S["bounce"] * S["h"] * abs(sin(p))))


def q_attack(S, t, unit):
    """Rears back with the head low, then drives forward and up: a butt for the Tuskram, a snap for the Tortoise."""
    wind = bump(t, 0.0, 0.30, 0.50)
    strike = hold(t, 0.38, 0.52, 0.66, 1.0)
    pose = q_base(S, 0, 0)
    add(pose, {"pelvis": (6 * wind - 8 * strike, 0, 0), "spine_02": (4 * wind - 6 * strike, 0, 0),
               "neck": (22 * wind - 26 * strike, 0, 0), "head": (16 * wind - 20 * strike, 0, 0)})
    for side in (".L", ".R"):
        add(pose, {"upperarm" + side: (14 * wind - 26 * strike, 0, 0), "forearm" + side: (10 * strike, 0, 0),
                   "thigh" + side: (-10 * wind + 22 * strike, 0, 0), "shin" + side: (8 * wind, 0, 0)})
    h = S["h"]
    return pose, Vector((0, 0.10 * h * wind - 0.22 * h * strike, -0.04 * h * wind))


def q_die(S, t, unit):
    """Topples onto its side."""
    fall = ease(min(1.0, t / 0.6))
    hit = bump(t, 0.0, 0.15, 0.40)
    pose = q_base(S, 0, 0)
    add(pose, {"pelvis": (0, 84 * fall, 0), "neck": (-20 * hit + 14 * fall, 0, 10 * fall), "head": (10 * fall, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (-16 * fall, 0, 0), "thigh" + side: (12 * fall, 0, 0)})
        if sign > 0:
            add(pose, {"forearm" + side: (20 * fall, 0, 0), "shin" + side: (18 * fall, 0, 0)})
    h = S["h"]
    return pose, Vector((0.25 * h * fall, 0, -(S["pelvis_z"] - S["half_w"]) * fall ** 1.6 + 0.04 * h * hit))


def q_land(S, t, unit):
    hit = 1.0 - ease(min(1.0, t / 0.55))
    pose = q_base(S, 0, 0)
    add(pose, {"neck": (14 * hit, 0, 0)})
    for side in (".L", ".R"):
        add(pose, {"upperarm" + side: (-22 * hit, 0, 0), "forearm" + side: (38 * hit, 0, 0), "thigh" + side: (-26 * hit, 0, 0), "shin" + side: (44 * hit, 0, 0)})
    return pose, Vector((0, 0, -0.22 * S["pelvis_z"] * hit))


def q_stunned(S, t, unit):
    p = 2 * pi * t
    pose = q_base(S, t, breathe=0.5)
    add(pose, {"pelvis": (0, 3 * sin(p), 0), "neck": (12 + 4 * sin(2 * p), 0, 12 * sin(p)), "head": (8, 6 * cos(p), 8 * sin(p + 0.8))})
    return pose, Vector((0.012 * S["h"] * sin(p), 0, 0))


def q_airborne(S, t, unit):
    p = 2 * pi * t
    pose = q_base(S, t, breathe=0.0)
    add(pose, {"pelvis": (-12 + 4 * sin(p), 6 * sin(p), 0), "neck": (-10, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        kick = sin(p + (0 if sign > 0 else pi))
        add(pose, {"upperarm" + side: (-30 + 16 * kick, -sign * 14, 0), "forearm" + side: (30 + 12 * kick, 0, 0),
                   "thigh" + side: (26 - 16 * kick, -sign * 12, 0), "shin" + side: (26 - 10 * kick, 0, 0)})
    return pose, Vector((0, 0, 0))


# ----------------------------------------------------------------------------- flyers
def f_base(S, t=0.0, amp=1.0):
    """Wing beat. A wing rolls about the body's length: up when its inner bone turns away from the ground, with the
    outer bones trailing a little behind, so the stroke travels out to the tip."""
    p = 2 * pi * t
    F = S["flap"] * amp
    pose = {"neck": (2 * sin(p), 0, 0)}
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = (0, -sign * F * sin(p), 0)
        pose["forearm" + side] = (0, -sign * F * 0.6 * sin(p - 0.7), 0)
        pose["hand" + side] = (0, -sign * F * 0.4 * sin(p - 1.2), 0)
    for i in (1, 2, 3):
        pose[f"tail_0{i}"] = (6 * sin(p - i * 0.7) * amp, 0, 3 * sin(p - i))
    return pose


def f_idle(S, t, unit):
    p = 2 * pi * t
    return f_base(S, t, amp=0.6), Vector((0, 0, -0.03 * S["h"] * sin(p)))


def f_fly(S, t, unit):
    p = 2 * pi * t
    pose = f_base(S, t, amp=1.0)
    add(pose, {"pelvis": (-4 + 2 * sin(p), 0, 0)})
    return pose, Vector((0, 0, -0.05 * S["h"] * sin(p)))


def f_attack(S, t, unit):
    """Lifts its wings and noses down to let go of its load (or its breath), then sweeps the wings down to climb."""
    wind = bump(t, 0.0, 0.34, 0.54)
    strike = hold(t, 0.40, 0.54, 0.70, 1.0)
    pose = {}
    F = S["flap"]
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = (0, -sign * (F * 1.1 * wind - F * 0.9 * strike), 0)
        pose["forearm" + side] = (0, -sign * (F * 0.7 * wind - F * 0.5 * strike), 0)
    add(pose, {"pelvis": (14 * wind - 6 * strike, 0, 0), "neck": (10 * wind - 14 * strike, 0, 0), "head": (-10 * strike, 0, 0),
               "tail_01": (-10 * wind + 8 * strike, 0, 0)})
    h = S["h"]
    return pose, Vector((0, -0.06 * h * strike, 0.06 * h * wind - 0.10 * h * strike))


def f_die(S, t, unit):
    """Wings fold up and it rolls nose down. The game drops it from the sky."""
    fall = ease(min(1.0, t / 0.7))
    hit = bump(t, 0.0, 0.15, 0.40)
    pose = {"pelvis": (46 * fall - 10 * hit, 36 * fall, 0), "neck": (-14 * hit + 10 * fall, 0, 0), "tail_01": (-20 * fall, 0, 0), "tail_02": (-16 * fall, 0, 0)}
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = (0, -sign * (62 * fall + 14 * hit), 0)
        pose["forearm" + side] = (0, -sign * 30 * fall, 0)
    return pose, Vector((0, 0, -0.20 * S["h"] * fall))


def f_land(S, t, unit):
    hit = 1.0 - ease(min(1.0, t / 0.55))
    pose = {"pelvis": (-10 * hit, 0, 0)}
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = (0, -sign * 46 * hit, 0)
        pose["forearm" + side] = (0, -sign * 20 * hit, 0)
    return pose, Vector((0, 0, -0.10 * S["h"] * hit))


def f_stunned(S, t, unit):
    p = 2 * pi * t
    pose = f_base(S, t, amp=0.25)
    add(pose, {"pelvis": (6 * sin(2 * p), 12 * sin(p), 0), "neck": (8, 0, 10 * sin(p))})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (0, sign * 14, 0)})
    return pose, Vector((0, 0, -0.03 * S["h"] * abs(sin(p))))


def f_airborne(S, t, unit):
    p = 2 * pi * t
    pose = f_base(S, t * 2, amp=0.5)
    add(pose, {"pelvis": (10 * sin(p), 16 * sin(p + 0.9), 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (0, -sign * 30, 0)})
    return pose, Vector((0, 0, 0))


def clip_table(unit):
    if unit in QUADS:
        return {"idle": (q_idle, 48, True), "walk": (q_walk, MOVE_FRAMES[unit], True), "attack": (q_attack, CREATURE_ATTACK[unit], False),
                "die": (q_die, 26, False), "land": (q_land, 14, False), "stunned": (q_stunned, 24, True),
                "airborne": (q_airborne, 16, True), "falling": (q_airborne, 16, True)}
    if unit in FLYERS:
        return {"idle": (f_idle, 48, True), "walk": (f_fly, MOVE_FRAMES[unit], True), "attack": (f_attack, CREATURE_ATTACK[unit], False),
                "die": (f_die, 26, False), "land": (f_land, 14, False), "stunned": (f_stunned, 24, True),
                "airborne": (f_airborne, 16, True), "falling": (f_airborne, 16, True)}
'''

patch("unit_animate.py", [
    ("def clip_table(unit):\n", CREATURES),
    ("    \"phasewalker\": dict(h=1.90, arm_in=3, bounce=0.020, stride=22, arm=12, lean=4, sway=2, tail=0),\n}",
     "    \"phasewalker\": dict(h=1.90, arm_in=3, bounce=0.020, stride=22, arm=12, lean=4, sway=2, tail=0),\n"
     "    \"colossus\": dict(h=4.80, arm_in=3, bounce=0.040, stride=18, arm=14, lean=5, sway=6, tail=0),\n"
     "    # creatures: flap is the wing beat in degrees, half_w half the body's width (it comes to rest on its side)\n"
     "    \"tuskram\": dict(h=2.00, arm_in=0, bounce=0.030, stride=26, arm=0, lean=8, sway=3, tail=0, flap=0, half_w=0.45),\n"
     "    \"siegetortoise\": dict(h=3.20, arm_in=0, bounce=0.012, stride=14, arm=0, lean=3, sway=2, tail=0, flap=0, half_w=1.0),\n"
     "    \"thundermanta\": dict(h=1.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=24, half_w=0.3),\n"
     "    \"mendwing\": dict(h=1.2, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=34, half_w=0.3),\n"
     "    \"skywhale\": dict(h=2.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=12, half_w=0.8),\n}"),
    ("\"magpie\": (attack_stab, 16), \"flarecaster\": (attack_cast, 30), \"vaulter\": (attack_thrust, 22), \"phasewalker\": (attack_stab, 20)}",
     "\"magpie\": (attack_stab, 16), \"flarecaster\": (attack_cast, 30), \"vaulter\": (attack_thrust, 22), \"phasewalker\": (attack_stab, 20),\n"
     "           \"colossus\": (attack_cragback, 44)}"),
    ("\"magpie\": 10, \"flarecaster\": 22, \"vaulter\": 16, \"phasewalker\": 20}",
     "\"magpie\": 10, \"flarecaster\": 22, \"vaulter\": 16, \"phasewalker\": 20,\n"
     "               \"colossus\": 40, \"tuskram\": 16, \"siegetortoise\": 44, \"thundermanta\": 36, \"mendwing\": 24, \"skywhale\": 48}"),
])
print("creature clips added")
