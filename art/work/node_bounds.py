import bpy, sys
from mathutils import Vector
path = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
bpy.context.view_layer.update()
for ob in bpy.data.objects:
    if ob.type != 'MESH':
        continue
    xs = [(ob.matrix_world @ v.co) for v in ob.data.vertices]
    print("NODE %s x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f" % (ob.name, min(p.x for p in xs), max(p.x for p in xs), min(p.y for p in xs), max(p.y for p in xs), min(p.z for p in xs), max(p.z for p in xs)))
