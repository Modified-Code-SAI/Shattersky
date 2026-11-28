"""Shattersky unit definitions: sizes, texture settings, scripted attachments and animation tuning.

Generated bodies come from Hunyuan3D. Everything that must be crisp, glowing or team-coloured is
modelled here by script and skinned rigidly to one bone: weapons, crag plates, rock gauntlets.
Attachment builders return a list of (bmesh, role, bone, smooth_angle) in rest-pose world space
(Z up, the character faces -Y, its left is +X).
"""
import math
import random

from mathutils import Vector

from sky_kit import (PAL as P, R, S, T, beam, box, crystal, grad_z, hx, icosphere, jitter, lathe, lay, mix, mottle,
                     mul, rock, sec_circle, sec_rect, sweep, tint, torus, transform)
from sky_parts import banner

UNITS = {
    # height (m), triangle budget, team hue window, min saturation, min value, min island (faces)
    "kindling": dict(height=1.05, tris=6000, team_hue="0.95,0.072", sat_min=0.74, val_min=0.42, min_island=70, tex=512),
    "glintshot": dict(height=1.70, tris=7000, team_hue="0.95,0.03", sat_min=0.72, val_min=0.50, min_island=60, tex=512),
    "cragback": dict(height=2.35, tris=10000, team_hue="0.95,0.03", sat_min=0.99, val_min=0.99, min_island=9999, tex=1024),
    "orrin": dict(height=2.70, tris=14000, team_hue="0.90,0.025", sat_min=0.62, val_min=0.22, min_island=80, tex=1024),
    # the next four troops: 0.6, 0.95, 1.0 and 0.95 tiles tall in the game, modelled at twice that
    "magpie": dict(height=1.20, tris=6000, team_hue="0.93,0.03", sat_min=0.60, val_min=0.22, min_island=60, tex=512),
    "flarecaster": dict(height=1.90, tris=7000, team_hue="0.955,0.075", sat_min=0.50, val_min=0.30, min_island=40, tex=512),
    "vaulter": dict(height=2.00, tris=7000, team_hue="0.95,0.03", sat_min=0.66, val_min=0.40, min_island=16, tex=512),
    "phasewalker": dict(height=1.90, tris=7000, team_hue="0.92,0.03", sat_min=0.50, val_min=0.22, min_island=40, tex=512),
    # the creature batch. Bodies that are not upright are cleaned to their longest side (max_dim) instead of a
    # height. They are generated from a three-quarter view, so some need turning to face -Y (rot_z), the Mendwing
    # is leaned forward (rot_x), and two are resized to the simulation's sizes (scale). All get --recenter.
    "colossus": dict(height=4.80, tris=12000, team_hue="0.95,0.03", sat_min=0.60, val_min=0.30, min_island=60, tex=1024),
    "tuskram": dict(max_dim=2.60, scale=0.87, tris=8000, team_hue="0.95,0.03", sat_min=0.60, val_min=0.30, min_island=40, tex=1024),
    "siegetortoise": dict(max_dim=4.00, rot_z=-74, tris=10000, team_hue="0.92,0.06", sat_min=0.42, val_min=0.14, min_island=30, tex=1024),
    "thundermanta": dict(max_dim=3.20, tris=6000, team_hue="0.86,0.04", sat_min=0.45, val_min=0.28, min_island=40, tex=1024),
    "mendwing": dict(max_dim=2.40, rot_x=20, scale=0.78, tris=6000, team_hue="0.93,0.06", sat_min=0.30, val_min=0.28, min_island=24, tex=1024),
    "skywhale": dict(max_dim=6.00, rot_z=90, tris=10000, team_hue="0.95,0.04", sat_min=0.55, val_min=0.28, min_island=40, tex=1024),
}


def _timber(bm):
    grad_z(bm, P["timber_lo"], P["timber_hi"])
    return bm


def kindling_parts(J):
    """A chunky mallet in the right fist."""
    h0, h1 = Vector(J["hand.R"][0]), Vector(J["hand.R"][1])
    fist = h0 + (h1 - h0) * 0.75
    a = fist + Vector((0.0, 0.07, -0.05))
    b = fist + Vector((0.0, -0.30, 0.26))
    parts = []
    handle = _timber(beam(a, b, 0.035, 0.035, 0.008))
    parts.append((handle, "base", "hand.R", 40))
    d = (b - a).normalized()
    head = box(0.20, 0.13, 0.13, bevel=0.03, seg=2)
    grad_z(head, P["timber"], P["timber_hi"])
    M = T(b.x, b.y, b.z) @ d.to_track_quat('Z', 'X').to_matrix().to_4x4() @ T(0, 0, -0.065)
    transform(head, M)
    parts.append((head, "base", "hand.R", 35))
    for sx in (-0.075, 0.075):
        band = box(0.03, 0.14, 0.14, bevel=0.01, seg=1, color=P["bronze"])
        transform(band, M @ T(sx, 0, -0.005))
        parts.append((band, "metal", "hand.R", 35))
    return parts


def glintshot_parts(J):
    """The glint-caster: a long light-rifle with an Aether lens, carried in the right hand."""
    h0, h1 = Vector(J["hand.R"][0]), Vector(J["hand.R"][1])
    fist = h0 + (h1 - h0) * 0.7
    back = fist + Vector((0.0, 0.26, 0.10))
    front = fist + Vector((0.0, -0.78, -0.10))
    d = (front - back).normalized()
    parts = []
    stock = _timber(sweep([back, back + d * 0.18, fist, fist + d * 0.30], sec_rect(0.05, 0.09, 0.012),
                          scale=lambda t: 1.25 - 0.45 * t, up=(1, 0, 0)))
    parts.append((stock, "base", "hand.R", 40))
    barrel = sweep([fist + d * 0.22, front], sec_circle(0.026, 8), color=P["bronze"])
    grad_z(barrel, P["bronze_lo"], P["bronze_hi"])
    parts.append((barrel, "metal", "hand.R", 50))
    Q = d.to_track_quat('Z', 'X').to_matrix().to_4x4()
    for k, rr in ((0.50, 0.045), (0.92, 0.055)):
        p = fist + d * ((front - fist).length * k)
        ring = torus(rr, 0.012, n=12, m=5, color=P["bronze_hi"])
        transform(ring, T(p.x, p.y, p.z) @ Q)
        parts.append((ring, "metal", "hand.R", 60))
    lens = crystal(0.05, 0.22, sides=6, tip=0.4, base_tip=0.3, seed=3, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    transform(lens, T(front.x, front.y, front.z) @ Q @ T(0, 0, -0.06))
    parts.append((lens, "glow", "hand.R", None))
    return parts


def cragback_parts(J):
    """Stone plates along the back and shoulders, and a team pennant on a pole."""
    rnd = random.Random(8)
    parts = []
    spots = [  # x, y, z, radius, bone
        (0.0, 0.24, 1.48, 0.36, "spine_03"), (-0.38, 0.18, 1.58, 0.28, "spine_03"), (0.38, 0.18, 1.58, 0.28, "spine_03"),
        (0.0, 0.30, 1.06, 0.30, "spine_01"), (-0.32, 0.22, 1.24, 0.24, "spine_02"), (0.32, 0.22, 1.24, 0.24, "spine_02"),
        (-0.72, -0.26, 1.76, 0.20, "clavicle.R"), (0.72, -0.26, 1.76, 0.20, "clavicle.L"),
    ]
    for i, (x, y, z, r, bone) in enumerate(spots):
        rk = rock(r, seed=60 + i, squash=(1.0, 0.62, 1.0), rough=0.30, sub=2)
        c = jitter(mix(P["stone_lo"], P["cliff_lo"], rnd.random()), rnd)
        grad_z(rk, mul(c, 0.72), mix(c, P["stone_moss"], 0.55))
        transform(rk, T(x, y, z) @ R('X', rnd.uniform(-12, 12)) @ R('Z', rnd.uniform(-20, 20)))
        parts.append((rk, "base", bone, None))
    pole = _timber(beam((0.20, 0.36, 1.40), (0.30, 0.56, 2.95), 0.045, 0.045, 0.01))
    parts.append((pole, "base", "spine_03", 40))
    flag = banner(0.42, 0.70, wave=0.05, split=True, nx=3, ny=6, seed=4)
    transform(flag, T(0.30, 0.56, 2.93) @ R('Z', 90) @ T(0.23, 0, 0))
    parts.append((flag, "team", "spine_03", 60))
    knob = icosphere(0.05, 1, color=P["bronze_hi"])
    transform(knob, T(0.30, 0.56, 2.97))
    parts.append((knob, "metal", "spine_03", 60))
    return parts


def orrin_parts(J):
    """Rock gauntlets with glowing amber seams on both forearms and fists."""
    rnd = random.Random(12)
    parts = []
    amber = hx("#FFB13B")
    amber_hi = hx("#FFE9A8")
    for side in ("L", "R"):
        f0, f1 = Vector(J[f"forearm.{side}"][0]), Vector(J[f"forearm.{side}"][1])
        h0, h1 = Vector(J[f"hand.{side}"][0]), Vector(J[f"hand.{side}"][1])
        axis = (f1 - f0)
        # glowing core along the lower forearm, wrapped by rock plates
        core = sweep([f0 + axis * 0.40, f1, h0 + (h1 - h0) * 0.6], sec_circle(0.15, 8), color=amber)
        grad_z(core, amber, amber_hi)
        parts.append((core, "glow", f"forearm.{side}", 60))
        side_v = axis.normalized().cross(Vector((0, 1, 0))).normalized()
        up_v = axis.normalized().cross(side_v).normalized()
        for i in range(7):
            t = 0.42 + 0.58 * (i % 4) / 3.0
            ang = rnd.uniform(0, 2 * math.pi) if i > 3 else i * math.pi / 2 + 0.4
            c = f0 + axis * t + (side_v * math.cos(ang) + up_v * math.sin(ang)) * 0.15
            rk = rock(rnd.uniform(0.14, 0.19), seed=90 + i + (0 if side == "L" else 20), squash=(1.0, 1.0, 1.25), rough=0.28, sub=2)
            col = jitter(mix(P["cliff_lo"], P["cliff"], rnd.random()), rnd)
            grad_z(rk, mul(col, 0.8), col)
            transform(rk, T(c.x, c.y, c.z) @ R('X', rnd.uniform(-25, 25)) @ R('Y', rnd.uniform(-25, 25)))
            parts.append((rk, "base", f"forearm.{side}", None))
        fist = h0 + (h1 - h0) * 0.65
        fr = rock(0.25, seed=70 if side == "L" else 71, squash=(1.0, 1.0, 1.0), rough=0.26, sub=2)
        col = jitter(mix(P["cliff_lo"], P["cliff"], 0.7), rnd)
        grad_z(fr, mul(col, 0.8), col)
        transform(fr, T(fist.x, fist.y, fist.z))
        parts.append((fr, "base", f"hand.{side}", None))
        for k in range(3):  # amber shards breaking through the knuckles
            sh = crystal(0.045, 0.20, sides=5, seed=k + (0 if side == "L" else 9), color_lo=amber, color_hi=amber_hi)
            ang = rnd.uniform(0, 360)
            transform(sh, T(fist.x, fist.y, fist.z) @ R('Z', ang) @ R('Y', rnd.uniform(40, 110)) @ T(0, 0, 0.16))
            parts.append((sh, "glow", f"hand.{side}", None))
    return parts


def _fist(J, side="R", k=0.75):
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


def _team_panel(sx, sy, sz):
    """A hanging cloth as a thin slab, so it shows from both sides. Grey values: the game tints it."""
    bm = box(sx, sy, sz, bevel=0.008, seg=1)
    grad_z(bm, P["team_value_lo"], P["team_value"])
    return bm


def siegetortoise_parts(J):
    """The howdah: a railed timber deck on struts over the top of the shell, big enough to carry a squad, hung with
    team cloths. The front posts carry Aether lamps. Everything rides on the one body bone, so it never bends."""
    parts = []
    B = "pelvis"
    cx, cy = 0.0, 0.40             # the middle of the deck, over the highest point of the shell
    zd = 2.68                      # underside of the deck: the shell peaks at 2.64
    hw, hl = 0.75, 0.95            # half the deck's width and length
    deck = box(2 * hw, 2 * hl, 0.10, bevel=0.025, seg=1)
    grad_z(deck, P["timber_lo"], P["timber"])
    transform(deck, T(cx, cy, zd))
    parts.append((deck, "base", B, 35))
    # A padded saddle carries the deck: an oval cushion that widens downward and is sunk into the top of the shell,
    # so only its sloping rim shows. Its rim follows the shell where the shell is about 2.1 to 2.3 high; the shell
    # falls away faster in front, so the cushion sits a little behind the deck's middle.
    z0 = 2.15
    pad = lathe([(1.0, 0.0), (0.86, zd - z0)], sides=20)
    grad_z(pad, mul(P["cloth_lo"], 0.78), P["cloth_lo"])
    transform(pad, T(cx, cy + 0.10, z0) @ S(0.98, 1.08, 1.0))
    parts.append((pad, "base", B, 50))
    zt = zd + 0.10                 # top of the deck
    post_h = 0.50
    wall_h = 0.34
    corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for sx, sy in corners:
        px, py = cx + sx * (hw - 0.06), cy + sy * (hl - 0.06)
        post = box(0.11, 0.11, post_h, bevel=0.02, seg=1)
        grad_z(post, P["timber_lo"], P["timber_hi"])
        transform(post, T(px, py, zt))
        parts.append((post, "base", B, 35))
        if sy < 0:                 # the front posts carry Aether lamps
            ring = torus(0.07, 0.016, n=10, m=4, color=P["bronze"])
            transform(ring, T(px, py, zt + post_h + 0.01))
            parts.append((ring, "metal", B, 60))
            lamp = icosphere(0.085, 2)
            grad_z(lamp, P["aether_dk"], P["aether_core"])
            transform(lamp, T(px, py, zt + post_h + 0.075))
            parts.append((lamp, "glow", B, 60))
        else:
            cap = lathe([(0.075, 0.0), (0.085, 0.03), (0.04, 0.09), (0.0, 0.12)], sides=8, color=P["bronze"])
            transform(cap, T(px, py, zt + post_h))
            parts.append((cap, "metal", B, 45))
    zr = zt + wall_h + 0.03        # the rail lies along the top of the plank walls
    for i in range(4):
        (ax, ay), (bx, by) = corners[i], corners[(i + 1) % 4]
        a = Vector((cx + ax * (hw - 0.06), cy + ay * (hl - 0.06), zr))
        b = Vector((cx + bx * (hw - 0.06), cy + by * (hl - 0.06), zr))
        parts.append((_timber(beam(a, b, 0.08, 0.07, 0.015)), "base", B, 40))
    for sx in (-1, 1):             # plank walls between the posts
        wall = box(0.05, 2 * hl - 0.22, wall_h, bevel=0.01, seg=1)
        grad_z(wall, P["timber_lo"], P["timber"])
        transform(wall, T(cx + sx * (hw - 0.06), cy, zt))
        parts.append((wall, "base", B, 35))
    for sy in (-1, 1):
        wall = box(2 * hw - 0.22, 0.05, wall_h, bevel=0.01, seg=1)
        grad_z(wall, P["timber_lo"], P["timber"])
        transform(wall, T(cx, cy + sy * (hl - 0.06), zt))
        parts.append((wall, "base", B, 35))
    # team cloths hang over the wall on each long side and at the back, down across the saddle
    drop = 0.72
    for sx in (-1, 1):
        side = _team_panel(0.03, 0.90, drop)
        transform(side, T(cx + sx * (hw + 0.005), cy, zr + 0.02 - drop))
        parts.append((side, "team", B, 35))
    back = _team_panel(0.80, 0.03, drop)
    transform(back, T(cx, cy + hl + 0.005, zr + 0.02 - drop))
    parts.append((back, "team", B, 35))
    return parts


def thundermanta_parts(J):
    """Three storm eggs slung under the belly in a bronze ring: what it drops on the walls below."""
    parts = []
    for i, (x, y, z) in enumerate(((0.0, -0.10, 0.42), (0.14, 0.10, 0.44), (-0.14, 0.10, 0.44))):
        egg = icosphere(1.0, 2)
        for v in egg.verts:
            v.co = Vector((v.co.x * 0.105, v.co.y * 0.105, v.co.z * 0.135))
        grad_z(egg, P["aether_dk"], P["aether_core"])
        transform(egg, T(x, y, z) @ R('X', 12 * (i - 1)))
        parts.append((egg, "glow", "pelvis", 60))
    ring = torus(0.25, 0.022, n=14, m=5, color=P["bronze"])
    transform(ring, T(0.0, 0.03, 0.53))
    parts.append((ring, "metal", "pelvis", 60))
    return parts


def mendwing_parts(J):
    """A healing lamp: a ball of Aether in a bronze ring, hanging under the body."""
    parts = []
    c = Vector((0.0, 0.20, 0.125))
    hook = beam((c.x, c.y, 0.30), (c.x, c.y, c.z + 0.09), 0.02, 0.02, 0.004, color=P["bronze_lo"])
    parts.append((hook, "metal", "tail_02", 40))
    ring = torus(0.105, 0.015, n=12, m=4, color=P["bronze_hi"])
    transform(ring, T(c.x, c.y, c.z) @ R('Y', 90))
    parts.append((ring, "metal", "tail_02", 60))
    orb = icosphere(0.082, 2)
    grad_z(orb, P["aether"], P["aether_core"])
    transform(orb, T(c.x, c.y, c.z))
    parts.append((orb, "glow", "tail_02", 60))
    return parts


def skywhale_parts(J):
    """A broad saddle cloth in the team colour over the back, bound in bronze, with an Aether lamp at each front
    corner. The profile is the whale's back, measured across the body a little above the skin."""
    parts = []
    cy, half = 0.10, 0.80
    prof = [(-1.30, 2.45), (-1.27, 2.62), (-1.20, 2.76), (-1.00, 3.21), (-0.80, 3.56), (-0.60, 3.80), (-0.40, 3.94),
            (-0.20, 3.97), (0.00, 4.00), (0.20, 4.00), (0.40, 3.97), (0.60, 3.89), (0.80, 3.77), (1.00, 3.52),
            (1.22, 3.20), (1.36, 2.95), (1.40, 2.62), (1.42, 2.45)]
    path = [Vector((x, cy, z)) for x, z in prof]
    cloth = sweep(path, sec_rect(0.03, 2 * half), up=(0, 1, 0))
    grad_z(cloth, P["team_value_lo"], P["team_value"], z0=2.4, z1=4.0)
    parts.append((cloth, "team", "pelvis", 60))
    for sy in (-1, 1):             # bronze binding along the front and back edges
        edge = sweep([q + Vector((0, sy * half, 0)) for q in path], sec_rect(0.05, 0.07, 0.01), up=(0, 1, 0), color=P["bronze"])
        parts.append((edge, "metal", "pelvis", 60))
    for sx in (-1, 1):
        lamp = icosphere(0.10, 2)
        grad_z(lamp, P["aether_dk"], P["aether_core"])
        transform(lamp, T(sx * 0.50, cy - half, 4.02))
        parts.append((lamp, "glow", "pelvis", 60))
        ring = torus(0.085, 0.018, n=10, m=4, color=P["bronze_hi"])
        transform(ring, T(sx * 0.50, cy - half, 3.96))
        parts.append((ring, "metal", "pelvis", 60))
    return parts


ATTACH = {"kindling": kindling_parts, "glintshot": glintshot_parts, "cragback": cragback_parts, "orrin": orrin_parts,
          "magpie": magpie_parts, "flarecaster": flarecaster_parts, "vaulter": vaulter_parts, "phasewalker": phasewalker_parts,
          "siegetortoise": siegetortoise_parts, "thundermanta": thundermanta_parts, "mendwing": mendwing_parts,
          "skywhale": skywhale_parts}
