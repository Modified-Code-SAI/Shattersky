"""One-off patch: style B trees. Leaning trunks carrying a few broad, flat-topped pads of dark foliage, like the
wind-shaped trees in the reference painting. Also cheaper than the blob trees (about 1,500 triangles). Greens darker."""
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


TREE = '''def build_layer_tree(seed=0, h=3.5):
    """Style B tree: a leaning trunk carrying a few broad, flat-topped pads of foliage, like a wind-shaped cedar."""
    a = Asset(f"tree_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    lx, ly = rnd.uniform(-0.35, 0.35), rnd.uniform(-0.35, 0.35)
    path = [Vector((lx * t * t, ly * t * t + 0.05 * math.sin(t * 5), h * 0.78 * t)) for t in (i / 7 for i in range(8))]
    trunk = sweep(path, sec_circle(1.0, 7), scale=lambda t: 0.17 * (1 - 0.6 * t) * h / 3.5, cap=True)
    grad_z(trunk, P["bark_lo"], P["bark"])
    a.add(trunk, "base", smooth=60)
    n = rnd.randint(3, 5)
    for i in range(n):
        t = 0.45 + 0.55 * i / (n - 1)
        base = path[min(7, int(t * 7))]
        ang = rnd.uniform(0, 2 * math.pi)
        off = (1 - t) * h * 0.30 + rnd.uniform(0, 0.15) * h
        rr = h * (0.30 - 0.10 * t) * rnd.uniform(0.9, 1.2)
        cx, cy = base.x + math.cos(ang) * off, base.y + math.sin(ang) * off
        cz = h * (0.50 + 0.42 * t)
        if off > 0.25:
            mid = Vector(((base.x + cx) / 2, (base.y + cy) / 2, (base.z + cz) / 2))
            br = sweep([base, mid, Vector((cx, cy, cz - rr * 0.15))], sec_circle(1.0, 5),
                       scale=lambda u: 0.07 * (1 - 0.5 * u) * h / 3.5, cap=True)
            grad_z(br, P["bark_lo"], P["bark"])
            a.add(br, "base", smooth=60)
        pad = blob(rr, seed * 31 + i, squash=(1.0, rnd.uniform(0.8, 1.0), 0.34), rough=0.22, sub=2)
        pl = lay(pad)
        for v in pad.verts:
            u = (v.co.z / (rr * 0.34) + 1) / 2
            c = mix(P["leaf_shade"], P["leaf_lo"], min(1.0, u * 1.5)) if u < 0.6 else mix(P["leaf_lo"], P["leaf"], (u - 0.6) / 0.4)
            v[pl] = (c[0], c[1], c[2], 1.0)
        a.add(pad, "base", "root", T(cx, cy, cz) @ R('Z', rnd.uniform(0, 360)), smooth=80)
    return a.finish(ao_strength=0.6, edges=False, ao_dist=1.8)


def build_cloud_tree(seed=0, h=2.6, blossom=False, leafy=False):
    """Round storybook tree: bent trunk and a canopy of soft blobs."""
    if leafy and not blossom:
        return build_layer_tree(seed, h)
'''
patch("sky_island.py", [
    ("def build_cloud_tree(seed=0, h=2.6, blossom=False, leafy=False):\n    \"\"\"Round storybook tree: bent trunk and a canopy of soft blobs.\"\"\"\n", TREE),
])
patch("sky_kit.py", [
    ("ROLE_GRADE = {\"foliage\": (0.40, 0.52, 0.30),", "ROLE_GRADE = {\"foliage\": (0.30, 0.41, 0.20),"),
])
print("style B trees added")
