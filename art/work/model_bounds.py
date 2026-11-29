import bpy, sys, os
from mathutils import Vector
paths = sys.argv[sys.argv.index("--") + 1:]
for path in paths:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    lo, hi = Vector((1e9, 1e9, 1e9)), Vector((-1e9, -1e9, -1e9))
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or ob.name.startswith("Icosphere"):
            continue
        for v in ob.data.vertices:
            p = ob.matrix_world @ v.co
            lo = Vector((min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)))
            hi = Vector((max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)))
    print("BOUNDS %s height %.2f x %.2f..%.2f y %.2f..%.2f" % (os.path.basename(path)[:-4], hi.z, lo.x, hi.x, lo.y, hi.y))
