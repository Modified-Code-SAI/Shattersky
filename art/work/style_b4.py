"""One-off patch: real texture sets (Poly Haven, CC0) on stone, timber, roofs and ground for style B."""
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


TEX = '''# Style B texture sets: folder with one sub-folder per set (color, rough, height images), from get_textures.py.
# Each role maps to (set name, metres per repeat, how much of the texture's own colour detail to keep).
TEXTURE_DIR = ""
TEX_ROLE = {"stone": ("stone", 1.8, 0.9), "timber": ("timber", 1.3, 0.9), "team": ("roof", 1.1, 1.0), "foliage": ("grass", 2.4, 0.55)}
_TEX_AVG = {}


def _texture_nodes(nt, coord, set_name, metres):
    """Box-projected colour, roughness and height from one texture set. Returns None if the set is missing."""
    import numpy as np
    folder = os.path.join(TEXTURE_DIR, set_name)
    out = {}
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.0 / metres, 1.0 / metres, 1.0 / metres)
    nt.links.new(coord.outputs["Object"], mp.inputs["Vector"])
    for key in ("color", "rough", "height"):
        path = next((os.path.join(folder, key + ext) for ext in (".jpg", ".png") if os.path.isfile(os.path.join(folder, key + ext))), None)
        if path is None:
            return None
        img = bpy.data.images.load(path, check_existing=True)
        if key != "color":
            img.colorspace_settings.name = 'Non-Color'
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.projection = 'BOX'
        tex.projection_blend = 0.3
        nt.links.new(mp.outputs[0], tex.inputs["Vector"])
        out[key] = tex.outputs["Color"]
        if key == "color":
            if path not in _TEX_AVG:
                arr = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
                img.pixels.foreach_get(arr)
                # pixels of an sRGB image are already linear here; average them for a neutral reference
                _TEX_AVG[path] = tuple(float(v) for v in arr.reshape(-1, 4)[::16, :3].mean(axis=0))
            out["avg"] = _TEX_AVG[path]
    return out


def pbr_material('''

USE = '''    base_out = col.outputs[0]
    rough_out = _math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.25, rough - 0.125, clamp=True)
    tex_set = TEX_ROLE.get(role) if (TEXTURE_DIR and image is None) else None
    tset = _texture_nodes(nt, coord, tex_set[0], tex_set[1]) if tex_set else None
    if tset:
        avg = tset["avg"]
        if role == "team":   # keep the team hue: take only the light and dark of the tile texture
            bw = N("ShaderNodeRGBToBW")
            L(tset["color"], bw.inputs[0])
            k = _math(nt, 'DIVIDE', bw.outputs[0], max(0.02, 0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]))
            sc = N("ShaderNodeVectorMath")
            sc.operation = 'SCALE'
            L(albedo, sc.inputs[0])
            L(k, sc.inputs["Scale"])
            base_out = sc.outputs[0]
        else:                # painted colour times the texture's detail (texture divided by its own average)
            dv = N("ShaderNodeVectorMath")
            dv.operation = 'DIVIDE'
            L(tset["color"], dv.inputs[0])
            dv.inputs[1].default_value = (max(0.02, avg[0]), max(0.02, avg[1]), max(0.02, avg[2]))
            detail = _mixc(nt, 'MIX', (1, 1, 1), dv.outputs[0], tex_set[2])
            base_out = _mixc(nt, 'MULTIPLY', albedo, detail)
        rough_out = tset["rough"]
        height = tset["height"]
        bump_k = max(bump_k, 0.6)
    L(base_out, bsdf.inputs["Base Color"])
    L(rough_out, bsdf.inputs["Roughness"])
'''

patch("sky_kit.py", [
    ("import colorsys\nimport math\nimport random\n", "import colorsys\nimport math\nimport os\nimport random\n"),
    ("def pbr_material(", TEX),
    ("    L(col.outputs[0], bsdf.inputs[\"Base Color\"])\n"
     "    L(_math(nt, 'MULTIPLY_ADD', nz.outputs[0], 0.25, rough - 0.125, clamp=True), bsdf.inputs[\"Roughness\"])\n", USE),
    ("        bp.inputs[\"Distance\"].default_value = 0.02", "        bp.inputs[\"Distance\"].default_value = 0.03 if tset else 0.02"),
])
patch("compose_corner.py", [
    ("    SP.ROOF_DETAIL = 1.7 if rich else 1.0\n",
     "    SP.ROOF_DETAIL = 1.7 if rich else 1.0\n"
     "    tex_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), \"textures\")\n"
     "    K.TEXTURE_DIR = tex_dir if (rich and os.path.isdir(tex_dir)) else \"\"\n"),
])
print("textures wired")
