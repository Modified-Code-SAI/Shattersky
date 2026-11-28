"""Rig a Shattersky unit: skeleton from a joints file, sturdy skin weights, scripted attachments.

  blender -b --factory-startup -P unit_rig.py -- --name kindling --in unit.glb --joints kindling.joints.json
                                                 --out kindling_rigged.glb [--pose-preview pose.png]

Builds on the art PC's pipeline tool rig_from_joints.py (joint file format, armature builder, voxel-proxy
skinning) and adds what generated meshes need:
- weld the triangle soup first, so weights are continuous across UV seams
- always weight through the voxel proxy (bone heat rarely solves on these meshes)
- give every unweighted vertex the weights of its nearest weighted neighbour, so nothing is left behind
- skin the scripted attachments (weapons, crag plates, gauntlets) rigidly to one bone and join them in
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
# SKY_PIPELINE_TOOLS: folder holding the pipeline tools rig_from_joints.py and blender_common.py
sys.path.insert(0, os.environ.get("SKY_PIPELINE_TOOLS", ""))

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector, kdtree  # noqa: E402

import rig_from_joints as RJ  # noqa: E402
from blender_common import reset_scene, select_only, world_bounds  # noqa: E402

import sky_kit as K  # noqa: E402
import sky_units as U  # noqa: E402


def fix_unweighted(mesh):
    me = mesh.data
    weighted = [v.index for v in me.vertices if any(g.weight > 1e-4 for g in v.groups)]
    loose = [v.index for v in me.vertices if not any(g.weight > 1e-4 for g in v.groups)]
    if not loose or not weighted:
        return 0
    tree = kdtree.KDTree(len(weighted))
    for i in weighted:
        tree.insert(me.vertices[i].co, i)
    tree.balance()
    groups = {g.index: g for g in mesh.vertex_groups}
    for i in loose:
        _, j, _ = tree.find(me.vertices[i].co)
        for g in me.vertices[j].groups:
            if g.weight > 1e-4:
                groups[g.group].add([i], g.weight, 'REPLACE')
    return len(loose)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True)
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--joints", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--pose-preview", default="")
    ap.add_argument("--no-attach", action="store_true")
    args = ap.parse_args(argv)

    bones = RJ.load_bones(args.joints)
    reset_scene()
    K._MATS.clear()
    K._CLEAN.clear()
    bpy.ops.import_scene.gltf(filepath=args.src, merge_vertices=True)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    select_only(meshes)
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(meshes) > 1:
        select_only(meshes, active=meshes[0])
        bpy.ops.object.join()
    mesh = bpy.context.view_layer.objects.active
    select_only([mesh])
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(mesh.data)
    bm.free()
    for name in ("custom_normal", "sharp_face", "sharp_edge"):
        if name in mesh.data.attributes:
            mesh.data.attributes.remove(mesh.data.attributes[name])
    mesh.data.shade_smooth()

    rig = RJ.build_armature(bones)
    lo, hi = world_bounds([mesh])
    RJ.skin_via_proxy(mesh, rig, (hi - lo).z)
    if len(mesh.vertex_groups) == 0:
        print("ERROR: skinning failed")
        sys.exit(1)
    fixed = fix_unweighted(mesh)
    RJ.limit_influences(mesh, 2)   # the renderer skins with at most two bones a vertex
    print(f"SKINNED {len(mesh.data.vertices)} verts, {fixed} loose vertices given neighbour weights")

    # body gets a white colour attribute so one "Col" attribute serves the whole unit
    for other in ("Color", "COLOR_0"):
        if other in mesh.data.color_attributes and K.COL not in mesh.data.color_attributes:
            mesh.data.color_attributes[other].name = K.COL
    if K.COL not in mesh.data.color_attributes:
        attr = mesh.data.color_attributes.new(K.COL, 'FLOAT_COLOR', 'POINT')
        for d in attr.data:
            d.color = (1.0, 1.0, 1.0, 1.0)

    if not args.no_attach and args.name in U.ATTACH:
        J = {b["name"]: (tuple(b["head"]), tuple(b["tail"])) for b in bones}
        by_bone = {}
        for bmp, role, bone, smooth in U.ATTACH[args.name](J):
            by_bone.setdefault(bone, K.Asset(f"att_{bone}", (1, 1), "attachment")).add(bmp, role, smooth=smooth)
        parts = []
        for bone, asset in by_bone.items():
            ob = asset.finish(ao=True, ao_strength=0.5, edges=True, ground=False)
            K.use_clean_materials([ob], True)
            vg = ob.vertex_groups.new(name=bone)
            vg.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')
            parts.append(ob)
        if parts:
            select_only(parts + [mesh], active=mesh)
            bpy.ops.object.join()
            mesh = bpy.context.view_layer.objects.active
            print(f"ATTACHED {len(parts)} bone groups: {', '.join(by_bone)}")
    attr = mesh.data.color_attributes.get(K.COL)
    if attr is not None:
        mesh.data.color_attributes.active_color = attr
        mesh.data.color_attributes.render_color_index = list(mesh.data.color_attributes).index(attr)
    # drop unused material slots
    used = {p.material_index for p in mesh.data.polygons}
    for i in reversed(range(len(mesh.material_slots))):
        if i not in used:
            mesh.active_material_index = i
            select_only([mesh])
            bpy.ops.object.material_slot_remove()

    if args.pose_preview:
        RJ.render_pose(rig, mesh, args.pose_preview)
    mesh.name = args.name
    rig.name = f"{args.name}_rig"
    select_only([mesh, rig], active=rig)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=args.out, export_format='GLB', use_selection=True, export_yup=True,
                              export_apply=False, export_skins=True, export_def_bones=True, export_animations=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    print(f"WROTE {args.out} ({os.path.getsize(args.out) / 1024:.0f} KB, {len(rig.data.bones)} bones)")


main()
