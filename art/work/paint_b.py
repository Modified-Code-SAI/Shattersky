"""One-off patch: style B by the numbers.

Measured against the reference painting (scripts/sample_colors.py, scripts/measure_roles.py): grass and canopies were
too blue-green and dark, roofs too brown, the sky too blue, clouds grey and hard-edged. This patch:
- sets the surface grades from measurements (grade = target colour / average painted colour) and bakes them into the
  vertex colours (BAKE_GRADE), because the game reads only COLOR_0;
- adds soft painted weathering (moss creeping up from the ground, broad washes of tone);
- rebuilds the style B tree canopies as lumpy clusters in the painting's olive greens;
- makes natural forms smooth (SOFT), grass blades few and soft, clouds bright and without self-shadow facets.
"""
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


BAKE = '''AUTO_SURFACE = True
BAKE_GRADE = False   # style B: multiply the colour grade into the vertex colours (the game reads only COLOR_0)
WEATHER = 0.0        # style B: strength (0..1) of the painted weathering on built things
SOFT = False         # style B: natural forms are rounded and smooth shaded, not faceted
MOSS = (0.115, 0.135, 0.030)   # dull olive moss, linear


def bake_grade(bm, role, M=None, weather=0.0):
    """Style B: multiply the surface grade into the painted colours and add soft weathering.

    Weathering is paint only (no extra triangles): broad washes of tone, and damp moss creeping up from the ground.
    Positions are taken in asset space (after M), so the moss line follows the ground whatever the part's pose.
    """
    g = ROOF_COLOR if role == "roof" else ROLE_GRADE.get(role)
    if g is None:
        return bm
    layer = lay(bm)
    worn = weather > 0.0 and role in ("stone", "timber", "roof", "base")
    for v in bm.verts:
        c = v[layer]
        r, gg, b = c[0] * g[0], c[1] * g[1], c[2] * g[2]
        if worn:
            p = M @ v.co if M is not None else v.co
            wash = 1.0 + 0.11 * weather * noise.noise(p * 0.85 + Vector((3.1, 7.7, 1.3)))
            r, gg, b = r * wash, gg * wash, b * wash
            if role == "roof":   # older, darker tiles in soft patches
                k = max(0.0, noise.noise(p * 0.7 + Vector((11.0, 2.0, 5.0))) - 0.25) * 0.8 * weather
                r, gg, b = r * (1 - 0.30 * k), gg * (1 - 0.32 * k), b * (1 - 0.26 * k)
            else:
                k = max(0.0, 1.0 - max(0.0, p.z) / 0.55) ** 1.5 * (0.55 + 0.45 * noise.noise(Vector((p.x * 1.4, p.y * 1.4, 4.0))))
                k = max(0.0, min(1.0, k)) * weather * (0.28 if role == "timber" else 0.42)
                r, gg, b = r + (MOSS[0] - r) * k, gg + (MOSS[1] - gg) * k, b + (MOSS[2] - b) * k
        v[layer] = (r, gg, b, c[3])
    return bm
'''

TREE_OLD_START = "    n = rnd.randint(3, 5)\n    for i in range(n):\n        t = 0.45 + 0.55 * i / (n - 1)\n"
TREE_OLD_PAD = '''        pad = blob(rr, seed * 31 + i, squash=(1.0, rnd.uniform(0.8, 1.0), 0.34), rough=0.22, sub=2)
        pl = lay(pad)
        for v in pad.verts:
            u = (v.co.z / (rr * 0.34) + 1) / 2
            c = mix(P["leaf_shade"], P["leaf_lo"], min(1.0, u * 1.5)) if u < 0.6 else mix(P["leaf_lo"], P["leaf"], (u - 0.6) / 0.4)
            v[pl] = (c[0], c[1], c[2], 1.0)
        a.add(pad, "base", "root", T(cx, cy, cz) @ R('Z', rnd.uniform(0, 360)), smooth=80)
    return a.finish(ao_strength=0.6, edges=False, ao_dist=1.8)
'''
TREE_NEW_PAD = '''        # a pad is a low cluster of soft clumps: one broad centre and a ring of smaller ones, so the outline is lumpy
        ysq = rnd.uniform(0.8, 1.0)
        spin = rnd.uniform(0, 2 * math.pi)
        nclump = rnd.randint(5, 6)
        for j in range(nclump):
            if j == 0:
                ox, oy, oz, cr = 0.0, 0.0, 0.10 * rr, rr * 0.66
            else:
                a2 = spin + 2 * math.pi * (j - 1) / (nclump - 1) + rnd.uniform(-0.35, 0.35)
                d2 = rr * rnd.uniform(0.48, 0.72)
                ox, oy, oz, cr = math.cos(a2) * d2, math.sin(a2) * d2 * ysq, rnd.uniform(-0.08, 0.05) * rr, rr * rnd.uniform(0.34, 0.50)
            zsq = rnd.uniform(0.42, 0.56)
            cl = blob(cr, seed * 131 + i * 17 + j, squash=(1.0, 1.0, zsq), rough=0.16, sub=3 if j == 0 else 2)
            pl = lay(cl)
            kk = tone * rnd.uniform(0.94, 1.06)
            for v in cl.verts:
                u = (v.co.z / (cr * zsq) + 1) / 2
                if u < 0.35:
                    c = mix(B_LEAF[0], B_LEAF[1], u / 0.35)
                elif u < 0.65:
                    c = mix(B_LEAF[1], B_LEAF[2], (u - 0.35) / 0.30)
                else:
                    c = mix(B_LEAF[2], B_LEAF[3], min(1.0, (u - 0.65) / 0.35))
                v[pl] = (c[0] * kk, c[1] * kk, c[2] * kk, 1.0)
            a.add(cl, "foliage", "root", T(cx + ox, cy + oy, cz + oz), smooth=80, grade=False)
    return a.finish(ao_strength=0.5, edges=False, ao_dist=1.8)
'''

patch("sky_kit.py", [
    ("AUTO_SURFACE = True\n", BAKE),
    ("    def add(self, bm, role=\"base\", node=\"root\", M=None, smooth=38.0, free=True):\n        shade(bm, smooth)\n"
     "        if role == \"base\" and AUTO_SURFACE and len(bm.verts) > 0:\n            role = classify_surface(bm)\n",
     "    def add(self, bm, role=\"base\", node=\"root\", M=None, smooth=38.0, free=True, grade=True):\n        shade(bm, smooth)\n"
     "        if role == \"base\" and AUTO_SURFACE and len(bm.verts) > 0:\n            role = classify_surface(bm)\n"
     "        if BAKE_GRADE and grade and len(bm.verts) > 0:   # grade=False: the part is already painted in final colours\n"
     "            bake_grade(bm, role, M, WEATHER if self.kind not in (\"terrain\", \"scenery\") else 0.0)\n"),
    ("ROOF_COLOR = (0.62, 0.17, 0.065)   # warm orange-red fired clay, linear\n"
     "# Style B colour grade per surface (linear multipliers on the painted colour), matched by eye to the reference\n"
     "# painting: deep olive greens, warm beige stone, dark weathered timber.\n"
     "ROLE_GRADE = {\"foliage\": (0.26, 0.34, 0.15), \"stone\": (0.80, 0.70, 0.56), \"timber\": (0.62, 0.52, 0.44),\n",
     "# Style B colour grade per surface (linear multipliers on the painted colour). Set by measurement: grade = the\n"
     "# reference painting's mid tone for that surface / the average painted colour (scripts/measure_roles.py and\n"
     "# scripts/sample_colors.py). Roof tiles are painted as grey values and fired to salmon clay, about #c27560;\n"
     "# stone lands near #b09a7c; meadow near #717a29, a yellow olive.\n"
     "ROOF_COLOR = (0.84, 0.287, 0.175)\n"
     "ROLE_GRADE = {\"foliage\": (0.715, 0.405, 0.262), \"stone\": (0.83, 0.71, 0.55), \"timber\": (0.62, 0.52, 0.44),\n"),
    ("    if role == \"roof\":   # roof tiles are painted as grey values; style B fires them as natural clay\n",
     "    if role == \"roof\" and not BAKE_GRADE:   # roof tiles are painted as grey values; style B fires them as clay\n"),
    ("    if role in ROLE_GRADE and image is None and TEXTURE_DIR:\n",
     "    if role in ROLE_GRADE and image is None and TEXTURE_DIR and not BAKE_GRADE:\n"),
    ("\"water\": 0.25, \"cloud\": 0.45}[role]", "\"water\": 0.25, \"cloud\": 0.80 if SOFT else 0.45}[role]"),
])

patch("sky_island.py", [
    ("from sky_kit import (PAL as P,", "import sky_kit as K\nfrom sky_kit import (PAL as P,"),
    ("ISLAND_R = 22.0\n",
     "ISLAND_R = 22.0\n"
     "# Style B canopy colours, underside to sunlit top (final colours, measured from the reference painting).\n"
     "B_LEAF = [K.hx(\"#333F1B\"), K.hx(\"#47531F\"), K.hx(\"#6B7430\"), K.hx(\"#8A9139\")]\n"),
    (TREE_OLD_START, "    n = rnd.randint(3, 4)\n    tone = rnd.uniform(0.86, 1.08)   # each tree a touch lighter or darker\n    for i in range(n):\n        t = 0.45 + 0.55 * i / (n - 1)\n"),
    (TREE_OLD_PAD, TREE_NEW_PAD),
    ("    tipc = mix(P[\"grass_hi\"], P[\"leaf_hi\"], rnd.random() * 0.6)\n",
     "    tipc = mix(ground, P[\"grass_hi\"], 0.55) if K.SOFT else mix(P[\"grass_hi\"], P[\"leaf_hi\"], rnd.random() * 0.6)\n"),
    # smooth natural forms in style B: cliff, buttresses, spikes, waterfall rocks, islets
    ("    a.add(cl, \"base\", smooth=None)\n", "    a.add(cl, \"base\", smooth=55 if K.SOFT else None)\n"),
    ("R('Z', math.degrees(th)) @ T(rr * k ** 0.2, 0, z), smooth=None)", "R('Z', math.degrees(th)) @ T(rr * k ** 0.2, 0, z), smooth=55 if K.SOFT else None)"),
    ("T(math.cos(th) * d, math.sin(th) * d, ztop) @ R('X', rnd.uniform(-8, 8)), smooth=None)", "T(math.cos(th) * d, math.sin(th) * d, ztop) @ R('X', rnd.uniform(-8, 8)), smooth=55 if K.SOFT else None)"),
    ("        a.add(rk, \"base\", \"root\", T(p.x, p.y, 0.02), smooth=None)", "        a.add(rk, \"base\", \"root\", T(p.x, p.y, 0.02), smooth=55 if K.SOFT else None)"),
    ("@ T(rnd.uniform(1.35, 1.75), 0, 0), smooth=None)", "@ T(rnd.uniform(1.35, 1.75), 0, 0), smooth=55 if K.SOFT else None)"),
    ("    a.add(body, \"base\", smooth=None)\n    return a.finish(ao=True, ao_strength=0.35, edges=False, ground=False, ao_dist=1.5)",
     "    a.add(body, \"base\", smooth=60 if K.SOFT else None)\n    return a.finish(ao=True, ao_strength=0.35, edges=False, ground=False, ao_dist=1.5)"),
    ("        a.add(rk, \"base\", \"root\", T(math.cos(ang) * d, math.sin(ang) * d, r * 0.18), smooth=smooth)",
     "        a.add(rk, \"base\", \"root\", T(math.cos(ang) * d, math.sin(ang) * d, r * 0.18), smooth=smooth if smooth is not None else (50 if K.SOFT else None))"),
])

patch("compose_corner.py", [
    ("    soil = K.mix(P[\"path\"], P[\"soil\"], 0.35)\n",
     "    # with the grade baked in, the island is already in final colours, so the worn earth must be too\n"
     "    soil = K.hx(\"#8F7A55\") if K.BAKE_GRADE else K.mix(P[\"path\"], P[\"soil\"], 0.35)\n"),
    ("    a.add(field, \"base\", smooth=None)\n    fl = K.new_bm()", "    a.add(field, \"base\", smooth=80 if K.SOFT else None)\n    fl = K.new_bm()"),
    ("    root = a.finish(ao=False, edges=False)\n    return root\n",
     "    root = a.finish(ao=False, edges=False)\n"
     "    if K.SOFT:   # blades take the ground's upward normal, so they shade like the meadow instead of as dark spikes\n"
     "        try:\n"
     "            me = root.data\n"
     "            me.normals_split_custom_set_from_vertices([(0.0, 0.0, 1.0)] * len(me.vertices))\n"
     "        except Exception as e:  # noqa: BLE001\n"
     "            print(\"meadow normals:\", e)\n"
     "    return root\n"),
    ("        K.setup_world(zenith=\"#0C48B8\", horizon=\"#2F8FE6\", below=\"#57A9EE\", ambient=(0.55, 0.72, 1.0), ambient_strength=0.55)",
     "        K.setup_world(zenith=\"#0E5A9C\", horizon=\"#3D9CC4\", below=\"#6DB4CC\", ambient=(0.55, 0.72, 1.0), ambient_strength=0.55)"),
    ("    K.TEXTURE_DIR = tex_dir if (rich and os.path.isdir(tex_dir)) else \"\"\n",
     "    K.TEXTURE_DIR = tex_dir if (rich and os.path.isdir(tex_dir)) else \"\"\n"
     "    K.BAKE_GRADE = rich   # the grade lives in the vertex colours, exactly as the game will read them\n"
     "    K.WEATHER = 1.0 if rich else 0.0\n"
     "    K.SOFT = rich\n"),
    ("    scatter(rects, 9000 if args.draft else (9000 if rich else 34000),", "    scatter(rects, 9000 if args.draft else (2600 if rich else 34000),"),
    ("        cl = I.build_cloud(seed=i, size=crn.uniform(7, 18) * (1 + d / 140))\n",
     "        cl = I.build_cloud(seed=i, size=crn.uniform(7, 18) * (1 + d / 140))\n"
     "        if rich:   # no self-shadow: big soft clouds otherwise show their triangles along the shadow line\n"
     "            for ob in [cl] + list(cl.children_recursive):\n"
     "                ob.visible_shadow = False\n"),
])
print("style B painted by the numbers")
