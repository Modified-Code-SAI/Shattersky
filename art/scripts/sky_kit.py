"""Shattersky art kit: procedural mesh, vertex-paint and toon-render helpers for Blender 5.x.

Conventions
- Metres, Z up. One game tile is one metre. An asset's front faces -Y (glTF +Z after export).
- Every asset is vertex-coloured (attribute "Col", linear RGB). There are no textures: the
  colour attribute is the flat painted albedo and the game shader supplies the lighting.
- Faces carry a material role (see ROLES). The role is the contract with the game renderer:
  sky_base  painted albedo            sky_team   neutral value, multiplied by the team colour
  sky_glow  emissive (Aether, lamps)  sky_metal  painted albedo plus a toon highlight
  sky_crystal faceted emissive gem    sky_water  flowing water
"""
import colorsys
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

COL = "Col"
ROLES = ["base", "team", "glow", "metal", "crystal", "water", "cloud", "timber", "stone", "foliage", "roof"]
NO_AO_ROLES = {ROLES.index("glow"), ROLES.index("crystal"), ROLES.index("water")}


# ----------------------------------------------------------------------------- colour
def _s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _l2s(c):
    c = max(0.0, c)
    return c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def hx(h):
    """'#RRGGBB' (sRGB) -> linear RGB tuple."""
    h = h.lstrip("#")
    return tuple(_s2l(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def mul(a, k):
    if isinstance(k, (int, float)):
        return tuple(a[i] * k for i in range(3))
    return tuple(a[i] * k[i] for i in range(3))


def jitter(c, rnd, h=0.012, s=0.06, v=0.07):
    """Small hue / saturation / value variation, done in sRGB so it looks even."""
    r, g, b = (_l2s(x) for x in c)
    hh, ss, vv = colorsys.rgb_to_hsv(min(1, r), min(1, g), min(1, b))
    hh = (hh + rnd.uniform(-h, h)) % 1.0
    ss = max(0.0, min(1.0, ss * (1 + rnd.uniform(-s, s) * 2)))
    vv = max(0.0, min(1.0, vv * (1 + rnd.uniform(-v, v))))
    return tuple(_s2l(x) for x in colorsys.hsv_to_rgb(hh, ss, vv))


# Highmeadow palette. Hex values are sRGB as an artist would pick them.
PAL = {k: hx(v) for k, v in {
    # terrain
    "grass_hi": "#A9D45C", "grass": "#7BB94C", "grass_lo": "#4F9A4B", "grass_shade": "#2F7A53",
    "soil": "#B88B5C", "soil_dk": "#7D5A3D", "path": "#E3CF9A",
    "cliff_hi": "#F2E8D2", "cliff": "#D2C2A2", "cliff_lo": "#9A8E80", "cliff_deep": "#5F6480",
    "cliff_abyss": "#474A72",
    "water_hi": "#BFF3F5", "water": "#57C7E3", "water_dk": "#2B96C4", "foam": "#F4FFFF",
    # architecture
    "stone_hi": "#EDE3CC", "stone": "#D3C5A8", "stone_lo": "#A89C8C", "stone_dk": "#7F7670",
    "stone_cool": "#B9B7C4", "stone_moss": "#A9B98A",
    "plaster": "#F3E8D0", "plaster_lo": "#DCC8A4",
    "timber_hi": "#D69A56", "timber": "#A8693A", "timber_lo": "#774829", "timber_dk": "#4F2F20",
    "slate": "#5C6C82", "slate_lo": "#414E63",
    "bronze_hi": "#F0CF7E", "bronze": "#C2924A", "bronze_lo": "#86602F",
    "iron": "#59626F", "iron_lo": "#3A414D",
    "cloth": "#F1E6CE", "cloth_lo": "#D2C2A0", "rope": "#C9AD78",
    # resources and magic
    "skystone_hi": "#CFE0EE", "skystone": "#9DB6CF", "skystone_lo": "#6F89A8",
    "aether_core": "#F2FFFB", "aether": "#74F5DF", "aether_dk": "#22B8B2",
    "shard_hi": "#DDFBF3", "shard": "#96E6DA", "shard_pink": "#EFBFE8", "shard_lo": "#3FB9BD",
    "danger": "#FF5A36", "danger_hi": "#FFD2A8",
    "orrin_amber": "#FFB13B",
    # foliage and props
    "leaf_hi": "#C9E86E", "leaf": "#7FC257", "leaf_lo": "#3F8F55", "leaf_shade": "#2A6B57",
    "blossom": "#FFE9F0", "blossom_pink": "#F7A8BC", "flower_y": "#FFE27A", "flower_w": "#FFFBEA",
    "bark": "#8A5E3F", "bark_lo": "#5E3D2C",
    "cloud_hi": "#FFFFFF", "cloud": "#EAF4FB", "cloud_lo": "#B9CBEA",
    "white": "#FFFFFF", "team_value": "#FFFFFF", "team_value_lo": "#C9C4CF",
}.items()}

TEAMS = {  # main, dark trim, light trim (sRGB hex)
    "poppy": ("#E2483F", "#9C2A30", "#FF927A"),
    "cobalt": ("#2F6FE4", "#1E3F9A", "#86B6FF"),
    "sunflower": ("#F5B81F", "#B9770F", "#FFE27A"),
    "orchid": ("#9A52D9", "#5E2C96", "#D3A6FF"),
}


# ----------------------------------------------------------------------------- bmesh basics
def new_bm():
    bm = bmesh.new()
    bm.verts.layers.float_color.new(COL)
    return bm


def lay(bm):
    return bm.verts.layers.float_color[COL]


def tint(bm, c, verts=None):
    layer = lay(bm)
    for v in (verts if verts is not None else bm.verts):
        v[layer] = (c[0], c[1], c[2], 1.0)
    return bm


def grad_z(bm, c_bottom, c_top, z0=None, z1=None, power=1.0, verts=None):
    layer = lay(bm)
    vs = list(verts if verts is not None else bm.verts)
    if not vs:
        return bm
    if z0 is None:
        z0 = min(v.co.z for v in vs)
    if z1 is None:
        z1 = max(v.co.z for v in vs)
    span = max(1e-6, z1 - z0)
    for v in vs:
        t = max(0.0, min(1.0, (v.co.z - z0) / span)) ** power
        c = mix(c_bottom, c_top, t)
        v[layer] = (c[0], c[1], c[2], 1.0)
    return bm


def mottle(bm, amount=0.08, scale=1.6, seed=0, hue=None, verts=None):
    """Soft painted patches: multiplies value by low-frequency noise, optional tint toward 'hue'."""
    layer = lay(bm)
    off = Vector((seed * 7.31, seed * 3.17, seed * 5.71))
    for v in (verts if verts is not None else bm.verts):
        n = noise.noise(v.co * scale + off)  # -1..1
        n2 = noise.noise(v.co * scale * 2.7 + off * 1.9) * 0.5
        k = 1.0 + (n + n2) * amount
        c = v[layer]
        r, g, b = c[0] * k, c[1] * k, c[2] * k
        if hue is not None:
            t = max(0.0, (n + n2) * 0.5) * amount * 3.0
            r, g, b = mix((r, g, b), hue, t)
        v[layer] = (r, g, b, 1.0)
    return bm


def transform(bm, M):
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    if M.to_3x3().determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def T(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


def R(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def S(x=1.0, y=None, z=None):
    y = x if y is None else y
    z = x if z is None else z
    return Matrix.Diagonal((x, y, z, 1.0))


def merge(dst, src, M=None):
    """Copy src geometry into dst (optionally transformed), keeping colour, smoothing, material."""
    ls, ld = lay(src), lay(dst)
    flip = M is not None and M.to_3x3().determinant() < 0
    vmap = {}
    for v in src.verts:
        nv = dst.verts.new(M @ v.co if M is not None else v.co)
        nv[ld] = v[ls]
        vmap[v] = nv
    for f in src.faces:
        vs = [vmap[v] for v in f.verts]
        if flip:
            vs.reverse()
        try:
            nf = dst.faces.new(vs)
        except ValueError:
            continue
        nf.smooth = f.smooth
        nf.material_index = f.material_index
    for e in src.edges:
        if not e.smooth:
            ne = dst.edges.get((vmap[e.verts[0]], vmap[e.verts[1]]))
            if ne is not None:
                ne.smooth = False
    return dst


def shade(bm, angle=38.0):
    """angle None = flat facets. Otherwise smooth, with edges sharper than 'angle' degrees kept hard."""
    bm.normal_update()
    if angle is None:
        for f in bm.faces:
            f.smooth = False
        return bm
    lim = math.radians(angle)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) != 2:
            e.smooth = False
        else:
            e.smooth = e.calc_face_angle(0.0) <= lim
    return bm


def densify(bm, max_edge=0.25, passes=3):
    """Split long edges so vertex painting and wobble have something to work with."""
    for _ in range(passes):
        long_edges = [e for e in bm.edges if e.calc_length() > max_edge]
        if not long_edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=long_edges, cuts=1, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return bm


def wobble(bm, amp=0.02, scale=0.9, seed=0, verts=None, keep_ground=True):
    """Low-frequency hand-made unevenness. Nothing in Shattersky is perfectly straight."""
    off = Vector((seed * 2.11 + 3.3, seed * 4.07 + 1.1, seed * 1.63 + 7.7))
    for v in (verts if verts is not None else bm.verts):
        d = noise.noise_vector(v.co * scale + off)
        k = amp
        if keep_ground:
            k *= max(0.0, min(1.0, v.co.z / 0.25))
        v.co += Vector((d.x, d.y, d.z * 0.5)) * k
    return bm


def lean(bm, dx=0.0, dy=0.0, height=3.0, power=1.6, twist_deg=0.0):
    """Shear that grows with height (and optional twist): the storybook lean."""
    for v in bm.verts:
        t = max(0.0, v.co.z / height)
        k = t ** power
        if twist_deg:
            a = math.radians(twist_deg) * t
            x, y = v.co.x, v.co.y
            v.co.x = x * math.cos(a) - y * math.sin(a)
            v.co.y = x * math.sin(a) + y * math.cos(a)
        v.co.x += dx * k
        v.co.y += dy * k
    return bm


def bulge(bm, amount=0.06, z0=0.0, z1=1.0):
    """Push the middle of a wall outward (entasis)."""
    for v in bm.verts:
        t = (v.co.z - z0) / max(1e-6, z1 - z0)
        if 0.0 <= t <= 1.0:
            k = 1.0 + amount * math.sin(t * math.pi)
            v.co.x *= k
            v.co.y *= k
    return bm


# ----------------------------------------------------------------------------- primitives
def box(sx, sy, sz, bevel=0.05, seg=2, taper=1.0, taper_y=None, z0=0.0, color=None):
    """Chunky block, origin at the centre of its base. taper scales the top face."""
    bm = new_bm()
    bmesh.ops.create_cube(bm, size=1.0)
    ty = taper if taper_y is None else taper_y
    for v in bm.verts:
        top = v.co.z > 0
        v.co.x *= sx * (taper if top else 1.0)
        v.co.y *= sy * (ty if top else 1.0)
        v.co.z = (v.co.z + 0.5) * sz + z0
    if bevel > 0:
        b = min(bevel, 0.45 * min(sx * min(1.0, taper), sy * min(1.0, ty), sz))
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=seg, profile=0.5,
                        affect='EDGES', clamp_overlap=True)
    if color is not None:
        tint(bm, color)
    return bm


def lathe(profile, sides=20, square=0.0, cap_top=True, cap_bottom=True, phase=0.0, color=None):
    """Surface of revolution from (radius, z) pairs, bottom to top. square>0 rounds toward a square."""
    bm = new_bm()
    rings = []
    for r, z in profile:
        if r < 1e-5:
            rings.append([bm.verts.new((0.0, 0.0, z))])
            continue
        ring = []
        for i in range(sides):
            a = phase + 2 * math.pi * i / sides
            c, s = math.cos(a), math.sin(a)
            k = 1.0
            if square > 0:
                n = 2.0 + square * 6.0
                k = (abs(c) ** n + abs(s) ** n) ** (-1.0 / n)
            ring.append(bm.verts.new((r * k * c, r * k * s, z)))
        rings.append(ring)
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        if len(a) == 1 and len(b) == 1:
            continue
        for i in range(sides):
            i2 = (i + 1) % sides
            try:
                if len(a) == 1:
                    bm.faces.new((a[0], b[i2], b[i]))
                elif len(b) == 1:
                    bm.faces.new((a[i], a[i2], b[0]))
                else:
                    bm.faces.new((a[i], a[i2], b[i2], b[i]))
            except ValueError:
                pass
    if cap_bottom and len(rings[0]) > 2:
        bm.faces.new(list(reversed(rings[0])))
    if cap_top and len(rings[-1]) > 2:
        bm.faces.new(rings[-1])
    if color is not None:
        tint(bm, color)
    return bm


def loft(sections, closed=True, cap_start=True, cap_end=True, color=None):
    """Skin a list of cross-sections (each a list of Vectors with the same count)."""
    bm = new_bm()
    rings = [[bm.verts.new(p) for p in sec] for sec in sections]
    n = len(rings[0])
    last = n if closed else n - 1
    for j in range(len(rings) - 1):
        a, b = rings[j], rings[j + 1]
        for i in range(last):
            i2 = (i + 1) % n
            try:
                bm.faces.new((a[i], a[i2], b[i2], b[i]))
            except ValueError:
                pass
    if closed and n > 2:
        if cap_start:
            bm.faces.new(list(reversed(rings[0])))
        if cap_end:
            bm.faces.new(rings[-1])
    if color is not None:
        tint(bm, color)
    return bm


def sec_rect(w, h, chamfer=0.0):
    """2D cross-section (list of (x, y)): rectangle, optionally chamfered, counter-clockwise."""
    hw, hh = w / 2, h / 2
    c = min(chamfer, hw * 0.9, hh * 0.9)
    if c <= 0:
        return [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]
    return [(-hw + c, -hh), (hw - c, -hh), (hw, -hh + c), (hw, hh - c),
            (hw - c, hh), (-hw + c, hh), (-hw, hh - c), (-hw, -hh + c)]


def sec_circle(r, n=8, ry=None):
    ry = r if ry is None else ry
    return [(r * math.cos(2 * math.pi * i / n), ry * math.sin(2 * math.pi * i / n)) for i in range(n)]


def sweep(path, section, scale=None, up=(0, 0, 1), cap=True, color=None, closed_path=False):
    """Extrude a 2D section along a 3D path. scale: None, float, or callable t(0..1) -> float."""
    pts = [Vector(p) for p in path]
    n = len(pts)
    upv = Vector(up).normalized()
    secs = []
    prev_n = None
    for i, p in enumerate(pts):
        if closed_path:
            tan = (pts[(i + 1) % n] - pts[i - 1]).normalized()
        elif i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        if prev_n is None:
            ref = upv if abs(tan.dot(upv)) < 0.97 else Vector((1, 0, 0))
            nrm = (ref - tan * ref.dot(tan)).normalized()
        else:
            nrm = (prev_n - tan * prev_n.dot(tan))
            nrm = nrm.normalized() if nrm.length > 1e-6 else prev_n
        prev_n = nrm
        bin_ = tan.cross(nrm).normalized()
        t = i / (n - 1) if n > 1 else 0.0
        k = 1.0 if scale is None else (scale(t) if callable(scale) else scale)
        secs.append([p + bin_ * (sx * k) + nrm * (sy * k) for sx, sy in section])
    if closed_path:
        secs.append(secs[0])
        return loft(secs, closed=True, cap_start=False, cap_end=False, color=color)
    return loft(secs, closed=True, cap_start=cap, cap_end=cap, color=color)


def arc_points(center, radius, a0, a1, n, axis='Z'):
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        c, s = math.cos(a) * radius, math.sin(a) * radius
        if axis == 'Z':
            out.append(Vector(center) + Vector((c, s, 0)))
        elif axis == 'Y':
            out.append(Vector(center) + Vector((c, 0, s)))
        else:
            out.append(Vector(center) + Vector((0, c, s)))
    return out


def beam(p0, p1, w=0.14, h=0.14, chamfer=0.025, sag=0.0, n=1, color=None, up=(0, 0, 1)):
    """Timber between two points. sag>0 bows it (ship-rib look); n = extra segments."""
    p0, p1 = Vector(p0), Vector(p1)
    segs = max(1, n if sag == 0 else max(n, 6))
    d = (p1 - p0)
    upv = Vector(up)
    side = upv - d.normalized() * upv.dot(d.normalized())
    side = side.normalized() if side.length > 1e-5 else Vector((1, 0, 0))
    path = []
    for i in range(segs + 1):
        t = i / segs
        path.append(p0 + d * t + side * (sag * math.sin(t * math.pi)))
    return sweep(path, sec_rect(w, h, chamfer), up=up, color=color)


def torus(R_, r, n=28, m=8, color=None, squash=1.0):
    path = [Vector((R_ * math.cos(2 * math.pi * i / n), R_ * math.sin(2 * math.pi * i / n), 0)) for i in range(n)]
    return sweep(path, sec_circle(r, m, r * squash), color=color, closed_path=True)


def icosphere(r=1.0, sub=2, color=None):
    bm = new_bm()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    if color is not None:
        tint(bm, color)
    return bm


def rock(r=0.5, seed=0, squash=(1.0, 1.0, 0.7), rough=0.35, sub=2, color=None):
    """Chunky boulder: displaced icosphere, meant to be shaded flat."""
    bm = icosphere(1.0, sub)
    off = Vector((seed * 3.7, seed * 1.3, seed * 2.9))
    for v in bm.verts:
        n = noise.noise(v.co * 1.4 + off) * rough + noise.noise(v.co * 3.1 + off) * rough * 0.35
        v.co = v.co * (1.0 + n)
        v.co.x *= r * squash[0]
        v.co.y *= r * squash[1]
        v.co.z *= r * squash[2]
    if color is not None:
        tint(bm, color)
    return bm


def crystal(r=0.3, h=1.2, sides=6, tip=0.32, base_tip=0.18, seed=0, color_lo=None, color_hi=None):
    """Faceted shard standing on z=0 with pointed ends. Shade flat."""
    rnd = random.Random(seed)
    k = [1.0 + rnd.uniform(-0.12, 0.12) for _ in range(sides)]
    bm = new_bm()
    rings = []
    for z, rr in ((h * base_tip, r * 0.78), (h * (1 - tip), r)):
        rings.append([bm.verts.new((rr * k[i] * math.cos(2 * math.pi * i / sides),
                                    rr * k[i] * math.sin(2 * math.pi * i / sides), z)) for i in range(sides)])
    bot = bm.verts.new((0, 0, 0))
    top = bm.verts.new((rnd.uniform(-0.1, 0.1) * r, rnd.uniform(-0.1, 0.1) * r, h))
    for i in range(sides):
        i2 = (i + 1) % sides
        bm.faces.new((rings[0][i], rings[0][i2], rings[1][i2], rings[1][i]))
        bm.faces.new((bot, rings[0][i2], rings[0][i]))
        bm.faces.new((rings[1][i], rings[1][i2], top))
    if color_lo is not None:
        grad_z(bm, color_lo, color_hi or color_lo)
    return bm


def grid(nx, ny, sx, sy, color=None):
    """Flat grid in XY centred on the origin, nx by ny quads."""
    bm = new_bm()
    vs = [[bm.verts.new(((i / nx - 0.5) * sx, (j / ny - 0.5) * sy, 0)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
    if color is not None:
        tint(bm, color)
    return bm


# ----------------------------------------------------------------------------- baked painting
_AO_DIRS = []
for _i in range(18):
    _u = (_i + 0.5) / 18
    _r = math.sqrt(_u)
    _p = _i * 2.399963
    _AO_DIRS.append((_r * math.cos(_p), _r * math.sin(_p), math.sqrt(1 - _u)))


def bake_ao(bms, dist=1.1, strength=0.62, tint_c=(0.40, 0.38, 0.62), ground=True, ground_z=0.0):
    """Paint soft occlusion into the colours of every bmesh in 'bms' (they occlude each other)."""
    verts, polys = [], []
    for bm in bms:
        bm.verts.index_update()
        base = len(verts)
        verts.extend(v.co.copy() for v in bm.verts)
        polys.extend([base + v.index for v in f.verts] for f in bm.faces)
    if ground:
        b = len(verts)
        g = 200.0
        verts.extend([Vector((-g, -g, ground_z)), Vector((g, -g, ground_z)), Vector((g, g, ground_z)), Vector((-g, g, ground_z))])
        polys.append([b, b + 1, b + 2, b + 3])
    if not polys:
        return
    bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False)
    for bm in bms:
        bm.normal_update()
        layer = lay(bm)
        for v in bm.verts:
            if not v.link_faces or v.link_faces[0].material_index in NO_AO_ROLES:
                continue
            n = v.normal
            if n.length < 1e-6:
                continue
            helper = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
            t = n.cross(helper).normalized()
            b = n.cross(t)
            origin = v.co + n * 0.012
            occ = 0.0
            for dx, dy, dz in _AO_DIRS:
                d = t * dx + b * dy + n * dz
                hit = bvh.ray_cast(origin, d, dist)
                if hit[0] is not None:
                    occ += 1.0 - (hit[3] / dist) * 0.6
            ao = 1.0 - occ / len(_AO_DIRS)
            k = 1.0 - (1.0 - ao) * strength * 1.35
            k = max(0.0, min(1.0, k))
            c = v[layer]
            m = mix(tint_c, (1.0, 1.0, 1.0), k)
            v[layer] = (c[0] * m[0], c[1] * m[1], c[2] * m[2], 1.0)


def edge_paint(bms, light=0.16, dark=0.10, warm=(1.0, 0.97, 0.90)):
    """Hand-painted look: brighten convex edges, deepen creases."""
    for bm in bms:
        bm.normal_update()
        layer = lay(bm)
        for v in bm.verts:
            if not v.link_edges or not v.link_faces or v.link_faces[0].material_index in NO_AO_ROLES:
                continue
            n = v.normal
            acc = 0.0
            for e in v.link_edges:
                d = e.other_vert(v).co - v.co
                if d.length > 1e-7:
                    acc += n.dot(d.normalized())
            curv = -acc / len(v.link_edges)  # >0 convex
            c = v[layer]
            if curv > 0.02:
                k = 1.0 + light * min(1.0, curv * 2.2)
                v[layer] = (c[0] * k * warm[0], c[1] * k * warm[1], c[2] * k * warm[2], 1.0)
            elif curv < -0.02:
                k = 1.0 - dark * min(1.0, -curv * 2.2)
                v[layer] = (c[0] * k, c[1] * k, c[2] * k * 1.03, 1.0)


# ----------------------------------------------------------------------------- asset container
AUTO_SURFACE = True
BAKE_GRADE = False   # style B: multiply the colour grade into the vertex colours (the game reads only COLOR_0)
WEATHER = 0.0        # style B: strength (0..1) of the painted weathering on built things
SOFT = False         # style B: natural forms are rounded and smooth shaded, not faceted
MOSS = (0.115, 0.135, 0.030)   # dull olive moss, linear


def bake_grade(bm, role, M=None, weather=0.0):
    """Style B: multiply the surface grade into the painted colours and add soft weathering.

    Weathering is paint only (no extra triangles): broad washes of tone, and damp moss creeping up from the ground.
    Positions are taken in asset space (after M), so the moss line follows the ground whatever the part's pose.
    """
    g = ROOF_COLOR if role == "roof" else ROLE_GRADE.get(role)
    if g is None:
        return bm
    layer = lay(bm)
    worn = weather > 0.0 and role in ("stone", "timber", "roof", "base")
    for v in bm.verts:
        c = v[layer]
        r, gg, b = c[0] * g[0], c[1] * g[1], c[2] * g[2]
        if worn:
            p = M @ v.co if M is not None else v.co
            wash = 1.0 + 0.11 * weather * noise.noise(p * 0.85 + Vector((3.1, 7.7, 1.3)))
            r, gg, b = r * wash, gg * wash, b * wash
            if role == "roof":   # older, darker tiles in soft patches
                k = max(0.0, noise.noise(p * 0.7 + Vector((11.0, 2.0, 5.0))) - 0.25) * 0.8 * weather
                r, gg, b = r * (1 - 0.30 * k), gg * (1 - 0.32 * k), b * (1 - 0.26 * k)
            else:
                k = max(0.0, 1.0 - max(0.0, p.z) / 0.55) ** 1.5 * (0.55 + 0.45 * noise.noise(Vector((p.x * 1.4, p.y * 1.4, 4.0))))
                k = max(0.0, min(1.0, k)) * weather * (0.28 if role == "timber" else 0.42)
                r, gg, b = r + (MOSS[0] - r) * k, gg + (MOSS[1] - gg) * k, b + (MOSS[2] - b) * k
        v[layer] = (r, gg, b, c[3])
    return bm


def classify_surface(bm):
    """Sort a "base" part into stone, timber or foliage by its painted colour, so each gets its own material."""
    layer = lay(bm)
    n = max(1, len(bm.verts))
    r = sum(v[layer][0] for v in bm.verts) / n
    g = sum(v[layer][1] for v in bm.verts) / n
    b = sum(v[layer][2] for v in bm.verts) / n
    h, s, v = colorsys.rgb_to_hsv(min(1.0, _l2s(r)), min(1.0, _l2s(g)), min(1.0, _l2s(b)))
    if 0.035 <= h <= 0.115 and s >= 0.40:
        return "timber"
    if 0.16 <= h <= 0.46 and s >= 0.28:
        return "foliage"
    if s < 0.30 and v > 0.40:
        return "stone"
    return "base"


class Asset:
    """Collects painted parts into named nodes (root plus optional moving parts such as a turret head)."""

    def __init__(self, name, footprint=(1, 1), kind="building"):
        self.name = name
        self.footprint = footprint
        self.kind = kind
        self.nodes = {"root": new_bm()}
        self.pivots = {"root": Vector((0, 0, 0))}
        self.meta = {}
        self.extras = {}      # node name -> {custom property: value}, written on that node's object

    def extra(self, node, **values):
        """Data the game needs about a moving part next to its pivot: how far it travels (sky_travel, tiles), the
        axis it spins about (sky_axis, Blender axes) and how fast (sky_speed, radians a second). It is written
        into the node's extras, and make_manifest.py passes it on."""
        self.extras.setdefault(node, {}).update(values)

    def point(self, name, xyz):
        """A named place on the model that the game aims from or to (a muzzle, a horn's mouth, a lens), in Blender
        axes. It is written into the root's extras as sky_point_<name>."""
        self.meta["sky_point_" + name] = [round(float(c), 4) for c in xyz]

    def node(self, name, pivot=(0, 0, 0)):
        if name not in self.nodes:
            self.nodes[name] = new_bm()
            self.pivots[name] = Vector(pivot)
        return name

    def add(self, bm, role="base", node="root", M=None, smooth=38.0, free=True, grade=True):
        shade(bm, smooth)
        if role == "base" and AUTO_SURFACE and len(bm.verts) > 0:
            role = classify_surface(bm)
        if BAKE_GRADE and grade and len(bm.verts) > 0:   # grade=False: the part is already painted in final colours
            bake_grade(bm, role, M, WEATHER if self.kind not in ("terrain", "scenery") else 0.0)
        idx = ROLES.index(role)
        for f in bm.faces:
            f.material_index = idx
        merge(self.nodes[node], bm, M)
        if free:
            bm.free()
        return self

    def lean_all(self, dx=0.0, dy=0.0, height=3.0, power=1.6):
        """Lean every node the same way and move the pivots with it."""
        for name, bm in self.nodes.items():
            lean(bm, dx, dy, height, power)
            p = self.pivots[name]
            if p.z > 0:
                k = (p.z / height) ** power
                self.pivots[name] = Vector((p.x + dx * k, p.y + dy * k, p.z))
        return self

    def tri_count(self):
        total = 0
        for bm in self.nodes.values():
            total += sum(len(f.verts) - 2 for f in bm.faces)
        return total

    def finish(self, ao=True, ao_strength=0.62, edges=True, ground=True, ao_dist=1.1):
        """Bake occlusion and edge paint, then create Blender objects. Returns the root object."""
        bms = list(self.nodes.values())
        if ao:
            bake_ao(bms, strength=ao_strength, ground=ground, dist=ao_dist)
        if edges:
            edge_paint(bms)
        mats = ensure_materials()
        root = None
        objs = {}
        for name, bm in self.nodes.items():
            pivot = self.pivots[name]
            if pivot.length > 0:
                bmesh.ops.translate(bm, verts=bm.verts, vec=-pivot)
            bm.normal_update()
            me = bpy.data.meshes.new(f"{self.name}_{name}" if name != "root" else self.name)
            bm.to_mesh(me)
            bm.free()
            for role in ROLES:
                me.materials.append(mats[role])
            attr = me.color_attributes.get(COL)
            if attr is not None:
                me.color_attributes.active_color = attr
                me.color_attributes.render_color_index = list(me.color_attributes).index(attr)
            ob = bpy.data.objects.new(self.name if name == "root" else f"{self.name}.{name}", me)
            bpy.context.scene.collection.objects.link(ob)
            objs[name] = ob
            if name == "root":
                root = ob
        for name, ob in objs.items():
            if name != "root":
                ob.parent = root
                ob.location = self.pivots[name]
                # the web optimiser moves a part's node to the middle of the part, so the joint is also written
                # down as data (Blender axes, in tiles); make_manifest.py passes it on to the game
                pv = self.pivots[name]
                ob["sky_pivot"] = [round(pv.x, 4), round(pv.y, 4), round(pv.z, 4)]
                for k, v in self.extras.get(name, {}).items():
                    ob[k] = v
        root["sky_kind"] = self.kind
        root["sky_footprint"] = list(self.footprint)
        for k, v in self.meta.items():
            root[k] = v
        self.nodes = {}
        return root


def set_team(root, team="poppy"):
    """Team colour for the preview shader (object colour). Applies to the object and its children."""
    c = hx(TEAMS[team][0]) if isinstance(team, str) else team
    for ob in [root] + list(root.children_recursive):
        ob.color = (c[0], c[1], c[2], 1.0)


# ----------------------------------------------------------------------------- preview materials
def _sock(node, name_or_index, out=False):
    coll = node.outputs if out else node.inputs
    return coll[name_or_index]


def _mixc(nt, blend, a, b, fac=1.0):
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = 'RGBA'
    n.blend_type = blend
    n.clamp_result = False
    n.clamp_factor = True
    for key, val in ((0, fac), (6, a), (7, b)):
        if hasattr(val, "is_linked") or hasattr(val, "links"):
            nt.links.new(val, n.inputs[key])
        elif isinstance(val, (int, float)):
            n.inputs[key].default_value = val
        else:
            n.inputs[key].default_value = (val[0], val[1], val[2], 1.0)
    return n.outputs[2]


def _math(nt, op, a, b=None, c=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for i, val in enumerate((a, b, c)):
        if val is None:
            continue
        if hasattr(val, "links"):
            nt.links.new(val, n.inputs[i])
        else:
            n.inputs[i].default_value = val
    return n.outputs[0]


def _ramp(nt, src, stops, interp='EASE'):
    n = nt.nodes.new("ShaderNodeValToRGB")
    cr = n.color_ramp
    cr.interpolation = interp
    while len(cr.elements) < len(stops):
        cr.elements.new(0.5)
    for el, (pos, col) in zip(cr.elements, stops):
        el.position = pos
        el.color = (col[0], col[1], col[2], 1.0)
    nt.links.new(src, n.inputs[0])
    return n.outputs[0]


_MATS = {}

# Shading constants shared with the style guide (linear multipliers on the painted albedo).
SHADOW_TINT = (0.36, 0.40, 0.72)
MID_TINT = (0.78, 0.80, 0.92)
LIGHT_TINT = (1.02, 0.98, 0.88)
RIM_COLOR = (1.0, 0.93, 0.78)


def ensure_materials():
    """Soft toon preview materials for EEVEE: painted albedo x banded light, cool shadows, warm rim."""
    if _MATS:
        return _MATS
    for role in ROLES:
        _MATS[role] = toon_material(f"toon_{role}", role)
        _MATS[role]["sky_role"] = role
    return _MATS


_CLEAN = {}
DEFAULT_TEAM = (0.752, 0.064, 0.050)  # poppy, linear


def clean_materials():
    """Plain glTF-friendly materials named sky_<role>: what the exported files carry. The role name is
    the contract with the game renderer; these values only make the files look right in any viewer."""
    if _CLEAN:
        return _CLEAN
    for role in ROLES:
        m = bpy.data.materials.new(f"sky_{role}")
        if m.node_tree is None:
            m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
        col = nt.nodes.new("ShaderNodeVertexColor")
        col.layer_name = COL
        base = col.outputs["Color"]
        if role == "team":
            base = _mixc(nt, 'MULTIPLY', base, DEFAULT_TEAM)
        nt.links.new(base, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = {"metal": 0.4, "water": 0.25, "crystal": 0.3}.get(role, 0.9)
        bsdf.inputs["Metallic"].default_value = 0.7 if role == "metal" else 0.0
        if role in ("glow", "crystal"):
            em = hx("#74F5DF")
            bsdf.inputs["Emission Color"].default_value = (em[0], em[1], em[2], 1.0)
            bsdf.inputs["Emission Strength"].default_value = 1.0 if role == "glow" else 0.4
        m.use_backface_culling = False
        m["sky_role"] = role
        _CLEAN[role] = m
    return _CLEAN


def use_clean_materials(objs, clean=True):
    """Swap preview materials for export materials (or back) on the given objects, by role."""
    target = clean_materials() if clean else ensure_materials()
    for ob in objs:
        if ob.type != 'MESH':
            continue
        for slot in ob.material_slots:
            role = slot.material.get("sky_role") if slot.material else None
            if role in target:
                slot.material = target[role]


# Which preview shading the scene uses: "toon" (storybook bands), "ink" (hard bands, for outlined
# looks) or "pbr" (physically based materials with surface grain, for the desktop-class looks).
LOOK = "toon"
GLOW_BOOST = 1.0


# Style B texture sets: folder with one sub-folder per set (color, rough, height images), from get_textures.py.
# Each role maps to (set name, metres per repeat, how much of the texture's own colour detail to keep).
TEXTURE_DIR = ""
# Style B is soft and painted, so textures give only a gentle, large-scale variation (low strength, big repeat).
TEX_ROLE = {"stone": ("stone", 3.2, 0.32), "timber": ("timber", 2.2, 0.40), "team": ("roof", 1.6, 0.45), "foliage": ("grass", 5.0, 0.22),
            "roof": ("roof", 1.6, 0.45)}
# Style B colour grade per surface (linear multipliers on the painted colour). Set by measurement: grade = the
# reference painting's mid tone for that surface / the average painted colour (measure_roles.py and
# sample_colors.py). Roof tiles are painted as grey values and fired to salmon clay, about #c27560;
# stone lands near #b09a7c; meadow near #717a29, a yellow olive.
ROOF_COLOR = (0.84, 0.287, 0.175)
ROLE_GRADE = {"foliage": (0.715, 0.405, 0.262), "stone": (0.83, 0.71, 0.55), "timber": (0.62, 0.52, 0.44),
              "base": (0.85, 0.80, 0.74)}
_TEX_AVG = {}


def _texture_nodes(nt, coord, set_name, metres):
    """Box-projected colour, roughness and height from one texture set. Returns None if the set is missing."""
    import numpy as np
    folder = os.path.join(TEXTURE_DIR, set_name)
    out = {}
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.0 / metres, 1.0 / metres, 1.0 / metres)
    nt.links.new(coord.outputs["Object"], mp.inputs["Vector"])
    for key in ("color", "rough", "height"):
        path = next((os.path.join(folder, key + ext) for ext in (".jpg", ".png") if os.path.isfile(os.path.join(folder, key + ext))), None)
        if path is None:
            return None
        img = bpy.data.images.load(path, check_existing=True)
        if key != "color":
            img.colorspace_settings.name = 'Non-Color'
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.projection = 'BOX'
        tex.projection_blend = 0.3
        nt.links.new(mp.outputs[0], tex.inputs["Vector"])
        out[key] = tex.outputs["Color"]
        if key == "color":
            if path not in _TEX_AVG:
                arr = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
                img.pixels.foreach_get(arr)
                # pixels of an sRGB image are already linear here; average them for a neutral reference
                _TEX_AVG[path] = tuple(float(v) for v in arr.reshape(-1, 4)[::16, :3].mean(axis=0))
            out["avg"] = _TEX_AVG[path]
    return out


def pbr_material(name, role="base", image=None):
    """Physically based preview material: painted colour as albedo, plus grain, roughness and metal by role."""
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out = N("ShaderNodeOutputMaterial")
    bsdf = N("ShaderNodeBsdfPrincipled")
    L(bsdf.outputs[0], out.inputs["Surface"])
    if image is not None:
        tex = N("ShaderNodeTexImage")
        tex.image = image
        albedo = tex.outputs["Color"]
    else:
        attr = N("ShaderNodeAttribute")
        attr.attribute_name = COL
        albedo = attr.outputs["Color"]
    if role == "team":
        info = N("ShaderNodeObjectInfo")
        albedo = _mixc(nt, 'MULTIPLY', albedo, info.outputs["Color"])
    if role == "roof" and not BAKE_GRADE:   # roof tiles are painted as grey values; style B fires them as clay
        albedo = _mixc(nt, 'MULTIPLY', albedo, ROOF_COLOR)
    if role in ROLE_GRADE and image is None and TEXTURE_DIR and not BAKE_GRADE:
        albedo = _mixc(nt, 'MULTIPLY', albedo, ROLE_GRADE[role])
    m.use_backface_culling = False
    m["sky_toon"] = 1
    if role == "glow":
        bsdf.inputs["Base Color"].default_value = (0, 0, 0, 1)
        L(albedo, bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 7.0 * GLOW_BOOST
        return m
    scale, bump_k, rough, metal = {
        "base": (14.0, 0.45, 0.82, 0.0), "team": (30.0, 0.55, 0.62, 0.0), "metal": (40.0, 0.12, 0.32, 1.0),
        "crystal": (6.0, 0.05, 0.08, 0.0), "water": (3.0, 0.20, 0.06, 0.0), "cloud": (0.2, 0.0, 1.0, 0.0),
        "stone": (22.0, 0.80, 0.90, 0.0), "timber": (30.0, 0.70, 0.72, 0.0), "foliage": (9.0, 1.0, 0.85, 0.0),
    }.get(role, (14.0, 0.45, 0.82, 0.0))
    coord = N("ShaderNodeTexCoord")
    nz = N("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 6.0
    L(coord.outputs["Object"], nz.inputs["Vector"])
    height = nz.outputs[0]
    tone = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.30, 0.85)
    if role == "stone":      # pitted, veined chalkstone: broad stains, fine pits, thin cracks
        big = N("ShaderNodeTexNoise")
        big.inputs["Scale"].default_value = 1.6
        big.inputs["Detail"].default_value = 3.0
        L(coord.outputs["Object"], big.inputs["Vector"])
        vor = N("ShaderNodeTexVoronoi")
        vor.feature = 'DISTANCE_TO_EDGE'
        vor.inputs["Scale"].default_value = 3.4
        L(coord.outputs["Object"], vor.inputs["Vector"])
        crack = _ramp(nt, vor.outputs["Distance"], [(0.0, (0, 0, 0)), (0.02, (1, 1, 1)), (1.0, (1, 1, 1))], 'LINEAR')
        height = _math(nt, 'ADD', _math(nt, 'MULTIPLY', crack, 0.25), _math(nt, 'MULTIPLY', nz.outputs[0], 0.75))
        tone = _math(nt, 'MULTIPLY', _math(nt, 'MULTIPLY_ADD', big.outputs[0], 0.40, 0.78),
                     _math(nt, 'MULTIPLY_ADD', crack, 0.10, 0.90))
    elif role == "timber":   # sawn grain running through the piece
        wave = N("ShaderNodeTexWave")
        wave.inputs["Scale"].default_value = 3.2
        wave.inputs["Distortion"].default_value = 7.0
        wave.inputs["Detail"].default_value = 3.0
        wave.inputs["Detail Scale"].default_value = 2.2
        L(coord.outputs["Object"], wave.inputs["Vector"])
        height = _math(nt, 'ADD', _math(nt, 'MULTIPLY', wave.outputs[0], 0.7), _math(nt, 'MULTIPLY', nz.outputs[0], 0.3))
        tone = _math(nt, 'MULTIPLY_ADD', wave.outputs[0], 0.34, 0.78)
    elif role == "foliage":  # leafy clumps
        tone = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.55, 0.72)
    grain = tone
    col = N("ShaderNodeVectorMath")
    col.operation = 'SCALE'
    L(albedo, col.inputs[0])
    L(grain, col.inputs["Scale"])
    base_out = col.outputs[0]
    rough_out = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.25, rough - 0.125, clamp=True)
    tex_set = TEX_ROLE.get(role) if (TEXTURE_DIR and image is None) else None
    tset = _texture_nodes(nt, coord, tex_set[0], tex_set[1]) if tex_set else None
    if tset:
        avg = tset["avg"]
        if role == "team":   # keep the team hue: take only the light and dark of the tile texture
            bw = N("ShaderNodeRGBToBW")
            L(tset["color"], bw.inputs[0])
            k = _math(nt, 'DIVIDE', bw.outputs[0], max(0.02, 0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]))
            k = _math(nt, 'MULTIPLY_ADD', k, tex_set[2], 1.0 - tex_set[2])   # soften toward flat paint
            sc = N("ShaderNodeVectorMath")
            sc.operation = 'SCALE'
            L(albedo, sc.inputs[0])
            L(k, sc.inputs["Scale"])
            base_out = sc.outputs[0]
        else:                # painted colour times the texture's detail (texture divided by its own average)
            dv = N("ShaderNodeVectorMath")
            dv.operation = 'DIVIDE'
            L(tset["color"], dv.inputs[0])
            dv.inputs[1].default_value = (max(0.02, avg[0]), max(0.02, avg[1]), max(0.02, avg[2]))
            detail = _mixc(nt, 'MIX', (1, 1, 1), dv.outputs[0], tex_set[2])
            base_out = _mixc(nt, 'MULTIPLY', albedo, detail)
        height = tset["height"]
        bump_k = 0.16   # barely there: painted surfaces, not gritty ones
    L(base_out, bsdf.inputs["Base Color"])
    L(rough_out, bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = metal
    if bump_k > 0:
        bp = N("ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump_k
        bp.inputs["Distance"].default_value = 0.012 if tset else 0.02
        L(height, bp.inputs["Height"])
        L(bp.outputs[0], bsdf.inputs["Normal"])
    if role in ("crystal", "water", "cloud"):
        L(albedo, bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = {"crystal": 1.6 * GLOW_BOOST, "water": 0.25, "cloud": 0.60 if SOFT else 0.45}[role]
    return m


def toon_material(name, role="base", image=None, team_from_alpha=False):
    """One preview material. Albedo is the "Col" attribute, or 'image' for generated characters.
    team_from_alpha: the image's alpha is 1 for normal paint and 0 where the team colour goes."""
    if LOOK == "pbr":
        return pbr_material(name, role, image)
    if True:
        m = bpy.data.materials.new(name)
        if m.node_tree is None:
            m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        N = nt.nodes.new
        L = nt.links.new
        out = N("ShaderNodeOutputMaterial")
        if image is not None:
            tex = N("ShaderNodeTexImage")
            tex.image = image
            albedo = tex.outputs["Color"]
            if team_from_alpha:
                info = N("ShaderNodeObjectInfo")
                teamed = _mixc(nt, 'MULTIPLY', albedo, info.outputs["Color"])
                albedo = _mixc(nt, 'MIX', teamed, albedo, tex.outputs["Alpha"])
        else:
            attr = N("ShaderNodeAttribute")
            attr.attribute_name = COL
            albedo = attr.outputs["Color"]
        if role == "team":
            info = N("ShaderNodeObjectInfo")
            albedo = _mixc(nt, 'MULTIPLY', albedo, info.outputs["Color"])
        em = N("ShaderNodeEmission")

        if role == "glow":
            lw = N("ShaderNodeLayerWeight")
            lw.inputs["Blend"].default_value = 0.4
            core = _math(nt, 'SUBTRACT', 1.0, lw.outputs["Facing"])
            core = _math(nt, 'POWER', core, 1.5)
            strength = _math(nt, 'MULTIPLY_ADD', core, 3.0, 2.2)
            L(albedo, em.inputs["Color"])
            L(strength, em.inputs["Strength"])
            L(em.outputs[0], out.inputs["Surface"])
            m.diffuse_color = (0.45, 0.96, 0.87, 1)
            m["sky_toon"] = 1
            return m

        # banded light from a white diffuse probe
        diff = N("ShaderNodeBsdfDiffuse")
        diff.inputs["Color"].default_value = (1, 1, 1, 1)
        s2 = N("ShaderNodeShaderToRGB")
        L(diff.outputs[0], s2.inputs[0])
        bw = N("ShaderNodeRGBToBW")
        L(s2.outputs["Color"], bw.inputs[0])
        coord = N("ShaderNodeTexCoord")
        nz = N("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = 2.6 if role != "cloud" else 0.12
        nz.inputs["Detail"].default_value = 2.5 if role != "cloud" else 1.0
        L(coord.outputs["Object"], nz.inputs["Vector"])
        brush = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.16, -0.08)
        lum = _math(nt, 'ADD', bw.outputs[0], brush)
        if role == "cloud":  # clouds stay airy: a pale lilac underside, never a hard dark band
            band = _ramp(nt, lum, [(0.0, (0.74, 0.80, 0.98)), (0.25, (0.80, 0.86, 1.0)), (0.6, (0.97, 0.98, 1.0)), (1.0, (1.04, 1.02, 0.98))])
        else:
            band = _ramp(nt, lum, [(0.0, SHADOW_TINT), (0.20, SHADOW_TINT), (0.34, MID_TINT),
                                   (0.62, MID_TINT), (0.80, LIGHT_TINT), (1.0, LIGHT_TINT)],
                          'CONSTANT' if LOOK == "ink" else 'EASE')
        # keep the colour of coloured lights (Aether lamps) without letting them wash the paint out
        safe = _math(nt, 'MAXIMUM', bw.outputs[0], 0.02)
        chroma = N("ShaderNodeVectorMath")
        chroma.operation = 'SCALE'
        L(s2.outputs["Color"], chroma.inputs[0])
        inv = _math(nt, 'DIVIDE', 1.0, safe)
        L(inv, chroma.inputs["Scale"])
        chroma_mix = _mixc(nt, 'MIX', (1, 1, 1), chroma.outputs[0], 0.55)
        lit = _mixc(nt, 'MULTIPLY', albedo, band)
        lit = _mixc(nt, 'MULTIPLY', lit, chroma_mix)
        # contact shadow between separate objects
        ao = N("ShaderNodeAmbientOcclusion")
        ao.inputs["Distance"].default_value = 0.7
        ao.samples = 8
        ao_col = _ramp(nt, ao.outputs["AO"], [(0.0, (0.52, 0.52, 0.78)), (0.75, (1, 1, 1)), (1.0, (1, 1, 1))], 'LINEAR')
        if role != "cloud":
            lit = _mixc(nt, 'MULTIPLY', lit, ao_col)
        # warm rim on the lit side
        lw = N("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.22
        rim = _math(nt, 'POWER', lw.outputs["Facing"], 2.2)
        gate = _ramp(nt, bw.outputs[0], [(0.0, (0, 0, 0)), (0.35, (0, 0, 0)), (0.7, (1, 1, 1)), (1.0, (1, 1, 1))])
        rim = _math(nt, 'MULTIPLY', rim, gate)
        rim = _math(nt, 'MULTIPLY', rim, 0.42)
        rim_col = _mixc(nt, 'MIX', albedo, RIM_COLOR, 0.6)
        lit = _mixc(nt, 'ADD', lit, rim_col, rim)

        if role == "metal":
            gl = N("ShaderNodeBsdfGlossy") if "ShaderNodeBsdfGlossy" in dir(bpy.types) else N("ShaderNodeBsdfAnisotropic")
            gl.inputs["Roughness"].default_value = 0.32
            gl.inputs["Color"].default_value = (1, 1, 1, 1)
            s3 = N("ShaderNodeShaderToRGB")
            L(gl.outputs[0], s3.inputs[0])
            bw3 = N("ShaderNodeRGBToBW")
            L(s3.outputs["Color"], bw3.inputs[0])
            spec = _ramp(nt, bw3.outputs[0], [(0.0, (0, 0, 0)), (0.55, (0, 0, 0)), (0.75, (1, 1, 1)), (1.0, (1, 1, 1))])
            hi = _mixc(nt, 'MIX', albedo, (1.0, 0.98, 0.9), 0.65)
            lit = _mixc(nt, 'ADD', lit, hi, _math(nt, 'MULTIPLY', spec, 0.55))
        if role == "crystal":
            lw2 = N("ShaderNodeLayerWeight")
            lw2.inputs["Blend"].default_value = 0.5
            inner = _math(nt, 'SUBTRACT', 1.0, lw2.outputs["Facing"])
            inner = _math(nt, 'POWER', inner, 2.0)
            # facets keep their toon shading; the gem glows from inside and catches a pale edge light
            base = _mixc(nt, 'MIX', lit, albedo, 0.30)
            lit = _mixc(nt, 'ADD', base, albedo, _math(nt, 'MULTIPLY_ADD', inner, 0.55, 0.10))
            edge = _math(nt, 'POWER', lw2.outputs["Facing"], 3.0)
            lit = _mixc(nt, 'ADD', lit, (0.85, 1.0, 0.97), _math(nt, 'MULTIPLY', edge, 0.45))
        if role == "water":
            nz2 = N("ShaderNodeTexNoise")
            nz2.inputs["Scale"].default_value = 1.2
            nz2.inputs["Detail"].default_value = 3.0
            mp = N("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (6.0, 6.0, 0.55)
            L(coord.outputs["Object"], mp.inputs["Vector"])
            L(mp.outputs[0], nz2.inputs["Vector"])
            streak = _ramp(nt, nz2.outputs[0], [(0.0, (0, 0, 0)), (0.52, (0, 0, 0)), (0.62, (1, 1, 1)), (1.0, (1, 1, 1))])
            lit = _mixc(nt, 'MIX', albedo, (1.0, 1.0, 1.0), _math(nt, 'MULTIPLY', streak, 0.75))
            lit = _mixc(nt, 'MULTIPLY', lit, (1.08, 1.08, 1.08))

        L(lit, em.inputs["Color"])
        em.inputs["Strength"].default_value = 1.0
        L(em.outputs[0], out.inputs["Surface"])
        m.use_backface_culling = False
        m["sky_toon"] = 1
        return m


_UNIT_MATS = {}


def apply_unit_materials(ob, team="poppy"):
    """Give an imported character toon preview materials. Textured materials keep their texture
    (a name containing "team" is multiplied by the team colour); vertex-coloured sky_<role>
    materials from scripted attachments map to the preview material of the same role."""
    toon = ensure_materials()
    for slot in ob.material_slots:
        src = slot.material
        if src is None or src.get("sky_toon"):
            continue
        image = None
        if src.node_tree:
            for n in src.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image is not None:
                    image = n.image
                    break
        base_name = src.name.split(".")[0]
        if image is None:
            role = base_name[4:] if base_name.startswith("sky_") else None
            role = {"unit": "base", "unit_team": "team"}.get(role, role)   # vertex-painted unit bodies
            if role in toon:
                slot.material = toon[role]
            continue
        role = "team" if "team" in base_name.lower() else "base"
        key = (image.name, role)
        if key not in _UNIT_MATS:
            m = toon_material(f"toon_{image.name}_{role}", role, image=image)
            m["sky_toon"] = 1
            _UNIT_MATS[key] = m
        slot.material = _UNIT_MATS[key]
    attr = ob.data.color_attributes.get(COL)
    if attr is None:  # the glTF importer names COLOR_0 "Color"
        for other in ("Color", "COLOR_0", "Col.001"):
            if other in ob.data.color_attributes:
                ob.data.color_attributes[other].name = COL
                attr = ob.data.color_attributes.get(COL)
                break
    if attr is not None:
        ob.data.color_attributes.active_color = attr
    c = hx(TEAMS[team][0]) if isinstance(team, str) else team
    ob.color = (c[0], c[1], c[2], 1.0)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()
    _UNIT_MATS.clear()
    _CLEAN.clear()


def setup_world(zenith="#2B78D4", horizon="#9FD6F2", below="#CDEAF7", ambient=(0.62, 0.78, 1.0), ambient_strength=0.42, haze=0.0):
    """Sky gradient for the camera, a flat cool fill for lighting."""
    sc = bpy.context.scene
    w = bpy.data.worlds.new("sky_world")
    if w.node_tree is None:
        w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out = N("ShaderNodeOutputWorld")
    geo = N("ShaderNodeNewGeometry")
    sep = N("ShaderNodeSeparateXYZ")
    L(geo.outputs["Incoming"], sep.inputs[0])
    # Incoming points from the surface to the camera; for the world it is -view direction.
    up = _math(nt, 'MULTIPLY', sep.outputs["Z"], -1.0)
    t = _math(nt, 'MULTIPLY_ADD', up, 0.5, 0.5)
    sky = _ramp(nt, t, [(0.0, hx(below)), (0.40, hx(below)), (0.50, hx(horizon)), (0.72, hx(zenith)), (1.0, mul(hx(zenith), 0.8))], 'EASE')
    cam_bg = N("ShaderNodeBackground")
    L(sky, cam_bg.inputs["Color"])
    cam_bg.inputs["Strength"].default_value = 1.0
    amb_bg = N("ShaderNodeBackground")
    amb_bg.inputs["Color"].default_value = (ambient[0], ambient[1], ambient[2], 1)
    amb_bg.inputs["Strength"].default_value = ambient_strength
    lp = N("ShaderNodeLightPath")
    mx = N("ShaderNodeMixShader")
    L(lp.outputs["Is Camera Ray"], mx.inputs[0])
    L(amb_bg.outputs[0], mx.inputs[1])
    L(cam_bg.outputs[0], mx.inputs[2])
    L(mx.outputs[0], out.inputs["Surface"])
    if haze > 0:
        # Thin air that catches the light: real shafts and distance haze. It is a finite box, because a
        # world volume blocks the sun and the sky in EEVEE.
        vm = bpy.data.materials.new("sky_air")
        if vm.node_tree is None:
            vm.use_nodes = True
        vm.node_tree.nodes.clear()
        vo = vm.node_tree.nodes.new("ShaderNodeOutputMaterial")
        vs = vm.node_tree.nodes.new("ShaderNodeVolumeScatter")
        vs.inputs["Density"].default_value = haze
        vs.inputs["Anisotropy"].default_value = 0.55
        vm.node_tree.links.new(vs.outputs[0], vo.inputs["Volume"])
        me = bpy.data.meshes.new("sky_air")
        bmv = bmesh.new()
        bmesh.ops.create_cube(bmv, size=1.0)
        bmv.to_mesh(me)
        bmv.free()
        me.materials.append(vm)
        air = bpy.data.objects.new("sky_air", me)
        air.scale = (420.0, 420.0, 150.0)
        air.location = (0.0, 0.0, 20.0)
        air.visible_shadow = False
        sc.collection.objects.link(air)
    sc.world = w
    return w


def add_sun(direction=(-0.55, -0.45, -0.70), strength=3.1, color=(1.0, 0.93, 0.78), angle_deg=2.5):
    ld = bpy.data.lights.new("sun", 'SUN')
    ld.energy = strength
    ld.color = color
    ld.angle = math.radians(angle_deg)
    ld.use_shadow = True
    try:
        ld.use_shadow_jitter = True
        ld.shadow_jitter_overblur = 4.0
    except Exception:
        pass
    ob = bpy.data.objects.new("sun", ld)
    bpy.context.scene.collection.objects.link(ob)
    d = Vector(direction).normalized()
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return ob


def add_point(loc, color, energy=60.0, radius=0.25, shadow=False):
    ld = bpy.data.lights.new("lamp", 'POINT')
    ld.energy = energy
    ld.color = color
    ld.shadow_soft_size = radius
    ld.use_shadow = shadow
    ob = bpy.data.objects.new("lamp", ld)
    ob.location = loc
    bpy.context.scene.collection.objects.link(ob)
    return ob


def add_camera(loc, look_at, lens=50.0, ortho=None):
    cd = bpy.data.cameras.new("cam")
    cd.lens = lens
    cd.clip_start = 0.1
    cd.clip_end = 2000
    if ortho:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho
    ob = bpy.data.objects.new("cam", cd)
    ob.location = loc
    d = Vector(look_at) - Vector(loc)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.scene.camera = ob
    return ob


def setup_render(width=1600, height=900, samples=48, bloom=True, bloom_strength=0.55, bloom_threshold=1.05, mist=None, view="Standard", raytrace=False, view_look="None", exposure=0.0, saturation=1.0, paint=0):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = width
    sc.render.resolution_y = height
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.film_transparent = False
    try:
        sc.view_settings.view_transform = view
        sc.view_settings.exposure = exposure
        try:
            sc.view_settings.look = view_look
        except Exception:
            sc.view_settings.look = 'None'
    except Exception as e:  # noqa: BLE001
        print("view settings:", e)
    ev = sc.eevee
    ev.taa_render_samples = samples
    ev.use_shadows = True
    for k, v in (("shadow_ray_count", 2), ("shadow_step_count", 8), ("use_raytracing", raytrace), ("use_volumetric_shadows", True),
                 ("volumetric_end", 260.0), ("volumetric_samples", 96),
                 ("shadow_resolution_scale", 1.0)):
        try:
            setattr(ev, k, v)
        except Exception:
            pass
    vl = bpy.context.view_layer
    if mist is not None:
        vl.use_pass_mist = True
        sc.world.mist_settings.start = mist[0]
        sc.world.mist_settings.depth = mist[1]
        sc.world.mist_settings.falloff = 'QUADRATIC'
    if not bloom and mist is None and saturation == 1.0 and not paint:
        return
    ng = bpy.data.node_groups.new("sky_comp", "CompositorNodeTree")
    ng.interface.new_socket(name="Image", in_out='OUTPUT', socket_type='NodeSocketColor')
    N, L = ng.nodes.new, ng.links.new
    rl = N("CompositorNodeRLayers")
    go = N("NodeGroupOutput")
    img = rl.outputs["Image"]
    if mist is not None and "Mist" in rl.outputs:
        haze = mist[2] if len(mist) > 2 else (0.80, 0.92, 0.97)
        mx = N("ShaderNodeMix")
        mx.data_type = 'RGBA'
        L(rl.outputs["Mist"], mx.inputs[0])
        L(img, mx.inputs[6])
        mx.inputs[7].default_value = (haze[0], haze[1], haze[2], 1.0)
        img = mx.outputs[2]
    if bloom:
        gl = N("CompositorNodeGlare")
        for val in ("Bloom", "BLOOM", "Fog Glow"):
            try:
                gl.inputs["Type"].default_value = val
                break
            except Exception:
                continue
        try:
            gl.inputs["Threshold"].default_value = bloom_threshold
            gl.inputs["Strength"].default_value = bloom_strength
            gl.inputs["Size"].default_value = 0.6
            gl.inputs["Smoothness"].default_value = 0.4
        except Exception as e:  # noqa: BLE001
            print("glare:", e)
        L(img, gl.inputs["Image"])
        img = gl.outputs["Image"]
    if paint:   # light painterly filter: flattens fine noise into brush-like patches, keeps edges
        try:
            kw = N("CompositorNodeKuwahara")
            kw.inputs["Size"].default_value = paint
            L(img, kw.inputs["Image"])
            img = kw.outputs["Image"]
        except Exception as e:  # noqa: BLE001
            print("kuwahara:", e)
    if saturation != 1.0:
        hs = N("CompositorNodeHueSat")
        hs.inputs["Saturation"].default_value = saturation
        L(img, hs.inputs["Image"])
        img = hs.outputs["Image"]
    L(img, go.inputs[0])
    sc.compositing_node_group = ng


def render(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)


def export_glb(root, path):
    """Export one asset (root and children) as GLB with vertex colours and no textures."""
    import os
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    objs = [root] + list(root.children_recursive)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = root
    keep = root.location.copy()
    root.location = (0, 0, 0)
    use_clean_materials(objs, True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True,
        export_texcoords=False, export_normals=True, export_materials='EXPORT', export_extras=True,
        export_animations=False, export_skins=False, export_cameras=False, export_lights=False)
    use_clean_materials(objs, False)
    root.location = keep
    return path
