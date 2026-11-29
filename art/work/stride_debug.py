import sys
import bpy
path = sys.argv[sys.argv.index("--") + 1]
bones = sys.argv[sys.argv.index("--") + 2].split(",")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
act = next(a for a in bpy.data.actions if a.name.split(".")[0] == "walk")
ad = rig.animation_data or rig.animation_data_create()
for tr in ad.nla_tracks:
    tr.mute = True
ad.action = act
if getattr(act, "slots", None) and getattr(ad, "action_slot", None) is None:
    ad.action_slot = act.slots[0]
f0, f1 = (int(round(v)) for v in act.frame_range)
for f in range(f0, f1 + 1):
    bpy.context.scene.frame_set(f)
    bpy.context.view_layer.update()
    row = []
    for b in bones:
        p = rig.matrix_world @ rig.pose.bones[b].tail
        row.append(f"{b} y {p.y:+.3f} z {p.z:.3f}")
    print("DBG", f, " | ".join(row))
