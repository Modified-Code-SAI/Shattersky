"""Silhouette sheet: every reference-corner asset as a flat black shape at the same scale.

  blender -b --factory-startup -P silhouettes.py -- --units <dir with unit glbs> --out sheet.png
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import sky_kit as K  # noqa: E402
import sky_buildings as B  # noqa: E402


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[argv.index("--out") + 1]
    units = argv[argv.index("--units") + 1] if "--units" in argv else ""
    K.reset()
    x = 0.0
    order = ["wall_post", "wall_straight", "wall_gate", "bolt_turret", "watchspire", "quarry", "stone_vault", "war_hall", "starheart"]
    for n in order:
        root = B.BUILDERS[n]()
        w = max(1.0, root.get("sky_footprint", [1, 1])[0])
        x += w / 2
        root.location = (x, 0, 0)
        x += w / 2 + 0.6
    for n, width in (("kindling", 1.0), ("glintshot", 1.2), ("cragback", 1.8), ("orrin", 2.2)):
        path = os.path.join(units, n + ".glb")
        if not units or not os.path.isfile(path):
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        new = [o for o in bpy.data.objects if o not in before]
        rig = next((o for o in new if o.type == 'ARMATURE'), None)
        for o in [o for o in new if o.type == 'MESH' and rig is not None and o.find_armature() != rig]:
            new.remove(o)
            bpy.data.objects.remove(o, do_unlink=True)
        if rig is not None and rig.animation_data:
            rig.animation_data_clear()
        holder = bpy.data.objects.new(n, None)
        bpy.context.scene.collection.objects.link(holder)
        for o in new:
            if o.parent is None:
                o.parent = holder
        x += width / 2
        holder.location = (x, 0, 0)
        x += width / 2 + 0.5
    total = x
    sc = bpy.context.scene
    w = bpy.data.worlds.new("white")
    if w.node_tree is None:
        w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (1, 1, 1, 1)
    bg.inputs[1].default_value = 1.0
    sc.world = w
    m = bpy.data.materials.new("ink")
    if m.node_tree is None:
        m.use_nodes = True
    m.node_tree.nodes.clear()
    o = m.node_tree.nodes.new("ShaderNodeOutputMaterial")
    e = m.node_tree.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (0.045, 0.05, 0.09, 1)
    m.node_tree.links.new(e.outputs[0], o.inputs["Surface"])
    bpy.context.view_layer.material_override = m
    pitch = math.radians(12)
    d = Vector((0, -math.cos(pitch), math.sin(pitch)))
    K.add_camera(Vector((total / 2, 0, 3.3)) + d * 60, (total / 2, 0, 3.3), ortho=total + 1.0)
    K.setup_render(2400, 620, samples=16, bloom=False)
    K.render(out)


main()
