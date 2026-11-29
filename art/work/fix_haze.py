"""One-off patch: use a finite box of thin air instead of a world volume (a world volume blocks the sun and sky in EEVEE)."""
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "sky_kit.py")
s = open(p, encoding="utf-8").read()
old = ("    if haze > 0:  # thin air that catches the light: real shafts and distance haze\n"
       "        vol = N(\"ShaderNodeVolumeScatter\")\n"
       "        vol.inputs[\"Density\"].default_value = haze\n"
       "        vol.inputs[\"Anisotropy\"].default_value = 0.55\n"
       "        L(vol.outputs[0], out.inputs[\"Volume\"])\n")
new = ("    if haze > 0:\n"
       "        # Thin air that catches the light: real shafts and distance haze. It is a finite box, because a\n"
       "        # world volume blocks the sun and the sky in EEVEE.\n"
       "        vm = bpy.data.materials.new(\"sky_air\")\n"
       "        if vm.node_tree is None:\n"
       "            vm.use_nodes = True\n"
       "        vm.node_tree.nodes.clear()\n"
       "        vo = vm.node_tree.nodes.new(\"ShaderNodeOutputMaterial\")\n"
       "        vs = vm.node_tree.nodes.new(\"ShaderNodeVolumeScatter\")\n"
       "        vs.inputs[\"Density\"].default_value = haze\n"
       "        vs.inputs[\"Anisotropy\"].default_value = 0.55\n"
       "        vm.node_tree.links.new(vs.outputs[0], vo.inputs[\"Volume\"])\n"
       "        me = bpy.data.meshes.new(\"sky_air\")\n"
       "        bmv = bmesh.new()\n"
       "        bmesh.ops.create_cube(bmv, size=1.0)\n"
       "        bmv.to_mesh(me)\n"
       "        bmv.free()\n"
       "        me.materials.append(vm)\n"
       "        air = bpy.data.objects.new(\"sky_air\", me)\n"
       "        air.scale = (420.0, 420.0, 150.0)\n"
       "        air.location = (0.0, 0.0, 20.0)\n"
       "        air.visible_shadow = False\n"
       "        sc.collection.objects.link(air)\n")
if old not in s:
    raise SystemExit("haze block not found")
open(p, "w", encoding="utf-8", newline="\n").write(s.replace(old, new))
print("haze fixed")
