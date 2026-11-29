"""One-off patch: tone-mapping look and exposure for the render, and punchier light for the desktop-class looks."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def patch(name, pairs):
    p = os.path.join(D, name)
    s = open(p, encoding="utf-8").read()
    for a, b in pairs:
        if a not in s:
            raise SystemExit(f"{name}: anchor not found: {a[:70]}")
        s = s.replace(a, b)
    open(p, "w", encoding="utf-8", newline="\n").write(s)


patch("sky_kit.py", [
    ("mist=None, view=\"Standard\", raytrace=False):", "mist=None, view=\"Standard\", raytrace=False, view_look=\"None\", exposure=0.0):"),
    ("        sc.view_settings.look = 'None'\n",
     "        sc.view_settings.exposure = exposure\n"
     "        try:\n"
     "            sc.view_settings.look = view_look\n"
     "        except Exception:\n"
     "            sc.view_settings.look = 'None'\n"),
])
patch("compose_corner.py", [
    ("        K.setup_world(ambient_strength=1.0, haze=0.0012)\n"
     "        K.add_sun(direction=sun_dir, strength=5.5, color=(1.0, 0.95, 0.86), angle_deg=1.2)",
     "        K.setup_world(ambient_strength=0.55, haze=0.0005)\n"
     "        K.add_sun(direction=sun_dir, strength=9.0, color=(1.0, 0.94, 0.84), angle_deg=1.2)"),
    ("        return dict(mist=None, view=\"AgX\", raytrace=True, bloom_strength=0.35, bloom_threshold=1.6)",
     "        return dict(mist=None, view=\"AgX\", view_look=\"AgX - Punchy\", raytrace=True, bloom_strength=0.35, bloom_threshold=2.2)"),
    ("                      ambient_strength=0.7, haze=0.006)\n"
     "        K.add_sun(direction=(0.82, -0.30, -0.30), strength=7.0, color=(1.0, 0.70, 0.40), angle_deg=1.5)",
     "                      ambient_strength=0.40, haze=0.0035)\n"
     "        K.add_sun(direction=(0.82, -0.30, -0.30), strength=11.0, color=(1.0, 0.66, 0.36), angle_deg=1.5)"),
    ("        return dict(mist=None, view=\"AgX\", raytrace=True, bloom_strength=0.5, bloom_threshold=1.4)",
     "        return dict(mist=None, view=\"AgX\", view_look=\"AgX - Punchy\", raytrace=True, bloom_strength=0.5, bloom_threshold=2.0)"),
    ("                  ambient_strength=0.55, haze=0.004)\n"
     "    K.add_sun(direction=(0.70, -0.40, -0.22), strength=1.6, color=(0.75, 0.55, 0.95), angle_deg=2.0)",
     "                  ambient_strength=0.45, haze=0.0025)\n"
     "    K.add_sun(direction=(0.70, -0.40, -0.22), strength=2.2, color=(0.80, 0.55, 0.95), angle_deg=2.0)"),
    ("    return dict(mist=None, view=\"AgX\", raytrace=True, bloom_strength=0.8, bloom_threshold=1.2)",
     "    return dict(mist=None, view=\"AgX\", view_look=\"AgX - Punchy\", raytrace=True, bloom_strength=0.8, bloom_threshold=1.6, exposure=0.6)"),
])
print("looks tuned")
