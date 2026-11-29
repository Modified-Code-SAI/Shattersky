"""One-off patch: style B pass 3. Natural clay roofs (team colour moves to banners, shields and caps), a wooded
rocky island around the stronghold, calmer colour and a wider camera."""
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


patch("sky_kit.py", [
    ("\"timber\", \"stone\", \"foliage\"]", "\"timber\", \"stone\", \"foliage\", \"roof\"]"),
    ("\"foliage\": (\"grass\", 2.4, 0.55)}", "\"foliage\": (\"grass\", 2.4, 0.55),\n            \"roof\": (\"roof\", 1.1, 1.0)}\nROOF_COLOR = (0.46, 0.105, 0.045)   # fired clay, linear (about #B4573A)"),
    ("        albedo = _mixc(nt, 'MULTIPLY', albedo, info.outputs[\"Color\"])\n    m.use_backface_culling = False\n    m[\"sky_toon\"] = 1\n    if role == \"glow\":",
     "        albedo = _mixc(nt, 'MULTIPLY', albedo, info.outputs[\"Color\"])\n    if role == \"roof\":   # roof tiles are painted as grey values; style B fires them as natural clay\n        albedo = _mixc(nt, 'MULTIPLY', albedo, ROOF_COLOR)\n    m.use_backface_culling = False\n    m[\"sky_toon\"] = 1\n    if role == \"glow\":"),
])
patch("sky_parts.py", [
    ("ROOF_DETAIL = 1.0\n", "ROOF_DETAIL = 1.0\n# Material role of roof tiles: \"team\" (storybook look: roofs carry the team colour) or \"roof\" (style B: clay).\nROOF_ROLE = \"team\"\n"),
    ("        asset.add(bm, role, node, M, smooth=None)", "        asset.add(bm, ROOF_ROLE if role == \"team\" else role, node, M, smooth=None)"),
])
patch("sky_buildings.py", [
    ("def _resample(profile, n):", "import sky_parts as _SP  # noqa: E402  (read ROOF_ROLE at build time)\n\n\ndef _resample(profile, n):"),
    ("    a.add(cap, \"team\", \"root\", T(0, 0, zc + 0.06), smooth=45)", "    a.add(cap, _SP.ROOF_ROLE, \"root\", T(0, 0, zc + 0.06), smooth=45)"),
])
WOODS = '''    if rich:  # style B: a wooded, rocky island around the stronghold
        vr = random.Random(21)
        x0, y0, x1, y1 = WALL_RECT
        count = 0
        tries = 0
        while count < 34 and tries < 800:
            tries += 1
            ang = vr.uniform(0, 2 * math.pi)
            r = vr.uniform(12.5, 21.0)
            x, y = math.cos(ang) * r, math.sin(ang) * r
            if x0 - 1.5 < x < x1 + 2.5 and y0 - 1.5 < y < y1 + 2.5:
                continue
            if x < -6 and y < -6 and vr.random() < 0.75:
                continue  # keep the camera side fairly open
            tr = I.build_cloud_tree(seed=100 + count, h=vr.uniform(3.0, 5.2), blossom=False, leafy=True)
            tr.location = (x, y, 0)
            count += 1
        for i in range(46):
            ang = vr.uniform(0, 2 * math.pi)
            r = vr.uniform(11.0, 22.0)
            x, y = math.cos(ang) * r, math.sin(ang) * r
            if x0 - 1.0 < x < x1 + 2.0 and y0 - 1.0 < y < y1 + 2.0:
                continue
            if i % 2:
                ob = I.build_rock(seed=300 + i, r=vr.uniform(0.5, 1.5), smooth=50, sub=3)
            else:
                ob = I.build_bush(seed=300 + i, r=vr.uniform(0.4, 0.8))
            ob.location = (x, y, 0)
    # waterfalls
    falls = []'''
patch("compose_corner.py", [
    ("    SP.ROOF_DETAIL = 1.7 if rich else 1.0\n", "    SP.ROOF_DETAIL = 1.7 if rich else 1.0\n    SP.ROOF_ROLE = \"roof\" if rich else \"team\"\n"),
    ("bloom_strength=0.30, bloom_threshold=2.4, exposure=0.35, saturation=1.22)", "bloom_strength=0.30, bloom_threshold=2.4, exposure=0.2, saturation=1.05)"),
    ("    # waterfalls\n    falls = []", WOODS),
    ("SHOTS = {\n", "SHOTS = {\n    \"bwide\": ((-33.0, -28.0, 17.0), (1.5, 0.0, 1.0), 44.0),\n"),
])
print("style B pass 3 added")
