"""One-off patch: style B, second measured pass. The dark specks on the meadow were grass blades and flowers, which
the painting does not have: style B drops them. Near clouds get one level of subdivision so their outlines are
round, clouds keep some shading, and the sky fill is more neutral so shaded stone stays warm grey instead of green."""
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
    ("\"cloud\": 0.80 if SOFT else 0.45}[role]", "\"cloud\": 0.60 if SOFT else 0.45}[role]"),
])
patch("compose_corner.py", [
    ("    scatter(rects, 9000 if args.draft else (2600 if rich else 34000), 900 if args.draft else (700 if rich else 2600), args.draft, tall_k=0.8 if rich else 1.0)",
     "    if not rich:   # style B has no blades or flowers: at game distance they read as dark specks, not as grass\n"
     "        scatter(rects, 9000 if args.draft else 34000, 900 if args.draft else 2600, args.draft, tall_k=1.0)"),
    ("        if abs((math.degrees(ang) - 220) % 360 - 0) < 38 or abs((math.degrees(ang) - 220) % 360 - 360) < 38:",
     "        clear = 58 if rich else 38\n"
     "        if abs((math.degrees(ang) - 220) % 360 - 0) < clear or abs((math.degrees(ang) - 220) % 360 - 360) < clear:"),
    ("            for ob in [cl] + list(cl.children_recursive):\n                ob.visible_shadow = False\n",
     "            for ob in [cl] + list(cl.children_recursive):\n                ob.visible_shadow = False\n"
     "                if d < 125 and ob.type == 'MESH':   # round outlines on the clouds near enough to show their triangles\n"
     "                    mod = ob.modifiers.new(\"soft\", 'SUBSURF')\n"
     "                    mod.levels = mod.render_levels = 1\n"),
    ("below=\"#6DB4CC\", ambient=(0.55, 0.72, 1.0), ambient_strength=0.55)", "below=\"#6DB4CC\", ambient=(0.74, 0.82, 0.96), ambient_strength=0.55)"),
])
print("style B second pass")
