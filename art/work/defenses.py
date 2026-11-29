"""One-off patch: the three missing defenses. Cometcaster (3 x 3, lobs boulders), Stormpiercer (2 x 2, heavy bolts at
flyers) and Prism Tower (2 x 2, a beam that splits). Each has a head that turns (node "head"), built like the Bolt
Turret's, and stays inside its footprint whichever way the head points."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")

NEW = '''# ----------------------------------------------------------------------------- Cometcaster (3 x 3): lobs boulders
def build_cometcaster():
    """A squat stone emplacement carrying a fat bronze mortar on a turning timber cradle, with a glowing boulder
    in its mouth and more stacked beside it. The mortar points steeply up: it cannot hit what stands next to it."""
    a = Asset("cometcaster", (3, 3), "defense")
    rnd = random.Random(401)
    stone_ring(a, 1.36, 16, 0.42, 0.40, seed=401)
    stone_ring(a, 1.20, 15, 0.36, 0.32, z=0.38, seed=402, phase=12)
    top = lathe([(0.0, 0.72), (0.6, 0.72), (1.02, 0.70)], sides=22, cap_top=False, cap_bottom=False)
    densify(top, 0.3)
    tint(top, P["stone_hi"])
    mottle(top, 0.09, 1.8, 6, hue=P["stone_cool"])
    a.add(top, "base", smooth=60)
    a.add(torus(0.92, 0.035, n=24, m=5, color=P["bronze"], squash=0.6), "metal", "root", T(0, 0, 0.73), smooth=60)
    for ang in (45, 135, 225, 315):   # shields on the base
        add_shield(a, R('Z', ang) @ T(0, -1.22, 0.42) @ R('X', 6), r=0.20)
    # ammunition: raw boulders stacked on the back of the base, one already glowing
    for k, (x, y, z, r) in enumerate(((-0.72, 0.62, 0.72, 0.22), (-0.42, 0.84, 0.72, 0.20), (-0.60, 0.74, 1.02, 0.18))):
        rk = rock(r, seed=410 + k, squash=(1, 1, 0.9), rough=0.24, sub=2)
        grad_z(rk, P["skystone_lo"], P["skystone_hi"])
        a.add(rk, "base", "root", T(x, y, z + r * 0.6), smooth=None)
    # ---- the turning head: cradle, mortar and the loaded boulder
    zt = 0.76
    a.node("head", (0, 0, zt))
    tt = lathe([(0.66, zt), (0.68, zt + 0.06), (0.58, zt + 0.14), (0.0, zt + 0.14)], sides=20, color=P["timber"])
    a.add(_timber(tt), "base", "head", smooth=40)
    for sx in (-1, 1):   # cradle cheeks
        ch = _timber(box(0.14, 0.92, 0.66, bevel=0.03, seg=1, taper=1.0, taper_y=0.62))
        a.add(ch, "base", "head", T(sx * 0.40, 0.0, zt + 0.12), smooth=30)
        a.add(torus(0.13, 0.03, n=12, m=5, color=P["bronze"]), "metal", "head", T(sx * 0.48, 0.0, zt + 0.52) @ R('Y', 90), smooth=60)
    tilt = 58   # degrees above the horizon
    Mb = T(0, 0, zt + 0.52) @ R('X', -(90 - tilt))   # barrel axis is local +Z, leaning toward the front (-Y)
    barrel = lathe([(0.24, -0.34), (0.33, -0.26), (0.34, 0.10), (0.29, 0.62), (0.34, 0.70), (0.36, 0.78), (0.30, 0.80)], sides=16,
                   cap_top=False, cap_bottom=True, color=P["bronze"])
    grad_z(barrel, P["bronze_lo"], P["bronze_hi"])
    a.add(barrel, "metal", "head", Mb, smooth=45)
    for z in (0.02, 0.44):
        a.add(torus(0.335, 0.03, n=16, m=5, color=P["iron"]), "metal", "head", Mb @ T(0, 0, z), smooth=60)
    comet = rock(0.25, seed=420, squash=(1, 1, 1), rough=0.20, sub=2)
    grad_z(comet, P["aether_dk"], P["aether_core"])
    a.add(comet, "glow", "head", Mb @ T(0, 0, 0.80), smooth=None)
    a.add(_timber(beam((0, 0.44, zt + 0.14), (0, 0.30, zt + 0.58), 0.08, 0.08, 0.015)), "base", "head", smooth=30)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Stormpiercer (2 x 2): bolts at flyers
def build_stormpiercer():
    """A tall harpoon thrower aimed at the sky: a stone drum, a turning cradle, two swept bronze limbs like wings
    and one long glowing bolt, under a lightning rod."""
    a = Asset("stormpiercer", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.36, 0.34, seed=431)
    prof = _resample([(0.68, 0.0), (0.72, 0.30), (0.64, 1.00), (0.58, 1.50), (0.64, 1.62)], 10)
    drum = lathe(prof, sides=20, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    mottle(drum, 0.07, 2.4, 33, hue=P["stone"])
    wobble(drum, 0.012, 1.3, 7)
    a.add(drum, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.42, 1.36, 10, seed=35)
    for z in (0.92, 1.50):
        rr = _radius_at(prof, z)
        a.add(_timber(lathe([(rr, z), (rr + 0.045, z + 0.02), (rr + 0.045, z + 0.11), (rr, z + 0.13)], sides=20, cap_top=False, cap_bottom=False)), "base", smooth=40)
    window(a, T(0, -0.685, 0.56) @ R('X', 3), w=0.18, h=0.28)
    for ang in (120, 240):
        add_shield(a, R('Z', ang) @ T(0, -0.70, 0.72) @ R('X', 4), r=0.19)
    # ---- the turning head
    zt = 1.64
    a.node("head", (0, 0, zt))
    tt = lathe([(0.40, zt), (0.42, zt + 0.05), (0.32, zt + 0.12), (0.0, zt + 0.12)], sides=16, color=P["bronze"])
    grad_z(tt, P["bronze_lo"], P["bronze_hi"])
    a.add(tt, "metal", "head", smooth=40)
    for sx in (-1, 1):
        ch = _timber(box(0.09, 0.44, 0.52, bevel=0.03, seg=1, taper=1.0, taper_y=0.6))
        a.add(ch, "base", "head", T(sx * 0.22, 0.0, zt + 0.10), smooth=30)
    tilt = 66
    Ms = T(0, 0, zt + 0.46) @ R('X', -(90 - tilt))   # the stock runs along local +Z, leaning toward the front
    stock = _timber(beam((0, 0, -0.50), (0, 0, 1.20), 0.14, 0.12, 0.03))
    a.add(stock, "base", "head", Ms, smooth=30)
    for sx in (-1, 1):   # swept limbs, in the plane across the stock
        limb = sweep(_bezier((0, 0.0, 0.86), (sx * 0.52, 0.0, 1.00), (sx * 0.74, 0.0, 0.42), 9), sec_rect(0.07, 0.11, 0.02),
                     scale=lambda t: 1.0 - 0.5 * t, up=(0, 1, 0), color=P["bronze"])
        grad_z(limb, P["bronze_lo"], P["bronze_hi"])
        a.add(limb, "metal", "head", Ms, smooth=40)
        a.add(beam((sx * 0.74, 0.0, 0.42), (0, 0.0, 0.06), 0.02, 0.02, 0.0, color=P["rope"]), "base", "head", Ms, smooth=None)
    bolt = crystal(0.06, 1.50, sides=5, tip=0.22, base_tip=0.06, seed=9, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(bolt, "glow", "head", Ms @ T(0, -0.10, 0.02), smooth=None)
    a.add(torus(0.10, 0.02, n=12, m=5, color=P["bronze_hi"]), "metal", "head", Ms @ T(0, -0.10, 1.16), smooth=60)
    # lightning rod behind the cradle
    a.add(beam((0, 0.26, zt + 0.12), (0, 0.30, zt + 1.56), 0.04, 0.04, 0.008, color=P["bronze"]), "metal", "head", smooth=30)
    for z, rr in ((zt + 1.20, 0.10), (zt + 1.40, 0.07)):
        a.add(torus(rr, 0.016, n=12, m=4, color=P["bronze_hi"]), "metal", "head", T(0, 0.29, z), smooth=60)
    a.add(icosphere(0.055, 2, color=P["aether"]), "glow", "head", T(0, 0.30, zt + 1.60), smooth=60)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Prism Tower (2 x 2): a beam that splits
def build_prism_tower():
    """A stone tower whose three bronze prongs hold a big faceted prism. The prism and its lens ring turn to aim
    (node "head"); the beam leaves through the ring on the front."""
    a = Asset("prism_tower", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.38, 0.34, seed=451)
    stone_ring(a, 0.80, 9, 0.30, 0.28, z=0.34, seed=452, phase=20)
    prof = _resample([(0.60, 0.50), (0.56, 1.20), (0.46, 1.90), (0.52, 2.06)], 10)
    shaft = lathe(prof, sides=6, cap_top=True, cap_bottom=False)   # six sided, like the prism it carries
    grad_z(shaft, P["stone_lo"], P["stone_hi"])
    mottle(shaft, 0.10, 2.0, 43, hue=P["stone_cool"])
    a.add(shaft, "base", smooth=30)
    for z in (1.16, 1.86):
        rr = _radius_at(prof, z) + 0.01
        band = lathe([(rr, z), (rr + 0.04, z + 0.02), (rr + 0.04, z + 0.10), (rr, z + 0.12)], sides=6, cap_top=False, cap_bottom=False, color=P["bronze"])
        grad_z(band, P["bronze_lo"], P["bronze_hi"])
        a.add(band, "metal", smooth=30)
    for i in range(3):   # glowing slits up the shaft
        slit = box(0.07, 0.03, 0.42, bevel=0.01, seg=1, color=P["aether"])
        a.add(slit, "glow", "root", R('Z', 120 * i) @ T(0, -0.50, 1.32), smooth=None)
    zt = 2.08
    for i in range(3):   # the prongs
        Mz = R('Z', 120 * i + 60)
        prong = sweep(_bezier((0.40, 0, zt - 0.06), (0.86, 0, zt + 0.46), (0.52, 0, zt + 1.02), 9), sec_rect(0.10, 0.10, 0.02),
                      scale=lambda t: 1.0 - 0.55 * t, up=(0, 1, 0), color=P["bronze"])
        grad_z(prong, P["bronze_lo"], P["bronze_hi"])
        a.add(prong, "metal", "root", Mz, smooth=42)
    # ---- the turning head: prism and lens ring
    zc = zt + 0.56
    a.node("head", (0, 0, zc))
    prism = crystal(0.30, 1.00, sides=6, tip=0.34, base_tip=0.34, seed=12, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    mottle(prism, 0.18, 1.6, 4, hue=P["shard_pink"])
    a.add(prism, "crystal", "head", T(0, 0, zc - 0.50), smooth=None)
    ring = torus(0.20, 0.03, n=16, m=5, color=P["bronze_hi"])
    a.add(ring, "metal", "head", T(0, -0.40, zc) @ R('X', 90), smooth=60)
    a.add(lathe([(0.0, 0.02), (0.15, 0.02), (0.17, 0.0)], sides=12, color=P["aether_core"]), "glow", "head", T(0, -0.41, zc) @ R('X', 90), smooth=50)
    a.add(beam((0, -0.26, zc), (0, -0.40, zc), 0.04, 0.04, 0.008, color=P["bronze"]), "metal", "head", smooth=30)
    for i in range(3):
        mote = crystal(0.045, 0.20, sides=5, seed=30 + i, color_lo=P["aether"], color_hi=P["aether_core"])
        a.add(mote, "glow", "head", R('Z', 120 * i) @ T(0.44, 0, zc + 0.10 * i - 0.10) @ R('Y', 16), smooth=None)
    door(a, T(0, -0.80, 0.0), w=0.34, h=0.62, bands=1)
    _dress(a)
    return a.finish()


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
    ("    \"phantom_cage\": build_phantom_cage,\n}",
     "    \"phantom_cage\": build_phantom_cage,\n    \"cometcaster\": build_cometcaster,\n    \"stormpiercer\": build_stormpiercer,\n"
     "    \"prism_tower\": build_prism_tower,\n}"),
])
print("defenses added")
