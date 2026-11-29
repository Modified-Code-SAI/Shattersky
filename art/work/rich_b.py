"""One-off patch: style B values. Compared side by side with the reference painting, the soft pass was far too pale.
The painting is soft but DEEP: dark rich greens, warm beige rock, orange-red roofs, strong soft sunlight with deep
shade. Each surface gets a colour grade toward those values and the exposure comes down."""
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
    ("ROOF_COLOR = (0.46, 0.105, 0.045)   # fired clay, linear (about #B4573A)",
     "ROOF_COLOR = (0.62, 0.17, 0.065)   # warm orange-red fired clay, linear\n"
     "# Style B colour grade per surface (linear multipliers on the painted colour), matched by eye to the reference\n"
     "# painting: deep olive greens, warm beige stone, dark weathered timber.\n"
     "ROLE_GRADE = {\"foliage\": (0.40, 0.52, 0.30), \"stone\": (0.80, 0.70, 0.56), \"timber\": (0.62, 0.52, 0.44),\n"
     "              \"base\": (0.85, 0.80, 0.74)}"),
    ("    if role == \"roof\":   # roof tiles are painted as grey values; style B fires them as natural clay\n        albedo = _mixc(nt, 'MULTIPLY', albedo, ROOF_COLOR)\n",
     "    if role == \"roof\":   # roof tiles are painted as grey values; style B fires them as natural clay\n        albedo = _mixc(nt, 'MULTIPLY', albedo, ROOF_COLOR)\n"
     "    if role in ROLE_GRADE and image is None and TEXTURE_DIR:\n        albedo = _mixc(nt, 'MULTIPLY', albedo, ROLE_GRADE[role])\n"),
])
patch("compose_corner.py", [
    ("ambient=(0.66, 0.80, 1.0), ambient_strength=1.0)\n        K.add_sun(direction=sun_dir, strength=6.0, color=(1.0, 0.95, 0.86), angle_deg=6.0)",
     "ambient=(0.55, 0.72, 1.0), ambient_strength=0.55)\n        K.add_sun(direction=sun_dir, strength=8.5, color=(1.0, 0.92, 0.78), angle_deg=4.0)"),
    ("view_look=\"AgX - Base Contrast\", raytrace=True,\n                    bloom_strength=0.45, bloom_threshold=1.3, exposure=0.45, saturation=1.22, paint=5)",
     "view_look=\"AgX - Punchy\", raytrace=True,\n                    bloom_strength=0.35, bloom_threshold=1.8, exposure=0.0, saturation=1.18, paint=4)"),
])
print("style B values deepened")
