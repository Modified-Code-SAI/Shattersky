"""Render a Shattersky unit with the toon preview shader: turnaround tiles or animation key frames.

  blender -b --factory-startup -P unit_preview.py -- --in unit.glb --out sheet.png [--team cobalt]
        [--clips idle,move,attack,death] [--frames 5] [--tile 420x520] [--yaw 30]

Without --clips: four views of the rest pose (front, right, back, left three-quarters).
With --clips: one row per clip, --frames evenly spaced poses per row.
"""
import argparse
import math
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import sky_kit as K  # noqa: E402


def evaluated_bounds(meshes):
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9,) * 3)
    hi = Vector((-1e9,) * 3)
    for ob in meshes:
        ev = ob.evaluated_get(dg)
        for v in ev.data.vertices:
            p = ev.matrix_world @ v.co
            lo = Vector(map(min, lo, p))
            hi = Vector(map(max, hi, p))
    return lo, hi


def find_action(name):
    for a in bpy.data.actions:
        if a.name == name or a.name.split(".")[0] == name:
            return a
    return None


def set_action(rig, action):
    ad = rig.animation_data or rig.animation_data_create()
    for tr in list(ad.nla_tracks):
        tr.mute = True
    ad.action = action
    if action is not None and getattr(action, "slots", None) and getattr(ad, "action_slot", None) is None:
        ad.action_slot = action.slots[0]


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--team", default="poppy")
    ap.add_argument("--clips", default="")
    ap.add_argument("--frames", type=int, default=5)
    ap.add_argument("--tile", default="420x520")
    ap.add_argument("--yaw", type=float, default=32.0)
    args = ap.parse_args(argv)
    tw, th = (int(v) for v in args.tile.split("x"))

    K.reset()
    bpy.ops.import_scene.gltf(filepath=args.src)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.polygons) > 0 and
              (o.find_armature() is not None or not any(x.type == 'ARMATURE' for x in bpy.data.objects))]
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and o not in meshes]:
        bpy.data.objects.remove(o, do_unlink=True)
    rig = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    for o in meshes:
        K.apply_unit_materials(o, args.team)
    lo, hi = evaluated_bounds(meshes)
    size = hi - lo
    # ground disc
    g = K.Asset("ground", (1, 1), "terrain")
    disc = K.lathe([(0.0, 0.0), (size.z * 1.2, 0.0), (size.z * 2.4, 0.0)], sides=32, cap_top=False, cap_bottom=False)
    K.densify(disc, 0.3)
    K.tint(disc, K.PAL["grass"])
    K.mottle(disc, 0.12, 1.2, 3, hue=K.PAL["grass_hi"])
    g.add(disc, "base", smooth=60)
    g.finish(ao=False, edges=False)
    K.setup_world()
    K.add_sun(direction=(0.5, 0.45, -0.72))
    target = Vector((0, 0, size.z * 0.50))
    lens = 70.0
    half_v = math.atan(18.0 * th / tw / lens) if th < tw else math.atan(18.0 / lens)
    dist = max(size.z * 1.5, size.x * 1.7) / 2 / math.tan(math.atan(12.0 / lens))

    def cam_at(yaw_deg):
        yaw = math.radians(yaw_deg)
        d = Vector((math.sin(yaw), -math.cos(yaw), 0.30)).normalized()
        return K.add_camera(target + d * dist, target, lens=lens)

    tiles = []  # (row, col, yaw, action name, frame)
    if args.clips:
        for r, clip in enumerate([c.strip() for c in args.clips.split(",") if c.strip()]):
            act = find_action(clip)
            if act is None:
                print("MISSING clip", clip)
                continue
            f0, f1 = act.frame_range
            for c in range(args.frames):
                tiles.append((r, c, args.yaw, clip, f0 + (f1 - f0) * c / max(1, args.frames - 1)))
    else:
        for c, yaw in enumerate((args.yaw, 90 + args.yaw, 180 + args.yaw, 270 + args.yaw)):
            tiles.append((0, c, yaw, None, None))
    K.setup_render(tw, th, samples=24, bloom=True)
    tmp = tempfile.mkdtemp(prefix="sky_unit_")
    rendered = []
    for i, (r, c, yaw, clip, frame) in enumerate(tiles):
        if clip and rig is not None:
            set_action(rig, find_action(clip))
            bpy.context.scene.frame_set(int(round(frame)))
        cam = cam_at(yaw)
        path = os.path.join(tmp, f"t_{r}_{c}.png")
        K.render(path)
        bpy.data.objects.remove(cam)
        rendered.append((r, c, path))
    # stitch with Blender's image API (no Pillow inside Blender)
    import numpy as np
    rows = max(r for r, _, _ in rendered) + 1
    cols = max(c for _, c, _ in rendered) + 1
    sheet = np.zeros((rows * th, cols * tw, 4), dtype=np.float32)
    sheet[..., 3] = 1.0
    for r, c, path in rendered:
        im = bpy.data.images.load(path)
        px = np.empty(tw * th * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        y0 = (rows - 1 - r) * th
        sheet[y0:y0 + th, c * tw:(c + 1) * tw, :] = px.reshape(th, tw, 4)
        bpy.data.images.remove(im)
    out = bpy.data.images.new("sheet", cols * tw, rows * th, alpha=False)
    out.pixels.foreach_set(sheet.ravel())
    out.filepath_raw = args.out
    out.file_format = 'PNG'
    out.save()
    print("SHEET", args.out, cols * tw, rows * th)


main()
