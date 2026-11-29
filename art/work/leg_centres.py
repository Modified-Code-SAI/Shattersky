"""Print where a creature's legs are at several heights: the XY points below a height are grouped into four
clusters, one a quadrant (front or back, left or right of the given split), and each cluster's middle is printed.

  blender -b --factory-startup -P leg_centres.py -- unit.glb ysplit z0,z1,z2,...   (bands are z[i]..z[i+1])
"""
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
src, ysplit = argv[0], float(argv[1])
zs = [float(v) for v in argv[2].split(",")]
xlim = float(argv[3]) if len(argv) > 3 else 0.0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
pts = []
for ob in bpy.data.objects:
    if ob.type == 'MESH':
        co = np.empty(len(ob.data.vertices) * 3, dtype=np.float64)
        ob.data.vertices.foreach_get("co", co)
        M = np.array(ob.matrix_world)
        pts.append(co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])
P = np.concatenate(pts)
for a, b in zip(zs[:-1], zs[1:]):
    band = P[(P[:, 2] >= a) & (P[:, 2] < b)]
    line = []
    for name, m in (("FL", (band[:, 0] > xlim) & (band[:, 1] < ysplit)), ("FR", (band[:, 0] < -xlim) & (band[:, 1] < ysplit)),
                    ("HL", (band[:, 0] > xlim) & (band[:, 1] >= ysplit)), ("HR", (band[:, 0] < -xlim) & (band[:, 1] >= ysplit))):
        q = band[m]
        if len(q) < 4:
            line.append(f"{name} none")
            continue
        line.append(f"{name} ({np.median(q[:, 0]):+.2f},{np.median(q[:, 1]):+.2f}) x[{q[:, 0].min():+.2f},{q[:, 0].max():+.2f}] y[{q[:, 1].min():+.2f},{q[:, 1].max():+.2f}] n={len(q)}")
    print(f"LEGS z {a:.2f}-{b:.2f}: " + " | ".join(line))
