"""One-off patch: style B, third measured pass. Waterfalls were flat pale sheets: now turquoise with white streaks.
Tree trunks were near-black sticks: now thicker, mid-brown bark. Floating islets take the painting's beige rock
instead of dark brown. The lawn gets soft low mounds of meadow so it is not one empty plane."""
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


TUSSOCK = '''def build_tussock(seed=0, r=0.4, ground=None):
    """Style B ground cover: a low, soft mound of meadow, a little lighter on top, that melts into the lawn."""
    a = Asset(f"tussock_{seed}", (1, 1), "prop")
    rnd = random.Random(seed)
    g = ground if ground is not None else P["grass"]
    top = mix(g, P["grass_hi"], 0.55)
    for i in range(rnd.randint(2, 3)):
        rr = r * (1.0 if i == 0 else rnd.uniform(0.5, 0.75))
        zs = rnd.uniform(0.38, 0.50)
        b = blob(rr, seed * 9 + i, squash=(1.0, rnd.uniform(0.8, 1.0), zs), rough=0.14, sub=2)
        bmesh.ops.delete(b, geom=[f for f in b.faces if max(v.co.z for v in f.verts) < -0.05 * rr], context='FACES')
        bl = lay(b)
        for v in b.verts:
            c = mix(g, top, max(0.0, min(1.0, v.co.z / (rr * zs))))
            v[bl] = (c[0], c[1], c[2], 1.0)
        ang = rnd.uniform(0, 2 * math.pi)
        d = 0.0 if i == 0 else r * rnd.uniform(0.6, 0.9)
        a.add(b, "foliage", "root", T(math.cos(ang) * d, math.sin(ang) * d, rr * 0.05), smooth=80)
    return a.finish(ao=False, edges=False)


def build_bush(seed=0, r=0.32):
'''

patch("sky_island.py", [
    ("B_LEAF = [K.hx(\"#333F1B\"), K.hx(\"#47531F\"), K.hx(\"#6B7430\"), K.hx(\"#8A9139\")]\n",
     "B_LEAF = [K.hx(\"#333F1B\"), K.hx(\"#47531F\"), K.hx(\"#6B7430\"), K.hx(\"#8A9139\")]\n"
     "B_BARK = [K.hx(\"#4A3626\"), K.hx(\"#75573C\")]                    # trunk foot to branch tips\n"
     "B_WATER = [K.hx(\"#3FA898\"), K.hx(\"#9ADBCF\"), K.hx(\"#EEF7F0\")]   # turquoise water, its highlight, foam\n"
     "B_CLIFF = [K.hx(\"#C4AD8C\"), K.hx(\"#A8927A\"), K.hx(\"#857362\"), K.hx(\"#665A52\")]   # beige rock, top to deep underside\n"),
    # waterfall
    ("    nx = 6\n    total = len(path)\n", "    nx = 10 if K.SOFT else 6\n    total = len(path)\n"),
    ("            c = mix(P[\"water\"], P[\"water_hi\"], 0.25 + 0.5 * abs(math.sin(j * 1.7 + i * 2.1)))\n"
     "            if abs(u) > 0.38:\n"
     "                c = mix(c, P[\"foam\"], 0.75)\n"
     "            if falling:\n"
     "                c = mix(c, P[\"foam\"], min(1.0, 0.25 + ((j - 8) / 14) ** 1.3))\n",
     "            if K.SOFT:   # style B: turquoise water, the fall streaked with white instead of one pale sheet\n"
     "                c = mix(B_WATER[0], B_WATER[1], 0.2 + 0.4 * abs(math.sin(j * 1.7 + i * 2.1)))\n"
     "                if abs(u) > 0.40:\n"
     "                    c = mix(c, B_WATER[2], 0.6)\n"
     "                if falling:\n"
     "                    streak = 0.5 + 0.5 * math.sin(i * 2.9 + 1.3 * math.sin(j * 0.9 + i))\n"
     "                    c = mix(c, B_WATER[2], min(0.9, 0.10 + 0.55 * streak + 0.30 * ((j - 8) / 14) ** 1.5))\n"
     "            else:\n"
     "                c = mix(P[\"water\"], P[\"water_hi\"], 0.25 + 0.5 * abs(math.sin(j * 1.7 + i * 2.1)))\n"
     "                if abs(u) > 0.38:\n"
     "                    c = mix(c, P[\"foam\"], 0.75)\n"
     "                if falling:\n"
     "                    c = mix(c, P[\"foam\"], min(1.0, 0.25 + ((j - 8) / 14) ** 1.3))\n"),
    ("        c = mix(P[\"water_dk\"], P[\"water\"], rad / 1.25)\n        if rad > 1.1:\n            c = mix(c, P[\"foam\"], 0.6)\n",
     "        if K.SOFT:\n"
     "            c = mix(K.hx(\"#2A7F78\"), B_WATER[0], rad / 1.25)\n"
     "            if rad > 1.1:\n"
     "                c = mix(c, B_WATER[2], 0.5)\n"
     "        else:\n"
     "            c = mix(P[\"water_dk\"], P[\"water\"], rad / 1.25)\n"
     "            if rad > 1.1:\n"
     "                c = mix(c, P[\"foam\"], 0.6)\n"),
    # bushes: less yellow on top in style B; tussocks before them
    ("def build_bush(seed=0, r=0.32):\n", TUSSOCK),
    ("        grad_z(b, P[\"leaf_lo\"], mix(P[\"leaf\"], P[\"leaf_hi\"], rnd.random()))\n",
     "        grad_z(b, P[\"leaf_lo\"], mix(P[\"leaf\"], P[\"leaf_hi\"], rnd.random() * (0.45 if K.SOFT else 1.0)))\n"),
    # layered tree trunk and branches: thicker, mid-brown, final colours
    ("    trunk = sweep(path, sec_circle(1.0, 7), scale=lambda t: 0.17 * (1 - 0.6 * t) * h / 3.5, cap=True)\n"
     "    grad_z(trunk, P[\"bark_lo\"], P[\"bark\"])\n"
     "    a.add(trunk, \"base\", smooth=60)\n"
     "    n = rnd.randint(3, 4)\n",
     "    trunk = sweep(path, sec_circle(1.0, 7), scale=lambda t: 0.22 * (1 - 0.6 * t) * h / 3.5, cap=True)\n"
     "    grad_z(trunk, B_BARK[0], B_BARK[1])\n"
     "    a.add(trunk, \"timber\", smooth=60, grade=False)\n"
     "    n = rnd.randint(3, 4)\n"),
    ("                       scale=lambda u: 0.07 * (1 - 0.5 * u) * h / 3.5, cap=True)\n"
     "            grad_z(br, P[\"bark_lo\"], P[\"bark\"])\n"
     "            a.add(br, \"base\", smooth=60)\n",
     "                       scale=lambda u: 0.09 * (1 - 0.5 * u) * h / 3.5, cap=True)\n"
     "            grad_z(br, B_BARK[0], B_BARK[1])\n"
     "            a.add(br, \"timber\", smooth=60, grade=False)\n"),
    # islets: beige rock in final colours
    ("    stops = [(0.0, P[\"cliff_hi\"]), (0.35, P[\"cliff\"]), (0.7, P[\"cliff_lo\"]), (1.0, P[\"cliff_deep\"])]\n    for v in body.verts:\n",
     "    stops = [(0.0, P[\"cliff_hi\"]), (0.35, P[\"cliff\"]), (0.7, P[\"cliff_lo\"]), (1.0, P[\"cliff_deep\"])]\n"
     "    soft = K.SOFT   # style B: painted straight in final colours (grass graded here, rock from the painting)\n"
     "    fol = K.ROLE_GRADE[\"foliage\"]\n"
     "    if soft:\n"
     "        stops = [(0.0, B_CLIFF[0]), (0.35, B_CLIFF[1]), (0.7, B_CLIFF[2]), (1.0, B_CLIFF[3])]\n"
     "    for v in body.verts:\n"),
    ("            if d.z < 0.18:\n                c = mix(P[\"grass_lo\"], c, d.z / 0.18)\n",
     "            if d.z < 0.18:\n                c = mix(P[\"grass_lo\"], c, d.z / 0.18)\n"
     "            if soft:\n                c = (c[0] * fol[0], c[1] * fol[1], c[2] * fol[2])\n"),
    ("    a.add(body, \"base\", smooth=60 if K.SOFT else None)\n", "    a.add(body, \"base\", smooth=60 if soft else None, grade=not soft)\n"),
])

patch("compose_corner.py", [
    ("    # waterfalls\n    falls = []\n",
     "    if rich:  # soft low mounds of meadow, in loose drifts, so the lawn is not one empty plane\n"
     "        tr_ = random.Random(33)\n"
     "        count = 0\n"
     "        tries = 0\n"
     "        while count < 170 and tries < 4000:\n"
     "            tries += 1\n"
     "            ang = tr_.uniform(0, 2 * math.pi)\n"
     "            r = math.sqrt(tr_.random()) * 20.5\n"
     "            x, y = math.cos(ang) * r, math.sin(ang) * r\n"
     "            if blocked(x, y, rects, 0.45):\n"
     "                continue\n"
     "            if noise.noise(Vector((x * 0.13, y * 0.13, 41.0))) < 0.02:\n"
     "                continue\n"
     "            ob = I.build_tussock(seed=500 + count, r=tr_.uniform(0.28, 0.75), ground=I.grass_color(x, y, SEED))\n"
     "            ob.location = (x, y, 0)\n"
     "            ob.rotation_euler = (0, 0, tr_.uniform(0, 6.28))\n"
     "            count += 1\n"
     "    # waterfalls\n    falls = []\n"),
])
print("style B third pass")
