"""One-off patch: style B (stylised realism). Surfaces get their own material role and a physically based
preview material with real surface detail; compose_corner.py gains the look "b"."""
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


CLASSIFY = '''AUTO_SURFACE = True


def classify_surface(bm):
    """Sort a "base" part into stone, timber or foliage by its painted colour, so each gets its own material."""
    layer = lay(bm)
    n = max(1, len(bm.verts))
    r = sum(v[layer][0] for v in bm.verts) / n
    g = sum(v[layer][1] for v in bm.verts) / n
    b = sum(v[layer][2] for v in bm.verts) / n
    h, s, v = colorsys.rgb_to_hsv(min(1.0, _l2s(r)), min(1.0, _l2s(g)), min(1.0, _l2s(b)))
    if 0.035 <= h <= 0.115 and s >= 0.40:
        return "timber"
    if 0.16 <= h <= 0.46 and s >= 0.28:
        return "foliage"
    if s < 0.30 and v > 0.40:
        return "stone"
    return "base"


class Asset:'''

SURFACE = '''    scale, bump_k, rough, metal = {
        "base": (14.0, 0.45, 0.82, 0.0), "team": (30.0, 0.55, 0.62, 0.0), "metal": (40.0, 0.12, 0.32, 1.0),
        "crystal": (6.0, 0.05, 0.08, 0.0), "water": (3.0, 0.20, 0.06, 0.0), "cloud": (0.2, 0.0, 1.0, 0.0),
        "stone": (22.0, 0.80, 0.90, 0.0), "timber": (30.0, 0.70, 0.72, 0.0), "foliage": (9.0, 1.0, 0.85, 0.0),
    }.get(role, (14.0, 0.45, 0.82, 0.0))
    coord = N("ShaderNodeTexCoord")
    nz = N("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 6.0
    L(coord.outputs["Object"], nz.inputs["Vector"])
    height = nz.outputs[0]
    tone = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.30, 0.85)
    if role == "stone":      # pitted, veined chalkstone: broad stains, fine pits, thin cracks
        big = N("ShaderNodeTexNoise")
        big.inputs["Scale"].default_value = 1.6
        big.inputs["Detail"].default_value = 3.0
        L(coord.outputs["Object"], big.inputs["Vector"])
        vor = N("ShaderNodeTexVoronoi")
        vor.feature = 'DISTANCE_TO_EDGE'
        vor.inputs["Scale"].default_value = 5.5
        L(coord.outputs["Object"], vor.inputs["Vector"])
        crack = _ramp(nt, vor.outputs["Distance"], [(0.0, (0, 0, 0)), (0.035, (1, 1, 1)), (1.0, (1, 1, 1))], 'LINEAR')
        height = _math(nt, 'ADD', _math(nt, 'MULTIPLY', crack, 0.55), _math(nt, 'MULTIPLY', nz.outputs[0], 0.45))
        tone = _math(nt, 'MULTIPLY', _math(nt, 'MULTIPLY_ADD', big.outputs[0], 0.40, 0.78),
                     _math(nt, 'MULTIPLY_ADD', crack, 0.22, 0.78))
    elif role == "timber":   # sawn grain running through the piece
        wave = N("ShaderNodeTexWave")
        wave.inputs["Scale"].default_value = 3.2
        wave.inputs["Distortion"].default_value = 7.0
        wave.inputs["Detail"].default_value = 3.0
        wave.inputs["Detail Scale"].default_value = 2.2
        L(coord.outputs["Object"], wave.inputs["Vector"])
        height = _math(nt, 'ADD', _math(nt, 'MULTIPLY', wave.outputs[0], 0.7), _math(nt, 'MULTIPLY', nz.outputs[0], 0.3))
        tone = _math(nt, 'MULTIPLY_ADD', wave.outputs[0], 0.34, 0.78)
    elif role == "foliage":  # leafy clumps
        tone = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.55, 0.72)
    grain = tone
'''

patch("sky_kit.py", [
    ("ROLES = [\"base\", \"team\", \"glow\", \"metal\", \"crystal\", \"water\", \"cloud\"]",
     "ROLES = [\"base\", \"team\", \"glow\", \"metal\", \"crystal\", \"water\", \"cloud\", \"timber\", \"stone\", \"foliage\"]"),
    ("class Asset:", CLASSIFY),
    ("        shade(bm, smooth)\n        idx = ROLES.index(role)",
     "        shade(bm, smooth)\n        if role == \"base\" and AUTO_SURFACE and len(bm.verts) > 0:\n            role = classify_surface(bm)\n        idx = ROLES.index(role)"),
    ("    scale, bump_k, rough, metal = {\n"
     "        \"base\": (14.0, 0.45, 0.82, 0.0), \"team\": (26.0, 0.35, 0.58, 0.0), \"metal\": (40.0, 0.12, 0.32, 1.0),\n"
     "        \"crystal\": (6.0, 0.05, 0.08, 0.0), \"water\": (3.0, 0.20, 0.06, 0.0), \"cloud\": (0.2, 0.0, 1.0, 0.0)}[role]\n"
     "    coord = N(\"ShaderNodeTexCoord\")\n"
     "    nz = N(\"ShaderNodeTexNoise\")\n"
     "    nz.inputs[\"Scale\"].default_value = scale\n"
     "    nz.inputs[\"Detail\"].default_value = 6.0\n"
     "    L(coord.outputs[\"Object\"], nz.inputs[\"Vector\"])\n"
     "    grain = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.30, 0.85)\n", SURFACE),
    ("        L(nz.outputs[0], bp.inputs[\"Height\"])", "        L(height, bp.inputs[\"Height\"])"),
])

B_LOOK = '''    if look == "b":        # style B, stylised realism: clear natural sunlight, real materials
        K.setup_world(zenith="#1F6FD8", horizon="#9AD0F5", below="#D5ECF8", ambient=(0.60, 0.76, 1.0), ambient_strength=0.75)
        K.add_sun(direction=(0.55, -0.42, -0.72), strength=7.5, color=(1.0, 0.96, 0.88), angle_deg=1.0)
        K.add_point(heart, teal, energy=2500.0, radius=1.4)
        return dict(mist=(90.0, 520.0, (0.74, 0.88, 0.98)), view="AgX", view_look="AgX - Punchy", raytrace=True,
                    bloom_strength=0.30, bloom_threshold=2.4, exposure=0.25)
    if look == "pbr":      # clear midday, real materials'''
patch("compose_corner.py", [
    ("LOOK_KIT = {\"toon\": \"toon\", \"ink\": \"ink\", \"pbr\": \"pbr\", \"golden\": \"pbr\", \"dusk\": \"pbr\"}",
     "LOOK_KIT = {\"toon\": \"toon\", \"ink\": \"ink\", \"pbr\": \"pbr\", \"golden\": \"pbr\", \"dusk\": \"pbr\", \"b\": \"pbr\"}"),
    ("    if look == \"pbr\":      # clear midday, real materials", B_LOOK),
])
print("style B added")
