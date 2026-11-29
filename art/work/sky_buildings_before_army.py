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
    cap = cap_roof(0.98, 1.95, rows=7, lap=0.04, flare=0.20, sides=18, seed=12, power=1.45)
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
    a.lean_all(dx=0.09, dy=0.03, height=6.0, power=1.7)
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
    sx, sy = -0.92, 0.95
    a.add(_plaster_box(0.86, 0.70, 0.62, seed=3), "base", "root", T(sx, sy, 0.0), smooth=40)
    stone_rect(a, 0.96, 0.80, 0.22, 0.18, seed=58, node="root", block=0.3, M=T(sx, sy, 0))
    shed = KeelRoof(1.25, 1.02, 0.50, sheer=0.34, prow=0.22)
    shed.add_to(a, "root", T(sx, sy, 0.60), rows=4, n_len=5, lap=0.035, seed=8, keel_ext=0.18, curl=0.10, lantern=False, keel_w=0.08)
    for t in (-1, 1):
        a.add(shed.gable(t * 0.66), "base", "root", T(sx, sy, 0.60), smooth=None)
    door(a, T(sx, sy - 0.36, 0.0), w=0.30, h=0.50, bands=1)
    # pick and a crate
    a.add(crate(0.30, 3), "base", "root", T(-1.15, -0.95, 0) @ R('Z', 18), smooth=30)
    a.add(_timber(beam((-0.86, -1.08, 0.0), (-1.02, -0.92, 0.62), 0.04, 0.04, 0.008)), "base")
    a.add(sweep(_bezier((-1.20, -0.86, 0.50), (-1.03, -0.93, 0.70), (-0.86, -1.00, 0.52), 6), sec_rect(0.035, 0.05, 0.01), color=P["iron"]), "metal", smooth=40)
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
            a.add(bt, "base", "root", T(sx * 1.24, sy * 1.14, 0) @ R('Z', 45), smooth=32)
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
    roof = KeelRoof(2.55, 2.60, 1.10, sheer=0.30, prow=0.20)
    Mr = T(0, 0, zr) @ R('Z', 90)
    roof.add_to(a, "root", Mr, rows=6, n_len=8, lap=0.045, seed=14, keel_ext=0.12, curl=0.15)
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
    roof = KeelRoof(2.58, 2.62, 1.30, sheer=0.40, prow=0.22, eave_lift=0.14)
    Mr = T(0, 0, zr)
    roof.add_to(a, "root", Mr, rows=6, n_len=9, lap=0.05, seed=21, keel_ext=0.12, curl=0.16, keel_w=0.15)
    for t in (-0.85, 0.85):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        mottle(g, 0.06, 2.0, 5, hue=P["stone"])
        a.add(g, "base", "root", Mr, smooth=None)
        x = t * 2.58 / 2 + (0.03 if t > 0 else -0.03)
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
    a.add(horn, "metal", "root", T(0, -D / 2 - 0.34, H + 0.42) @ R('Z', 0), smooth=50)
    a.add(_timber(beam((0, -D / 2, H + 0.34), (0, -D / 2 - 0.40, H + 0.26), 0.07, 0.07, 0.015)), "base")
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
    cap = cap_roof(1.26, 0.92, rows=5, lap=0.04, flare=0.20, sides=20, seed=22, power=1.3)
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
    cap = cap_roof(0.98, 1.36, rows=6, lap=0.04, flare=0.22, sides=16, seed=28, power=1.5)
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
    for sx in (-1, 1):
        lamp_post(a, T(sx * 0.82, -0.96, 0), h=0.70)
    return a.finish(ao_dist=1.4)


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
}
