"""One-off patch: add switchable looks (toon, ink, pbr) to sky_kit.py and look presets to compose_corner.py."""
import os
import re

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def load(name):
    return open(os.path.join(D, name), encoding="utf-8").read()


def save(name, s):
    open(os.path.join(D, name), "w", encoding="utf-8", newline="\n").write(s)


def must(s, a, b, count=1):
    if a not in s:
        raise SystemExit("anchor not found: " + a[:80])
    return s.replace(a, b, count)


# ----------------------------------------------------------------------------- sky_kit.py
s = load("sky_kit.py")
if "def pbr_material(" in s:
    raise SystemExit("already patched")
PBR = '''# Which preview shading the scene uses: "toon" (storybook bands), "ink" (hard bands, for outlined
# looks) or "pbr" (physically based materials with surface grain, for the desktop-class looks).
LOOK = "toon"
GLOW_BOOST = 1.0


def pbr_material(name, role="base", image=None):
    """Physically based preview material: painted colour as albedo, plus grain, roughness and metal by role."""
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out = N("ShaderNodeOutputMaterial")
    bsdf = N("ShaderNodeBsdfPrincipled")
    L(bsdf.outputs[0], out.inputs["Surface"])
    if image is not None:
        tex = N("ShaderNodeTexImage")
        tex.image = image
        albedo = tex.outputs["Color"]
    else:
        attr = N("ShaderNodeAttribute")
        attr.attribute_name = COL
        albedo = attr.outputs["Color"]
    if role == "team":
        info = N("ShaderNodeObjectInfo")
        albedo = _mixc(nt, 'MULTIPLY', albedo, info.outputs["Color"])
    m.use_backface_culling = False
    m["sky_toon"] = 1
    if role == "glow":
        bsdf.inputs["Base Color"].default_value = (0, 0, 0, 1)
        L(albedo, bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 7.0 * GLOW_BOOST
        return m
    scale, bump_k, rough, metal = {
        "base": (14.0, 0.45, 0.82, 0.0), "team": (26.0, 0.35, 0.58, 0.0), "metal": (40.0, 0.12, 0.32, 1.0),
        "crystal": (6.0, 0.05, 0.08, 0.0), "water": (3.0, 0.20, 0.06, 0.0), "cloud": (0.2, 0.0, 1.0, 0.0)}[role]
    coord = N("ShaderNodeTexCoord")
    nz = N("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 6.0
    L(coord.outputs["Object"], nz.inputs["Vector"])
    grain = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.30, 0.85)
    col = N("ShaderNodeVectorMath")
    col.operation = 'SCALE'
    L(albedo, col.inputs[0])
    L(grain, col.inputs["Scale"])
    L(col.outputs[0], bsdf.inputs["Base Color"])
    L(_math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.25, rough - 0.125, clamp=True), bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = metal
    if bump_k > 0:
        bp = N("ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump_k
        bp.inputs["Distance"].default_value = 0.02
        L(nz.outputs[0], bp.inputs["Height"])
        L(bp.outputs[0], bsdf.inputs["Normal"])
    if role in ("crystal", "water", "cloud"):
        L(albedo, bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = {"crystal": 1.6 * GLOW_BOOST, "water": 0.25, "cloud": 0.45}[role]
    return m


def toon_material('''
s = must(s, "def toon_material(", PBR)
s = must(s, "    if True:\n        m = bpy.data.materials.new(name)",
         "    if LOOK == \"pbr\":\n        return pbr_material(name, role, image)\n    if True:\n        m = bpy.data.materials.new(name)")
s = must(s, "(0.62, MID_TINT), (0.80, LIGHT_TINT), (1.0, LIGHT_TINT)])",
         "(0.62, MID_TINT), (0.80, LIGHT_TINT), (1.0, LIGHT_TINT)],\n                          'CONSTANT' if LOOK == \"ink\" else 'EASE')")
s = must(s, "ambient=(0.62, 0.78, 1.0), ambient_strength=0.42):", "ambient=(0.62, 0.78, 1.0), ambient_strength=0.42, haze=0.0):")
s = must(s, "    sc.world = w\n    return w",
         "    if haze > 0:  # thin air that catches the light: real shafts and distance haze\n"
         "        vol = N(\"ShaderNodeVolumeScatter\")\n"
         "        vol.inputs[\"Density\"].default_value = haze\n"
         "        vol.inputs[\"Anisotropy\"].default_value = 0.55\n"
         "        L(vol.outputs[0], out.inputs[\"Volume\"])\n"
         "    sc.world = w\n    return w")
s = must(s, "bloom_threshold=1.05, mist=None):", "bloom_threshold=1.05, mist=None, view=\"Standard\", raytrace=False):")
s = must(s, "sc.view_settings.view_transform = 'Standard'", "sc.view_settings.view_transform = view")
s = must(s, "(\"use_raytracing\", False),", "(\"use_raytracing\", raytrace), (\"use_volumetric_shadows\", True),\n                 (\"volumetric_end\", 260.0), (\"volumetric_samples\", 96),")
save("sky_kit.py", s)

# ----------------------------------------------------------------------------- compose_corner.py
c = load("compose_corner.py")
c = must(c, "    ap.add_argument(\"--tag\", default=\"\")", "    ap.add_argument(\"--tag\", default=\"\")\n    ap.add_argument(\"--look\", default=\"toon\", choices=sorted(LOOK_KIT))")
c = must(c, "    K.reset()\n", "    K.reset()\n    K.LOOK = LOOK_KIT[args.look]\n    K.GLOW_BOOST = 2.4 if args.look == \"dusk\" else 1.0\n")
pat = re.compile(r"    sun_dir = \(0\.62, -0\.30, -0\.70\)\n    K\.setup_world\(\)\n.*?    god_rays\([^\n]*\n", re.S)
if not pat.search(c):
    raise SystemExit("lighting block not found")
c = pat.sub("    render_kw = light_scene(args.look)\n    if args.look == \"ink\":\n        add_outlines()\n", c, count=1)
pat2 = re.compile(r"K\.setup_render\(w, h, samples=16 if args\.draft else 64, mist=\([^\n]*\)\)")
if not pat2.search(c):
    raise SystemExit("render call not found")
c = pat2.sub("K.setup_render(w, h, samples=16 if args.draft else 64, **render_kw)", c, count=1)
c = must(c, "SHOTS = {", "SHOTS = {\n    \"style\": ((-13.5, -9.5, 5.4), (-0.6, 0.8, 1.5), 32.0),")
LOOKS = '''LOOK_KIT = {"toon": "toon", "ink": "ink", "pbr": "pbr", "golden": "pbr", "dusk": "pbr"}


def light_scene(look):
    """Sky, sun and lamps for one look. Returns the render settings that go with it."""
    sun_dir = (0.62, -0.30, -0.70)
    heart = (5.0, 1.0, 2.6)
    teal = K.hx("#8CF6E4")
    if look in ("toon", "ink"):
        K.setup_world()
        K.add_sun(direction=sun_dir, strength=3.1)
        K.add_point(heart, teal, energy=900.0, radius=1.4)
        if look == "toon":
            god_rays(sun_dir, [(6.0, 15.0, 9.0), (17.0, 1.0, 7.0)])
        return dict(mist=(70.0, 420.0, (0.72, 0.88, 0.97)))
    if look == "pbr":      # clear midday, real materials
        K.setup_world(ambient_strength=1.0, haze=0.0012)
        K.add_sun(direction=sun_dir, strength=5.5, color=(1.0, 0.95, 0.86), angle_deg=1.2)
        K.add_point(heart, teal, energy=2500.0, radius=1.4)
        return dict(mist=None, view="AgX", raytrace=True, bloom_strength=0.35, bloom_threshold=1.6)
    if look == "golden":   # low warm sun, long shadows, light shafts
        K.setup_world(zenith="#3A6CC0", horizon="#F9C88A", below="#EDB98F", ambient=(0.55, 0.62, 0.95),
                      ambient_strength=0.7, haze=0.006)
        K.add_sun(direction=(0.82, -0.30, -0.30), strength=7.0, color=(1.0, 0.70, 0.40), angle_deg=1.5)
        K.add_point(heart, teal, energy=4000.0, radius=1.4)
        return dict(mist=None, view="AgX", raytrace=True, bloom_strength=0.5, bloom_threshold=1.4)
    # dusk: the meteor-streaked Starfall sky, lit by Aether and lamplight
    K.setup_world(zenith="#141A4A", horizon="#C76B93", below="#3F3470", ambient=(0.40, 0.45, 0.95),
                  ambient_strength=0.55, haze=0.004)
    K.add_sun(direction=(0.70, -0.40, -0.22), strength=1.6, color=(0.75, 0.55, 0.95), angle_deg=2.0)
    K.add_point(heart, teal, energy=9000.0, radius=1.4, shadow=True)
    for name, x, y, rot in LAYOUT:
        if name == "starheart":
            continue
        fp = 2 if name in ("bolt_turret", "watchspire") else 3
        for dx, dy in ((0, -1), (-1, 0)):
            K.add_point((x + dx * (fp / 2 + 0.5), y + dy * (fp / 2 + 0.5), 1.4), (1.0, 0.70, 0.40), energy=600.0, radius=0.35)
    a = K.Asset("meteors", (1, 1), "scenery")
    for i in range(6):
        p0 = Vector((70.0 + 22.0 * i, 30.0 + 26.0 * (i % 3), 62.0 - 6.0 * i))
        streak = K.beam(p0, p0 + Vector((-9.0, -3.0, -8.0)), 0.30, 0.30, 0.0, color=P["aether_core"])
        a.add(streak, "glow", smooth=None)
    a.finish(ao=False, edges=False)
    return dict(mist=None, view="AgX", raytrace=True, bloom_strength=0.8, bloom_threshold=1.2)


def add_outlines(thickness=0.022):
    """Ink lines by the inverted-hull trick: a dark shell, slightly larger, seen only from inside."""
    ink = bpy.data.materials.new("ink_line")
    if ink.node_tree is None:
        ink.use_nodes = True
    ink.node_tree.nodes.clear()
    out = ink.node_tree.nodes.new("ShaderNodeOutputMaterial")
    em = ink.node_tree.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (0.05, 0.04, 0.09, 1)
    ink.node_tree.links.new(em.outputs[0], out.inputs["Surface"])
    ink.use_backface_culling = True
    skip = ("meadow", "island", "cloud", "landing", "ray", "waterfall", "meteors")
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or ob.data.name.startswith(skip) or len(ob.data.polygons) > 60000:
            continue
        if ink.name not in [m.name for m in ob.data.materials if m]:
            ob.data.materials.append(ink)
        md = ob.modifiers.new("ink", 'SOLIDIFY')
        md.thickness = thickness
        md.offset = 1.0
        md.use_flip_normals = True
        md.use_rim = False
        md.material_offset = 99


SHOTS = {'''
c = must(c, "SHOTS = {", LOOKS)
save("compose_corner.py", c)
print("looks added")
