"""One-off: add the three flyers' joints to work/joints_v6.py and teach the flyer clips in unit_animate.py that
wings can be hinged two ways (sideways wings roll about the body's length; an upright moth's wings close
behind its back), that a hanging membrane trails its wing, and that chest fins paddle."""
import io
import os

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

p = os.path.join(ART, "work", "joints_v6.py")
s = io.open(p, encoding="utf-8").read()
a = '''UNITS = {"colossus": colossus, "tuskram": tuskram, "siegetortoise": siegetortoise}
EXTRA = os.path.join(ART, "work", "joints_v6_flyers.py")
if os.path.isfile(EXTRA):
    exec(compile(open(EXTRA, encoding="utf-8").read(), EXTRA, "exec"))
'''
b = '''def thundermanta():
    """Body in the middle, a fan-shaped head in front, a raised tail spike behind. Each wing is a raised crescent arm
    with a membrane hanging from it like a curtain: the arm is upperarm / forearm / hand, the curtain thigh / shin."""
    body = [(0, 0.25, 0.95), (0, -0.05, 0.95), (0, -0.35, 0.93), (0, -0.60, 0.90), (0, -1.02, 0.74)]
    bones = [ROOT] + chain(["pelvis", "spine_01", "neck", "head"], body, "root")
    bones += chain(["tail_01", "tail_02"], [(0, 0.42, 1.28), (0, 0.75, 1.50), (0, 1.07, 1.66)], "pelvis")
    arm = [(0.25, 0.42, 1.45), (0.85, 0.50, 1.62), (1.35, 0.30, 1.45), (1.57, 0.02, 0.92)]
    bones += chain(sided(WING, ".L"), arm, "pelvis", mirror=True)
    curtain = [(0.72, 0.55, 1.25), (0.88, 0.62, 0.62), (0.97, 0.69, 0.02)]
    bones += chain(["thigh.L", "shin.L"], curtain, "upperarm.L", mirror=True)
    return "Thunder Manta, 3.2 m across at authoring size, resting on the tips of its wing membranes.", bones


def mendwing():
    """An upright moth leaning forward. The wings are one sheet a side, hinged along the back."""
    body = [(0, 0.10, 0.75), (0, -0.02, 0.92), (0, -0.12, 1.05), (0, -0.20, 1.12), (0, -0.32, 1.40)]
    bones = [ROOT] + chain(["pelvis", "spine_01", "neck", "head"], body, "root")
    bones += chain(["tail_01", "tail_02"], [(0, 0.10, 0.75), (0, 0.15, 0.50), (0, 0.20, 0.28)], "pelvis")
    wing = [(0.06, -0.18, 1.16), (0.33, -0.20, 1.30), (0.62, -0.26, 1.44)]
    bones += chain(["upperarm.L", "forearm.L"], wing, "spine_01", mirror=True)
    leg = [(0.25, 0.14, 0.70), (0.27, 0.22, 0.42), (0.25, 0.29, 0.20), (0.25, 0.26, 0.02)]
    bones += chain(sided(HIND, ".L"), leg, "pelvis", mirror=True)
    return "Mendwing, 1.78 m tall and 1.34 m across at authoring size.", bones


def skywhale():
    """A deep, blunt body. The side frills along the rear half are its wings; the fins hanging under the chest
    are thigh / shin, so they can paddle."""
    front = [(0, 0.30, 2.20), (0, -0.40, 2.20), (0, -1.10, 2.18), (0, -1.70, 2.12), (0, -2.20, 2.05), (0, -2.95, 1.90)]
    bones = [ROOT] + chain(["pelvis", "spine_01", "spine_02", "neck", "head"], front, "root")
    bones += chain(["tail_01", "tail_02", "tail_03"], [(0, 0.30, 2.20), (0, 1.20, 2.20), (0, 2.10, 2.15), (0, 2.95, 2.10)], "pelvis")
    frill = [(1.05, 0.90, 2.00), (1.45, 0.80, 1.95), (1.72, 0.70, 1.90)]
    bones += chain(["upperarm.L", "forearm.L"], frill, "tail_01", mirror=True)
    fin = [(0.95, -0.30, 1.25), (1.20, -0.42, 0.65), (1.42, -0.55, 0.05)]
    bones += chain(["thigh.L", "shin.L"], fin, "spine_01", mirror=True)
    return "Skywhale, 6.0 m long, 3.5 m across and 3.95 m high at authoring size, resting on its fin tips.", bones


UNITS = {"colossus": colossus, "tuskram": tuskram, "siegetortoise": siegetortoise,
         "thundermanta": thundermanta, "mendwing": mendwing, "skywhale": skywhale}
'''
if a in s:
    s = s.replace(a, b)
    io.open(p, "w", encoding="utf-8", newline="\n").write(s)
    print("joints_v6.py patched")
else:
    print("joints_v6.py already patched" if "def skywhale" in s else "joints_v6.py: anchor not found")

p = os.path.join(ART, "scripts", "unit_animate.py")
s = io.open(p, encoding="utf-8").read()
if "def wing(S, sign, deg)" in s:
    print("unit_animate.py already patched")
    raise SystemExit
a = '''    "thundermanta": dict(h=1.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=24, half_w=0.3),
    "mendwing": dict(h=1.2, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=34, half_w=0.3),
    "skywhale": dict(h=2.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=12, half_w=0.8),
'''
b = '''    # flyers: axis is what a wing turns about ("y" = the body's length, for wings that reach sideways; "z" = upright,
    # for an upright body whose wings close behind its back), trail swings a hanging membrane after the wing,
    # paddle rows the fins under the chest
    "thundermanta": dict(h=1.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=22, half_w=0.3, axis="y", trail=0.5, paddle=0),
    "mendwing": dict(h=1.2, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=30, half_w=0.3, axis="z", trail=0, paddle=0),
    "skywhale": dict(h=2.0, arm_in=0, bounce=0, stride=0, arm=0, lean=0, sway=0, tail=0, flap=14, half_w=0.8, axis="y", trail=0, paddle=14),
'''
assert a in s
s = s.replace(a, b)

a = '''def f_base(S, t=0.0, amp=1.0):'''
b = '''def wing(S, sign, deg):
    """Rotation that raises a wing by deg (negative lowers it). sign is +1 for the left wing, -1 for the right."""
    return (0, 0, sign * deg) if S.get("axis") == "z" else (0, -sign * deg, 0)


def f_base(S, t=0.0, amp=1.0):'''
assert a in s
s = s.replace(a, b, 1)
start = s.index("def f_base(S, t=0.0, amp=1.0):")
end = s.index("def clip_table(unit):")
blk = s[start:end]
rep = [
    ('''        pose["upperarm" + side] = (0, -sign * F * sin(p), 0)
        pose["forearm" + side] = (0, -sign * F * 0.6 * sin(p - 0.7), 0)
        pose["hand" + side] = (0, -sign * F * 0.4 * sin(p - 1.2), 0)
''', '''        pose["upperarm" + side] = wing(S, sign, F * sin(p))
        pose["forearm" + side] = wing(S, sign, F * 0.6 * sin(p - 0.7))
        pose["hand" + side] = wing(S, sign, F * 0.4 * sin(p - 1.2))
        if S.get("trail"):   # a hanging membrane swings after the arm it hangs from
            pose["thigh" + side] = wing(S, sign, -F * S["trail"] * sin(p - 0.9))
            pose["shin" + side] = wing(S, sign, -F * S["trail"] * 0.8 * sin(p - 1.6))
        if S.get("paddle"):  # chest fins row forward and back, one after the other
            K = S["paddle"] * amp
            pose["thigh" + side] = (K * sin(p + (0 if sign > 0 else 1.2)), 0, 0)
            pose["shin" + side] = (K * 0.7 * sin(p - 0.7 + (0 if sign > 0 else 1.2)), 0, 0)
'''),
    ('''        pose["upperarm" + side] = (0, -sign * (F * 1.1 * wind - F * 0.9 * strike), 0)
        pose["forearm" + side] = (0, -sign * (F * 0.7 * wind - F * 0.5 * strike), 0)
''', '''        pose["upperarm" + side] = wing(S, sign, F * 1.1 * wind - F * 0.9 * strike)
        pose["forearm" + side] = wing(S, sign, F * 0.7 * wind - F * 0.5 * strike)
'''),
    ('''        pose["upperarm" + side] = (0, -sign * (62 * fall + 14 * hit), 0)
        pose["forearm" + side] = (0, -sign * 30 * fall, 0)
''', '''        pose["upperarm" + side] = wing(S, sign, 62 * fall + 14 * hit)
        pose["forearm" + side] = wing(S, sign, 30 * fall)
'''),
    ('''        pose["upperarm" + side] = (0, -sign * 46 * hit, 0)
        pose["forearm" + side] = (0, -sign * 20 * hit, 0)
''', '''        pose["upperarm" + side] = wing(S, sign, 46 * hit)
        pose["forearm" + side] = wing(S, sign, 20 * hit)
'''),
    ('''        add(pose, {"upperarm" + side: (0, sign * 14, 0)})
''', '''        add(pose, {"upperarm" + side: wing(S, sign, -14)})
'''),
    ('''        add(pose, {"upperarm" + side: (0, -sign * 30, 0)})
''', '''        add(pose, {"upperarm" + side: wing(S, sign, 30)})
'''),
]
for x, y in rep:
    assert x in blk, x
    blk = blk.replace(x, y)
s = s[:start] + blk + s[end:]
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("unit_animate.py patched")
