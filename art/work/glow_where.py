"""Print where the glowing part of each node is (mean position of faces on the sky_glow material), in Blender
space after import: the front of a model is -Y."""
import sys

import bpy
from mathutils import Vector

for path in sys.argv[sys.argv.index("--") + 1:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    for ob in bpy.data.objects:
        if ob.type != 'MESH':
            continue
        glow = [i for i, s in enumerate(ob.material_slots) if s.material and s.material.name.split(".")[0] == "sky_glow"]
        pts = [ob.matrix_world @ f.center for f in ob.data.polygons if f.material_index in glow]
        if pts:
            c = sum(pts, Vector()) / len(pts)
            print(f"GLOW {ob.name}: mean ({c.x:+.2f}, {c.y:+.2f}, {c.z:+.2f}) from {len(pts)} faces")
