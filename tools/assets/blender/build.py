"""Build Shattersky scripted assets, render a preview and export GLBs.

  blender -b --factory-startup -P build.py -- --assets bolt_turret,wall_post --render out.png --export dir

--assets all builds every registered asset. --team picks the preview team colour.
"""
import argparse
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import sky_kit as K  # noqa: E402
import sky_buildings as B  # noqa: E402
import sky_parts as SP  # noqa: E402


def ground(radius):
    bm = K.lathe([(0.0, 0.0), (radius * 0.25, 0.0), (radius * 0.5, 0.0), (radius * 0.75, 0.0), (radius, 0.0)], sides=48, cap_bottom=False, cap_top=False)
    K.densify(bm, 0.6, passes=3)
    K.tint(bm, K.PAL["grass"])
    K.mottle(bm, 0.16, 0.5, 4, hue=K.PAL["grass_hi"])
    K.mottle(bm, 0.10, 1.7, 9, hue=K.PAL["grass_lo"])
    a = K.Asset("ground", (1, 1), "terrain")
    a.add(bm, "base", smooth=60)
    return a.finish(ao=False, edges=False)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", default="all")
    ap.add_argument("--render", default="")
    ap.add_argument("--export", default="")
    ap.add_argument("--team", default="poppy")
    ap.add_argument("--style", default="b", choices=("storybook", "b"))
    ap.add_argument("--size", default="1600x900")
    ap.add_argument("--pitch", type=float, default=32.0)
    ap.add_argument("--yaw", type=float, default=35.0)
    ap.add_argument("--zoom", type=float, default=1.0)
    ap.add_argument("--samples", type=int, default=48)
    args = ap.parse_args(argv)

    K.reset()
    if args.style == "b":   # style B: small clay roof tiles that do not carry the team colour
        SP.ROOF_DETAIL = 1.7
        SP.ROOF_ROLE = "roof"
        K.BAKE_GRADE = True   # the game reads only COLOR_0, so the colour grade is baked into it
        K.WEATHER = 1.0
        K.SOFT = True
    names = list(B.BUILDERS) if args.assets == "all" else [n.strip() for n in args.assets.split(",") if n.strip()]
    roots = []
    x = 0.0
    for n in names:
        t0 = time.time()
        root = B.BUILDERS[n]()
        tris = 0
        for ob in [root] + list(root.children_recursive):
            ob.data.calc_loop_triangles()
            tris += len(ob.data.loop_triangles)
        fp = root.get("sky_footprint", [1, 1])
        print(f"BUILT {n}: {tris} tris, footprint {list(fp)}, {time.time() - t0:.1f}s")
        if args.export:
            path = K.export_glb(root, os.path.join(args.export, n + ".glb"))
            print(f"EXPORTED {path} {os.path.getsize(path)} bytes")
        w = max(fp[0], 1.0)
        x += w / 2
        root.location = (x, 0, 0)
        x += w / 2 + 0.8
        K.set_team(root, args.team)
        roots.append(root)
    if not args.render:
        return
    span = x - 0.8
    for r in roots:
        r.location.x -= span / 2
    bpy.context.view_layer.update()
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for r in roots:
        for ob in [r] + list(r.children_recursive):
            for c in ob.bound_box:
                p = ob.matrix_world @ Vector(c)
                lo = Vector(map(min, lo, p))
                hi = Vector(map(max, hi, p))
    g = ground(max(6.0, span * 0.9 + 4))
    g.location = (0, 0, -0.001)
    K.setup_world()
    K.add_sun()
    center = (lo + hi) / 2
    radius = (hi - lo).length / 2
    w, h = (int(v) for v in args.size.split("x"))
    lens = 70.0
    fov_h = 2 * math.atan(18.0 / lens)
    fov_v = 2 * math.atan(18.0 * h / w / lens)
    dist = radius / math.sin(min(fov_h, fov_v) / 2) * 0.86 / args.zoom
    pitch, yaw = math.radians(args.pitch), math.radians(args.yaw)
    d = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    K.add_camera(center + d * dist, center, lens=lens)
    K.setup_render(w, h, samples=args.samples)
    K.render(args.render)


main()
