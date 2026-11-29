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
import sky_parts as SP  # noqa: E402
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
    # tier II economy buildings
    ("aether_well", 4.5, 6.5, 0),
    ("aether_cistern", 9.5, 0.5, 3),
    ("shard_reliquary", -5.0, 6.0, 0),
    # army buildings that fit inside the walls (the Muster Field, Sky Dock and Paragon Sanctum need more room)
    ("invocation_forge", -4.5, -2.5, 1),
    ("garrison_hall", 0.5, -7.5, 2),
    ("research_spire", 10.5, -7.5, 3),
    ("wisp_lodge", 7.0, -8.0, 0),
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
    # with the grade baked in, the island is already in final colours, so the worn earth must be too
    soil = K.hx("#8F7A55") if K.BAKE_GRADE else K.mix(P["path"], P["soil"], 0.35)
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


def scatter(rects, count_grass, count_flowers, draft=False, tall_k=1.0):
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
        tuft = I.grass_tuft(ground, seed=placed, blades=rnd.randint(4, 6), h=0.085 * tall_k * tall * rnd.uniform(0.7, 1.35), spread=0.10 * tall_k ** 0.5)
        K.merge(field, tuft, T(x, y, 0) @ R('Z', rnd.uniform(0, 360)))
        tuft.free()
        placed += 1
    a.add(field, "base", smooth=80 if K.SOFT else None)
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
    if K.SOFT:   # blades take the ground's upward normal, so they shade like the meadow instead of as dark spikes
        try:
            me = root.data
            me.normals_split_custom_set_from_vertices([(0.0, 0.0, 1.0)] * len(me.vertices))
        except Exception as e:  # noqa: BLE001
            print("meadow normals:", e)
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
        "kindling": [(-4.2, 0.2, -50, "idle", 0.10), (-3.4, 1.2, -62, "walk", 0.30), (-4.7, 1.5, -40, "idle", 0.55),
                     (-3.0, -0.3, -58, "attack", 0.30), (-3.9, 2.4, -70, "walk", 0.80)],
        "glintshot": [(-2.6, -1.9, -48, "idle", 0.2), (-1.6, -2.3, -40, "attack", 0.45), (-2.1, -1.0, -60, "idle", 0.7),
                      (-0.9, -1.4, -52, "attack", 0.30)],
        "cragback": [(-0.5, 2.5, -58, "idle", 0.3)],
        "orrin": [(0.7, 0.4, -50, "idle", 0.25)],
        # the creature batch stands on the meadow outside the south-west corner of the walls (the "raid" shot);
        # a sixth number lifts a flyer off the ground
        "colossus": [(-8.2, -11.9, -30, "idle", 0.2)],
        "tuskram": [(-7.0, -14.3, -62, "walk", 0.2), (-5.3, -14.4, -40, "idle", 0.5)],
        "siegetortoise": [(-10.6, -10.0, -28, "walk", 0.3)],
        "thundermanta": [(-5.0, -15.4, -55, "walk", 0.15, 2.4)],
        "mendwing": [(-8.9, -14.5, -50, "walk", 0.4, 1.7)],
        "skywhale": [(-13.2, -9.4, -38, "walk", 0.5, 3.0)],
    }
    spots["glintshot"].append((-8.3, -13.5, -45, "idle", 0.4))
    spots["kindling"].append((-9.4, -13.6, -45, "idle", 0.3))
    placed = []
    for name, pts in spots.items():
        path = os.path.join(folder, name + ".glb")
        if not os.path.isfile(path):
            print("no unit", path)
            continue
        for (x, y, yaw, clip, t, *lift) in pts:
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
            holder.location = (x, y, lift[0] if lift else 0)
            holder.rotation_euler = (0, 0, math.radians(yaw))
            holder.scale = (UNIT_SCALE, UNIT_SCALE, UNIT_SCALE)
            for o in new:
                if o.type == 'MESH':
                    K.apply_unit_materials(o, team)
            placed.append(holder)
    bpy.context.scene.frame_set(1)
    return placed


LOOK_KIT = {"toon": "toon", "ink": "ink", "pbr": "pbr", "golden": "pbr", "dusk": "pbr", "b": "pbr"}


LIGHT_B = (8.5, 0.55)


def light_scene(look):
    """Sky, sun and lamps for one look. Returns the render settings that go with it."""
    sun_dir = (0.62, -0.30, -0.70)
    heart = (5.0, 1.0, 2.6)
    teal = K.hx("#8CF6E4")
    if look in ("toon", "ink"):
        K.setup_world()
        K.add_sun(direction=sun_dir, strength=3.1)
        K.add_point(heart, teal, energy=900.0, radius=1.4)
        if look == "toon":
            god_rays(sun_dir, [(6.0, 15.0, 9.0), (17.0, 1.0, 7.0)])
        return dict(mist=(70.0, 420.0, (0.72, 0.88, 0.97)))
    if look == "b":        # style B, stylised realism: clear natural sunlight, real materials
        # LIGHT_B = (sun strength, sky fill strength); --light overrides it to try a stronger or softer sun
        K.setup_world(zenith="#0E5A9C", horizon="#3D9CC4", below="#6DB4CC", ambient=(0.74, 0.82, 0.96), ambient_strength=LIGHT_B[1])
        K.add_sun(direction=sun_dir, strength=LIGHT_B[0], color=(1.0, 0.92, 0.78), angle_deg=4.0)
        K.add_point(heart, teal, energy=2500.0, radius=1.4)
        return dict(mist=(90.0, 520.0, (0.34, 0.58, 0.95)), view="AgX", view_look="AgX - Punchy", raytrace=True,
                    bloom_strength=0.35, bloom_threshold=1.8, exposure=0.0, saturation=1.08, paint=4)
    if look == "pbr":      # clear midday, real materials
        K.setup_world(ambient_strength=0.55, haze=0.0005)
        K.add_sun(direction=sun_dir, strength=9.0, color=(1.0, 0.94, 0.84), angle_deg=1.2)
        K.add_point(heart, teal, energy=2500.0, radius=1.4)
        return dict(mist=None, view="AgX", view_look="AgX - Punchy", raytrace=True, bloom_strength=0.35, bloom_threshold=2.2)
    if look == "golden":   # low warm sun, long shadows, light shafts
        K.setup_world(zenith="#3A6CC0", horizon="#F9C88A", below="#EDB98F", ambient=(0.55, 0.62, 0.95),
                      ambient_strength=0.40, haze=0.0035)
        K.add_sun(direction=(0.82, -0.30, -0.30), strength=11.0, color=(1.0, 0.66, 0.36), angle_deg=1.5)
        K.add_point(heart, teal, energy=4000.0, radius=1.4)
        return dict(mist=None, view="AgX", view_look="AgX - Punchy", raytrace=True, bloom_strength=0.5, bloom_threshold=2.0)
    # dusk: the meteor-streaked Starfall sky, lit by Aether and lamplight
    K.setup_world(zenith="#141A4A", horizon="#C76B93", below="#3F3470", ambient=(0.40, 0.45, 0.95),
                  ambient_strength=0.45, haze=0.0025)
    K.add_sun(direction=(0.70, -0.40, -0.22), strength=2.2, color=(0.80, 0.55, 0.95), angle_deg=2.0)
    K.add_point(heart, teal, energy=9000.0, radius=1.4, shadow=True)
    for name, x, y, rot in LAYOUT:
        if name == "starheart":
            continue
        fp = 2 if name in ("bolt_turret", "watchspire") else 3
        for dx, dy in ((0, -1), (-1, 0)):
            K.add_point((x + dx * (fp / 2 + 0.5), y + dy * (fp / 2 + 0.5), 1.4), (1.0, 0.70, 0.40), energy=600.0, radius=0.35)
    a = K.Asset("meteors", (1, 1), "scenery")
    for i in range(6):
        p0 = Vector((70.0 + 22.0 * i, 30.0 + 26.0 * (i % 3), 62.0 - 6.0 * i))
        streak = K.beam(p0, p0 + Vector((-9.0, -3.0, -8.0)), 0.30, 0.30, 0.0, color=P["aether_core"])
        a.add(streak, "glow", smooth=None)
    a.finish(ao=False, edges=False)
    return dict(mist=None, view="AgX", view_look="AgX - Punchy", raytrace=True, bloom_strength=0.8, bloom_threshold=1.6, exposure=0.6)


def add_outlines(thickness=0.022):
    """Ink lines by the inverted-hull trick: a dark shell, slightly larger, seen only from inside."""
    ink = bpy.data.materials.new("ink_line")
    if ink.node_tree is None:
        ink.use_nodes = True
    ink.node_tree.nodes.clear()
    out = ink.node_tree.nodes.new("ShaderNodeOutputMaterial")
    em = ink.node_tree.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (0.05, 0.04, 0.09, 1)
    ink.node_tree.links.new(em.outputs[0], out.inputs["Surface"])
    ink.use_backface_culling = True
    skip = ("meadow", "island", "cloud", "landing", "ray", "waterfall", "meteors")
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or ob.data.name.startswith(skip) or len(ob.data.polygons) > 60000:
            continue
        if ink.name not in [m.name for m in ob.data.materials if m]:
            ob.data.materials.append(ink)
        md = ob.modifiers.new("ink", 'SOLIDIFY')
        md.thickness = thickness
        md.offset = 1.0
        md.use_flip_normals = True
        md.use_rim = False
        md.material_offset = 99


# Units are stored at their old size (a 1.7 m scout). Shown at half size they stand about 0.85 tile, which is
# in proportion with doors one tile tall. Set by --unit-scale.
UNIT_SCALE = 1.0

SHOTS = {
    "bclose": ((-9.2, -6.6, 2.9), (-1.6, 0.5, 0.75), 36.0),
    "bwide": ((-33.0, -28.0, 17.0), (1.5, 0.0, 1.0), 44.0),
    "style": ((-13.5, -9.5, 5.4), (-0.6, 0.8, 1.5), 32.0),
    # name: (camera location, look-at, lens)
    "hero": ((-24.0, -20.0, 9.2), (3.0, 0.2, 2.2), 40.0),
    "play": ((-20.0, -17.5, 12.5), (3.5, 0.0, 1.6), 42.0),
    "raid": ((-19.5, -22.5, 8.2), (-8.8, -11.6, 1.9), 35.0),
    "defs": ((-20.5, -20.5, 9.5), (-11.0, -11.0, 1.9), 30.0),
    "top": ((-4.0, -24.0, 30.0), (6.0, 0.0, 0.0), 40.0),
    "wide": ((-58.0, -52.0, 9.0), (2.0, 0.0, -5.0), 34.0),
    "close": ((-11.5, -7.2, 3.9), (-1.3, 0.5, 1.30), 36.0),
}


def probe(cam, spec):
    """Debug aid: print which object is under each frame point, so an odd shape in a render can be named."""
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    tr, br, bl, tl = cam.data.view_frame(scene=sc)
    for item in spec.split(";"):
        fx, fy = (float(v) for v in item.split(","))
        d = (cam.matrix_world.to_3x3() @ (tl + (tr - tl) * fx + (bl - tl) * fy)).normalized()
        hit, loc, _n, _i, ob, _m = sc.ray_cast(dg, cam.matrix_world.translation, d)
        print(f"PROBE {fx},{fy}: " + (f"{ob.name} (parent {ob.parent.name if ob.parent else '-'}) at ({loc.x:.1f}, {loc.y:.1f}, {loc.z:.1f})" if hit else "nothing"))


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
    ap.add_argument("--unit-scale", type=float, default=1.0)
    ap.add_argument("--level", type=int, default=5, help="building level to show: below 3 hides the level 3 look, below 5 the level 5 look")
    ap.add_argument("--orbit", type=int, default=0, help="also render this many frames of a slow arc around the base, as corner_orbit<tag>_NNNN.png")
    ap.add_argument("--orbit-sweep", type=float, default=70.0, help="degrees the orbit arc covers")
    ap.add_argument("--orbit-shot", default="play", help="the shot whose height, distance and aim the orbit keeps")
    ap.add_argument("--light", default="", help="style B only: 'sun,fill' strengths, default 8.5,0.55")
    ap.add_argument("--probe", default="", help="debug: name what is under frame points 'x,y;x,y' (fractions from the top left) instead of rendering")
    ap.add_argument("--look", default="toon", choices=sorted(LOOK_KIT))
    ap.add_argument("--extra", default="", help="more structures to stand outside the walls: 'name,x,y,rot[,hidden];...'")
    args = ap.parse_args(argv)
    t_start = time.time()
    K.reset()
    global UNIT_SCALE, LIGHT_B
    UNIT_SCALE = args.unit_scale
    if args.light:
        LIGHT_B = tuple(float(v) for v in args.light.split(","))
    K.LOOK = LOOK_KIT[args.look]
    K.GLOW_BOOST = 2.4 if args.look == "dusk" else 1.0
    rich = args.look == "b"   # style B: finer roofs, leafier trees, boulders, taller grass
    SP.ROOF_DETAIL = 1.7 if rich else 1.0
    SP.ROOF_ROLE = "roof" if rich else "team"
    tex_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "textures")
    K.TEXTURE_DIR = tex_dir if (rich and os.path.isdir(tex_dir)) else ""
    K.BAKE_GRADE = rich   # the grade lives in the vertex colours, exactly as the game will read them
    K.WEATHER = 1.0 if rich else 0.0
    K.SOFT = rich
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
    for item in [e for e in args.extra.split(";") if e.strip()]:
        f = [v.strip() for v in item.split(",")]
        ob = lib.get(f[0])
        ob.location = (float(f[1]), float(f[2]), 0)
        ob.rotation_euler = (0, 0, float(f[3]) * math.pi / 2)
        K.set_team(ob, args.team)
        # An Ambush Coil as it looks while it hides: the coil is down. List a risen one before a hidden one: the
        # first of a kind is the built model itself and later ones are copies of it as it then stands.
        if len(f) > 4 and f[4] == "hidden":
            for ch in ob.children:
                if ch.name.split(".")[1:2] == ["coil"]:
                    ch.location.z -= B.COIL_TRAVEL
    place_walls(lib, args.team)
    landing_stones()
    # style B: the meadow is a soft painted carpet, so only a light sprinkle of blades and flowers
    if not rich:   # style B has no blades or flowers: at game distance they read as dark specks, not as grass
        scatter(rects, 9000 if args.draft else 34000, 900 if args.draft else 2600, args.draft, tall_k=1.0)
    print(f"scatter {time.time() - t_start:.1f}s")

    # nature: trees and bushes hug the rim, rocks here and there
    for i in range(9):
        ang = rnd.uniform(0, 2 * math.pi)
        if abs(math.degrees(ang) % 360 - 225) < 45:
            continue  # keep the camera side open
        r = I.rim_radius(ang, SEED) - rnd.uniform(1.0, 1.9)
        tr = I.build_cloud_tree(seed=i, h=rnd.uniform(2.4, 3.6) * (1.25 if rich else 1.0), blossom=(i % 4 == 0) and not rich, leafy=rich)
        tr.location = (math.cos(ang) * r, math.sin(ang) * r, 0)
    for i in range(26):
        ang = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(15.0, 21.6)
        x, y = math.cos(ang) * r, math.sin(ang) * r
        if blocked(x, y, rects, 0.5):
            continue
        if i % 3:
            ob = I.build_bush(seed=i, r=rnd.uniform(0.22, 0.42))
        else:
            ob = I.build_rock(seed=i, r=rnd.uniform(0.3, 0.7) * (1.6 if rich else 1.0), smooth=50 if rich else None, sub=3 if rich else 2)
        ob.location = (x, y, 0)
    if rich:  # style B: a wooded, rocky island around the stronghold
        vr = random.Random(21)
        x0, y0, x1, y1 = WALL_RECT
        count = 0
        tries = 0
        while count < 34 and tries < 800:
            tries += 1
            ang = vr.uniform(0, 2 * math.pi)
            r = vr.uniform(12.5, 21.0)
            x, y = math.cos(ang) * r, math.sin(ang) * r
            if x0 - 1.5 < x < x1 + 2.5 and y0 - 1.5 < y < y1 + 2.5:
                continue
            if x < -6 and y < -6 and vr.random() < 0.75:
                continue  # keep the camera side fairly open
            tr = I.build_cloud_tree(seed=100 + count, h=vr.uniform(3.0, 5.2), blossom=False, leafy=True)
            tr.location = (x, y, 0)
            count += 1
        for i in range(46):
            ang = vr.uniform(0, 2 * math.pi)
            r = vr.uniform(11.0, 22.0)
            x, y = math.cos(ang) * r, math.sin(ang) * r
            if x0 - 1.0 < x < x1 + 2.0 and y0 - 1.0 < y < y1 + 2.0:
                continue
            if i % 2:
                ob = I.build_rock(seed=300 + i, r=vr.uniform(0.5, 1.5), smooth=50, sub=3)
            else:
                ob = I.build_bush(seed=300 + i, r=vr.uniform(0.4, 0.8))
            ob.location = (x, y, 0)
    if rich:  # soft low mounds of meadow, in loose drifts, so the lawn is not one empty plane
        tr_ = random.Random(33)
        count = 0
        tries = 0
        while count < 170 and tries < 4000:
            tries += 1
            ang = tr_.uniform(0, 2 * math.pi)
            r = math.sqrt(tr_.random()) * 20.5
            x, y = math.cos(ang) * r, math.sin(ang) * r
            if blocked(x, y, rects, 0.45):
                continue
            if WALL_RECT[0] < x < WALL_RECT[2] + 1 and WALL_RECT[1] < y < WALL_RECT[3] + 1:
                continue   # the lawn inside the walls stays clear, so troops and buildings read cleanly
            if noise.noise(Vector((x * 0.13, y * 0.13, 41.0))) < 0.02:
                continue
            ob = I.build_tussock(seed=500 + count, r=tr_.uniform(0.28, 0.75), ground=I.grass_color(x, y, SEED))
            ob.location = (x, y, 0)
            ob.rotation_euler = (0, 0, tr_.uniform(0, 6.28))
            count += 1
    # waterfalls
    falls = []
    for th in (-18.0, 62.0, 205.0):
        root, foot = I.build_waterfall(theta_deg=th, width=1.8, drop=16.0, seed=SEED)
        falls.append(foot)
    # floating islets with a tree each, beyond the east and north rim
    for i, (x, y, z, r) in enumerate(((34.0, 6.0, 1.0, 3.0), (46.0, -12.0, 3.5, 4.5), (31.0, 25.0, -2.0, 2.4), (98.0, 52.0, -13.0 if rich else 0.0, 11.0),
                                     (33.0, -24.0, -4.0, 2.2), (10.0, 44.0, 2.0, 4.0), (-32.0, 22.0, 0.0, 2.6))):
        isl = I.build_islet(seed=i + 1, r=r)
        isl.location = (x, y, z)
        tr = I.build_cloud_tree(seed=40 + i, h=min(4.5, r * 1.1), blossom=(i % 3 == 1) and not rich, leafy=rich)
        tr.location = (x + r * 0.2, y, z + r * 0.09)
    # clouds: a sea below, a few banks behind
    crn = random.Random(9)
    for i in range(46):
        ang = crn.uniform(0, 2 * math.pi)
        d = crn.uniform(42, 190)
        z = crn.uniform(-34, -10) if i % 3 else crn.uniform(-6, 30)
        # keep the air between the camera and the stronghold clear
        clear = 58 if rich else 38
        if abs((math.degrees(ang) - 220) % 360 - 0) < clear or abs((math.degrees(ang) - 220) % 360 - 360) < clear:
            if z > -14:
                z = crn.uniform(-34, -16)
        cl = I.build_cloud(seed=i, size=crn.uniform(7, 18) * (1 + d / 140))
        if rich:   # no self-shadow: big soft clouds otherwise show their triangles along the shadow line
            for ob in [cl] + list(cl.children_recursive):
                ob.visible_shadow = False
                if d < 125 and ob.type == 'MESH':   # round outlines on the clouds near enough to show their triangles
                    mod = ob.modifiers.new("soft", 'SUBSURF')
                    mod.levels = mod.render_levels = 1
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

    for ob in bpy.data.objects:   # looks by level: the add-on nodes are shown from level 3 and from level 5
        if (".level_3" in ob.name and args.level < 3) or (".level_5" in ob.name and args.level < 5):
            ob.hide_render = True
    render_kw = light_scene(args.look)
    if args.look == "ink":
        add_outlines()
    w, h = (int(v) for v in args.size.split("x"))
    os.makedirs(args.out, exist_ok=True)
    if args.save:
        bpy.ops.wm.save_as_mainfile(filepath=args.save)
    for shot in [s.strip() for s in args.shots.split(",") if s.strip()]:
        loc, look, lens = SHOTS[shot]
        cam = K.add_camera(loc, look, lens=lens)
        K.setup_render(w, h, samples=16 if args.draft else 64, **render_kw)
        if args.probe:
            probe(cam, args.probe)
            bpy.data.objects.remove(cam)
            continue
        K.render(os.path.join(args.out, f"corner_{shot}{args.tag}.png"))
        bpy.data.objects.remove(cam)
    if args.orbit > 1:   # a slow arc at the height and distance of a shot ('play' looks at the base)
        loc0, look0, lens0 = SHOTS[args.orbit_shot]
        look_v = Vector(look0)
        off = Vector(loc0) - look_v
        radius, height, az0 = math.hypot(off.x, off.y), off.z, math.atan2(off.y, off.x)
        K.setup_render(w, h, samples=16 if args.draft else 64, **render_kw)
        for i in range(args.orbit):
            u = i / (args.orbit - 1)
            az = az0 + math.radians(args.orbit_sweep) * (0.5 - 0.5 * math.cos(u * math.pi) - 0.5)   # eased
            cam = K.add_camera((look_v.x + radius * math.cos(az), look_v.y + radius * math.sin(az), look_v.z + height), look0, lens=lens0)
            K.render(os.path.join(args.out, f"corner_orbit{args.tag}_{i:04d}.png"))
            bpy.data.objects.remove(cam)
    print(f"total {time.time() - t_start:.1f}s")


main()
