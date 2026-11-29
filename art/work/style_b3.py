"""One-off patch: model detail for style B. Finer roof tiles, leafier trees, round boulders, taller denser grass."""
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


patch("sky_parts.py", [
    ("# ----------------------------------------------------------------------------- stones",
     "# Tile density of every roof. 1.0 is the storybook look; style B uses about 1.7 for small clay tiles.\n"
     "ROOF_DETAIL = 1.0\n\n\n# ----------------------------------------------------------------------------- stones"),
    ("        rnd = random.Random(seed)\n        M = M if M is not None else T()\n        # tiles",
     "        rnd = random.Random(seed)\n        M = M if M is not None else T()\n"
     "        rows = max(2, int(round(rows * ROOF_DETAIL)))\n        n_len = max(2, int(round(n_len * ROOF_DETAIL)))\n"
     "        lap = lap / (ROOF_DETAIL ** 0.5)\n        # tiles"),
    ("    rnd = random.Random(seed)\n\n    def rr(u):",
     "    rnd = random.Random(seed)\n    rows = max(2, int(round(rows * ROOF_DETAIL)))\n    lap = lap / (ROOF_DETAIL ** 0.5)\n\n    def rr(u):"),
])
patch("sky_island.py", [
    ("def build_cloud_tree(seed=0, h=2.6, blossom=False):", "def build_cloud_tree(seed=0, h=2.6, blossom=False, leafy=False):"),
    ("    for i in range(rnd.randint(5, 7)):\n        ang = rnd.uniform(0, 2 * math.pi)\n        d = 0 if i == 0 else rnd.uniform(0.4, 0.95) * R0\n        rr = R0 * (1.0 if i == 0 else rnd.uniform(0.55, 0.85))",
     "    for i in range(rnd.randint(12, 16) if leafy else rnd.randint(5, 7)):\n        ang = rnd.uniform(0, 2 * math.pi)\n        d = 0 if i == 0 else rnd.uniform(0.4, 1.15 if leafy else 0.95) * R0\n        rr = R0 * (1.0 if i == 0 else (rnd.uniform(0.34, 0.62) if leafy else rnd.uniform(0.55, 0.85)))"),
    ("        b = blob(rr, seed * 20 + i, squash=(1, 1, 0.82), sub=3)", "        b = blob(rr, seed * 20 + i, squash=(1, 1, 0.82), rough=0.34 if leafy else 0.18, sub=3)"),
    ("def build_rock(seed=0, r=0.5):", "def build_rock(seed=0, r=0.5, smooth=None, sub=2):"),
    ("        rk = rock(r * (1.0 if i == 0 else rnd.uniform(0.4, 0.7)), seed * 7 + i, squash=(1, rnd.uniform(0.7, 1.0), rnd.uniform(0.6, 0.95)))",
     "        rk = rock(r * (1.0 if i == 0 else rnd.uniform(0.4, 0.7)), seed * 7 + i, squash=(1, rnd.uniform(0.7, 1.0), rnd.uniform(0.6, 0.95)),\n"
     "                  rough=0.22 if smooth else 0.35, sub=sub)"),
    ("        a.add(rk, \"base\", \"root\", T(math.cos(ang) * d, math.sin(ang) * d, r * 0.18), smooth=None)\n    return a.finish(ao_strength=0.5, edges=True)",
     "        a.add(rk, \"base\", \"root\", T(math.cos(ang) * d, math.sin(ang) * d, r * 0.18), smooth=smooth)\n    return a.finish(ao_strength=0.5, edges=True)"),
])
patch("compose_corner.py", [
    ("import sky_island as I  # noqa: E402", "import sky_island as I  # noqa: E402\nimport sky_parts as SP  # noqa: E402"),
    ("    K.GLOW_BOOST = 2.4 if args.look == \"dusk\" else 1.0\n",
     "    K.GLOW_BOOST = 2.4 if args.look == \"dusk\" else 1.0\n    rich = args.look == \"b\"   # style B: finer roofs, leafier trees, boulders, taller grass\n    SP.ROOF_DETAIL = 1.7 if rich else 1.0\n"),
    ("def scatter(rects, count_grass, count_flowers, draft=False):", "def scatter(rects, count_grass, count_flowers, draft=False, tall_k=1.0):"),
    ("h=0.085 * tall * rnd.uniform(0.7, 1.35), spread=0.10)", "h=0.085 * tall_k * tall * rnd.uniform(0.7, 1.35), spread=0.10 * tall_k ** 0.5)"),
    ("    scatter(rects, 9000 if args.draft else 34000, 900 if args.draft else 2600, args.draft)",
     "    scatter(rects, 9000 if args.draft else (48000 if rich else 34000), 900 if args.draft else 2600, args.draft, tall_k=1.7 if rich else 1.0)"),
    ("        tr = I.build_cloud_tree(seed=i, h=rnd.uniform(2.4, 3.6), blossom=(i % 4 == 0))",
     "        tr = I.build_cloud_tree(seed=i, h=rnd.uniform(2.4, 3.6) * (1.25 if rich else 1.0), blossom=(i % 4 == 0), leafy=rich)"),
    ("        ob = I.build_bush(seed=i, r=rnd.uniform(0.22, 0.42)) if i % 3 else I.build_rock(seed=i, r=rnd.uniform(0.3, 0.7))",
     "        if i % 3:\n            ob = I.build_bush(seed=i, r=rnd.uniform(0.22, 0.42))\n        else:\n"
     "            ob = I.build_rock(seed=i, r=rnd.uniform(0.3, 0.7) * (1.6 if rich else 1.0), smooth=50 if rich else None, sub=3 if rich else 2)"),
    ("        tr = I.build_cloud_tree(seed=40 + i, h=min(4.5, r * 1.1), blossom=(i % 3 == 1))",
     "        tr = I.build_cloud_tree(seed=40 + i, h=min(4.5, r * 1.1), blossom=(i % 3 == 1), leafy=rich)"),
])
print("style B detail added")
