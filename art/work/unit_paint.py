"""One-off patch: units carry their colour in COLOR_0 like everything else. The renderer reads vertex colours only,
so the flattened body texture is sampled into the vertex colours at export and the image and UVs are dropped.
Team parts stay grey (the game multiplies them by the team colour), under the same material names as before."""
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


PAINT = '''def paint_from_texture(ob):
    """Sample the body texture into the vertex colours and drop the image and the UVs.

    The game draws every model from COLOR_0 with one shader (no texture fetch), so a unit must carry its colour the
    same way. Each corner samples the texture a little inside its own face (so a UV island edge never bleeds in), and
    corners that share a vertex and a material are averaged, which gives soft painted edges between colour areas.
    Team parts are grey in the texture and stay grey here: the game multiplies them by the team colour.
    """
    import numpy as np
    me = ob.data
    attr = me.color_attributes.get("Col") or me.color_attributes.get("Color")
    uv = me.uv_layers.active
    if attr is None or uv is None or attr.domain != 'CORNER':
        return 0
    images = {}
    for mi, mat in enumerate(me.materials):
        if mat is None or mat.node_tree is None:
            continue
        tex = next((n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image is not None), None)
        if tex is None:
            continue
        w, h = tex.image.size
        px = np.empty(w * h * 4, dtype=np.float32)
        tex.image.pixels.foreach_get(px)
        images[mi] = (px.reshape(h, w, 4), w, h)
    if not images:
        return 0
    sums, owner = {}, {}
    for poly in me.polygons:
        if poly.material_index not in images:
            continue
        px, w, h = images[poly.material_index]
        uvs = [uv.data[li].uv for li in poly.loop_indices]
        cu = sum(p[0] for p in uvs) / len(uvs)
        cv = sum(p[1] for p in uvs) / len(uvs)
        for li, vi, p in zip(poly.loop_indices, poly.vertices, uvs):
            u, v = p[0] + (cu - p[0]) * 0.2, p[1] + (cv - p[1]) * 0.2
            x = min(w - 1, max(0, int((u % 1.0) * w)))
            y = min(h - 1, max(0, int((v % 1.0) * h)))
            c = px[y, x]
            key = (vi, poly.material_index)
            acc = sums.setdefault(key, [0.0, 0.0, 0.0, 0])
            acc[0] += float(c[0])
            acc[1] += float(c[1])
            acc[2] += float(c[2])
            acc[3] += 1
            owner[li] = key
    for li, key in owner.items():
        acc = sums[key]
        attr.data[li].color_srgb = (acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3], 1.0)   # texture values are sRGB
    for mi in images:   # plain vertex-colour materials under the same names
        nt = me.materials[mi].node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        col = nt.nodes.new("ShaderNodeVertexColor")
        col.layer_name = attr.name
        bsdf.inputs["Roughness"].default_value = 0.85
        nt.links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    return len(owner)


def main():
'''

patch("unit_animate.py", [
    ("def main():\n", PAINT),
    ("    ap.add_argument(\"--scale\", type=float, default=1.0, help=\"size of the exported unit against its authoring size\")\n",
     "    ap.add_argument(\"--scale\", type=float, default=1.0, help=\"size of the exported unit against its authoring size\")\n"
     "    ap.add_argument(\"--keep-texture\", action=\"store_true\", help=\"leave the body texture in the file instead of painting it into COLOR_0\")\n"),
    ("        if attr is not None:\n            m.data.color_attributes.active_color = attr\n    # Scale rule:",
     "        if attr is not None:\n            m.data.color_attributes.active_color = attr\n"
     "        if not args.keep_texture:\n"
     "            n = paint_from_texture(m)\n"
     "            if n:\n"
     "                print(f\"PAINTED {m.name}: {n} corners from the texture into the vertex colours\")\n"
     "    # Scale rule:"),
])
patch("sky_kit.py", [
    ("            role = base_name[4:] if base_name.startswith(\"sky_\") else None\n",
     "            role = base_name[4:] if base_name.startswith(\"sky_\") else None\n"
     "            role = {\"unit\": \"base\", \"unit_team\": \"team\"}.get(role, role)   # vertex-painted unit bodies\n"),
])
print("units painted into vertex colours")
