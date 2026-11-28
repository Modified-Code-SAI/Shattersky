"""Highmeadow island, nature props and clouds for Shattersky.

The island top is flat at z=0 (the play grid, 1 tile = 1 m, 44 tiles across); the outer three tiles
are the landing ring. Everything below the turf lip is scenery.
"""
import math
import random

import bmesh
from mathutils import Vector, noise

import sky_kit as K
from sky_kit import (PAL as P, R, S, T, Asset, box, crystal, densify, grad_z, grid, icosphere, jitter, lathe, lay,
                     loft, merge, mix, mottle, mul, new_bm, rock, sec_circle, sec_rect, shade, sweep, tint, transform, wobble)

ISLAND_R = 22.0
# Style B canopy colours, underside to sunlit top (final colours, measured from the reference painting).
B_LEAF = [K.hx("#333F1B"), K.hx("#47531F"), K.hx("#6B7430"), K.hx("#8A9139")]
B_BARK = [K.hx("#5E4630"), K.hx("#8A6A4A")]                    # trunk foot to branch tips
B_WATER = [K.hx("#3FA898"), K.hx("#9ADBCF"), K.hx("#EEF7F0")]   # turquoise water, its highlight, foam
B_CLIFF = [K.hx("#C4AD8C"), K.hx("#A8927A"), K.hx("#857362"), K.hx("#665A52")]   # beige rock, top to deep underside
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
    a.add(cl, "base", smooth=55 if K.SOFT else None)

    # ---- craggy buttresses and hanging spikes under the island
    for i in range(16):
        th = rnd.uniform(0, 2 * math.pi)
        z = rnd.uniform(-9.0, -2.2)
        rsz, rsq = rnd.uniform(1.6, 3.4), rnd.uniform(1.2, 2.0)
        z = min(z, -rsz * rsq * 1.4 - 0.4)   # the whole buttress stays below the turf; it must never poke through the meadow
        k = 1.0 - (-z - 1.0) / 30.0
        rr = rim_radius(th, seed) * (0.965 + (z + 1.6) * 0.036 if z > -5.5 else 0.84 - (-z - 5.5) * 0.047)
        rk = rock(rsz, seed=200 + i, squash=(1.0, 0.8, rsq), rough=0.38, sub=2)
        rl = lay(rk)
        for v in rk.verts:
            c = _ramp(cliff_stops, (-(v.co.z + z) - 1.0) / 22.0)
            c = mul(c, 1.0 + 0.09 * noise.noise(v.co * 0.8 + Vector((i, 0, 0))))
            v[rl] = (c[0], c[1], c[2], 1.0)
        a.add(rk, "base", "root", R('Z', math.degrees(th)) @ T(rr * k ** 0.2, 0, z), smooth=55 if K.SOFT else None)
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
        a.add(sp, "base", "root", T(math.cos(th) * d, math.sin(th) * d, ztop) @ R('X', rnd.uniform(-8, 8)), smooth=55 if K.SOFT else None)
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
    nx = 10 if K.SOFT else 6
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
            if K.SOFT:   # style B: turquoise water, the fall streaked with white instead of one pale sheet
                c = mix(B_WATER[0], B_WATER[1], 0.2 + 0.4 * abs(math.sin(j * 1.7 + i * 2.1)))
                if abs(u) > 0.40:
                    c = mix(c, B_WATER[2], 0.6)
                if falling:
                    streak = 0.5 + 0.5 * math.sin(i * 2.9 + 1.3 * math.sin(j * 0.9 + i))
                    c = mix(c, B_WATER[2], min(0.9, 0.10 + 0.55 * streak + 0.30 * ((j - 8) / 14) ** 1.5))
            else:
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
        if K.SOFT:
            c = mix(K.hx("#2A7F78"), B_WATER[0], rad / 1.25)
            if rad > 1.1:
                c = mix(c, B_WATER[2], 0.5)
        else:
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
        a.add(rk, "base", "root", T(p.x, p.y, 0.02), smooth=55 if K.SOFT else None)
    for i in range(9):
        ang = rnd.uniform(0, 360)
        rk = rock(rnd.uniform(0.16, 0.36), seed=440 + i, squash=(1, 1, 0.7))
        c = jitter(mix(P["stone"], P["stone_hi"], rnd.random()), rnd)
        grad_z(rk, mix(c, P["stone_moss"], 0.6), c)
        a.add(rk, "base", "root", T(src.x, src.y, 0.02) @ R('Z', ang) @ T(rnd.uniform(1.35, 1.75), 0, 0), smooth=55 if K.SOFT else None)
    root = a.finish(ao=True, ao_strength=0.45, edges=False, ground=False)
    foot = d * (rr + 1.2) + Vector((0, 0, -drop))
    return root, foot


# ----------------------------------------------------------------------------- nature props
def grass_tuft(ground, seed=0, blades=6, h=0.20, spread=0.10):
    """A clump of blades. Base takes the ground colour, tips go light."""
    rnd = random.Random(seed)
    bm = new_bm()
    layer = lay(bm)
    tipc = mix(ground, P["grass_hi"], 0.55) if K.SOFT else mix(P["grass_hi"], P["leaf_hi"], rnd.random() * 0.6)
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


def build_tussock(seed=0, r=0.4, ground=None):
    """Style B ground cover: a low, soft mound of meadow, a little lighter on top, that melts into the lawn."""
    a = Asset(f"tussock_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    g = ground if ground is not None else P["grass"]
    top = mix(g, P["grass_hi"], 0.55)
    for i in range(rnd.randint(2, 3)):
        rr = r * (1.0 if i == 0 else rnd.uniform(0.5, 0.75))
        zs = rnd.uniform(0.38, 0.50)
        b = blob(rr, seed * 9 + i, squash=(1.0, rnd.uniform(0.8, 1.0), zs), rough=0.14, sub=2)
        bmesh.ops.delete(b, geom=[f for f in b.faces if max(v.co.z for v in f.verts) < -0.05 * rr], context='FACES')
        bl = lay(b)
        for v in b.verts:
            c = mix(g, top, max(0.0, min(1.0, v.co.z / (rr * zs))))
            v[bl] = (c[0], c[1], c[2], 1.0)
        ang = rnd.uniform(0, 2 * math.pi)
        d = 0.0 if i == 0 else r * rnd.uniform(0.6, 0.9)
        a.add(b, "foliage", "root", T(math.cos(ang) * d, math.sin(ang) * d, rr * 0.05), smooth=80)
    return a.finish(ao=False, edges=False)


def build_bush(seed=0, r=0.32):
    a = Asset(f"bush_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    for i in range(rnd.randint(3, 4)):
        b = blob(r * rnd.uniform(0.7, 1.1), seed * 10 + i, sub=2)
        z0 = r * 0.5
        grad_z(b, P["leaf_lo"], mix(P["leaf"], P["leaf_hi"], rnd.random() * (0.45 if K.SOFT else 1.0)))
        a.add(b, "base", "root", T(rnd.uniform(-r, r) * 0.8, rnd.uniform(-r, r) * 0.8, z0 + rnd.uniform(0, r * 0.4)), smooth=70)
    return a.finish(ao_strength=0.5, edges=False)


def build_layer_tree(seed=0, h=3.5):
    """Style B tree: a leaning trunk carrying a few broad, flat-topped pads of foliage, like a wind-shaped cedar."""
    a = Asset(f"tree_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    lx, ly = rnd.uniform(-0.35, 0.35), rnd.uniform(-0.35, 0.35)
    path = [Vector((lx * t * t, ly * t * t + 0.05 * math.sin(t * 5), h * 0.78 * t)) for t in (i / 7 for i in range(8))]
    trunk = sweep(path, sec_circle(1.0, 7), scale=lambda t: 0.22 * (1 - 0.6 * t) * h / 3.5, cap=True)
    grad_z(trunk, B_BARK[0], B_BARK[1])
    a.add(trunk, "timber", smooth=60, grade=False)
    n = rnd.randint(3, 4)
    tone = rnd.uniform(0.86, 1.08)   # each tree a touch lighter or darker
    for i in range(n):
        t = 0.45 + 0.55 * i / (n - 1)
        base = path[min(7, int(t * 7))]
        ang = rnd.uniform(0, 2 * math.pi)
        off = (1 - t) * h * 0.36 + rnd.uniform(0, 0.15) * h
        rr = h * (0.40 - 0.13 * t) * rnd.uniform(0.9, 1.2)   # broad, flat crowns, as in the painting
        cx, cy = base.x + math.cos(ang) * off, base.y + math.sin(ang) * off
        cz = h * (0.50 + 0.42 * t)
        if off > 0.25:
            mid = Vector(((base.x + cx) / 2, (base.y + cy) / 2, (base.z + cz) / 2))
            br = sweep([base, mid, Vector((cx, cy, cz - rr * 0.15))], sec_circle(1.0, 5),
                       scale=lambda u: 0.09 * (1 - 0.5 * u) * h / 3.5, cap=True)
            grad_z(br, B_BARK[0], B_BARK[1])
            a.add(br, "timber", smooth=60, grade=False)
        # a pad is a low cluster of soft clumps: one broad centre and a ring of smaller ones, so the outline is lumpy
        ysq = rnd.uniform(0.8, 1.0)
        spin = rnd.uniform(0, 2 * math.pi)
        nclump = rnd.randint(5, 6)
        for j in range(nclump):
            if j == 0:
                ox, oy, oz, cr = 0.0, 0.0, 0.10 * rr, rr * 0.66
            else:
                a2 = spin + 2 * math.pi * (j - 1) / (nclump - 1) + rnd.uniform(-0.35, 0.35)
                d2 = rr * rnd.uniform(0.48, 0.72)
                ox, oy, oz, cr = math.cos(a2) * d2, math.sin(a2) * d2 * ysq, rnd.uniform(-0.08, 0.05) * rr, rr * rnd.uniform(0.34, 0.50)
            zsq = rnd.uniform(0.42, 0.56)
            cl = blob(cr, seed * 131 + i * 17 + j, squash=(1.0, 1.0, zsq), rough=0.16, sub=3 if j == 0 else 2)
            pl = lay(cl)
            kk = tone * rnd.uniform(0.94, 1.06)
            for v in cl.verts:
                u = (v.co.z / (cr * zsq) + 1) / 2
                if u < 0.35:
                    c = mix(B_LEAF[0], B_LEAF[1], u / 0.35)
                elif u < 0.65:
                    c = mix(B_LEAF[1], B_LEAF[2], (u - 0.35) / 0.30)
                else:
                    c = mix(B_LEAF[2], B_LEAF[3], min(1.0, (u - 0.65) / 0.35))
                v[pl] = (c[0] * kk, c[1] * kk, c[2] * kk, 1.0)
            a.add(cl, "foliage", "root", T(cx + ox, cy + oy, cz + oz), smooth=80, grade=False)
    return a.finish(ao_strength=0.5, edges=False, ao_dist=1.8)


def build_cloud_tree(seed=0, h=2.6, blossom=False, leafy=False):
    """Round storybook tree: bent trunk and a canopy of soft blobs."""
    if leafy and not blossom:
        return build_layer_tree(seed, h)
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
    for i in range(rnd.randint(12, 16) if leafy else rnd.randint(5, 7)):
        ang = rnd.uniform(0, 2 * math.pi)
        d = 0 if i == 0 else rnd.uniform(0.4, 1.15 if leafy else 0.95) * R0
        rr = R0 * (1.0 if i == 0 else (rnd.uniform(0.34, 0.62) if leafy else rnd.uniform(0.55, 0.85)))
        z = top.z + (R0 * 0.55 if i == 0 else rnd.uniform(-0.1, 0.45) * R0)
        b = blob(rr, seed * 20 + i, squash=(1, 1, 0.82), rough=0.34 if leafy else 0.18, sub=3)
        bl = lay(b)
        for v in b.verts:
            t = (v.co.z / (rr * 0.82) + 1) / 2
            c = mix(lo, mid, min(1.0, t * 1.6)) if t < 0.62 else mix(mid, hi, (t - 0.62) / 0.38)
            c = mul(c, 1.0 + 0.07 * noise.noise(v.co * 3.0 + Vector((i, seed, 0))))
            v[bl] = (c[0], c[1], c[2], 1.0)
        a.add(b, "base", "root", T(top.x + math.cos(ang) * d, top.y + math.sin(ang) * d, z), smooth=80)
    return a.finish(ao_strength=0.55, edges=False, ao_dist=1.6)


def build_rock(seed=0, r=0.5, smooth=None, sub=2):
    a = Asset(f"rock_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    for i in range(rnd.randint(1, 3)):
        rk = rock(r * (1.0 if i == 0 else rnd.uniform(0.4, 0.7)), seed * 7 + i, squash=(1, rnd.uniform(0.7, 1.0), rnd.uniform(0.6, 0.95)),
                  rough=0.22 if smooth else 0.35, sub=sub)
        c = jitter(mix(P["cliff"], P["cliff_hi"], rnd.random()), rnd)
        grad_z(rk, mix(c, P["stone_moss"], 0.55), c)
        ang = rnd.uniform(0, 6.28)
        d = 0 if i == 0 else r * 0.9
        a.add(rk, "base", "root", T(math.cos(ang) * d, math.sin(ang) * d, r * 0.18), smooth=smooth if smooth is not None else (50 if K.SOFT else None))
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
    soft = K.SOFT   # style B: painted straight in final colours (grass graded here, rock from the painting)
    fol = K.ROLE_GRADE["foliage"]
    if soft:
        stops = [(0.0, B_CLIFF[0]), (0.35, B_CLIFF[1]), (0.7, B_CLIFF[2]), (1.0, B_CLIFF[3])]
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
            if soft:
                c = (c[0] * fol[0], c[1] * fol[1], c[2] * fol[2])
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
    a.add(body, "base", smooth=60 if soft else None, grade=not soft)
    return a.finish(ao=True, ao_strength=0.35, edges=False, ground=False, ao_dist=1.5)
