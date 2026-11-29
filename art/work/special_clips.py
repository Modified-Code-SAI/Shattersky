"""One-off: three special clips and two timing matters in unit_animate.py.

- "leap" for the Vaulter, "blink" for the Phasewalker and "charge" for the Tuskram, as agreed with the
  simulation and renderer threads.
- Every clip now starts at time 0. The keys used to start one frame in, so a game engine held the first pose for
  42 ms at the start of every clip and once in every cycle of a walk.
- The ground one cycle of a walk or a charge covers is measured from the skinned feet and written into the file
  (sky_stride_<clip>), and so is the moment the leap lands (sky_land_leap), for the manifest.
"""
import io
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "unit_animate.py")
s = io.open(p, encoding="utf-8").read()
assert "def leap(" not in s

# ---------------------------------------------------------------------------------- the clips
a = '''ATTACKS = {"kindling": (attack_kindling, 20),'''
b = '''LEAP_LAND = 0.79   # the part of the leap clip at which the feet touch the ground


def leap(S, t, unit):
    """The Vaulter's leap, played in place: the simulation carries the body up and over. A short plant, a tucked
    forward somersault that is finished before the landing, legs out to land at LEAP_LAND, then a crouch that
    plays on the ground."""
    plant = bump(t, 0.0, 0.05, 0.12)
    tuck = hold(t, 0.06, 0.20, 0.60, LEAP_LAND - 0.02)
    turn = ease((t - 0.08) / (LEAP_LAND - 0.14))
    crouch = bump(t, LEAP_LAND - 0.02, LEAP_LAND + 0.07, 1.0)
    pose = base_pose(S, 0, 0)
    add(pose, {"pelvis": (360 * turn + 12 * plant + 10 * crouch, 0, 0),
               "spine_01": (18 * tuck + 8 * plant + 8 * crouch, 0, 0), "spine_02": (16 * tuck, 0, 0), "spine_03": (12 * tuck, 0, 0),
               "neck": (14 * tuck - 8 * crouch, 0, 0), "head": (10 * tuck, 0, 0)})
    for side in (".L", ".R"):
        add(pose, {"thigh" + side: (-34 * plant - 96 * tuck - 42 * crouch, 0, 0),
                   "shin" + side: (56 * plant + 118 * tuck + 74 * crouch, 0, 0),
                   "foot" + side: (-20 * plant - 10 * tuck - 28 * crouch, 0, 0),
                   "upperarm" + side: (-30 * plant - 70 * tuck - 24 * crouch, 0, 0),   # arms forward, round the knees
                   "forearm" + side: (-50 * tuck - 16 * crouch, 0, 0)})
    h = S["h"]
    return pose, Vector((0, 0, -0.06 * h * plant - 0.10 * h * crouch))


def blink(S, t, unit):
    """The Phasewalker's arrival: it comes out of the blink folded small, snaps open past its stance and settles.
    It cannot attack until the clip is over."""
    fold = 1.0 - ease(t / 0.45)
    snap = bump(t, 0.30, 0.58, 1.0)
    pose = base_pose(S, 0, 0)
    add(pose, {"pelvis": (16 * fold - 4 * snap, 0, 0), "spine_01": (20 * fold - 8 * snap, 0, 0),
               "spine_02": (16 * fold - 8 * snap, 0, 0), "spine_03": (10 * fold - 6 * snap, 0, 0),
               "neck": (16 * fold - 10 * snap, 0, 0), "head": (10 * fold, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"thigh" + side: (-48 * fold, 0, 0), "shin" + side: (86 * fold, 0, 0), "foot" + side: (-30 * fold, 0, 0),
                   "upperarm" + side: (-34 * fold + 10 * snap, sign * (22 * fold - 30 * snap), 0),
                   "forearm" + side: (-84 * fold - 8 * snap, 0, 0)})
    h = S["h"]
    return pose, Vector((0, 0, -0.135 * h * fold + 0.012 * h * snap))


ATTACKS = {"kindling": (attack_kindling, 20),'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''def q_die(S, t, unit):
'''
b = '''CHARGE_STANCE = 0.33   # the share of a gallop cycle in which a foot is on the ground


def q_charge(S, t, unit):
    """The Tuskram's charge: a low gallop with the head down. A foot is on the ground for only a third of the cycle
    and sweeps back fast in that time, which is what makes the ground it covers long: about 1.7 tiles a cycle.
    The hind pair lands, then the front pair, each pair's two feet a moment apart."""
    f, A = CHARGE_STANCE, S.get("gallop", 40.0)
    pose = q_base(S, t, breathe=0.0)
    for (up, low, _), side, ph in ((HIND, ".L", 0.0), (HIND, ".R", 0.12), (FRONT, ".L", 0.50), (FRONT, ".R", 0.62)):
        u = (t + ph) % 1.0
        if u < f:                      # planted: the leg sweeps from forward to back
            ang, lift = -A * cos(pi * u / f), 0.0
        else:                          # in the air: it folds and comes forward again
            k = (u - f) / (1 - f)
            ang, lift = A * cos(pi * k), sin(pi * k)
        pose[up + side] = (ang, 0, 0)
        pose[low + side] = (A * 1.2 * lift, 0, 0)
    p = 2 * pi * t
    add(pose, {"pelvis": (5 * sin(p + 0.9), 0, 0), "spine_02": (-5 * sin(p + 0.5), 0, 0),
               "neck": (22 + 4 * sin(p), 0, 0), "head": (14, 0, 0)})
    return pose, Vector((0, 0, 0.05 * S["h"] * abs(sin(p + 0.4))))


def q_die(S, t, unit):
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''    if unit in QUADS:
        return {"idle": (q_idle, 48, True), "walk": (q_walk, MOVE_FRAMES[unit], True), "attack": (q_attack, CREATURE_ATTACK[unit], False),
                "die": (q_die_slump if "slump" in STYLE[unit] else q_die, 26, False), "land": (q_land, 14, False),
                "stunned": (q_stunned, 24, True), "airborne": (q_airborne, 16, True), "falling": (q_airborne, 16, True)}
'''
b = '''    if unit in QUADS:
        clips = {"idle": (q_idle, 48, True), "walk": (q_walk, MOVE_FRAMES[unit], True), "attack": (q_attack, CREATURE_ATTACK[unit], False),
                 "die": (q_die_slump if "slump" in STYLE[unit] else q_die, 26, False), "land": (q_land, 14, False),
                 "stunned": (q_stunned, 24, True), "airborne": (q_airborne, 16, True), "falling": (q_airborne, 16, True)}
        if unit == "tuskram":
            clips["charge"] = (q_charge, 12, True)     # 500 ms a cycle
        return clips
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''    if unit == "orrin":
        clips.update({"boulder_hurl": (boulder_hurl, 40, False), "ground_slam": (ground_slam, 34, False), "titanform": (titanform, 44, False)})
    return clips
'''
b = '''    if unit == "orrin":
        clips.update({"boulder_hurl": (boulder_hurl, 40, False), "ground_slam": (ground_slam, 34, False), "titanform": (titanform, 44, False)})
    if unit == "vaulter":
        clips["leap"] = (leap, 29, False)              # 1,208 ms, landing at 954
    if unit == "phasewalker":
        clips["blink"] = (blink, 10, False)            # 417 ms: the nearest whole frames to 400
    return clips
'''
assert s.count(a) == 1
s = s.replace(a, b)

# ---------------------------------------------------------------------------------- measuring the stride
a = '''def paint_from_texture(ob):
'''
b = '''# The bones that carry each foot. A front leg of a four-legged body is built as an arm.
BIPED_FEET = {"L": ("foot.L", "toe.L"), "R": ("foot.R", "toe.R")}
QUAD_FEET = {"hind L": ("foot.L",), "hind R": ("foot.R",), "front L": ("hand.L",), "front R": ("hand.R",)}
STRIDE_CLIPS = ("walk", "charge")


def sole_vertices(ob, unit):
    """For each foot, the lowest vertices that its bones hold more than half of: the sole."""
    out = {}
    for foot, bones in (QUAD_FEET if unit in QUADS else BIPED_FEET).items():
        idx = {ob.vertex_groups[b].index for b in bones if b in ob.vertex_groups}
        picked = sorted((v.co.z, v.index) for v in ob.data.vertices
                        if sum(g.weight for g in v.groups if g.group in idx) > 0.5)
        if picked:
            cut = picked[0][0] + 0.20 * (picked[-1][0] - picked[0][0])
            out[foot] = [i for z, i in picked if z <= cut]
    return out


def sole_positions(ob, soles):
    """Where each sole is now, front to back, on the posed mesh."""
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    out = {k: sum((ev.matrix_world @ me.vertices[i].co).y for i in idx) / len(idx) for k, idx in soles.items()}
    ev.to_mesh_clear()
    return out


def stride_of(track, length):
    """The ground one cycle covers. The clip plays in place, so a planted sole moves backward (+Y: the body
    faces -Y) at the speed the ground would pass. Take the frames in which each sole moves backward, average the
    distance a frame, and multiply by the frames in the cycle."""
    per_frame = []
    for ys in track.values():
        back = [ys[i + 1] - ys[i] for i in range(len(ys) - 1) if ys[i + 1] > ys[i]]
        if back:
            per_frame.append(sum(back) / len(back))
    return sum(per_frame) / len(per_frame) * length if per_frame else 0.0


def paint_from_texture(ob):
'''
assert s.count(a) == 1
s = s.replace(a, b)

# ---------------------------------------------------------------------------------- baking from time 0
a = '''    for name, (func, length, loop) in clip_table(unit).items():
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        last = length + 1 if loop else length
        for frame in range(1, last + 1):
            t = (frame - 1) / length if loop else (frame - 1) / (length - 1)
            pose, offset = func(S, t, unit)
            apply_pose(rig, rest, pose, offset)
            for pb in rig.pose.bones:
                pb.keyframe_insert("rotation_quaternion", frame=frame)
                if pb.name == "pelvis":
                    pb.keyframe_insert("location", frame=frame)
        baked.append((name, action, length, loop))
'''
b = '''    body = max(meshes, key=lambda o: len(o.data.vertices))
    soles = sole_vertices(body, unit) if unit not in FLYERS else {}
    strides = {}
    for name, (func, length, loop) in clip_table(unit).items():
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        # Keys run from frame 0 to frame `length`, so a clip lasts length / FPS seconds and starts at time 0. (They
        # used to start at frame 1, and a game engine then held the first pose for 42 ms at the start of every
        # clip and once in every cycle of a walk.) The last key of a looping clip is its first pose again.
        track = {k: [] for k in soles} if name in STRIDE_CLIPS else None
        for frame in range(0, length + 1):
            t = frame / length
            pose, offset = func(S, t, unit)
            apply_pose(rig, rest, pose, offset)
            for pb in rig.pose.bones:
                pb.keyframe_insert("rotation_quaternion", frame=frame)
                if pb.name == "pelvis":
                    pb.keyframe_insert("location", frame=frame)
            if track is not None:
                for k, y in sole_positions(body, soles).items():
                    track[k].append(y)
        if track:
            strides[name] = stride_of(track, length)
        baked.append((name, action, length, loop))
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''        strip = track.strips.new(name, 1, action)
'''
b = '''        strip = track.strips.new(name, 0, action)
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''    rig.scale = (rig.scale[0] * args.scale, rig.scale[1] * args.scale, rig.scale[2] * args.scale)
'''
b = '''    rig.scale = (rig.scale[0] * args.scale, rig.scale[1] * args.scale, rig.scale[2] * args.scale)
    # What the game needs to know about a clip beyond its length goes into the file, for make_manifest.py:
    # the ground one cycle covers, in tiles at the exported size, and the moment the leap lands, in seconds.
    for name, metres in strides.items():
        rig["sky_stride_" + name] = round(metres * args.scale, 3)
        print(f"STRIDE {unit} {name}: {metres * args.scale:.2f} tiles a cycle")
    if "leap" in clip_table(unit):
        rig["sky_land_leap"] = round(LEAP_LAND * clip_table(unit)["leap"][1] / FPS, 4)
'''
assert s.count(a) == 1
s = s.replace(a, b)

a = '''                              export_animation_mode='NLA_TRACKS', export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False)
'''
b = '''                              export_animation_mode='NLA_TRACKS', export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_extras=True)
'''
assert s.count(a) == 1
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("unit_animate.py patched")
