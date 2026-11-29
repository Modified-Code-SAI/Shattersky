import bpy

print("VERSION", bpy.app.version_string)
sc = bpy.context.scene
print("EEVEE props:", [p.identifier for p in sc.eevee.bl_rna.properties if not p.is_readonly])
print("RENDER engine", sc.render.engine)
print("has node_tree", hasattr(sc, "node_tree"), "has compositing_node_group", hasattr(sc, "compositing_node_group"))
print("VIEW transforms", [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items])
try:
    print("LOOKS", [i.identifier for i in sc.view_settings.bl_rna.properties["look"].enum_items][:40])
except Exception as e:
    print("looks err", e)
op = bpy.ops.export_scene.gltf.get_rna_type()
print("GLTF props:", [p.identifier for p in op.properties])
for name in ("export_vertex_color", "export_format", "export_image_format"):
    try:
        print(name, [i.identifier for i in op.properties[name].enum_items])
    except Exception as e:
        print(name, "err", e)
me = bpy.data.meshes.new("m")
print("mesh has set_sharp_from_angle", hasattr(me, "set_sharp_from_angle"), "shade_smooth", hasattr(me, "shade_smooth"))
# compositor node types
ng = bpy.data.node_groups.new("Comp", "CompositorNodeTree")
for t in ("CompositorNodeGlare", "CompositorNodeRLayers", "NodeGroupOutput", "CompositorNodeColorBalance", "CompositorNodeLensdist", "CompositorNodeMixRGB", "ShaderNodeMix", "CompositorNodeEllipseMask", "CompositorNodeBlur", "CompositorNodeCurveRGB", "CompositorNodeViewer", "CompositorNodeHueSat", "CompositorNodeBrightContrast", "CompositorNodeMix"):
    try:
        n = ng.nodes.new(t)
        print("NODE", t, "inputs", [(s.name, s.identifier, s.type) for s in n.inputs], "outputs", [s.name for s in n.outputs])
    except Exception as e:
        print("NODE", t, "ERR", e)
print("light props", [p.identifier for p in bpy.types.SunLight.bl_rna.properties if not p.is_readonly])
print("world props", [p.identifier for p in bpy.types.World.bl_rna.properties if not p.is_readonly])
print("view_layer passes", [p.identifier for p in bpy.types.ViewLayer.bl_rna.properties if p.identifier.startswith("use_pass")])
