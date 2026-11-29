"""One-off patch: taller walls. About 2.3 m to the wall top with battlements, posts 2.9 m, gate arch 3.1 m."""
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "sky_buildings.py")
s = open(p, encoding="utf-8").read()
i0 = s.index("def build_wall_post():")
i1 = s.index("# ----------------------------------------------------------------------------- Bolt Turret (2 x 2)")
NEW = '''WALL_COURSES = (0.60, 0.56, 0.54, 0.52)   # stone course heights: the wall top is about 2.2 m, above every troop


def build_wall_post():
    a = Asset("wall_post", (1, 1), "wall")
    rnd = random.Random(3)
    z = 0.0
    for sx, sz in ((0.72, 0.60), (0.66, 0.56), (0.64, 0.54), (0.62, 0.52), (0.62, 0.44)):
        st = stone_block(sx, sx, sz, rnd, "stone", "stone_hi", seg=2, bevel=0.18)
        a.add(st, "base", "root", T(0, 0, z) @ R('Z', rnd.uniform(-4, 4)), smooth=32)
        z += sz - 0.015
    slab = stone_block(0.76, 0.76, 0.15, rnd, "stone_hi", "stone_hi", seg=1, bevel=0.3)
    a.add(slab, "base", "root", T(0, 0, z), smooth=32)
    z += 0.14
    cap = lathe([(0.30, 0.0), (0.32, 0.03), (0.10, 0.20), (0.0, 0.26)], sides=4, phase=math.pi / 4, cap_bottom=True, cap_top=False)
    grad_z(cap, (0.80, 0.80, 0.82), (1, 1, 1))
    a.add(cap, "team", "root", T(0, 0, z), smooth=None)
    knob = icosphere(0.055, 1, color=P["bronze_hi"])
    a.add(knob, "metal", "root", T(0, 0, z + 0.27), smooth=60)
    return a.finish()


def _wall_run(a, rnd, x0, x1, merlon=True):
    """Courses of running-bond blocks between x0 and x1, a cap slab and one battlement block."""
    z = 0.0
    length = x1 - x0
    for k, h in enumerate(WALL_COURSES):
        thick = 0.50 - 0.02 * k
        if length > 0.6 and k % 2 == 1:
            cuts = (x0, x0 + length * 0.25, x0 + length * 0.75, x1)
        elif length > 0.6:
            cuts = (x0, x0 + length * 0.5, x1)
        else:
            cuts = (x0, x1)
        for c0, c1 in zip(cuts[:-1], cuts[1:]):
            st = stone_block((c1 - c0) * 0.98, thick, h, rnd, seg=2, bevel=0.2)
            a.add(st, "base", "root", T((c0 + c1) / 2, rnd.uniform(-0.01, 0.01), z) @ R('Z', rnd.uniform(-1.5, 1.5)), smooth=32)
        z += h - 0.015
    slab = stone_block(length * 0.99, 0.56, 0.13, rnd, "stone_hi", "stone_hi", seg=1, bevel=0.3)
    a.add(slab, "base", "root", T((x0 + x1) / 2, 0, z), smooth=32)
    z += 0.12
    if merlon:
        m = stone_block(min(0.36, length * 0.8), 0.50, 0.34, rnd, "stone", "stone_hi", seg=2, bevel=0.2)
        a.add(m, "base", "root", T(x0 + min(0.25, length / 2), 0, z), smooth=32)


def build_wall_straight():
    """One full tile of wall running along X. Used where a wall tile has exactly two opposite neighbours."""
    a = Asset("wall_straight", (1, 1), "wall")
    _wall_run(a, random.Random(5), -0.5, 0.5)
    return a.finish()


def build_wall_arm():
    """Stub from a post to the tile edge (+X side). Place one per neighbouring wall tile, rotated."""
    a = Asset("wall_arm", (1, 1), "wall")
    _wall_run(a, random.Random(9), 0.23, 0.5, merlon=False)
    return a.finish()


def build_wall_gate():
    """Gate tile: wall runs along X, units pass along Y. Team curtain shows whose gate it is."""
    a = Asset("wall_gate", (1, 1), "wall")
    rnd = random.Random(21)
    top = 0.0
    for sx in (-1, 1):
        z = 0.0
        for w, h in ((0.26, 0.62), (0.24, 0.58), (0.24, 0.56), (0.23, 0.54), (0.23, 0.50)):
            st = stone_block(w, 0.56, h, rnd, seg=2, bevel=0.2)
            a.add(st, "base", "root", T(sx * 0.375, 0, z) @ R('Z', rnd.uniform(-3, 3)), smooth=32)
            z += h - 0.015
        top = z
    arch = _timber(beam((-0.5, 0, top + 0.02), (0.5, 0, top + 0.02), 0.56, 0.20, 0.03, sag=0.12, color=P["timber"], up=(0, 0, 1)))
    a.add(arch, "base")
    a.add(banner(0.44, 0.70, wave=0.03, split=True, nx=3, ny=5, seed=2), "team", "root", T(0, -0.30, top + 0.04), smooth=60)
    a.add(banner(0.44, 0.70, wave=0.03, split=True, nx=3, ny=5, seed=5), "team", "root", R('Z', 180) @ T(0, -0.30, top + 0.04), smooth=60)
    for sx in (-1, 1):
        a.add(icosphere(0.07, 2, color=P["aether"]), "glow", "root", T(sx * 0.375, 0, top + 0.34), smooth=60)
    return a.finish()


'''
open(p, "w", encoding="utf-8", newline="\n").write(s[:i0] + NEW + s[i1:])
print("walls rebuilt taller")
