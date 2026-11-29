"""Procedural animation clips for Shattersky units, baked at 24 fps and exported as glTF animations.

  blender -b --factory-startup -P unit_animate.py -- --name kindling --in kindling_rigged.glb --out kindling.glb

Clips for every unit, named as the renderer looks for them: idle (loop), walk (loop, in place), attack, die,
land (the comet landing), and the looping states
stunned, airborne and falling.
Orrin Vale also gets his powers: boulder_hurl, ground_slam, titanform (the size change itself is
applied by the game; the clip is the wind-up and flex).

Rotations are authored in armature space, like the pipeline's animate_character.py:
character faces -Y, +X is its left, Z is up. For bones that point up (spine, neck, head) +X leans
forward. For bones that point down (arms, legs) -X swings forward. +Y rolls the left arm inward and
the right arm outward. Each pose function returns ({bone: (x, y, z) degrees}, pelvis offset in metres).
"""
import argparse
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Quaternion, Vector  # noqa: E402

FPS = 24
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
sin, cos, pi = math.sin, math.cos, math.pi


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def bump(t, start, peak, end):
    if t <= start or t >= end:
        return 0.0
    return ease((t - start) / (peak - start)) if t < peak else 1.0 - ease((t - peak) / (end - peak))


def hold(t, a, b, c, d):
    """0 before a, rises to 1 by b, holds to c, falls to 0 by d."""
    if t <= a or t >= d:
        return 0.0
    if t < b:
        return ease((t - a) / (b - a))
    if t <= c:
        return 1.0
    return 1.0 - ease((t - c) / (d - c))


# Per-unit style. h = height (m); arm_in pulls the A-pose arms toward the body in every clip.
STYLE = {
    "kindling": dict(h=1.05, arm_in=6, bounce=0.035, stride=34, arm=46, lean=10, sway=9, tail=0),
    "glintshot": dict(h=1.70, arm_in=2, bounce=0.030, stride=20, arm=14, lean=6, sway=3, tail=0),
    "cragback": dict(h=2.35, arm_in=4, bounce=0.050, stride=24, arm=20, lean=9, sway=7, tail=0),
    "orrin": dict(h=2.70, arm_in=3, bounce=0.045, stride=26, arm=22, lean=6, sway=5, tail=3),
    "magpie": dict(h=1.20, arm_in=5, bounce=0.030, stride=38, arm=40, lean=14, sway=8, tail=0),
    "flarecaster": dict(h=1.90, arm_in=4, bounce=0.030, stride=20, arm=14, lean=5, sway=4, tail=0),
    "vaulter": dict(h=2.00, arm_in=3, bounce=0.040, stride=30, arm=30, lean=10, sway=5, tail=0),
    "phasewalker": dict(h=1.90, arm_in=3, bounce=0.020, stride=22, arm=12, lean=4, sway=2, tail=0),
    "colossus": dict(h=4.80, arm_in=3, bounce=0.040, stride=18, arm=14, lean=5, sway=6, tail=0),
    # creatures: flap is the wing beat in degrees, half_w half the body's width (it comes to rest on its side)
    "tuskram": dict(h=1.80, arm_in=0, bounce=0.030, stride=26, arm=0, lean=8, sway=3, tail=0, flap=0, half_w=0.55),
    "siegetortoise": dict(h=2.64, arm_in=0, bounce=0.012, stride=14, arm=0, lean=3, sway=2, tail=0, flap=0, half_w=1.15, slump=0.50),
    # flyers: axis is what a wing turns about ("y" = the body's length, for wings that reach sideways; "z" = upright,
    # for an upright body whose wings close behind its back), trail swings a hanging membrane after the wing,
    # paddle rows the fins under the chest
    "thundermanta": dict(h=1.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=22, half_w=0.3, axis="y", trail=0.5, paddle=0),
    "mendwing": dict(h=1.2, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=30, half_w=0.3, axis="z", trail=0, paddle=0),
    "skywhale": dict(h=2.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=14, half_w=0.8, axis="y", trail=0, paddle=14),
}


def base_pose(S, t=0.0, breathe=1.0):
    p = 2 * pi * t
    a = S["arm_in"]
    pose = {
        "spine_02": (1.5 * sin(p) * breathe, 0, 0), "spine_03": (2.0 * sin(p) * breathe, 0, 0),
        "neck": (-1.0 * sin(p) * breathe, 0, 0),
        "upperarm.L": (0, a, 0), "upperarm.R": (0, -a, 0),
    }
    for i in range(1, S["tail"] + 1):
        pose[f"tail_0{i}"] = (3 * sin(p - i * 0.6), 0, 5 * sin(p - i * 0.7))
    return pose


def add(pose, extra):
    for k, v in extra.items():
        o = pose.get(k, (0, 0, 0))
        pose[k] = (o[0] + v[0], o[1] + v[1], o[2] + v[2])
    return pose


# ----------------------------------------------------------------------------- shared clips
def idle(S, t, unit):
    p = 2 * pi * t
    pose = base_pose(S, t)
    add(pose, {"head": (1.0 * sin(p + 0.6), 0, 6 * sin(p - 0.3)), "neck": (0, 0, 3 * sin(p)),
               "pelvis": (0, 0, 1.5 * sin(p)),
               "forearm.L": (-8 - 2 * sin(p), 0, 0), "hand.L": (-4 * sin(p + 1.0), 0, 0)})
    if unit == "kindling":      # mallet resting on the shoulder, bouncing on its toes
        add(pose, {"upperarm.R": (-38 + 3 * sin(2 * p), 0, 0), "forearm.R": (-70, 0, 0), "hand.R": (-20, 0, 0),
                   "head": (0, 5 * sin(p), 0), "spine_01": (0, 3 * sin(p), 0)})
        return pose, Vector((0, 0, 0.012 * abs(sin(p))))
    if unit == "glintshot":     # caster at the hip, scanning the sky
        add(pose, {"upperarm.R": (-8, 0, 0), "forearm.R": (-22 - 2 * sin(p), 0, 0), "hand.R": (24, 0, 0),
                   "head": (-6 + 3 * sin(p), 0, 10 * sin(p * 0.5 + 0.4)), "spine_03": (-2, 0, 3 * sin(p))})
        return pose, Vector((0.008 * sin(p), 0, 0))
    if unit == "cragback":      # heavy breathing, fists swaying
        add(pose, {"spine_01": (3 + 2 * sin(p), 0, 0), "upperarm.R": (3 * sin(p), 0, 0), "upperarm.L": (3 * sin(p + 0.5), 0, 0),
                   "forearm.R": (-10 - 3 * sin(p), 0, 0), "forearm.L": (-2 - 3 * sin(p + 0.5), 0, 0)})
        return pose, Vector((0.015 * sin(p), 0, -0.012 * (1 - cos(p)) / 2))
    # orrin: chest out, slow weight shift
    add(pose, {"spine_02": (-3, 0, 0), "spine_03": (-3, 0, 2 * sin(p)), "upperarm.L": (2 * sin(p), 0, 0),
               "forearm.L": (-6, 0, 0), "upperarm.R": (2 * sin(p + 0.4), 0, 0)})
    return pose, Vector((0.015 * sin(p), 0, -0.010 * (1 - cos(p)) / 2))


def move(S, t, unit):
    p = 2 * pi * t
    st, ar = S["stride"], S["arm"]
    pose = base_pose(S, t, breathe=0.0)
    add(pose, {"pelvis": (S["lean"] * 0.4, S["sway"] * sin(p), -6 * sin(p)),
               "spine_01": (S["lean"], -S["sway"] * 0.5 * sin(p), 3 * sin(p)), "spine_02": (S["lean"] * 0.4, 0, 5 * sin(p)),
               "spine_03": (0, 0, 4 * sin(p)), "neck": (-S["lean"] * 0.7, 0, -4 * sin(p)),
               "head": (-S["lean"] * 0.5 + 2 * cos(2 * p), 0, -4 * sin(p))})
    for side, ph in ((".L", p), (".R", p + pi)):
        swing = max(0.0, cos(ph))
        add(pose, {"thigh" + side: (-st * sin(ph) - 0.3 * st * swing, 0, 0),
                   "shin" + side: (1.3 * st * swing + 6, 0, 0),
                   "foot" + side: (-1.1 * st * swing + 10 * max(0.0, -sin(ph)), 0, 0),
                   "toe" + side: (18 * max(0.0, sin(ph - 2.2)), 0, 0)})
        arm = ph + pi
        sign = 1 if side == ".L" else -1
        add(pose, {"clavicle" + side: (0, 0, sign * 3 * sin(arm)),
                   "upperarm" + side: (-ar * sin(arm), 0, 0),
                   "forearm" + side: (-18 - 0.6 * ar * max(0.0, sin(arm)), 0, 0),
                   "hand" + side: (-8 * sin(arm - 0.5), 0, 0)})
    if unit == "kindling":      # scampers with the mallet held high
        pose["upperarm.R"] = (-135 + 10 * sin(2 * p), -S["arm_in"], 0)
        pose["forearm.R"] = (-30, 0, 0)
        pose["hand.R"] = (10 * sin(2 * p), 0, 0)
    if unit == "glintshot":     # caster carried level
        pose["upperarm.R"] = (-10 - 4 * sin(p), -S["arm_in"], 0)
        pose["forearm.R"] = (-28, 0, 0)
        pose["hand.R"] = (34, 0, 0)
    return pose, Vector((0.02 * sin(p), 0, S["bounce"] * cos(2 * p) - S["bounce"]))


def death(S, t, unit):
    """Knocked off its feet onto its back. The game follows with a ragdoll tumble and a puff of starlight."""
    fall = ease(min(1.0, t / 0.62))
    hit = bump(t, 0.0, 0.14, 0.40)
    settle = bump(t, 0.62, 0.76, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-84 * fall + 6 * settle, 0, 8 * fall),
               "spine_01": (-10 * hit + 6 * fall, 0, 0), "spine_02": (-12 * hit + 4 * fall, 0, 0),
               "neck": (14 * hit - 10 * fall, 0, 0), "head": (18 * hit - 14 * fall, 0, 10 * fall)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (-70 * hit - 25 * fall, -sign * (30 * fall + 20 * hit), 0),
                   "forearm" + side: (-30 * hit - 14 * fall, 0, 0),
                   "thigh" + side: (-46 * hit - 12 * fall + sign * 6 * fall, 0, 0),
                   "shin" + side: (40 * hit + 16 * fall, 0, 0)})
    h = S["h"]
    drop = S["pelvis_z"] - 0.13 * h
    return pose, Vector((0, 0.30 * h * fall, -drop * fall ** 1.6 + 0.05 * h * hit - 0.012 * h * settle))


# ----------------------------------------------------------------------------- attacks
def attack_kindling(S, t, unit):
    wind = bump(t, 0.0, 0.30, 0.50)
    strike = hold(t, 0.34, 0.52, 0.66, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-6 * wind + 10 * strike, 0, 0), "spine_01": (-10 * wind + 16 * strike, 0, 6 * wind - 6 * strike),
               "spine_02": (-8 * wind + 12 * strike, 0, 0), "head": (-10 * wind + 6 * strike, 0, 0),
               "upperarm.R": (-165 * wind - 55 * strike, 0, 0), "forearm.R": (-40 * wind - 10 * strike, 0, 0),
               "hand.R": (-25 * wind + 30 * strike, 0, 0),
               "upperarm.L": (-40 * wind + 30 * strike, 8, 0), "forearm.L": (-30 * wind - 20 * strike, 0, 0),
               "thigh.L": (-18 * strike, 0, 0), "shin.L": (16 * strike, 0, 0), "thigh.R": (10 * strike, 0, 0)})
    return pose, Vector((0, -0.05 * strike, 0.07 * wind - 0.03 * strike))


def attack_glintshot(S, t, unit):
    """Fires from the hip. The coat is skinned close to the arms, so the upper arms stay low
    and the forearm and wrist do the aiming."""
    aim = hold(t, 0.0, 0.28, 0.78, 1.0)
    kick = bump(t, 0.44, 0.50, 0.66)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"spine_02": (-3 * kick, 0, -6 * aim), "spine_03": (2 * aim - 4 * kick, 0, -8 * aim), "pelvis": (0, 0, 10 * aim),
               "neck": (0, 0, 5 * aim), "head": (6 * aim, 0, 5 * aim),
               "upperarm.R": (-14 * aim + 6 * kick, 0, 0), "forearm.R": (-58 * aim - 8 * kick, 0, 0),
               "hand.R": (66 * aim, 0, 0),
               "upperarm.L": (-10 * aim, 0, 0), "forearm.L": (-34 * aim, 0, 0),
               "thigh.L": (-8 * aim, 0, 0), "shin.L": (8 * aim, 0, 0), "thigh.R": (6 * aim, 0, 0)})
    return pose, Vector((0, 0.02 * kick, -0.015 * aim))


def attack_cragback(S, t, unit):
    wind = bump(t, 0.0, 0.34, 0.54)
    slam = hold(t, 0.40, 0.56, 0.70, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-8 * wind + 14 * slam, 0, 0), "spine_01": (-12 * wind + 18 * slam, 0, 0),
               "spine_02": (-10 * wind + 16 * slam, 0, 0), "spine_03": (-8 * wind + 10 * slam, 0, 0),
               "neck": (10 * wind - 12 * slam, 0, 0), "head": (8 * wind - 8 * slam, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (-150 * wind - 50 * slam, sign * (16 * wind + 10 * slam), 0),
                   "forearm" + side: (-50 * wind - 12 * slam, 0, 0), "hand" + side: (-10 * wind + 20 * slam, 0, 0),
                   "thigh" + side: (-20 * slam + 6 * wind, 0, 0), "shin" + side: (30 * slam, 0, 0), "foot" + side: (-10 * slam, 0, 0)})
    return pose, Vector((0, -0.10 * slam, 0.06 * wind - 0.16 * slam))


def attack_orrin(S, t, unit):
    wind = bump(t, 0.0, 0.30, 0.50)
    hit = hold(t, 0.34, 0.50, 0.62, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (4 * hit, 0, -12 * wind + 22 * hit), "spine_01": (4 * hit, 0, -10 * wind + 14 * hit),
               "spine_02": (0, 0, -12 * wind + 16 * hit), "spine_03": (0, 0, -10 * wind + 14 * hit),
               "neck": (0, 0, 14 * wind - 18 * hit), "head": (0, 0, 10 * wind - 14 * hit),
               "upperarm.R": (30 * wind - 72 * hit, -20 * wind + 24 * hit, 0), "forearm.R": (-40 * wind + 30 * hit, 0, 0),
               "upperarm.L": (-30 * wind + 26 * hit, 10, 0), "forearm.L": (-50 * wind - 30 * hit, 0, 0),
               "thigh.L": (-24 * hit, 0, 0), "shin.L": (22 * hit, 0, 0), "thigh.R": (12 * hit + 6 * wind, 0, 0)})
    return pose, Vector((0, -0.16 * hit + 0.05 * wind, -0.08 * hit))


# ----------------------------------------------------------------------------- Orrin's powers
def boulder_hurl(S, t, unit):
    dig = bump(t, 0.0, 0.22, 0.44)          # crouch and tear a rock out of the ground
    lift = hold(t, 0.26, 0.50, 0.62, 0.80)  # hoist it overhead
    throw = hold(t, 0.62, 0.76, 0.84, 1.0)  # hurl it forward
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (16 * dig - 8 * lift + 14 * throw, 0, 0), "spine_01": (20 * dig - 12 * lift + 18 * throw, 0, 0),
               "spine_02": (16 * dig - 12 * lift + 14 * throw, 0, 0), "spine_03": (10 * dig - 10 * lift + 10 * throw, 0, 0),
               "neck": (-14 * dig + 12 * lift - 8 * throw, 0, 0), "head": (-12 * dig + 10 * lift - 8 * throw, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (-40 * dig - 160 * lift - 70 * throw, sign * (10 * dig + 14 * lift), 0),
                   "forearm" + side: (-30 * dig - 40 * lift - 8 * throw, 0, 0),
                   "thigh" + side: (-30 * dig - 10 * throw, 0, 0), "shin" + side: (48 * dig + 14 * throw, 0, 0),
                   "foot" + side: (-18 * dig, 0, 0)})
    return pose, Vector((0, -0.12 * throw, -0.30 * dig + 0.04 * lift - 0.08 * throw))


def ground_slam(S, t, unit):
    rise = bump(t, 0.0, 0.34, 0.52)
    slam = hold(t, 0.40, 0.54, 0.74, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-10 * rise + 22 * slam, 0, 0), "spine_01": (-12 * rise + 24 * slam, 0, 0),
               "spine_02": (-12 * rise + 18 * slam, 0, 0), "spine_03": (-8 * rise + 12 * slam, 0, 0),
               "neck": (12 * rise - 16 * slam, 0, 0), "head": (10 * rise - 14 * slam, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (-165 * rise - 44 * slam, sign * (20 * rise + 8 * slam), 0),
                   "forearm" + side: (-30 * rise - 10 * slam, 0, 0),
                   "thigh" + side: (10 * rise - 46 * slam, 0, 0), "shin" + side: (64 * slam, 0, 0), "foot" + side: (-20 * slam, 0, 0)})
    return pose, Vector((0, -0.10 * slam, 0.22 * rise - 0.42 * slam))


def titanform(S, t, unit):
    gather = bump(t, 0.0, 0.26, 0.46)
    flex = hold(t, 0.34, 0.56, 0.84, 1.0)
    shake = sin(2 * pi * t * 8) * bump(t, 0.50, 0.66, 0.90)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (10 * gather - 6 * flex, 0, 0), "spine_01": (14 * gather - 10 * flex, 0, 0),
               "spine_02": (12 * gather - 14 * flex, 0, 0), "spine_03": (8 * gather - 12 * flex, 0, 0),
               "neck": (10 * gather - 18 * flex, 0, 0), "head": (8 * gather - 20 * flex + 2 * shake, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"clavicle" + side: (0, -sign * 10 * flex, 0),
                   "upperarm" + side: (-20 * gather + 10 * flex, sign * 12 * gather - sign * 62 * flex, 0),
                   "forearm" + side: (-60 * gather - 86 * flex + 4 * shake, 0, 0),
                   "thigh" + side: (-18 * gather + 4 * flex, sign * -6 * flex, 0), "shin" + side: (30 * gather, 0, 0)})
    return pose, Vector((0, 0, -0.16 * gather + 0.03 * flex))


# ----------------------------------------------------------------------------- states the simulation uses
def stunned(S, t, unit):
    """Dazed on its feet: swaying, head rolling, arms limp."""
    p = 2 * pi * t
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (4 * sin(p), 5 * cos(p), 0), "spine_01": (8 + 4 * sin(p), 4 * cos(p), 0), "spine_02": (6, 4 * cos(p + 0.5), 0),
               "neck": (10, 0, 8 * sin(p)), "head": (14 + 6 * sin(2 * p), 10 * cos(p), 12 * sin(p)),
               "upperarm.L": (6 * sin(p), 0, 0), "upperarm.R": (6 * sin(p + 1), 0, 0),
               "forearm.L": (-12, 0, 0), "forearm.R": (-12, 0, 0),
               "thigh.L": (-6, 0, 0), "shin.L": (12, 0, 0), "thigh.R": (-6, 0, 0), "shin.R": (12, 0, 0)})
    return pose, Vector((0.01 * S["h"] * sin(p), 0, -0.02 * S["h"]))


def airborne(S, t, unit):
    """Flung into the air: leaning back, arms and legs flailing. The game moves the body."""
    p = 2 * pi * t
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-14 + 6 * sin(p), 0, 8 * sin(p)), "spine_02": (-8, 0, 0), "head": (-10, 0, 0)})
    for side, sign, ph in ((".L", 1, 0.0), (".R", -1, pi)):
        add(pose, {"upperarm" + side: (-60 + 30 * sin(p + ph), -sign * 50, 0), "forearm" + side: (-40 + 20 * sin(p + ph + 1), 0, 0),
                   "thigh" + side: (-35 + 25 * sin(p + ph + pi), -sign * 8, 0), "shin" + side: (50 + 20 * sin(p + ph), 0, 0)})
    return pose, Vector((0, 0, 0))


def falling(S, t, unit):
    """Dropping off the island edge: pitched forward, arms thrown up, legs trailing."""
    p = 2 * pi * t
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (30 + 10 * sin(p), 0, 12 * sin(p)), "spine_02": (10, 0, 0), "neck": (-20, 0, 0), "head": (-16, 0, 0)})
    for side, sign, ph in ((".L", 1, 0.0), (".R", -1, pi)):
        add(pose, {"upperarm" + side: (-150 + 14 * sin(2 * p + ph), -sign * 30, 0), "forearm" + side: (-20 + 10 * sin(2 * p + ph), 0, 0),
                   "thigh" + side: (-20 + 14 * sin(2 * p + ph + pi), -sign * 10, 0), "shin" + side: (60 + 14 * sin(2 * p + ph), 0, 0)})
    return pose, Vector((0, 0, 0))


def land(S, t, unit):
    """Comet landing: hits the ground in a deep crouch, then rises ready."""
    hit = 1.0 - ease(min(1.0, t / 0.55))
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (18 * hit, 0, 0), "spine_01": (16 * hit, 0, 0), "spine_02": (10 * hit, 0, 0), "head": (-14 * hit, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (20 * hit, -sign * 30 * hit, 0), "forearm" + side: (-30 * hit, 0, 0),
                   "thigh" + side: (-50 * hit, -sign * 8 * hit, 0), "shin" + side: (80 * hit, 0, 0), "foot" + side: (-28 * hit, 0, 0)})
    return pose, Vector((0, 0, -0.22 * S["pelvis_z"] * hit))


def attack_stab(S, t, unit):
    """A quick lunge and stab with the right hand (Magpie), or with both blades crossing (Phasewalker)."""
    wind = bump(t, 0.0, 0.22, 0.40)
    strike = hold(t, 0.30, 0.46, 0.62, 1.0)
    both = 1.0 if unit == "phasewalker" else 0.0
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (8 * strike, 0, 14 * wind - 20 * strike), "spine_01": (10 * strike, 0, 8 * wind - 10 * strike),
               "spine_02": (6 * strike, 0, 0), "head": (-6 * strike, 0, 8 * strike),
               "upperarm.R": (-30 * wind - 78 * strike, 0, 10 * wind), "forearm.R": (-70 * wind - 6 * strike, 0, 0),
               "hand.R": (20 * strike, 0, 0),
               "upperarm.L": (-(30 * wind + 70 * strike) * both + 20 * strike * (1 - both), 0, -8 * wind * both),
               "forearm.L": (-(60 * wind + 10 * strike) * both - 30 * strike * (1 - both), 0, 0),
               "thigh.L": (-26 * strike, 0, 0), "shin.L": (24 * strike, 0, 0), "thigh.R": (14 * strike, 0, 0)})
    return pose, Vector((0, -0.08 * strike, 0.03 * wind - 0.05 * strike))


def attack_cast(S, t, unit):
    """Raises the staff, then swings it down to throw the fire (Flarecaster)."""
    lift = hold(t, 0.0, 0.34, 0.46, 0.62)
    throw = hold(t, 0.44, 0.58, 0.74, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (-4 * lift + 8 * throw, 0, 0), "spine_01": (-8 * lift + 14 * throw, 0, 0), "spine_02": (-8 * lift + 10 * throw, 0, 0),
               "head": (-12 * lift + 6 * throw, 0, 0),
               "upperarm.R": (-120 * lift - 60 * throw, 0, 0), "forearm.R": (-30 * lift - 14 * throw, 0, 0), "hand.R": (-16 * lift + 26 * throw, 0, 0),
               "upperarm.L": (-46 * lift - 50 * throw, 8, 0), "forearm.L": (-40 * lift - 20 * throw, 0, 0),
               "thigh.L": (-10 * throw, 0, 0), "shin.L": (10 * throw, 0, 0)})
    return pose, Vector((0, -0.03 * throw, 0.04 * lift - 0.02 * throw))


def attack_thrust(S, t, unit):
    """Plants a foot and drives the pole forward like a spear (Vaulter)."""
    wind = bump(t, 0.0, 0.26, 0.44)
    strike = hold(t, 0.34, 0.50, 0.66, 1.0)
    pose = base_pose(S, 0, breathe=0.0)
    add(pose, {"pelvis": (6 * strike, 0, -18 * wind + 16 * strike), "spine_01": (6 * strike, 0, -10 * wind + 8 * strike), "spine_02": (8 * strike, 0, 0),
               "head": (-6 * strike, 0, 0),
               "upperarm.R": (20 * wind - 70 * strike, 0, 0), "forearm.R": (-50 * wind - 16 * strike, 0, 0), "hand.R": (40 * strike, 0, 0),
               "upperarm.L": (-40 * strike, 6, 0), "forearm.L": (-46 * strike, 0, 0),
               "thigh.L": (-30 * strike, 0, 0), "shin.L": (26 * strike, 0, 0), "thigh.R": (16 * strike, 0, 0)})
    return pose, Vector((0, -0.10 * strike, -0.05 * strike))


# Movement speed of every walking unit in the game data, in tiles a second (from the balance thread, 28 November
# 2026: fixed, any later change stays within a tenth). A unit has one speed, so its run is the clip the game plays
# whenever it moves.
SPEED = {"kindling": 3.0, "glintshot": 2.2, "cragback": 1.4, "orrin": 2.4, "magpie": 4.5, "flarecaster": 2.0,
         "colossus": 1.1, "tuskram": 3.4, "vaulter": 2.6, "phasewalker": 2.8, "siegetortoise": 1.4}
# The run of each unit: frames in a cycle, frames a foot is on the ground, how far the leg swings each way while it
# is (degrees: this sets the ground covered, and was tuned until stride / cycle = SPEED), how far the knee folds
# in the air, the arm swing, the forward lean, and the height of the bound as a share of the body's height.
RUN = {
    "kindling": dict(frames=6, stance=1, swing=31.0, fold=75, arm=50, lean=18, bound=0.050),
    "glintshot": dict(frames=10, stance=3, swing=25.0, fold=62, arm=18, lean=11, bound=0.030),
    "cragback": dict(frames=14, stance=5, swing=28.7, fold=46, arm=22, lean=12, bound=0.022),
    "orrin": dict(frames=12, stance=4, swing=27.6, fold=56, arm=26, lean=10, bound=0.026),
    "magpie": dict(frames=8, stance=2, swing=50.3, fold=84, arm=44, lean=20, bound=0.050),
    "flarecaster": dict(frames=10, stance=3, swing=21.7, fold=50, arm=14, lean=8, bound=0.024),
    "vaulter": dict(frames=10, stance=3, swing=20.4, fold=66, arm=34, lean=12, bound=0.034),
    "phasewalker": dict(frames=10, stance=3, swing=23.8, fold=54, arm=14, lean=8, bound=0.022),
    "siegetortoise": dict(frames=14, stance=7, swing=34.7, fold=40, arm=0, lean=0, bound=0.010),
}
COLOSSUS_RUN_FRAMES = 30   # its walk already covers 1.32 tiles a cycle: played over 29 frames that is 1.1 a second


def run(S, t, unit):
    """A two-legged run. Each foot is on the ground for RUN["stance"] frames and sweeps from ahead of the body to
    behind it in that time; then the knee folds and the leg comes through while the other foot lands. Between the
    two contacts the body is in the air."""
    G = RUN[unit]
    p = 2 * pi * t
    f, A = G["stance"] / G["frames"], G["swing"]
    lean = G["lean"]
    pose = base_pose(S, t, breathe=0.0)
    add(pose, {"pelvis": (lean * 0.5, S["sway"] * 0.5 * sin(p), -8 * sin(p)),
               "spine_01": (lean * 0.6, 0, 4 * sin(p)), "spine_02": (lean * 0.3, 0, 6 * sin(p)),
               "spine_03": (0, 0, 5 * sin(p)), "neck": (-lean * 0.6, 0, -5 * sin(p)),
               "head": (-lean * 0.4 + 2 * cos(2 * p), 0, -4 * sin(p))})
    for side, ph in ((".L", 0.0), (".R", 0.5)):
        u = (t + ph + 1e-9) % 1.0
        if u < f:                       # planted: the leg sweeps from forward to back, nearly straight
            k = u / f
            thigh, fold, foot = -A + 2 * A * k, 8 + 10 * sin(pi * k), 12 * k   # an even sweep: one speed over the ground
        else:                           # in the air: the heel kicks up behind and the knee drives through
            k = (u - f) / (1 - f)
            thigh = A * cos(pi * k) - 22 * sin(pi * k)
            fold, foot = 8 + G["fold"] * sin(pi * k) ** 0.8, -22 * sin(pi * k)
        add(pose, {"thigh" + side: (thigh, 0, 0), "shin" + side: (fold, 0, 0), "foot" + side: (foot, 0, 0)})
        arm = 2 * pi * (t + ph) + 1.5 * pi          # an arm goes back as the leg on its side comes forward
        sign = 1 if side == ".L" else -1
        add(pose, {"clavicle" + side: (0, 0, sign * 4 * sin(arm)),
                   "upperarm" + side: (-G["arm"] * sin(arm), 0, 0),
                   "forearm" + side: (-46 - 0.5 * G["arm"] * max(0.0, sin(arm)), 0, 0),
                   "hand" + side: (-8 * sin(arm - 0.5), 0, 0)})
    if unit == "kindling":              # the mallet held high, as in its walk
        pose["upperarm.R"] = (-135 + 12 * sin(2 * p), -S["arm_in"], 0)
        pose["forearm.R"] = (-30, 0, 0)
        pose["hand.R"] = (10 * sin(2 * p), 0, 0)
    if unit == "glintshot":             # the caster carried level
        pose["upperarm.R"] = (-12 - 5 * sin(2 * p), -S["arm_in"], 0)
        pose["forearm.R"] = (-28, 0, 0)
        pose["hand.R"] = (34, 0, 0)
    if unit in ("flarecaster", "vaulter"):   # a staff or a pole held steady in front, not pumped
        pose["upperarm.R"] = (-22 - 4 * sin(2 * p), -S["arm_in"], 0)
        pose["forearm.R"] = (-34, 0, 0)
        pose["hand.R"] = (0, 0, 0)
    # the body is lowest in the middle of each contact and highest in the middle of each flight
    rise = 0.5 - 0.5 * cos(4 * pi * (t - f / 2))
    return pose, Vector((0, 0, G["bound"] * S["h"] * rise))


LEAP_LAND = 0.79   # the part of the leap clip at which the feet touch the ground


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


ATTACKS = {"kindling": (attack_kindling, 20), "glintshot": (attack_glintshot, 26), "cragback": (attack_cragback, 34), "orrin": (attack_orrin, 28),
           "magpie": (attack_stab, 16), "flarecaster": (attack_cast, 30), "vaulter": (attack_thrust, 22), "phasewalker": (attack_stab, 20),
           "colossus": (attack_cragback, 44)}
MOVE_FRAMES = {"kindling": 12, "glintshot": 20, "cragback": 30, "orrin": 26, "magpie": 10, "flarecaster": 22, "vaulter": 16, "phasewalker": 20,
               "colossus": 40, "tuskram": 16, "siegetortoise": 44, "thundermanta": 36, "mendwing": 24, "skywhale": 48}


# ----------------------------------------------------------------------------- four-legged creatures
QUADS = {"tuskram", "siegetortoise"}
FLYERS = {"thundermanta", "mendwing", "skywhale"}
CREATURE_ATTACK = {"tuskram": 24, "siegetortoise": 36, "thundermanta": 28, "mendwing": 28, "skywhale": 40}
FRONT, HIND = ("upperarm", "forearm", "hand"), ("thigh", "shin", "foot")


def q_base(S, t=0.0, breathe=1.0):
    p = 2 * pi * t
    pose = {"spine_02": (1.2 * sin(p) * breathe, 0, 0), "neck": (2.0 * sin(p) * breathe, 0, 0)}
    for i in (1, 2):
        pose[f"tail_0{i}"] = (0, 0, 8 * sin(p - i * 0.8) * breathe)
    return pose


def q_idle(S, t, unit):
    p = 2 * pi * t
    pose = q_base(S, t)
    add(pose, {"head": (3 * sin(p * 2), 0, 4 * sin(p)), "neck": (0, 0, 3 * sin(p))})
    return pose, Vector((0, 0, 0.008 * S["h"] * sin(p)))


def q_walk(S, t, unit):
    """Diagonal gait: the left hind leg moves with the right front leg. A lifted leg folds at its lower joint."""
    p = 2 * pi * t
    A = S["stride"]
    pose = q_base(S, t, breathe=0.3)
    for (up, low, _), side, ph in ((HIND, ".L", 0.0), (FRONT, ".R", 0.0), (HIND, ".R", pi), (FRONT, ".L", pi)):
        swing = sin(p + ph)
        lift = max(0.0, cos(p + ph))
        pose[up + side] = (-A * swing, 0, 0)
        pose[low + side] = (A * 0.9 * lift, 0, 0)
    add(pose, {"pelvis": (0, S["sway"] * sin(p), 0), "neck": (S["lean"] * 0.3 * sin(2 * p), 0, 0), "head": (2 * sin(2 * p + 0.6), 0, 0)})
    return pose, Vector((0, 0, S["bounce"] * S["h"] * abs(sin(p))))


def q_attack(S, t, unit):
    """Rears back with the head low, then drives forward and up: a butt for the Tuskram, a snap for the Tortoise."""
    wind = bump(t, 0.0, 0.30, 0.50)
    strike = hold(t, 0.38, 0.52, 0.66, 1.0)
    pose = q_base(S, 0, 0)
    add(pose, {"pelvis": (6 * wind - 8 * strike, 0, 0), "spine_02": (4 * wind - 6 * strike, 0, 0),
               "neck": (22 * wind - 26 * strike, 0, 0), "head": (16 * wind - 20 * strike, 0, 0)})
    for side in (".L", ".R"):
        add(pose, {"upperarm" + side: (14 * wind - 26 * strike, 0, 0), "forearm" + side: (10 * strike, 0, 0),
                   "thigh" + side: (-10 * wind + 22 * strike, 0, 0), "shin" + side: (8 * wind, 0, 0)})
    h = S["h"]
    return pose, Vector((0, 0.10 * h * wind - 0.22 * h * strike, -0.04 * h * wind))


CHARGE_STANCE = 0.25   # the share of a gallop cycle in which a foot is on the ground: three frames of twelve


def q_charge(S, t, unit):
    """The Tuskram's charge: a low gallop with the head down. A foot is on the ground for only a quarter of the cycle
    and sweeps back fast in that time, which is what makes the ground it covers long: 1.7 tiles a cycle, as measured
    from the baked frames (the swing and the stance were set to reach that).
    The hind pair lands, then the front pair, each pair's two feet a moment apart."""
    f, A = CHARGE_STANCE, S.get("gallop", 29.8)
    pose = q_base(S, t, breathe=0.0)
    # the phases are whole frames of the twelve, so every foot is planted for exactly three of them
    for (up, low, _), side, ph in ((HIND, ".L", 0.0), (HIND, ".R", 1 / 12), (FRONT, ".L", 6 / 12), (FRONT, ".R", 7 / 12)):
        u = (t + ph + 1e-9) % 1.0
        if u < f:                      # planted: the leg sweeps from forward to back at an even rate
            ang, lift = -A + 2 * A * u / f, 0.0
        else:                          # in the air: it folds and comes forward again
            k = (u - f) / (1 - f)
            ang, lift = A * cos(pi * k), sin(pi * k)
        pose[up + side] = (ang, 0, 0)
        pose[low + side] = (A * 1.2 * lift, 0, 0)
    p = 2 * pi * t
    add(pose, {"pelvis": (5 * sin(p + 0.9), 0, 0), "spine_02": (-5 * sin(p + 0.5), 0, 0),
               "neck": (22 + 4 * sin(p), 0, 0), "head": (14, 0, 0)})
    return pose, Vector((0, 0, 0.05 * S["h"] * abs(sin(p + 0.4))))


def q_run(S, t, unit):
    """A four-legged hurry for a heavy body: the diagonal pairs of the walk, but each foot sweeps much further
    while it is planted, and the body barely rises."""
    G = RUN[unit]
    f, A = G["stance"] / G["frames"], G["swing"]
    pose = q_base(S, t, breathe=0.0)
    for (up, low, _), side, ph in ((HIND, ".L", 0.0), (FRONT, ".R", 0.0), (HIND, ".R", 0.5), (FRONT, ".L", 0.5)):
        u = (t + ph + 1e-9) % 1.0
        if u < f:
            ang, lift = -A + 2 * A * u / f, 0.0
        else:
            k = (u - f) / (1 - f)
            ang, lift = A * cos(pi * k), sin(pi * k)
        pose[up + side] = (ang, 0, 0)
        pose[low + side] = (G["fold"] * lift, 0, 0)
    p = 2 * pi * t
    add(pose, {"pelvis": (0, S["sway"] * 1.5 * sin(p), 0), "neck": (4 + 3 * sin(2 * p), 0, 0), "head": (2 * sin(2 * p + 0.6), 0, 0),
               "tail_01": (0, 0, 12 * sin(p))})
    return pose, Vector((0, 0, G["bound"] * S["h"] * abs(sin(p))))


def q_die(S, t, unit):
    """Topples onto its side."""
    fall = ease(min(1.0, t / 0.6))
    hit = bump(t, 0.0, 0.15, 0.40)
    pose = q_base(S, 0, 0)
    add(pose, {"pelvis": (0, 84 * fall, 0), "neck": (-20 * hit + 14 * fall, 0, 10 * fall), "head": (10 * fall, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (-16 * fall, 0, 0), "thigh" + side: (12 * fall, 0, 0)})
        if sign > 0:
            add(pose, {"forearm" + side: (20 * fall, 0, 0), "shin" + side: (18 * fall, 0, 0)})
    h = S["h"]
    return pose, Vector((0.25 * h * fall, 0, -(S["pelvis_z"] - S["half_w"]) * fall ** 1.6 + 0.04 * h * hit))


def q_die_slump(S, t, unit):
    """A body too broad to topple: its legs splay out, the shell settles on the ground and the head sinks."""
    fall = ease(min(1.0, t / 0.65))
    hit = bump(t, 0.0, 0.15, 0.40)
    pose = q_base(S, 0, 0)
    add(pose, {"pelvis": (-3 * hit, 5 * fall, 0), "neck": (-16 * hit + 44 * fall, 0, -8 * fall), "head": (12 * fall, 0, 0),
               "tail_01": (0, 0, 10 * fall)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: (-10 * fall, -sign * 68 * fall, 0), "forearm" + side: (0, -sign * 8 * fall, 0),
                   "thigh" + side: (10 * fall, -sign * 68 * fall, 0), "shin" + side: (0, -sign * 8 * fall, 0)})
    return pose, Vector((0, 0, -S["slump"] * fall ** 1.4 + 0.02 * S["h"] * hit))


def q_land(S, t, unit):
    hit = 1.0 - ease(min(1.0, t / 0.55))
    pose = q_base(S, 0, 0)
    add(pose, {"neck": (14 * hit, 0, 0)})
    for side in (".L", ".R"):
        add(pose, {"upperarm" + side: (-22 * hit, 0, 0), "forearm" + side: (38 * hit, 0, 0), "thigh" + side: (-26 * hit, 0, 0), "shin" + side: (44 * hit, 0, 0)})
    return pose, Vector((0, 0, -0.22 * S["pelvis_z"] * hit))


def q_stunned(S, t, unit):
    p = 2 * pi * t
    pose = q_base(S, t, breathe=0.5)
    add(pose, {"pelvis": (0, 3 * sin(p), 0), "neck": (12 + 4 * sin(2 * p), 0, 12 * sin(p)), "head": (8, 6 * cos(p), 8 * sin(p + 0.8))})
    return pose, Vector((0.012 * S["h"] * sin(p), 0, 0))


def q_airborne(S, t, unit):
    p = 2 * pi * t
    pose = q_base(S, t, breathe=0.0)
    add(pose, {"pelvis": (-12 + 4 * sin(p), 6 * sin(p), 0), "neck": (-10, 0, 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        kick = sin(p + (0 if sign > 0 else pi))
        add(pose, {"upperarm" + side: (-30 + 16 * kick, -sign * 14, 0), "forearm" + side: (30 + 12 * kick, 0, 0),
                   "thigh" + side: (26 - 16 * kick, -sign * 12, 0), "shin" + side: (26 - 10 * kick, 0, 0)})
    return pose, Vector((0, 0, 0))


# ----------------------------------------------------------------------------- flyers
def wing(S, sign, deg):
    """Rotation that raises a wing by deg (negative lowers it). sign is +1 for the left wing, -1 for the right."""
    return (0, 0, sign * deg) if S.get("axis") == "z" else (0, -sign * deg, 0)


def f_base(S, t=0.0, amp=1.0):
    """Wing beat. A wing rolls about the body's length: up when its inner bone turns away from the ground, with the
    outer bones trailing a little behind, so the stroke travels out to the tip."""
    p = 2 * pi * t
    F = S["flap"] * amp
    pose = {"neck": (2 * sin(p), 0, 0)}
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = wing(S, sign, F * sin(p))
        pose["forearm" + side] = wing(S, sign, F * 0.6 * sin(p - 0.7))
        pose["hand" + side] = wing(S, sign, F * 0.4 * sin(p - 1.2))
        if S.get("trail"):   # a hanging membrane swings after the arm it hangs from
            pose["thigh" + side] = wing(S, sign, -F * S["trail"] * sin(p - 0.9))
            pose["shin" + side] = wing(S, sign, -F * S["trail"] * 0.8 * sin(p - 1.6))
        if S.get("paddle"):  # chest fins row forward and back, one after the other
            K = S["paddle"] * amp
            pose["thigh" + side] = (K * sin(p + (0 if sign > 0 else 1.2)), 0, 0)
            pose["shin" + side] = (K * 0.7 * sin(p - 0.7 + (0 if sign > 0 else 1.2)), 0, 0)
    for i in (1, 2, 3):
        pose[f"tail_0{i}"] = (6 * sin(p - i * 0.7) * amp, 0, 3 * sin(p - i))
    return pose


def f_idle(S, t, unit):
    p = 2 * pi * t
    return f_base(S, t, amp=0.6), Vector((0, 0, -0.03 * S["h"] * sin(p)))


def f_fly(S, t, unit):
    p = 2 * pi * t
    pose = f_base(S, t, amp=1.0)
    add(pose, {"pelvis": (-4 + 2 * sin(p), 0, 0)})
    return pose, Vector((0, 0, -0.05 * S["h"] * sin(p)))


def f_attack(S, t, unit):
    """Lifts its wings and noses down to let go of its load (or its breath), then sweeps the wings down to climb."""
    wind = bump(t, 0.0, 0.34, 0.54)
    strike = hold(t, 0.40, 0.54, 0.70, 1.0)
    pose = {}
    F = S["flap"]
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = wing(S, sign, F * 1.1 * wind - F * 0.9 * strike)
        pose["forearm" + side] = wing(S, sign, F * 0.7 * wind - F * 0.5 * strike)
    add(pose, {"pelvis": (14 * wind - 6 * strike, 0, 0), "neck": (10 * wind - 14 * strike, 0, 0), "head": (-10 * strike, 0, 0),
               "tail_01": (-10 * wind + 8 * strike, 0, 0)})
    h = S["h"]
    return pose, Vector((0, -0.06 * h * strike, 0.06 * h * wind - 0.10 * h * strike))


def f_die(S, t, unit):
    """Wings fold up and it rolls nose down. The game drops it from the sky."""
    fall = ease(min(1.0, t / 0.7))
    hit = bump(t, 0.0, 0.15, 0.40)
    pose = {"pelvis": (46 * fall - 10 * hit, 36 * fall, 0), "neck": (-14 * hit + 10 * fall, 0, 0), "tail_01": (-20 * fall, 0, 0), "tail_02": (-16 * fall, 0, 0)}
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = wing(S, sign, 62 * fall + 14 * hit)
        pose["forearm" + side] = wing(S, sign, 30 * fall)
    return pose, Vector((0, 0, -0.20 * S["h"] * fall))


def f_land(S, t, unit):
    hit = 1.0 - ease(min(1.0, t / 0.55))
    pose = {"pelvis": (-10 * hit, 0, 0)}
    for side, sign in ((".L", 1), (".R", -1)):
        pose["upperarm" + side] = wing(S, sign, 46 * hit)
        pose["forearm" + side] = wing(S, sign, 20 * hit)
    return pose, Vector((0, 0, -0.10 * S["h"] * hit))


def f_stunned(S, t, unit):
    p = 2 * pi * t
    pose = f_base(S, t, amp=0.25)
    add(pose, {"pelvis": (6 * sin(2 * p), 12 * sin(p), 0), "neck": (8, 0, 10 * sin(p))})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: wing(S, sign, -14)})
    return pose, Vector((0, 0, -0.03 * S["h"] * abs(sin(p))))


def f_airborne(S, t, unit):
    p = 2 * pi * t
    pose = f_base(S, t * 2, amp=0.5)
    add(pose, {"pelvis": (10 * sin(p), 16 * sin(p + 0.9), 0)})
    for side, sign in ((".L", 1), (".R", -1)):
        add(pose, {"upperarm" + side: wing(S, sign, 30)})
    return pose, Vector((0, 0, 0))


def clip_table(unit):
    if unit in QUADS:
        clips = {"idle": (q_idle, 48, True), "walk": (q_walk, MOVE_FRAMES[unit], True), "attack": (q_attack, CREATURE_ATTACK[unit], False),
                 "die": (q_die_slump if "slump" in STYLE[unit] else q_die, 26, False), "land": (q_land, 14, False),
                 "stunned": (q_stunned, 24, True), "airborne": (q_airborne, 16, True), "falling": (q_airborne, 16, True)}
        if unit == "tuskram":
            clips["charge"] = (q_charge, 12, True)     # 500 ms a cycle; it is the Tuskram's run
        if unit in RUN:
            clips["run"] = (q_run, RUN[unit]["frames"], True)
        return clips
    if unit in FLYERS:
        return {"idle": (f_idle, 48, True), "walk": (f_fly, MOVE_FRAMES[unit], True), "attack": (f_attack, CREATURE_ATTACK[unit], False),
                "die": (f_die, 26, False), "land": (f_land, 14, False), "stunned": (f_stunned, 24, True),
                "airborne": (f_airborne, 16, True), "falling": (f_airborne, 16, True)}
    clips = {"idle": (idle, 48, True), "walk": (move, MOVE_FRAMES[unit], True),
             "attack": (ATTACKS[unit][0], ATTACKS[unit][1], False), "die": (death, 22, False), "land": (land, 14, False),
             "stunned": (stunned, 24, True), "airborne": (airborne, 16, True), "falling": (falling, 16, True)}
    if unit == "orrin":
        clips.update({"boulder_hurl": (boulder_hurl, 40, False), "ground_slam": (ground_slam, 34, False), "titanform": (titanform, 44, False)})
    if unit in RUN:
        clips["run"] = (run, RUN[unit]["frames"], True)
    if unit == "colossus":
        clips["run"] = (move, COLOSSUS_RUN_FRAMES, True)   # the same heavy tread as its walk, quicker
    if unit == "vaulter":
        clips["leap"] = (leap, 29, False)              # 1,208 ms, landing at 954
    if unit == "phasewalker":
        clips["blink"] = (blink, 10, False)            # 417 ms: the nearest whole frames to 400
    return clips


# ----------------------------------------------------------------------------- baking
def apply_pose(rig, rest, pose, offset):
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
        x, y, z = pose.get(pb.name, (0.0, 0.0, 0.0))
        world = Quaternion(Z, math.radians(z)) @ Quaternion(Y, math.radians(y)) @ Quaternion(X, math.radians(x))
        m = rest[pb.name]
        pb.rotation_quaternion = (m.inverted() @ world.to_matrix() @ m).to_quaternion()
        pb.location = (m.inverted() @ offset) if pb.name == "pelvis" else (0, 0, 0)


# The bones that carry each foot. A front leg of a four-legged body is built as an arm.
BIPED_FEET = {"L": ("foot.L", "toe.L"), "R": ("foot.R", "toe.R")}
QUAD_FEET = {"hind L": ("foot.L",), "hind R": ("foot.R",), "front L": ("hand.L",), "front R": ("hand.R",)}
STRIDE_CLIPS = ("walk", "charge", "run")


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
    """Where each sole is now on the posed mesh: (front to back, height)."""
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    out = {}
    for k, idx in soles.items():
        pts = [ev.matrix_world @ me.vertices[i].co for i in idx]
        out[k] = (sum(q.y for q in pts) / len(pts), sum(q.z for q in pts) / len(pts))
    ev.to_mesh_clear()
    return out


def stride_of(track, length, planted=None):
    """The ground one cycle covers. The clip plays in place, so a planted sole moves backward (+Y: the body
    faces -Y) at the speed the ground would pass; that speed times the length of the cycle is the stride.

    planted: for the gaits built from a phase and a count of planted frames (run, hurry, charge), the first
    planted frame of each foot and how many frames it stays down. The sole's travel over exactly those frames
    is used. Without it (the walks) every frame in which the sole moves backward counts; that would not do for
    a run, where the heel also swings back after it has left the ground."""
    per_frame = []
    for foot, pts in track.items():
        ys = [q[0] for q in pts]
        if planted is not None:
            start, frames = planted[foot]
            n = len(ys) - 1               # the last sample is the first pose again, so steps wrap round the cycle
            per_frame.append(sum(ys[(start + j) % n + 1] - ys[(start + j) % n] for j in range(frames)) / frames)
            continue
        back = [ys[i + 1] - ys[i] for i in range(len(ys) - 1) if ys[i + 1] > ys[i]]
        if back:
            per_frame.append(sum(back) / len(back))
    return sum(per_frame) / len(per_frame) * length if per_frame else 0.0


def planted_frames(unit, name, length):
    """For a gait built from a phase and a count of planted frames: {foot: (first planted frame, frames down)}.
    The phases are the ones in run(), q_run() and q_charge()."""
    if name == "run" and unit in RUN:
        n = RUN[unit]["stance"]
        if unit in QUADS:
            return {"hind L": (0, n), "front R": (0, n), "hind R": (length // 2, n), "front L": (length // 2, n)}
        return {"L": (0, n), "R": (length // 2, n)}
    if name == "charge":
        n = round(CHARGE_STANCE * length)
        return {"hind L": (0, n), "hind R": (11, n), "front L": (6, n), "front R": (5, n)}
    return None


def paint_from_texture(ob):
    """Sample the body texture into the vertex colours and drop the image and the UVs.

    The game draws every model from COLOR_0 with one shader (no texture fetch), so a unit must carry its colour the
    same way. Each corner samples the texture a little inside its own face (so a UV island edge never bleeds in), and
    corners that share a vertex and a material are averaged, which gives soft painted edges between colour areas.
    Team parts are grey in the texture and stay grey here: the game multiplies them by the team colour.
    """
    import bmesh
    import numpy as np
    me = ob.data
    # The file stores one vertex per UV corner, and the generator's texture layout is cut into many small pieces,
    # so the body arrives with about twice the vertices it needs. Weld them back before painting: the colours then
    # blend across the old seams, the file is smaller, and the lighter levels of detail can actually simplify.
    bm = bmesh.new()
    bm.from_mesh(me)
    before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    welded = before - len(bm.verts)
    bm.to_mesh(me)
    bm.free()
    me.update()
    if welded:
        print(f"WELDED {ob.name}: {welded} duplicate vertices of {before}")
    attr = me.color_attributes.get("Col") or me.color_attributes.get("Color")
    uv = me.uv_layers.active
    if attr is None or uv is None or attr.domain != 'CORNER':
        return 0
    images = {}
    for mi, mat in enumerate(me.materials):
        if mat is None or mat.node_tree is None:
            continue
        tex = next((n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image is not None), None)
        if tex is None:
            continue
        w, h = tex.image.size
        px = np.empty(w * h * 4, dtype=np.float32)
        tex.image.pixels.foreach_get(px)
        images[mi] = (px.reshape(h, w, 4), w, h)
    if not images:
        return 0
    sums, owner = {}, {}
    for poly in me.polygons:
        if poly.material_index not in images:
            continue
        px, w, h = images[poly.material_index]
        uvs = [uv.data[li].uv for li in poly.loop_indices]
        cu = sum(p[0] for p in uvs) / len(uvs)
        cv = sum(p[1] for p in uvs) / len(uvs)
        for li, vi, p in zip(poly.loop_indices, poly.vertices, uvs):
            u, v = p[0] + (cu - p[0]) * 0.2, p[1] + (cv - p[1]) * 0.2
            x = min(w - 1, max(0, int((u % 1.0) * w)))
            y = min(h - 1, max(0, int((v % 1.0) * h)))
            c = px[y, x]
            key = (vi, poly.material_index)
            acc = sums.setdefault(key, [0.0, 0.0, 0.0, 0])
            acc[0] += float(c[0])
            acc[1] += float(c[1])
            acc[2] += float(c[2])
            acc[3] += 1
            owner[li] = key
    for li, key in owner.items():
        acc = sums[key]
        attr.data[li].color_srgb = (acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3], 1.0)   # texture values are sRGB
    for mi in images:   # plain vertex-colour materials under the same names
        nt = me.materials[mi].node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        col = nt.nodes.new("ShaderNodeVertexColor")
        col.layer_name = attr.name
        bsdf.inputs["Roughness"].default_value = 0.85
        nt.links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    return len(owner)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True)
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--scale", type=float, default=1.0, help="size of the exported unit against its authoring size")
    ap.add_argument("--keep-texture", action="store_true", help="leave the body texture in the file instead of painting it into COLOR_0")
    args = ap.parse_args(argv)
    unit = args.name
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.ops.import_scene.gltf(filepath=args.src)
    rig = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() == rig]
    for helper in [o for o in bpy.data.objects if o.type == 'MESH' and o not in meshes]:
        bpy.data.objects.remove(helper, do_unlink=True)
    if rig is None or not meshes:
        print("ERROR: need a skinned mesh and its armature")
        sys.exit(1)
    S = dict(STYLE[unit])
    world_rot = rig.matrix_world.to_3x3().normalized()
    rest = {b.name: (world_rot @ b.matrix_local.to_3x3()) for b in rig.data.bones}
    S["pelvis_z"] = (rig.matrix_world @ rig.data.bones["pelvis"].head_local).z
    rig.animation_data_create()
    baked = []
    body = max(meshes, key=lambda o: len(o.data.vertices))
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
                for k, where in sole_positions(body, soles).items():
                    track[k].append(where)
        if track:
            strides[name] = stride_of(track, length, planted_frames(unit, name, length))
        baked.append((name, action, length, loop))
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    for name, action, length, loop in baked:
        track = rig.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.name = name
        if getattr(strip, "action_slot", None) is None and getattr(action, "slots", None):
            strip.action_slot = action.slots[0]
    for o in bpy.data.objects:
        o.select_set(o == rig or o in meshes)
    bpy.context.view_layer.objects.active = rig
    for i, m in enumerate(meshes):
        m.data.name = unit if i == 0 else f"{unit}_{i}"   # not the generator's temporary file name
        attr = m.data.color_attributes.get("Col") or m.data.color_attributes.get("Color")
        if attr is not None:
            m.data.color_attributes.active_color = attr
        if not args.keep_texture:
            n = paint_from_texture(m)
            if n:
                print(f"PAINTED {m.name}: {n} corners from the texture into the vertex colours")
    # Scale rule: a doorway is one tile tall and a person about 0.85 tile. Units are authored twice that size,
    # so the game files carry the scale on the armature root.
    rig.scale = (rig.scale[0] * args.scale, rig.scale[1] * args.scale, rig.scale[2] * args.scale)
    # What the game needs to know about a clip beyond its length goes into the file, for make_manifest.py:
    # the ground one cycle covers, in tiles at the exported size, and the moment the leap lands, in seconds.
    for name, metres in strides.items():
        rig["sky_stride_" + name] = round(metres * args.scale, 3)
        frames = clip_table(unit)[name][1]
        pace = metres * args.scale / (frames / FPS)
        print(f"STRIDE {unit} {name}: {metres * args.scale:.3f} tiles a cycle of {frames} frames = {pace:.2f} tiles a second"
              + (f" (the unit moves at {SPEED[unit]})" if unit in SPEED else ""))
    if "leap" in clip_table(unit):
        rig["sky_land_leap"] = round(LEAP_LAND * clip_table(unit)["leap"][1] / FPS, 4)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=args.out, export_format='GLB', use_selection=True, export_yup=True,
                              export_skins=True, export_def_bones=False, export_animations=True,
                              export_animation_mode='NLA_TRACKS', export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_extras=True)
    print(f"WROTE {args.out} ({os.path.getsize(args.out) / 1024:.0f} KB) clips: "
          + ", ".join(f"{n} {l}f{' loop' if lp else ''}" for n, _, l, lp in baked))


main()
