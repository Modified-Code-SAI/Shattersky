"""One-off: stand the creature batch outside the west gate of the reference corner, flyers lifted, so they can
be checked against the style B painting in context."""
import io
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "compose_corner.py")
s = io.open(p, encoding="utf-8").read()
a = '''        "orrin": [(0.7, 0.4, -50, "idle", 0.25)],
    }
'''
b = '''        "orrin": [(0.7, 0.4, -50, "idle", 0.25)],
        # the creature batch arrives outside the west gate; a sixth number lifts a flyer off the ground
        "colossus": [(-9.6, -4.6, -30, "idle", 0.2)],
        "tuskram": [(-8.6, -7.6, -35, "walk", 0.2), (-10.4, -8.8, -25, "walk", 0.7)],
        "siegetortoise": [(-11.2, 0.6, -30, "walk", 0.3)],
        "thundermanta": [(-6.0, -12.6, -40, "walk", 0.2, 3.0)],
        "mendwing": [(-9.4, -11.4, -45, "walk", 0.4, 2.2)],
        "skywhale": [(-14.0, 5.0, -35, "walk", 0.5, 3.4)],
    }
'''
assert a in s
s = s.replace(a, b)
a = '''        for (x, y, yaw, clip, t) in pts:
'''
b = '''        for (x, y, yaw, clip, t, *lift) in pts:
'''
assert a in s
s = s.replace(a, b)
a = '''            holder.location = (x, y, 0)
'''
b = '''            holder.location = (x, y, lift[0] if lift else 0)
'''
assert a in s
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("ok")
