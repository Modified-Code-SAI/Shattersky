"""Measure how much ground one cycle of a unit's walk covers, so the game can pace the clip by the unit's real
speed and the feet do not slide.

  blender -b --factory-startup -P stride_measure.py -- [--clip walk] unit.glb [unit.glb ...]

The clips play in place, so a planted foot moves backward against the body at the speed the ground would pass.
The script follows the sole of each foot on the skinned mesh itself (the lowest vertices that belong to the
foot's bones), not a bone: an imported bone's tip is the importer's guess, and an ankle swings through less
than the sole does. For each foot it takes the part of the cycle in which the sole moves backward, which is
when it is planted, and divides the distance it covers by the time that takes. That speed times the length of
the cycle is the stride: the ground one cycle covers.
"""
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:]
clip = "walk"
if argv and argv[0] == "--clip":
    clip = argv[1]
    argv = argv[2:]
# the bones that carry each foot: the last bones of a leg (a front leg of a four-legged body is an "arm")
BIPED = {"L": ("foot.L", "toe.L"), "R": ("foot.R", "toe.R")}
QUAD = {"hind L": ("foot.L",), "hind R": ("foot.R",), "front L": ("hand.L",), "front R": ("hand.R",)}


def sole_vertices(ob, bones):
    """Indices of the lowest vertices that the given bones hold more than half of."""
    idx = {ob.vertex_groups[b].index for b in bones if b in ob.vertex_groups}
    picked = []
    for v in ob.data.vertices:
        w = sum(g.weight for g in v.groups if g.group in idx)
        if w > 0.5:
            picked.append((v.co.z, v.index))
    if not picked:
        return []
    picked.sort()
    lo, hi = picked[0][0], picked[-1][0]
    cut = lo + 0.20 * (hi - lo)
    return [i for z, i in picked if z <= cut]


for path in argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    name = path.replace(chr(92), "/").split("/")[-1][:-4]
    rig = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    act = next((a for a in bpy.data.actions if a.name.split(".")[0] == clip), None)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() == rig]
    if rig is None or act is None or not meshes:
        print(f"STRIDE {name}: no clip {clip}")
        continue
    ob = max(meshes, key=lambda o: len(o.data.vertices))
    ad = rig.animation_data or rig.animation_data_create()
    for tr in ad.nla_tracks:
        tr.mute = True
    ad.action = act
    if getattr(act, "slots", None) and getattr(ad, "action_slot", None) is None:
        ad.action_slot = act.slots[0]
    f0, f1 = (int(round(v)) for v in act.frame_range)
    fps = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
    cycle = (f1 - f0) / fps
    table = QUAD if name in ("tuskram", "siegetortoise") else BIPED
    feet = {k: sole_vertices(ob, b) for k, b in table.items()}
    feet = {k: v for k, v in feet.items() if v}
    track = {k: [] for k in feet}
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        for k, idx in feet.items():
            y = sum((ev.matrix_world @ me.vertices[i].co).y for i in idx) / len(idx)
            track[k].append(y)
        ev.to_mesh_clear()
    speeds, notes = [], []
    for k, ys in track.items():
        back = [(ys[i + 1] - ys[i]) for i in range(len(ys) - 1) if ys[i + 1] > ys[i]]   # the body faces -Y
        if not back:
            continue
        v = sum(back) / (len(back) / fps)
        speeds.append(v)
        notes.append(f"{k} {sum(back):.2f} in {len(back) / (f1 - f0) * 100:.0f}%")
    if not speeds:
        print(f"STRIDE {name}: feet not found")
        continue
    v = sum(speeds) / len(speeds)
    print(f"STRIDE {name}: cycle {cycle * 1000:.0f} ms, ground passes at {v:.2f} tiles a second, stride {v * cycle:.2f} tiles "
          f"({'; '.join(notes)})")
