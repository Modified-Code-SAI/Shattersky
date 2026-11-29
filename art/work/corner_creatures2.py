"""One-off: move the creature batch to the meadow outside the south-west corner of the walls and add a camera
shot ("raid") that looks at them, with a Glintshot and a Kindling beside them for scale."""
import io
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "compose_corner.py")
s = io.open(p, encoding="utf-8").read()
a = s[s.index('        # the creature batch arrives outside the west gate'):s.index('    placed = []\n    for name, pts in spots.items():')]
b = '''        # the creature batch stands on the meadow outside the south-west corner of the walls (the "raid" shot);
        # a sixth number lifts a flyer off the ground
        "colossus": [(-8.2, -11.9, -30, "idle", 0.2)],
        "tuskram": [(-7.0, -14.3, -62, "walk", 0.2), (-5.3, -14.4, -40, "idle", 0.5)],
        "siegetortoise": [(-10.6, -10.0, -28, "walk", 0.3)],
        "thundermanta": [(-4.2, -15.0, -55, "walk", 0.15, 2.6)],
        "mendwing": [(-8.9, -14.5, -50, "walk", 0.4, 1.7)],
        "skywhale": [(-11.6, -7.0, -30, "walk", 0.5, 3.2)],
    }
    spots["glintshot"].append((-8.3, -13.5, -45, "idle", 0.4))
    spots["kindling"].append((-9.9, -12.6, -45, "idle", 0.3))
'''
s = s.replace(a, b)
a = '''    "play": ((-20.0, -17.5, 12.5), (3.5, 0.0, 1.6), 42.0),
'''
b = '''    "play": ((-20.0, -17.5, 12.5), (3.5, 0.0, 1.6), 42.0),
    "raid": ((-18.0, -21.0, 6.5), (-8.6, -11.6, 1.7), 36.0),
'''
assert a in s
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("ok")
