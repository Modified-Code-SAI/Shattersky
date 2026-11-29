import io, os
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "sky_buildings.py")
s = io.open(p, encoding="utf-8").read()
a = '''    k0 = 8   # the inside is drawn for the last stretch only: it is all that can be seen through the mouth
    inner = sweep(pts[k0:], sec_circle(1.0, 14), scale=lambda t: rad((k0 + t * (14 - k0)) / 14) - 0.02, up=(1, 0, 0), cap=False)
    grad_z(inner, mul(P["timber_dk"], 0.45), mul(P["cloth_lo"], 0.70))
    a.add(_inside(inner), "stone", smooth=60, grade=False)
    plug = icosphere(rad(k0 / 14) - 0.025, 1, color=mul(P["timber_dk"], 0.40))
    a.add(plug, "stone", "root", T(*pts[k0]), smooth=60, grade=False)
'''
b = '''    k0 = 5   # the inside is drawn for the last stretch only: it is all that can be seen through the mouth
    inner = sweep(pts[k0:], sec_circle(1.0, 14), scale=lambda t: rad((k0 + t * (14 - k0)) / 14) - 0.02, up=(1, 0, 0), cap=False)
    dark = mul(P["timber_dk"], 0.40)
    grad_z(inner, dark, mul(P["cloth_lo"], 0.62))
    a.add(_inside(inner), "stone", smooth=60, grade=False)
    plug = icosphere(rad(k0 / 14) - 0.02, 2, color=dark)   # closes the throat, in the same dark as the inside
    a.add(plug, "stone", "root", T(*pts[k0]), smooth=60, grade=False)
'''
assert a in s
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s.replace(a, b))
print("ok")
