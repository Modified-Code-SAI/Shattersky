"""One-off patch: the four later traps, one tile each and flat to the ground like the first two. Skyburst Mine (against
flyers), Great Charge (a large blast), Whirlwind Snare (a vortex) and Phantom Cage (spectral defenders)."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")

NEW = '''def build_skyburst_mine():
    """Against flyers: a bronze star of four folded petals round a lens that looks straight up."""
    a = Asset("skyburst_mine", (1, 1), "trap")
    earth = lathe([(0.0, 0.012), (0.30, 0.02), (0.44, 0.0)], sides=14, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.16, 4.0, 7, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    for i in range(4):   # petals: long flat triangles pointing outward
        petal = loft([[Vector((0.10, -0.11, 0.03)), Vector((0.10, 0.11, 0.03)), Vector((0.10, 0.0, 0.07))],
                      [Vector((0.40, -0.012, 0.02)), Vector((0.40, 0.012, 0.02)), Vector((0.40, 0.0, 0.035))]], color=P["bronze"])
        grad_z(petal, P["bronze_lo"], P["bronze_hi"])
        a.add(petal, "metal", "root", R('Z', 90 * i + 45), smooth=None)
    hub = lathe([(0.17, 0.02), (0.16, 0.07), (0.11, 0.09)], sides=12, cap_top=False, cap_bottom=False, color=P["bronze"])
    grad_z(hub, P["bronze_lo"], P["bronze_hi"])
    a.add(hub, "metal", smooth=45)
    lens = lathe([(0.0, 0.11), (0.07, 0.10), (0.11, 0.085)], sides=12, cap_bottom=False)
    grad_z(lens, P["aether"], P["aether_core"])
    a.add(lens, "glow", smooth=60)
    return a.finish(ao_strength=0.5)


def build_great_charge():
    """A large blast: the iron-bound lid of a buried powder cask, with a bronze fuse cap and four glowing vents."""
    a = Asset("great_charge", (1, 1), "trap")
    earth = lathe([(0.0, 0.012), (0.36, 0.025), (0.47, 0.0)], sides=16, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.16, 4.0, 11, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    lid = lathe([(0.0, 0.10), (0.30, 0.10), (0.36, 0.08), (0.37, 0.02)], sides=16, cap_bottom=False)
    grad_z(lid, P["timber_lo"], P["timber_hi"])
    mottle(lid, 0.12, 7.0, 4)
    a.add(lid, "base", smooth=40)
    for rr, z in ((0.365, 0.05), (0.20, 0.102)):
        band = torus(rr, 0.016, n=18, m=4, color=P["iron"], squash=0.6)
        a.add(band, "metal", "root", T(0, 0, z), smooth=60)
    capb = lathe([(0.07, 0.10), (0.08, 0.125), (0.04, 0.14), (0.0, 0.145)], sides=10, color=P["bronze"])
    grad_z(capb, P["bronze_lo"], P["bronze_hi"])
    a.add(capb, "metal", smooth=45)
    for i in range(4):   # vents glowing through the lid
        vent = box(0.11, 0.03, 0.01, bevel=0, seg=1, z0=0.101, color=P["aether"])
        a.add(vent, "glow", "root", R('Z', 90 * i + 45) @ T(0.27, 0, 0), smooth=None)
    return a.finish(ao_strength=0.5)


def build_whirlwind_snare():
    """A vortex: a bronze spiral laid flat in the turf, winding in to a small crystal that pulls the air."""
    a = Asset("whirlwind_snare", (1, 1), "trap")
    earth = lathe([(0.0, 0.012), (0.34, 0.02), (0.46, 0.0)], sides=16, cap_top=False, cap_bottom=False)
    tint(earth, P["soil"])
    mottle(earth, 0.14, 4.0, 13, hue=P["soil_dk"])
    a.add(earth, "base", smooth=60)
    for arm in range(3):
        path = []
        for j in range(15):
            t = j / 14
            ang = math.radians(120 * arm + 300 * t)
            rr = 0.40 - 0.31 * t
            path.append(Vector((math.cos(ang) * rr, math.sin(ang) * rr, 0.03 + 0.03 * t)))
        coil = sweep(path, sec_circle(1.0, 5), scale=lambda t: 0.026 - 0.012 * t, cap=True, color=P["bronze"])
        grad_z(coil, P["bronze_lo"], P["bronze_hi"])
        a.add(coil, "metal", smooth=60)
        a.add(icosphere(0.032, 1, color=P["aether"]), "glow", "root", T(path[0].x, path[0].y, 0.045), smooth=60)
    eye = crystal(0.055, 0.12, sides=6, tip=0.45, base_tip=0.30, seed=5, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(eye, "glow", "root", T(0, 0, 0.02), smooth=None)
    return a.finish(ao_strength=0.5)


def build_phantom_cage():
    """Spectral defenders: a stone-framed pit under an iron grate, with a cold light rising through the bars."""
    a = Asset("phantom_cage", (1, 1), "trap")
    stone_rect(a, 0.94, 0.94, 0.08, 0.16, seed=341, block=0.31)
    pit = box(0.62, 0.62, 0.012, bevel=0, seg=1, z0=0.02)
    pl = lay(pit)
    for v in pit.verts:
        k = min(1.0, math.hypot(v.co.x, v.co.y) / 0.42)
        c = mix(P["shard_hi"], P["aether_dk"], k)
        v[pl] = (c[0], c[1], c[2], 1.0)
    a.add(pit, "glow", smooth=None)
    for i in range(5):   # the grate: five bars one way, two the other
        x = -0.24 + 0.12 * i
        a.add(box(0.035, 0.66, 0.03, bevel=0.008, seg=1, z0=0.06, color=P["iron"]), "metal", "root", T(x, 0, 0), smooth=30)
    for y in (-0.16, 0.16):
        a.add(box(0.66, 0.045, 0.025, bevel=0.008, seg=1, z0=0.075, color=P["iron_lo"]), "metal", "root", T(0, y, 0), smooth=30)
    a.add(torus(0.07, 0.016, n=10, m=4, color=P["bronze"]), "metal", "root", T(0, -0.33, 0.105) @ R('X', 20), smooth=60)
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
    ("    \"launch_plate\": build_launch_plate,\n}",
     "    \"launch_plate\": build_launch_plate,\n    \"skyburst_mine\": build_skyburst_mine,\n    \"great_charge\": build_great_charge,\n"
     "    \"whirlwind_snare\": build_whirlwind_snare,\n    \"phantom_cage\": build_phantom_cage,\n}"),
])
print("later traps added")
