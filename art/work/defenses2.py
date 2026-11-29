"""One-off: add the seven later defenses to sky_buildings.py (Ambush Coil, Gale Horn, Aether Repeater, Repulsor
Pylon, Sunlance, Shard Scatterer, Star Orrery), and teach the kit to write a moving part's extra data (travel,
spin axis, speed) and a model's named points (muzzle, mouth, lens) into the file for the manifest."""
import io
import os

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

# ---------------------------------------------------------------------------------------------- the kit
p = os.path.join(ART, "scripts", "sky_kit.py")
s = io.open(p, encoding="utf-8").read()
if "def extra(self, node" not in s:
    a = '''        self.meta = {}

    def node(self, name, pivot=(0, 0, 0)):
'''
    b = '''        self.meta = {}
        self.extras = {}      # node name -> {custom property: value}, written on that node's object

    def extra(self, node, **values):
        """Data the game needs about a moving part next to its pivot: how far it travels (sky_travel, tiles), the
        axis it spins about (sky_axis, Blender axes) and how fast (sky_speed, radians a second). It is written
        into the node's extras, and make_manifest.py passes it on."""
        self.extras.setdefault(node, {}).update(values)

    def point(self, name, xyz):
        """A named place on the model that the game aims from or to (a muzzle, a horn's mouth, a lens), in Blender
        axes. It is written into the root's extras as sky_point_<name>."""
        self.meta["sky_point_" + name] = [round(float(c), 4) for c in xyz]

    def node(self, name, pivot=(0, 0, 0)):
'''
    assert a in s
    s = s.replace(a, b)
    a = '''                ob["sky_pivot"] = [round(pv.x, 4), round(pv.y, 4), round(pv.z, 4)]
'''
    b = '''                ob["sky_pivot"] = [round(pv.x, 4), round(pv.y, 4), round(pv.z, 4)]
                for k, v in self.extras.get(name, {}).items():
                    ob[k] = v
'''
    assert a in s
    s = s.replace(a, b)
    io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
    print("sky_kit.py patched")

# ---------------------------------------------------------------------------------------------- the builders
p = os.path.join(ART, "scripts", "sky_buildings.py")
s = io.open(p, encoding="utf-8").read()
if "def build_ambush_coil" in s:
    print("sky_buildings.py already patched")
    raise SystemExit

NEW = r'''
# ----------------------------------------------------------------------------- the later defenses
import bmesh as _bmesh  # noqa: E402

AMBER = hx("#FFB13B")
AMBER_HI = hx("#FFF2C4")


def _inside(bm):
    """Turn a surface inside out: the dark inside of a horn or a gun's mouth, seen through its open end."""
    _bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def _bronze(bm):
    grad_z(bm, P["bronze_lo"], P["bronze_hi"])
    return bm


def _along(origin, direction):
    """Matrix that stands a part built along +Z at origin, pointing along direction."""
    return T(*origin) @ Vector(direction).normalized().to_track_quat('Z', 'X').to_matrix().to_4x4()


def _dais(a, r_in, r_out, z, seed):
    top = lathe([(0.0, z), (r_in, z), (r_out, z - 0.02)], sides=20, cap_top=False, cap_bottom=False)
    densify(top, 0.3)
    tint(top, P["stone_hi"])
    mottle(top, 0.09, 1.8, seed, hue=P["stone_cool"])
    a.add(top, "base", smooth=60)


# A note on leaning parts. R('X', angle) with a POSITIVE angle tips an upright part toward the front (-Y);
# a negative angle tips it backward. A barrel at `tilt` degrees above the horizon, pointing to the front, is
# T(origin) @ R('X', 90 - tilt): its length runs along local +Z and local +Y is its top side.

# ----------------------------------------------------------------------------- Ambush Coil (2 x 2): hidden, then it rises
COIL_TRAVEL = 2.20   # how far the coil sits below its place in the file while the building hides


def build_ambush_coil():
    """Hidden until raiders come close. What shows then is a ring of flagstones round a bronze lid, 0.15 high at
    most. The lid is the top of a lightning coil (node "coil", motion "rise"): the file holds the coil risen, and
    the game draws it COIL_TRAVEL lower while the building hides, which leaves the lid flush in the ring, 0.07 to
    0.14 above the ground. Lightning starts at the lens in the middle of the lid (point "tip"). No level looks:
    anything standing at the corners would give the hatch away."""
    a = Asset("ambush_coil", (2, 2), "defense")
    stone_ring(a, 0.92, 12, 0.12, 0.26, seed=471)
    pit = lathe([(0.68, 0.0), (0.68, 0.025)], sides=18, cap_top=True, cap_bottom=False, color=mul(P["stone_dk"], 0.30))
    a.add(pit, "stone", smooth=None, grade=False)
    a.node("coil", (0, 0, 0))
    a.extra("coil", sky_travel=COIL_TRAVEL)
    zl = 0.07 + COIL_TRAVEL    # the lid's rim
    lid = lathe([(0.60, zl - 0.07), (0.64, zl - 0.02), (0.56, zl + 0.015), (0.30, zl + 0.05), (0.09, zl + 0.06)], sides=20,
                cap_top=True, cap_bottom=True)
    grad_z(lid, P["bronze_lo"], P["bronze"])
    a.add(lid, "metal", "coil", smooth=50)
    lens = lathe([(0.09, zl + 0.058), (0.07, zl + 0.068), (0.0, zl + 0.072)], sides=12, cap_bottom=False, color=P["aether"])
    a.add(lens, "glow", "coil", smooth=60)
    a.point("tip", (0, 0, zl + 0.072))
    for i in range(6):   # studs round the lid
        a.add(icosphere(0.035, 1, color=P["bronze_hi"]), "metal", "coil", R('Z', 60 * i + 30) @ T(0.47, 0, zl + 0.02), smooth=60)
    neck = lathe([(0.17, 2.04), (0.20, 2.10), (0.42, zl - 0.07)], sides=14, cap_top=False, cap_bottom=False)
    a.add(_bronze(neck), "metal", "coil", smooth=50)
    core = lathe(_resample([(0.20, 0.44), (0.17, 2.05)], 7), sides=12, cap_top=False, cap_bottom=False)
    grad_z(core, P["iron_lo"], P["iron"])
    a.add(core, "metal", "coil", smooth=50)
    turns, n = 7, 70
    path = []
    for i in range(n + 1):   # the winding
        t = i / n
        ang = 2 * math.pi * turns * t
        r = 0.235 - 0.035 * t
        path.append(Vector((r * math.cos(ang), r * math.sin(ang), 0.56 + 1.34 * t)))
    a.add(_bronze(sweep(path, sec_circle(0.04, 5))), "metal", "coil", smooth=60)
    band = lathe([(0.19, 1.93), (0.225, 1.955), (0.225, 2.025), (0.19, 2.05)], sides=12, cap_top=False, cap_bottom=False, color=P["aether"])
    a.add(band, "glow", "coil", smooth=50)
    collar = lathe([(0.36, 0.10), (0.37, 0.20), (0.27, 0.34), (0.25, 0.36), (0.25, 0.50), (0.21, 0.54)], sides=14,
                   cap_top=False, cap_bottom=True)
    a.add(_bronze(collar), "metal", "coil", smooth=45)
    sash = lathe([(0.262, 0.38), (0.28, 0.395), (0.28, 0.47), (0.262, 0.485)], sides=14, cap_top=False, cap_bottom=False,
                 color=P["team_value"])
    a.add(sash, "team", "coil", smooth=50)
    return a.finish()


# ----------------------------------------------------------------------------- Gale Horn (2 x 2): a blast of wind to the front
def build_gale_horn():
    """A great war horn on a timber trestle, fed by a bellows at the back. Its mouth faces the front and it never
    turns: the player aims it by the way the building faces. Point "mouth" is the middle of the bell."""
    a = Asset("gale_horn", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.36, 0.34, seed=481)
    stone_ring(a, 0.78, 9, 0.30, 0.30, z=0.34, seed=482, phase=18)
    _dais(a, 0.40, 0.64, 0.64, 8)
    for ang in (45, 315):
        add_shield(a, R('Z', ang) @ T(0, -0.80, 0.50) @ R('X', 6), r=0.17)
    pts = _bezier((0, 0.88, 1.00), (0, 0.05, 1.50), (0, -0.64, 2.05), 14)

    def rad(t):
        return 0.05 + 0.50 * t ** 2.2

    horn = sweep(pts, sec_circle(1.0, 14), scale=rad, up=(1, 0, 0), cap=False)
    grad_z(horn, mul(P["cloth_lo"], 0.80), P["cloth"])
    mottle(horn, 0.06, 2.0, 5)
    a.add(horn, "stone", smooth=60)
    k0 = 8   # the inside is drawn for the last stretch only: it is all that can be seen through the mouth
    inner = sweep(pts[k0:], sec_circle(1.0, 14), scale=lambda t: rad((k0 + t * (14 - k0)) / 14) - 0.02, up=(1, 0, 0), cap=False)
    grad_z(inner, mul(P["timber_dk"], 0.45), mul(P["cloth_lo"], 0.70))
    a.add(_inside(inner), "stone", smooth=60, grade=False)
    plug = icosphere(rad(k0 / 14) - 0.025, 1, color=mul(P["timber_dk"], 0.40))
    a.add(plug, "stone", "root", T(*pts[k0]), smooth=60, grade=False)
    d = (pts[-1] - pts[-2]).normalized()
    a.add(_bronze(torus(rad(1.0), 0.035, n=20, m=6)), "metal", "root", _along(pts[-1], d), smooth=60)
    a.point("mouth", pts[-1])
    for k in (4, 8, 11):
        dk = (pts[k + 1] - pts[k - 1]).normalized()
        a.add(_bronze(torus(rad(k / 14) + 0.012, 0.022, n=16, m=5)), "metal", "root", _along(pts[k], dk), smooth=60)
    mouthpiece = lathe([(0.03, -0.10), (0.06, -0.06), (0.045, 0.0), (0.055, 0.04)], sides=10)
    a.add(_bronze(mouthpiece), "metal", "root", _along(pts[0], pts[1] - pts[0]), smooth=40)
    # the trestle: two A-frames and the axle the horn rests on
    zx = 1.29
    for sx in (-1, 1):
        for sy in (-1, 1):
            a.add(_timber(beam((sx * 0.46, sy * 0.44, 0.60), (sx * 0.40, sy * 0.04, zx + 0.05), 0.10, 0.10, 0.02)), "base", smooth=30)
        a.add(_timber(beam((sx * 0.45, -0.32, 0.86), (sx * 0.45, 0.32, 0.86), 0.07, 0.07, 0.015)), "base", smooth=30)
        a.add(icosphere(0.06, 1, color=P["bronze_hi"]), "metal", "root", T(sx * 0.47, 0.0, zx), smooth=60)
    a.add(_timber(beam((-0.47, 0.0, zx), (0.47, 0.0, zx), 0.11, 0.11, 0.02)), "base", smooth=30)
    # the bellows that give it breath: two boards with pleated hide between, and a pipe into the mouthpiece
    for z in (0.63, 0.97):
        a.add(_timber(box(0.56, 0.46, 0.05, bevel=0.012, seg=1)), "base", "root", T(0, 0.50, z), smooth=30)
    hide = box(0.48, 0.38, 0.29, bevel=0.03, seg=1)
    grad_z(hide, P["rope"], P["cloth_lo"])
    a.add(hide, "stone", "root", T(0, 0.50, 0.68), smooth=40)
    a.add(beam((0, 0.70, 0.93), (0, 0.94, 0.965), 0.05, 0.05, 0.01, color=P["bronze"]), "metal", smooth=30)
    _pennant(a, T(0, -0.26, 1.52), w=0.46, h=0.60, seed=6)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Aether Repeater (3 x 3): rapid fire
def build_aether_repeater():
    """A rapid-fire gun: three long bronze barrels in a bundle on a turning cradle (node "head"), fed from an
    Aether drum at the breech with a tall glowing hopper above. Point "muzzle" is where the shots leave."""
    a = Asset("aether_repeater", (3, 3), "defense")
    stone_ring(a, 1.36, 16, 0.42, 0.40, seed=491)
    stone_ring(a, 1.18, 15, 0.36, 0.32, z=0.38, seed=492, phase=10)
    prof = _resample([(0.98, 0.70), (0.90, 1.20), (0.86, 1.50), (0.93, 1.62)], 8)
    drum = lathe(prof, sides=22, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    mottle(drum, 0.07, 2.4, 51, hue=P["stone"])
    wobble(drum, 0.012, 1.3, 9)
    a.add(drum, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.82, 1.38, 12, seed=53)
    rr = _radius_at(prof, 1.44)
    a.add(_timber(lathe([(rr, 1.44), (rr + 0.045, 1.46), (rr + 0.045, 1.55), (rr, 1.57)], sides=22, cap_top=False, cap_bottom=False)), "base", smooth=40)
    door(a, T(0, -0.93, 0.70), w=0.36, h=0.62, bands=1)
    for ang in (115, -115):
        window(a, R('Z', ang) @ T(0, -0.90, 1.00) @ R('X', 3), w=0.20, h=0.28)
    for ang in (45, 135, 225, 315):
        add_shield(a, R('Z', ang) @ T(0, -1.22, 0.42) @ R('X', 6), r=0.20)
    # ---- the turning head
    zt = 1.64
    a.node("head", (0, 0, zt))
    tt = lathe([(0.74, zt), (0.76, zt + 0.06), (0.66, zt + 0.14), (0.0, zt + 0.14)], sides=20, color=P["timber"])
    a.add(_timber(tt), "base", "head", smooth=40)
    for sx in (-1, 1):   # cradle cheeks and trunnions
        ch = _timber(box(0.12, 0.84, 0.60, bevel=0.03, seg=1, taper=1.0, taper_y=0.62))
        a.add(ch, "base", "head", T(sx * 0.32, 0.06, zt + 0.12), smooth=30)
        a.add(torus(0.12, 0.03, n=12, m=5, color=P["bronze"]), "metal", "head", T(sx * 0.39, 0.06, zt + 0.56) @ R('Y', 90), smooth=60)
    tilt = 8
    G = Vector((0, 0.06, zt + 0.56))
    Mg = T(*G) @ R('X', 90 - tilt)   # the gun runs along local +Z, to the front and a little up; local +Y is its top
    breech = box(0.36, 0.34, 0.50, bevel=0.04, seg=1, z0=-0.50)
    a.add(_bronze(breech), "metal", "head", Mg, smooth=35)
    mag = lathe([(0.27, -0.36), (0.30, -0.32), (0.30, -0.06), (0.27, -0.02)], sides=14)
    grad_z(mag, P["iron_lo"], P["iron"])
    a.add(mag, "metal", "head", Mg, smooth=45)
    glow = lathe([(0.302, -0.25), (0.31, -0.235), (0.31, -0.145), (0.302, -0.13)], sides=14, cap_top=False, cap_bottom=False, color=P["aether"])
    a.add(glow, "glow", "head", Mg, smooth=50)
    for k in range(3):   # the barrels
        Mk = Mg @ R('Z', 120 * k + 90) @ T(0.085, 0, 0)
        barrel = lathe([(0.055, 0.0), (0.055, 1.38), (0.068, 1.40), (0.068, 1.46), (0.04, 1.46)], sides=8, cap_top=True, cap_bottom=False)
        grad_z(barrel, P["bronze_lo"], P["bronze"])
        a.add(barrel, "metal", "head", Mk, smooth=50)
        a.add(icosphere(0.036, 1, color=P["aether_core"]), "glow", "head", Mk @ T(0, 0, 1.455), smooth=60)
    for z in (0.40, 0.95):
        a.add(torus(0.155, 0.028, n=14, m=5, color=P["bronze_hi"]), "metal", "head", Mg @ T(0, 0, z), smooth=60)
    plate = lathe([(0.175, 1.30), (0.175, 1.34)], sides=12, cap_top=True, cap_bottom=True, color=P["iron"])
    a.add(plate, "metal", "head", Mg, smooth=40)
    muzzle = G + (Mg.to_3x3() @ Vector((0, 0, 1.46)))
    a.point("muzzle", muzzle)
    # the hopper: a glowing canister standing on the breech
    hx_, hy_, hz = 0.0, G.y + 0.30, G.z + 0.14
    can = lathe(_resample([(0.17, hz), (0.17, hz + 0.52)], 4), sides=12, cap_top=False, cap_bottom=False)
    grad_z(can, P["aether_dk"], P["aether_core"])
    a.add(can, "glow", "head", T(hx_, hy_, 0), smooth=50)
    for z in (hz, hz + 0.26, hz + 0.52):
        a.add(torus(0.175, 0.022, n=14, m=5, color=P["bronze"]), "metal", "head", T(hx_, hy_, z), smooth=60)
    capd = lathe([(0.19, hz + 0.52), (0.14, hz + 0.60), (0.04, hz + 0.65), (0.0, hz + 0.72)], sides=12)
    a.add(_bronze(capd), "metal", "head", T(hx_, hy_, 0), smooth=45)
    # the mantlet: a timber plate in front of the crew, with the team's shields on it
    man = _timber(box(1.00, 0.06, 0.60, bevel=0.02, seg=1, taper=0.86))
    a.add(man, "base", "head", T(0, -0.44, zt + 0.14) @ R('X', -10), smooth=30)
    for sx in (-1, 1):
        add_shield(a, T(sx * 0.33, -0.52, zt + 0.40) @ R('X', -10), r=0.15, node="head")
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Repulsor Pylon (2 x 2): a ring that slams down
RING_TRAVEL = 1.60   # how far the ring drops when it fires


def build_repulsor_pylon():
    """A stone pylon with a heavy bronze ring hung round it (node "ring", motion "drop"). The file holds the ring
    raised. To fire, the game drops it RING_TRAVEL onto the iron striking plate at the pylon's foot and lets it
    climb back."""
    a = Asset("repulsor_pylon", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.36, 0.34, seed=501)
    stone_ring(a, 0.80, 9, 0.28, 0.30, z=0.34, seed=502, phase=14)
    plate = lathe([(0.82, 0.58), (0.86, 0.62), (0.86, 0.70), (0.80, 0.74), (0.0, 0.74)], sides=20)
    grad_z(plate, P["iron_lo"], P["iron"])
    a.add(plate, "metal", smooth=40)
    prof = _resample([(0.40, 0.74), (0.34, 1.20), (0.27, 2.40), (0.22, 3.00), (0.29, 3.10)], 10)
    shaft = lathe(prof, sides=8, cap_top=True, cap_bottom=False)
    grad_z(shaft, P["stone_lo"], P["stone_hi"])
    mottle(shaft, 0.10, 2.0, 57, hue=P["stone_cool"])
    a.add(shaft, "base", smooth=30)
    for z in (0.76, 3.00):
        rr = _radius_at(prof, min(z, 3.05)) + 0.01
        band = lathe([(rr, z), (rr + 0.04, z + 0.02), (rr + 0.04, z + 0.10), (rr, z + 0.12)], sides=8, cap_top=False, cap_bottom=False)
        a.add(_bronze(band), "metal", smooth=30)
    # Runes of light up the shaft. The shaft has eight flat sides whose middles are 22.5 degrees off the axes
    # (lathe puts its first corner on +X), and a side's middle is 0.924 of the corner radius from the axis.
    for i in range(4):
        for z, hgt in ((1.10, 0.46), (1.80, 0.40), (2.42, 0.34)):
            rr = _radius_at(prof, z + hgt / 2) * 0.924
            slit = box(0.06, 0.03, hgt, bevel=0.01, seg=1, color=P["aether"])
            a.add(slit, "glow", "root", R('Z', 90 * i + 22.5) @ T(0, -rr - 0.004, z), smooth=None)
    shard = crystal(0.10, 0.36, sides=6, tip=0.36, base_tip=0.30, seed=18, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    a.add(shard, "crystal", "root", T(0, 0, 3.10), smooth=None)
    # ---- the ring
    zr = 2.45
    a.node("ring", (0, 0, zr))
    a.extra("ring", sky_travel=RING_TRAVEL)
    a.add(_bronze(torus(0.60, 0.13, n=24, m=8, squash=0.8)), "metal", "ring", T(0, 0, zr), smooth=60)
    a.add(torus(0.485, 0.03, n=20, m=5, color=P["aether"]), "glow", "ring", T(0, 0, zr), smooth=60)
    for i in range(4):
        wt = box(0.20, 0.24, 0.26, bevel=0.03, seg=1)
        grad_z(wt, P["iron_lo"], P["iron"])
        a.add(wt, "metal", "ring", R('Z', 90 * i) @ T(0.60, 0, zr - 0.13), smooth=30)
        add_shield(a, R('Z', 90 * i + 45) @ T(0, -0.735, zr), r=0.13, node="ring")
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Sunlance (3 x 3): a burning beam
def build_sunlance():
    """A tall lens tower. On its turning head (node "head") a bronze fork holds a great amber burning lens with a
    mirror dish behind it. The beam starts at the middle of the lens (point "lens"). Like the Watchspire it is
    built to fall in one piece: its height is its fall line."""
    a = Asset("sunlance", (3, 3), "defense")
    stone_ring(a, 1.36, 16, 0.44, 0.40, seed=511)
    stone_ring(a, 1.14, 14, 0.36, 0.34, z=0.40, seed=512, phase=12)
    prof = _resample([(1.00, 0.72), (0.90, 1.40), (0.74, 2.60), (0.62, 3.70), (0.58, 4.20), (0.70, 4.36)], 14)
    shaft = lathe(prof, sides=22, cap_top=True, cap_bottom=False)
    grad_z(shaft, P["plaster_lo"], P["plaster"])
    mottle(shaft, 0.07, 2.4, 61, hue=P["stone"])
    wobble(shaft, 0.014, 1.4, 11)
    a.add(shaft, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.95, 4.0, 22, seed=63)
    for z in (1.36, 2.56, 3.66):
        rr = _radius_at(prof, z)
        a.add(_timber(lathe([(rr, z), (rr + 0.045, z + 0.02), (rr + 0.045, z + 0.11), (rr, z + 0.13)], sides=22, cap_top=False, cap_bottom=False)), "base", smooth=40)
    door(a, T(0, -0.975, 0.72), w=0.40, h=0.70, bands=2)
    for ang, z in ((0, 2.05), (120, 2.95), (-110, 1.70), (200, 3.30)):
        window(a, R('Z', ang) @ T(0, -(_radius_at(prof, z + 0.15) - 0.02), z) @ R('X', 4), w=0.20, h=0.30)
    for ang in (45, 135, 225, 315):
        add_shield(a, R('Z', ang) @ T(0, -1.22, 0.44) @ R('X', 6), r=0.20)
    # the gallery under the head
    deck = lathe([(0.70, 4.36), (0.92, 4.40), (0.92, 4.48), (0.0, 4.48)], sides=20)
    a.add(_timber(deck), "base", smooth=40)
    for i in range(8):
        ang = math.radians(45 * i + 22.5)
        x, y = 0.87 * math.cos(ang), 0.87 * math.sin(ang)
        a.add(_timber(beam((x, y, 4.46), (x, y, 4.76), 0.05, 0.05, 0.01)), "base", smooth=30)
    a.add(torus(0.87, 0.025, n=24, m=5, color=P["bronze"]), "metal", "root", T(0, 0, 4.77), smooth=60)
    # ---- the turning head: fork, lens and mirror
    zt = 4.50
    a.node("head", (0, 0, zt))
    tt = lathe([(0.58, zt), (0.60, zt + 0.05), (0.50, zt + 0.12), (0.0, zt + 0.12)], sides=18)
    a.add(_bronze(tt), "metal", "head", smooth=40)
    zc = zt + 0.80   # the middle of the lens
    for sx in (-1, 1):
        arm = sweep(_bezier((sx * 0.28, 0.06, zt + 0.10), (sx * 0.80, 0.06, zt + 0.20), (sx * 0.73, 0.06, zc), 8), sec_rect(0.10, 0.12, 0.02),
                    scale=lambda t: 1.0 - 0.3 * t, up=(0, 1, 0))
        a.add(_bronze(arm), "metal", "head", smooth=42)
        a.add(torus(0.085, 0.03, n=12, m=5, color=P["bronze_hi"]), "metal", "head", T(sx * 0.73, 0.06, zc) @ R('Y', 90), smooth=60)
    a.add(beam((-0.73, 0.06, zc), (0.73, 0.06, zc), 0.05, 0.05, 0.01, color=P["bronze"]), "metal", "head", smooth=30)
    Ml = T(0, -0.10, zc) @ R('X', 90)   # the lens's axis runs to the front
    lens = lathe([(0.0, -0.09), (0.36, -0.07), (0.60, 0.0), (0.36, 0.07), (0.0, 0.09)], sides=20, cap_top=False, cap_bottom=False)
    L = lay(lens)
    for v in lens.verts:
        k = 1.0 - min(1.0, math.hypot(v.co.x, v.co.y) / 0.60)
        c = mix(AMBER, AMBER_HI, k ** 0.7)
        v[L] = (c[0], c[1], c[2], 1.0)
    a.add(lens, "glow", "head", Ml, smooth=60)
    a.add(_bronze(torus(0.62, 0.045, n=24, m=6)), "metal", "head", Ml, smooth=60)
    a.point("lens", (0, -0.19, zc))
    Md = T(0, 0.40, zc) @ R('X', 90)    # the mirror dish opens to the front
    bowl = [(0.0, 0.0), (0.30, 0.035), (0.52, 0.12), (0.66, 0.27)]
    back = lathe(bowl, sides=20, cap_top=False, cap_bottom=False)
    grad_z(back, P["bronze_lo"], P["bronze"])
    a.add(back, "metal", "head", Md, smooth=60)
    face = lathe([(r, z + 0.012) for r, z in bowl], sides=20, cap_top=False, cap_bottom=False)
    grad_z(face, P["bronze_hi"], AMBER_HI)
    a.add(_inside(face), "metal", "head", Md, smooth=60)
    spark = crystal(0.05, 0.26, sides=5, tip=0.4, base_tip=0.2, seed=21, color_lo=AMBER, color_hi=AMBER_HI)
    a.add(spark, "glow", "head", Md, smooth=None)
    fin = lathe([(0.05, 0.0), (0.07, 0.03), (0.0, 0.16)], sides=6, color=P["bronze_hi"])
    a.add(fin, "metal", "head", T(0, -0.10, zc + 0.655), smooth=40)
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Shard Scatterer (2 x 2): a wide blast
def build_shard_scatterer():
    """A squat, wide-mouthed scatter gun on a turning cradle (node "head"): a bronze bell packed with Starshards,
    with a crate of shards behind it. Point "muzzle" is the middle of its mouth."""
    a = Asset("shard_scatterer", (2, 2), "defense")
    stone_ring(a, 0.93, 10, 0.40, 0.36, seed=521)
    stone_ring(a, 0.80, 9, 0.32, 0.30, z=0.38, seed=522, phase=16)
    _dais(a, 0.45, 0.68, 0.70, 9)
    prof = _resample([(0.62, 0.68), (0.58, 0.94), (0.64, 1.04)], 5)
    drum = lathe(prof, sides=18, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    mottle(drum, 0.07, 2.4, 71, hue=P["stone"])
    a.add(drum, "base", smooth=50)
    for ang in (45, 135, 225, 315):
        add_shield(a, R('Z', ang) @ T(0, -0.82, 0.52) @ R('X', 6), r=0.17)
    # ---- the turning head
    zt = 1.06
    a.node("head", (0, 0, zt))
    tt = lathe([(0.56, zt), (0.58, zt + 0.05), (0.48, zt + 0.12), (0.0, zt + 0.12)], sides=18, color=P["timber"])
    a.add(_timber(tt), "base", "head", smooth=40)
    for sx in (-1, 1):
        ch = _timber(box(0.11, 0.66, 0.50, bevel=0.03, seg=1, taper=1.0, taper_y=0.62))
        a.add(ch, "base", "head", T(sx * 0.36, 0.04, zt + 0.10), smooth=30)
        a.add(torus(0.11, 0.03, n=12, m=5, color=P["bronze"]), "metal", "head", T(sx * 0.425, 0.10, zt + 0.50) @ R('Y', 90), smooth=60)
    tilt = 24
    G = Vector((0, 0.10, zt + 0.50))
    Mg = T(*G) @ R('X', 90 - tilt)
    bell = lathe([(0.20, -0.34), (0.27, -0.30), (0.29, -0.05), (0.27, 0.20), (0.34, 0.50), (0.50, 0.76), (0.52, 0.80)], sides=18,
                 cap_top=False, cap_bottom=True)
    a.add(_bronze(bell), "metal", "head", Mg, smooth=50)
    throat = lathe([(0.25, 0.22), (0.32, 0.50), (0.48, 0.77)], sides=18, cap_top=False, cap_bottom=False)
    grad_z(throat, mul(P["bronze_lo"], 0.35), mul(P["bronze_lo"], 0.75))
    a.add(_inside(throat), "metal", "head", Mg, smooth=50)
    wad = lathe([(0.27, 0.36), (0.27, 0.38)], sides=14, cap_top=True, cap_bottom=False, color=mul(P["bronze_lo"], 0.30))
    a.add(wad, "metal", "head", Mg, smooth=None)
    crystal_cluster(a, Mg @ T(0, 0, 0.36), n=6, r=0.075, h=0.36, spread=0.15, seed=5, node="head", role="crystal", lo="shard_lo", hi="shard_hi")
    a.add(torus(0.52, 0.04, n=20, m=6, color=P["bronze_hi"]), "metal", "head", Mg @ T(0, 0, 0.80), smooth=60)
    for z, r in ((-0.05, 0.30), (0.20, 0.285)):
        a.add(torus(r, 0.03, n=16, m=5, color=P["iron"]), "metal", "head", Mg @ T(0, 0, z), smooth=60)
    a.point("muzzle", G + (Mg.to_3x3() @ Vector((0, 0, 0.80))))
    # shards to hand at the back of the cradle
    box_ = _timber(box(0.34, 0.26, 0.24, bevel=0.02, seg=1))
    a.add(box_, "base", "head", T(0, 0.50, zt + 0.12), smooth=30)
    crystal_cluster(a, T(0, 0.50, zt + 0.34), n=4, r=0.05, h=0.22, spread=0.09, seed=8, node="head", role="crystal", lo="shard_lo", hi="shard_hi")
    _dress(a)
    return a.finish()


# ----------------------------------------------------------------------------- Star Orrery (3 x 3): rings and orbs
def build_star_orrery():
    """Three bronze rings, each carrying an orb, set at different slants round a great Starshard that bronze claws
    hold over a stone pillar. Each ring is a spin part (nodes ring_1 to ring_3) about its own slanted axis through
    the middle of the shard, so its orb travels round it like a planet; the axis and the speed are written with
    the part. The rings are still while the Orrery sleeps. It has no head and does not topple."""
    a = Asset("star_orrery", (3, 3), "defense")
    stone_ring(a, 1.36, 16, 0.42, 0.40, seed=531)
    stone_ring(a, 1.12, 14, 0.34, 0.34, z=0.38, seed=532, phase=10)
    _dais(a, 0.70, 0.98, 0.72, 10)
    prof = _resample([(0.52, 0.70), (0.40, 1.10), (0.34, 1.70), (0.42, 1.94), (0.46, 2.00)], 8)
    pillar = lathe(prof, sides=8, cap_top=True, cap_bottom=False)
    grad_z(pillar, P["stone_lo"], P["stone_hi"])
    mottle(pillar, 0.10, 2.0, 73, hue=P["stone_cool"])
    a.add(pillar, "base", smooth=30)
    for z in (1.04, 1.80):
        rr = _radius_at(prof, z) + 0.01
        band = lathe([(rr, z), (rr + 0.04, z + 0.02), (rr + 0.04, z + 0.10), (rr, z + 0.12)], sides=8, cap_top=False, cap_bottom=False)
        a.add(_bronze(band), "metal", smooth=30)
    for i in range(4):
        slit = box(0.07, 0.03, 0.44, bevel=0.01, seg=1, color=P["aether"])
        a.add(slit, "glow", "root", R('Z', 90 * i + 22.5) @ T(0, -_radius_at(prof, 1.40) * 0.924 - 0.004, 1.22), smooth=None)
        add_shield(a, R('Z', 90 * i + 45) @ T(0, -1.22, 0.42) @ R('X', 6), r=0.20)
    zc = 3.55   # the middle of everything that turns
    for i in range(4):   # claws cupping the shard's foot
        claw = sweep(_bezier((0.34, 0, 1.98), (0.72, 0, 2.26), (0.38, 0, 2.70), 8), sec_rect(0.09, 0.09, 0.02),
                     scale=lambda t: 1.0 - 0.55 * t, up=(0, 1, 0))
        a.add(_bronze(claw), "metal", "root", R('Z', 90 * i + 45), smooth=42)
    core = crystal(0.36, 1.50, sides=6, tip=0.34, base_tip=0.34, seed=14, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    mottle(core, 0.18, 1.6, 6, hue=P["shard_pink"])
    a.add(core, "crystal", "root", T(0, 0, zc - 0.75), smooth=None)
    # ---- the rings: (name, radius, slant as a matrix, where the orb sits on it, orb, speed in radians a second)
    rings = (("ring_1", 1.30, R('X', 80), 35, ("skystone", 0.13), 0.5),
             ("ring_2", 1.08, R('Y', -50), 160, ("amber", 0.11), -0.8),
             ("ring_3", 0.86, R('Z', 60) @ R('X', 20), 250, ("aether", 0.095), 1.3))
    for name, rad_, slant, at, (orb_kind, orb_r), speed in rings:
        a.node(name, (0, 0, zc))
        n = slant.to_3x3() @ Vector((0, 0, 1))
        a.extra(name, sky_axis=[round(n.x, 4), round(n.y, 4), round(n.z, 4)], sky_speed=speed)
        M = T(0, 0, zc) @ slant
        a.add(_bronze(torus(rad_, 0.04, n=36, m=6)), "metal", name, M, smooth=60)
        Mo = M @ R('Z', at) @ T(rad_, 0, 0)
        if orb_kind == "skystone":
            orb = rock(orb_r, seed=77, squash=(1, 1, 1), rough=0.12, sub=2)
            grad_z(orb, P["skystone_lo"], P["skystone_hi"])
            a.add(orb, "stone", name, Mo, smooth=60)
        elif orb_kind == "amber":
            orb = icosphere(orb_r, 2)
            grad_z(orb, AMBER, AMBER_HI)
            a.add(orb, "glow", name, Mo, smooth=60)
        else:
            orb = icosphere(orb_r, 2)
            grad_z(orb, P["aether_dk"], P["aether_core"])
            a.add(orb, "glow", name, Mo, smooth=60)
        a.add(torus(orb_r + 0.035, 0.014, n=12, m=4, color=P["bronze_hi"]), "metal", name, Mo @ R('X', 90), smooth=60)
    _dress(a)
    return a.finish()


'''
a = "BUILDERS = {\n"
assert s.count(a) == 1
s = s.replace(a, NEW.lstrip("\n") + a)
a = '''    "prism_tower": build_prism_tower,
}'''
b = '''    "prism_tower": build_prism_tower,
    "ambush_coil": build_ambush_coil,
    "gale_horn": build_gale_horn,
    "aether_repeater": build_aether_repeater,
    "repulsor_pylon": build_repulsor_pylon,
    "sunlance": build_sunlance,
    "shard_scatterer": build_shard_scatterer,
    "star_orrery": build_star_orrery,
}'''
assert a in s
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("sky_buildings.py patched")
