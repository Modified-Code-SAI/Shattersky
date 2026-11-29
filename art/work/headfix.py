"""One-off: the Cometcaster's mortar and the Stormpiercer's stock leaned toward the back of the model (+Y) instead
of the front (-Y): R('X', -angle) tips an upright part backward. Turn both barrel assemblies half a turn about the
upright axis, so every offset along them stays right, and move the Cometcaster's prop to the front with its barrel."""
import io
import os

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "sky_buildings.py")
s = io.open(p, encoding="utf-8").read()
pairs = [
    ("    Mb = T(0, 0, zt + 0.52) @ R('X', -(90 - tilt))   # barrel axis is local +Z, leaning toward the front (-Y)\n",
     "    # The barrel's axis is local +Z. R('X', -angle) tips it toward the back, so the half turn about Z brings it\n"
     "    # to the front (-Y) with every offset along it unchanged.\n"
     "    Mb = R('Z', 180) @ T(0, 0, zt + 0.52) @ R('X', -(90 - tilt))\n"),
    ("    a.add(_timber(beam((0, 0.44, zt + 0.14), (0, 0.30, zt + 0.58), 0.08, 0.08, 0.015)), \"base\", \"head\", smooth=30)\n",
     "    a.add(_timber(beam((0, -0.44, zt + 0.14), (0, -0.30, zt + 0.58), 0.08, 0.08, 0.015)), \"base\", \"head\", smooth=30)\n"),
    ("    Ms = T(0, 0, zt + 0.46) @ R('X', -(90 - tilt))   # the stock runs along local +Z, leaning toward the front\n",
     "    # The stock runs along local +Z; the half turn about Z leans it toward the front (-Y), as for the Cometcaster.\n"
     "    Ms = R('Z', 180) @ T(0, 0, zt + 0.46) @ R('X', -(90 - tilt))\n"),
]
for a, b in pairs:
    assert s.count(a) == 1, a
    s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("ok")
