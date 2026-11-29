import bpy, sys
from mathutils import Vector
paths = sys.argv[sys.argv.index("--") + 1:]
for path in paths:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    dg = bpy.context.evaluated_depsgraph_get()
    lo, hi = Vector((9, 9, 9)), Vector((-9, -9, -9))
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or ob.find_armature() is None:
            continue
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            p = ev.matrix_world @ v.co
            lo = Vector((min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)))
            hi = Vector((max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)))
        ev.to_mesh_clear()
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    print("SIZE", path.split("/")[-1], "height %.3f width %.3f depth %.3f" % (hi.z - lo.z, hi.x - lo.x, hi.y - lo.y), "feet at z %.3f" % lo.z, "rig scale", tuple(round(s, 3) for s in rig.scale), "actions", len(bpy.data.actions))
