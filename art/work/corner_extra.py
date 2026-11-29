"""One-off: let compose_corner.py stand extra structures outside the walls (--extra "name,x,y,rot[,hidden];..."),
so new models can be checked in the corner against the style B painting without changing the base's layout.
"hidden" lowers an Ambush Coil's coil by its travel, to show the building as it looks while it hides. Also adds
the shot "defs", which looks north at a row of structures south of the walls."""
import io
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "compose_corner.py")
s = io.open(p, encoding="utf-8").read()
assert "--extra" not in s

a = '''    ap.add_argument("--look", default="toon", choices=sorted(LOOK_KIT))
'''
b = '''    ap.add_argument("--look", default="toon", choices=sorted(LOOK_KIT))
    ap.add_argument("--extra", default="", help="more structures to stand outside the walls: 'name,x,y,rot[,hidden];...'")
'''
assert a in s
s = s.replace(a, b)

a = '''    for name, x, y, rot in LAYOUT:
        ob = lib.get(name)
        ob.location = (x, y, 0)
        ob.rotation_euler = (0, 0, rot * math.pi / 2)
        K.set_team(ob, args.team)
'''
b = '''    for name, x, y, rot in LAYOUT:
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
        if len(f) > 4 and f[4] == "hidden":   # an Ambush Coil as it looks while it hides: the coil is down
            for ch in ob.children:
                if ch.name.split(".")[1:2] == ["coil"]:
                    ch.location.z -= B.COIL_TRAVEL
'''
assert a in s
s = s.replace(a, b)

a = '''    "raid": ((-19.5, -22.5, 8.2), (-8.8, -11.6, 1.9), 35.0),
'''
b = '''    "raid": ((-19.5, -22.5, 8.2), (-8.8, -11.6, 1.9), 35.0),
    "defs": ((3.0, -31.0, 9.5), (3.0, -13.0, 1.6), 38.0),
'''
assert a in s
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("ok")
