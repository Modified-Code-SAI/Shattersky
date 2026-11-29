"""Print how light or dark each unit's painted body is, so a new unit can be set against the ones already approved.

  blender -b --factory-startup -P unit_tone.py -- a.glb b.glb ...

For the body material (sky_unit) of each file: the middle, the darkest tenth and the lightest tenth of its corner
colours, as sRGB lightness from 0 to 255, and the middle colour.
"""
import sys

import bpy
import numpy as np

paths = sys.argv[sys.argv.index("--") + 1:]


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055) * 255


for path in paths:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    cols = []
    for ob in bpy.data.objects:
        if ob.type != 'MESH':
            continue
        me = ob.data
        attr = me.color_attributes.get("Col") or me.color_attributes.get("Color") or (me.color_attributes[0] if me.color_attributes else None)
        if attr is None:
            continue
        data = np.empty(len(attr.data) * 4, dtype=np.float32)
        attr.data.foreach_get("color", data)
        data = data.reshape(-1, 4)[:, :3]
        mats = [s.material.name if s.material else "" for s in ob.material_slots]
        body = {i for i, n in enumerate(mats) if n.split(".")[0] == "sky_unit"}
        if attr.domain == 'CORNER':
            pm = np.empty(len(me.polygons), dtype=np.int32)
            me.polygons.foreach_get("material_index", pm)
            lt = np.empty(len(me.polygons), dtype=np.int32)
            me.polygons.foreach_get("loop_total", lt)
            per_corner = np.repeat(pm, lt)
            cols.append(data[np.isin(per_corner, list(body))])
        else:
            cols.append(data)
    if not cols:
        print("TONE", path.split("/")[-1], "no colours")
        continue
    C = np.concatenate(cols)
    s = srgb(C)
    L = s @ np.array([0.2126, 0.7152, 0.0722])
    mid = np.median(s, axis=0)
    print(f"TONE {path.split('/')[-1]:18s} lightness mid {np.median(L):5.1f}  dark tenth {np.percentile(L, 10):5.1f}  light tenth {np.percentile(L, 90):5.1f}"
          f"  mid colour #{int(mid[0]):02x}{int(mid[1]):02x}{int(mid[2]):02x}  corners {len(C)}")
