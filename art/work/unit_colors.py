import bpy, sys
path = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
for ob in bpy.data.objects:
    if ob.type != 'MESH':
        continue
    me = ob.data
    print("MESH", ob.name, "verts", len(me.vertices), "attrs", [(a.name, a.domain, a.data_type) for a in me.color_attributes], "mats", [m.name for m in me.materials])
    for attr in me.color_attributes:
        per = {}
        corner = attr.domain == 'CORNER'
        for poly in me.polygons:
            acc = per.setdefault(poly.material_index, [0, 0, 0, 0, 9, 0])
            for li, vi in zip(poly.loop_indices, poly.vertices):
                c = attr.data[li if corner else vi].color
                acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; acc[3] += 1
                acc[4] = min(acc[4], c[0], c[1], c[2]); acc[5] = max(acc[5], c[0], c[1], c[2])
        for mi, acc in per.items():
            print("  ", attr.name, me.materials[mi].name, "mean", tuple(round(acc[k] / acc[3], 3) for k in range(3)), "min", round(acc[4], 3), "max", round(acc[5], 3))
