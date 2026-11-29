"""One-off patch: style B, softer and more painted. Austin: "softer, not as harsh of graininess or sharpness ...
almost like a painting of nature". Texture grain becomes a gentle large-scale variation, bumps nearly vanish,
shadows get soft edges, the sky fills more, grass becomes a soft carpet with few blades, and the render gets a
light painterly filter."""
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
    ("TEX_ROLE = {\"stone\": (\"stone\", 1.8, 0.9), \"timber\": (\"timber\", 1.3, 0.9), \"team\": (\"roof\", 1.1, 1.0), \"foliage\": (\"grass\", 2.4, 0.55),\n"
     "            \"roof\": (\"roof\", 1.1, 1.0)}",
     "# Style B is soft and painted, so textures give only a gentle, large-scale variation (low strength, big repeat).\n"
     "TEX_ROLE = {\"stone\": (\"stone\", 3.2, 0.32), \"timber\": (\"timber\", 2.2, 0.40), \"team\": (\"roof\", 1.6, 0.45), \"foliage\": (\"grass\", 5.0, 0.22),\n"
     "            \"roof\": (\"roof\", 1.6, 0.45)}"),
    ("            k = _math(nt, 'DIVIDE', bw.outputs[0], max(0.02, 0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]))\n",
     "            k = _math(nt, 'DIVIDE', bw.outputs[0], max(0.02, 0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]))\n"
     "            k = _math(nt, 'MULTIPLY_ADD', k, tex_set[2], 1.0 - tex_set[2])   # soften toward flat paint\n"),
    ("        rough_out = tset[\"rough\"]\n        height = tset[\"height\"]\n        bump_k = max(bump_k, 0.6)\n",
     "        height = tset[\"height\"]\n        bump_k = 0.16   # barely there: painted surfaces, not gritty ones\n"),
    ("        bp.inputs[\"Distance\"].default_value = 0.03 if tset else 0.02", "        bp.inputs[\"Distance\"].default_value = 0.012 if tset else 0.02"),
    ("view_look=\"None\", exposure=0.0, saturation=1.0):", "view_look=\"None\", exposure=0.0, saturation=1.0, paint=0):"),
    ("    if not bloom and mist is None and saturation == 1.0:\n        return\n", "    if not bloom and mist is None and saturation == 1.0 and not paint:\n        return\n"),
    ("    if saturation != 1.0:\n        hs = N(\"CompositorNodeHueSat\")",
     "    if paint:   # light painterly filter: flattens fine noise into brush-like patches, keeps edges\n"
     "        try:\n"
     "            kw = N(\"CompositorNodeKuwahara\")\n"
     "            kw.inputs[\"Size\"].default_value = paint\n"
     "            L(img, kw.inputs[\"Image\"])\n"
     "            img = kw.outputs[\"Image\"]\n"
     "        except Exception as e:  # noqa: BLE001\n"
     "            print(\"kuwahara:\", e)\n"
     "    if saturation != 1.0:\n        hs = N(\"CompositorNodeHueSat\")"),
])
patch("compose_corner.py", [
    ("        K.add_sun(direction=sun_dir, strength=7.5, color=(1.0, 0.96, 0.88), angle_deg=1.0)",
     "        K.add_sun(direction=sun_dir, strength=6.0, color=(1.0, 0.95, 0.86), angle_deg=6.0)"),
    ("ambient=(0.60, 0.76, 1.0), ambient_strength=0.6)\n        K.add_sun(direction=sun_dir, strength=6.0",
     "ambient=(0.66, 0.80, 1.0), ambient_strength=1.0)\n        K.add_sun(direction=sun_dir, strength=6.0"),
    ("        return dict(mist=(110.0, 600.0, (0.30, 0.55, 0.95)), view=\"AgX\", view_look=\"AgX - Punchy\", raytrace=True,\n"
     "                    bloom_strength=0.30, bloom_threshold=2.4, exposure=0.2, saturation=1.05)",
     "        return dict(mist=(90.0, 520.0, (0.34, 0.58, 0.95)), view=\"AgX\", view_look=\"AgX - Base Contrast\", raytrace=True,\n"
     "                    bloom_strength=0.45, bloom_threshold=1.3, exposure=0.45, saturation=1.22, paint=5)"),
    ("    scatter(rects, 9000 if args.draft else (48000 if rich else 34000), 900 if args.draft else 2600, args.draft, tall_k=0.95 if rich else 1.0)",
     "    # style B: the meadow is a soft painted carpet, so only a light sprinkle of blades and flowers\n"
     "    scatter(rects, 9000 if args.draft else (9000 if rich else 34000), 900 if args.draft else (700 if rich else 2600), args.draft, tall_k=0.8 if rich else 1.0)"),
])
print("style B softened")
