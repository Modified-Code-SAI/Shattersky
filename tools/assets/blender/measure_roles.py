"""Measure the average painted colour of each material role, per asset and overall (area weighted, linear).

    blender -b --factory-startup -P measure_roles.py -- [--style b] [--graded]

Used to set the style B colour grade by numbers: grade = target colour / average painted colour.
"""
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sky_kit as K  # noqa: E402
import sky_parts as SP  # noqa: E402
import sky_buildings as B  # noqa: E402
import sky_island as I  # noqa: E402


def srgb(c):
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def hexs(c):
    return "#" + "".join(f"{int(round(srgb(v) * 255)):02x}" for v in c)


def measure(root):
    out = {}
    for ob in [root] + list(root.children_recursive):
        me = ob.data
        if me is None or not hasattr(me, "polygons"):
            continue
        attr = me.color_attributes.get(K.COL)
        if attr is None:
            continue
        corner = attr.domain == 'CORNER'
        for poly in me.polygons:
            role = K.ROLES[poly.material_index] if poly.material_index < len(K.ROLES) else "?"
            acc = out.setdefault(role, [0.0, 0.0, 0.0, 0.0])
            n = len(poly.loop_indices)
            for li, vi in zip(poly.loop_indices, poly.vertices):
                c = attr.data[li if corner else vi].color
                w = poly.area / n
                acc[0] += c[0] * w
                acc[1] += c[1] * w
                acc[2] += c[2] * w
                acc[3] += w
    return out


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    style_b = "--style" not in argv or argv[argv.index("--style") + 1] == "b"
    K.reset()
    if style_b:
        SP.ROOF_DETAIL = 1.7
        SP.ROOF_ROLE = "roof"
    K.BAKE_GRADE = "--graded" in argv and style_b
    total = {}
    jobs = [(name, fn) for name, fn in B.BUILDERS.items()]
    jobs += [("island", lambda: I.build_island(3)), ("tree", lambda: I.build_layer_tree(1, 4.0)), ("bush", lambda: I.build_bush(1, 0.5)),
             ("rock", lambda: I.build_rock(1, 1.0, smooth=50, sub=3))]
    for name, fn in jobs:
        root = fn()
        m = measure(root)
        line = []
        for role, acc in sorted(m.items()):
            if acc[3] <= 0:
                continue
            c = (acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3])
            line.append(f"{role} {hexs(c)} ({c[0]:.3f},{c[1]:.3f},{c[2]:.3f}) area {acc[3]:.1f}")
            t = total.setdefault(role, [0.0, 0.0, 0.0, 0.0])
            if name not in ("island",):
                for k in range(4):
                    t[k] += acc[k]
        print(f"ROLE {name}: " + " | ".join(line))
    for role, acc in sorted(total.items()):
        c = (acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3])
        print(f"TOTAL {role} {hexs(c)} ({c[0]:.3f},{c[1]:.3f},{c[2]:.3f})")


main()
