"""Flatten a generated character's texture to painted colour and split off its team-colour parts.

  blender -b --factory-startup -P unit_texture.py -- --in cleaned.glb --out unit.glb
        [--team-hue 0.94,0.035] [--sat-min 0.5] [--k 14] [--keep 0.30] [--size 1024] [--tint r,g,b]

What it does
1. Clusters the texture's colours (chroma first, lightness second) and repaints every texel with its
   cluster's colour, keeping only a fraction of the original light and dark. This removes most of the
   lighting Hunyuan3D bakes in, so the game's toon shader supplies the lighting instead.
2. Finds faces painted in the concept's red (the convention: red in a concept = team colour), moves them
   to a second material "sky_unit_team" and turns their texels grey, so the game multiplies them by
   the player's colour. Everything else stays on "sky_unit".
"""
import argparse
import colorsys
import os
import math
import sys

import bmesh
import bpy
import numpy as np


def kmeans(X, k, iters=16, seed=0):
    rng = np.random.default_rng(seed)
    centers = X[rng.choice(len(X), k, replace=False)].copy()
    for _ in range(iters):
        d = ((X[:, None, :] - centers[None, :, :]) ** 2).sum(-1)
        lab = d.argmin(1)
        for j in range(k):
            m = lab == j
            if m.any():
                centers[j] = X[m].mean(0)
            else:
                centers[j] = X[rng.integers(len(X))]
    return centers


def assign(X, centers, chunk=200000):
    out = np.empty(len(X), dtype=np.int32)
    for i in range(0, len(X), chunk):
        d = ((X[i:i + chunk, None, :] - centers[None, :, :]) ** 2).sum(-1)
        out[i:i + chunk] = d.argmin(1)
    return out


def features(rgb):
    L = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    chroma = rgb / (L[..., None] + 0.08)
    return np.concatenate([chroma * 0.5, L[..., None] * 0.45], -1), L


def is_team(rgb, hue_lo, hue_hi, sat_min, val_min):
    h, s, v = colorsys.rgb_to_hsv(float(rgb[0]), float(rgb[1]), float(rgb[2]))
    in_hue = (h >= hue_lo or h <= hue_hi) if hue_lo > hue_hi else (hue_lo <= h <= hue_hi)
    return in_hue and s >= sat_min and v >= val_min


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--team-hue", default="0.94,0.035")
    ap.add_argument("--sat-min", type=float, default=0.68)
    ap.add_argument("--val-min", type=float, default=0.25)
    ap.add_argument("--k", type=int, default=14)
    ap.add_argument("--keep", type=float, default=0.30)
    ap.add_argument("--sat", type=float, default=1.08)
    ap.add_argument("--size", type=int, default=1024)
    ap.add_argument("--no-team", action="store_true")
    ap.add_argument("--min-island", type=int, default=24)
    ap.add_argument("--dump", default="")
    ap.add_argument("--rot-z", type=float, default=0.0, help="turn the body about the vertical by this many degrees, so it faces -Y")
    ap.add_argument("--rot-x", type=float, default=0.0, help="pitch the body about the side-to-side axis first (positive leans an upright body forward)")
    ap.add_argument("--scale", type=float, default=1.0, help="resize the body about the origin")
    ap.add_argument("--recenter", action="store_true", help="put the origin under the middle of the body, on the ground")
    args = ap.parse_args(argv)
    hue_lo, hue_hi = (float(v) for v in args.team_hue.split(","))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    # merge_vertices: the file stores one vertex per UV corner; welding them back lets team regions
    # be found as connected patches of the surface instead of thousands of tiny UV charts
    bpy.ops.import_scene.gltf(filepath=args.inp, merge_vertices=True)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if not meshes:
        print("ERROR: no mesh in", args.inp)
        sys.exit(1)
    ob = meshes[0]
    # Generated meshes arrive as triangle soup (three vertices per face). Weld them so the surface is
    # connected and shades smoothly; UV seams survive because UVs live on face corners.
    bmw = bmesh.new()
    bmw.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bmw, verts=bmw.verts, dist=1e-5)
    # Creatures are generated from a three-quarter view, so they arrive facing any way: turn them to face -Y.
    from mathutils import Matrix
    if args.rot_x:
        bmesh.ops.transform(bmw, matrix=Matrix.Rotation(math.radians(args.rot_x), 4, 'X'), verts=bmw.verts)
    if args.rot_z:
        bmesh.ops.transform(bmw, matrix=Matrix.Rotation(math.radians(args.rot_z), 4, 'Z'), verts=bmw.verts)
    if args.scale != 1.0:
        bmesh.ops.transform(bmw, matrix=Matrix.Scale(args.scale, 4), verts=bmw.verts)
    if args.recenter:
        xs = [v.co.x for v in bmw.verts]
        ys = [v.co.y for v in bmw.verts]
        zs = [v.co.z for v in bmw.verts]
        from mathutils import Vector as _V
        bmesh.ops.translate(bmw, verts=bmw.verts, vec=_V((-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, -min(zs))))
    bmw.to_mesh(ob.data)
    bmw.free()
    for name in ("custom_normal", "sharp_face", "sharp_edge"):
        if name in ob.data.attributes:
            ob.data.attributes.remove(ob.data.attributes[name])
    ob.data.shade_smooth()
    print("WELDED", len(ob.data.vertices), "verts", len(ob.data.polygons), "faces")
    mat = ob.material_slots[0].material
    tex = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image is not None)
    img = tex.image
    w, h = img.size
    if max(w, h) > args.size:
        img.scale(args.size, args.size)
        w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    rgb = px[..., :3].copy()
    orig = rgb.copy()

    # ---- 1. flatten to clustered paint
    feat, L = features(rgb.reshape(-1, 3))
    rng = np.random.default_rng(1)
    sample = feat[rng.choice(len(feat), min(len(feat), 60000), replace=False)]
    centers = kmeans(sample, args.k)
    lab = assign(feat, centers)
    flat = rgb.reshape(-1, 3)
    out = np.empty_like(flat)
    for j in range(args.k):
        m = lab == j
        if not m.any():
            continue
        col = np.median(flat[m], axis=0)
        Lc = max(0.05, float(np.median(L[m])))
        shade = 1.0 + args.keep * (L[m] - Lc) / Lc
        out[m] = np.clip(col[None, :] * shade[:, None], 0.0, 1.0)
    grey = (out @ np.array([0.299, 0.587, 0.114], dtype=np.float32))[:, None]
    out = np.clip(grey + (out - grey) * args.sat, 0.0, 1.0)
    rgb = out.reshape(h, w, 3)

    # ---- 2. team faces
    me = ob.data
    team_faces = set()
    if not args.no_team:
        uv = me.uv_layers.active.data

        def sample_uv(u, v):
            x = min(w - 1, max(0, int(u * w)))
            y = min(h - 1, max(0, int(v * h)))
            return orig[y, x]

        for poly in me.polygons:
            uvs = [uv[li].uv for li in poly.loop_indices]
            cu = sum(p[0] for p in uvs) / len(uvs)
            cv = sum(p[1] for p in uvs) / len(uvs)
            pts = [(cu, cv)] + [(cu + (p[0] - cu) * 0.6, cv + (p[1] - cv) * 0.6) for p in uvs]
            hits = sum(1 for (u, v) in pts if is_team(sample_uv(u, v), hue_lo, hue_hi, args.sat_min, args.val_min))
            if hits >= len(pts) - 1:
                team_faces.add(poly.index)
        # tidy: drop tiny islands, fill pinholes
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        for _ in range(2):
            flip = []
            for f in bm.faces:
                nb = [g.index in team_faces for e in f.edges for g in e.link_faces if g is not f]
                if not nb:
                    continue
                mine = f.index in team_faces
                if sum(1 for b in nb if b != mine) == len(nb):
                    flip.append(f.index)
            for i in flip:
                if i in team_faces:
                    team_faces.discard(i)
                else:
                    team_faces.add(i)
        seen = set()
        for start in list(team_faces):
            if start in seen:
                continue
            stack, comp = [start], []
            seen.add(start)
            while stack:
                i = stack.pop()
                comp.append(i)
                for e in bm.faces[i].edges:
                    for g in e.link_faces:
                        if g.index in team_faces and g.index not in seen:
                            seen.add(g.index)
                            stack.append(g.index)
            if len(comp) < args.min_island:
                team_faces.difference_update(comp)
        bm.free()
        # rasterise the team faces into a texel mask
        mask = np.zeros((h, w), dtype=bool)
        for poly in me.polygons:
            if poly.index not in team_faces:
                continue
            pts = np.array([[uv[li].uv[0] * w, uv[li].uv[1] * h] for li in poly.loop_indices], dtype=np.float32)
            for t in range(1, len(pts) - 1):
                a, b, c = pts[0], pts[t], pts[t + 1]
                x0, x1 = int(max(0, np.floor(min(a[0], b[0], c[0])) - 2)), int(min(w - 1, np.ceil(max(a[0], b[0], c[0])) + 2))
                y0, y1 = int(max(0, np.floor(min(a[1], b[1], c[1])) - 2)), int(min(h - 1, np.ceil(max(a[1], b[1], c[1])) + 2))
                if x1 < x0 or y1 < y0:
                    continue
                xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
                den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
                if abs(den) < 1e-9:
                    continue
                l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / den
                l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / den
                l3 = 1 - l1 - l2
                eps = -0.6 / max(1.0, np.sqrt(abs(den)))  # about half a texel of padding
                inside = (l1 >= eps) & (l2 >= eps) & (l3 >= eps)
                mask[y0:y1 + 1, x0:x1 + 1] |= inside
        if mask.any():
            V = rgb.max(-1)
            vref = max(0.2, float(np.percentile(V[mask], 82)))
            g = np.clip(V / vref, 0.0, 1.0) ** 0.9
            rgb[mask] = g[mask][:, None]
        print(f"TEAM faces {len(team_faces)} of {len(me.polygons)}, texels {int(mask.sum())}")

    px[..., :3] = rgb
    px[..., 3] = 1.0
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()
    if args.dump:
        img.save_render(args.dump)

    # ---- 3. materials: sky_unit and sky_unit_team share the texture
    mat.name = "sky_unit"
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is not None:
        for key, val in (("Roughness", 0.9), ("Metallic", 0.0)):
            if key in bsdf.inputs:
                for l in list(bsdf.inputs[key].links):
                    mat.node_tree.links.remove(l)
                bsdf.inputs[key].default_value = val
        for key in ("Normal",):
            if key in bsdf.inputs:
                for l in list(bsdf.inputs[key].links):
                    mat.node_tree.links.remove(l)
    if team_faces:
        tm = mat.copy()
        tm.name = "sky_unit_team"
        nt = tm.node_tree
        b2 = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        t2 = next(n for n in nt.nodes if n.type == 'TEX_IMAGE')
        mx = nt.nodes.new("ShaderNodeMix")
        mx.data_type = 'RGBA'
        mx.blend_type = 'MULTIPLY'
        mx.inputs[0].default_value = 1.0
        nt.links.new(t2.outputs["Color"], mx.inputs[6])
        mx.inputs[7].default_value = (0.752, 0.064, 0.050, 1.0)  # poppy, the default team
        for l in list(b2.inputs["Base Color"].links):
            nt.links.remove(l)
        nt.links.new(mx.outputs[2], b2.inputs["Base Color"])
        me.materials.append(tm)
        idx = len(me.materials) - 1
        for poly in me.polygons:
            if poly.index in team_faces:
                poly.material_index = idx

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=args.out, export_format='GLB', use_selection=True, export_yup=True,
                              export_apply=False, export_animations=False, export_skins=False)
    print("WROTE", args.out)


main()
