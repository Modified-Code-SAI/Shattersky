"""Shattersky building and wall builders. Each function returns a finished root object.

Footprints are in tiles (1 tile = 1 m) and every asset stays inside its footprint with a little
air around it. Front faces -Y. Moving parts are separate child nodes with their pivot at the joint:
  bolt_turret.head (yaw)   watchspire.head (yaw)     quarry.float (bob)
  starheart.crystal (bob / slow spin)   starheart.rings (spin)   stone_vault.fill_1..3 (show by fill level)
"""
import math
import random

from mathutils import Vector

from sky_kit import (PAL as P, R, S, T, Asset, beam, box, bulge, crystal, densify, grad_z, grid, hx, icosphere,
                     jitter, lathe, lay, lean, loft, mix, mottle, mul, new_bm, rock, sec_circle, sec_rect, sweep, tint,
                     torus, transform, wobble)
from sky_parts import (KeelRoof, accent_stones, add_barrel, add_shield, banner, bend_above, cap_roof, crate,
                       crystal_cluster, door, lamp_post, stone_block, stone_rect, stone_ring, wedge_deck, window)


import sky_parts as _SP  # noqa: E402  (read ROOF_ROLE at build time)


def _resample(profile, n):
    """Evenly re-sample a lathe profile to n rows so painting and wobble have vertices to work with."""
    zs = [z for _, z in profile]
    out = []
    for i in range(n):
        z = zs[0] + (zs[-1] - zs[0]) * i / (n - 1)
        for (r0, z0), (r1, z1) in zip(profile[:-1], profile[1:]):
            if z0 <= z <= z1 + 1e-9:
                t = 0 if z1 == z0 else (z - z0) / (z1 - z0)
                out.append((r0 + (r1 - r0) * t, z))
                break
    return out


def _radius_at(profile, z):
    for (r0, z0), (r1, z1) in zip(profile[:-1], profile[1:]):
        if z0 <= z <= z1:
            t = 0 if z1 == z0 else (z - z0) / (z1 - z0)
            return r0 + (r1 - r0) * t
    return profile[-1][0]


def _bezier(p0, p1, p2, n):
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    return [(1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t ** 2 * p2 for t in (i / n for i in range(n + 1))]


def _timber(bm):
    grad_z(bm, P["timber_lo"], P["timber_hi"])
    return bm


def _rope_swag(asset, pts, sag=0.08, r=0.018, node="root"):
    """Rope hanging between consecutive points."""
    for p0, p1 in zip(pts[:-1], pts[1:]):
        p0, p1 = Vector(p0), Vector(p1)
        mid = (p0 + p1) / 2 - Vector((0, 0, sag))
        rp = sweep(_bezier(p0, mid, p1, 5), sec_circle(r, 5), color=P["rope"])
        asset.add(rp, "base", node, smooth=60)


def _pennant(asset, M, w=0.26, h=0.55, node="root", seed=0):
    asset.add(banner(w, h, wave=0.04, split=True, nx=3, ny=5, seed=seed), "team", node, M, smooth=60)


def _plaster_box(w, d, h, z0=0.0, seed=0, taper=0.97):
    bm = box(w, d, h, bevel=0.05, seg=2, taper=taper, z0=z0)
    densify(bm, 0.32, passes=3)
    grad_z(bm, P["plaster_lo"], P["plaster"])
    mottle(bm, 0.07, 2.2, seed, hue=P["stone"])
    return bm


# ----------------------------------------------------------------------------- looks by level
def _dress(a, points=None, crown=None, crown_r=0.22):
    """Add the two level looks as nodes "level_3" and "level_5". Each node uses three materials at most (stone,
    metal and glow at level 3; metal, team cloth and crystal at level 5), so a step costs three draw calls.

    points: where the corner dressing stands, as (x, y) or (x, y, ground height); default is just inside the four
    corners of the footprint. Points with y < 0 are at the front. crown: (x, y, z) of a clear top to ring, if any.
    Everything stays inside the footprint and below the building's own top, so sizes in the manifest do not change.
    """
    fx, fy = a.footprint
    if points is None:
        px, py = fx / 2 - 0.14, fy / 2 - 0.14
        points = [(sx * px, sy * py) for sx in (-1, 1) for sy in (-1, 1)]
    n3 = a.node("level_3", (0, 0, 0))
    n5 = a.node("level_5", (0, 0, 0))
    rnd = random.Random(sum(ord(c) for c in a.name))
    for k, pt in enumerate(points):
        x, y = pt[0], pt[1]
        z0 = pt[2] if len(pt) > 2 else 0.0
        sx = 1 if x >= 0 else -1
        # level 3: a stone bollard with a bronze cap and an Aether lamp
        a.add(stone_block(0.20, 0.20, 0.34, rnd, "stone", "stone_hi", seg=1, bevel=0.2), "base", n3, T(x, y, z0), smooth=32)
        a.add(lathe([(0.11, 0.0), (0.12, 0.03), (0.05, 0.08)], sides=8, color=P["bronze"]), "metal", n3, T(x, y, z0 + 0.33), smooth=40)
        a.add(icosphere(0.055, 2, color=P["aether"]), "glow", n3, T(x, y, z0 + 0.45), smooth=60)
        if y < 0:   # level 5, front: a team standard rising from the bollard
            # the pole is bronze, not timber, so the whole step uses three materials (three draw calls) and no more
            pole = beam((x, y, z0 + 0.40), (x, y, z0 + 1.50), 0.045, 0.045, 0.01, color=P["bronze"])
            grad_z(pole, P["bronze_lo"], P["bronze_hi"])
            a.add(pole, "metal", n5)
            a.add(beam((x, y, z0 + 1.42), (x - sx * 0.30, y, z0 + 1.45), 0.03, 0.03, 0.008, color=P["bronze"]), "metal", n5)
            a.add(banner(0.24, 0.62, wave=0.04, split=True, nx=3, ny=5, seed=k + 11), "team", n5, T(x - sx * 0.17, y, z0 + 1.44), smooth=60)
            a.add(lathe([(0.03, 0.0), (0.05, 0.03), (0.0, 0.12)], sides=6, color=P["bronze_hi"]), "metal", n5, T(x, y, z0 + 1.50), smooth=40)
        else:       # level 5, back: a Starshard floating in a bronze ring
            sh = crystal(0.06, 0.26, sides=5, tip=0.38, base_tip=0.38, seed=k + 3, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
            a.add(sh, "crystal", n5, T(x, y, z0 + 0.60), smooth=None)
            a.add(torus(0.10, 0.014, n=10, m=4, color=P["bronze_hi"]), "metal", n5, T(x, y, z0 + 0.73) @ R('X', 70), smooth=60)
    if crown is not None:
        cx, cy, cz = crown
        ring = torus(crown_r, 0.028, n=18, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", n3, T(cx, cy, cz), smooth=60)
        for i in range(3):
            sh = crystal(0.05, 0.24, sides=5, tip=0.40, base_tip=0.40, seed=20 + i, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
            a.add(sh, "crystal", n5, T(cx, cy, cz) @ R('Z', 120 * i + 20) @ T(crown_r + 0.07, 0, -0.10) @ R('Y', 14), smooth=None)


# ----------------------------------------------------------------------------- walls
# Scale rule: doors are about one tile tall, so a person stands about 0.85 tile. Walls rise to about 1.3 tiles,
# just above head height for every troop except the giants.
WALL_COURSES = (0.34, 0.32, 0.31, 0.30)


def build_wall_post():
    a = Asset("wall_post", (1, 1), "wall")
    rnd = random.Random(3)
    z = 0.0
    for sx, sz in ((0.70, 0.36), (0.64, 0.33), (0.62, 0.32), (0.60, 0.31), (0.60, 0.28)):
        st = stone_block(sx, sx, sz, rnd, "stone", "stone_hi", seg=2, bevel=0.18)
        a.add(st, "base", "root", T(0, 0, z) @ R('Z', rnd.uniform(-4, 4)), smooth=32)
        z += sz - 0.015
    slab = stone_block(0.76, 0.76, 0.15, rnd, "stone_hi", "stone_hi", seg=1, bevel=0.3)
    a.add(slab, "base", "root", T(0, 0, z), smooth=32)
    z += 0.14
    cap = lathe([(0.30, 0.0), (0.32, 0.03), (0.10, 0.20), (0.0, 0.26)], sides=4, phase=math.pi / 4, cap_bottom=True, cap_top=False)
    grad_z(cap, (0.80, 0.80, 0.82), (1, 1, 1))
    a.add(cap, "team", "root", T(0, 0, z), smooth=None)
    knob = icosphere(0.055, 1, color=P["bronze_hi"])
    a.add(knob, "metal", "root", T(0, 0, z + 0.27), smooth=60)
    return a.finish()


def _wall_run(a, rnd, x0, x1, merlon=True):
    """Courses of running-bond blocks between x0 and x1, a cap slab and one battlement block."""
    z = 0.0
    length = x1 - x0
    for k, h in enumerate(WALL_COURSES):
        thick = 0.50 - 0.02 * k
        if length > 0.6 and k % 2 == 1:
            cuts = (x0, x0 + length * 0.25, x0 + length * 0.75, x1)
        elif length > 0.6:
            cuts = (x0, x0 + length * 0.5, x1)
        else:
            cuts = (x0, x1)
        for c0, c1 in zip(cuts[:-1], cuts[1:]):
            st = stone_block((c1 - c0) * 0.98, thick, h, rnd, seg=2, bevel=0.2)
            a.add(st, "base", "root", T((c0 + c1) / 2, rnd.uniform(-0.01, 0.01), z) @ R('Z', rnd.uniform(-1.5, 1.5)), smooth=32)
        z += h - 0.015
    slab = stone_block(length * 0.99, 0.56, 0.13, rnd, "stone_hi", "stone_hi", seg=1, bevel=0.3)
    a.add(slab, "base", "root", T((x0 + x1) / 2, 0, z), smooth=32)
    z += 0.12
    if merlon:
        m = stone_block(min(0.36, length * 0.8), 0.50, 0.22, rnd, "stone", "stone_hi", seg=2, bevel=0.2)
        a.add(m, "base", "root", T(x0 + min(0.25, length / 2), 0, z), smooth=32)


def build_wall_straight():
    """One full tile of wall running along X. Used where a wall tile has exactly two opposite neighbours."""
    a = Asset("wall_straight", (1, 1), "wall")
    _wall_run(a, random.Random(5), -0.5, 0.5)
    return a.finish()


def build_wall_arm():
    """Stub from a post to the tile edge (+X side). Place one per neighbouring wall tile, rotated."""
    a = Asset("wall_arm", (1, 1), "wall")
    _wall_run(a, random.Random(9), 0.23, 0.5, merlon=False)
    return a.finish()


def build_wall_gate():
    """Gate tile: wall runs along X, units pass along Y. Team curtain shows whose gate it is."""
    a = Asset("wall_gate", (1, 1), "wall")
    rnd = random.Random(21)
    top = 0.0
    for sx in (-1, 1):
        z = 0.0
        for w, h in ((0.22, 0.38), (0.21, 0.35), (0.21, 0.34), (0.20, 0.33), (0.20, 0.31)):
            st = stone_block(w, 0.56, h, rnd, seg=2, bevel=0.2)
            a.add(st, "base", "root", T(sx * 0.39, 0, z) @ R('Z', rnd.uniform(-3, 3)), smooth=32)
            z += h - 0.015
        top = z
    arch = _timber(beam((-0.5, 0, top + 0.02), (0.5, 0, top + 0.02), 0.56, 0.20, 0.03, sag=0.12, color=P["timber"], up=(0, 0, 1)))
    a.add(arch, "base")
    a.add(banner(0.40, 0.42, wave=0.03, split=True, nx=3, ny=4, seed=2), "team", "root", T(0, -0.30, top + 0.04), smooth=60)
    a.add(banner(0.40, 0.42, wave=0.03, split=True, nx=3, ny=4, seed=5), "team", "root", R('Z', 180) @ T(0, -0.30, top + 0.04), smooth=60)
    for sx in (-1, 1):
        a.add(icosphere(0.07, 2, color=P["aether"]), "glow", "root", T(sx * 0.375, 0, top + 0.34), smooth=60)
    return a.finish()


# ----------------------------------------------------------------------------- Bolt Turret (2 x 2)
def build_bolt_turret():
    a = Asset("bolt_turret", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.36, 0.34, seed=11)
    prof = _resample([(0.70, 0.0), (0.75, 0.30), (0.73, 0.85), (0.66, 1.20), (0.70, 1.31)], 9)
    drum = lathe(prof, sides=22, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    mottle(drum, 0.07, 2.4, 3, hue=P["stone"])
    wobble(drum, 0.012, 1.3, 5)
    a.add(drum, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.42, 1.05, 8, seed=5)
    stone_ring(a, 0.80, 13, 0.14, 0.20, z=1.17, seed=13)
    slit = box(0.09, 0.08, 0.34, bevel=0.01, seg=1, color=P["timber_dk"])
    a.add(slit, "base", "root", T(0, -0.72, 0.62), smooth=None)
    for i in range(6):
        ang = math.radians(30 + 60 * i)
        c, s = math.cos(ang), math.sin(ang)
        br = _timber(beam((c * 0.66, s * 0.66, 1.00), (c * 0.94, s * 0.94, 1.31), 0.09, 0.09, 0.02, sag=-0.05))
        a.add(br, "base")
    a.add(wedge_deck(0.25, 0.97, 1.30, 0.09, n=16, seed=2), "base", smooth=None)
    rim = torus(0.97, 0.03, n=22, m=6, color=P["bronze"])
    a.add(rim, "metal", "root", T(0, 0, 1.345), smooth=60)
    # low rope rail
    posts = []
    for i in range(8):
        ang = math.radians(22.5 + 45 * i)
        c, s = math.cos(ang) * 0.90, math.sin(ang) * 0.90
        a.add(_timber(beam((c, s, 1.38), (c * 1.04, s * 1.04, 1.66), 0.06, 0.06, 0.012)), "base")
        a.add(icosphere(0.04, 1, color=P["bronze_hi"]), "metal", "root", T(c * 1.04, s * 1.04, 1.68), smooth=60)
        posts.append((c * 1.04, s * 1.04, 1.62))
    _rope_swag(a, posts + [posts[0]], sag=0.09)
    for ang in (38, 142, 270):
        add_shield(a, R('Z', ang - 90) @ T(0, -0.765, 0.80) @ R('X', 4), r=0.21)

    # ---- rotating head
    zt = 1.39
    a.node("head", (0, 0, zt))
    tt = lathe([(0.40, zt), (0.42, zt + 0.05), (0.34, zt + 0.12), (0.0, zt + 0.12)], sides=18, color=P["bronze"])
    grad_z(tt, P["bronze_lo"], P["bronze_hi"])
    a.add(tt, "metal", "head", smooth=40)
    for sx in (-1, 1):
        ch = _timber(box(0.10, 0.62, 0.40, bevel=0.03, seg=1, taper=1.0, taper_y=0.72))
        a.add(ch, "base", "head", T(sx * 0.25, 0.06, zt + 0.10), smooth=30)
    zs = zt + 0.52
    stock = _timber(beam((0, 0.62, zs - 0.07), (0, -0.78, zs + 0.07), 0.17, 0.13, 0.03))
    a.add(stock, "base", "head", smooth=30)
    muzzle = lathe([(0.10, 0.0), (0.12, 0.03), (0.10, 0.10), (0.07, 0.12)], sides=10, color=P["bronze"])
    a.add(muzzle, "metal", "head", T(0, -0.70, zs + 0.06) @ R('X', 90), smooth=40)
    for sx in (-1, 1):
        limb = sweep(_bezier((0, -0.52, zs + 0.04), (sx * 0.48, -0.70, zs + 0.04), (sx * 0.74, -0.16, zs + 0.04), 9),
                     sec_rect(0.085, 0.12, 0.02), scale=lambda t: 1.0 - 0.45 * t, color=P["timber_hi"])
        grad_z(limb, P["timber"], P["timber_hi"])
        a.add(limb, "base", "head", smooth=40)
        a.add(icosphere(0.055, 1, color=P["bronze_hi"]), "metal", "head", T(sx * 0.74, -0.16, zs + 0.04), smooth=60)
        string = beam((sx * 0.74, -0.16, zs + 0.04), (0, 0.26, zs + 0.06), 0.022, 0.022, 0.0, color=P["rope"])
        a.add(string, "base", "head", smooth=None)
    bolt = crystal(0.065, 0.98, sides=5, tip=0.30, base_tip=0.10, seed=4, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(bolt, "glow", "head", T(0, 0.24, zs + 0.14) @ R('X', 90), smooth=None)
    a.add(icosphere(0.10, 2, color=P["aether"]), "glow", "head", T(0, 0.62, zs + 0.06), smooth=60)
    cage = torus(0.115, 0.018, n=12, m=5, color=P["bronze"])
    a.add(cage, "metal", "head", T(0, 0.62, zs + 0.06) @ R('Y', 90), smooth=60)
    hz = zt + 0.82
    for sx in (-1, 1):
        for y in (-0.10, 0.46):
            post = _timber(beam((sx * 0.25, y, zt + 0.42), (sx * 0.31, y, hz + 0.02), 0.05, 0.05, 0.01))
            a.add(post, "base", "head", smooth=30)
    hood = KeelRoof(1.02, 0.86, 0.32, sheer=0.36, prow=0.24, eave_lift=0.16, flare=0.10)
    hood.add_to(a, "head", T(0, 0.18, hz) @ R('Z', 90), rows=4, n_len=4, lap=0.03, seed=3, keel_ext=0.18, curl=0.09,
                lantern=False, keel_w=0.075)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Watchspire (2 x 2)
def build_watchspire():
    a = Asset("watchspire", (2, 2), "defense")
    stone_ring(a, 0.92, 10, 0.44, 0.36, seed=31)
    stone_ring(a, 0.80, 11, 0.30, 0.26, z=0.40, seed=32, phase=18)
    prof = _resample([(0.64, 0.0), (0.66, 0.50), (0.57, 1.70), (0.49, 3.00), (0.47, 3.55), (0.55, 3.86)], 16)
    shaft = lathe(prof, sides=18, square=0.18, cap_top=True, cap_bottom=False)
    grad_z(shaft, P["plaster_lo"], P["plaster"])
    mottle(shaft, 0.07, 1.8, 13, hue=P["stone"])
    wobble(shaft, 0.016, 0.9, 7)
    a.add(shaft, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.8, 3.3, 16, seed=8)
    for z, rr in ((1.62, 0.60), (2.95, 0.515)):
        belt = lathe([(rr, z), (rr + 0.045, z + 0.02), (rr + 0.045, z + 0.12), (rr, z + 0.14)], sides=18, square=0.18, cap_top=False, cap_bottom=False)
        a.add(_timber(belt), "base", smooth=40)
    door(a, T(0, -0.665, 0.0), w=0.44, h=0.82)
    window(a, T(0, -0.60, 2.05) @ R('X', 3), w=0.20, h=0.30)
    window(a, R('Z', 100) @ T(0, -0.58, 1.20) @ R('X', 3), w=0.20, h=0.30)
    window(a, R('Z', -110) @ T(0, -0.54, 2.55) @ R('X', 3), w=0.20, h=0.30)
    # lookout gallery
    zg = 3.86
    for i in range(8):
        ang = math.radians(45 * i)
        c, s = math.cos(ang), math.sin(ang)
        br = _timber(beam((c * 0.47, s * 0.47, zg - 0.48), (c * 0.92, s * 0.92, zg), 0.08, 0.08, 0.018, sag=-0.07))
        a.add(br, "base")
    a.add(wedge_deck(0.2, 0.96, zg, 0.09, n=16, seed=6), "base", smooth=None)
    posts = []
    for i in range(8):
        ang = math.radians(22.5 + 45 * i)
        c, s = math.cos(ang) * 0.88, math.sin(ang) * 0.88
        a.add(_timber(beam((c, s, zg + 0.08), (c * 1.03, s * 1.03, zg + 0.46), 0.06, 0.06, 0.012)), "base")
        posts.append((c * 1.03, s * 1.03, zg + 0.44))
    rail = torus(0.915, 0.03, n=16, m=5, color=P["timber_hi"])
    a.add(rail, "base", "root", T(0, 0, zg + 0.46), smooth=50)
    # belfry posts carrying the cap
    zc = zg + 1.12
    for i in range(4):
        ang = math.radians(45 + 90 * i)
        c, s = math.cos(ang), math.sin(ang)
        a.add(_timber(beam((c * 0.50, s * 0.50, zg + 0.08), (c * 0.62, s * 0.62, zc + 0.03), 0.09, 0.09, 0.02, sag=0.04, up=(c, s, 0))), "base")
    ringb = _timber(lathe([(0.60, zc - 0.02), (0.70, zc), (0.70, zc + 0.08), (0.60, zc + 0.10)], sides=16, cap_top=True, cap_bottom=True))
    a.add(ringb, "base", smooth=40)
    cap = cap_roof(0.80, 1.95, rows=7, lap=0.04, flare=0.20, sides=18, seed=12, power=1.45)   # inside the 2 x 2 footprint
    bend_above(cap, 1.95 * 0.50, 1.95, 46, direction=(0.85, -0.5))
    a.add(cap, _SP.ROOF_ROLE, "root", T(0, 0, zc + 0.06), smooth=45)
    # lantern hanging from the curled tip
    tb = new_bm()
    tv = tb.verts.new((0, 0, 1.95))
    bend_above(tb, 1.95 * 0.50, 1.95, 46, direction=(0.85, -0.5))
    tip = tv.co.copy()
    tb.free()
    tipw = tip + Vector((0, 0, zc + 0.06))
    a.add(box(0.02, 0.02, 0.22, bevel=0, color=P["bronze_lo"]), "metal", "root", T(tipw.x, tipw.y, tipw.z - 0.22), smooth=None)
    a.add(icosphere(0.09, 2, color=P["aether"]), "glow", "root", T(tipw.x, tipw.y, tipw.z - 0.30), smooth=60)
    a.add(lathe([(0.03, 0.0), (0.11, 0.02), (0.0, 0.12)], sides=8, color=P["bronze"]), "metal", "root", T(tipw.x, tipw.y, tipw.z - 0.23), smooth=40)
    # long team banner down the front
    a.add(_timber(beam((-0.30, -0.98, zg - 0.02), (0.30, -0.98, zg - 0.02), 0.05, 0.05, 0.01)), "base")
    a.add(banner(0.48, 1.7, wave=0.05, split=True, nx=4, ny=10, seed=3), "team", "root", T(0, -0.99, zg - 0.03), smooth=60)

    # ---- aiming head: floating lens crystal in a bronze armillary
    zh = zg + 0.62
    a.node("head", (0, 0, zh))
    lens = crystal(0.19, 0.62, sides=6, tip=0.36, base_tip=0.36, seed=9, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(lens, "glow", "head", T(0, 0, zh - 0.31), smooth=None)
    for tilt, rr in ((0, 0.34), (62, 0.30), (-62, 0.30)):
        ring = torus(rr, 0.022, n=20, m=5, color=P["bronze"])
        a.add(ring, "metal", "head", T(0, 0, zh) @ R('Y', 90) @ R('X', tilt), smooth=60)
    barrel_ = lathe([(0.12, 0.0), (0.15, 0.03), (0.17, 0.18), (0.14, 0.20)], sides=12, cap_top=False, cap_bottom=False, color=P["bronze"])
    grad_z(barrel_, P["bronze_lo"], P["bronze_hi"])
    a.add(barrel_, "metal", "head", T(0, -0.30, zh) @ R('X', 90), smooth=40)
    a.add(lathe([(0.0, 0.0), (0.13, 0.0), (0.0, 0.05)], sides=12, color=P["aether_core"]), "glow", "head", T(0, -0.44, zh) @ R('X', 90), smooth=50)
    a.lean_all(dx=0.05, dy=0.02, height=6.0, power=1.7)   # a gentler lean keeps the cap inside the footprint
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Starheart (4 x 4)
def build_starheart():
    a = Asset("starheart", (4, 4), "core")
    rnd = random.Random(41)
    # two-step dais
    stone_ring(a, 1.94, 20, 0.30, 0.52, seed=41)
    fill1 = lathe([(0.2, 0.27), (1.55, 0.27)], sides=24, cap_top=False, cap_bottom=False)
    densify(fill1, 0.4)
    tint(fill1, P["stone"])
    mottle(fill1, 0.10, 1.4, 4, hue=P["stone_cool"])
    a.add(fill1, "base", smooth=60)
    stone_ring(a, 1.42, 15, 0.27, 0.44, z=0.26, seed=43, phase=9)
    top = lathe([(0.0, 0.50), (0.5, 0.50), (1.05, 0.50)], sides=24, cap_top=False, cap_bottom=False)
    densify(top, 0.3)
    tint(top, P["stone_hi"])
    mottle(top, 0.09, 1.8, 5, hue=P["stone_cool"])
    a.add(top, "base", smooth=60)
    # glowing eight-point star inlay on the dais top and a bronze ring around it
    for i in range(8):
        ln = 0.98 if i % 2 == 0 else 0.62
        ray = loft([[Vector((0.16, -0.035, 0.508)), Vector((0.16, 0.035, 0.508)), Vector((0.16, 0.0, 0.52))],
                    [Vector((ln, -0.004, 0.508)), Vector((ln, 0.004, 0.508)), Vector((ln, 0.0, 0.512))]], color=P["aether"])
        a.add(ray, "glow", "root", R('Z', 45 * i), smooth=None)
    a.add(torus(1.03, 0.03, n=28, m=5, color=P["bronze"], squash=0.6), "metal", "root", T(0, 0, 0.51), smooth=60)
    # four stone claws cradling the crystal, each with a team pennant
    for i in range(4):
        Mz = R('Z', 45 + 90 * i)
        path = _bezier((1.52, 0, 0.26), (2.06, 0, 1.75), (1.02, 0, 3.05), 12)
        claw = sweep(path, sec_rect(0.46, 0.40, 0.11), scale=lambda t: 1.0 - 0.62 * t ** 1.2, up=(0, 1, 0))
        densify(claw, 0.3)
        grad_z(claw, P["stone"], P["stone_hi"])
        mottle(claw, 0.09, 1.7, 20 + i, hue=P["stone_cool"])
        a.add(claw, "base", "root", Mz, smooth=42)
        tipc = lathe([(0.11, 0.0), (0.13, 0.05), (0.07, 0.22), (0.0, 0.34)], sides=8, color=P["bronze"])
        grad_z(tipc, P["bronze_lo"], P["bronze_hi"])
        a.add(tipc, "metal", "root", Mz @ T(1.04, 0, 3.0) @ R('Y', -42), smooth=40)
        band = torus(0.27, 0.035, n=12, m=5, color=P["bronze"], squash=1.0)
        a.add(band, "metal", "root", Mz @ T(1.83, 0, 1.55) @ R('Y', 80), smooth=60)
        a.add(_timber(beam((1.62, 0, 2.52), (2.06, 0, 2.62), 0.045, 0.045, 0.01)), "base", "root", Mz)
        _pennant(a, Mz @ T(2.0, 0, 2.60) @ R('Z', 90), w=0.30, h=0.78, seed=i)
        crystal_cluster(a, Mz @ R('Z', 45) @ T(1.22, 0, 0.48), n=4, r=0.10, h=0.50, spread=0.16, seed=50 + i)
    # ---- the heart crystal
    zc = 2.75
    a.node("crystal", (0, 0, zc))
    main = crystal(0.66, 3.9, sides=6, tip=0.36, base_tip=0.30, seed=5, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    mottle(main, 0.20, 1.2, 3, hue=P["shard_pink"])
    a.add(main, "crystal", "crystal", T(0, 0, 0.92), smooth=None)
    for i in range(6):
        ang = 60 * i + rnd.uniform(-14, 14)
        k = rnd.uniform(0.34, 0.58)
        sh = crystal(0.66 * k * 0.9, 3.9 * k, sides=rnd.choice((5, 6)), seed=60 + i, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
        if i % 2:
            mottle(sh, 0.30, 2.0, i, hue=P["shard_pink"])
        a.add(sh, "crystal", "crystal", R('Z', ang) @ T(0.34, 0, 1.25 + rnd.uniform(-0.1, 0.5)) @ R('Y', rnd.uniform(14, 30)), smooth=None)
    for i in range(5):  # loose motes drifting beside it
        ang = 72 * i + 20
        mote = crystal(0.07, 0.30, sides=5, seed=80 + i, color_lo=P["aether"], color_hi=P["aether_core"])
        a.add(mote, "glow", "crystal", R('Z', ang) @ T(1.0 + 0.12 * (i % 2), 0, 2.0 + 0.5 * i) @ R('Y', 20), smooth=None)
    # ---- orrery rings
    a.node("rings", (0, 0, zc))
    for tilt, rr, ph in ((24, 1.34, 0), (-30, 1.52, 70)):
        Mr = T(0, 0, zc) @ R('Z', ph) @ R('X', tilt)
        ring = torus(rr, 0.045, n=40, m=6, color=P["bronze"], squash=0.7)
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", "rings", Mr, smooth=60)
        for k in range(3):
            ang = math.radians(120 * k + 30)
            a.add(icosphere(0.085, 2, color=P["aether"]), "glow", "rings", Mr @ T(rr * math.cos(ang), rr * math.sin(ang), 0), smooth=60)
    _dress(a)
    return a.finish(ao_dist=1.6)


# ----------------------------------------------------------------------------- Quarry (3 x 3): Skystone collector
def build_quarry():
    a = Asset("quarry", (3, 3), "economy")
    rnd = random.Random(52)
    stone_ring(a, 1.22, 13, 0.34, 0.36, seed=52)
    bed = lathe([(0.0, 0.16), (0.5, 0.20), (0.9, 0.16)], sides=18, cap_top=False, cap_bottom=False)
    densify(bed, 0.3)
    tint(bed, P["soil"])
    mottle(bed, 0.18, 2.5, 3, hue=P["soil_dk"])
    a.add(bed, "base", smooth=60)
    for i in range(9):  # raw skystone rubble in the basin
        ang, d = rnd.uniform(0, 6.283), rnd.uniform(0.1, 0.72)
        rk = rock(rnd.uniform(0.14, 0.30), seed=100 + i, squash=(1, 1, 0.8))
        c = jitter(mix(P["skystone"], P["skystone_hi"], rnd.random()), rnd)
        grad_z(rk, mul(c, 0.78), c)
        a.add(rk, "base", "root", T(math.cos(ang) * d, math.sin(ang) * d, 0.22), smooth=None)
    # derrick: three bowed legs
    apex = Vector((0.0, 0.05, 3.25))
    for i, ang in enumerate((-90 - 62, -90 + 62, 90)):
        c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
        leg = _timber(beam((c * 1.22, s * 1.22, 0.30), apex + Vector((c * 0.10, s * 0.10, 0)), 0.13, 0.13, 0.03, sag=0.22, up=(c, s, 0)))
        a.add(leg, "base")
        a.add(_timber(beam((c * 1.16, s * 1.16, 0.34), (c * 0.86, s * 0.86, 1.25), 0.07, 0.07, 0.015)), "base")
    a.add(torus(0.17, 0.035, n=14, m=5, color=P["bronze"]), "metal", "root", T(apex.x, apex.y, apex.z - 0.16) @ R('X', 90), smooth=60)
    a.add(lathe([(0.10, 0.0), (0.16, 0.06), (0.05, 0.22), (0.0, 0.30)], sides=8, color=P["bronze"]), "metal", "root", T(apex.x, apex.y, apex.z - 0.02), smooth=40)
    # ---- the tethered floating boulder
    zf = 1.72
    a.node("float", (0, 0, zf))
    big = rock(0.60, seed=7, squash=(1.0, 0.95, 0.86), rough=0.30, sub=2)
    grad_z(big, P["skystone_lo"], P["skystone_hi"])
    mottle(big, 0.14, 1.6, 6, hue=P["skystone_hi"])
    a.add(big, "base", "float", T(0, 0, zf), smooth=None)
    for tilt in (28, -34):
        net = torus(0.585, 0.022, n=18, m=5, color=P["rope"], squash=1.0)
        a.add(net, "base", "float", T(0, 0, zf) @ R('Y', tilt) @ S(1.0, 0.97, 1.0), smooth=60)
    crystal_cluster(a, T(0.18, -0.30, zf + 0.28) @ R('X', 28), n=3, r=0.07, h=0.34, spread=0.10, seed=17, node="float", role="glow", lo="aether_dk", hi="aether_core")
    for i in range(4):
        ang = 40 + 90 * i
        ch = rock(rnd.uniform(0.07, 0.13), seed=30 + i)
        grad_z(ch, P["skystone_lo"], P["skystone_hi"])
        a.add(ch, "base", "float", R('Z', ang) @ T(0.86 + 0.1 * (i % 2), 0, zf + rnd.uniform(-0.25, 0.45)), smooth=None)
    rope = sweep([Vector((apex.x, apex.y, apex.z - 0.30)), Vector((0.0, 0.02, zf + 0.9)), Vector((0, 0, zf + 0.5))], sec_circle(0.02, 5), color=P["rope"])
    a.add(rope, "base", "float", smooth=60)
    # cut blocks stacked for collection, front right
    for (x, y, z, w) in ((0.98, -0.98, 0.0, 0.42), (0.55, -1.12, 0.0, 0.40), (0.80, -1.02, 0.30, 0.38)):
        blk = box(w, 0.30, 0.30, bevel=0.035, seg=1)
        c = jitter(mix(P["skystone"], P["skystone_hi"], rnd.random()), rnd)
        grad_z(blk, mul(c, 0.8), c)
        a.add(blk, "base", "root", T(x, y, z) @ R('Z', rnd.uniform(-14, 14)), smooth=30)
    # tool shed, back left, team keel roof
    sx, sy = -0.74, 0.90   # the shed and its roof stay inside the footprint
    a.add(_plaster_box(0.86, 0.70, 0.62, seed=3), "base", "root", T(sx, sy, 0.0), smooth=40)
    stone_rect(a, 0.96, 0.80, 0.22, 0.18, seed=58, node="root", block=0.3, M=T(sx, sy, 0))
    shed = KeelRoof(1.14, 1.02, 0.50, sheer=0.34, prow=0.22)
    shed.add_to(a, "root", T(sx, sy, 0.60), rows=4, n_len=5, lap=0.035, seed=8, keel_ext=0.05, curl=0.08, lantern=False, keel_w=0.08)
    for t in (-1, 1):
        a.add(shed.gable(t * 0.72), "base", "root", T(sx, sy, 0.60), smooth=None)
    door(a, T(sx, sy - 0.36, 0.0), w=0.30, h=0.50, bands=1)
    # pick and a crate
    a.add(crate(0.30, 3), "base", "root", T(-1.15, -0.95, 0) @ R('Z', 18), smooth=30)
    a.add(_timber(beam((-0.86, -1.08, 0.0), (-1.02, -0.92, 0.62), 0.04, 0.04, 0.008)), "base")
    a.add(sweep(_bezier((-1.20, -0.86, 0.50), (-1.03, -0.93, 0.70), (-0.86, -1.00, 0.52), 6), sec_rect(0.035, 0.05, 0.01), color=P["iron"]), "metal", smooth=40)
    _dress(a, crown=(0.0, 0.05, 2.96), crown_r=0.26)
    return a.finish()


# ----------------------------------------------------------------------------- Stone Vault (3 x 3): Skystone store
def build_stone_vault():
    a = Asset("stone_vault", (3, 3), "economy")
    rnd = random.Random(63)
    core = box(2.24, 2.04, 1.52, bevel=0.03, seg=1, taper=0.90, color=P["stone_dk"])
    a.add(core, "base", smooth=30)
    for j, (w, d, h, dep) in enumerate(((2.56, 2.36, 0.56, 0.34), (2.44, 2.24, 0.52, 0.30), (2.32, 2.12, 0.50, 0.28))):
        stone_rect(a, w, d, h, dep, z=sum((0.54, 0.50, 0.0)[:j]) if j else 0.0, seed=63 + j, block=0.5 if j % 2 == 0 else 0.62,
                   skip_front=(-0.56, 0.56) if j < 2 else None)
    # corner buttresses
    for sx in (-1, 1):
        for sy in (-1, 1):
            bt = stone_block(0.40, 0.40, 1.15, rnd, "stone_lo", "stone", seg=2, bevel=0.18)
            for v in bt.verts:
                if v.co.z > 0.5:
                    v.co.x *= 0.62
                    v.co.y *= 0.62
            a.add(bt, "base", "root", T(sx * 1.19, sy * 1.12, 0) @ R('Z', 45), smooth=32)
    # round vault door, front
    zd = 0.62
    disc = lathe([(0.0, 0.10), (0.30, 0.10), (0.52, 0.08), (0.56, 0.0)], sides=20, cap_bottom=True, cap_top=False)
    grad_z(disc, P["timber"], P["timber_hi"])
    mottle(disc, 0.12, 5.0, 4)
    a.add(disc, "base", "root", T(0, -1.10, zd) @ R('X', 90), smooth=40)
    a.add(torus(0.55, 0.05, n=22, m=6, color=P["iron"]), "metal", "root", T(0, -1.14, zd) @ R('X', 90), smooth=60)
    for ang in (0, 60, 120):
        bar = box(1.04, 0.035, 0.07, bevel=0.01, seg=1, color=P["iron"])
        a.add(bar, "metal", "root", T(0, -1.20, zd) @ R('Y', ang) @ T(0, 0, -0.035), smooth=30)
    a.add(torus(0.17, 0.03, n=14, m=5, color=P["bronze_hi"]), "metal", "root", T(0, -1.25, zd) @ R('X', 90), smooth=60)
    a.add(icosphere(0.07, 1, color=P["bronze"]), "metal", "root", T(0, -1.25, zd), smooth=60)
    for j in range(9):  # stone arch around the door
        ang = -20 + 220 * j / 8
        st = stone_block(0.26, 0.22, 0.20, rnd, "stone", "stone_hi")
        x, z = math.cos(math.radians(ang)) * 0.70, zd + math.sin(math.radians(ang)) * 0.70
        a.add(st, "base", "root", T(x, -1.16, z - 0.10) @ R('Y', 90 - ang), smooth=30)
    # keel roof with the gable to the front
    zr = 1.50
    roof = KeelRoof(2.50, 2.60, 1.10, sheer=0.30, prow=0.20)   # sized to stay inside the 3 x 3 footprint
    Mr = T(0, 0, zr) @ R('Z', 90)
    roof.add_to(a, "root", Mr, rows=6, n_len=8, lap=0.045, seed=14, keel_ext=0.04, curl=0.13)
    for t in (-0.80, 0.80):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        mottle(g, 0.06, 2.0, 2, hue=P["stone"])
        a.add(g, "base", "root", Mr, smooth=None)
    # round Aether window in the front gable
    a.add(lathe([(0.0, 0.03), (0.20, 0.03), (0.22, 0.0)], sides=14, color=P["aether"]), "glow", "root", T(0, -1.05, zr + 0.52) @ R('X', 90), smooth=50)
    a.add(torus(0.22, 0.035, n=14, m=5, color=P["timber"]), "base", "root", T(0, -1.06, zr + 0.52) @ R('X', 90), smooth=60)
    # ---- fill piles: stacked Skystone blocks along the sides, shown by how full the store is
    piles = (
        ((-1.36, -0.55), (-1.36, -0.10)),
        ((1.36, -0.60), (1.36, -0.15), (1.36, -0.38)),
        ((-1.36, 0.42), (1.36, 0.40), (-1.36, 0.20), (1.36, 0.62)),
    )
    for k, pile in enumerate(piles):
        nd = a.node(f"fill_{k + 1}", (0, 0, 0))
        heights = {}
        for (x, y) in pile:
            key = (round(x, 1), round(y, 1))
            z = heights.get(key, 0.0)
            blk = box(0.26, 0.40, 0.26, bevel=0.03, seg=1)
            c = jitter(mix(P["skystone"], P["skystone_hi"], rnd.random()), rnd)
            grad_z(blk, mul(c, 0.8), c)
            if (x, y) == pile[-1] and len(pile) > 2:
                z = 0.25
            a.add(blk, "base", nd, T(x, y, z) @ R('Z', rnd.uniform(-10, 10)), smooth=30)
            heights[key] = z + 0.25
    _dress(a, points=[(-0.86, -1.38), (0.86, -1.38), (-0.86, 1.38), (0.86, 1.38)])
    return a.finish()


# ----------------------------------------------------------------------------- War Hall (3 x 3): trains squads
def build_war_hall():
    a = Asset("war_hall", (3, 3), "army")
    rnd = random.Random(77)
    W, D, H = 2.16, 1.90, 1.22
    stone_rect(a, W + 0.16, D + 0.16, 0.42, 0.30, seed=77, block=0.44, skip_front=(-0.42, 0.42))
    a.add(_plaster_box(W, D, H, seed=4, taper=0.97), "base", smooth=40)
    # timber frame: bowed corner posts, plates and braces
    for sx in (-1, 1):
        for sy in (-1, 1):
            post = _timber(beam((sx * (W / 2 + 0.02), sy * (D / 2 + 0.02), 0.30), (sx * (W / 2 - 0.02), sy * (D / 2 - 0.02), H + 0.04), 0.15, 0.15, 0.03, sag=0.05, up=(sx, sy, 0)))
            a.add(post, "base")
    for sy in (-1, 1):
        a.add(_timber(beam((-W / 2 - 0.08, sy * (D / 2 + 0.01), H - 0.02), (W / 2 + 0.08, sy * (D / 2 + 0.01), H - 0.02), 0.13, 0.14, 0.025)), "base")
        a.add(_timber(beam((-W / 2, sy * (D / 2 + 0.01), 0.74), (W / 2, sy * (D / 2 + 0.01), 0.74), 0.10, 0.10, 0.02)), "base")
        for sx in (-1, 1):
            a.add(_timber(beam((sx * 0.50, sy * (D / 2 + 0.012), 0.76), (sx * 0.96, sy * (D / 2 + 0.012), H - 0.06), 0.08, 0.08, 0.015, sag=0.05, up=(0, 0, 1))), "base")
    for sx in (-1, 1):
        a.add(_timber(beam((sx * (W / 2 + 0.01), -D / 2, 0.74), (sx * (W / 2 + 0.01), D / 2, 0.74), 0.10, 0.10, 0.02)), "base")
        a.add(_timber(beam((sx * (W / 2 + 0.012), -0.7, 0.36), (sx * (W / 2 + 0.012), 0.7, 0.72), 0.08, 0.08, 0.015)), "base")
        a.add(_timber(beam((sx * (W / 2 + 0.012), 0.7, 0.36), (sx * (W / 2 + 0.012), -0.7, 0.72), 0.08, 0.08, 0.015)), "base")
    door(a, T(0, -D / 2 - 0.03, 0.0), w=0.66, h=0.98)
    for sx in (-1, 1):
        window(a, T(sx * 0.72, -D / 2 - 0.01, 0.30), w=0.24, h=0.34)
        add_shield(a, T(sx * 0.44, -D / 2 - 0.04, 0.98) @ R('X', 6), r=0.17)
        window(a, R('Z', 90 * sx) @ T(0, -W / 2 - 0.01, 0.82), w=0.22, h=0.28)
    # the great keel roof
    zr = H - 0.06
    roof = KeelRoof(2.50, 2.62, 1.30, sheer=0.40, prow=0.22, eave_lift=0.14)   # sized to stay inside the 3 x 3 footprint
    Mr = T(0, 0, zr)
    roof.add_to(a, "root", Mr, rows=6, n_len=9, lap=0.05, seed=21, keel_ext=0.04, curl=0.13, keel_w=0.15)
    for t in (-0.85, 0.85):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        mottle(g, 0.06, 2.0, 5, hue=P["stone"])
        a.add(g, "base", "root", Mr, smooth=None)
        x = t * 2.50 / 2 + (0.03 if t > 0 else -0.03)
        a.add(_timber(beam((x, -0.62, zr + 0.42), (x, 0.62, zr + 0.42), 0.09, 0.09, 0.02)), "base")
        a.add(_timber(beam((x, 0, zr + 0.06), (x, 0, zr + 1.18), 0.09, 0.09, 0.02)), "base")
        a.add(lathe([(0.0, 0.03), (0.13, 0.03), (0.15, 0.0)], sides=12, color=hx("#FFE2A0")), "glow", "root", T(x + (0.03 if t > 0 else -0.03), 0, zr + 0.80) @ R('Y', 90 if t > 0 else -90), smooth=50)
    # war horn on a bracket above the door
    horn_path = []
    for j in range(15):
        ang = math.radians(-70 + j * 20)
        rr = 0.20 + 0.012 * j
        horn_path.append(Vector((0.0 + j * 0.006, -math.cos(ang) * rr, math.sin(ang) * rr)))
    horn = sweep(horn_path, sec_circle(1.0, 9), scale=lambda t: 0.030 + 0.13 * t ** 2.2, up=(1, 0, 0), cap=False, color=P["bronze"])
    grad_z(horn, P["bronze_lo"], P["bronze_hi"])
    a.add(horn, "metal", "root", T(0, -D / 2 - 0.24, H + 0.42) @ R('Z', 0), smooth=50)
    a.add(_timber(beam((0, -D / 2, H + 0.34), (0, -D / 2 - 0.34, H + 0.26), 0.07, 0.07, 0.015)), "base")
    # team banners beside the door
    for sx in (-1, 1):
        a.add(_timber(beam((sx * 0.94, -D / 2 - 0.02, H - 0.10), (sx * 0.94, -D / 2 - 0.30, H - 0.02), 0.045, 0.045, 0.01)), "base")
        a.add(banner(0.28, 0.86, wave=0.04, split=True, nx=3, ny=6, seed=sx + 3), "team", "root", T(sx * 0.94, -D / 2 - 0.27, H - 0.03), smooth=60)
    # yard dressing: weapon rack (right), training dummy (left)
    rx, ry = 0.96, -1.22
    for dx in (-0.22, 0.22):
        a.add(_timber(beam((rx + dx, ry, 0), (rx + dx, ry + 0.05, 0.62), 0.05, 0.05, 0.01)), "base")
    a.add(_timber(beam((rx - 0.30, ry + 0.04, 0.50), (rx + 0.30, ry + 0.04, 0.50), 0.045, 0.045, 0.01)), "base")
    for dx in (-0.16, 0.0, 0.16):
        a.add(_timber(beam((rx + dx, ry - 0.10, 0.0), (rx + dx * 1.1, ry + 0.08, 0.96), 0.03, 0.03, 0.006)), "base")
        a.add(lathe([(0.035, 0.0), (0.045, 0.03), (0.0, 0.16)], sides=4, color=P["bronze_hi"]), "metal", "root", T(rx + dx * 1.1, ry + 0.085, 0.95) @ R('X', -10), smooth=None)
    dx_, dy_ = -1.0, -1.18
    a.add(_timber(beam((dx_, dy_, 0), (dx_, dy_, 0.78), 0.06, 0.06, 0.012)), "base")
    a.add(_timber(beam((dx_ - 0.26, dy_, 0.55), (dx_ + 0.26, dy_, 0.55), 0.05, 0.05, 0.01)), "base")
    sack = lathe([(0.10, 0.0), (0.17, 0.10), (0.16, 0.30), (0.08, 0.38)], sides=10, color=P["cloth"])
    grad_z(sack, P["cloth_lo"], P["cloth"])
    a.add(sack, "base", "root", T(dx_, dy_, 0.30), smooth=50)
    pot = lathe([(0.115, 0.0), (0.12, 0.08), (0.07, 0.15), (0.0, 0.17)], sides=10, color=P["iron"])
    a.add(pot, "metal", "root", T(dx_, dy_, 0.70), smooth=45)
    add_barrel(a, T(1.20, 0.95, 0), 0.17, 0.36, seed=2)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Aether Well (3 x 3): produces Aether
def build_aether_well():
    """A stone well-head over a spring of Aether, under a small keel canopy. A bronze-ringed drop of Aether floats
    above the pool (node "float", bobs) to show that it is producing."""
    a = Asset("aether_well", (3, 3), "economy")
    rnd = random.Random(71)
    # paved apron and the well-head
    stone_ring(a, 1.32, 16, 0.16, 0.40, seed=71)
    apron = lathe([(0.2, 0.14), (0.95, 0.14)], sides=20, cap_top=False, cap_bottom=False)
    densify(apron, 0.35)
    tint(apron, P["stone"])
    mottle(apron, 0.10, 1.6, 4, hue=P["stone_cool"])
    a.add(apron, "base", smooth=60)
    stone_ring(a, 0.86, 11, 0.34, 0.30, z=0.12, seed=72, phase=11)
    stone_ring(a, 0.82, 10, 0.26, 0.26, z=0.44, seed=73, phase=27)
    # the pool: bright at the centre, deeper teal at the rim
    pool = lathe([(0.0, 0.60), (0.36, 0.60), (0.62, 0.58)], sides=18, cap_top=False, cap_bottom=False)
    pl = lay(pool)
    for v in pool.verts:
        k = min(1.0, math.hypot(v.co.x, v.co.y) / 0.62)
        c = mix(P["aether_core"], P["aether_dk"], k ** 1.4)
        v[pl] = (c[0], c[1], c[2], 1.0)
    a.add(pool, "glow", smooth=60)
    # canopy: two bowed posts, a cross beam and a small keel roof
    zr = 2.02
    for sx in (-1, 1):
        post = _timber(beam((sx * 1.02, 0, 0.14), (sx * 0.92, 0, zr + 0.06), 0.15, 0.15, 0.03, sag=0.06, up=(sx, 0, 0)))
        a.add(post, "base")
        for sy in (-1, 1):
            a.add(_timber(beam((sx * 0.96, 0, zr - 0.52), (sx * 0.94, sy * 0.52, zr + 0.02), 0.07, 0.07, 0.015)), "base")
        stone_rect(a, 0.44, 0.44, 0.24, 0.16, seed=74 + sx, block=0.24, M=T(sx * 1.02, 0, 0.12))
    a.add(_timber(beam((-1.0, 0, zr), (1.0, 0, zr), 0.12, 0.13, 0.025)), "base")
    roof = KeelRoof(2.30, 1.50, 0.78, sheer=0.34, prow=0.22)
    Mr = T(0, 0, zr + 0.04)
    roof.add_to(a, "root", Mr, rows=4, n_len=7, lap=0.04, seed=31, keel_ext=0.14, curl=0.13, keel_w=0.10)
    for t in (-0.80, 0.80):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        a.add(g, "base", "root", Mr, smooth=None)
    # windlass and chain under the beam
    a.add(_timber(lathe([(0.07, -0.34), (0.09, -0.30), (0.09, 0.30), (0.07, 0.34)], sides=10)), "base", "root", T(0, 0, zr - 0.30) @ R('Y', 90), smooth=45)
    a.add(torus(0.13, 0.02, n=12, m=5, color=P["bronze"]), "metal", "root", T(0.52, 0, zr - 0.30) @ R('Y', 90), smooth=60)
    a.add(box(0.018, 0.018, 0.36, bevel=0, color=P["bronze_lo"]), "metal", "root", T(0, 0, zr - 0.72), smooth=None)
    # ---- the floating drop of Aether in its bronze rings
    zf = 1.08
    a.node("float", (0, 0, zf))
    drop = lathe([(0.0, -0.24), (0.15, -0.14), (0.20, 0.0), (0.13, 0.16), (0.0, 0.36)], sides=12, cap_top=False, cap_bottom=False)
    grad_z(drop, P["aether"], P["aether_core"])
    a.add(drop, "glow", "float", T(0, 0, zf), smooth=60)
    for tilt, rr in ((18, 0.33), (-64, 0.30)):
        ring = torus(rr, 0.02, n=18, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", "float", T(0, 0, zf + 0.04) @ R('X', tilt), smooth=60)
    for i in range(3):
        mote = crystal(0.045, 0.20, sides=5, seed=90 + i, color_lo=P["aether"], color_hi=P["aether_core"])
        a.add(mote, "glow", "float", R('Z', 120 * i + 30) @ T(0.42, 0, zf + 0.10 * i - 0.05) @ R('Y', 18), smooth=None)
    # filled jars waiting for collection, a lamp and a crate
    for (x, y, s) in ((1.08, -1.02, 1.0), (0.74, -1.14, 0.8), (-1.10, 0.98, 0.9)):
        jar = lathe([(0.10 * s, 0.0), (0.17 * s, 0.10 * s), (0.16 * s, 0.26 * s), (0.08 * s, 0.34 * s), (0.10 * s, 0.38 * s)], sides=10, cap_bottom=True, cap_top=False)
        grad_z(jar, P["plaster_lo"], P["plaster"])
        a.add(jar, "base", "root", T(x, y, 0.0), smooth=50)
        a.add(lathe([(0.0, 0.0), (0.085 * s, 0.0)], sides=10, cap_top=False, cap_bottom=False, color=P["aether"]), "glow", "root", T(x, y, 0.36 * s), smooth=60)
    lamp_post(a, T(-1.16, -1.06, 0), h=0.95)
    a.add(crate(0.30, 5), "base", "root", T(1.12, 1.00, 0) @ R('Z', 24), smooth=30)
    add_barrel(a, T(-0.74, 1.16, 0), 0.15, 0.32, seed=4)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Aether Cistern (3 x 3): stores Aether
def build_aether_cistern():
    """A fat round tank of stone staves bound with bronze hoops, under a low clay cap. Three glowing gauge windows
    climb the front (nodes fill_1 to fill_3, shown by how full the store is)."""
    a = Asset("aether_cistern", (3, 3), "economy")
    stone_ring(a, 1.30, 15, 0.40, 0.36, seed=81)
    stone_ring(a, 1.18, 14, 0.30, 0.28, z=0.36, seed=82, phase=13)
    prof = _resample([(1.02, 0.30), (1.10, 0.80), (1.12, 1.30), (1.04, 1.80), (0.94, 2.06)], 12)
    body = lathe(prof, sides=20, square=0.10, cap_top=True, cap_bottom=False)
    grad_z(body, P["plaster_lo"], P["plaster"])
    mottle(body, 0.07, 1.8, 21, hue=P["stone"])
    wobble(body, 0.014, 0.9, 5)
    a.add(body, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.75, 1.90, 14, seed=18)
    for z in (0.86, 1.48, 2.00):   # bronze hoops
        rr = _radius_at(prof, z)
        hoop = lathe([(rr, z), (rr + 0.05, z + 0.02), (rr + 0.05, z + 0.11), (rr, z + 0.13)], sides=20, square=0.10, cap_top=False, cap_bottom=False, color=P["bronze"])
        grad_z(hoop, P["bronze_lo"], P["bronze_hi"])
        a.add(hoop, "metal", smooth=40)
    # low clay cap with a bronze finial ring and an Aether bead
    cap = cap_roof(1.19, 0.92, rows=5, lap=0.04, flare=0.20, sides=20, seed=22, power=1.3)
    a.add(cap, _SP.ROOF_ROLE, "root", T(0, 0, 2.04), smooth=45)
    a.add(lathe([(0.10, 0.0), (0.13, 0.05), (0.05, 0.20), (0.0, 0.26)], sides=8, color=P["bronze"]), "metal", "root", T(0, 0, 2.92), smooth=40)
    a.add(torus(0.17, 0.025, n=14, m=5, color=P["bronze_hi"]), "metal", "root", T(0, 0, 3.26) @ R('X', 90), smooth=60)
    a.add(icosphere(0.075, 2, color=P["aether"]), "glow", "root", T(0, 0, 3.26), smooth=60)
    # gauge: a timber frame up the front with three windows that light as the store fills
    for sx in (-1, 1):
        a.add(_timber(beam((sx * 0.24, -1.06, 0.60), (sx * 0.22, -1.11, 2.00), 0.07, 0.07, 0.015)), "base")
    for k, z in enumerate((0.74, 1.16, 1.58)):
        rr = _radius_at(prof, z + 0.16)
        nd = a.node(f"fill_{k + 1}", (0, 0, 0))
        pane = box(0.34, 0.035, 0.32, bevel=0.01, seg=1)
        grad_z(pane, P["aether_dk"], P["aether_core"] if k == 2 else P["aether"])
        a.add(pane, "glow", nd, T(0, -rr - 0.045, z), smooth=None)
        a.add(_timber(beam((-0.25, -rr - 0.06, z - 0.03), (0.25, -rr - 0.06, z - 0.03), 0.05, 0.06, 0.012)), "base")
    a.add(_timber(beam((-0.25, -1.10, 1.96), (0.25, -1.10, 1.96), 0.05, 0.06, 0.012)), "base")
    # outlet pipe and tap on the right, with a filling jar
    pipe = sweep(_bezier((1.02, -0.30, 0.72), (1.34, -0.42, 0.74), (1.30, -0.46, 0.44), 7), sec_circle(0.05, 7), color=P["bronze"])
    grad_z(pipe, P["bronze_lo"], P["bronze_hi"])
    a.add(pipe, "metal", smooth=60)
    jar = lathe([(0.11, 0.0), (0.18, 0.11), (0.17, 0.28), (0.09, 0.36), (0.11, 0.40)], sides=10, cap_bottom=True, cap_top=False)
    grad_z(jar, P["plaster_lo"], P["plaster"])
    a.add(jar, "base", "root", T(1.30, -0.47, 0.0), smooth=50)
    a.add(lathe([(0.0, 0.0), (0.09, 0.0)], sides=10, cap_top=False, cap_bottom=False, color=P["aether"]), "glow", "root", T(1.30, -0.47, 0.38), smooth=60)
    # ladder on the left and a team banner at the back
    for dx in (-0.14, 0.14):
        a.add(_timber(beam((-1.30 + dx * 0.2, 0.36 + dx, 0.0), (-1.02 + dx * 0.2, 0.30 + dx, 2.02), 0.045, 0.045, 0.01)), "base")
    for j in range(6):
        t = 0.12 + 0.15 * j
        x = -1.30 + 0.28 * t
        a.add(_timber(beam((x - 0.03, 0.22, 2.02 * t), (x + 0.03, 0.50, 2.02 * t), 0.035, 0.035, 0.008)), "base")
    a.add(_timber(beam((-0.26, 1.16, 1.96), (0.26, 1.16, 1.96), 0.05, 0.05, 0.01)), "base")
    a.add(banner(0.40, 1.10, wave=0.05, split=True, nx=4, ny=8, seed=6), "team", "root", T(0, 1.17, 1.95) @ R('Z', 180), smooth=60)
    add_barrel(a, T(1.10, 1.02, 0), 0.17, 0.36, seed=7)
    add_barrel(a, T(0.82, 1.20, 0), 0.14, 0.30, seed=8)
    _dress(a, crown=(0.0, 0.0, 2.86), crown_r=0.24)
    return a.finish()


# ----------------------------------------------------------------------------- Shard Reliquary (2 x 2): stores Starshards
def build_shard_reliquary():
    """The prize target: a tall shrine. Four stone piers carry a pointed clay cap, and inside, behind bronze rings,
    floats a cluster of Starshards (node "crystal", bobs). More shards stand on the plinth as the store fills
    (nodes fill_1 to fill_3)."""
    a = Asset("shard_reliquary", (2, 2), "economy")
    rnd = random.Random(91)
    stone_rect(a, 1.84, 1.84, 0.30, 0.34, seed=91, block=0.42)
    stone_rect(a, 1.50, 1.50, 0.26, 0.28, z=0.28, seed=92, block=0.38)
    floor = box(1.20, 1.20, 0.06, bevel=0.01, seg=1, z0=0.50)
    tint(floor, P["stone_hi"])
    mottle(floor, 0.08, 2.0, 3, hue=P["stone_cool"])
    a.add(floor, "base", smooth=30)
    # four leaning stone piers with bronze collars
    zt = 2.20
    for sx in (-1, 1):
        for sy in (-1, 1):
            path = _bezier((sx * 0.66, sy * 0.66, 0.50), (sx * 0.80, sy * 0.80, 1.40), (sx * 0.52, sy * 0.52, zt), 9)
            pier = sweep(path, sec_rect(0.26, 0.26, 0.06), scale=lambda t: 1.0 - 0.30 * t, up=(sx, -sy, 0))
            densify(pier, 0.3)
            grad_z(pier, P["stone"], P["stone_hi"])
            mottle(pier, 0.09, 1.9, 30 + sx + 2 * sy, hue=P["stone_cool"])
            a.add(pier, "base", smooth=42)
            a.add(torus(0.17, 0.03, n=10, m=5, color=P["bronze"]), "metal", "root", T(sx * 0.745, sy * 0.745, 1.22), smooth=60)
    ringb = _timber(lathe([(0.62, zt - 0.04), (0.84, zt), (0.84, zt + 0.10), (0.62, zt + 0.12)], sides=4, cap_top=True, cap_bottom=True))
    a.add(ringb, "base", "root", R('Z', 45), smooth=30)
    cap = cap_roof(0.80, 1.36, rows=6, lap=0.04, flare=0.22, sides=16, seed=28, power=1.5)
    a.add(cap, _SP.ROOF_ROLE, "root", T(0, 0, zt + 0.10), smooth=45)
    a.add(lathe([(0.07, 0.0), (0.10, 0.04), (0.04, 0.18), (0.0, 0.30)], sides=8, color=P["bronze"]), "metal", "root", T(0, 0, zt + 1.40), smooth=40)
    star = crystal(0.09, 0.34, sides=5, seed=3, color_lo=P["shard"], color_hi=P["shard_hi"])
    a.add(star, "crystal", "root", T(0, 0, zt + 1.66), smooth=None)
    # ---- the floating shard cluster in two bronze rings
    zc = 1.36
    a.node("crystal", (0, 0, zc))
    main = crystal(0.24, 1.10, sides=6, tip=0.36, base_tip=0.30, seed=11, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    mottle(main, 0.20, 1.6, 3, hue=P["shard_pink"])
    a.add(main, "crystal", "crystal", T(0, 0, zc - 0.55), smooth=None)
    for i in range(4):
        k = rnd.uniform(0.40, 0.62)
        sh = crystal(0.24 * k, 1.10 * k, sides=rnd.choice((5, 6)), seed=40 + i, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
        a.add(sh, "crystal", "crystal", R('Z', 90 * i + rnd.uniform(-20, 20)) @ T(0.16, 0, zc - 0.36 + rnd.uniform(-0.1, 0.2)) @ R('Y', rnd.uniform(16, 30)), smooth=None)
    for tilt, rr in ((20, 0.50), (-58, 0.46)):
        ring = torus(rr, 0.024, n=22, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", "crystal", T(0, 0, zc) @ R('X', tilt), smooth=60)
    # ---- fill shards standing on the plinth corners, shown by how full the store is
    spots = (((-0.42, -0.50), (0.44, -0.48)), ((-0.50, 0.40), (0.50, 0.44)), ((0.0, -0.56), (0.02, 0.54), (-0.56, -0.04)))
    for k, group in enumerate(spots):
        nd = a.node(f"fill_{k + 1}", (0, 0, 0))
        for j, (x, y) in enumerate(group):
            crystal_cluster(a, T(x, y, 0.54), n=3, r=0.055, h=0.30 + 0.06 * k, spread=0.07, seed=60 + 7 * k + j, node=nd)
    # team banners on two sides and a pair of Aether lamps at the steps
    for ang in (90, -90):
        Mz = R('Z', ang)
        a.add(_timber(beam((-0.22, -0.90, zt - 0.02), (0.22, -0.90, zt - 0.02), 0.045, 0.045, 0.01)), "base", "root", Mz)
        a.add(banner(0.34, 0.86, wave=0.04, split=True, nx=3, ny=6, seed=ang), "team", "root", Mz @ T(0, -0.91, zt - 0.03), smooth=60)
    lamp_post(a, T(-0.84, -0.90, 0), h=0.70)
    lamp_post(a, T(0.84, -0.90, 0) @ R('Z', 180), h=0.70)
    _dress(a, points=[(-0.84, 0.84, 0.28), (0.84, 0.84, 0.28)], crown=(0.0, 0.0, 3.36), crown_r=0.20)
    return a.finish(ao_dist=1.4)


# ----------------------------------------------------------------------------- shared yard dressing
def _weapon_rack(a, x, y, rot=0.0, node="root"):
    """Three spears leaning in a timber rack. Faces -Y before rot (degrees about Z)."""
    M = T(x, y, 0) @ R('Z', rot)
    for dx in (-0.22, 0.22):
        a.add(_timber(beam((dx, 0, 0), (dx, 0.05, 0.62), 0.05, 0.05, 0.01)), "base", node, M)
    a.add(_timber(beam((-0.30, 0.04, 0.50), (0.30, 0.04, 0.50), 0.045, 0.045, 0.01)), "base", node, M)
    for dx in (-0.16, 0.0, 0.16):
        a.add(_timber(beam((dx, -0.10, 0.0), (dx * 1.1, 0.08, 0.96), 0.03, 0.03, 0.006)), "base", node, M)
        a.add(lathe([(0.035, 0.0), (0.045, 0.03), (0.0, 0.16)], sides=4, color=P["bronze_hi"]), "metal", node, M @ T(dx * 1.1, 0.085, 0.95) @ R('X', -10), smooth=None)


def _dummy(a, x, y, node="root"):
    """Training dummy: a sack on a post with an iron pot for a head."""
    a.add(_timber(beam((x, y, 0), (x, y, 0.78), 0.06, 0.06, 0.012)), "base", node)
    a.add(_timber(beam((x - 0.26, y, 0.55), (x + 0.26, y, 0.55), 0.05, 0.05, 0.01)), "base", node)
    sack = lathe([(0.10, 0.0), (0.17, 0.10), (0.16, 0.30), (0.08, 0.38)], sides=10, color=P["cloth"])
    grad_z(sack, P["cloth_lo"], P["cloth"])
    a.add(sack, "base", node, T(x, y, 0.30), smooth=50)
    a.add(lathe([(0.115, 0.0), (0.12, 0.08), (0.07, 0.15), (0.0, 0.17)], sides=10, color=P["iron"]), "metal", node, T(x, y, 0.70), smooth=45)


def _brazier(a, x, y, h=0.9, node="root"):
    """Stone pillar carrying a bowl of Aether fire."""
    pil = stone_block(0.30, 0.30, h, random.Random(int(x * 10 + y * 7) + 99), "stone", "stone_hi", seg=2, bevel=0.2)
    a.add(pil, "base", node, T(x, y, 0), smooth=32)
    bowl = lathe([(0.06, 0.0), (0.17, 0.05), (0.20, 0.14), (0.17, 0.15)], sides=12, cap_top=False, color=P["bronze"])
    grad_z(bowl, P["bronze_lo"], P["bronze_hi"])
    a.add(bowl, "metal", node, T(x, y, h), smooth=45)
    flame = lathe([(0.0, 0.0), (0.13, 0.05), (0.09, 0.20), (0.0, 0.40)], sides=8, cap_top=False, cap_bottom=False)
    grad_z(flame, P["aether_dk"], P["aether_core"])
    a.add(flame, "glow", node, T(x, y, h + 0.10), smooth=60)


def _hall(a, w, d, h, seed, door_w=0.0, courses=((0.42, 0.30),), frame=True):
    """Stone footing, plaster walls and a bowed timber frame. Returns the wall-plate height."""
    z = 0.0
    for j, (ch, dep) in enumerate(courses):
        stone_rect(a, w + 0.14 - 0.06 * j, d + 0.14 - 0.06 * j, ch, dep, z=z, seed=seed + j, block=0.44 if j % 2 == 0 else 0.52,
                   skip_front=(-door_w / 2 - 0.08, door_w / 2 + 0.08) if door_w and j == 0 else None)
        z += ch - 0.03
    a.add(_plaster_box(w, d, h, seed=seed, taper=0.97), "base", smooth=40)
    if frame:
        for sx in (-1, 1):
            for sy in (-1, 1):
                a.add(_timber(beam((sx * (w / 2 + 0.02), sy * (d / 2 + 0.02), 0.28), (sx * (w / 2 - 0.02), sy * (d / 2 - 0.02), h + 0.04),
                                   0.14, 0.14, 0.03, sag=0.05, up=(sx, sy, 0))), "base")
        for sy in (-1, 1):
            a.add(_timber(beam((-w / 2 - 0.05, sy * (d / 2 + 0.01), h - 0.02), (w / 2 + 0.05, sy * (d / 2 + 0.01), h - 0.02), 0.12, 0.13, 0.025)), "base")
        for sx in (-1, 1):
            a.add(_timber(beam((sx * (w / 2 + 0.01), -d / 2, h - 0.02), (sx * (w / 2 + 0.01), d / 2, h - 0.02), 0.12, 0.13, 0.025)), "base")
            a.add(_timber(beam((sx * (w / 2 + 0.012), -d * 0.36, z + 0.02), (sx * (w / 2 + 0.012), d * 0.36, h - 0.10), 0.08, 0.08, 0.015)), "base")
    return h


def _keel(a, length, width, height, zr, seed, front_gable=False, rows=5, n_len=7, gable_t=0.80, lantern=True):
    """Keel roof with plaster gables. front_gable turns the ridge to run front to back."""
    roof = KeelRoof(length, width, height, sheer=0.32, prow=0.20)
    Mr = T(0, 0, zr) @ (R('Z', 90) if front_gable else R('Z', 0))
    roof.add_to(a, "root", Mr, rows=rows, n_len=n_len, lap=0.04, seed=seed, keel_ext=0.06, curl=0.10, keel_w=0.11, lantern=lantern)
    for t in (-gable_t, gable_t):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        mottle(g, 0.06, 2.0, seed, hue=P["stone"])
        a.add(g, "base", "root", Mr, smooth=None)
    return roof, Mr


# ----------------------------------------------------------------------------- Invocation Forge (3 x 3)
def build_invocation_forge():
    """Where Invocations are prepared: a low workshop with an open forge mouth, and a fat stone chimney that
    breathes Aether. A rune crystal floats over the chimney (node "float", bobs)."""
    a = Asset("invocation_forge", (3, 3), "army")
    W, Dp, H = 1.86, 1.70, 1.00
    _hall(a, W, Dp, H, 101, door_w=0.0)
    _keel(a, 2.06, 2.10, 0.95, H - 0.05, 41, front_gable=False, rows=5, n_len=7)
    # open forge mouth on the front: a stone arch with the fire behind it
    for j in range(7):
        ang = -8 + 196 * j / 6
        st = stone_block(0.22, 0.20, 0.18, random.Random(110 + j), "stone", "stone_hi")
        x, z = math.cos(math.radians(ang)) * 0.46, 0.34 + math.sin(math.radians(ang)) * 0.46
        a.add(st, "base", "root", T(x, -Dp / 2 - 0.06, z - 0.09) @ R('Y', 90 - ang), smooth=30)
    fire = lathe([(0.0, 0.04), (0.30, 0.04), (0.40, 0.0)], sides=14)
    grad_z(fire, P["aether_dk"], P["aether_core"])
    a.add(fire, "glow", "root", T(0, -Dp / 2 - 0.01, 0.38) @ R('X', 90), smooth=50)
    # anvil and quench trough in front
    anvil = box(0.40, 0.20, 0.16, bevel=0.03, seg=1, taper=1.25, z0=0.26, color=P["iron"])
    a.add(anvil, "metal", "root", T(0.72, -1.14, 0), smooth=30)
    a.add(stone_block(0.26, 0.22, 0.28, random.Random(120), "stone_lo", "stone"), "base", "root", T(0.72, -1.14, 0), smooth=30)
    a.add(_timber(box(0.56, 0.26, 0.22, bevel=0.03, seg=1)), "base", "root", T(-0.78, -1.16, 0), smooth=30)
    a.add(box(0.46, 0.17, 0.02, bevel=0, seg=1, z0=0.21, color=P["aether"]), "glow", "root", T(-0.78, -1.16, 0), smooth=None)
    # the chimney at the back right
    cx, cy = 0.92, 0.86
    prof = _resample([(0.44, 0.0), (0.42, 0.9), (0.34, 1.9), (0.30, 2.5), (0.36, 2.72)], 10)
    stack = lathe(prof, sides=12, square=0.12, cap_top=False, cap_bottom=False)
    grad_z(stack, P["stone_lo"], P["stone_hi"])
    mottle(stack, 0.10, 2.0, 9, hue=P["stone_cool"])
    a.add(stack, "base", "root", T(cx, cy, 0), smooth=45)
    a.add(torus(0.35, 0.035, n=14, m=5, color=P["bronze"]), "metal", "root", T(cx, cy, 2.70), smooth=60)
    a.add(lathe([(0.0, 0.0), (0.27, 0.0)], sides=12, cap_top=False, cap_bottom=False, color=P["aether"]), "glow", "root", T(cx, cy, 2.66), smooth=60)
    zf = 3.12
    a.node("float", (cx, cy, zf))
    rune = crystal(0.13, 0.50, sides=6, tip=0.38, base_tip=0.38, seed=4, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(rune, "glow", "float", T(cx, cy, zf - 0.25), smooth=None)
    ring = torus(0.25, 0.018, n=16, m=5, color=P["bronze"])
    a.add(ring, "metal", "float", T(cx, cy, zf) @ R('X', 68), smooth=60)
    # bellows arm, a banner and stores
    a.add(_timber(beam((-0.50, -Dp / 2 - 0.05, 0.92), (-0.50, -Dp / 2 - 0.42, 0.60), 0.05, 0.05, 0.01)), "base")
    a.add(_timber(beam((-0.94, -Dp / 2 - 0.02, H - 0.08), (-0.94, -Dp / 2 - 0.26, H), 0.045, 0.045, 0.01)), "base")
    a.add(banner(0.26, 0.66, wave=0.04, split=True, nx=3, ny=5, seed=5), "team", "root", T(-0.94, -Dp / 2 - 0.24, H - 0.01), smooth=60)
    add_barrel(a, T(-1.16, 0.92, 0), 0.16, 0.34, seed=11)
    a.add(crate(0.28, 12), "base", "root", T(-1.12, 0.40, 0) @ R('Z', 12), smooth=30)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Paragon Sanctum (3 x 3)
def build_paragon_sanctum():
    """Home of the Paragon: a small temple with its gable and tall door to the front, two braziers at the steps and
    a bronze star in the gable. The Paragon stands just outside the door."""
    a = Asset("paragon_sanctum", (3, 3), "army")
    W, Dp, H = 1.80, 1.84, 1.36
    # plinth with steps down to the front
    stone_rect(a, 2.60, 2.50, 0.26, 0.32, seed=141, block=0.46, skip_front=(-0.52, 0.52))
    for k, (yy, zz) in enumerate(((-1.22, 0.0), (-1.06, 0.10))):
        st = box(0.98, 0.20, 0.12, bevel=0.03, seg=1, z0=zz)
        tint(st, P["stone_hi"])
        mottle(st, 0.08, 2.0, 3 + k, hue=P["stone_cool"])
        a.add(st, "base", "root", T(0, yy, 0), smooth=30)
    Mh = T(0, 0.10, 0.18)
    a.add(_plaster_box(W, Dp, H, seed=14, taper=0.96), "base", "root", Mh, smooth=40)
    for sx in (-1, 1):
        for sy in (-1, 1):
            col = lathe(_resample([(0.13, 0.0), (0.11, 0.2), (0.10, H - 0.15), (0.13, H)], 8), sides=10, cap_top=True, cap_bottom=False)
            grad_z(col, P["stone"], P["stone_hi"])
            a.add(col, "base", "root", Mh @ T(sx * (W / 2 + 0.03), sy * (Dp / 2 + 0.03), 0), smooth=45)
    for sy in (-1, 1):
        a.add(_timber(beam((-W / 2 - 0.08, sy * (Dp / 2 + 0.02), H - 0.02), (W / 2 + 0.08, sy * (Dp / 2 + 0.02), H - 0.02), 0.12, 0.13, 0.025)), "base", "root", Mh)
    door(a, Mh @ T(0, -Dp / 2 - 0.03, 0.0), w=0.70, h=1.14)
    for sx in (-1, 1):
        window(a, Mh @ R('Z', 90 * sx) @ T(0, -W / 2 - 0.01, 0.52), w=0.22, h=0.44)
    roof, Mr = _keel(a, 2.02, 2.12, 1.10, 0.18 + H - 0.05, 51, front_gable=True, rows=6, n_len=7)
    # bronze star and ring in the front gable
    zs = 0.18 + H + 0.46
    a.add(torus(0.22, 0.03, n=16, m=5, color=P["bronze_hi"]), "metal", "root", T(0, -0.86, zs) @ R('X', 90), smooth=60)
    for i in range(4):
        ray = loft([[Vector((-0.03, 0, 0.0)), Vector((0.03, 0, 0.0)), Vector((0, -0.02, 0.0))], [Vector((0, 0, 0.20)), Vector((0.004, 0, 0.20)), Vector((0, -0.004, 0.20))]], color=P["aether_core"])
        a.add(ray, "glow", "root", T(0, -0.88, zs) @ R('Y', 90 * i), smooth=None)
    for sx in (-1, 1):
        _brazier(a, sx * 0.92, -1.10, h=0.78)
        a.add(_timber(beam((sx * 0.62, -0.84, 0.18 + H - 0.10), (sx * 0.62, -1.06, 0.18 + H - 0.02), 0.045, 0.045, 0.01)), "base")
        a.add(banner(0.26, 0.80, wave=0.04, split=True, nx=3, ny=6, seed=sx + 7), "team", "root", T(sx * 0.62, -1.04, 0.18 + H - 0.03), smooth=60)
    crystal_cluster(a, T(1.08, 0.98, 0.24), n=4, r=0.08, h=0.42, spread=0.12, seed=77)
    crystal_cluster(a, T(-1.10, 0.90, 0.24), n=3, r=0.07, h=0.34, spread=0.10, seed=78)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Garrison Hall (3 x 3)
def build_garrison_hall():
    """Barracks for defending squads: thick stone walls to head height, a timber storey, a wide door to the front
    and a round watch turret on the back corner."""
    a = Asset("garrison_hall", (3, 3), "army")
    W, Dp, H = 1.90, 1.60, 1.30
    Mh = T(-0.16, -0.06, 0)
    for j, (ch, dep) in enumerate(((0.40, 0.32), (0.36, 0.28), (0.32, 0.26))):
        stone_rect(a, W + 0.18 - 0.05 * j, Dp + 0.18 - 0.05 * j, ch, dep, z=(0.0, 0.37, 0.70)[j], seed=151 + j, block=0.46 if j % 2 == 0 else 0.56,
                   skip_front=(-0.46, 0.46) if j < 2 else None, M=Mh)
    a.add(_plaster_box(W, Dp, H, seed=15, taper=0.97), "base", "root", Mh, smooth=40)
    for sx in (-1, 1):
        for sy in (-1, 1):
            a.add(_timber(beam((sx * (W / 2 + 0.02), sy * (Dp / 2 + 0.02), 1.0), (sx * (W / 2 - 0.01), sy * (Dp / 2 - 0.01), H + 0.04), 0.13, 0.13, 0.03)), "base", "root", Mh)
    for sy in (-1, 1):
        a.add(_timber(beam((-W / 2 - 0.05, sy * (Dp / 2 + 0.01), H - 0.02), (W / 2 + 0.05, sy * (Dp / 2 + 0.01), H - 0.02), 0.12, 0.13, 0.025)), "base", "root", Mh)
    door(a, Mh @ T(0, -Dp / 2 - 0.05, 0.0), w=0.78, h=0.98, bands=3, round_top=False)
    for sx in (-1, 1):
        window(a, Mh @ T(sx * 0.66, -Dp / 2 - 0.01, 1.02), w=0.20, h=0.22, arch=False)
        add_shield(a, Mh @ T(sx * 0.66, -Dp / 2 - 0.08, 0.62) @ R('X', 6), r=0.16)
    roof = KeelRoof(2.00, 1.96, 0.92, sheer=0.30, prow=0.18)
    Mr = Mh @ T(0, 0, H - 0.05)
    roof.add_to(a, "root", Mr, rows=5, n_len=7, lap=0.04, seed=61, keel_ext=0.05, curl=0.10, keel_w=0.11)
    for t in (-0.80, 0.80):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        a.add(g, "base", "root", Mr, smooth=None)
    # watch turret on the back right corner
    tx, ty = 0.98, 0.94
    prof = _resample([(0.44, 0.0), (0.42, 0.8), (0.38, 1.9), (0.44, 2.14)], 10)
    tw = lathe(prof, sides=12, square=0.14, cap_top=True, cap_bottom=False)
    grad_z(tw, P["stone_lo"], P["stone_hi"])
    mottle(tw, 0.10, 2.0, 12, hue=P["stone_cool"])
    a.add(tw, "base", "root", T(tx, ty, 0), smooth=45)
    for i in range(6):   # merlons
        ang = math.radians(60 * i + 15)
        m = stone_block(0.20, 0.16, 0.20, random.Random(160 + i), "stone", "stone_hi")
        a.add(m, "base", "root", T(tx + math.cos(ang) * 0.36, ty + math.sin(ang) * 0.36, 2.12) @ R('Z', math.degrees(ang) + 90), smooth=30)
    a.add(_timber(beam((tx, ty, 2.12), (tx, ty, 3.05), 0.05, 0.05, 0.01)), "base")
    _pennant(a, T(tx, ty, 3.02) @ R('Z', 90), w=0.30, h=0.62, seed=3)
    window(a, T(tx, ty, 0) @ R('Z', 135) @ T(0, -0.43, 1.30), w=0.14, h=0.24)
    _weapon_rack(a, -1.02, -1.20, rot=0)
    add_barrel(a, T(0.52, -1.20, 0), 0.15, 0.32, seed=21)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Muster Field (4 x 4)
def build_muster_field():
    """An open drill yard: a low stone kerb around packed earth, kept flat and empty in the middle for the squads
    the game stands there. Banners at the corners, racks and a dummy along the back."""
    a = Asset("muster_field", (4, 4), "army")
    stone_rect(a, 3.72, 3.72, 0.20, 0.26, seed=171, block=0.50, skip_front=(-0.70, 0.70))
    yard = grid(12, 12, 3.30, 3.30)
    yl = lay(yard)
    for v in yard.verts:
        k = 0.5 + 0.5 * math.sin(v.co.x * 2.3 + 1.0) * math.sin(v.co.y * 1.9)
        c = mix(P["soil"], P["path"], 0.35 + 0.25 * k)
        v[yl] = (c[0], c[1], c[2], 1.0)
        v.co.z = 0.035
    a.add(yard, "base", smooth=60)
    for i in range(3):   # chalk drill lines across the yard
        ln = box(2.30, 0.045, 0.012, bevel=0, seg=1, z0=0.036, color=P["plaster"])
        a.add(ln, "base", "root", T(0, -0.70 + 0.70 * i, 0), smooth=None)
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * 1.76, sy * 1.76
            a.add(stone_block(0.36, 0.36, 0.44, random.Random(180 + sx + 3 * sy), "stone", "stone_hi", seg=2, bevel=0.2), "base", "root", T(x, y, 0), smooth=32)
            a.add(_timber(beam((x, y, 0.40), (x - sx * 0.04, y - sy * 0.04, 2.25), 0.07, 0.07, 0.015)), "base")
            a.add(_timber(beam((x - sx * 0.04, y - sy * 0.04, 2.16), (x - sx * 0.36, y - sy * 0.04, 2.20), 0.04, 0.04, 0.008)), "base")
            a.add(banner(0.30, 0.90, wave=0.05, split=True, nx=3, ny=7, seed=sx + 2 * sy), "team", "root", T(x - sx * 0.21, y - sy * 0.05, 2.19), smooth=60)
            a.add(icosphere(0.06, 2, color=P["aether"]), "glow", "root", T(x - sx * 0.04, y - sy * 0.04, 2.32), smooth=60)
    _weapon_rack(a, -0.95, 1.62, rot=180)
    _weapon_rack(a, 0.10, 1.62, rot=180)
    _dummy(a, 1.05, 1.56)
    a.add(crate(0.30, 31), "base", "root", T(-1.58, 0.70, 0.02) @ R('Z', 8), smooth=30)
    add_barrel(a, T(1.60, 0.62, 0.02), 0.15, 0.32, seed=33)
    _dress(a, points=[(-1.86, -0.90), (1.86, -0.90), (-1.86, 0.90), (1.86, 0.90)])
    return a.finish(ao_strength=0.5)


# ----------------------------------------------------------------------------- Sky Dock (4 x 4)
def build_sky_dock():
    """Where the skyship moors and raids launch. A timber pier on stone piers runs to the front edge, between two
    tall mooring masts with bronze rings; a dock hut, a cargo boom and stores stand at the back."""
    a = Asset("sky_dock", (4, 4), "army")
    rnd = random.Random(191)
    stone_rect(a, 3.70, 1.70, 0.44, 0.34, seed=191, block=0.50, M=T(0, 1.00, 0))
    slab = box(3.40, 1.42, 0.06, bevel=0.01, seg=1, z0=0.40)
    tint(slab, P["stone_hi"])
    mottle(slab, 0.08, 1.8, 4, hue=P["stone_cool"])
    a.add(slab, "base", "root", T(0, 1.00, 0), smooth=30)
    # the pier: planks on beams on four stone piers
    zd = 0.52
    for (x, y) in ((-0.78, -0.30), (0.78, -0.30), (-0.78, -1.50), (0.78, -1.50)):
        a.add(stone_block(0.40, 0.40, zd - 0.10, rnd, "stone_lo", "stone_hi", seg=2, bevel=0.2), "base", "root", T(x, y, 0), smooth=32)
    for x in (-0.78, 0.0, 0.78):
        a.add(_timber(beam((x, 0.30, zd - 0.07), (x, -1.84, zd - 0.07), 0.12, 0.12, 0.02)), "base")
    for i in range(11):
        y = 0.22 - 0.20 * i
        pk = box(2.04 + rnd.uniform(-0.05, 0.05), 0.175, 0.055, bevel=0.012, seg=1, z0=zd)
        c = jitter(mix(P["timber"], P["timber_hi"], rnd.random()), rnd)
        grad_z(pk, mul(c, 0.92), c)
        a.add(pk, "base", "root", T(rnd.uniform(-0.02, 0.02), y, 0) @ R('Z', rnd.uniform(-1.2, 1.2)), smooth=30)
    # two mooring masts at the front corners of the pier
    for sx in (-1, 1):
        x = sx * 1.22
        a.add(stone_block(0.44, 0.44, 0.40, rnd, "stone", "stone_hi", seg=2, bevel=0.2), "base", "root", T(x, -1.62, 0), smooth=32)
        a.add(_timber(beam((x, -1.62, 0.36), (x - sx * 0.10, -1.60, 3.30), 0.13, 0.13, 0.03, sag=0.05, up=(sx, 0, 0))), "base")
        a.add(torus(0.20, 0.035, n=14, m=5, color=P["bronze"]), "metal", "root", T(x - sx * 0.30, -1.61, 2.30) @ R('X', 90), smooth=60)
        a.add(_timber(beam((x - sx * 0.07, -1.61, 2.44), (x - sx * 0.30, -1.61, 2.48), 0.05, 0.05, 0.01)), "base")
        a.add(icosphere(0.09, 2, color=P["aether"]), "glow", "root", T(x - sx * 0.10, -1.60, 3.40), smooth=60)
        a.add(lathe([(0.03, 0.0), (0.11, 0.02), (0.0, 0.12)], sides=8, color=P["bronze"]), "metal", "root", T(x - sx * 0.10, -1.60, 3.46), smooth=40)
        _pennant(a, T(x - sx * 0.10, -1.58, 3.20) @ R('Z', 90 * sx), w=0.26, h=0.56, seed=sx)
    _rope_swag(a, [(-1.30, -1.61, 2.86), (0.0, -1.61, 2.70), (1.30, -1.61, 2.86)], sag=0.22)
    for sx in (-1, 1):   # bollards with rope on the pier's front edge
        a.add(_timber(lathe([(0.07, 0.0), (0.08, 0.20), (0.10, 0.24), (0.06, 0.28)], sides=8)), "base", "root", T(sx * 0.80, -1.70, zd + 0.05), smooth=45)
        a.add(torus(0.085, 0.018, n=10, m=4, color=P["rope"]), "base", "root", T(sx * 0.80, -1.70, zd + 0.13), smooth=60)
    # dock hut at the back left
    hx_, hy_ = -1.02, 1.04
    a.add(_plaster_box(1.10, 0.96, 0.84, seed=19), "base", "root", T(hx_, hy_, 0.44), smooth=40)
    hut = KeelRoof(1.36, 1.30, 0.62, sheer=0.32, prow=0.20)
    Mh = T(hx_, hy_, 0.44 + 0.80)
    hut.add_to(a, "root", Mh, rows=4, n_len=5, lap=0.035, seed=71, keel_ext=0.05, curl=0.09, lantern=False, keel_w=0.08)
    for t in (-0.74, 0.74):
        g = hut.gable(t)
        grad_z(g, P["plaster_lo"], P["plaster"])
        a.add(g, "base", "root", Mh, smooth=None)
    door(a, T(hx_, hy_ - 0.50, 0.44), w=0.34, h=0.62, bands=1)
    window(a, T(hx_ + 0.34, hy_ - 0.49, 0.72), w=0.16, h=0.20)
    # cargo boom at the back right, with a hanging crate
    bx, by = 1.18, 1.02
    a.add(_timber(beam((bx, by, 0.44), (bx, by, 2.30), 0.12, 0.12, 0.025)), "base")
    a.add(_timber(beam((bx, by, 2.18), (bx - 0.95, by - 0.70, 2.52), 0.08, 0.08, 0.018)), "base")
    a.add(_timber(beam((bx, by, 1.50), (bx - 0.50, by - 0.37, 2.32), 0.06, 0.06, 0.012)), "base")
    a.add(box(0.018, 0.018, 0.74, bevel=0, color=P["rope"]), "base", "root", T(bx - 0.93, by - 0.69, 1.76), smooth=None)
    a.add(crate(0.30, 41), "base", "root", T(bx - 0.93, by - 0.69, 1.46) @ R('Z', 20), smooth=30)
    a.add(crate(0.32, 42), "base", "root", T(0.30, 1.30, 0.46) @ R('Z', 10), smooth=30)
    a.add(crate(0.26, 43), "base", "root", T(0.34, 1.26, 0.78) @ R('Z', 34), smooth=30)
    add_barrel(a, T(0.72, 0.60, 0.46), 0.16, 0.34, seed=44)
    add_barrel(a, T(1.50, 0.48, 0.46), 0.14, 0.30, seed=45)
    _dress(a, points=[(-1.86, -1.86), (1.86, -1.86), (-1.58, 1.62, 0.44), (1.58, 1.62, 0.44)])
    return a.finish(ao_dist=1.3)


# ----------------------------------------------------------------------------- Research Spire (3 x 3)
def build_research_spire():
    """The tall one: a slender stone and plaster tower with a reading gallery, topped by an open bronze armillary
    around a star crystal. Rings spin (node "rings"), the crystal bobs (node "crystal"). About seven tiles tall,
    and it leans a little, like every tower here."""
    a = Asset("research_spire", (3, 3), "army")
    stone_ring(a, 1.22, 14, 0.46, 0.38, seed=201)
    stone_ring(a, 1.06, 13, 0.36, 0.30, z=0.42, seed=202, phase=14)
    prof = _resample([(0.86, 0.0), (0.88, 0.70), (0.74, 2.00), (0.62, 3.40), (0.56, 4.40), (0.64, 4.70)], 18)
    shaft = lathe(prof, sides=18, square=0.16, cap_top=True, cap_bottom=False)
    grad_z(shaft, P["plaster_lo"], P["plaster"])
    mottle(shaft, 0.07, 1.8, 23, hue=P["stone"])
    wobble(shaft, 0.016, 0.9, 9)
    a.add(shaft, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.9, 4.2, 20, seed=28)
    for z in (1.92, 3.36):
        rr = _radius_at(prof, z)
        belt = lathe([(rr, z), (rr + 0.045, z + 0.02), (rr + 0.045, z + 0.12), (rr, z + 0.14)], sides=18, square=0.16, cap_top=False, cap_bottom=False)
        a.add(_timber(belt), "base", smooth=40)
    door(a, T(0, -0.885, 0.0), w=0.48, h=0.90)
    for ang, z in ((0, 2.50), (120, 1.30), (-115, 3.00), (60, 3.80), (180, 2.20)):
        rr = _radius_at(prof, z + 0.15)
        window(a, R('Z', ang) @ T(0, -rr - 0.01, z) @ R('X', 3), w=0.20, h=0.32)
    # shelf of books and scrolls by the door, and a bronze telescope on the gallery
    a.add(crate(0.28, 51), "base", "root", T(0.88, -0.92, 0) @ R('Z', 16), smooth=30)
    add_barrel(a, T(-0.92, -0.86, 0), 0.14, 0.30, seed=52)
    zg = 4.70
    for i in range(8):
        ang = math.radians(45 * i)
        c, s = math.cos(ang), math.sin(ang)
        a.add(_timber(beam((c * 0.56, s * 0.56, zg - 0.50), (c * 1.02, s * 1.02, zg), 0.08, 0.08, 0.018, sag=-0.07)), "base")
    a.add(wedge_deck(0.2, 1.06, zg, 0.09, n=16, seed=8), "base", smooth=None)
    for i in range(8):
        ang = math.radians(22.5 + 45 * i)
        c, s = math.cos(ang) * 0.98, math.sin(ang) * 0.98
        a.add(_timber(beam((c, s, zg + 0.08), (c * 1.02, s * 1.02, zg + 0.44), 0.055, 0.055, 0.012)), "base")
    a.add(torus(1.00, 0.028, n=18, m=5, color=P["timber_hi"]), "base", "root", T(0, 0, zg + 0.44), smooth=50)
    scope = lathe([(0.05, 0.0), (0.06, 0.05), (0.08, 0.50), (0.09, 0.52)], sides=10, cap_top=False, cap_bottom=False, color=P["bronze"])
    grad_z(scope, P["bronze_lo"], P["bronze_hi"])
    a.add(scope, "metal", "root", T(0.62, -0.50, zg + 0.42) @ R('Z', 40) @ R('X', -62), smooth=45)
    a.add(_timber(beam((0.62, -0.50, zg + 0.08), (0.62, -0.50, zg + 0.46), 0.045, 0.045, 0.01)), "base")
    # drum, four posts and a ring beam carrying the armillary
    drum = lathe([(0.50, zg), (0.46, zg + 0.60), (0.52, zg + 0.70)], sides=14, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    a.add(drum, "base", smooth=50)
    for i in range(3):
        window(a, R('Z', 120 * i + 30) @ T(0, -0.49, zg + 0.20), w=0.16, h=0.26)
    zr = zg + 0.70
    for i in range(4):
        ang = math.radians(45 + 90 * i)
        c, s = math.cos(ang), math.sin(ang)
        post = sweep(_bezier((c * 0.46, s * 0.46, zr), (c * 0.86, s * 0.86, zr + 0.55), (c * 0.40, s * 0.40, zr + 1.28), 8), sec_rect(0.09, 0.09, 0.02),
                     scale=lambda t: 1.0 - 0.45 * t, up=(-s, c, 0), color=P["bronze"])
        grad_z(post, P["bronze_lo"], P["bronze_hi"])
        a.add(post, "metal", smooth=45)
    zc = zr + 0.72
    a.node("rings", (0, 0, zc))
    for tilt, rr, ph in ((0, 0.50, 0), (66, 0.44, 30), (-58, 0.39, 80)):
        ring = torus(rr, 0.024, n=24, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", "rings", T(0, 0, zc) @ R('Z', ph) @ R('X', tilt), smooth=60)
        a.add(icosphere(0.045, 2, color=P["aether"]), "glow", "rings", T(0, 0, zc) @ R('Z', ph) @ R('X', tilt) @ T(rr, 0, 0), smooth=60)
    a.node("crystal", (0, 0, zc))
    star = crystal(0.16, 0.62, sides=6, tip=0.40, base_tip=0.40, seed=14, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    a.add(star, "crystal", "crystal", T(0, 0, zc - 0.31), smooth=None)
    a.add(lathe([(0.05, 0.0), (0.07, 0.03), (0.0, 0.30)], sides=8, color=P["bronze_hi"]), "metal", "root", T(0, 0, zr + 1.26), smooth=40)
    a.lean_all(dx=0.06, dy=0.03, height=7.0, power=1.7)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Wisp Lodge (2 x 2)
def build_wisp_lodge():
    """A small round home for the builder Wisps: a plaster beehive on a stone ring under a curled clay cap, with a
    glowing round door. Two Wisps drift beside it (node "float", bobs)."""
    a = Asset("wisp_lodge", (2, 2), "economy")
    stone_ring(a, 0.86, 10, 0.34, 0.28, seed=211)
    prof = _resample([(0.66, 0.20), (0.72, 0.60), (0.66, 1.00), (0.52, 1.30)], 10)
    body = lathe(prof, sides=14, square=0.10, cap_top=True, cap_bottom=False)
    grad_z(body, P["plaster_lo"], P["plaster"])
    mottle(body, 0.07, 2.0, 25, hue=P["stone"])
    a.add(body, "base", smooth=50)
    belt = lathe([(0.67, 0.98), (0.715, 1.00), (0.715, 1.09), (0.66, 1.11)], sides=14, square=0.10, cap_top=False, cap_bottom=False)
    a.add(_timber(belt), "base", smooth=40)
    cap = cap_roof(0.76, 1.05, rows=5, lap=0.035, flare=0.20, sides=14, seed=33, power=1.5)
    bend_above(cap, 1.05 * 0.50, 1.05, 50, direction=(0.8, -0.6))
    a.add(cap, _SP.ROOF_ROLE, "root", T(0, 0, 1.26), smooth=45)
    # round glowing door and two round windows
    a.add(lathe([(0.0, 0.03), (0.22, 0.03), (0.24, 0.0)], sides=14, color=P["aether"]), "glow", "root", T(0, -0.70, 0.56) @ R('X', 90), smooth=50)
    a.add(_timber(torus(0.24, 0.04, n=14, m=5)), "base", "root", T(0, -0.71, 0.56) @ R('X', 90), smooth=60)
    for ang in (112, -112):
        Mw = R('Z', ang) @ T(0, -0.70, 0.74) @ R('X', 90)
        a.add(lathe([(0.0, 0.02), (0.10, 0.02), (0.11, 0.0)], sides=10, color=P["aether_core"]), "glow", "root", Mw, smooth=50)
        a.add(_timber(torus(0.11, 0.025, n=10, m=5)), "base", "root", Mw @ T(0, 0.012, 0), smooth=60)
    # a little step, a tool crate and a lamp
    a.add(stone_block(0.40, 0.24, 0.14, random.Random(215), "stone", "stone_hi"), "base", "root", T(0, -0.84, 0), smooth=30)
    a.add(crate(0.22, 61), "base", "root", T(0.70, -0.72, 0) @ R('Z', 20), smooth=30)
    a.add(_timber(beam((-0.74, -0.76, 0.0), (-0.66, -0.68, 0.60), 0.035, 0.035, 0.008)), "base")
    # ---- two Wisps: bright motes with a small tail
    zf = 1.05
    a.node("float", (0, 0, zf))
    for k, (x, y, z, s) in enumerate(((0.80, -0.50, 1.10, 1.0), (-0.78, 0.30, 1.62, 0.8))):
        a.add(icosphere(0.085 * s, 2, color=P["aether_core"]), "glow", "float", T(x, y, z), smooth=60)
        tail = lathe([(0.0, -0.22 * s), (0.04 * s, -0.08 * s), (0.065 * s, 0.0)], sides=8, cap_top=False, cap_bottom=False)
        grad_z(tail, P["aether_dk"], P["aether"])
        a.add(tail, "glow", "float", T(x, y, z - 0.05 * s) @ R('Y', 18 if k == 0 else -24), smooth=60)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- traps (1 x 1, flat to the ground)
def build_snapmine():
    """A shallow bronze dish sunk in a ring of turned earth, with a ring of teeth around a small Aether core."""
    a = Asset("snapmine", (1, 1), "trap")
    rnd = random.Random(301)
    earth = lathe([(0.0, 0.012), (0.30, 0.02), (0.44, 0.0)], sides=14, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.16, 4.0, 3, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    dish = lathe([(0.0, 0.035), (0.20, 0.03), (0.30, 0.06), (0.33, 0.045), (0.34, 0.015)], sides=14, cap_top=False, cap_bottom=False, color=P["bronze"])
    grad_z(dish, P["bronze_lo"], P["bronze_hi"])
    a.add(dish, "metal", smooth=45)
    for i in range(10):   # teeth, folded almost flat
        ang = 36 * i + rnd.uniform(-4, 4)
        tooth = lathe([(0.035, 0.0), (0.03, 0.03), (0.0, 0.10)], sides=4, color=P["bronze_hi"])
        a.add(tooth, "metal", "root", R('Z', ang) @ T(0.27, 0, 0.055) @ R('Y', -62), smooth=None)
    core = lathe([(0.0, 0.03), (0.07, 0.025), (0.10, 0.0)], sides=10, cap_bottom=False)
    grad_z(core, P["aether_dk"], P["aether_core"])
    a.add(core, "glow", "root", T(0, 0, 0.035), smooth=50)
    for i in range(3):   # a few pebbles on the rim
        ang = rnd.uniform(0, 6.283)
        pb = rock(rnd.uniform(0.03, 0.05), seed=310 + i, squash=(1, 1, 0.6))
        grad_z(pb, P["stone_lo"], P["stone_hi"])
        a.add(pb, "base", "root", T(math.cos(ang) * 0.40, math.sin(ang) * 0.40, 0.01), smooth=None)
    return a.finish(ao_strength=0.5)


def build_launch_plate():
    """A sprung timber plate in a stone frame. Two glowing chevrons point to the front, the way it throws."""
    a = Asset("launch_plate", (1, 1), "trap")
    stone_rect(a, 0.94, 0.94, 0.07, 0.14, seed=321, block=0.30)
    plate = box(0.68, 0.68, 0.035, bevel=0.012, seg=1, z0=0.045)
    for v in plate.verts:   # the front edge sits a little proud: it is the lip that flicks up
        if v.co.y < -0.2:
            v.co.z += 0.02
    grad_z(plate, P["timber_lo"], P["timber_hi"])
    mottle(plate, 0.10, 6.0, 5)
    a.add(plate, "base", smooth=30)
    for x in (-0.24, 0.24):   # bronze straps along the plate
        strap = box(0.07, 0.70, 0.012, bevel=0.004, seg=1, z0=0.082, color=P["bronze"])
        a.add(strap, "metal", "root", T(x, 0, 0), smooth=30)
    for k, y in enumerate((-0.12, 0.10)):   # chevrons pointing to the front (toward -Y here, +Z in the game)
        for sx in (-1, 1):
            bar = box(0.20, 0.045, 0.012, bevel=0, seg=1, z0=0.084)
            tint(bar, P["aether"] if k == 0 else P["aether_dk"])
            a.add(bar, "glow", "root", T(sx * 0.065, y, 0) @ R('Z', sx * 38), smooth=None)
    for sx in (-1, 1):   # hinge pins at the back
        a.add(lathe([(0.03, -0.05), (0.035, 0.0), (0.03, 0.05)], sides=8, color=P["bronze_hi"]), "metal", "root", T(sx * 0.26, 0.36, 0.085) @ R('Y', 90), smooth=45)
    return a.finish(ao_strength=0.5)


def build_skyburst_mine():
    """Against flyers: a bronze star of four folded petals round a lens that looks straight up."""
    a = Asset("skyburst_mine", (1, 1), "trap")
    earth = lathe([(0.0, 0.012), (0.30, 0.02), (0.44, 0.0)], sides=14, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.16, 4.0, 7, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    for i in range(4):   # petals: long flat triangles pointing outward
        petal = loft([[Vector((0.10, -0.11, 0.03)), Vector((0.10, 0.11, 0.03)), Vector((0.10, 0.0, 0.07))],
                      [Vector((0.40, -0.012, 0.02)), Vector((0.40, 0.012, 0.02)), Vector((0.40, 0.0, 0.035))]], color=P["bronze"])
        grad_z(petal, P["bronze_lo"], P["bronze_hi"])
        a.add(petal, "metal", "root", R('Z', 90 * i + 45), smooth=None)
    hub = lathe([(0.17, 0.02), (0.16, 0.07), (0.11, 0.09)], sides=12, cap_top=False, cap_bottom=False, color=P["bronze"])
    grad_z(hub, P["bronze_lo"], P["bronze_hi"])
    a.add(hub, "metal", smooth=45)
    lens = lathe([(0.0, 0.11), (0.07, 0.10), (0.11, 0.085)], sides=12, cap_bottom=False)
    grad_z(lens, P["aether"], P["aether_core"])
    a.add(lens, "glow", smooth=60)
    return a.finish(ao_strength=0.5)


def build_great_charge():
    """A large blast: the iron-bound lid of a buried powder cask, with a bronze fuse cap and four glowing vents."""
    a = Asset("great_charge", (1, 1), "trap")
    earth = lathe([(0.0, 0.012), (0.36, 0.025), (0.47, 0.0)], sides=16, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.16, 4.0, 11, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    lid = lathe([(0.0, 0.10), (0.30, 0.10), (0.36, 0.08), (0.37, 0.02)], sides=16, cap_bottom=False)
    grad_z(lid, P["timber_lo"], P["timber_hi"])
    mottle(lid, 0.12, 7.0, 4)
    a.add(lid, "base", smooth=40)
    for rr, z in ((0.365, 0.05), (0.20, 0.102)):
        band = torus(rr, 0.016, n=18, m=4, color=P["iron"], squash=0.6)
        a.add(band, "metal", "root", T(0, 0, z), smooth=60)
    capb = lathe([(0.07, 0.10), (0.08, 0.125), (0.04, 0.14), (0.0, 0.145)], sides=10, color=P["bronze"])
    grad_z(capb, P["bronze_lo"], P["bronze_hi"])
    a.add(capb, "metal", smooth=45)
    for i in range(4):   # vents glowing through the lid
        vent = box(0.11, 0.03, 0.01, bevel=0, seg=1, z0=0.101, color=P["aether"])
        a.add(vent, "glow", "root", R('Z', 90 * i + 45) @ T(0.27, 0, 0), smooth=None)
    return a.finish(ao_strength=0.5)


def build_whirlwind_snare():
    """A vortex: a bronze spiral laid flat in the turf, winding in to a small crystal that pulls the air."""
    a = Asset("whirlwind_snare", (1, 1), "trap")
    earth = lathe([(0.0, 0.012), (0.34, 0.02), (0.46, 0.0)], sides=16, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.14, 4.0, 13, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    for arm in range(3):
        path = []
        for j in range(15):
            t = j / 14
            ang = math.radians(120 * arm + 300 * t)
            rr = 0.40 - 0.31 * t
            path.append(Vector((math.cos(ang) * rr, math.sin(ang) * rr, 0.03 + 0.03 * t)))
        coil = sweep(path, sec_circle(1.0, 5), scale=lambda t: 0.026 - 0.012 * t, cap=True, color=P["bronze"])
        grad_z(coil, P["bronze_lo"], P["bronze_hi"])
        a.add(coil, "metal", smooth=60)
        a.add(icosphere(0.032, 1, color=P["aether"]), "glow", "root", T(path[0].x, path[0].y, 0.045), smooth=60)
    eye = crystal(0.055, 0.12, sides=6, tip=0.45, base_tip=0.30, seed=5, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(eye, "glow", "root", T(0, 0, 0.02), smooth=None)
    return a.finish(ao_strength=0.5)


def build_phantom_cage():
    """Spectral defenders: a stone-framed pit under an iron grate, with a cold light rising through the bars."""
    a = Asset("phantom_cage", (1, 1), "trap")
    stone_rect(a, 0.94, 0.94, 0.08, 0.16, seed=341, block=0.31)
    pit = box(0.62, 0.62, 0.012, bevel=0, seg=1, z0=0.02)
    pl = lay(pit)
    for v in pit.verts:
        k = min(1.0, math.hypot(v.co.x, v.co.y) / 0.42)
        c = mix(P["shard_hi"], P["aether_dk"], k)
        v[pl] = (c[0], c[1], c[2], 1.0)
    a.add(pit, "glow", smooth=None)
    for i in range(5):   # the grate: five bars one way, two the other
        x = -0.24 + 0.12 * i
        a.add(box(0.035, 0.66, 0.03, bevel=0.008, seg=1, z0=0.06, color=P["iron"]), "metal", "root", T(x, 0, 0), smooth=30)
    for y in (-0.16, 0.16):
        a.add(box(0.66, 0.045, 0.025, bevel=0.008, seg=1, z0=0.075, color=P["iron_lo"]), "metal", "root", T(0, y, 0), smooth=30)
    a.add(torus(0.07, 0.016, n=10, m=4, color=P["bronze"]), "metal", "root", T(0, -0.33, 0.105) @ R('X', 20), smooth=60)
    return a.finish(ao_strength=0.5)


# ----------------------------------------------------------------------------- Cometcaster (3 x 3): lobs boulders
def build_cometcaster():
    """A squat stone emplacement carrying a fat bronze mortar on a turning timber cradle, with a glowing boulder
    in its mouth and more stacked beside it. The mortar points steeply up: it cannot hit what stands next to it."""
    a = Asset("cometcaster", (3, 3), "defense")
    rnd = random.Random(401)
    stone_ring(a, 1.36, 16, 0.42, 0.40, seed=401)
    stone_ring(a, 1.20, 15, 0.36, 0.32, z=0.38, seed=402, phase=12)
    top = lathe([(0.0, 0.72), (0.6, 0.72), (1.02, 0.70)], sides=22, cap_top=False, cap_bottom=False)
    densify(top, 0.3)
    tint(top, P["stone_hi"])
    mottle(top, 0.09, 1.8, 6, hue=P["stone_cool"])
    a.add(top, "base", smooth=60)
    a.add(torus(0.92, 0.035, n=24, m=5, color=P["bronze"], squash=0.6), "metal", "root", T(0, 0, 0.73), smooth=60)
    for ang in (45, 135, 225, 315):   # shields on the base
        add_shield(a, R('Z', ang) @ T(0, -1.22, 0.42) @ R('X', 6), r=0.20)
    # ammunition: raw boulders stacked on the back of the base, one already glowing
    for k, (x, y, z, r) in enumerate(((-0.72, 0.62, 0.72, 0.22), (-0.42, 0.84, 0.72, 0.20), (-0.60, 0.74, 1.02, 0.18))):
        rk = rock(r, seed=410 + k, squash=(1, 1, 0.9), rough=0.24, sub=2)
        grad_z(rk, P["skystone_lo"], P["skystone_hi"])
        a.add(rk, "base", "root", T(x, y, z + r * 0.6), smooth=None)
    # ---- the turning head: cradle, mortar and the loaded boulder
    zt = 0.76
    a.node("head", (0, 0, zt))
    tt = lathe([(0.66, zt), (0.68, zt + 0.06), (0.58, zt + 0.14), (0.0, zt + 0.14)], sides=20, color=P["timber"])
    a.add(_timber(tt), "base", "head", smooth=40)
    for sx in (-1, 1):   # cradle cheeks
        ch = _timber(box(0.14, 0.92, 0.66, bevel=0.03, seg=1, taper=1.0, taper_y=0.62))
        a.add(ch, "base", "head", T(sx * 0.40, 0.0, zt + 0.12), smooth=30)
        a.add(torus(0.13, 0.03, n=12, m=5, color=P["bronze"]), "metal", "head", T(sx * 0.48, 0.0, zt + 0.52) @ R('Y', 90), smooth=60)
    tilt = 58   # degrees above the horizon
    # The barrel's axis is local +Z. R('X', -angle) tips it toward the back, so the half turn about Z brings it
    # to the front (-Y) with every offset along it unchanged.
    Mb = R('Z', 180) @ T(0, 0, zt + 0.52) @ R('X', -(90 - tilt))
    barrel = lathe([(0.24, -0.34), (0.33, -0.26), (0.34, 0.10), (0.29, 0.62), (0.34, 0.70), (0.36, 0.78), (0.30, 0.80)], sides=16,
                   cap_top=False, cap_bottom=True, color=P["bronze"])
    grad_z(barrel, P["bronze_lo"], P["bronze_hi"])
    a.add(barrel, "metal", "head", Mb, smooth=45)
    for z in (0.02, 0.44):
        a.add(torus(0.335, 0.03, n=16, m=5, color=P["iron"]), "metal", "head", Mb @ T(0, 0, z), smooth=60)
    comet = rock(0.25, seed=420, squash=(1, 1, 1), rough=0.20, sub=2)
    grad_z(comet, P["aether_dk"], P["aether_core"])
    a.add(comet, "glow", "head", Mb @ T(0, 0, 0.80), smooth=None)
    a.add(_timber(beam((0, -0.44, zt + 0.14), (0, -0.30, zt + 0.58), 0.08, 0.08, 0.015)), "base", "head", smooth=30)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Stormpiercer (2 x 2): bolts at flyers
def build_stormpiercer():
    """A tall harpoon thrower aimed at the sky: a stone drum, a turning cradle, two swept bronze limbs like wings
    and one long glowing bolt, under a lightning rod."""
    a = Asset("stormpiercer", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.36, 0.34, seed=431)
    prof = _resample([(0.68, 0.0), (0.72, 0.30), (0.64, 1.00), (0.58, 1.50), (0.64, 1.62)], 10)
    drum = lathe(prof, sides=20, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    mottle(drum, 0.07, 2.4, 33, hue=P["stone"])
    wobble(drum, 0.012, 1.3, 7)
    a.add(drum, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.42, 1.36, 10, seed=35)
    for z in (0.92, 1.50):
        rr = _radius_at(prof, z)
        a.add(_timber(lathe([(rr, z), (rr + 0.045, z + 0.02), (rr + 0.045, z + 0.11), (rr, z + 0.13)], sides=20, cap_top=False, cap_bottom=False)), "base", smooth=40)
    window(a, T(0, -0.685, 0.56) @ R('X', 3), w=0.18, h=0.28)
    for ang in (120, 240):
        add_shield(a, R('Z', ang) @ T(0, -0.70, 0.72) @ R('X', 4), r=0.19)
    # ---- the turning head
    zt = 1.64
    a.node("head", (0, 0, zt))
    tt = lathe([(0.40, zt), (0.42, zt + 0.05), (0.32, zt + 0.12), (0.0, zt + 0.12)], sides=16, color=P["bronze"])
    grad_z(tt, P["bronze_lo"], P["bronze_hi"])
    a.add(tt, "metal", "head", smooth=40)
    for sx in (-1, 1):
        ch = _timber(box(0.09, 0.44, 0.52, bevel=0.03, seg=1, taper=1.0, taper_y=0.6))
        a.add(ch, "base", "head", T(sx * 0.22, 0.0, zt + 0.10), smooth=30)
    tilt = 66
    # The stock runs along local +Z; the half turn about Z leans it toward the front (-Y), as for the Cometcaster.
    Ms = R('Z', 180) @ T(0, 0, zt + 0.46) @ R('X', -(90 - tilt))
    stock = _timber(beam((0, 0, -0.50), (0, 0, 1.20), 0.14, 0.12, 0.03))
    a.add(stock, "base", "head", Ms, smooth=30)
    for sx in (-1, 1):   # swept limbs, in the plane across the stock
        limb = sweep(_bezier((0, 0.0, 0.86), (sx * 0.52, 0.0, 1.00), (sx * 0.74, 0.0, 0.42), 9), sec_rect(0.07, 0.11, 0.02),
                     scale=lambda t: 1.0 - 0.5 * t, up=(0, 1, 0), color=P["bronze"])
        grad_z(limb, P["bronze_lo"], P["bronze_hi"])
        a.add(limb, "metal", "head", Ms, smooth=40)
        a.add(beam((sx * 0.74, 0.0, 0.42), (0, 0.0, 0.06), 0.02, 0.02, 0.0, color=P["rope"]), "base", "head", Ms, smooth=None)
    bolt = crystal(0.06, 1.50, sides=5, tip=0.22, base_tip=0.06, seed=9, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(bolt, "glow", "head", Ms @ T(0, -0.10, 0.02), smooth=None)
    a.add(torus(0.10, 0.02, n=12, m=5, color=P["bronze_hi"]), "metal", "head", Ms @ T(0, -0.10, 1.16), smooth=60)
    # lightning rod behind the cradle
    a.add(beam((0, 0.26, zt + 0.12), (0, 0.30, zt + 1.56), 0.04, 0.04, 0.008, color=P["bronze"]), "metal", "head", smooth=30)
    for z, rr in ((zt + 1.20, 0.10), (zt + 1.40, 0.07)):
        a.add(torus(rr, 0.016, n=12, m=4, color=P["bronze_hi"]), "metal", "head", T(0, 0.29, z), smooth=60)
    a.add(icosphere(0.055, 2, color=P["aether"]), "glow", "head", T(0, 0.30, zt + 1.60), smooth=60)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Prism Tower (2 x 2): a beam that splits
def build_prism_tower():
    """A slender six-sided stone tower, about five tiles tall, with a big faceted prism at the very top, clear on
    every side because its beams leave in all directions. Three short bronze claws cup the prism's foot. The prism
    turns (node "head"). It is built to fall in one piece: its height is its fall line."""
    a = Asset("prism_tower", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.38, 0.34, seed=451)
    stone_ring(a, 0.80, 9, 0.30, 0.28, z=0.34, seed=452, phase=20)
    prof = _resample([(0.60, 0.50), (0.54, 1.60), (0.42, 2.90), (0.34, 3.46), (0.42, 3.64)], 12)
    shaft = lathe(prof, sides=6, cap_top=True, cap_bottom=False)   # six sided, like the prism it carries
    grad_z(shaft, P["stone_lo"], P["stone_hi"])
    mottle(shaft, 0.10, 2.0, 43, hue=P["stone_cool"])
    a.add(shaft, "base", smooth=30)
    for z in (1.50, 2.84, 3.50):
        rr = _radius_at(prof, z) + 0.01
        band = lathe([(rr, z), (rr + 0.04, z + 0.02), (rr + 0.04, z + 0.10), (rr, z + 0.12)], sides=6, cap_top=False, cap_bottom=False, color=P["bronze"])
        grad_z(band, P["bronze_lo"], P["bronze_hi"])
        a.add(band, "metal", smooth=30)
    # Glowing slits up the shaft, two to a side. A side's middle lies straight in front (lathe puts its first
    # corner on +X), so the slits turn in steps of 120 degrees from there; 30 degrees more would bury them in a corner.
    for i in range(3):
        for z, hgt in ((1.80, 0.50), (2.98, 0.34)):
            rr = _radius_at(prof, z + hgt / 2) * 0.866
            slit = box(0.07, 0.03, hgt, bevel=0.01, seg=1, color=P["aether"])
            a.add(slit, "glow", "root", R('Z', 120 * i) @ T(0, -rr - 0.005, z), smooth=None)
    zt = 3.66
    for i in range(3):   # short claws cupping the prism's foot, well below its body
        Mz = R('Z', 120 * i + 60)
        claw = sweep(_bezier((0.34, 0, zt - 0.06), (0.60, 0, zt + 0.22), (0.30, 0, zt + 0.50), 8), sec_rect(0.09, 0.09, 0.02),
                     scale=lambda t: 1.0 - 0.55 * t, up=(0, 1, 0), color=P["bronze"])
        grad_z(claw, P["bronze_lo"], P["bronze_hi"])
        a.add(claw, "metal", "root", Mz, smooth=42)
    # ---- the turning head: the prism and three motes drifting round it
    zc = zt + 0.92
    a.node("head", (0, 0, zc))
    prism = crystal(0.30, 1.24, sides=6, tip=0.34, base_tip=0.34, seed=12, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    mottle(prism, 0.18, 1.6, 4, hue=P["shard_pink"])
    a.add(prism, "crystal", "head", T(0, 0, zc - 0.62), smooth=None)
    for i in range(3):
        mote = crystal(0.045, 0.20, sides=5, seed=30 + i, color_lo=P["aether"], color_hi=P["aether_core"])
        a.add(mote, "glow", "head", R('Z', 120 * i) @ T(0.46, 0, zc + 0.12 * i - 0.14) @ R('Y', 16), smooth=None)
    door(a, T(0, -0.80, 0.0), w=0.34, h=0.62, bands=1)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- the later defenses
import bmesh as _bmesh  # noqa: E402

AMBER = hx("#FFB13B")
AMBER_HI = hx("#FFF2C4")


def _inside(bm):
    """Turn a surface inside out: the dark inside of a horn or a gun's mouth, seen through its open end."""
    _bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def _bronze(bm):
    grad_z(bm, P["bronze_lo"], P["bronze_hi"])
    return bm


def _along(origin, direction):
    """Matrix that stands a part built along +Z at origin, pointing along direction."""
    return T(*origin) @ Vector(direction).normalized().to_track_quat('Z', 'X').to_matrix().to_4x4()


def _dais(a, r_in, r_out, z, seed):
    top = lathe([(0.0, z), (r_in, z), (r_out, z - 0.02)], sides=20, cap_top=False, cap_bottom=False)
    densify(top, 0.3)
    tint(top, P["stone_hi"])
    mottle(top, 0.09, 1.8, seed, hue=P["stone_cool"])
    a.add(top, "base", smooth=60)


# A note on leaning parts. R('X', angle) with a POSITIVE angle tips an upright part toward the front (-Y);
# a negative angle tips it backward. A barrel at `tilt` degrees above the horizon, pointing to the front, is
# T(origin) @ R('X', 90 - tilt): its length runs along local +Z and local +Y is its top side.

# ----------------------------------------------------------------------------- Ambush Coil (2 x 2): hidden, then it rises
COIL_TRAVEL = 2.20   # how far the coil sits below its place in the file while the building hides


def build_ambush_coil():
    """Hidden until raiders come close. What shows then is a ring of flagstones round a bronze lid, 0.15 high at
    most. The lid is the top of a lightning coil (node "coil", motion "rise"): the file holds the coil risen, and
    the game draws it COIL_TRAVEL lower while the building hides, which leaves the lid flush in the ring, 0.07 to
    0.14 above the ground. Lightning starts at the lens in the middle of the lid (point "tip"). No level looks:
    anything standing at the corners would give the hatch away."""
    a = Asset("ambush_coil", (2, 2), "defense")
    stone_ring(a, 0.92, 12, 0.12, 0.26, seed=471)
    pit = lathe([(0.68, 0.0), (0.68, 0.025)], sides=18, cap_top=True, cap_bottom=False, color=mul(P["stone_dk"], 0.30))
    a.add(pit, "stone", smooth=None, grade=False)
    a.node("coil", (0, 0, 0))
    a.extra("coil", sky_travel=COIL_TRAVEL)
    zl = 0.07 + COIL_TRAVEL    # the lid's rim
    lid = lathe([(0.60, zl - 0.07), (0.64, zl - 0.02), (0.56, zl + 0.015), (0.30, zl + 0.05), (0.09, zl + 0.06)], sides=20,
                cap_top=True, cap_bottom=True)
    grad_z(lid, P["bronze_lo"], P["bronze"])
    a.add(lid, "metal", "coil", smooth=50)
    lens = lathe([(0.09, zl + 0.058), (0.07, zl + 0.068), (0.0, zl + 0.072)], sides=12, cap_bottom=False, color=P["aether"])
    a.add(lens, "glow", "coil", smooth=60)
    a.point("tip", (0, 0, zl + 0.072))
    for i in range(6):   # studs round the lid
        a.add(icosphere(0.035, 1, color=P["bronze_hi"]), "metal", "coil", R('Z', 60 * i + 30) @ T(0.47, 0, zl + 0.02), smooth=60)
    neck = lathe([(0.17, 2.04), (0.20, 2.10), (0.42, zl - 0.07)], sides=14, cap_top=False, cap_bottom=False)
    a.add(_bronze(neck), "metal", "coil", smooth=50)
    core = lathe(_resample([(0.20, 0.44), (0.17, 2.05)], 7), sides=12, cap_top=False, cap_bottom=False)
    grad_z(core, P["iron_lo"], P["iron"])
    a.add(core, "metal", "coil", smooth=50)
    turns, n = 7, 70
    path = []
    for i in range(n + 1):   # the winding
        t = i / n
        ang = 2 * math.pi * turns * t
        r = 0.235 - 0.035 * t
        path.append(Vector((r * math.cos(ang), r * math.sin(ang), 0.56 + 1.34 * t)))
    a.add(_bronze(sweep(path, sec_circle(0.04, 5))), "metal", "coil", smooth=60)
    band = lathe([(0.19, 1.93), (0.225, 1.955), (0.225, 2.025), (0.19, 2.05)], sides=12, cap_top=False, cap_bottom=False, color=P["aether"])
    a.add(band, "glow", "coil", smooth=50)
    collar = lathe([(0.36, 0.10), (0.37, 0.20), (0.27, 0.34), (0.25, 0.36), (0.25, 0.50), (0.21, 0.54)], sides=14,
                   cap_top=False, cap_bottom=True)
    a.add(_bronze(collar), "metal", "coil", smooth=45)
    sash = lathe([(0.262, 0.38), (0.28, 0.395), (0.28, 0.47), (0.262, 0.485)], sides=14, cap_top=False, cap_bottom=False,
                 color=P["team_value"])
    a.add(sash, "team", "coil", smooth=50)
    return a.finish()


# ----------------------------------------------------------------------------- Gale Horn (2 x 2): a blast of wind to the front
def build_gale_horn():
    """A great war horn on a timber trestle, fed by a bellows at the back. Its mouth faces the front and it never
    turns: the player aims it by the way the building faces. Point "mouth" is the middle of the bell."""
    a = Asset("gale_horn", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.36, 0.34, seed=481)
    stone_ring(a, 0.78, 9, 0.30, 0.30, z=0.34, seed=482, phase=18)
    _dais(a, 0.40, 0.64, 0.64, 8)
    for ang in (45, 315):
        add_shield(a, R('Z', ang) @ T(0, -0.80, 0.50) @ R('X', 6), r=0.17)
    pts = _bezier((0, 0.88, 1.00), (0, 0.05, 1.50), (0, -0.64, 2.05), 14)

    def rad(t):
        return 0.05 + 0.50 * t ** 2.2

    horn = sweep(pts, sec_circle(1.0, 14), scale=rad, up=(1, 0, 0), cap=False)
    grad_z(horn, P["plaster_lo"], P["plaster"])
    mottle(horn, 0.05, 2.0, 5)
    a.add(horn, "stone", smooth=60)
    k0 = 5   # the inside is drawn for the last stretch only: it is all that can be seen through the mouth
    inner = sweep(pts[k0:], sec_circle(1.0, 14), scale=lambda t: rad((k0 + t * (14 - k0)) / 14) - 0.02, up=(1, 0, 0), cap=False)
    dark = P["timber"]   # painted light: the baked shading takes the inside of a tube down to about a third
    grad_z(inner, dark, P["plaster"])
    a.add(_inside(inner), "stone", smooth=60, grade=False)
    plug = icosphere(rad(k0 / 14) - 0.02, 2, color=mul(P["timber_dk"], 0.5))   # closes the throat
    a.add(plug, "stone", "root", T(*pts[k0]), smooth=60, grade=False)
    d = (pts[-1] - pts[-2]).normalized()
    a.add(_bronze(torus(rad(1.0), 0.035, n=20, m=6)), "metal", "root", _along(pts[-1], d), smooth=60)
    a.point("mouth", pts[-1])
    for k in (4, 8, 11):
        dk = (pts[k + 1] - pts[k - 1]).normalized()
        a.add(_bronze(torus(rad(k / 14) + 0.012, 0.022, n=16, m=5)), "metal", "root", _along(pts[k], dk), smooth=60)
    mouthpiece = lathe([(0.03, -0.10), (0.06, -0.06), (0.045, 0.0), (0.055, 0.04)], sides=10)
    a.add(_bronze(mouthpiece), "metal", "root", _along(pts[0], pts[1] - pts[0]), smooth=40)
    # the trestle: two A-frames and the axle the horn rests on
    zx = 1.29
    for sx in (-1, 1):
        for sy in (-1, 1):
            a.add(_timber(beam((sx * 0.46, sy * 0.44, 0.60), (sx * 0.40, sy * 0.04, zx + 0.05), 0.10, 0.10, 0.02)), "base", smooth=30)
        a.add(_timber(beam((sx * 0.45, -0.32, 0.86), (sx * 0.45, 0.32, 0.86), 0.07, 0.07, 0.015)), "base", smooth=30)
        a.add(icosphere(0.06, 1, color=P["bronze_hi"]), "metal", "root", T(sx * 0.47, 0.0, zx), smooth=60)
    a.add(_timber(beam((-0.47, 0.0, zx), (0.47, 0.0, zx), 0.11, 0.11, 0.02)), "base", smooth=30)
    # the bellows that give it breath: two boards with pleated hide between, and a pipe into the mouthpiece
    for z in (0.63, 0.97):
        a.add(_timber(box(0.56, 0.46, 0.05, bevel=0.012, seg=1)), "base", "root", T(0, 0.50, z), smooth=30)
    hide = box(0.48, 0.38, 0.29, bevel=0.03, seg=1)
    grad_z(hide, P["rope"], P["cloth_lo"])
    a.add(hide, "stone", "root", T(0, 0.50, 0.68), smooth=40)
    a.add(beam((0, 0.70, 0.93), (0, 0.94, 0.965), 0.05, 0.05, 0.01, color=P["bronze"]), "metal", smooth=30)
    _pennant(a, T(0, -0.26, 1.52), w=0.46, h=0.60, seed=6)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Aether Repeater (3 x 3): rapid fire
def build_aether_repeater():
    """A rapid-fire gun: three long bronze barrels in a bundle on a turning cradle (node "head"), fed from an
    Aether drum at the breech with a tall glowing hopper above. Point "muzzle" is where the shots leave."""
    a = Asset("aether_repeater", (3, 3), "defense")
    stone_ring(a, 1.36, 16, 0.42, 0.40, seed=491)
    stone_ring(a, 1.18, 15, 0.36, 0.32, z=0.38, seed=492, phase=10)
    prof = _resample([(0.98, 0.70), (0.90, 1.20), (0.86, 1.50), (0.93, 1.62)], 8)
    drum = lathe(prof, sides=22, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    mottle(drum, 0.07, 2.4, 51, hue=P["stone"])
    wobble(drum, 0.012, 1.3, 9)
    a.add(drum, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.82, 1.38, 12, seed=53)
    rr = _radius_at(prof, 1.44)
    a.add(_timber(lathe([(rr, 1.44), (rr + 0.045, 1.46), (rr + 0.045, 1.55), (rr, 1.57)], sides=22, cap_top=False, cap_bottom=False)), "base", smooth=40)
    door(a, T(0, -0.93, 0.70), w=0.36, h=0.62, bands=1)
    for ang in (115, -115):
        window(a, R('Z', ang) @ T(0, -0.90, 1.00) @ R('X', 3), w=0.20, h=0.28)
    for ang in (45, 135, 225, 315):
        add_shield(a, R('Z', ang) @ T(0, -1.22, 0.42) @ R('X', 6), r=0.20)
    # ---- the turning head
    zt = 1.64
    a.node("head", (0, 0, zt))
    tt = lathe([(0.74, zt), (0.76, zt + 0.06), (0.66, zt + 0.14), (0.0, zt + 0.14)], sides=20, color=P["timber"])
    a.add(_timber(tt), "base", "head", smooth=40)
    for sx in (-1, 1):   # cradle cheeks and trunnions
        ch = _timber(box(0.12, 0.84, 0.60, bevel=0.03, seg=1, taper=1.0, taper_y=0.62))
        a.add(ch, "base", "head", T(sx * 0.32, 0.06, zt + 0.12), smooth=30)
        a.add(torus(0.12, 0.03, n=12, m=5, color=P["bronze"]), "metal", "head", T(sx * 0.39, 0.06, zt + 0.56) @ R('Y', 90), smooth=60)
    tilt = 8
    G = Vector((0, 0.06, zt + 0.56))
    Mg = T(*G) @ R('X', 90 - tilt)   # the gun runs along local +Z, to the front and a little up; local +Y is its top
    breech = box(0.36, 0.34, 0.50, bevel=0.04, seg=1, z0=-0.50)
    a.add(_bronze(breech), "metal", "head", Mg, smooth=35)
    mag = lathe([(0.27, -0.36), (0.30, -0.32), (0.30, -0.06), (0.27, -0.02)], sides=14)
    grad_z(mag, P["iron_lo"], P["iron"])
    a.add(mag, "metal", "head", Mg, smooth=45)
    glow = lathe([(0.302, -0.25), (0.31, -0.235), (0.31, -0.145), (0.302, -0.13)], sides=14, cap_top=False, cap_bottom=False, color=P["aether"])
    a.add(glow, "glow", "head", Mg, smooth=50)
    for k in range(3):   # the barrels
        Mk = Mg @ R('Z', 120 * k + 90) @ T(0.085, 0, 0)
        barrel = lathe([(0.055, 0.0), (0.055, 1.38), (0.068, 1.40), (0.068, 1.46), (0.04, 1.46)], sides=8, cap_top=True, cap_bottom=False)
        grad_z(barrel, P["bronze_lo"], P["bronze"])
        a.add(barrel, "metal", "head", Mk, smooth=50)
        a.add(icosphere(0.036, 1, color=P["aether_core"]), "glow", "head", Mk @ T(0, 0, 1.455), smooth=60)
    for z in (0.40, 0.95):
        a.add(torus(0.155, 0.028, n=14, m=5, color=P["bronze_hi"]), "metal", "head", Mg @ T(0, 0, z), smooth=60)
    plate = lathe([(0.175, 1.30), (0.175, 1.34)], sides=12, cap_top=True, cap_bottom=True, color=P["iron"])
    a.add(plate, "metal", "head", Mg, smooth=40)
    muzzle = G + (Mg.to_3x3() @ Vector((0, 0, 1.46)))
    a.point("muzzle", muzzle)
    # the hopper: a glowing canister standing on the breech
    hx_, hy_, hz = 0.0, G.y + 0.30, G.z + 0.14
    can = lathe(_resample([(0.17, hz), (0.17, hz + 0.52)], 4), sides=12, cap_top=False, cap_bottom=False)
    grad_z(can, P["aether_dk"], P["aether_core"])
    a.add(can, "glow", "head", T(hx_, hy_, 0), smooth=50)
    for z in (hz, hz + 0.26, hz + 0.52):
        a.add(torus(0.175, 0.022, n=14, m=5, color=P["bronze"]), "metal", "head", T(hx_, hy_, z), smooth=60)
    capd = lathe([(0.19, hz + 0.52), (0.14, hz + 0.60), (0.04, hz + 0.65), (0.0, hz + 0.72)], sides=12)
    a.add(_bronze(capd), "metal", "head", T(hx_, hy_, 0), smooth=45)
    # the mantlet: a timber plate in front of the crew, with the team's shields on it
    man = _timber(box(1.00, 0.06, 0.60, bevel=0.02, seg=1, taper=0.86))
    a.add(man, "base", "head", T(0, -0.44, zt + 0.14) @ R('X', -10), smooth=30)
    for sx in (-1, 1):
        add_shield(a, T(sx * 0.33, -0.52, zt + 0.40) @ R('X', -10), r=0.15, node="head")
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Repulsor Pylon (2 x 2): a ring that slams down
RING_TRAVEL = 1.60   # how far the ring drops when it fires


def build_repulsor_pylon():
    """A stone pylon with a heavy bronze ring hung round it (node "ring", motion "drop"). The file holds the ring
    raised. To fire, the game drops it RING_TRAVEL onto the iron striking plate at the pylon's foot and lets it
    climb back."""
    a = Asset("repulsor_pylon", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.36, 0.34, seed=501)
    stone_ring(a, 0.80, 9, 0.28, 0.30, z=0.34, seed=502, phase=14)
    plate = lathe([(0.82, 0.58), (0.86, 0.62), (0.86, 0.70), (0.80, 0.74), (0.0, 0.74)], sides=20)
    grad_z(plate, P["iron_lo"], P["iron"])
    a.add(plate, "metal", smooth=40)
    prof = _resample([(0.40, 0.74), (0.34, 1.20), (0.27, 2.40), (0.22, 3.00), (0.29, 3.10)], 10)
    shaft = lathe(prof, sides=8, cap_top=True, cap_bottom=False)
    grad_z(shaft, P["stone_lo"], P["stone_hi"])
    mottle(shaft, 0.10, 2.0, 57, hue=P["stone_cool"])
    a.add(shaft, "base", smooth=30)
    for z in (0.76, 3.00):
        rr = _radius_at(prof, min(z, 3.05)) + 0.01
        band = lathe([(rr, z), (rr + 0.04, z + 0.02), (rr + 0.04, z + 0.10), (rr, z + 0.12)], sides=8, cap_top=False, cap_bottom=False)
        a.add(_bronze(band), "metal", smooth=30)
    # Runes of light up the shaft. The shaft has eight flat sides whose middles are 22.5 degrees off the axes
    # (lathe puts its first corner on +X), and a side's middle is 0.924 of the corner radius from the axis.
    for i in range(4):
        for z, hgt in ((1.10, 0.46), (1.80, 0.40), (2.42, 0.34)):
            rr = _radius_at(prof, z + hgt / 2) * 0.924
            slit = box(0.06, 0.03, hgt, bevel=0.01, seg=1, color=P["aether"])
            a.add(slit, "glow", "root", R('Z', 90 * i + 22.5) @ T(0, -rr - 0.004, z), smooth=None)
    shard = crystal(0.10, 0.36, sides=6, tip=0.36, base_tip=0.30, seed=18, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    a.add(shard, "crystal", "root", T(0, 0, 3.10), smooth=None)
    # ---- the ring
    zr = 2.45
    a.node("ring", (0, 0, zr))
    a.extra("ring", sky_travel=RING_TRAVEL)
    a.add(_bronze(torus(0.60, 0.13, n=24, m=8, squash=0.8)), "metal", "ring", T(0, 0, zr), smooth=60)
    a.add(torus(0.485, 0.03, n=20, m=5, color=P["aether"]), "glow", "ring", T(0, 0, zr), smooth=60)
    for i in range(4):
        wt = box(0.20, 0.24, 0.26, bevel=0.03, seg=1)
        grad_z(wt, P["iron_lo"], P["iron"])
        a.add(wt, "metal", "ring", R('Z', 90 * i) @ T(0.60, 0, zr - 0.13), smooth=30)
        add_shield(a, R('Z', 90 * i + 45) @ T(0, -0.735, zr), r=0.13, node="ring")
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Sunlance (3 x 3): a burning beam
def build_sunlance():
    """A tall lens tower. On its turning head (node "head") a bronze fork holds a great amber burning lens with a
    mirror dish behind it. The beam starts at the middle of the lens (point "lens"). Like the Watchspire it is
    built to fall in one piece: its height is its fall line."""
    a = Asset("sunlance", (3, 3), "defense")
    stone_ring(a, 1.36, 16, 0.44, 0.40, seed=511)
    stone_ring(a, 1.14, 14, 0.36, 0.34, z=0.40, seed=512, phase=12)
    prof = _resample([(1.00, 0.72), (0.90, 1.40), (0.74, 2.60), (0.62, 3.70), (0.58, 4.20), (0.70, 4.36)], 14)
    shaft = lathe(prof, sides=22, cap_top=True, cap_bottom=False)
    grad_z(shaft, P["plaster_lo"], P["plaster"])
    mottle(shaft, 0.07, 2.4, 61, hue=P["stone"])
    wobble(shaft, 0.014, 1.4, 11)
    a.add(shaft, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.95, 4.0, 22, seed=63)
    for z in (1.36, 2.56, 3.66):
        rr = _radius_at(prof, z)
        a.add(_timber(lathe([(rr, z), (rr + 0.045, z + 0.02), (rr + 0.045, z + 0.11), (rr, z + 0.13)], sides=22, cap_top=False, cap_bottom=False)), "base", smooth=40)
    door(a, T(0, -0.975, 0.72), w=0.40, h=0.70, bands=2)
    for ang, z in ((0, 2.05), (120, 2.95), (-110, 1.70), (200, 3.30)):
        window(a, R('Z', ang) @ T(0, -(_radius_at(prof, z + 0.15) - 0.02), z) @ R('X', 4), w=0.20, h=0.30)
    for ang in (45, 135, 225, 315):
        add_shield(a, R('Z', ang) @ T(0, -1.22, 0.44) @ R('X', 6), r=0.20)
    # the gallery under the head
    deck = lathe([(0.70, 4.36), (0.92, 4.40), (0.92, 4.48), (0.0, 4.48)], sides=20)
    a.add(_timber(deck), "base", smooth=40)
    for i in range(8):
        ang = math.radians(45 * i + 22.5)
        x, y = 0.87 * math.cos(ang), 0.87 * math.sin(ang)
        a.add(_timber(beam((x, y, 4.46), (x, y, 4.76), 0.05, 0.05, 0.01)), "base", smooth=30)
    a.add(torus(0.87, 0.025, n=24, m=5, color=P["bronze"]), "metal", "root", T(0, 0, 4.77), smooth=60)
    # ---- the turning head: fork, lens and mirror
    zt = 4.50
    a.node("head", (0, 0, zt))
    tt = lathe([(0.58, zt), (0.60, zt + 0.05), (0.50, zt + 0.12), (0.0, zt + 0.12)], sides=18)
    a.add(_bronze(tt), "metal", "head", smooth=40)
    zc = zt + 0.80   # the middle of the lens
    for sx in (-1, 1):
        arm = sweep(_bezier((sx * 0.28, 0.06, zt + 0.10), (sx * 0.80, 0.06, zt + 0.20), (sx * 0.73, 0.06, zc), 8), sec_rect(0.10, 0.12, 0.02),
                    scale=lambda t: 1.0 - 0.3 * t, up=(0, 1, 0))
        a.add(_bronze(arm), "metal", "head", smooth=42)
        a.add(torus(0.085, 0.03, n=12, m=5, color=P["bronze_hi"]), "metal", "head", T(sx * 0.73, 0.06, zc) @ R('Y', 90), smooth=60)
    a.add(beam((-0.73, 0.06, zc), (0.73, 0.06, zc), 0.05, 0.05, 0.01, color=P["bronze"]), "metal", "head", smooth=30)
    Ml = T(0, -0.10, zc) @ R('X', 90)   # the lens's axis runs to the front
    lens = lathe([(0.0, -0.09), (0.36, -0.07), (0.60, 0.0), (0.36, 0.07), (0.0, 0.09)], sides=20, cap_top=False, cap_bottom=False)
    L = lay(lens)
    for v in lens.verts:
        k = 1.0 - min(1.0, math.hypot(v.co.x, v.co.y) / 0.60)
        c = mix(AMBER, AMBER_HI, k ** 0.7)
        v[L] = (c[0], c[1], c[2], 1.0)
    a.add(lens, "glow", "head", Ml, smooth=60)
    a.add(_bronze(torus(0.62, 0.045, n=24, m=6)), "metal", "head", Ml, smooth=60)
    a.point("lens", (0, -0.19, zc))
    Md = T(0, 0.40, zc) @ R('X', 90)    # the mirror dish opens to the front
    bowl = [(0.0, 0.0), (0.30, 0.035), (0.52, 0.12), (0.66, 0.27)]
    back = lathe(bowl, sides=20, cap_top=False, cap_bottom=False)
    grad_z(back, P["bronze_lo"], P["bronze"])
    a.add(back, "metal", "head", Md, smooth=60)
    face = lathe([(r, z + 0.012) for r, z in bowl], sides=20, cap_top=False, cap_bottom=False)
    grad_z(face, P["bronze_hi"], AMBER_HI)
    a.add(_inside(face), "metal", "head", Md, smooth=60)
    spark = crystal(0.05, 0.26, sides=5, tip=0.4, base_tip=0.2, seed=21, color_lo=AMBER, color_hi=AMBER_HI)
    a.add(spark, "glow", "head", Md, smooth=None)
    fin = lathe([(0.05, 0.0), (0.07, 0.03), (0.0, 0.16)], sides=6, color=P["bronze_hi"])
    a.add(fin, "metal", "head", T(0, -0.10, zc + 0.655), smooth=40)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Shard Scatterer (2 x 2): a wide blast
def build_shard_scatterer():
    """A squat, wide-mouthed scatter gun on a turning cradle (node "head"): a bronze bell packed with Starshards,
    with a crate of shards behind it. Point "muzzle" is the middle of its mouth."""
    a = Asset("shard_scatterer", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.40, 0.36, seed=521)
    stone_ring(a, 0.80, 9, 0.32, 0.30, z=0.38, seed=522, phase=16)
    _dais(a, 0.45, 0.68, 0.70, 9)
    prof = _resample([(0.62, 0.68), (0.58, 0.94), (0.64, 1.04)], 5)
    drum = lathe(prof, sides=18, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    mottle(drum, 0.07, 2.4, 71, hue=P["stone"])
    a.add(drum, "base", smooth=50)
    for ang in (45, 135, 225, 315):
        add_shield(a, R('Z', ang) @ T(0, -0.82, 0.52) @ R('X', 6), r=0.17)
    # ---- the turning head
    zt = 1.06
    a.node("head", (0, 0, zt))
    tt = lathe([(0.56, zt), (0.58, zt + 0.05), (0.48, zt + 0.12), (0.0, zt + 0.12)], sides=18, color=P["timber"])
    a.add(_timber(tt), "base", "head", smooth=40)
    for sx in (-1, 1):
        ch = _timber(box(0.11, 0.66, 0.50, bevel=0.03, seg=1, taper=1.0, taper_y=0.62))
        a.add(ch, "base", "head", T(sx * 0.36, 0.04, zt + 0.10), smooth=30)
        a.add(torus(0.11, 0.03, n=12, m=5, color=P["bronze"]), "metal", "head", T(sx * 0.425, 0.10, zt + 0.50) @ R('Y', 90), smooth=60)
    tilt = 24
    G = Vector((0, 0.10, zt + 0.50))
    Mg = T(*G) @ R('X', 90 - tilt)
    bell = lathe([(0.20, -0.34), (0.27, -0.30), (0.29, -0.05), (0.27, 0.20), (0.34, 0.50), (0.50, 0.76), (0.52, 0.80)], sides=18,
                 cap_top=False, cap_bottom=True)
    a.add(_bronze(bell), "metal", "head", Mg, smooth=50)
    throat = lathe([(0.25, 0.22), (0.32, 0.50), (0.48, 0.77)], sides=18, cap_top=False, cap_bottom=False)
    grad_z(throat, mul(P["bronze_lo"], 0.35), mul(P["bronze_lo"], 0.75))
    a.add(_inside(throat), "metal", "head", Mg, smooth=50)
    wad = lathe([(0.27, 0.36), (0.27, 0.38)], sides=14, cap_top=True, cap_bottom=False, color=mul(P["bronze_lo"], 0.30))
    a.add(wad, "metal", "head", Mg, smooth=None)
    crystal_cluster(a, Mg @ T(0, 0, 0.36), n=6, r=0.075, h=0.36, spread=0.15, seed=5, node="head", role="crystal", lo="shard_lo", hi="shard_hi")
    a.add(torus(0.52, 0.04, n=20, m=6, color=P["bronze_hi"]), "metal", "head", Mg @ T(0, 0, 0.80), smooth=60)
    for z, r in ((-0.05, 0.30), (0.20, 0.285)):
        a.add(torus(r, 0.03, n=16, m=5, color=P["iron"]), "metal", "head", Mg @ T(0, 0, z), smooth=60)
    a.point("muzzle", G + (Mg.to_3x3() @ Vector((0, 0, 0.80))))
    # shards to hand at the back of the cradle
    box_ = _timber(box(0.34, 0.26, 0.24, bevel=0.02, seg=1))
    a.add(box_, "base", "head", T(0, 0.50, zt + 0.12), smooth=30)
    crystal_cluster(a, T(0, 0.50, zt + 0.34), n=4, r=0.05, h=0.22, spread=0.09, seed=8, node="head", role="crystal", lo="shard_lo", hi="shard_hi")
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Star Orrery (3 x 3): rings and orbs
def build_star_orrery():
    """Three bronze rings, each carrying an orb, set at different slants round a great Starshard that bronze claws
    hold over a stone pillar. Each ring is a spin part (nodes ring_1 to ring_3) about its own slanted axis through
    the middle of the shard, so its orb travels round it like a planet; the axis and the speed are written with
    the part. The rings are still while the Orrery sleeps. It has no head and does not topple."""
    a = Asset("star_orrery", (3, 3), "defense")
    stone_ring(a, 1.36, 16, 0.42, 0.40, seed=531)
    stone_ring(a, 1.12, 14, 0.34, 0.34, z=0.38, seed=532, phase=10)
    _dais(a, 0.70, 0.98, 0.72, 10)
    prof = _resample([(0.52, 0.70), (0.40, 1.10), (0.34, 1.70), (0.42, 1.94), (0.46, 2.00)], 8)
    pillar = lathe(prof, sides=8, cap_top=True, cap_bottom=False)
    grad_z(pillar, P["stone_lo"], P["stone_hi"])
    mottle(pillar, 0.10, 2.0, 73, hue=P["stone_cool"])
    a.add(pillar, "base", smooth=30)
    for z in (1.04, 1.80):
        rr = _radius_at(prof, z) + 0.01
        band = lathe([(rr, z), (rr + 0.04, z + 0.02), (rr + 0.04, z + 0.10), (rr, z + 0.12)], sides=8, cap_top=False, cap_bottom=False)
        a.add(_bronze(band), "metal", smooth=30)
    for i in range(4):
        slit = box(0.07, 0.03, 0.44, bevel=0.01, seg=1, color=P["aether"])
        a.add(slit, "glow", "root", R('Z', 90 * i + 22.5) @ T(0, -_radius_at(prof, 1.40) * 0.924 - 0.004, 1.22), smooth=None)
        add_shield(a, R('Z', 90 * i + 45) @ T(0, -1.22, 0.42) @ R('X', 6), r=0.20)
    zc = 3.55   # the middle of everything that turns
    for i in range(4):   # claws cupping the shard's foot
        claw = sweep(_bezier((0.34, 0, 1.98), (0.72, 0, 2.26), (0.38, 0, 2.70), 8), sec_rect(0.09, 0.09, 0.02),
                     scale=lambda t: 1.0 - 0.55 * t, up=(0, 1, 0))
        a.add(_bronze(claw), "metal", "root", R('Z', 90 * i + 45), smooth=42)
    core = crystal(0.36, 1.50, sides=6, tip=0.34, base_tip=0.34, seed=14, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    mottle(core, 0.18, 1.6, 6, hue=P["shard_pink"])
    a.add(core, "crystal", "root", T(0, 0, zc - 0.75), smooth=None)
    # ---- the rings: (name, radius, slant as a matrix, where the orb sits on it, orb, speed in radians a second)
    rings = (("ring_1", 1.30, R('X', 80), 35, ("skystone", 0.13), 0.5),
             ("ring_2", 1.08, R('Y', -50), 160, ("amber", 0.11), -0.8),
             ("ring_3", 0.86, R('Z', 60) @ R('X', 20), 250, ("aether", 0.095), 1.3))
    for name, rad_, slant, at, (orb_kind, orb_r), speed in rings:
        a.node(name, (0, 0, zc))
        n = slant.to_3x3() @ Vector((0, 0, 1))
        a.extra(name, sky_axis=[round(n.x, 4), round(n.y, 4), round(n.z, 4)], sky_speed=speed)
        M = T(0, 0, zc) @ slant
        a.add(_bronze(torus(rad_, 0.04, n=36, m=6)), "metal", name, M, smooth=60)
        Mo = M @ R('Z', at) @ T(rad_, 0, 0)
        if orb_kind == "skystone":
            orb = rock(orb_r, seed=77, squash=(1, 1, 1), rough=0.12, sub=2)
            grad_z(orb, P["skystone_lo"], P["skystone_hi"])
            a.add(orb, "stone", name, Mo, smooth=60)
        elif orb_kind == "amber":
            orb = icosphere(orb_r, 2)
            grad_z(orb, AMBER, AMBER_HI)
            a.add(orb, "glow", name, Mo, smooth=60)
        else:
            orb = icosphere(orb_r, 2)
            grad_z(orb, P["aether_dk"], P["aether_core"])
            a.add(orb, "glow", name, Mo, smooth=60)
        a.add(torus(orb_r + 0.035, 0.014, n=12, m=4, color=P["bronze_hi"]), "metal", name, Mo @ R('X', 90), smooth=60)
    _dress(a)
    return a.finish()


BUILDERS = {
    "wall_post": build_wall_post,
    "wall_straight": build_wall_straight,
    "wall_arm": build_wall_arm,
    "wall_gate": build_wall_gate,
    "bolt_turret": build_bolt_turret,
    "watchspire": build_watchspire,
    "starheart": build_starheart,
    "quarry": build_quarry,
    "stone_vault": build_stone_vault,
    "war_hall": build_war_hall,
    "aether_well": build_aether_well,
    "aether_cistern": build_aether_cistern,
    "shard_reliquary": build_shard_reliquary,
    "invocation_forge": build_invocation_forge,
    "paragon_sanctum": build_paragon_sanctum,
    "garrison_hall": build_garrison_hall,
    "muster_field": build_muster_field,
    "sky_dock": build_sky_dock,
    "research_spire": build_research_spire,
    "wisp_lodge": build_wisp_lodge,
    "snapmine": build_snapmine,
    "launch_plate": build_launch_plate,
    "skyburst_mine": build_skyburst_mine,
    "great_charge": build_great_charge,
    "whirlwind_snare": build_whirlwind_snare,
    "phantom_cage": build_phantom_cage,
    "cometcaster": build_cometcaster,
    "stormpiercer": build_stormpiercer,
    "prism_tower": build_prism_tower,
    "ambush_coil": build_ambush_coil,
    "gale_horn": build_gale_horn,
    "aether_repeater": build_aether_repeater,
    "repulsor_pylon": build_repulsor_pylon,
    "sunlance": build_sunlance,
    "shard_scatterer": build_shard_scatterer,
    "star_orrery": build_star_orrery,
}
