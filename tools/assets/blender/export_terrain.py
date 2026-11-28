"""Export the Highmeadow island and the nature / sky props as GLBs (vertex colours, no textures).

  blender -b --factory-startup -P export_terrain.py -- --out <dir> [--style b|storybook]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

import sky_kit as K  # noqa: E402
import sky_island as I  # noqa: E402


def tris(root):
    n = 0
    for ob in [root] + list(root.children_recursive):
        ob.data.calc_loop_triangles()
        n += len(ob.data.loop_triangles)
    return n


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[argv.index("--out") + 1]
    style_b = "--style" not in argv or argv[argv.index("--style") + 1] == "b"
    K.reset()
    jobs = [("island_highmeadow", lambda: I.build_island(3))]
    if style_b:   # style B: colours baked into COLOR_0, soft forms, layered trees, mounds instead of grass blades
        K.BAKE_GRADE = True
        K.WEATHER = 1.0
        K.SOFT = True
        jobs += [(f"tree_{i}", (lambda i=i: I.build_layer_tree(seed=101 + i, h=3.4 + 0.5 * i))) for i in range(4)]
        jobs += [(f"bush_{i}", (lambda i=i: I.build_bush(seed=i + 1, r=0.45 + 0.1 * i))) for i in range(3)]
        jobs += [(f"mound_{i}", (lambda i=i: I.build_tussock(seed=i + 1, r=0.4 + 0.12 * i))) for i in range(3)]
        jobs += [(f"rock_{i}", (lambda i=i: I.build_rock(seed=i + 1, r=0.6 + 0.25 * i, smooth=50, sub=3))) for i in range(4)]
    else:
        jobs += [(f"tree_round_{i}", (lambda i=i: I.build_cloud_tree(seed=i, h=2.6 + 0.4 * i))) for i in range(3)]
        jobs += [("tree_blossom_0", lambda: I.build_cloud_tree(seed=8, h=2.8, blossom=True))]
        jobs += [(f"bush_{i}", (lambda i=i: I.build_bush(seed=i + 1, r=0.32))) for i in range(2)]
        jobs += [(f"rock_{i}", (lambda i=i: I.build_rock(seed=i + 1, r=0.5))) for i in range(3)]
    jobs += [(f"cloud_{i}", (lambda i=i: I.build_cloud(seed=i, size=8.0))) for i in range(3)]
    jobs += [(f"islet_{i}", (lambda i=i: I.build_islet(seed=i + 1, r=2.6))) for i in range(3)]
    for name, fn in jobs:
        root = fn()
        root.name = name
        path = K.export_glb(root, os.path.join(out, name + ".glb"))
        print(f"EXPORTED {name}: {tris(root)} tris, {os.path.getsize(path)} bytes")
        for ob in [root] + list(root.children_recursive):
            bpy.data.objects.remove(ob, do_unlink=True)
    # grass tuft and flower as single small meshes for instancing (the storybook look only: style B has none)
    for name, bm in (() if style_b else (("grass_tuft", I.grass_tuft(K.PAL["grass"], seed=1, blades=6, h=0.11)), ("flower", I.flower(2, 0.16)))):
        a = K.Asset(name, (1, 1), "prop")
        a.add(bm, "base", smooth=None)
        root = a.finish(ao=False, edges=False)
        path = K.export_glb(root, os.path.join(out, name + ".glb"))
        print(f"EXPORTED {name}: {tris(root)} tris, {os.path.getsize(path)} bytes")
    root, _ = I.build_waterfall(theta_deg=-18.0, width=1.8, drop=16.0, seed=3)
    root.name = "waterfall_east"
    path = K.export_glb(root, os.path.join(out, "waterfall_east.glb"))
    print(f"EXPORTED waterfall_east: {tris(root)} tris, {os.path.getsize(path)} bytes")


main()
