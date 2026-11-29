"""One-off patch: the three tier II economy buildings. Aether Well (3 x 3, produces Aether), Aether Cistern (3 x 3,
stores Aether) and Shard Reliquary (2 x 2, stores Starshards, the prize target). Built with the same kit and the same
vocabulary as the first set: chunky stone, bowed timber, clay roofs, bronze rings, glowing Aether."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")

NEW = '''# ----------------------------------------------------------------------------- Aether Well (3 x 3): produces Aether
def build_aether_well():
    """A stone well-head over a spring of Aether, under a small keel canopy. A bronze-ringed drop of Aether floats
    above the pool (node "float", bobs) to show that it is producing."""
    a = Asset("aether_well", (3, 3), "economy")
    rnd = random.Random(71)
    # paved apron and the well-head
    stone_ring(a, 1.32, 16, 0.16, 0.40, seed=71)
    apron = lathe([(0.2, 0.14), (0.95, 0.14)], sides=20, cap_top=False, cap_bottom=False)
    densify(apron, 0.35)
    tint(apron, P["stone"])
    mottle(apron, 0.10, 1.6, 4, hue=P["stone_cool"])
    a.add(apron, "base", smooth=60)
    stone_ring(a, 0.86, 11, 0.34, 0.30, z=0.12, seed=72, phase=11)
    stone_ring(a, 0.82, 10, 0.26, 0.26, z=0.44, seed=73, phase=27)
    # the pool: bright at the centre, deeper teal at the rim
    pool = lathe([(0.0, 0.60), (0.36, 0.60), (0.62, 0.58)], sides=18, cap_top=False, cap_bottom=False)
    pl = lay(pool)
    for v in pool.verts:
        k = min(1.0, math.hypot(v.co.x, v.co.y) / 0.62)
        c = mix(P["aether_core"], P["aether_dk"], k ** 1.4)
        v[pl] = (c[0], c[1], c[2], 1.0)
    a.add(pool, "glow", smooth=60)
    # canopy: two bowed posts, a cross beam and a small keel roof
    zr = 2.02
    for sx in (-1, 1):
        post = _timber(beam((sx * 1.02, 0, 0.14), (sx * 0.92, 0, zr + 0.06), 0.15, 0.15, 0.03, sag=0.06, up=(sx, 0, 0)))
        a.add(post, "base")
        for sy in (-1, 1):
            a.add(_timber(beam((sx * 0.96, 0, zr - 0.52), (sx * 0.94, sy * 0.52, zr + 0.02), 0.07, 0.07, 0.015)), "base")
        stone_rect(a, 0.44, 0.44, 0.24, 0.16, seed=74 + sx, block=0.24, M=T(sx * 1.02, 0, 0.12))
    a.add(_timber(beam((-1.0, 0, zr), (1.0, 0, zr), 0.12, 0.13, 0.025)), "base")
    roof = KeelRoof(2.30, 1.50, 0.78, sheer=0.34, prow=0.22)
    Mr = T(0, 0, zr + 0.04)
    roof.add_to(a, "root", Mr, rows=4, n_len=7, lap=0.04, seed=31, keel_ext=0.14, curl=0.13, keel_w=0.10)
    for t in (-0.80, 0.80):
        g = roof.gable(t)
        densify(g, 0.3)
        grad_z(g, P["plaster_lo"], P["plaster"])
        a.add(g, "base", "root", Mr, smooth=None)
    # windlass and chain under the beam
    a.add(_timber(lathe([(0.07, -0.34), (0.09, -0.30), (0.09, 0.30), (0.07, 0.34)], sides=10)), "base", "root", T(0, 0, zr - 0.30) @ R('Y', 90), smooth=45)
    a.add(torus(0.13, 0.02, n=12, m=5, color=P["bronze"]), "metal", "root", T(0.52, 0, zr - 0.30) @ R('Y', 90), smooth=60)
    a.add(box(0.018, 0.018, 0.36, bevel=0, color=P["bronze_lo"]), "metal", "root", T(0, 0, zr - 0.72), smooth=None)
    # ---- the floating drop of Aether in its bronze rings
    zf = 1.08
    a.node("float", (0, 0, zf))
    drop = lathe([(0.0, -0.24), (0.15, -0.14), (0.20, 0.0), (0.13, 0.16), (0.0, 0.36)], sides=12, cap_top=False, cap_bottom=False)
    grad_z(drop, P["aether"], P["aether_core"])
    a.add(drop, "glow", "float", T(0, 0, zf), smooth=60)
    for tilt, rr in ((18, 0.33), (-64, 0.30)):
        ring = torus(rr, 0.02, n=18, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", "float", T(0, 0, zf + 0.04) @ R('X', tilt), smooth=60)
    for i in range(3):
        mote = crystal(0.045, 0.20, sides=5, seed=90 + i, color_lo=P["aether"], color_hi=P["aether_core"])
        a.add(mote, "glow", "float", R('Z', 120 * i + 30) @ T(0.42, 0, zf + 0.10 * i - 0.05) @ R('Y', 18), smooth=None)
    # filled jars waiting for collection, a lamp and a crate
    for (x, y, s) in ((1.08, -1.02, 1.0), (0.74, -1.14, 0.8), (-1.10, 0.98, 0.9)):
        jar = lathe([(0.10 * s, 0.0), (0.17 * s, 0.10 * s), (0.16 * s, 0.26 * s), (0.08 * s, 0.34 * s), (0.10 * s, 0.38 * s)], sides=10, cap_bottom=True, cap_top=False)
        grad_z(jar, P["plaster_lo"], P["plaster"])
        a.add(jar, "base", "root", T(x, y, 0.0), smooth=50)
        a.add(lathe([(0.0, 0.0), (0.085 * s, 0.0)], sides=10, cap_top=False, cap_bottom=False, color=P["aether"]), "glow", "root", T(x, y, 0.36 * s), smooth=60)
    lamp_post(a, T(-1.16, -1.06, 0), h=0.95)
    a.add(crate(0.30, 5), "base", "root", T(1.12, 1.00, 0) @ R('Z', 24), smooth=30)
    add_barrel(a, T(-0.74, 1.16, 0), 0.15, 0.32, seed=4)
    return a.finish()


# ----------------------------------------------------------------------------- Aether Cistern (3 x 3): stores Aether
def build_aether_cistern():
    """A fat round tank of stone staves bound with bronze hoops, under a low clay cap. Three glowing gauge windows
    climb the front (nodes fill_1 to fill_3, shown by how full the store is)."""
    a = Asset("aether_cistern", (3, 3), "economy")
    stone_ring(a, 1.30, 15, 0.40, 0.36, seed=81)
    stone_ring(a, 1.18, 14, 0.30, 0.28, z=0.36, seed=82, phase=13)
    prof = _resample([(1.02, 0.30), (1.10, 0.80), (1.12, 1.30), (1.04, 1.80), (0.94, 2.06)], 12)
    body = lathe(prof, sides=20, square=0.10, cap_top=True, cap_bottom=False)
    grad_z(body, P["plaster_lo"], P["plaster"])
    mottle(body, 0.07, 1.8, 21, hue=P["stone"])
    wobble(body, 0.014, 0.9, 5)
    a.add(body, "base", smooth=50)
    accent_stones(a, lambda z: _radius_at(prof, z), 0.75, 1.90, 14, seed=18)
    for z in (0.86, 1.48, 2.00):   # bronze hoops
        rr = _radius_at(prof, z)
        hoop = lathe([(rr, z), (rr + 0.05, z + 0.02), (rr + 0.05, z + 0.11), (rr, z + 0.13)], sides=20, square=0.10, cap_top=False, cap_bottom=False, color=P["bronze"])
        grad_z(hoop, P["bronze_lo"], P["bronze_hi"])
        a.add(hoop, "metal", smooth=40)
    # low clay cap with a bronze finial ring and an Aether bead
    cap = cap_roof(1.26, 0.92, rows=5, lap=0.04, flare=0.20, sides=20, seed=22, power=1.3)
    a.add(cap, _SP.ROOF_ROLE, "root", T(0, 0, 2.04), smooth=45)
    a.add(lathe([(0.10, 0.0), (0.13, 0.05), (0.05, 0.20), (0.0, 0.26)], sides=8, color=P["bronze"]), "metal", "root", T(0, 0, 2.92), smooth=40)
    a.add(torus(0.17, 0.025, n=14, m=5, color=P["bronze_hi"]), "metal", "root", T(0, 0, 3.26) @ R('X', 90), smooth=60)
    a.add(icosphere(0.075, 2, color=P["aether"]), "glow", "root", T(0, 0, 3.26), smooth=60)
    # gauge: a timber frame up the front with three windows that light as the store fills
    for sx in (-1, 1):
        a.add(_timber(beam((sx * 0.24, -1.06, 0.60), (sx * 0.22, -1.11, 2.00), 0.07, 0.07, 0.015)), "base")
    for k, z in enumerate((0.74, 1.16, 1.58)):
        rr = _radius_at(prof, z + 0.16)
        nd = a.node(f"fill_{k + 1}", (0, 0, 0))
        pane = box(0.34, 0.035, 0.32, bevel=0.01, seg=1)
        grad_z(pane, P["aether_dk"], P["aether_core"] if k == 2 else P["aether"])
        a.add(pane, "glow", nd, T(0, -rr - 0.045, z), smooth=None)
        a.add(_timber(beam((-0.25, -rr - 0.06, z - 0.03), (0.25, -rr - 0.06, z - 0.03), 0.05, 0.06, 0.012)), "base")
    a.add(_timber(beam((-0.25, -1.10, 1.96), (0.25, -1.10, 1.96), 0.05, 0.06, 0.012)), "base")
    # outlet pipe and tap on the right, with a filling jar
    pipe = sweep(_bezier((1.02, -0.30, 0.72), (1.34, -0.42, 0.74), (1.30, -0.46, 0.44), 7), sec_circle(0.05, 7), color=P["bronze"])
    grad_z(pipe, P["bronze_lo"], P["bronze_hi"])
    a.add(pipe, "metal", smooth=60)
    jar = lathe([(0.11, 0.0), (0.18, 0.11), (0.17, 0.28), (0.09, 0.36), (0.11, 0.40)], sides=10, cap_bottom=True, cap_top=False)
    grad_z(jar, P["plaster_lo"], P["plaster"])
    a.add(jar, "base", "root", T(1.30, -0.47, 0.0), smooth=50)
    a.add(lathe([(0.0, 0.0), (0.09, 0.0)], sides=10, cap_top=False, cap_bottom=False, color=P["aether"]), "glow", "root", T(1.30, -0.47, 0.38), smooth=60)
    # ladder on the left and a team banner at the back
    for dx in (-0.14, 0.14):
        a.add(_timber(beam((-1.30 + dx * 0.2, 0.36 + dx, 0.0), (-1.02 + dx * 0.2, 0.30 + dx, 2.02), 0.045, 0.045, 0.01)), "base")
    for j in range(6):
        t = 0.12 + 0.15 * j
        x = -1.30 + 0.28 * t
        a.add(_timber(beam((x - 0.03, 0.22, 2.02 * t), (x + 0.03, 0.50, 2.02 * t), 0.035, 0.035, 0.008)), "base")
    a.add(_timber(beam((-0.26, 1.16, 1.96), (0.26, 1.16, 1.96), 0.05, 0.05, 0.01)), "base")
    a.add(banner(0.40, 1.10, wave=0.05, split=True, nx=4, ny=8, seed=6), "team", "root", T(0, 1.17, 1.95) @ R('Z', 180), smooth=60)
    add_barrel(a, T(1.10, 1.02, 0), 0.17, 0.36, seed=7)
    add_barrel(a, T(0.82, 1.20, 0), 0.14, 0.30, seed=8)
    return a.finish()


# ----------------------------------------------------------------------------- Shard Reliquary (2 x 2): stores Starshards
def build_shard_reliquary():
    """The prize target: a tall shrine. Four stone piers carry a pointed clay cap, and inside, behind bronze rings,
    floats a cluster of Starshards (node "crystal", bobs). More shards stand on the plinth as the store fills
    (nodes fill_1 to fill_3)."""
    a = Asset("shard_reliquary", (2, 2), "economy")
    rnd = random.Random(91)
    stone_rect(a, 1.84, 1.84, 0.30, 0.34, seed=91, block=0.42)
    stone_rect(a, 1.50, 1.50, 0.26, 0.28, z=0.28, seed=92, block=0.38)
    floor = box(1.20, 1.20, 0.06, bevel=0.01, seg=1, z0=0.50)
    tint(floor, P["stone_hi"])
    mottle(floor, 0.08, 2.0, 3, hue=P["stone_cool"])
    a.add(floor, "base", smooth=30)
    # four leaning stone piers with bronze collars
    zt = 2.20
    for sx in (-1, 1):
        for sy in (-1, 1):
            path = _bezier((sx * 0.66, sy * 0.66, 0.50), (sx * 0.80, sy * 0.80, 1.40), (sx * 0.52, sy * 0.52, zt), 9)
            pier = sweep(path, sec_rect(0.26, 0.26, 0.06), scale=lambda t: 1.0 - 0.30 * t, up=(sx, -sy, 0))
            densify(pier, 0.3)
            grad_z(pier, P["stone"], P["stone_hi"])
            mottle(pier, 0.09, 1.9, 30 + sx + 2 * sy, hue=P["stone_cool"])
            a.add(pier, "base", smooth=42)
            a.add(torus(0.17, 0.03, n=10, m=5, color=P["bronze"]), "metal", "root", T(sx * 0.745, sy * 0.745, 1.22), smooth=60)
    ringb = _timber(lathe([(0.62, zt - 0.04), (0.84, zt), (0.84, zt + 0.10), (0.62, zt + 0.12)], sides=4, cap_top=True, cap_bottom=True))
    a.add(ringb, "base", "root", R('Z', 45), smooth=30)
    cap = cap_roof(0.98, 1.36, rows=6, lap=0.04, flare=0.22, sides=16, seed=28, power=1.5)
    a.add(cap, _SP.ROOF_ROLE, "root", T(0, 0, zt + 0.10), smooth=45)
    a.add(lathe([(0.07, 0.0), (0.10, 0.04), (0.04, 0.18), (0.0, 0.30)], sides=8, color=P["bronze"]), "metal", "root", T(0, 0, zt + 1.40), smooth=40)
    star = crystal(0.09, 0.34, sides=5, seed=3, color_lo=P["shard"], color_hi=P["shard_hi"])
    a.add(star, "crystal", "root", T(0, 0, zt + 1.66), smooth=None)
    # ---- the floating shard cluster in two bronze rings
    zc = 1.36
    a.node("crystal", (0, 0, zc))
    main = crystal(0.24, 1.10, sides=6, tip=0.36, base_tip=0.30, seed=11, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
    mottle(main, 0.20, 1.6, 3, hue=P["shard_pink"])
    a.add(main, "crystal", "crystal", T(0, 0, zc - 0.55), smooth=None)
    for i in range(4):
        k = rnd.uniform(0.40, 0.62)
        sh = crystal(0.24 * k, 1.10 * k, sides=rnd.choice((5, 6)), seed=40 + i, color_lo=P["shard_lo"], color_hi=P["shard_hi"])
        a.add(sh, "crystal", "crystal", R('Z', 90 * i + rnd.uniform(-20, 20)) @ T(0.16, 0, zc - 0.36 + rnd.uniform(-0.1, 0.2)) @ R('Y', rnd.uniform(16, 30)), smooth=None)
    for tilt, rr in ((20, 0.50), (-58, 0.46)):
        ring = torus(rr, 0.024, n=22, m=5, color=P["bronze"])
        grad_z(ring, P["bronze_lo"], P["bronze_hi"])
        a.add(ring, "metal", "crystal", T(0, 0, zc) @ R('X', tilt), smooth=60)
    # ---- fill shards standing on the plinth corners, shown by how full the store is
    spots = (((-0.42, -0.50), (0.44, -0.48)), ((-0.50, 0.40), (0.50, 0.44)), ((0.0, -0.56), (0.02, 0.54), (-0.56, -0.04)))
    for k, group in enumerate(spots):
        nd = a.node(f"fill_{k + 1}", (0, 0, 0))
        for j, (x, y) in enumerate(group):
            crystal_cluster(a, T(x, y, 0.54), n=3, r=0.055, h=0.30 + 0.06 * k, spread=0.07, seed=60 + 7 * k + j, node=nd)
    # team banners on two sides and a pair of Aether lamps at the steps
    for ang in (90, -90):
        Mz = R('Z', ang)
        a.add(_timber(beam((-0.22, -0.90, zt - 0.02), (0.22, -0.90, zt - 0.02), 0.045, 0.045, 0.01)), "base", "root", Mz)
        a.add(banner(0.34, 0.86, wave=0.04, split=True, nx=3, ny=6, seed=ang), "team", "root", Mz @ T(0, -0.91, zt - 0.03), smooth=60)
    for sx in (-1, 1):
        lamp_post(a, T(sx * 0.82, -0.96, 0), h=0.70)
    return a.finish(ao_dist=1.4)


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
    ("    \"war_hall\": build_war_hall,\n}", "    \"war_hall\": build_war_hall,\n    \"aether_well\": build_aether_well,\n    \"aether_cistern\": build_aether_cistern,\n    \"shard_reliquary\": build_shard_reliquary,\n}"),
])
print("economy buildings added")
