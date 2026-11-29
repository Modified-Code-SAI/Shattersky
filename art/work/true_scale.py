"""One-off patch: true proportions. Buildings were modelled with doors about one tile tall, so a person is about
0.85 tile tall. Characters are shown at half their old size, and walls come to just above head height."""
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


patch("sky_buildings.py", [
    ("WALL_COURSES = (0.60, 0.56, 0.54, 0.52)   # stone course heights: the wall top is about 2.2 m, above every troop",
     "# Scale rule: doors are about one tile tall, so a person stands about 0.85 tile. Walls rise to about 1.3 tiles,\n"
     "# just above head height for every troop except the giants.\n"
     "WALL_COURSES = (0.34, 0.32, 0.31, 0.30)"),
    ("    for sx, sz in ((0.72, 0.60), (0.66, 0.56), (0.64, 0.54), (0.62, 0.52), (0.62, 0.44)):",
     "    for sx, sz in ((0.70, 0.36), (0.64, 0.33), (0.62, 0.32), (0.60, 0.31), (0.60, 0.28)):"),
    ("        m = stone_block(min(0.36, length * 0.8), 0.50, 0.34, rnd, \"stone\", \"stone_hi\", seg=2, bevel=0.2)",
     "        m = stone_block(min(0.36, length * 0.8), 0.50, 0.22, rnd, \"stone\", \"stone_hi\", seg=2, bevel=0.2)"),
    ("        for w, h in ((0.26, 0.62), (0.24, 0.58), (0.24, 0.56), (0.23, 0.54), (0.23, 0.50)):",
     "        for w, h in ((0.22, 0.38), (0.21, 0.35), (0.21, 0.34), (0.20, 0.33), (0.20, 0.31)):"),
    ("T(sx * 0.375, 0, z) @ R('Z', rnd.uniform(-3, 3)), smooth=32)", "T(sx * 0.39, 0, z) @ R('Z', rnd.uniform(-3, 3)), smooth=32)"),
    ("    a.add(banner(0.44, 0.70, wave=0.03, split=True, nx=3, ny=5, seed=2), \"team\", \"root\", T(0, -0.30, top + 0.04), smooth=60)\n"
     "    a.add(banner(0.44, 0.70, wave=0.03, split=True, nx=3, ny=5, seed=5), \"team\", \"root\", R('Z', 180) @ T(0, -0.30, top + 0.04), smooth=60)",
     "    a.add(banner(0.40, 0.42, wave=0.03, split=True, nx=3, ny=4, seed=2), \"team\", \"root\", T(0, -0.30, top + 0.04), smooth=60)\n"
     "    a.add(banner(0.40, 0.42, wave=0.03, split=True, nx=3, ny=4, seed=5), \"team\", \"root\", R('Z', 180) @ T(0, -0.30, top + 0.04), smooth=60)"),
])
patch("compose_corner.py", [
    ("            holder.location = (x, y, 0)\n            holder.rotation_euler = (0, 0, math.radians(yaw))",
     "            holder.location = (x, y, 0)\n            holder.rotation_euler = (0, 0, math.radians(yaw))\n"
     "            holder.scale = (UNIT_SCALE, UNIT_SCALE, UNIT_SCALE)"),
    ("SHOTS = {\n", "# Units are stored at their old size (a 1.7 m scout). Shown at half size they stand about 0.85 tile, which is\n"
                  "# in proportion with doors one tile tall. Set by --unit-scale.\nUNIT_SCALE = 1.0\n\nSHOTS = {\n"
                  "    \"bclose\": ((-9.2, -6.6, 2.9), (-1.6, 0.5, 0.75), 36.0),\n"),
    ("    ap.add_argument(\"--tag\", default=\"\")", "    ap.add_argument(\"--tag\", default=\"\")\n    ap.add_argument(\"--unit-scale\", type=float, default=1.0)"),
    ("    K.reset()\n", "    K.reset()\n    global UNIT_SCALE\n    UNIT_SCALE = args.unit_scale\n"),
])
print("true scale applied")
