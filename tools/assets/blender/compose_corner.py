"""Assemble the Shattersky reference corner (one Highmeadow stronghold) and render style frames.

  blender -b --factory-startup -P compose_corner.py -- --out <dir> [--shots hero,top,wide] [--size 1920x1080]
                                                      [--units <dir with unit glbs>] [--team poppy] [--draft]
"""
import argparse
import math
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector, noise  # noqa: E402

import sky_kit as K  # noqa: E402
import sky_buildings as B  # noqa: E402
import sky_island as I  # noqa: E402
from sky_kit import PAL as P, R, S, T  # noqa: E402

SEED = 3

# name, centre x, centre y, rotation in quarter turns (0 = front faces south, 1 = front faces east ...)
LAYOUT = [
    ("starheart", 5.0, 1.0, 0),
    ("war_hall", -1.5, 5.5, 0),
    ("stone_vault", -0.5, -4.5, 3),
    ("quarry", 9.5, -4.5, 0),
    ("bolt_turret", -4.0, -6.0, 3),
    ("bolt_turret", 4.0, -7.0, 0),
    ("watchspire", 10.0, 6.0, 0),
]
WALL_RECT = (-7, -10, 13, 9)       # x0, y0, x1, y1 in tiles (wall tiles sit on the border cells)
GATES = [(-7, 0), (-7, 1), (3, -10), (4, -10)]


def instance(root):
    new = root.copy()
    bpy.context.scene.collection.objects.link(new)
    for ch in root.children:
        c2 = ch.copy()
        c2.parent = new
        bpy.context.scene.collection.objects.link(c2)
    return new


class Library:
    def __init__(self):
        self.cache = {}

    def get(self, name):
        if name not in self.cache:
            t0 = time.time()
            self.cache[name] = B.BUILDERS[name]()
            self.cache[name]["_used"] = 0
            print(f"BUILT {name} {time.time() - t0:.1f}s")
        root = self.cache[name]
        if root["_used"] == 0:
            root["_used"] = 1
            return root
        return instance(root)


def wall_tiles():
    x0, y0, x1, y1 = WALL_RECT
    tiles = set()
    for x in range(x0, x1 + 1):
        tiles.add((x, y0))
        tiles.add((x, y1))
    for y in range(y0, y1 + 1):
        tiles.add((x0, y))
        tiles.add((x1, y))
    return tiles


def place_walls(lib, team):
    tiles = wall_tiles()
    gates = set(GATES)
    for (x, y) in sorted(tiles):
        cx, cy = x + 0.5, y + 0.5
        nb = {d: ((x + d[0], y + d[1]) in tiles) for d in ((1, 0), (-1, 0), (0, 1), (0, -1))}
        ew = nb[(1, 0)] and nb[(-1, 0)] and not nb[(0, 1)] and not nb[(0, -1)]
        ns = nb[(0, 1)] and nb[(0, -1)] and not nb[(1, 0)] and not nb[(-1, 0)]
        if (x, y) in gates:
            ob = lib.get("wall_gate")
            ob.location = (cx, cy, 0)
            ob.rotation_euler = (0, 0, 0 if ew else math.pi / 2)
            K.set_team(ob, team)
        elif (ew or ns) and (x + y) % 4 != 0:
            ob = lib.get("wall_straight")
            ob.location = (cx, cy, 0)
            ob.rotation_euler = (0, 0, 0 if ew else math.pi / 2)
        else:
            ob = lib.get("wall_post")
            ob.location = (cx, cy, 0)
            K.set_team(ob, team)
            for d, ang in (((1, 0), 0), ((0, 1), 90), ((-1, 0), 180), ((0, -1), 270)):
                if nb[d]:
                    arm = lib.get("wall_arm")
                    arm.location = (cx, cy, 0)
                    arm.rotation_euler = (0, 0, math.radians(ang))


def footprints():
    out = []
    for name, x, y, rot in LAYOUT:
        fp = {"starheart": 4, "bolt_turret": 2, "watchspire": 2}.get(name, 3)
        out.append((x - fp / 2, y - fp / 2, x + fp / 2, y + fp / 2))
    return out


def blocked(x, y, rects, margin=0.0):
    for (x0, y0, x1, y1) in rects:
        if x0 - margin < x < x1 + margin and y0 - margin < y < y1 + margin:
            return True
    wx0, wy0, wx1, wy1 = WALL_RECT
    on_x = (wx0 - margin < x < wx0 + 1 + margin or wx1 - margin < x < wx1 + 1 + margin) and wy0 - margin < y < wy1 + 1 + margin
    on_y = (wy0 - margin < y < wy0 + 1 + margin or wy1 - margin < y < wy1 + 1 + margin) and wx0 - margin < x < wx1 + 1 + margin
    return on_x or on_y


def paint_ground(island, rects):
    """Worn earth under and around buildings, a path through each gate."""
    me = island.data
    attr = me.color_attributes[K.COL]
    soil = K.mix(P["path"], P["soil"], 0.35)
    for i, v in enumerate(me.vertices):
        x, y, z = v.co
        if z < -0.05:
            continue
        w = 0.0
        for (x0, y0, x1, y1) in rects:
            dx = max(x0 - x, 0, x - x1)
            dy = max(y0 - y, 0, y - y1)
            d = math.hypot(dx, dy)
            w = max(w, 1.0 - d / 1.1)
        for (gx, gy) in GATES:
            d = math.hypot(x - (gx + 0.5), (y - (gy + 0.5)) * 0.8)
            w = max(w, 0.9 - d / 3.2)
        # a broad worn path from the west gate toward the Starheart
        if -23 < x < 3 and abs(y - (0.9 + 0.5 * math.sin(x * 0.6))) < 1.2:
            w = max(w, 0.75 - abs(y - (0.9 + 0.5 * math.sin(x * 0.6))) / 1.6)
        if -23 < y < -9 and abs(x - (4.0 + 0.6 * math.sin(y * 0.5))) < 1.2:
            w = max(w, 0.70 - abs(x - (4.0 + 0.6 * math.sin(y * 0.5))) / 1.6)
        if w > 0:
            w = max(0.0, min(1.0, w + 0.25 * noise.noise(Vector((x * 0.9, y * 0.9, 3.0)))))
            c = attr.data[i].color
            n = K.mix((c[0], c[1], c[2]), soil, w * 0.85)
            attr.data[i].color = (n[0], n[1], n[2], 1.0)


def scatter(rects, count_grass, count_flowers, draft=False):
    rnd = random.Random(11)
    a = K.Asset("meadow", (44, 44), "scenery")
    field = K.new_bm()
    placed = 0
    tries = 0
    while placed < count_grass and tries < count_grass * 12:
        tries += 1
        ang = rnd.uniform(0, 2 * math.pi)
        r = math.sqrt(rnd.random()) * (I.ISLAND_R + 0.3)
        x, y = math.cos(ang) * r, math.sin(ang) * r
        if blocked(x, y, rects, 0.12):
            continue
        dens = noise.noise(Vector((x * 0.16, y * 0.16, 7.0))) + 0.35 * noise.noise(Vector((x * 0.7, y * 0.7, 2.0)))
        if dens < -0.18 and rnd.random() < 0.85:
            continue
        ground = I.grass_color(x, y, SEED)
        tall = 1.0 + max(0.0, dens) * 1.1
        tuft = I.grass_tuft(ground, seed=placed, blades=rnd.randint(4, 6), h=0.085 * tall * rnd.uniform(0.7, 1.35), spread=0.10)
        K.merge(field, tuft, T(x, y, 0) @ R('Z', rnd.uniform(0, 360)))
        tuft.free()
        placed += 1
    a.add(field, "base", smooth=None)
    fl = K.new_bm()
    placed = 0
    tries = 0
    while placed < count_flowers and tries < count_flowers * 20:
        tries += 1
        ang = rnd.uniform(0, 2 * math.pi)
        r = math.sqrt(rnd.random()) * (I.ISLAND_R - 0.2)
        x, y = math.cos(ang) * r, math.sin(ang) * r
        if blocked(x, y, rects, 0.2):
            continue
        if noise.noise(Vector((x * 0.22, y * 0.22, 21.0))) < 0.05:
            continue
        f = I.flower(placed, h=rnd.uniform(0.10, 0.20))
        K.merge(fl, f, T(x, y, 0) @ R('Z', rnd.uniform(0, 360)) @ R('X', rnd.uniform(-14, 14)))
        f.free()
        placed += 1
    a.add(fl, "base", smooth=None)
    root = a.finish(ao=False, edges=False)
    return root


def landing_stones():
    """Pale flagstones marking the inner edge of the landing ring."""
    rnd = random.Random(5)
    a = K.Asset("landing_ring", (44, 44), "scenery")
    n = 96
    for i in range(n):
        if rnd.random() < 0.12:
            continue
        ang = 360 * i / n + rnd.uniform(-0.8, 0.8)
        st = K.box(rnd.uniform(0.6, 0.95), rnd.uniform(0.34, 0.46), 0.07, bevel=0.03, seg=1)
        c = K.jitter(K.mix(P["stone"], P["stone_hi"], rnd.random()), rnd)
        K.grad_z(st, K.mix(c, P["stone_moss"], 0.5), c)
        a.add(st, "base", "root", R('Z', ang) @ T(0, -(I.LANDING_INNER + rnd.uniform(-0.06, 0.06)), -0.02) @ R('Z', rnd.uniform(-7, 7)), smooth=30)
    return a.finish(ao_strength=0.4)


def god_rays(sun_dir, spots, length=46.0):
    """Soft additive light shafts through the cloud gaps."""
    m = bpy.data.materials.new("sky_ray")
    nt = m.node_tree
    if nt is None:
        m.use_nodes = True
        nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out = N("ShaderNodeOutputMaterial")
    attr = N("ShaderNodeAttribute")
    attr.attribute_name = K.COL
    em = N("ShaderNodeEmission")
    em.inputs["Color"].default_value = (1.0, 0.93, 0.72, 1)
    L(attr.outputs["Color"], em.inputs["Strength"])
    tr = N("ShaderNodeBsdfTransparent")
    add = N("ShaderNodeAddShader")
    L(em.outputs[0], add.inputs[0])
    L(tr.outputs[0], add.inputs[1])
    L(add.outputs[0], out.inputs["Surface"])
    for attr_name, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
        try:
            setattr(m, attr_name, val)
        except Exception:
            pass
    m.use_backface_culling = False
    d = Vector(sun_dir).normalized()
    for k, (x, y, w) in enumerate(spots):
        bm = K.new_bm()
        layer = K.lay(bm)
        side = d.cross(Vector((0, 0, 1))).normalized()
        base = Vector((x, y, 0.0))
        rows = []
        for j in range(7):
            t = j / 6
            p = base - d * (length * t)
            row = []
            for i in range(5):
                u = i / 4 - 0.5
                v = bm.verts.new(p + side * (u * w * (1 + 0.5 * t)))
                a_ = (1 - abs(u) * 2) ** 1.5 * (0.5 + 0.5 * math.sin(t * math.pi)) * 0.20
                v[layer] = (a_, a_, a_, 1.0)
                row.append(v)
            rows.append(row)
        for j in range(6):
            for i in range(4):
                bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
        me = bpy.data.meshes.new(f"ray_{k}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(m)
        ob = bpy.data.objects.new(f"ray_{k}", me)
        ob.visible_shadow = False
        bpy.context.scene.collection.objects.link(ob)


def _freeze_pose(rig, new_actions, clip, t):
    """Put an imported unit into one frame of one of its clips and drop the animation."""
    act = next((a for a in new_actions if a.name.split(".")[0] == clip), None)
    if act is None:
        return
    ad = rig.animation_data or rig.animation_data_create()
    for tr in ad.nla_tracks:
        tr.mute = True
    ad.action = act
    if getattr(act, "slots", None) and getattr(ad, "action_slot", None) is None:
        ad.action_slot = act.slots[0]
    f0, f1 = act.frame_range
    bpy.context.scene.frame_set(int(round(f0 + (f1 - f0) * t)))
    bpy.context.view_layer.update()
    basis = {pb.name: pb.matrix_basis.copy() for pb in rig.pose.bones}
    rig.animation_data_clear()
    for pb in rig.pose.bones:
        pb.matrix_basis = basis[pb.name]


def load_units(folder, team):
    """Import finished unit GLBs, pose each from one of its clips and stand them in the yard."""
    spots = {  # x, y, yaw, clip, time in clip (0..1)
        "kindling": [(-4.2, 0.2, -50, "idle", 0.10), (-3.4, 1.2, -62, "move", 0.30), (-4.7, 1.5, -40, "idle", 0.55),
                     (-3.0, -0.3, -58, "attack", 0.30), (-3.9, 2.4, -70, "move", 0.80)],
        "glintshot": [(-2.6, -1.9, -48, "idle", 0.2), (-1.6, -2.3, -40, "attack", 0.45), (-2.1, -1.0, -60, "idle", 0.7),
                      (-0.9, -1.4, -52, "attack", 0.30)],
        "cragback": [(-0.5, 2.5, -58, "idle", 0.3)],
        "orrin": [(0.7, 0.4, -50, "idle", 0.25)],
    }
    placed = []
    for name, pts in spots.items():
        path = os.path.join(folder, name + ".glb")
        if not os.path.isfile(path):
            print("no unit", path)
            continue
        for (x, y, yaw, clip, t) in pts:
            before = set(bpy.data.objects)
            acts_before = set(bpy.data.actions)
            bpy.ops.import_scene.gltf(filepath=path)
            new = [o for o in bpy.data.objects if o not in before]
            new_actions = [a for a in bpy.data.actions if a not in acts_before]
            rig = next((o for o in new if o.type == 'ARMATURE'), None)
            for o in [o for o in new if o.type == 'MESH' and rig is not None and o.find_armature() != rig]:
                new.remove(o)
                bpy.data.objects.remove(o, do_unlink=True)
            if rig is not None:
                _freeze_pose(rig, new_actions, clip, t)
            roots = [o for o in new if o.parent is None]
            holder = bpy.data.objects.new(f"{name}_holder", None)
            bpy.context.scene.collection.objects.link(holder)
            for r_ in roots:
                r_.parent = holder
            holder.location = (x, y, 0)
            holder.rotation_euler = (0, 0, math.radians(yaw))
            for o in new:
                if o.type == 'MESH':
                    K.apply_unit_materials(o, team)
            placed.append(holder)
    bpy.context.scene.frame_set(1)
    return placed


SHOTS = {
    # name: (camera location, look-at, lens)
    "hero": ((-24.0, -20.0, 9.2), (3.0, 0.2, 2.2), 40.0),
    "play": ((-20.0, -17.5, 12.5), (3.5, 0.0, 1.6), 42.0),
    "top": ((-4.0, -24.0, 30.0), (6.0, 0.0, 0.0), 40.0),
    "wide": ((-58.0, -52.0, 9.0), (2.0, 0.0, -5.0), 34.0),
    "close": ((-11.5, -7.2, 3.9), (-1.3, 0.5, 1.30), 36.0),
}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--shots", default="hero")
    ap.add_argument("--size", default="1920x1080")
    ap.add_argument("--team", default="poppy")
    ap.add_argument("--units", default="")
    ap.add_argument("--draft", action="store_true")
    ap.add_argument("--save", default="")
    ap.add_argument("--tag", default="")
    args = ap.parse_args(argv)
    t_start = time.time()
    K.reset()
    rnd = random.Random(2)
    lib = Library()
    rects = footprints()

    island = I.build_island(SEED)
    paint_ground(island, rects)
    print(f"island {time.time() - t_start:.1f}s")
    for name, x, y, rot in LAYOUT:
        ob = lib.get(name)
        ob.location = (x, y, 0)
        ob.rotation_euler = (0, 0, rot * math.pi / 2)
        K.set_team(ob, args.team)
    place_walls(lib, args.team)
    landing_stones()
    scatter(rects, 9000 if args.draft else 34000, 900 if args.draft else 2600, args.draft)
    print(f"scatter {time.time() - t_start:.1f}s")

    # nature: trees and bushes hug the rim, rocks here and there
    for i in range(9):
        ang = rnd.uniform(0, 2 * math.pi)
        if abs(math.degrees(ang) % 360 - 225) < 45:
            continue  # keep the camera side open
        r = I.rim_radius(ang, SEED) - rnd.uniform(1.0, 1.9)
        tr = I.build_cloud_tree(seed=i, h=rnd.uniform(2.4, 3.6), blossom=(i % 4 == 0))
        tr.location = (math.cos(ang) * r, math.sin(ang) * r, 0)
    for i in range(26):
        ang = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(15.0, 21.6)
        x, y = math.cos(ang) * r, math.sin(ang) * r
        if blocked(x, y, rects, 0.5):
            continue
        ob = I.build_bush(seed=i, r=rnd.uniform(0.22, 0.42)) if i % 3 else I.build_rock(seed=i, r=rnd.uniform(0.3, 0.7))
        ob.location = (x, y, 0)
    # waterfalls
    falls = []
    for th in (-18.0, 62.0, 205.0):
        root, foot = I.build_waterfall(theta_deg=th, width=1.8, drop=16.0, seed=SEED)
        falls.append(foot)
    # floating islets with a tree each, beyond the east and north rim
    for i, (x, y, z, r) in enumerate(((34.0, 6.0, 1.0, 3.0), (46.0, -12.0, 3.5, 4.5), (31.0, 25.0, -2.0, 2.4), (98.0, 52.0, 0.0, 11.0),
                                     (33.0, -24.0, -4.0, 2.2), (10.0, 44.0, 2.0, 4.0), (-32.0, 22.0, 0.0, 2.6))):
        isl = I.build_islet(seed=i + 1, r=r)
        isl.location = (x, y, z)
        tr = I.build_cloud_tree(seed=40 + i, h=min(4.5, r * 1.1), blossom=(i % 3 == 1))
        tr.location = (x + r * 0.2, y, z + r * 0.09)
    # clouds: a sea below, a few banks behind
    crn = random.Random(9)
    for i in range(46):
        ang = crn.uniform(0, 2 * math.pi)
        d = crn.uniform(42, 190)
        z = crn.uniform(-34, -10) if i % 3 else crn.uniform(-6, 30)
        # keep the air between the camera and the stronghold clear
        if abs((math.degrees(ang) - 220) % 360 - 0) < 38 or abs((math.degrees(ang) - 220) % 360 - 360) < 38:
            if z > -14:
                z = crn.uniform(-34, -16)
        cl = I.build_cloud(seed=i, size=crn.uniform(7, 18) * (1 + d / 140))
        cl.location = (math.cos(ang) * d, math.sin(ang) * d, z)
        cl.rotation_euler = (0, 0, crn.uniform(0, 6.28))
    # two high clouds between the sun and the island: soft cloud shadows drift over the meadow
    sd = Vector((0.62, -0.30, -0.70)).normalized()
    for k, (gx, gy, size) in enumerate(((-14.0, -15.0, 9.0), (17.0, 14.0, 11.0), (-12.0, 16.0, 8.0))):
        cl = I.build_cloud(seed=70 + k, size=size)
        cl.location = Vector((gx, gy, 0.0)) - sd * 95.0
        for ob in [cl] + list(cl.children_recursive):
            ob.visible_camera = False
    for foot in falls:  # mist where each waterfall dissolves
        cl = I.build_cloud(seed=90 + int(foot.x), size=3.2)
        cl.location = (foot.x, foot.y, foot.z - 0.5)

    if args.units:
        load_units(args.units, args.team)

    sun_dir = (0.62, -0.30, -0.70)
    K.setup_world()
    K.add_sun(direction=sun_dir, strength=3.1)
    # Aether light spills from the Starheart
    K.add_point((5.0, 1.0, 2.6), K.hx("#8CF6E4"), energy=900.0, radius=1.4)
    god_rays(sun_dir, [(6.0, 15.0, 9.0), (17.0, 1.0, 7.0)])
    w, h = (int(v) for v in args.size.split("x"))
    os.makedirs(args.out, exist_ok=True)
    if args.save:
        bpy.ops.wm.save_as_mainfile(filepath=args.save)
    for shot in [s.strip() for s in args.shots.split(",") if s.strip()]:
        loc, look, lens = SHOTS[shot]
        cam = K.add_camera(loc, look, lens=lens)
        K.setup_render(w, h, samples=16 if args.draft else 64, mist=(70.0, 420.0, (0.72, 0.88, 0.97)))
        K.render(os.path.join(args.out, f"corner_{shot}{args.tag}.png"))
        bpy.data.objects.remove(cam)
    print(f"total {time.time() - t_start:.1f}s")


main()
