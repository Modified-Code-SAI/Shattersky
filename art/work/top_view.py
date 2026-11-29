"""Draw a body from above as a dot plot with a 0.25 m grid, to read joint positions that the front and side
views hide (wing roots, leg roots, a turned neck).

  blender -b --factory-startup -P top_view.py -- --in unit.glb --out top.png [--px 300] [--half 2.0]

The picture is a map: image right is +X (the character's left), image top is +Y (its back), so the front
(-Y) is at the bottom. Red lines are x=0 and y=0, yellow lines every metre. Dots are brighter the higher they are.
"""
import argparse
import sys

import bpy
import numpy as np


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--px", type=int, default=300, help="pixels per metre")
    ap.add_argument("--half", type=float, default=2.0, help="half the side of the square shown, in metres")
    ap.add_argument("--zmin", type=float, default=-1e9, help="only draw points above this height")
    ap.add_argument("--zmax", type=float, default=1e9, help="only draw points below this height")
    args = ap.parse_args(argv)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.src)
    pts = []
    for ob in bpy.data.objects:
        if ob.type != 'MESH':
            continue
        me = ob.data
        co = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        M = np.array(ob.matrix_world, dtype=np.float32)
        pts.append(co @ M[:3, :3].T + M[:3, 3])
        # also sample face centres, so big flat triangles do not leave holes
        tri = np.empty(len(me.polygons) * 3, dtype=np.float32)
        me.polygons.foreach_get("center", tri)
        tri = tri.reshape(-1, 3)
        pts.append(tri @ M[:3, :3].T + M[:3, 3])
    P = np.concatenate(pts)
    P = P[(P[:, 2] >= args.zmin) & (P[:, 2] <= args.zmax)]
    n = int(args.half * 2 * args.px)
    img = np.zeros((n, n, 4), dtype=np.float32)
    img[..., :3] = 0.30
    img[..., 3] = 1.0
    # grid
    k = -args.half
    while k <= args.half + 1e-6:
        i = int(round((k + args.half) * args.px))
        if 0 <= i < n:
            whole = abs(k - round(k)) < 1e-6
            col = (0.85, 0.2, 0.2) if abs(k) < 1e-6 else ((0.85, 0.75, 0.2) if whole else (0.2, 0.55, 0.6))
            img[i, :, :3] = col
            img[:, i, :3] = col
        k += 0.25
    order = np.argsort(P[:, 2])
    P = P[order]
    z0, z1 = float(P[:, 2].min()), float(P[:, 2].max())
    u = np.clip(((P[:, 0] + args.half) * args.px).astype(int), 0, n - 1)
    v = np.clip(((P[:, 1] + args.half) * args.px).astype(int), 0, n - 1)   # row 0 is the bottom of a Blender image
    shade = 0.35 + 0.65 * (P[:, 2] - z0) / max(1e-6, z1 - z0)
    for du in (-1, 0, 1):
        for dv in (-1, 0, 1):
            uu = np.clip(u + du, 0, n - 1)
            vv = np.clip(v + dv, 0, n - 1)
            img[vv, uu, 0] = shade
            img[vv, uu, 1] = shade
            img[vv, uu, 2] = shade
    out = bpy.data.images.new("top", n, n, alpha=False)
    out.pixels.foreach_set(img.reshape(-1))
    out.filepath_raw = args.out
    out.file_format = 'PNG'
    out.save()
    print(f"TOP {args.out} x=[{P[:, 0].min():+.2f},{P[:, 0].max():+.2f}] y=[{P[:, 1].min():+.2f},{P[:, 1].max():+.2f}] "
          f"z=[{z0:+.2f},{z1:+.2f}]")


main()
