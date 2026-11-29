"""One-off patch: style B colour. AgX washes out pale sky colours, so the sky and haze get deeper values and the
render gets a saturation control; stone cracks become subtler."""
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
    ("view_look=\"None\", exposure=0.0):", "view_look=\"None\", exposure=0.0, saturation=1.0):"),
    ("    if not bloom and mist is None:\n        return\n", "    if not bloom and mist is None and saturation == 1.0:\n        return\n"),
    ("    L(img, go.inputs[0])\n    sc.compositing_node_group = ng",
     "    if saturation != 1.0:\n"
     "        hs = N(\"CompositorNodeHueSat\")\n"
     "        hs.inputs[\"Saturation\"].default_value = saturation\n"
     "        L(img, hs.inputs[\"Image\"])\n"
     "        img = hs.outputs[\"Image\"]\n"
     "    L(img, go.inputs[0])\n    sc.compositing_node_group = ng"),
    ("        vor.inputs[\"Scale\"].default_value = 5.5", "        vor.inputs[\"Scale\"].default_value = 3.4"),
    ("        crack = _ramp(nt, vor.outputs[\"Distance\"], [(0.0, (0, 0, 0)), (0.035, (1, 1, 1)), (1.0, (1, 1, 1))], 'LINEAR')\n"
     "        height = _math(nt, 'ADD', _math(nt, 'MULTIPLY', crack, 0.55), _math(nt, 'MULTIPLY', nz.outputs[0], 0.45))",
     "        crack = _ramp(nt, vor.outputs[\"Distance\"], [(0.0, (0, 0, 0)), (0.02, (1, 1, 1)), (1.0, (1, 1, 1))], 'LINEAR')\n"
     "        height = _math(nt, 'ADD', _math(nt, 'MULTIPLY', crack, 0.25), _math(nt, 'MULTIPLY', nz.outputs[0], 0.75))"),
    ("                     _math(nt, 'MULTIPLY_ADD', crack, 0.22, 0.78))", "                     _math(nt, 'MULTIPLY_ADD', crack, 0.10, 0.90))"),
])
patch("compose_corner.py", [
    ("        K.setup_world(zenith=\"#1B66D6\", horizon=\"#7FC0F2\", below=\"#BFE0F6\", ambient=(0.60, 0.76, 1.0), ambient_strength=0.6)",
     "        K.setup_world(zenith=\"#0C48B8\", horizon=\"#2F8FE6\", below=\"#57A9EE\", ambient=(0.60, 0.76, 1.0), ambient_strength=0.6)"),
    ("        return dict(mist=(90.0, 520.0, (0.74, 0.88, 0.98)), view=\"AgX\", view_look=\"AgX - Punchy\", raytrace=True,\n"
     "                    bloom_strength=0.30, bloom_threshold=2.4, exposure=0.25)",
     "        return dict(mist=(110.0, 600.0, (0.30, 0.55, 0.95)), view=\"AgX\", view_look=\"AgX - Punchy\", raytrace=True,\n"
     "                    bloom_strength=0.30, bloom_threshold=2.4, exposure=0.35, saturation=1.22)"),
])
print("style B colour tuned")
