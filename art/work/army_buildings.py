"""One-off patch: the seven remaining economy and army buildings. Invocation Forge, Paragon Sanctum, Garrison Hall,
Muster Field, Sky Dock, Research Spire and Wisp Lodge. Same kit, same vocabulary, and every one stays inside its
footprint (the simulation treats the footprint as the whole building)."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")

NEW = '''# ----------------------------------------------------------------------------- shared yard dressing
def _weapon_rack(a, x, y, rot=0.0, node="root"):
    """Three spears leaning in a timber rack. Faces -Y before rot (degrees about Z)."""
    M = T(x, y, 0) @ R('Z', rot)
    for dx in (-0.22, 0.22):
        a.add(_timber(beam((dx, 0, 0), (dx, 0.05, 0.62), 0.05, 0.05, 0.01)), "base", node, M)
    a.add(_timber(beam((-0.30, 0.04, 0.50), (0.30, 0.04, 0.50), 0.045, 0.045, 0.01)), "base", node, M)
    for dx in (-0.16, 0.0, 0.16):
        a.add(_timber(beam((dx, -0.10, 0.0), (dx * 1.1, 0.08, 0.96), 0.03, 0.03, 0.006)), "base", node, M)
        a.add(lathe([(0.035, 0.0), (0.045, 0.03), (0.0, 0.16)], sides=4, color=P["bronze_hi"]), "metal", node, M @ T(dx * 1.1, 0.085, 0.95) @ R('X', -10), smooth=None)


def _dummy(a, x, y, node="root"):
    """Training dummy: a sack on a post with an iron pot for a head."""
    a.add(_timber(beam((x, y, 0), (x, y, 0.78), 0.06, 0.06, 0.012)), "base", node)
    a.add(_timber(beam((x - 0.26, y, 0.55), (x + 0.26, y, 0.55), 0.05, 0.05, 0.01)), "base", node)
    sack = lathe([(0.10, 0.0), (0.17, 0.10), (0.16, 0.30), (0.08, 0.38)], sides=10, color=P["cloth"])
    grad_z(sack, P["cloth_lo"], P["cloth"])
    a.add(sack, "base", node, T(x, y, 0.30), smooth=50)
    a.add(lathe([(0.115, 0.0), (0.12, 0.08), (0.07, 0.15), (0.0, 0.17)], sides=10, color=P["iron"]), "metal", node, T(x, y, 0.70), smooth=45)


def _brazier(a, x, y, h=0.9, node="root"):
    """Stone pillar carrying a bowl of Aether fire."""
    pil = stone_block(0.30, 0.30, h, random.Random(int(x * 10 + y * 7) + 99), "stone", "stone_hi", seg=2, bevel=0.2)
    a.add(pil, "base", node, T(x, y, 0), smooth=32)
    bowl = lathe([(0.06, 0.0), (0.17, 0.05), (0.20, 0.14), (0.17, 0.15)], sides=12, cap_top=False, color=P["bronze"])
    grad_z(bowl, P["bronze_lo"], P["bronze_hi"])
    a.add(bowl, "metal", node, T(x, y, h), smooth=45)
    flame = lathe([(0.0, 0.0), (0.13, 0.05), (0.09, 0.20), (0.0, 0.40)], sides=8, cap_top=False, cap_bottom=False)
    grad_z(flame, P["aether_dk"], P["aether_core"])
    a.add(flame, "glow", node, T(x, y, h + 0.10), smooth=60)


def _hall(a, w, d, h, seed, door_w=0.0, courses=((0.42, 0.30),), frame=True):
    """Stone footing, plaster walls and a bowed timber frame. Returns the wall-plate height."""
    z = 0.0
    for j, (ch, dep) in enumerate(courses):
        stone_rect(a, w + 0.14 - 0.06 * j, d + 0.14 - 0.06 * j, ch, dep, z=z, seed=seed + j, block=0.44 if j % 2 == 0 else 0.52,
                   skip_front=(-door_w / 2 - 0.08, door_w / 2 + 0.08) if door_w and j == 0 else None)
        z += ch - 0.03
    a.add(_plaster_box(w, d, h, seed=seed, taper=0.97), "base", smooth=40)
    if frame:
        for sx in (-1, 1):
            for sy in (-1, 1):
                a.add(_timber(beam((sx * (w / 2 + 0.02), sy * (d / 2 + 0.02), 0.28), (sx * (w / 2 - 0.02), sy * (d / 2 - 0.02), h + 0.04),
                                   0.14, 0.14, 0.03, sag=0.05, up=(sx, sy, 0))), "base")
        for sy in (-1, 1):
            a.add(_timber(beam((-w / 2 - 0.05, sy * (d / 2 + 0.01), h - 0.02), (w / 2 + 0.05, sy * (d / 2 + 0.01), h - 0.02), 0.12, 0.13, 0.025)), "base")
        for sx in (-1, 1):
            a.add(_timber(beam((sx * (w / 2 + 0.01), -d / 2, h - 0.02), (sx * (w / 2 + 0.01), d / 2, h - 0.02), 0.12, 0.13, 0.025)), "base")
            a.add(_timber(beam((sx * (w / 2 + 0.012), -d * 0.36, z + 0.02), (sx * (w / 2 + 0.012), d * 0.36, h - 0.10), 0.08, 0.08, 0.015)), "base")
    return h


def _keel(a, length, width, height, zr, seed, front_gable=False, rows=5, n_len=7, gable_t=0.80, lantern=True):
    """Keel roof with plaster gables. front_gable turns the ridge to run front to back."""
    roof = KeelRoof(length, width, height, sheer=0.32, prow=0.20)
    Mr = T(0, 0, zr) @ (R('Z', 90) if front_gable else R('Z', 0))
    roof.add_to(a, "root", Mr, rows=rows, n_len=n_len, lap=0.04, seed=seed, keel_ext=0.06, curl=0.10, keel_w=0.11, lantern=lantern)
    for t in (-gable_t, gable_t):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        mottle(g, 0.06, 2.0, seed, hue=P["stone"])
        a.add(g, "base", "root", Mr, smooth=None)
    return roof, Mr


# ----------------------------------------------------------------------------- Invocation Forge (3 x 3)
def build_invocation_forge():
    """Where Invocations are prepared: a low workshop with an open forge mouth, and a fat stone chimney that
    breathes Aether. A rune crystal floats over the chimney (node "float", bobs)."""
    a = Asset("invocation_forge", (3, 3), "army")
    W, Dp, H = 1.86, 1.70, 1.00
    _hall(a, W, Dp, H, 101, door_w=0.0)
    _keel(a, 2.06, 2.10, 0.95, H - 0.05, 41, front_gable=False, rows=5, n_len=7)
    # open forge mouth on the front: a stone arch with the fire behind it
    for j in range(7):
        ang = -8 + 196 * j / 6
        st = stone_block(0.22, 0.20, 0.18, random.Random(110 + j), "stone", "stone_hi")
        x, z = math.cos(math.radians(ang)) * 0.46, 0.34 + math.sin(math.radians(ang)) * 0.46
        a.add(st, "base", "root", T(x, -Dp / 2 - 0.06, z - 0.09) @ R('Y', 90 - ang), smooth=30)
    fire = lathe([(0.0, 0.04), (0.30, 0.04), (0.40, 0.0)], sides=14)
    grad_z(fire, P["aether_dk"], P["aether_core"])
    a.add(fire, "glow", "root", T(0, -Dp / 2 - 0.01, 0.38) @ R('X', 90), smooth=50)
    # anvil and quench trough in front
    anvil = box(0.40, 0.20, 0.16, bevel=0.03, seg=1, taper=1.25, z0=0.26, color=P["iron"])
    a.add(anvil, "metal", "root", T(0.72, -1.14, 0), smooth=30)
    a.add(stone_block(0.26, 0.22, 0.28, random.Random(120), "stone_lo", "stone"), "base", "root", T(0.72, -1.14, 0), smooth=30)
    a.add(_timber(box(0.56, 0.26, 0.22, bevel=0.03, seg=1)), "base", "root", T(-0.78, -1.16, 0), smooth=30)
    a.add(box(0.46, 0.17, 0.02, bevel=0, seg=1, z0=0.21, color=P["aether"]), "glow", "root", T(-0.78, -1.16, 0), smooth=None)
    # the chimney at the back right
    cx, cy = 0.92, 0.86
    prof = _resample([(0.44, 0.0), (0.42, 0.9), (0.34, 1.9), (0.30, 2.5), (0.36, 2.72)], 10)
    stack = lathe(prof, sides=12, square=0.12, cap_top=False, cap_bottom=False)
    grad_z(stack, P["stone_lo"], P["stone_hi"])
    mottle(stack, 0.10, 2.0, 9, hue=P["stone_cool"])
    a.add(stack, "base", "root", T(cx, cy, 0), smooth=45)
    a.add(torus(0.35, 0.035, n=14, m=5, color=P["bronze"]), "metal", "root", T(cx, cy, 2.70), smooth=60)
    a.add(lathe([(0.0, 0.0), (0.27, 0.0)], sides=12, cap_top=False, cap_bottom=False, color=P["aether"]), "glow", "root", T(cx, cy, 2.66), smooth=60)
    zf = 3.12
    a.node("float", (cx, cy, zf))
    rune = crystal(0.13, 0.50, sides=6, tip=0.38, base_tip=0.38, seed=4, color_lo=P["aether_dk"], color_hi=P["aether_core"])
    a.add(rune, "glow", "float", T(cx, cy, zf - 0.25), smooth=None)
    ring = torus(0.25, 0.018, n=16, m=5, color=P["bronze"])
    a.add(ring, "metal", "float", T(cx, cy, zf) @ R('X', 68), smooth=60)
    # bellows arm, a banner and stores
    a.add(_timber(beam((-0.50, -Dp / 2 - 0.05, 0.92), (-0.50, -Dp / 2 - 0.42, 0.60), 0.05, 0.05, 0.01)), "base")
    a.add(_timber(beam((-0.94, -Dp / 2 - 0.02, H - 0.08), (-0.94, -Dp / 2 - 0.26, H), 0.045, 0.045, 0.01)), "base")
    a.add(banner(0.26, 0.66, wave=0.04, split=True, nx=3, ny=5, seed=5), "team", "root", T(-0.94, -Dp / 2 - 0.24, H - 0.01), smooth=60)
    add_barrel(a, T(-1.16, 0.92, 0), 0.16, 0.34, seed=11)
    a.add(crate(0.28, 12), "base", "root", T(-1.12, 0.40, 0) @ R('Z', 12), smooth=30)
    return a.finish()


# ----------------------------------------------------------------------------- Paragon Sanctum (3 x 3)
def build_paragon_sanctum():
    """Home of the Paragon: a small temple with its gable and tall door to the front, two braziers at the steps and
    a bronze star in the gable. The Paragon stands just outside the door."""
    a = Asset("paragon_sanctum", (3, 3), "army")
    W, Dp, H = 1.80, 1.84, 1.36
    # plinth with steps down to the front
    stone_rect(a, 2.60, 2.50, 0.26, 0.32, seed=141, block=0.46, skip_front=(-0.52, 0.52))
    for k, (yy, zz) in enumerate(((-1.22, 0.0), (-1.06, 0.10))):
        st = box(0.98, 0.20, 0.12, bevel=0.03, seg=1, z0=zz)
        tint(st, P["stone_hi"])
        mottle(st, 0.08, 2.0, 3 + k, hue=P["stone_cool"])
        a.add(st, "base", "root", T(0, yy, 0), smooth=30)
    Mh = T(0, 0.10, 0.18)
    a.add(_plaster_box(W, Dp, H, seed=14, taper=0.96), "base", "root", Mh, smooth=40)
    for sx in (-1, 1):
        for sy in (-1, 1):
            col = lathe(_resample([(0.13, 0.0), (0.11, 0.2), (0.10, H - 0.15), (0.13, H)], 8), sides=10, cap_top=True, cap_bottom=False)
            grad_z(col, P["stone"], P["stone_hi"])
            a.add(col, "base", "root", Mh @ T(sx * (W / 2 + 0.03), sy * (Dp / 2 + 0.03), 0), smooth=45)
    for sy in (-1, 1):
        a.add(_timber(beam((-W / 2 - 0.08, sy * (Dp / 2 + 0.02), H - 0.02), (W / 2 + 0.08, sy * (Dp / 2 + 0.02), H - 0.02), 0.12, 0.13, 0.025)), "base", "root", Mh)
    door(a, Mh @ T(0, -Dp / 2 - 0.03, 0.0), w=0.70, h=1.14)
    for sx in (-1, 1):
        window(a, Mh @ R('Z', 90 * sx) @ T(0, -W / 2 - 0.01, 0.52), w=0.22, h=0.44)
    roof, Mr = _keel(a, 2.02, 2.12, 1.10, 0.18 + H - 0.05, 51, front_gable=True, rows=6, n_len=7)
    # bronze star and ring in the front gable
    zs = 0.18 + H + 0.46
    a.add(torus(0.22, 0.03, n=16, m=5, color=P["bronze_hi"]), "metal", "root", T(0, -0.86, zs) @ R('X', 90), smooth=60)
    for i in range(4):
        ray = loft([[Vector((-0.03, 0, 0.0)), Vector((0.03, 0, 0.0)), Vector((0, -0.02, 0.0))], [Vector((0, 0, 0.20)), Vector((0.004, 0, 0.20)), Vector((0, -0.004, 0.20))]], color=P["aether_core"])
        a.add(ray, "glow", "root", T(0, -0.88, zs) @ R('Y', 90 * i), smooth=None)
    for sx in (-1, 1):
        _brazier(a, sx * 0.92, -1.10, h=0.78)
        a.add(_timber(beam((sx * 0.62, -0.84, 0.18 + H - 0.10), (sx * 0.62, -1.06, 0.18 + H - 0.02), 0.045, 0.045, 0.01)), "base")
        a.add(banner(0.26, 0.80, wave=0.04, split=True, nx=3, ny=6, seed=sx + 7), "team", "root", T(sx * 0.62, -1.04, 0.18 + H - 0.03), smooth=60)
    crystal_cluster(a, T(1.08, 0.98, 0.24), n=4, r=0.08, h=0.42, spread=0.12, seed=77)
    crystal_cluster(a, T(-1.10, 0.90, 0.24), n=3, r=0.07, h=0.34, spread=0.10, seed=78)
    return a.finish()


# ----------------------------------------------------------------------------- Garrison Hall (3 x 3)
def build_garrison_hall():
    """Barracks for defending squads: thick stone walls to head height, a timber storey, a wide door to the front
    and a round watch turret on the back corner."""
    a = Asset("garrison_hall", (3, 3), "army")
    W, Dp, H = 1.90, 1.60, 1.30
    Mh = T(-0.16, -0.06, 0)
    for j, (ch, dep) in enumerate(((0.40, 0.32), (0.36, 0.28), (0.32, 0.26))):
        stone_rect(a, W + 0.18 - 0.05 * j, Dp + 0.18 - 0.05 * j, ch, dep, z=(0.0, 0.37, 0.70)[j], seed=151 + j, block=0.46 if j % 2 == 0 else 0.56,
                   skip_front=(-0.46, 0.46) if j < 2 else None, M=Mh)
    a.add(_plaster_box(W, Dp, H, seed=15, taper=0.97), "base", "root", Mh, smooth=40)
    for sx in (-1, 1):
        for sy in (-1, 1):
            a.add(_timber(beam((sx * (W / 2 + 0.02), sy * (Dp / 2 + 0.02), 1.0), (sx * (W / 2 - 0.01), sy * (Dp / 2 - 0.01), H + 0.04), 0.13, 0.13, 0.03)), "base", "root", Mh)
    for sy in (-1, 1):
        a.add(_timber(beam((-W / 2 - 0.05, sy * (Dp / 2 + 0.01), H - 0.02), (W / 2 + 0.05, sy * (Dp / 2 + 0.01), H - 0.02), 0.12, 0.13, 0.025)), "base", "root", Mh)
    door(a, Mh @ T(0, -Dp / 2 - 0.05, 0.0), w=0.78, h=0.98, bands=3, round_top=False)
    for sx in (-1, 1):
        window(a, Mh @ T(sx * 0.66, -Dp / 2 - 0.01, 1.02), w=0.20, h=0.22, arch=False)
        add_shield(a, Mh @ T(sx * 0.66, -Dp / 2 - 0.08, 0.62) @ R('X', 6), r=0.16)
    roof = KeelRoof(2.00, 1.96, 0.92, sheer=0.30, prow=0.18)
    Mr = Mh @ T(0, 0, H - 0.05)
    roof.add_to(a, "root", Mr, rows=5, n_len=7, lap=0.04, seed=61, keel_ext=0.05, curl=0.10, keel_w=0.11)
    for t in (-0.80, 0.80):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        a.add(g, "base", "root", Mr, smooth=None)
    # watch turret on the back right corner
    tx, ty = 0.98, 0.94
    prof = _resample([(0.44, 0.0), (0.42, 0.8), (0.38, 1.9), (0.44, 2.14)], 10)
    tw = lathe(prof, sides=12, square=0.14, cap_top=True, cap_bottom=False)
    grad_z(tw, P["stone_lo"], P["stone_hi"])
    mottle(tw, 0.10, 2.0, 12, hue=P["stone_cool"])
    a.add(tw, "base", "root", T(tx, ty, 0), smooth=45)
    for i in range(6):   # merlons
        ang = math.radians(60 * i + 15)
        m = stone_block(0.20, 0.16, 0.20, random.Random(160 + i), "stone", "stone_hi")
        a.add(m, "base", "root", T(tx + math.cos(ang) * 0.36, ty + math.sin(ang) * 0.36, 2.12) @ R('Z', math.degrees(ang) + 90), smooth=30)
    a.add(_timber(beam((tx, ty, 2.12), (tx, ty, 3.05), 0.05, 0.05, 0.01)), "base")
    _pennant(a, T(tx, ty, 3.02) @ R('Z', 90), w=0.30, h=0.62, seed=3)
    window(a, T(tx, ty, 0) @ R('Z', 135) @ T(0, -0.43, 1.30), w=0.14, h=0.24)
    _weapon_rack(a, -1.02, -1.20, rot=0)
    add_barrel(a, T(0.52, -1.20, 0), 0.15, 0.32, seed=21)
    lamp_post(a, T(1.20, -1.16, 0) @ R('Z', 180), h=0.90)
    return a.finish()


# ----------------------------------------------------------------------------- Muster Field (4 x 4)
def build_muster_field():
    """An open drill yard: a low stone kerb around packed earth, kept flat and empty in the middle for the squads
    the game stands there. Banners at the corners, racks and a dummy along the back."""
    a = Asset("muster_field", (4, 4), "army")
    stone_rect(a, 3.72, 3.72, 0.20, 0.26, seed=171, block=0.50, skip_front=(-0.70, 0.70))
    yard = grid(12, 12, 3.30, 3.30)
    yl = lay(yard)
    for v in yard.verts:
        k = 0.5 + 0.5 * math.sin(v.co.x * 2.3 + 1.0) * math.sin(v.co.y * 1.9)
        c = mix(P["soil"], P["path"], 0.35 + 0.25 * k)
        v[yl] = (c[0], c[1], c[2], 1.0)
        v.co.z = 0.035
    a.add(yard, "base", smooth=60)
    for i in range(3):   # chalk drill lines across the yard
        ln = box(2.30, 0.045, 0.012, bevel=0, seg=1, z0=0.036, color=P["plaster"])
        a.add(ln, "base", "root", T(0, -0.70 + 0.70 * i, 0), smooth=None)
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * 1.76, sy * 1.76
            a.add(stone_block(0.36, 0.36, 0.44, random.Random(180 + sx + 3 * sy), "stone", "stone_hi", seg=2, bevel=0.2), "base", "root", T(x, y, 0), smooth=32)
            a.add(_timber(beam((x, y, 0.40), (x - sx * 0.04, y - sy * 0.04, 2.25), 0.07, 0.07, 0.015)), "base")
            a.add(_timber(beam((x - sx * 0.04, y - sy * 0.04, 2.16), (x - sx * 0.36, y - sy * 0.04, 2.20), 0.04, 0.04, 0.008)), "base")
            a.add(banner(0.30, 0.90, wave=0.05, split=True, nx=3, ny=7, seed=sx + 2 * sy), "team", "root", T(x - sx * 0.21, y - sy * 0.05, 2.19), smooth=60)
            a.add(icosphere(0.06, 2, color=P["aether"]), "glow", "root", T(x - sx * 0.04, y - sy * 0.04, 2.32), smooth=60)
    _weapon_rack(a, -0.95, 1.62, rot=180)
    _weapon_rack(a, 0.10, 1.62, rot=180)
    _dummy(a, 1.05, 1.56)
    a.add(crate(0.30, 31), "base", "root", T(-1.58, 0.70, 0.02) @ R('Z', 8), smooth=30)
    add_barrel(a, T(1.60, 0.62, 0.02), 0.15, 0.32, seed=33)
    return a.finish(ao_strength=0.5)


# ----------------------------------------------------------------------------- Sky Dock (4 x 4)
def build_sky_dock():
    """Where the skyship moors and raids launch. A timber pier on stone piers runs to the front edge, between two
    tall mooring masts with bronze rings; a dock hut, a cargo boom and stores stand at the back."""
    a = Asset("sky_dock", (4, 4), "army")
    rnd = random.Random(191)
    stone_rect(a, 3.70, 1.70, 0.44, 0.34, seed=191, block=0.50, M=T(0, 1.00, 0))
    slab = box(3.40, 1.42, 0.06, bevel=0.01, seg=1, z0=0.40)
    tint(slab, P["stone_hi"])
    mottle(slab, 0.08, 1.8, 4, hue=P["stone_cool"])
    a.add(slab, "base", "root", T(0, 1.00, 0), smooth=30)
    # the pier: planks on beams on four stone piers
    zd = 0.52
    for (x, y) in ((-0.78, -0.30), (0.78, -0.30), (-0.78, -1.50), (0.78, -1.50)):
        a.add(stone_block(0.40, 0.40, zd - 0.10, rnd, "stone_lo", "stone_hi", seg=2, bevel=0.2), "base", "root", T(x, y, 0), smooth=32)
    for x in (-0.78, 0.0, 0.78):
        a.add(_timber(beam((x, 0.30, zd - 0.07), (x, -1.84, zd - 0.07), 0.12, 0.12, 0.02)), "base")
    for i in range(11):
        y = 0.22 - 0.20 * i
        pk = box(2.04 + rnd.uniform(-0.05, 0.05), 0.175, 0.055, bevel=0.012, seg=1, z0=zd)
        c = jitter(mix(P["timber"], P["timber_hi"], rnd.random()), rnd)
        grad_z(pk, mul(c, 0.92), c)
        a.add(pk, "base", "root", T(rnd.uniform(-0.02, 0.02), y, 0) @ R('Z', rnd.uniform(-1.2, 1.2)), smooth=30)
    # two mooring masts at the front corners of the pier
    for sx in (-1, 1):
        x = sx * 1.22
        a.add(stone_block(0.44, 0.44, 0.40, rnd, "stone", "stone_hi", seg=2, bevel=0.2), "base", "root", T(x, -1.62, 0), smooth=32)
        a.add(_timber(beam((x, -1.62, 0.36), (x - sx * 0.10, -1.60, 3.30), 0.13, 0.13, 0.03, sag=0.05, up=(sx, 0, 0))), "base")
        a.add(torus(0.20, 0.035, n=14, m=5, color=P["bronze"]), "metal", "root", T(x - sx * 0.30, -1.61, 2.30) @ R('X', 90), smooth=60)
        a.add(_timber(beam((x - sx * 0.07, -1.61, 2.44), (x - sx * 0.30, -1.61, 2.48), 0.05, 0.05, 0.01)), "base")
        a.add(icosphere(0.09, 2, color=P["aether"]), "glow", "root", T(x - sx * 0.10, -1.60, 3.40), smooth=60)
        a.add(lathe([(0.03, 0.0), (0.11, 0.02), (0.0, 0.12)], sides=8, color=P["bronze"]), "metal", "root", T(x - sx * 0.10, -1.60, 3.46), smooth=40)
        _pennant(a, T(x - sx * 0.10, -1.58, 3.20) @ R('Z', 90 * sx), w=0.26, h=0.56, seed=sx)
    _rope_swag(a, [(-1.30, -1.61, 2.86), (0.0, -1.61, 2.70), (1.30, -1.61, 2.86)], sag=0.22)
    for sx in (-1, 1):   # bollards with rope on the pier's front edge
        a.add(_timber(lathe([(0.07, 0.0), (0.08, 0.20), (0.10, 0.24), (0.06, 0.28)], sides=8)), "base", "root", T(sx * 0.80, -1.70, zd + 0.05), smooth=45)
        a.add(torus(0.085, 0.018, n=10, m=4, color=P["rope"]), "base", "root", T(sx * 0.80, -1.70, zd + 0.13), smooth=60)
    # dock hut at the back left
    hx_, hy_ = -1.02, 1.04
    a.add(_plaster_box(1.10, 0.96, 0.84, seed=19), "base", "root", T(hx_, hy_, 0.44), smooth=40)
    hut = KeelRoof(1.36, 1.30, 0.62, sheer=0.32, prow=0.20)
    Mh = T(hx_, hy_, 0.44 + 0.80)
    hut.add_to(a, "root", Mh, rows=4, n_len=5, lap=0.035, seed=71, keel_ext=0.05, curl=0.09, lantern=False, keel_w=0.08)
    for t in (-0.74, 0.74):
        g = hut.gable(t)
        grad_z(g, P["plaster_lo"], P["plaster"])
        a.add(g, "base", "root", Mh, smooth=None)
    door(a, T(hx_, hy_ - 0.50, 0.44), w=0.34, h=0.62, bands=1)
    window(a, T(hx_ + 0.34, hy_ - 0.49, 0.72), w=0.16, h=0.20)
    # cargo boom at the back right, with a hanging crate
    bx, by = 1.18, 1.02
    a.add(_timber(beam((bx, by, 0.44), (bx, by, 2.30), 0.12, 0.12, 0.025)), "base")
    a.add(_timber(beam((bx, by, 2.18), (bx - 0.95, by - 0.70, 2.52), 0.08, 0.08, 0.018)), "base")
    a.add(_timber(beam((bx, by, 1.50), (bx - 0.50, by - 0.37, 2.32), 0.06, 0.06, 0.012)), "base")
    a.add(box(0.018, 0.018, 0.74, bevel=0, color=P["rope"]), "base", "root", T(bx - 0.93, by - 0.69, 1.76), smooth=None)
    a.add(crate(0.30, 41), "base", "root", T(bx - 0.93, by - 0.69, 1.46) @ R('Z', 20), smooth=30)
    a.add(crate(0.32, 42), "base", "root", T(0.30, 1.30, 0.46) @ R('Z', 10), smooth=30)
    a.add(crate(0.26, 43), "base", "root", T(0.34, 1.26, 0.78) @ R('Z', 34), smooth=30)
    add_barrel(a, T(0.72, 0.60, 0.46), 0.16, 0.34, seed=44)
    add_barrel(a, T(1.50, 0.48, 0.46), 0.14, 0.30, seed=45)
    return a.finish(ao_dist=1.3)


# ----------------------------------------------------------------------------- Research Spire (3 x 3)
def build_research_spire():
    """The tall one: a slender stone and plaster tower with a reading gallery, topped by an open bronze armillary
    around a star crystal. Rings spin (node "rings"), the crystal bobs (node "crystal"). About seven tiles tall,
    and it leans a little, like every tower here."""
    a = Asset("research_spire", (3, 3), "army")
    stone_ring(a, 1.22, 14, 0.46, 0.38, seed=201)
    stone_ring(a, 1.06, 13, 0.36, 0.30, z=0.42, seed=202, phase=14)
    prof = _resample([(0.86, 0.0), (0.88, 0.70), (0.74, 2.00), (0.62, 3.40), (0.56, 4.40), (0.64, 4.70)], 18)
    shaft = lathe(prof, sides=18, square=0.16, cap_top=True, cap_bottom=False)
    grad_z(shaft, P["plaster_lo"], P["plaster"])
    mottle(shaft, 0.07, 1.8, 23, hue=P["stone"])
    wobble(shaft, 0.016, 0.9, 9)
    a.add(shaft, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.9, 4.2, 20, seed=28)
    for z in (1.92, 3.36):
        rr = _radius_at(prof, z)
        belt = lathe([(rr, z), (rr + 0.045, z + 0.02), (rr + 0.045, z + 0.12), (rr, z + 0.14)], sides=18, square=0.16, cap_top=False, cap_bottom=False)
        a.add(_timber(belt), "base", smooth=40)
    door(a, T(0, -0.885, 0.0), w=0.48, h=0.90)
    for ang, z in ((0, 2.50), (120, 1.30), (-115, 3.00), (60, 3.80), (180, 2.20)):
        rr = _radius_at(prof, z + 0.15)
        window(a, R('Z', ang) @ T(0, -rr - 0.01, z) @ R('X', 3), w=0.20, h=0.32)
    # shelf of books and scrolls by the door, and a bronze telescope on the gallery
    a.add(crate(0.28, 51), "base", "root", T(0.88, -0.92, 0) @ R('Z', 16), smooth=30)
    add_barrel(a, T(-0.92, -0.86, 0), 0.14, 0.30, seed=52)
    zg = 4.70
    for i in range(8):
        ang = math.radians(45 * i)
        c, s = math.cos(ang), math.sin(ang)
        a.add(_timber(beam((c * 0.56, s * 0.56, zg - 0.50), (c * 1.02, s * 1.02, zg), 0.08, 0.08, 0.018, sag=-0.07)), "base")
    a.add(wedge_deck(0.2, 1.06, zg, 0.09, n=16, seed=8), "base", smooth=None)
    for i in range(8):
        ang = math.radians(22.5 + 45 * i)
        c, s = math.cos(ang) * 0.98, math.sin(ang) * 0.98
        a.add(_timber(beam((c, s, zg + 0.08), (c * 1.02, s * 1.02, zg + 0.44), 0.055, 0.055, 0.012)), "base")
    a.add(torus(1.00, 0.028, n=18, m=5, color=P["timber_hi"]), "base", "root", T(0, 0, zg + 0.44), smooth=50)
    scope = lathe([(0.05, 0.0), (0.06, 0.05), (0.08, 0.50), (0.09, 0.52)], sides=10, cap_top=False, cap_bottom=False, color=P["bronze"])
    grad_z(scope, P["bronze_lo"], P["bronze_hi"])
    a.add(scope, "metal", "root", T(0.62, -0.50, zg + 0.42) @ R('Z', 40) @ R('X', -62), smooth=45)
    a.add(_timber(beam((0.62, -0.50, zg + 0.08), (0.62, -0.50, zg + 0.46), 0.045, 0.045, 0.01)), "base")
    # drum, four posts and a ring beam carrying the armillary
    drum = lathe([(0.50, zg), (0.46, zg + 0.60), (0.52, zg + 0.70)], sides=14, cap_top=True, cap_bottom=False)
    grad_z(drum, P["plaster_lo"], P["plaster"])
    a.add(drum, "base", smooth=50)
    for i in range(3):
        window(a, R('Z', 120 * i + 30) @ T(0, -0.49, zg + 0.20), w=0.16, h=0.26)
    zr = zg + 0.70
    for i in range(4):
        ang = math.radians(45 + 90 * i)
        c, s = math.cos(ang), math.sin(ang)
        post = sweep(_bezier((c * 0.46, s * 0.46, zr), (c * 0.86, s * 0.86, zr + 0.55), (c * 0.40, s * 0.40, zr + 1.28), 8), sec_rect(0.09, 0.09, 0.02),
                     scale=lambda t: 1.0 - 0.45 * t, up=(-s, c, 0), color=P["bronze"])
        grad_z(post, P["bronze_lo"], P["bronze_hi"])
        a.add(post, "metal", smooth=45)
    zc = zr + 0.72
    a.node("rings", (0, 0, zc))
    for tilt, rr, ph in ((0, 0.50, 0), (66, 0.44, 30), (-58, 0.39, 80)):
        ring = torus(rr, 0.024, n=24, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", "rings", T(0, 0, zc) @ R('Z', ph) @ R('X', tilt), smooth=60)
        a.add(icosphere(0.045, 2, color=P["aether"]), "glow", "rings", T(0, 0, zc) @ R('Z', ph) @ R('X', tilt) @ T(rr, 0, 0), smooth=60)
    a.node("crystal", (0, 0, zc))
    star = crystal(0.16, 0.62, sides=6, tip=0.40, base_tip=0.40, seed=14, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    a.add(star, "crystal", "crystal", T(0, 0, zc - 0.31), smooth=None)
    a.add(lathe([(0.05, 0.0), (0.07, 0.03), (0.0, 0.30)], sides=8, color=P["bronze_hi"]), "metal", "root", T(0, 0, zr + 1.26), smooth=40)
    a.lean_all(dx=0.06, dy=0.03, height=7.0, power=1.7)
    return a.finish()


# ----------------------------------------------------------------------------- Wisp Lodge (2 x 2)
def build_wisp_lodge():
    """A small round home for the builder Wisps: a plaster beehive on a stone ring under a curled clay cap, with a
    glowing round door. Two Wisps drift beside it (node "float", bobs)."""
    a = Asset("wisp_lodge", (2, 2), "economy")
    stone_ring(a, 0.86, 10, 0.34, 0.28, seed=211)
    prof = _resample([(0.66, 0.20), (0.72, 0.60), (0.66, 1.00), (0.52, 1.30)], 10)
    body = lathe(prof, sides=14, square=0.10, cap_top=True, cap_bottom=False)
    grad_z(body, P["plaster_lo"], P["plaster"])
    mottle(body, 0.07, 2.0, 25, hue=P["stone"])
    a.add(body, "base", smooth=50)
    belt = lathe([(0.67, 0.98), (0.715, 1.00), (0.715, 1.09), (0.66, 1.11)], sides=14, square=0.10, cap_top=False, cap_bottom=False)
    a.add(_timber(belt), "base", smooth=40)
    cap = cap_roof(0.76, 1.05, rows=5, lap=0.035, flare=0.20, sides=14, seed=33, power=1.5)
    bend_above(cap, 1.05 * 0.50, 1.05, 50, direction=(0.8, -0.6))
    a.add(cap, _SP.ROOF_ROLE, "root", T(0, 0, 1.26), smooth=45)
    # round glowing door and two round windows
    a.add(lathe([(0.0, 0.03), (0.22, 0.03), (0.24, 0.0)], sides=14, color=P["aether"]), "glow", "root", T(0, -0.70, 0.56) @ R('X', 90), smooth=50)
    a.add(_timber(torus(0.24, 0.04, n=14, m=5)), "base", "root", T(0, -0.71, 0.56) @ R('X', 90), smooth=60)
    for ang in (112, -112):
        Mw = R('Z', ang) @ T(0, -0.70, 0.74) @ R('X', 90)
        a.add(lathe([(0.0, 0.02), (0.10, 0.02), (0.11, 0.0)], sides=10, color=P["aether_core"]), "glow", "root", Mw, smooth=50)
        a.add(_timber(torus(0.11, 0.025, n=10, m=5)), "base", "root", Mw @ T(0, 0.012, 0), smooth=60)
    # a little step, a tool crate and a lamp
    a.add(stone_block(0.40, 0.24, 0.14, random.Random(215), "stone", "stone_hi"), "base", "root", T(0, -0.84, 0), smooth=30)
    a.add(crate(0.22, 61), "base", "root", T(0.70, -0.72, 0) @ R('Z', 20), smooth=30)
    a.add(_timber(beam((-0.74, -0.76, 0.0), (-0.66, -0.68, 0.60), 0.035, 0.035, 0.008)), "base")
    # ---- two Wisps: bright motes with a small tail
    zf = 1.05
    a.node("float", (0, 0, zf))
    for k, (x, y, z, s) in enumerate(((0.80, -0.50, 1.10, 1.0), (-0.78, 0.30, 1.62, 0.8))):
        a.add(icosphere(0.085 * s, 2, color=P["aether_core"]), "glow", "float", T(x, y, z), smooth=60)
        tail = lathe([(0.0, -0.22 * s), (0.04 * s, -0.08 * s), (0.065 * s, 0.0)], sides=8, cap_top=False, cap_bottom=False)
        grad_z(tail, P["aether_dk"], P["aether"])
        a.add(tail, "glow", "float", T(x, y, z - 0.05 * s) @ R('Y', 18 if k == 0 else -24), smooth=60)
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
    ("    \"shard_reliquary\": build_shard_reliquary,\n}",
     "    \"shard_reliquary\": build_shard_reliquary,\n    \"invocation_forge\": build_invocation_forge,\n    \"paragon_sanctum\": build_paragon_sanctum,\n"
     "    \"garrison_hall\": build_garrison_hall,\n    \"muster_field\": build_muster_field,\n    \"sky_dock\": build_sky_dock,\n"
     "    \"research_spire\": build_research_spire,\n    \"wisp_lodge\": build_wisp_lodge,\n}"),
])
print("army buildings added")
