"""Highmeadow island, nature props and clouds for Shattersky.

The island top is flat at z=0 (the play grid, 1 tile = 1 m, 44 tiles across); the outer three tiles
are the landing ring. Everything below the turf lip is scenery.
"""
import math
import random

import bmesh
from mathutils import Vector, noise

from sky_kit import (PAL as P, R, S, T, Asset, box, crystal, densify, grad_z, grid, icosphere, jitter, lathe, lay,
                     loft, merge, mix, mottle, mul, new_bm, rock, sec_circle, sec_rect, shade, sweep, tint, transform, wobble)

ISLAND_R = 22.0
LANDING_INNER = 19.0


def rim_radius(theta, seed=0):
    """Wobbly outline, never inside the 22 m play radius."""
    v = Vector((math.cos(theta) * 1.4 + seed, math.sin(theta) * 1.4, seed * 0.37))
    v2 = Vector((math.cos(theta) * 4.0, math.sin(theta) * 4.0 + seed, 1.7))
    return ISLAND_R + 0.75 + 0.55 * noise.noise(v) + 0.22 * noise.noise(v2)


def _ramp(stops, t):
    t = max(0.0, min(1.0, t))
    for (t0, c0), (t1, c1) in zip(stops[:-1], stops[1:]):
        if t <= t1:
            return mix(c0, c1, 0 if t1 == t0 else (t - t0) / (t1 - t0))
    return stops[-1][1]


def grass_color(x, y, seed=0):
    """The painted meadow colour at a point on the island top. Props use it to match the ground."""
    p = Vector((x, y, seed * 3.1))
    a = noise.noise(p * 0.10)
    b = noise.noise(p * 0.27 + Vector((9, 4, 0)))
    c = noise.noise(p * 0.9 + Vector((2, 7, 5)))
    col = P["grass"]
    col = mix(col, P["grass_hi"], max(0.0, a * 1.3 + 0.15))
    col = mix(col, P["grass_lo"], max(0.0, b * 1.2 - 0.05) * 0.8)
    col = mul(col, 1.0 + c * 0.05)
    r = math.hypot(x, y)
    if r > LANDING_INNER:
        col = mix(col, mix(P["grass_hi"], P["path"], 0.22), min(1.0, (r - LANDING_INNER) / 1.2) * 0.38)
    return col


def build_island(seed=3, cell=0.5):
    a = Asset("island_highmeadow", (44, 44), "terrain")
    rnd = random.Random(seed)
    # ---- top: flat grid clipped to the outline
    n = int(math.ceil((ISLAND_R + 2.0) * 2 / cell))
    half = n * cell / 2
    bm = new_bm()
    layer = lay(bm)
    verts = {}

    def vert(i, j):
        key = (i, j)
        if key not in verts:
            x, y = -half + i * cell, -half + j * cell
            r = math.hypot(x, y)
            lim = rim_radius(math.atan2(y, x), seed)
            if r > lim - 0.02:  # pull stragglers onto the outline
                k = (lim - 0.02) / r
                x, y, r = x * k, y * k, lim - 0.02
            edge = max(0.0, (r - (lim - 1.1)) / 1.1)
            z = -0.22 * edge ** 2.2
            v = bm.verts.new((x, y, z))
            c = grass_color(x, y, seed)
            c = mix(c, P["grass_lo"], edge ** 2 * 0.5)
            v[layer] = (c[0], c[1], c[2], 1.0)
            verts[key] = v
        return verts[key]

    for j in range(n):
        for i in range(n):
            cx, cy = -half + (i + 0.5) * cell, -half + (j + 0.5) * cell
            if math.hypot(cx, cy) > rim_radius(math.atan2(cy, cx), seed) + cell * 0.2:
                continue
            try:
                bm.faces.new((vert(i, j), vert(i + 1, j), vert(i + 1, j + 1), vert(i, j + 1)))
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.01)
    a.add(bm, "base", smooth=70)

    # ---- turf lip and cliff: rings following the outline
    seg = 132
    levels = [  # (z, radius scale, extra out, colour stop)
        (-0.10, 1.000, 0.10), (-0.45, 1.000, 0.22), (-0.80, 0.992, 0.05), (-1.6, 0.975, -0.05), (-3.2, 0.93, 0.0),
        (-5.5, 0.84, 0.0), (-8.5, 0.70, 0.0), (-12.0, 0.52, 0.0), (-16.0, 0.35, 0.0), (-20.0, 0.20, 0.0), (-23.5, 0.09, 0.0),
    ]
    rings = []
    for li, (z, k, extra) in enumerate(levels):
        ring = []
        for s in range(seg):
            th = 2 * math.pi * s / seg
            r0 = rim_radius(th, seed)
            rr = r0 * k + extra
            if li >= 3:
                p = Vector((math.cos(th) * 3.0, math.sin(th) * 3.0, z * 0.22 + seed))
                rr += noise.noise(p) * (1.4 + 0.10 * -z) * k ** 0.4 + noise.noise(p * 2.7) * 0.7
                zz = z + noise.noise(p * 1.9 + Vector((5, 5, 5))) * 0.9
            else:
                zz = z
            ring.append(Vector((math.cos(th) * rr, math.sin(th) * rr, zz)))
        rings.append(ring)
    rings.append([Vector((0.3 * math.cos(2 * math.pi * s / seg), 0.3 * math.sin(2 * math.pi * s / seg), -26.0)) for s in range(seg)])
    cl = loft(rings, closed=True, cap_start=False, cap_end=True)
    cll = lay(cl)
    cliff_stops = [(0.0, P["cliff_hi"]), (0.10, P["cliff"]), (0.30, P["cliff_lo"]), (0.62, P["cliff_deep"]), (1.0, P["cliff_abyss"])]
    for v in cl.verts:
        z = v.co.z
        if z > -0.2:
            c = mix(P["grass_lo"], P["grass"], 0.4)
        elif z > -0.6:
            c = mix(P["grass_shade"], P["soil_dk"], min(1.0, (-z - 0.2) / 0.35))
        elif z > -1.0:
            c = mix(P["soil"], P["cliff_hi"], (-z - 0.6) / 0.4)
        else:
            c = _ramp(cliff_stops, (-z - 1.0) / 22.0)
            band = math.sin(z * 1.9 + noise.noise(v.co * 0.25) * 4.0)
            c = mul(c, 1.0 + 0.07 * band)
            c = mul(c, 1.0 + 0.08 * noise.noise(v.co * 0.6))
        v[cll] = (c[0], c[1], c[2], 1.0)
    # top three rings smooth (turf), rock below faceted: split by adding twice with different shading
    a.add(cl, "base", smooth=None)

    # ---- craggy buttresses and hanging spikes under the island
    for i in range(16):
        th = rnd.uniform(0, 2 * math.pi)
        z = rnd.uniform(-9.0, -2.2)
        k = 1.0 - (-z - 1.0) / 30.0
        rr = rim_radius(th, seed) * (0.965 + (z + 1.6) * 0.036 if z > -5.5 else 0.84 - (-z - 5.5) * 0.047)
        rk = rock(rnd.uniform(1.6, 3.4), seed=200 + i, squash=(1.0, 0.8, rnd.uniform(1.2, 2.0)), rough=0.38, sub=2)
        rl = lay(rk)
        for v in rk.verts:
            c = _ramp(cliff_stops, (-(v.co.z + z) - 1.0) / 22.0)
            c = mul(c, 1.0 + 0.09 * noise.noise(v.co * 0.8 + Vector((i, 0, 0))))
            v[rl] = (c[0], c[1], c[2], 1.0)
        a.add(rk, "base", "root", R('Z', math.degrees(th)) @ T(rr * k ** 0.2, 0, z), smooth=None)
    for i in range(22):
        th = rnd.uniform(0, 2 * math.pi)
        d = rnd.uniform(1.5, 15.0)
        ztop = -3.0 - (1.0 - d / ISLAND_R) * 16.0
        ln = rnd.uniform(2.5, 7.0) * (0.6 + 0.4 * (1 - d / ISLAND_R))
        sp = lathe([(0.0, -ln), (rnd.uniform(0.5, 1.1) * ln * 0.16, -ln * 0.55), (ln * 0.24, 0.0), (ln * 0.20, 1.5)], sides=6, cap_top=False, cap_bottom=False)
        wobble(sp, 0.25, 0.5, i, keep_ground=False)
        sl = lay(sp)
        for v in sp.verts:
            c = _ramp(cliff_stops, (-(v.co.z + ztop) - 1.0) / 22.0)
            v[sl] = (c[0], c[1], c[2], 1.0)
        a.add(sp, "base", "root", T(math.cos(th) * d, math.sin(th) * d, ztop) @ R('X', rnd.uniform(-8, 8)), smooth=None)
    # ---- the star shard that holds the island up, glowing at the underside
    for i in range(7):
        ang = rnd.uniform(0, 360)
        k = 1.0 if i == 0 else rnd.uniform(0.35, 0.7)
        cr = crystal(1.5 * k, 9.0 * k, sides=6, seed=300 + i, color_lo=P["aether_core"], color_hi=P["shard_lo"])
        tilt = 180 if i == 0 else 180 + rnd.uniform(-38, 38)
        a.add(cr, "crystal", "root", T(0, 0, -19.5) @ R('Z', ang) @ T(0 if i == 0 else rnd.uniform(1.0, 3.0), 0, 0) @ R('Y', tilt), smooth=None)
    a.meta["sky_radius"] = ISLAND_R
    a.meta["sky_landing_inner"] = LANDING_INNER
    return a.finish(ao=True, ao_strength=0.5, edges=False, ground=False, ao_dist=3.0)


# ----------------------------------------------------------------------------- waterfall and pond
def build_waterfall(theta_deg=200.0, width=1.7, drop=15.0, seed=3, inland=3.6):
    """A stream that starts inland, runs to the rim and falls. Built in world position for this island."""
    a = Asset("waterfall", (1, 1), "scenery")
    th = math.radians(theta_deg)
    rr = rim_radius(th, seed)
    d = Vector((math.cos(th), math.sin(th), 0))
    side = Vector((-d.y, d.x, 0))
    path = []
    for i in range(8):  # on the island
        t = i / 7
        r = rr - inland + inland * t
        wob = math.sin(t * 5.0) * 0.25 * (1 - t)
        path.append((d * r + side * wob + Vector((0, 0, 0.03 - 0.20 * t ** 3)), width * (0.55 + 0.45 * t)))
    for i in range(1, 15):  # the fall
        t = i / 14
        out = 0.55 * math.sin(min(1.0, t * 3.0) * math.pi / 2) + 0.5 * t
        path.append((d * (rr + 0.10 + out) + Vector((0, 0, -0.17 - drop * t ** 1.5)), width * (1.0 + 0.5 * t)))
    bm = new_bm()
    layer = lay(bm)
    rows = []
    nx = 6
    total = len(path)
    for j, (p, w) in enumerate(path):
        row = []
        for i in range(nx + 1):
            u = i / nx - 0.5
            falling = j >= 8
            bow = (0.25 - u * u) * (0.5 if falling else 0.06)
            pos = p + side * (u * w) + (d * bow if falling else Vector((0, 0, bow)))
            v = bm.verts.new(pos)
            t = j / (total - 1)
            c = mix(P["water"], P["water_hi"], 0.25 + 0.5 * abs(math.sin(j * 1.7 + i * 2.1)))
            if abs(u) > 0.38:
                c = mix(c, P["foam"], 0.75)
            if falling:
                c = mix(c, P["foam"], min(1.0, 0.25 + ((j - 8) / 14) ** 1.3))
            v[layer] = (c[0], c[1], c[2], 1.0)
            row.append(v)
        rows.append(row)
    for j in range(total - 1):
        for i in range(nx):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    a.add(bm, "water", smooth=60)
    # pond at the source and stones along the banks
    rnd = random.Random(seed)
    src = d * (rr - inland) + Vector((0, 0, 0.03))
    pond = lathe([(0.0, 0.0), (0.7, 0.0), (1.25, 0.0)], sides=16, cap_top=False, cap_bottom=False)
    pl = lay(pond)
    for v in pond.verts:
        rad = math.hypot(v.co.x, v.co.y)
        v.co.x *= 1.25
        c = mix(P["water_dk"], P["water"], rad / 1.25)
        if rad > 1.1:
            c = mix(c, P["foam"], 0.6)
        v[pl] = (c[0], c[1], c[2], 1.0)
    a.add(pond, "water", "root", T(src.x, src.y, src.z) @ R('Z', theta_deg), smooth=60)
    for i in range(16):
        t = rnd.random()
        sgn = rnd.choice((-1, 1))
        r = rr - inland + inland * t
        w = width * (0.55 + 0.45 * t)
        p = d * r + side * (sgn * (w / 2 + rnd.uniform(0.05, 0.30)))
        rk = rock(rnd.uniform(0.14, 0.34), seed=400 + i, squash=(1, 1, 0.7))
        c = jitter(mix(P["stone"], P["stone_hi"], rnd.random()), rnd)
        grad_z(rk, mix(c, P["stone_moss"], 0.6), c)
        a.add(rk, "base", "root", T(p.x, p.y, 0.02), smooth=None)
    for i in range(9):
        ang = rnd.uniform(0, 360)
        rk = rock(rnd.uniform(0.16, 0.36), seed=440 + i, squash=(1, 1, 0.7))
        c = jitter(mix(P["stone"], P["stone_hi"], rnd.random()), rnd)
        grad_z(rk, mix(c, P["stone_moss"], 0.6), c)
        a.add(rk, "base", "root", T(src.x, src.y, 0.02) @ R('Z', ang) @ T(rnd.uniform(1.35, 1.75), 0, 0), smooth=None)
    root = a.finish(ao=True, ao_strength=0.45, edges=False, ground=False)
    foot = d * (rr + 1.2) + Vector((0, 0, -drop))
    return root, foot


# ----------------------------------------------------------------------------- nature props
def grass_tuft(ground, seed=0, blades=6, h=0.20, spread=0.10):
    """A clump of blades. Base takes the ground colour, tips go light."""
    rnd = random.Random(seed)
    bm = new_bm()
    layer = lay(bm)
    tipc = mix(P["grass_hi"], P["leaf_hi"], rnd.random() * 0.6)
    for b in range(blades):
        ang = rnd.uniform(0, 2 * math.pi)
        d = Vector((math.cos(ang), math.sin(ang), 0))
        side = Vector((-d.y, d.x, 0))
        base = d * rnd.uniform(0, spread)
        hh = h * rnd.uniform(0.6, 1.25)
        w = rnd.uniform(0.028, 0.045)
        bend = rnd.uniform(0.3, 0.9) * hh
        pts = []
        for k in range(3):
            t = k / 2
            c = base + d * (bend * t * t) + Vector((0, 0, hh * (t - 0.18 * t * t)))
            ww = w * (1 - t * 0.85)
            col = mix(ground, tipc, t ** 0.8)
            pts.append((c - side * ww, c + side * ww, col))
        vs = []
        for l, r, col in pts:
            a, b2 = bm.verts.new(l), bm.verts.new(r)
            a[layer] = b2[layer] = (col[0], col[1], col[2], 1.0)
            vs.append((a, b2))
        for k in range(2):
            bm.faces.new((vs[k][0], vs[k][1], vs[k + 1][1], vs[k + 1][0]))
    return bm


def flower(seed=0, h=0.16):
    """A small daisy: round head on a thin stem."""
    rnd = random.Random(seed)
    col = rnd.choice((P["flower_w"], P["flower_w"], P["flower_w"], P["flower_y"], P["blossom_pink"]))
    r = rnd.uniform(0.038, 0.058)
    bm = new_bm()
    layer = lay(bm)
    c = bm.verts.new((0, 0, h + 0.012))
    c[layer] = (*P["flower_y"], 1.0)
    ring = []
    n = 8
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = r * (1.0 if i % 2 == 0 else 0.78)
        v = bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, h))
        v[layer] = (*col, 1.0)
        ring.append(v)
    for i in range(n):
        bm.faces.new((c, ring[i], ring[(i + 1) % n]))
    s0 = bm.verts.new((-0.005, 0, 0))
    s1 = bm.verts.new((0.005, 0, 0))
    s2 = bm.verts.new((0, 0, h))
    for v in (s0, s1, s2):
        v[layer] = (*P["leaf_lo"], 1.0)
    bm.faces.new((s0, s1, s2))
    return bm


def blob(r=1.0, seed=0, squash=(1, 1, 0.8), rough=0.18, sub=3):
    bm = icosphere(1.0, sub)
    off = Vector((seed * 1.3, seed * 2.1, seed * 0.7))
    for v in bm.verts:
        nn = noise.noise(v.co * 1.2 + off) * rough + noise.noise(v.co * 2.6 + off) * rough * 0.4
        v.co = v.co * (1.0 + nn)
        v.co.x *= r * squash[0]
        v.co.y *= r * squash[1]
        v.co.z *= r * squash[2]
    return bm


def build_bush(seed=0, r=0.32):
    a = Asset(f"bush_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    for i in range(rnd.randint(3, 4)):
        b = blob(r * rnd.uniform(0.7, 1.1), seed * 10 + i, sub=2)
        z0 = r * 0.5
        grad_z(b, P["leaf_lo"], mix(P["leaf"], P["leaf_hi"], rnd.random()))
        a.add(b, "base", "root", T(rnd.uniform(-r, r) * 0.8, rnd.uniform(-r, r) * 0.8, z0 + rnd.uniform(0, r * 0.4)), smooth=70)
    return a.finish(ao_strength=0.5, edges=False)


def build_cloud_tree(seed=0, h=2.6, blossom=False):
    """Round storybook tree: bent trunk and a canopy of soft blobs."""
    a = Asset(f"tree_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    bendx, bendy = rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3)
    path = [Vector((bendx * (t ** 2), bendy * (t ** 2) + 0.06 * math.sin(t * 6), h * 0.62 * t)) for t in (i / 6 for i in range(7))]
    trunk = sweep(path, sec_circle(1.0, 7), scale=lambda t: 0.16 * (1 - 0.55 * t) * h / 2.6, cap=True)
    grad_z(trunk, P["bark_lo"], P["bark"])
    a.add(trunk, "base", smooth=60)
    top = path[-1]
    lo, mid, hi = (P["blossom_pink"], P["blossom"], P["white"]) if blossom else (P["leaf_shade"], P["leaf"], P["leaf_hi"])
    R0 = h * 0.30
    for i in range(rnd.randint(5, 7)):
        ang = rnd.uniform(0, 2 * math.pi)
        d = 0 if i == 0 else rnd.uniform(0.4, 0.95) * R0
        rr = R0 * (1.0 if i == 0 else rnd.uniform(0.55, 0.85))
        z = top.z + (R0 * 0.55 if i == 0 else rnd.uniform(-0.1, 0.45) * R0)
        b = blob(rr, seed * 20 + i, squash=(1, 1, 0.82), sub=3)
        bl = lay(b)
        for v in b.verts:
            t = (v.co.z / (rr * 0.82) + 1) / 2
            c = mix(lo, mid, min(1.0, t * 1.6)) if t < 0.62 else mix(mid, hi, (t - 0.62) / 0.38)
            c = mul(c, 1.0 + 0.07 * noise.noise(v.co * 3.0 + Vector((i, seed, 0))))
            v[bl] = (c[0], c[1], c[2], 1.0)
        a.add(b, "base", "root", T(top.x + math.cos(ang) * d, top.y + math.sin(ang) * d, z), smooth=80)
    return a.finish(ao_strength=0.55, edges=False, ao_dist=1.6)


def build_rock(seed=0, r=0.5):
    a = Asset(f"rock_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    for i in range(rnd.randint(1, 3)):
        rk = rock(r * (1.0 if i == 0 else rnd.uniform(0.4, 0.7)), seed * 7 + i, squash=(1, rnd.uniform(0.7, 1.0), rnd.uniform(0.6, 0.95)))
        c = jitter(mix(P["cliff"], P["cliff_hi"], rnd.random()), rnd)
        grad_z(rk, mix(c, P["stone_moss"], 0.55), c)
        ang = rnd.uniform(0, 6.28)
        d = 0 if i == 0 else r * 0.9
        a.add(rk, "base", "root", T(math.cos(ang) * d, math.sin(ang) * d, r * 0.18), smooth=None)
    return a.finish(ao_strength=0.5, edges=True)


def build_cloud(seed=0, size=6.0, flat=0.45):
    """Storybook cumulus: flat base, piled tops. White on top, lilac-blue underneath."""
    a = Asset(f"cloud_{seed}", (1, 1), "scenery")
    rnd = random.Random(seed)
    n = rnd.randint(6, 9)
    for i in range(n):
        x = rnd.uniform(-1, 1) * size
        y = rnd.uniform(-0.45, 0.45) * size
        k = 1.0 - 0.55 * abs(x) / size
        rr = size * rnd.uniform(0.32, 0.52) * k
        b = blob(rr, seed * 13 + i, squash=(1.15, 1.0, flat + 0.45 * k), rough=0.12, sub=3)
        bl = lay(b)
        zc = rr * (flat + 0.45 * k) * 0.55
        for v in b.verts:
            v.co.z = max(v.co.z, -rr * 0.16)  # flatten the base
            t = max(0.0, min(1.0, (v.co.z + zc) / (rr * (flat + 0.45 * k) + zc)))
            c = mix(P["cloud_lo"], P["cloud"], min(1.0, t * 2.2)) if t < 0.45 else mix(P["cloud"], P["cloud_hi"], (t - 0.45) / 0.55)
            v[bl] = (c[0], c[1], c[2], 1.0)
        a.add(b, "cloud", "root", T(x, y, zc), smooth=80)
    return a.finish(ao=False, edges=False)


def build_islet(seed=0, r=2.2):
    """Small floating rock with a turf cap, for the middle distance."""
    a = Asset(f"islet_{seed}", (1, 1), "scenery")
    body = icosphere(1.0, 3)
    bl = lay(body)
    off = Vector((seed * 3.3, seed * 1.7, seed * 0.9))
    stops = [(0.0, P["cliff_hi"]), (0.35, P["cliff"]), (0.7, P["cliff_lo"]), (1.0, P["cliff_deep"])]
    for v in body.verts:
        d = v.co.copy()
        n1 = noise.noise(d * 1.1 + off)
        n2 = noise.noise(d * 2.6 + off)
        if d.z >= 0:
            rad = 1.0 + 0.20 * n1
            z = d.z * 0.10 + 0.05 * n2 * (1 - d.z)
            v.co = Vector((d.x * rad * r, d.y * rad * r, z * r))
            c = mix(P["grass"], P["grass_hi"], 0.5 + 0.5 * n1)
            if d.z < 0.18:
                c = mix(P["grass_lo"], c, d.z / 0.18)
        else:
            depth = -d.z
            taper = (1 - depth ** 1.25) ** 0.9 if depth < 1 else 0.0
            rad = (0.92 + 0.30 * n1 + 0.18 * n2) * max(0.04, taper + 0.10 * (1 - depth))
            z = -(depth ** 1.1) * (1.9 + 0.5 * n1)
            v.co = Vector((d.x * rad * r, d.y * rad * r, z * r))
            c = _ramp(stops, depth)
            c = mul(c, 1.0 + 0.10 * math.sin(z * 4.0 + n2 * 3.0))
            if depth < 0.10:
                c = mix(P["soil_dk"], c, depth / 0.10)
        v[bl] = (c[0], c[1], c[2], 1.0)
    a.add(body, "base", smooth=None)
    return a.finish(ao=True, ao_strength=0.35, edges=False, ground=False, ao_dist=1.5)
