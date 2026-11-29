"""One-off patch: the next four troops in the unit pipeline. Magpie (looter), Flarecaster (splash caster), Vaulter
(wall jumper) and Phasewalker (infiltrator). Adds their sizes and team-colour settings, their scripted gear, and their
animation style and attack clips. Sizes follow the simulation thread: 0.6, 0.95, 1.0 and 0.95 tiles tall in the game,
modelled at twice that."""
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


PARTS = '''def _fist(J, side="R", k=0.75):
    h0, h1 = Vector(J["hand." + side][0]), Vector(J["hand." + side][1])
    return h0 + (h1 - h0) * k


def magpie_parts(J):
    """A short hooked blade in the right hand and a bulging loot sack on the back."""
    parts = []
    fist = _fist(J)
    tip = fist + Vector((0.0, -0.34, 0.10))
    blade = sweep([fist + Vector((0, 0.04, -0.02)), fist + Vector((0, -0.16, 0.02)), tip], sec_rect(0.012, 0.06, 0.004),
                  scale=lambda t: 1.0 - 0.75 * t, up=(1, 0, 0), color=P["iron"])
    parts.append((blade, "metal", "hand.R", 40))
    guard = box(0.10, 0.03, 0.03, bevel=0.008, seg=1, color=P["bronze"])
    transform(guard, T(fist.x, fist.y - 0.03, fist.z - 0.012))
    parts.append((guard, "metal", "hand.R", 35))
    back = Vector(J["spine_03"][0]) + Vector((0.0, 0.20, 0.02))
    sack = icosphere(1.0, 2)
    for v in sack.verts:
        v.co = Vector((v.co.x * 0.20, v.co.y * 0.16, v.co.z * 0.24 * (1.0 + 0.25 * (v.co.z < 0))))
    grad_z(sack, P["cloth_lo"], P["cloth"])
    transform(sack, T(back.x, back.y, back.z))
    parts.append((sack, "base", "spine_03", 60))
    tie = torus(0.07, 0.016, n=10, m=4, color=P["rope"])
    transform(tie, T(back.x, back.y, back.z + 0.20))
    parts.append((tie, "base", "spine_03", 60))
    return parts


def flarecaster_parts(J):
    """A tall staff in the right hand with a bronze cage holding a ball of fire."""
    parts = []
    fist = _fist(J)
    foot = fist + Vector((0.0, -0.04, -0.62))
    top = fist + Vector((0.0, -0.10, 0.86))
    parts.append((_timber(beam(foot, top, 0.04, 0.04, 0.008)), "base", "hand.R", 40))
    d = (top - foot).normalized()
    Q = d.to_track_quat('Z', 'X').to_matrix().to_4x4()
    for k in (0.0, 0.10):
        ring = torus(0.085 - 0.2 * k, 0.014, n=12, m=5, color=P["bronze"])
        transform(ring, T(top.x, top.y, top.z + k) @ Q)
        parts.append((ring, "metal", "hand.R", 60))
    flame = lathe([(0.0, -0.06), (0.075, 0.0), (0.05, 0.10), (0.0, 0.22)], sides=8, cap_top=False, cap_bottom=False)
    grad_z(flame, P["aether_dk"], P["aether_core"])
    transform(flame, T(top.x, top.y, top.z + 0.04))
    parts.append((flame, "glow", "hand.R", 60))
    return parts


def vaulter_parts(J):
    """The vaulting pole: taller than its owner, bronze capped, carried upright in the right hand."""
    parts = []
    fist = _fist(J)
    foot = fist + Vector((0.0, -0.02, -0.80))
    top = fist + Vector((0.0, -0.06, 1.55))
    pole = _timber(beam(foot, top, 0.035, 0.035, 0.008))
    parts.append((pole, "base", "hand.R", 40))
    for p, r in ((foot, 0.03), (top, 0.03)):
        cap = lathe([(r, -0.05), (r + 0.008, 0.0), (r, 0.05)], sides=8, color=P["bronze"])
        transform(cap, T(p.x, p.y, p.z))
        parts.append((cap, "metal", "hand.R", 45))
    wrap = lathe([(0.026, -0.10), (0.03, 0.0), (0.026, 0.10)], sides=8, color=P["cloth"])
    transform(wrap, T(fist.x, fist.y - 0.035, fist.z + 0.02))
    parts.append((wrap, "base", "hand.R", 45))
    return parts


def phasewalker_parts(J):
    """A pair of phase blades: slim shards of Aether, one in each hand."""
    parts = []
    for side in ("R", "L"):
        fist = _fist(J, side)
        blade = crystal(0.035, 0.46, sides=4, tip=0.5, base_tip=0.12, seed=7, color_lo=P["aether_dk"], color_hi=P["aether_core"])
        d = Vector((0.0, -0.80, -0.60)).normalized()
        transform(blade, T(fist.x, fist.y, fist.z) @ d.to_track_quat('Z', 'X').to_matrix().to_4x4() @ T(0, 0, -0.04))
        parts.append((blade, "glow", "hand." + side, None))
        grip = torus(0.03, 0.01, n=8, m=4, color=P["bronze_hi"])
        transform(grip, T(fist.x, fist.y, fist.z))
        parts.append((grip, "metal", "hand." + side, 60))
    return parts


ATTACH = {"kindling": kindling_parts, "glintshot": glintshot_parts, "cragback": cragback_parts, "orrin": orrin_parts,
          "magpie": magpie_parts, "flarecaster": flarecaster_parts, "vaulter": vaulter_parts, "phasewalker": phasewalker_parts}
'''

ATTACKS = '''def attack_stab(S, t, unit):
    """A quick lunge and stab with the right hand (Magpie), or with both blades crossing (Phasewalker)."""
    wind = bump(t, 0.0, 0.22, 0.40)
    strike = hold(t, 0.30, 0.46, 0.62, 1.0)
    both = 1.0 if unit == "phasewalker" else 0.0
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (8 * strike, 0, 14 * wind - 20 * strike), "spine_01": (10 * strike, 0, 8 * wind - 10 * strike),
               "spine_02": (6 * strike, 0, 0), "head": (-6 * strike, 0, 8 * strike),
               "upperarm.R": (-30 * wind - 78 * strike, 0, 10 * wind), "forearm.R": (-70 * wind - 6 * strike, 0, 0),
               "hand.R": (20 * strike, 0, 0),
               "upperarm.L": (-(30 * wind + 70 * strike) * both + 20 * strike * (1 - both), 0, -8 * wind * both),
               "forearm.L": (-(60 * wind + 10 * strike) * both - 30 * strike * (1 - both), 0, 0),
               "thigh.L": (-26 * strike, 0, 0), "shin.L": (24 * strike, 0, 0), "thigh.R": (14 * strike, 0, 0)})
    return pose, Vector((0, -0.08 * strike, 0.03 * wind - 0.05 * strike))


def attack_cast(S, t, unit):
    """Raises the staff, then swings it down to throw the fire (Flarecaster)."""
    lift = hold(t, 0.0, 0.34, 0.46, 0.62)
    throw = hold(t, 0.44, 0.58, 0.74, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-4 * lift + 8 * throw, 0, 0), "spine_01": (-8 * lift + 14 * throw, 0, 0), "spine_02": (-8 * lift + 10 * throw, 0, 0),
               "head": (-12 * lift + 6 * throw, 0, 0),
               "upperarm.R": (-120 * lift - 60 * throw, 0, 0), "forearm.R": (-30 * lift - 14 * throw, 0, 0), "hand.R": (-16 * lift + 26 * throw, 0, 0),
               "upperarm.L": (-46 * lift - 50 * throw, 8, 0), "forearm.L": (-40 * lift - 20 * throw, 0, 0),
               "thigh.L": (-10 * throw, 0, 0), "shin.L": (10 * throw, 0, 0)})
    return pose, Vector((0, -0.03 * throw, 0.04 * lift - 0.02 * throw))


def attack_thrust(S, t, unit):
    """Plants a foot and drives the pole forward like a spear (Vaulter)."""
    wind = bump(t, 0.0, 0.26, 0.44)
    strike = hold(t, 0.34, 0.50, 0.66, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (6 * strike, 0, -18 * wind + 16 * strike), "spine_01": (6 * strike, 0, -10 * wind + 8 * strike), "spine_02": (8 * strike, 0, 0),
               "head": (-6 * strike, 0, 0),
               "upperarm.R": (20 * wind - 70 * strike, 0, 0), "forearm.R": (-50 * wind - 16 * strike, 0, 0), "hand.R": (40 * strike, 0, 0),
               "upperarm.L": (-40 * strike, 6, 0), "forearm.L": (-46 * strike, 0, 0),
               "thigh.L": (-30 * strike, 0, 0), "shin.L": (26 * strike, 0, 0), "thigh.R": (16 * strike, 0, 0)})
    return pose, Vector((0, -0.10 * strike, -0.05 * strike))


ATTACKS = {"kindling": (attack_kindling, 20), "glintshot": (attack_glintshot, 26), "cragback": (attack_cragback, 34), "orrin": (attack_orrin, 28),
           "magpie": (attack_stab, 16), "flarecaster": (attack_cast, 30), "vaulter": (attack_thrust, 22), "phasewalker": (attack_stab, 20)}
MOVE_FRAMES = {"kindling": 12, "glintshot": 20, "cragback": 30, "orrin": 26, "magpie": 10, "flarecaster": 22, "vaulter": 16, "phasewalker": 20}
'''

patch("sky_units.py", [
    ("    \"orrin\": dict(height=2.70, tris=14000, team_hue=\"0.90,0.025\", sat_min=0.62, val_min=0.22, min_island=80, tex=1024),\n}",
     "    \"orrin\": dict(height=2.70, tris=14000, team_hue=\"0.90,0.025\", sat_min=0.62, val_min=0.22, min_island=80, tex=1024),\n"
     "    # the next four troops: 0.6, 0.95, 1.0 and 0.95 tiles tall in the game, modelled at twice that\n"
     "    \"magpie\": dict(height=1.20, tris=6000, team_hue=\"0.95,0.03\", sat_min=0.70, val_min=0.40, min_island=60, tex=512),\n"
     "    \"flarecaster\": dict(height=1.90, tris=7000, team_hue=\"0.95,0.03\", sat_min=0.72, val_min=0.45, min_island=60, tex=512),\n"
     "    \"vaulter\": dict(height=2.00, tris=7000, team_hue=\"0.95,0.03\", sat_min=0.72, val_min=0.45, min_island=40, tex=512),\n"
     "    \"phasewalker\": dict(height=1.90, tris=7000, team_hue=\"0.92,0.03\", sat_min=0.55, val_min=0.25, min_island=60, tex=512),\n}"),
    ("ATTACH = {\"kindling\": kindling_parts, \"glintshot\": glintshot_parts, \"cragback\": cragback_parts, \"orrin\": orrin_parts}\n", PARTS),
])
patch("unit_animate.py", [
    ("    \"orrin\": dict(h=2.70, arm_in=3, bounce=0.045, stride=26, arm=22, lean=6, sway=5, tail=3),\n}",
     "    \"orrin\": dict(h=2.70, arm_in=3, bounce=0.045, stride=26, arm=22, lean=6, sway=5, tail=3),\n"
     "    \"magpie\": dict(h=1.20, arm_in=5, bounce=0.030, stride=38, arm=40, lean=14, sway=8, tail=0),\n"
     "    \"flarecaster\": dict(h=1.90, arm_in=4, bounce=0.030, stride=20, arm=14, lean=5, sway=4, tail=0),\n"
     "    \"vaulter\": dict(h=2.00, arm_in=3, bounce=0.040, stride=30, arm=30, lean=10, sway=5, tail=0),\n"
     "    \"phasewalker\": dict(h=1.90, arm_in=3, bounce=0.020, stride=22, arm=12, lean=4, sway=2, tail=0),\n}"),
    ("ATTACKS = {\"kindling\": (attack_kindling, 20), \"glintshot\": (attack_glintshot, 26), \"cragback\": (attack_cragback, 34), \"orrin\": (attack_orrin, 28)}\n"
     "MOVE_FRAMES = {\"kindling\": 12, \"glintshot\": 20, \"cragback\": 30, \"orrin\": 26}\n", ATTACKS),
])
print("four new troops added to the unit pipeline")
