"""Print a body's surface where gear has to sit on it.

  blender -b --factory-startup -P surface_probe.py -- unit.glb top "x,y;x,y;..." [radius]
        height of the highest point within radius of each (x, y)
  blender -b --factory-startup -P surface_probe.py -- unit.glb side y0,y1 z0,z1,step
        widest |x| on each side for bands of height, within the y range
  blender -b --factory-startup -P surface_probe.py -- unit.glb under "x,y;x,y;..." [radius]
        height of the lowest point within radius of each (x, y)
"""
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
src, mode = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
pts = []
for ob in bpy.data.objects:
    if ob.type == 'MESH':
        me = ob.data
        co = np.empty(len(me.vertices) * 3, dtype=np.float64)
        me.vertices.foreach_get("co", co)
        M = np.array(ob.matrix_world)
        pts.append(co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])
        c = np.empty(len(me.polygons) * 3, dtype=np.float64)
        me.polygons.foreach_get("center", c)
        pts.append(c.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])
P = np.concatenate(pts)
if mode in ("top", "under"):
    r = float(argv[3]) if len(argv) > 3 else 0.12
    for item in argv[2].split(";"):
        x, y = (float(v) for v in item.split(","))
        m = np.hypot(P[:, 0] - x, P[:, 1] - y) <= r
        if not m.any():
            print(f"PROBE {mode} ({x:+.2f},{y:+.2f}): nothing within {r}")
            continue
        z = P[m, 2].max() if mode == "top" else P[m, 2].min()
        print(f"PROBE {mode} ({x:+.2f},{y:+.2f}): z={z:.2f}")
else:
    y0, y1 = (float(v) for v in argv[2].split(","))
    z0, z1, step = (float(v) for v in argv[3].split(","))
    z = z0
    while z < z1 - 1e-6:
        m = (P[:, 1] >= y0) & (P[:, 1] <= y1) & (P[:, 2] >= z) & (P[:, 2] < z + step)
        if m.any():
            print(f"PROBE side z {z:.2f}-{z + step:.2f}: x from {P[m, 0].min():+.2f} to {P[m, 0].max():+.2f}; y from {P[m, 1].min():+.2f} to {P[m, 1].max():+.2f}")
        z += step
