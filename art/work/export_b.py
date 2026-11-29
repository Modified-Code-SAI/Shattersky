"""One-off patch: export options for style B. unit_animate.py --scale, build.py --style b, make_web.sh unit folder."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def patch(name, pairs):
    p = os.path.join(D, name)
    s = open(p, encoding="utf-8").read()
    for a, b in pairs:
        if a not in s:
            raise SystemExit(f"{name}: anchor not found: {a[:70]}")
        s = s.replace(a, b, 1)
    open(p, "w", encoding="utf-8", newline="\n").write(s)


patch("unit_animate.py", [
    ("    ap.add_argument(\"--out\", required=True)\n    args = ap.parse_args(argv)\n    unit = args.name",
     "    ap.add_argument(\"--out\", required=True)\n"
     "    ap.add_argument(\"--scale\", type=float, default=1.0, help=\"size of the exported unit against its authoring size\")\n"
     "    args = ap.parse_args(argv)\n    unit = args.name"),
    ("    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)\n    bpy.ops.export_scene.gltf(filepath=args.out, export_format='GLB', use_selection=True, export_yup=True,\n                              export_skins=True, export_def_bones=False, export_animations=True,",
     "    # Scale rule: a doorway is one tile tall and a person about 0.85 tile. Units are authored twice that size,\n"
     "    # so the game files carry the scale on the armature root.\n"
     "    rig.scale = (rig.scale[0] * args.scale, rig.scale[1] * args.scale, rig.scale[2] * args.scale)\n"
     "    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)\n    bpy.ops.export_scene.gltf(filepath=args.out, export_format='GLB', use_selection=True, export_yup=True,\n                              export_skins=True, export_def_bones=False, export_animations=True,"),
])
patch("build.py", [
    ("import sky_buildings as B  # noqa: E402", "import sky_buildings as B  # noqa: E402\nimport sky_parts as SP  # noqa: E402"),
    ("    ap.add_argument(\"--team\", default=\"poppy\")", "    ap.add_argument(\"--team\", default=\"poppy\")\n    ap.add_argument(\"--style\", default=\"b\", choices=(\"storybook\", \"b\"))"),
    ("    K.reset()\n", "    K.reset()\n    if args.style == \"b\":   # style B: small clay roof tiles that do not carry the team colour\n        SP.ROOF_DETAIL = 1.7\n        SP.ROOF_ROLE = \"roof\"\n"),
])
patch("make_web.sh", [
    ("  f=\"$ART/work/anim/$n.glb\"", "  f=\"${SKY_UNIT_DIR:-$ART/work/anim}/$n.glb\""),
])
print("export options added")
