"""One-off patch: the first two traps. Both are one tile and lie flat on the ground, so attackers can overlook them.
Snapmine: a buried bronze clam of teeth around an Aether core. Launch Plate: a sprung plate with chevrons that show
which way it throws (toward the front)."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")

NEW = '''# ----------------------------------------------------------------------------- traps (1 x 1, flat to the ground)
def build_snapmine():
    """A shallow bronze dish sunk in a ring of turned earth, with a ring of teeth around a small Aether core."""
    a = Asset("snapmine", (1, 1), "trap")
    rnd = random.Random(301)
    earth = lathe([(0.0, 0.012), (0.30, 0.02), (0.44, 0.0)], sides=14, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.16, 4.0, 3, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    dish = lathe([(0.0, 0.035), (0.20, 0.03), (0.30, 0.06), (0.33, 0.045), (0.34, 0.015)], sides=14, cap_top=False, cap_bottom=False, color=P["bronze"])
    grad_z(dish, P["bronze_lo"], P["bronze_hi"])
    a.add(dish, "metal", smooth=45)
    for i in range(10):   # teeth, folded almost flat
        ang = 36 * i + rnd.uniform(-4, 4)
        tooth = lathe([(0.035, 0.0), (0.03, 0.03), (0.0, 0.10)], sides=4, color=P["bronze_hi"])
        a.add(tooth, "metal", "root", R('Z', ang) @ T(0.27, 0, 0.055) @ R('Y', -62), smooth=None)
    core = lathe([(0.0, 0.03), (0.07, 0.025), (0.10, 0.0)], sides=10, cap_bottom=False)
    grad_z(core, P["aether_dk"], P["aether_core"])
    a.add(core, "glow", "root", T(0, 0, 0.035), smooth=50)
    for i in range(3):   # a few pebbles on the rim
        ang = rnd.uniform(0, 6.283)
        pb = rock(rnd.uniform(0.03, 0.05), seed=310 + i, squash=(1, 1, 0.6))
        grad_z(pb, P["stone_lo"], P["stone_hi"])
        a.add(pb, "base", "root", T(math.cos(ang) * 0.40, math.sin(ang) * 0.40, 0.01), smooth=None)
    return a.finish(ao_strength=0.5)


def build_launch_plate():
    """A sprung timber plate in a stone frame. Two glowing chevrons point to the front, the way it throws."""
    a = Asset("launch_plate", (1, 1), "trap")
    stone_rect(a, 0.94, 0.94, 0.07, 0.14, seed=321, block=0.30)
    plate = box(0.68, 0.68, 0.035, bevel=0.012, seg=1, z0=0.045)
    for v in plate.verts:   # the front edge sits a little proud: it is the lip that flicks up
        if v.co.y < -0.2:
            v.co.z += 0.02
    grad_z(plate, P["timber_lo"], P["timber_hi"])
    mottle(plate, 0.10, 6.0, 5)
    a.add(plate, "base", smooth=30)
    for x in (-0.24, 0.24):   # bronze straps along the plate
        strap = box(0.07, 0.70, 0.012, bevel=0.004, seg=1, z0=0.082, color=P["bronze"])
        a.add(strap, "metal", "root", T(x, 0, 0), smooth=30)
    for k, y in enumerate((-0.12, 0.10)):   # chevrons pointing to the front (toward -Y here, +Z in the game)
        for sx in (-1, 1):
            bar = box(0.20, 0.045, 0.012, bevel=0, seg=1, z0=0.084)
            tint(bar, P["aether"] if k == 0 else P["aether_dk"])
            a.add(bar, "glow", "root", T(sx * 0.065, y, 0) @ R('Z', sx * 38), smooth=None)
    for sx in (-1, 1):   # hinge pins at the back
        a.add(lathe([(0.03, -0.05), (0.035, 0.0), (0.03, 0.05)], sides=8, color=P["bronze_hi"]), "metal", "root", T(sx * 0.26, 0.36, 0.085) @ R('Y', 90), smooth=45)
    return a.finish(ao_strength=0.5)


BUILDERS = {
'''


def patch(name, pairs):
    p = os.path.join(D, name)
    s = open(p, encoding="utf-8").read()
    for a, b in pairs:
        if a not in s:
            raise SystemExit(f"{name}: anchor not found: {a[:70]}")
        s = s.replace(a, b, 1)
    open(p, "w", encoding="utf-8", newline="\n").write(s)


patch("sky_buildings.py", [
    ("BUILDERS = {\n", NEW),
    ("    \"wisp_lodge\": build_wisp_lodge,\n}", "    \"wisp_lodge\": build_wisp_lodge,\n    \"snapmine\": build_snapmine,\n    \"launch_plate\": build_launch_plate,\n}"),
])
print("traps added")
