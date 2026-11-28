"""Shared architectural parts for Shattersky buildings ("skywright" style).

Signature shapes: keel roofs (upturned-hull roofs with an upswept ridge beam ending in a curl),
chunky chalkstone footings, bowed ship-rib timbers, bronze rings, floating star-shard crystals.
Everything here adds painted geometry to an Asset from sky_kit.
"""
import math
import random

import bmesh
from mathutils import Vector

from sky_kit import (PAL as P, R, S, T, Asset, arc_points, beam, box, crystal, grad_z, icosphere, jitter, lathe,
                     lay, loft, mix, mottle, mul, new_bm, sec_circle, sec_rect, sweep, tint, torus, transform)


# Tile density of every roof. 1.0 is the storybook look; style B uses about 1.7 for small clay tiles.
ROOF_DETAIL = 1.0
# Material role of roof tiles: "team" (storybook look: roofs carry the team colour) or "roof" (style B: clay).
ROOF_ROLE = "team"


# ----------------------------------------------------------------------------- stones
def stone_block(sx, sy, sz, rnd, lo="stone", hi="stone_hi", seg=1, bevel=0.2):
    """One chunky chalkstone. A few come out cooler or mossier so a wall never looks stamped."""
    c = mix(P[lo], P[hi], rnd.random() * 0.75)
    r = rnd.random()
    if r < 0.20:
        c = mix(c, P["stone_cool"], 0.55)
    elif r < 0.34:
        c = mix(c, P["stone_moss"], 0.40)
    c = jitter(c, rnd, h=0.01, s=0.08, v=0.05)
    bm = box(sx, sy, sz, bevel=min(sx, sy, sz) * bevel, seg=seg)
    grad_z(bm, mul(c, 0.80), c)
    return bm


def wedge_deck(r0, r1, z, thick=0.09, n=14, seed=0, gap=0.035):
    """Round plank deck made of separate wedge boards so each keeps its own colour."""
    rnd = random.Random(seed)
    bm = new_bm()
    layer = lay(bm)
    for i in range(n):
        a0 = 2 * math.pi * (i + gap) / n
        a1 = 2 * math.pi * (i + 1 - gap) / n
        c = jitter(mix(P["timber"], P["timber_hi"], rnd.uniform(0.2, 1.0)), rnd, v=0.08)
        ro = r1 * (1 + rnd.uniform(-0.015, 0.02))
        ring = []
        for zz, kk in ((z, 0.62), (z + thick, 1.0)):
            vs = [bm.verts.new((rr * math.cos(a), rr * math.sin(a), zz)) for rr, a in ((r0, a0), (ro, a0), (ro, a1), (r0, a1))]
            for v in vs:
                v[layer] = (c[0] * kk, c[1] * kk, c[2] * kk, 1.0)
            ring.append(vs)
        b, t = ring
        bm.faces.new(t)
        bm.faces.new(b[::-1])
        for j in range(4):
            j2 = (j + 1) % 4
            bm.faces.new((b[j], b[j2], t[j2], t[j]))
    return bm


def stone_ring(asset, r, n, h, depth, z=0.0, seed=0, node="root", lo="stone", hi="stone_hi", gap=0.05, jit=0.10, phase=0.0, skip=()):
    """Ring of chunky blocks whose outer faces sit at radius r."""
    rnd = random.Random(seed)
    w = 2 * math.pi * (r - depth * 0.5) / n
    for i in range(n):
        if i in skip:
            continue
        a = phase + 360.0 * i / n
        bw = w * (1 - gap) * (1 + rnd.uniform(-jit, jit) * 0.5)
        bh = h * (1 + rnd.uniform(-jit, jit))
        bd = depth * (1 + rnd.uniform(-jit, jit) * 0.5)
        bm = stone_block(bw, bd, bh, rnd, lo, hi)
        M = R('Z', a) @ T(0, -(r - bd * 0.5) + rnd.uniform(-0.012, 0.012), z) @ R('Z', rnd.uniform(-4, 4))
        asset.add(bm, "base", node, M, smooth=30)


def stone_rect(asset, w, d, h, depth, z=0.0, seed=0, node="root", block=0.42, lo="stone", hi="stone_hi", jit=0.12, corner=1.25, skip_front=None, M=None):
    """Blocks around a w x d rectangle (outer size). skip_front=(x0, x1) leaves a doorway on the -Y side."""
    rnd = random.Random(seed)
    M0 = M if M is not None else T()
    cs = depth * corner
    for sx in (-1, 1):
        for sy in (-1, 1):
            bm = stone_block(cs, cs, h * (1.12 + rnd.uniform(0, 0.12)), rnd, lo, hi)
            asset.add(bm, "base", node, M0 @ T(sx * (w / 2 - cs / 2), sy * (d / 2 - cs / 2), z) @ R('Z', rnd.uniform(-3, 3)), smooth=30)
    for axis, length, off, sign in (("x", w, d / 2, -1), ("x", w, d / 2, 1), ("y", d, w / 2, -1), ("y", d, w / 2, 1)):
        span = length - 2 * cs
        n = max(1, round(span / block))
        bw = span / n
        for i in range(n):
            c = -span / 2 + bw * (i + 0.5)
            if axis == "x" and sign == -1 and skip_front and skip_front[0] < c < skip_front[1]:
                continue
            bh = h * (1 + rnd.uniform(-jit, jit))
            bd = depth * (1 + rnd.uniform(-jit, jit) * 0.5)
            bm = stone_block(bw * 0.95, bd, bh, rnd, lo, hi)
            if axis == "x":
                Mb = T(c, sign * (off - bd / 2), z) @ R('Z', rnd.uniform(-3, 3))
            else:
                Mb = T(sign * (off - bd / 2), c, z) @ R('Z', 90 + rnd.uniform(-3, 3))
            asset.add(bm, "base", node, M0 @ Mb, smooth=30)


def accent_stones(asset, r_fn, z0, z1, n, seed=0, node="root", size=(0.22, 0.14)):
    """A few stones showing through plaster on a round wall. r_fn(z) -> wall radius."""
    rnd = random.Random(seed)
    for _ in range(n):
        a = rnd.uniform(0, 360)
        z = rnd.uniform(z0, z1)
        bm = stone_block(size[0] * rnd.uniform(0.8, 1.3), 0.10, size[1] * rnd.uniform(0.8, 1.2), rnd, "stone_lo", "stone")
        asset.add(bm, "base", node, R('Z', a) @ T(0, -(r_fn(z) + 0.012), z), smooth=30)


# ----------------------------------------------------------------------------- keel roof
class KeelRoof:
    """Upturned-hull roof. Axis along X, spans Y, eave at z=0. All sizes in metres."""

    def __init__(self, length, width, height, sheer=0.30, prow=0.20, eave_lift=0.12, flare=0.10):
        self.length, self.width, self.height = length, width, height
        self.sheer, self.prow, self.eave_lift, self.flare = sheer, prow, eave_lift, flare

    def hw(self, t):
        return self.width / 2 * (1 - self.prow * abs(t) ** 2.2)

    def zr(self, t):
        return self.height * (1 + self.sheer * abs(t) ** 2.4)

    def ze(self, t):
        return self.height * self.eave_lift * abs(t) ** 2.4

    def pt(self, t, u, side, offset=0.0):
        phi = u * math.pi / 2
        hw = self.hw(t)
        y = side * (hw * math.cos(phi) ** 1.55 + self.flare * hw * (1 - math.sin(phi)) ** 3)
        z = self.ze(t) + (self.zr(t) - self.ze(t)) * math.sin(phi)
        p = Vector((t * self.length / 2, y, z))
        if offset:
            p += self.normal(t, u, side) * offset
        return p

    def normal(self, t, u, side):
        e = 1e-3
        u0, u1 = max(0.0, u - e), min(1.0, u + e)
        du = self.pt(t, u1, side) - self.pt(t, u0, side)
        dt = self.pt(min(1.0, t + e), u, side) - self.pt(max(-1.0, t - e), u, side)
        n = du.cross(dt) * side
        if n.length < 1e-9:
            return Vector((0, 0, 1))
        n.normalize()
        if n.z < 0 and u > 0.5:
            n = -n
        return n

    def add_to(self, asset, node="root", M=None, rows=5, n_len=8, lap=0.04, seed=0, role="team",
               keel=True, keel_ext=0.22, curl=0.16, lantern=True, barge=True, under=True,
               tile_lo=0.80, tile_hi=1.0, keel_w=0.13):
        rnd = random.Random(seed)
        M = M if M is not None else T()
        rows = max(2, int(round(rows * ROOF_DETAIL)))
        n_len = max(2, int(round(n_len * ROOF_DETAIL)))
        lap = lap / (ROOF_DETAIL ** 0.5)
        # tiles
        bm = new_bm()
        layer = lay(bm)
        for side in (-1, 1):
            for k in range(rows):
                u0, u1 = k / rows, (k + 1) / rows
                # top row closes exactly on the ridge
                shift = 0.5 if k % 2 else 0.0
                edges = [-1.0]
                i = 0
                while True:
                    t = -1.0 + 2.0 * (i + 1 - shift) / n_len
                    i += 1
                    if t >= 1.0 - 1e-6:
                        break
                    if t > -1.0 + 1e-6:
                        edges.append(t)
                edges.append(1.0)
                for a, b in zip(edges[:-1], edges[1:]):
                    val = rnd.uniform(tile_lo, tile_hi) * (0.90 + 0.10 * (k / max(1, rows - 1)))
                    lp = lap * rnd.uniform(0.75, 1.25)
                    quad = [self.pt(a, u0, side, lp), self.pt(b, u0, side, lp), self.pt(b, u1, side, 0.006), self.pt(a, u1, side, 0.006)]
                    lip = [self.pt(a, u0, side, -0.01), self.pt(b, u0, side, -0.01)]
                    vs = [bm.verts.new(p) for p in quad]
                    ls = [bm.verts.new(p) for p in lip]
                    for v, kk in zip(vs, (0.84, 0.84, 1.0, 1.0)):
                        v[layer] = (val * kk, val * kk, val * kk * 1.01, 1.0)
                    for v in ls:
                        v[layer] = (val * 0.6, val * 0.6, val * 0.66, 1.0)
                    order = vs[::-1] if side == 1 else vs
                    bm.faces.new(order)
                    lipf = [ls[0], ls[1], vs[1], vs[0]]
                    bm.faces.new(lipf[::-1] if side == 1 else lipf)
        asset.add(bm, ROOF_ROLE if role == "team" else role, node, M, smooth=None)
        # underside
        if under:
            secs = []
            nu = 6
            nt = 10
            for i in range(nt + 1):
                t = -1.0 + 2.0 * i / nt
                sec = [self.pt(t, u / nu, -1, -0.03) for u in range(nu + 1)] + [self.pt(t, u / nu, 1, -0.03) for u in range(nu - 1, -1, -1)]
                secs.append(sec)
            bu = loft(secs, closed=False, color=P["timber_lo"])
            asset.add(bu, "base", node, M, smooth=50)
        # barge boards along both open ends
        if barge:
            for t in (-1.0, 1.0):
                path = [self.pt(t, u / 8, -1, 0.02) for u in range(9)] + [self.pt(t, u / 8, 1, 0.02) for u in range(7, -1, -1)]
                bb = sweep(path, sec_rect(0.07, 0.13, 0.015), up=(1, 0, 0), color=P["plaster"])
                grad_z(bb, P["plaster_lo"], P["plaster"])
                asset.add(bb, "base", node, M, smooth=40)
        # keel beam with curled prows
        if keel:
            path = []
            n = 14
            ext = 1.0 + keel_ext
            for i in range(n + 1):
                t = -ext + 2 * ext * i / n
                tc = max(-1.0, min(1.0, t))
                z = self.zr(tc) + 0.02
                if abs(t) > 1.0:  # continue the upward sweep beyond the roof end
                    slope = self.height * self.sheer * 2.4 / (self.length / 2)
                    z += (abs(t) - 1.0) * (self.length / 2) * slope * 1.15
                path.append(Vector((t * self.length / 2, 0, z)))
            for end in (0, -1):
                p_end = path[end]
                sgn = -1 if end == 0 else 1
                cz = p_end.z + curl
                cx = p_end.x
                spiral = []
                for j in range(1, 11):
                    a = -90 + j * 27  # degrees, sweeping up and back over the ridge
                    rr = curl * (1 - 0.055 * j)
                    spiral.append(Vector((cx + sgn * rr * math.cos(math.radians(a)), 0, cz + rr * math.sin(math.radians(a)))))
                if end == 0:
                    path = spiral[::-1] + path
                else:
                    path = path + spiral
            total = len(path)

            def sc(t, total=total):
                e = min(t, 1 - t) * total
                return 0.45 + 0.55 * min(1.0, e / 9.0)

            kb = sweep(path, sec_rect(keel_w, keel_w * 1.25, 0.03), scale=sc, up=(0, 1, 0), color=P["timber"])
            grad_z(kb, P["timber_lo"], P["timber_hi"])
            asset.add(kb, "base", node, M, smooth=40)
            if lantern:
                for end in (0, -1):
                    sgn = -1 if end == 0 else 1
                    tip = Vector((sgn * (self.length / 2 * (1 + keel_ext) + curl * 0.2), 0, self.zr(1.0) + curl * 0.75))
                    lamp = icosphere(0.075, 2, color=P["aether"])
                    asset.add(lamp, "glow", node, M @ T(tip.x, 0, tip.z - 0.20), smooth=60)
                    capb = lathe([(0.03, 0.0), (0.09, 0.02), (0.05, 0.08), (0.0, 0.12)], sides=8, color=P["bronze"])
                    asset.add(capb, "metal", node, M @ T(tip.x, 0, tip.z - 0.14), smooth=40)
                    chain = box(0.02, 0.02, 0.16, bevel=0, color=P["bronze_lo"])
                    asset.add(chain, "metal", node, M @ T(tip.x, 0, tip.z - 0.05), smooth=None)
        return self

    def gable(self, t, inset=0.985, color_lo=None, color_hi=None):
        """Flat gable wall at parameter t, from the eave line up to the ridge. Faces outward (+X for t>0)."""
        pts = [self.pt(t, u / 10, -1) for u in range(11)] + [self.pt(t, u / 10, 1) for u in range(9, -1, -1)]
        zb = self.ze(t)
        cx = Vector((t * self.length / 2, 0, (zb + self.zr(t)) / 2))
        bm = new_bm()
        vs = [bm.verts.new(cx + (p - cx) * inset) for p in pts]
        f = bm.faces.new(vs)
        bmesh.ops.triangulate(bm, faces=[f])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bm.faces and (bm.faces[:][0].normal.x > 0) != (t > 0):
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        grad_z(bm, color_lo or P["plaster_lo"], color_hi or P["plaster"])
        return bm


# ----------------------------------------------------------------------------- tower cap
def cap_roof(r_eave, height, rows=6, lap=0.035, flare=0.22, sides=18, seed=0, power=1.5, lo=0.80, hi=1.0):
    """Witch-hat tower roof with overlapping tile bands. Painted as team value."""
    rnd = random.Random(seed)
    rows = max(2, int(round(rows * ROOF_DETAIL)))
    lap = lap / (ROOF_DETAIL ** 0.5)

    def rr(u):
        return r_eave * ((1 - u) ** power) * (1 + flare * (1 - u) ** 5)

    prof = []
    vals = []
    for k in range(rows):
        u0, u1 = k / rows, (k + 1) / rows
        val = rnd.uniform(lo, hi) * (0.88 + 0.12 * k / max(1, rows - 1))
        prof.append((rr(u0) + lap, height * u0))
        vals.append(val * 0.82)
        prof.append((max(0.0, rr(u1)) + (0.004 if k < rows - 1 else 0.0), height * u1))
        vals.append(val)
    prof[-1] = (0.0, height)
    bm = lathe(prof, sides=sides, cap_bottom=True, cap_top=False)
    layer = lay(bm)
    zs = [z for _, z in prof]
    for v in bm.verts:
        j = min(range(len(zs)), key=lambda i: abs(zs[i] - v.co.z) + (0 if abs(math.hypot(v.co.x, v.co.y) - prof[i][0]) < 0.02 else 1.0))
        val = vals[j] * (1 + rnd.uniform(-0.04, 0.04))
        v[layer] = (val, val, val * 1.01, 1.0)
    return bm


def bend_above(bm, z0, z1, deg, direction=(1.0, 0.0)):
    """Bend everything above z0 toward 'direction' with constant curvature, reaching 'deg' at z1."""
    d = Vector((direction[0], direction[1], 0)).normalized()
    side = Vector((-d.y, d.x, 0))
    length = max(1e-6, z1 - z0)
    theta = math.radians(deg)
    for v in bm.verts:
        if v.co.z <= z0:
            continue
        s = min(1.5, (v.co.z - z0) / length)
        a = theta * s
        along = v.co.x * d.x + v.co.y * d.y
        across = v.co.x * side.x + v.co.y * side.y
        ll = s * length
        if abs(theta) < 1e-6:
            cx, cz = 0.0, ll
        else:
            k = theta / length
            cx, cz = (1 - math.cos(k * ll)) / k, math.sin(k * ll) / k
        nx = cx + along * math.cos(a)
        nz = cz - along * math.sin(a)
        v.co = d * nx + side * across + Vector((0, 0, z0 + nz))
    return bm


# ----------------------------------------------------------------------------- joinery and dressing
def plank_deck(r, z, thick=0.09, sides=20, color="timber_hi"):
    bm = lathe([(r * 0.2, z), (r, z), (r + 0.015, z + thick * 0.5), (r, z + thick), (r * 0.2, z + thick)], sides=sides, cap_top=True, cap_bottom=True)
    grad_z(bm, P["timber"], P[color])
    mottle(bm, 0.10, 3.0)
    return bm


def window(asset, M, w=0.26, h=0.36, node="root", glow=True, arch=True):
    """Small deep-set window: timber frame, warm pane. M places it; it faces -Y, centred on its sill."""
    fr = box(w + 0.10, 0.10, h + 0.10, bevel=0.02, seg=1, color=P["timber"])
    grad_z(fr, P["timber_lo"], P["timber_hi"])
    asset.add(fr, "base", node, M, smooth=30)
    pane = box(w, 0.02, h, bevel=0, color=hx_warm())
    asset.add(pane, "glow" if glow else "base", node, M @ T(0, -0.045, 0.05), smooth=None)
    for dx in (0.0,):
        bar = box(0.03, 0.03, h, bevel=0, color=P["timber_lo"])
        asset.add(bar, "base", node, M @ T(dx, -0.06, 0.05), smooth=None)
    barh = box(w, 0.03, 0.03, bevel=0, color=P["timber_lo"])
    asset.add(barh, "base", node, M @ T(0, -0.06, 0.05 + h * 0.55), smooth=None)
    sill = box(w + 0.18, 0.14, 0.05, bevel=0.015, seg=1, color=P["stone_hi"])
    asset.add(sill, "base", node, M @ T(0, -0.03, -0.03), smooth=30)


def hx_warm():
    from sky_kit import hx
    return hx("#FFE2A0")


def door(asset, M, w=0.6, h=1.0, node="root", bands=2, round_top=True):
    """Plank door in a stone surround, facing -Y, base on z=0 of M."""
    rnd = random.Random(int(w * 100 + h * 10))
    n = max(3, round(w / 0.14))
    pw = w / n
    for i in range(n):
        x = -w / 2 + pw * (i + 0.5)
        ph = h
        if round_top:
            ph = h - (1 - math.cos(math.asin(min(1.0, abs(x) / (w / 2))))) * (w / 2) * 0.9
        pl = box(pw * 0.94, 0.06, ph, bevel=0.012, seg=1)
        c = jitter(P["timber"], rnd, v=0.10)
        grad_z(pl, mul(c, 0.8), c)
        asset.add(pl, "base", node, M @ T(x, 0, 0), smooth=30)
    for b in range(bands):
        z = h * (0.25 + 0.42 * b)
        ib = box(w * 0.98, 0.03, 0.07, bevel=0.01, seg=1, color=P["iron"])
        asset.add(ib, "metal", node, M @ T(0, -0.045, z), smooth=30)
    knob = icosphere(0.04, 1, color=P["bronze_hi"])
    asset.add(knob, "metal", node, M @ T(w * 0.28, -0.07, h * 0.46), smooth=60)
    # stone surround
    for sx in (-1, 1):
        for j in range(3):
            st = stone_block(0.17, 0.16, h / 3 * 0.96, rnd)
            asset.add(st, "base", node, M @ T(sx * (w / 2 + 0.085), 0.0, j * h / 3), smooth=30)
    if round_top:
        for j in range(5):
            a = 180 * (j + 0.5) / 5
            st = stone_block(0.2, 0.16, 0.16, rnd)
            x = math.cos(math.radians(a)) * (w / 2 + 0.085)
            z = h - (w / 2) * 0.9 + math.sin(math.radians(a)) * (w / 2 + 0.085) * 0.95
            asset.add(st, "base", node, M @ T(x, 0, z - 0.08) @ R('Y', 90 - a), smooth=30)


def banner(w=0.4, h=1.0, wave=0.06, split=True, nx=4, ny=8, seed=0):
    """Hanging cloth in the XZ plane, top edge on z=0, facing -Y. Team value colours."""
    rnd = random.Random(seed)
    bm = new_bm()
    layer = lay(bm)
    rows = []
    for j in range(ny + 1):
        v = j / ny
        row = []
        for i in range(nx + 1):
            u = i / nx
            x = (u - 0.5) * w * (1 - 0.06 * v)
            z = -v * h
            if split and v > 0.78:
                z += abs(u - 0.5) * 2 * (v - 0.78) * h * -0.0 + (1 - abs(u - 0.5) * 2) * (v - 0.78) * h * 0.9
            y = math.sin(v * 5.0 + u * 2.0 + seed) * wave * v + math.sin(u * math.pi) * 0.02
            vert = bm.verts.new((x, y, z))
            val = 0.86 + 0.14 * math.sin(v * 5.0 + u * 2.0 + seed + 1.2) * 0.6 + rnd.uniform(-0.02, 0.02)
            if v < 0.10 or v > 0.93:
                val *= 0.72
            vert[layer] = (val, val, val, 1.0)
            row.append(vert)
        rows.append(row)
    for j in range(ny):
        for i in range(nx):
            bm.faces.new((rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]))
    return bm


def round_shield(r=0.2, seed=0):
    """Team-coloured round shield with a bronze rim and boss, facing -Y, centred on the origin."""
    face = lathe([(0.0, 0.05), (r * 0.6, 0.04), (r * 0.94, 0.012), (r, 0.0)], sides=14, cap_bottom=False, cap_top=False)
    lf = lay(face)
    for v in face.verts:
        k = 0.82 + 0.18 * (1 - math.hypot(v.co.x, v.co.y) / r)
        v[lf] = (k, k, k, 1)
    transform(face, R('X', 90))
    rim = torus(r, 0.022, n=14, m=5, color=P["bronze"])
    transform(rim, R('X', 90))
    boss = icosphere(r * 0.24, 1, color=P["bronze_hi"])
    transform(boss, T(0, -0.05, 0))
    return face, rim, boss


def add_shield(asset, M, r=0.2, node="root"):
    face, rim, boss = round_shield(r)
    asset.add(face, "team", node, M, smooth=50)
    asset.add(rim, "metal", node, M, smooth=50)
    asset.add(boss, "metal", node, M, smooth=60)


def lamp_post(asset, M, h=0.9, node="root"):
    post = beam((0, 0, 0), (0, 0, h), 0.07, 0.07, 0.015, color=P["timber"])
    grad_z(post, P["timber_lo"], P["timber_hi"])
    asset.add(post, "base", node, M)
    arm = beam((0, 0, h - 0.04), (0.2, 0, h + 0.05), 0.05, 0.05, 0.01, color=P["timber"])
    asset.add(arm, "base", node, M)
    lamp = icosphere(0.07, 2, color=P["aether"])
    asset.add(lamp, "glow", node, M @ T(0.2, 0, h - 0.10), smooth=60)
    cap = lathe([(0.03, 0.0), (0.09, 0.02), (0.0, 0.10)], sides=8, color=P["bronze"])
    asset.add(cap, "metal", node, M @ T(0.2, 0, h - 0.04), smooth=40)


def barrel(r=0.17, h=0.36, seed=0):
    bm = lathe([(r * 0.82, 0), (r * 0.98, h * 0.25), (r, h * 0.5), (r * 0.98, h * 0.75), (r * 0.82, h), (r * 0.5, h * 0.98)], sides=12, cap_top=True, cap_bottom=True)
    grad_z(bm, P["timber_lo"], P["timber_hi"])
    mottle(bm, 0.08, 6, seed)
    bands = []
    for z in (h * 0.22, h * 0.78):
        b = torus(r * 0.985, 0.014, n=12, m=4, color=P["iron"])
        transform(b, T(0, 0, z))
        bands.append(b)
    return bm, bands


def add_barrel(asset, M, r=0.17, h=0.36, node="root", seed=0):
    bm, bands = barrel(r, h, seed)
    asset.add(bm, "base", node, M, smooth=40)
    for b in bands:
        asset.add(b, "metal", node, M, smooth=50)


def crate(s=0.3, seed=0):
    rnd = random.Random(seed)
    bm = box(s, s, s, bevel=0.02, seg=1)
    c = jitter(P["timber_hi"], rnd)
    grad_z(bm, mul(c, 0.8), c)
    return bm


def crystal_cluster(asset, M, n=5, r=0.12, h=0.6, spread=0.22, seed=0, node="root", role="crystal", lo="shard_lo", hi="shard_hi", lean_deg=24):
    rnd = random.Random(seed)
    for i in range(n):
        k = 1.0 if i == 0 else rnd.uniform(0.35, 0.75)
        c = crystal(r * k, h * k, sides=rnd.choice((5, 6)), seed=seed * 31 + i, color_lo=P[lo], color_hi=P[hi])
        if rnd.random() < 0.4:
            mottle(c, 0.25, 4.0, seed + i, hue=P["shard_pink"])
        a = rnd.uniform(0, 360)
        d = 0.0 if i == 0 else rnd.uniform(0.5, 1.0) * spread
        tilt = 0.0 if i == 0 else rnd.uniform(0.4, 1.0) * lean_deg
        Mi = M @ R('Z', a) @ T(d, 0, 0) @ R('Y', tilt)
        asset.add(c, role, node, Mi, smooth=None)
