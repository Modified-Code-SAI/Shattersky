"""Print how far a body's long axis is turned away from the Y axis, seen from above.

  blender -b --factory-startup -P yaw_check.py -- unit.glb [zlo zhi]   (heights as fractions of the body's height)

A generated creature seldom faces exactly along an axis. The angle printed is the turn about Z (counter-clockwise
seen from above, the same sense as unit_texture.py --rot-z) that would line the long axis up with Y.
"""
import math
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
src = argv[0]
zlo = float(argv[1]) if len(argv) > 1 else 0.0
zhi = float(argv[2]) if len(argv) > 2 else 1.0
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
h = P[:, 2].max() - P[:, 2].min()
sel = P[(P[:, 2] >= P[:, 2].min() + zlo * h) & (P[:, 2] <= P[:, 2].min() + zhi * h)]
xy = sel[:, :2] - sel[:, :2].mean(0)
w, v = np.linalg.eigh(np.cov(xy.T))
axis = v[:, np.argmax(w)]
if axis[1] < 0:
    axis = -axis
ang = math.degrees(math.atan2(axis[0], axis[1]))   # clockwise from +Y to the long axis
print(f"YAW {src.split('/')[-1]}: long axis is {ang:+.1f} deg clockwise from +Y; turn by --rot-z {ang:+.1f} more; "
      f"spread {math.sqrt(w.max()):.2f} x {math.sqrt(w.min()):.2f}; centre x={sel[:, 0].mean():+.2f} y={sel[:, 1].mean():+.2f}; n={len(sel)}")
