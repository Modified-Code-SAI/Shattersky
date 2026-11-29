"""One-off: add the creature batch to sky_units.py: the six UNITS entries (how each body was cleaned, turned and
painted) and the scripted gear (the Siege Tortoise's howdah, the Thunder Manta's storm eggs, the Mendwing's
healing lamp, the Skywhale's saddle cloth)."""
import io
import os

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
p = os.path.join(ART, "scripts", "sky_units.py")
s = io.open(p, encoding="utf-8").read()
if "def siegetortoise_parts" in s:
    print("sky_units.py already patched")
    raise SystemExit

a = '''    "phasewalker": dict(height=1.90, tris=7000, team_hue="0.92,0.03", sat_min=0.50, val_min=0.22, min_island=40, tex=512),
}
'''
b = '''    "phasewalker": dict(height=1.90, tris=7000, team_hue="0.92,0.03", sat_min=0.50, val_min=0.22, min_island=40, tex=512),
    # the creature batch. Bodies that are not upright are cleaned to their longest side (max_dim) instead of a
    # height. They are generated from a three-quarter view, so some need turning to face -Y (rot_z), the Mendwing
    # is leaned forward (rot_x), and two are resized to the simulation's sizes (scale). All get --recenter.
    "colossus": dict(height=4.80, tris=12000, team_hue="0.95,0.03", sat_min=0.60, val_min=0.30, min_island=60, tex=1024),
    "tuskram": dict(max_dim=2.60, scale=0.87, tris=8000, team_hue="0.95,0.03", sat_min=0.60, val_min=0.30, min_island=40, tex=1024),
    "siegetortoise": dict(max_dim=4.00, rot_z=-74, tris=10000, team_hue="0.92,0.06", sat_min=0.42, val_min=0.14, min_island=30, tex=1024),
    "thundermanta": dict(max_dim=3.20, tris=6000, team_hue="0.86,0.04", sat_min=0.45, val_min=0.28, min_island=40, tex=1024),
    "mendwing": dict(max_dim=2.40, rot_x=20, scale=0.78, tris=6000, team_hue="0.93,0.06", sat_min=0.30, val_min=0.28, min_island=24, tex=1024),
    "skywhale": dict(max_dim=6.00, rot_z=90, tris=10000, team_hue="0.95,0.04", sat_min=0.55, val_min=0.28, min_island=40, tex=1024),
}
'''
assert a in s
s = s.replace(a, b)

a = '''ATTACH = {"kindling": kindling_parts, "glintshot": glintshot_parts, "cragback": cragback_parts, "orrin": orrin_parts,
          "magpie": magpie_parts, "flarecaster": flarecaster_parts, "vaulter": vaulter_parts, "phasewalker": phasewalker_parts}
'''
b = '''def _team_panel(sx, sy, sz):
    """A hanging cloth as a thin slab, so it shows from both sides. Grey values: the game tints it."""
    bm = box(sx, sy, sz, bevel=0.008, seg=1)
    grad_z(bm, P["team_value_lo"], P["team_value"])
    return bm


def siegetortoise_parts(J):
    """The howdah: a railed timber deck on struts over the top of the shell, big enough to carry a squad, hung with
    team cloths. The front posts carry Aether lamps. Everything rides on the one body bone, so it never bends."""
    parts = []
    B = "pelvis"
    cx, cy = 0.0, 0.40             # the middle of the deck, over the highest point of the shell
    zd = 2.68                      # underside of the deck: the shell peaks at 2.64
    hw, hl = 0.75, 0.95            # half the deck's width and length
    deck = box(2 * hw, 2 * hl, 0.10, bevel=0.025, seg=1)
    grad_z(deck, P["timber_lo"], P["timber"])
    transform(deck, T(cx, cy, zd))
    parts.append((deck, "base", B, 35))
    # struts from under each corner down onto the shell; the heights are the shell's, measured under each corner
    shell = {(1, -1): 1.94, (-1, -1): 2.10, (1, 1): 2.04, (-1, 1): 2.09}
    for (sx, sy), zs in shell.items():
        top = Vector((cx + sx * (hw - 0.10), cy + sy * (hl - 0.10), zd + 0.03))
        foot = Vector((cx + sx * (hw + 0.03), cy + sy * (hl + 0.04), zs - 0.12))
        parts.append((_timber(beam(foot, top, 0.10, 0.10, 0.02)), "base", B, 40))
    for sy in (-1, 1):             # bearers across the shell under the deck
        a = Vector((cx - hw - 0.05, cy + sy * (hl - 0.22), zd - 0.03))
        b = Vector((cx + hw + 0.05, cy + sy * (hl - 0.22), zd - 0.03))
        parts.append((_timber(beam(a, b, 0.09, 0.09, 0.02)), "base", B, 40))
    zt = zd + 0.10                 # top of the deck
    post_h = 0.56
    corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for sx, sy in corners:
        px, py = cx + sx * (hw - 0.06), cy + sy * (hl - 0.06)
        post = box(0.11, 0.11, post_h, bevel=0.02, seg=1)
        grad_z(post, P["timber_lo"], P["timber_hi"])
        transform(post, T(px, py, zt))
        parts.append((post, "base", B, 35))
        if sy < 0:                 # the front posts carry Aether lamps
            ring = torus(0.07, 0.016, n=10, m=4, color=P["bronze"])
            transform(ring, T(px, py, zt + post_h + 0.01))
            parts.append((ring, "metal", B, 60))
            lamp = icosphere(0.085, 2)
            grad_z(lamp, P["aether_dk"], P["aether_core"])
            transform(lamp, T(px, py, zt + post_h + 0.075))
            parts.append((lamp, "glow", B, 60))
        else:
            cap = lathe([(0.075, 0.0), (0.085, 0.03), (0.04, 0.09), (0.0, 0.12)], sides=8, color=P["bronze"])
            transform(cap, T(px, py, zt + post_h))
            parts.append((cap, "metal", B, 45))
    zr = zt + post_h - 0.10        # the rail
    for i in range(4):
        (ax, ay), (bx, by) = corners[i], corners[(i + 1) % 4]
        a = Vector((cx + ax * (hw - 0.06), cy + ay * (hl - 0.06), zr))
        b = Vector((cx + bx * (hw - 0.06), cy + by * (hl - 0.06), zr))
        parts.append((_timber(beam(a, b, 0.07, 0.08, 0.015)), "base", B, 40))
    drop = zr - zt - 0.02          # the cloths hang from the rail to just above the deck
    for sx in (-1, 1):
        side = _team_panel(0.035, 2 * hl - 0.34, drop)
        transform(side, T(cx + sx * (hw - 0.06), cy, zt + 0.01))
        parts.append((side, "team", B, 35))
    for sy in (-1, 1):
        end = _team_panel(2 * hw - 0.34, 0.035, drop)
        transform(end, T(cx, cy + sy * (hl - 0.06), zt + 0.01))
        parts.append((end, "team", B, 35))
    return parts


def thundermanta_parts(J):
    """Three storm eggs slung under the belly in a bronze ring: what it drops on the walls below."""
    parts = []
    for i, (x, y, z) in enumerate(((0.0, -0.10, 0.42), (0.14, 0.10, 0.44), (-0.14, 0.10, 0.44))):
        egg = icosphere(1.0, 2)
        for v in egg.verts:
            v.co = Vector((v.co.x * 0.105, v.co.y * 0.105, v.co.z * 0.135))
        grad_z(egg, P["aether_dk"], P["aether_core"])
        transform(egg, T(x, y, z) @ R('X', 12 * (i - 1)))
        parts.append((egg, "glow", "pelvis", 60))
    ring = torus(0.25, 0.022, n=14, m=5, color=P["bronze"])
    transform(ring, T(0.0, 0.03, 0.53))
    parts.append((ring, "metal", "pelvis", 60))
    return parts


def mendwing_parts(J):
    """A healing lamp: a ball of Aether in a bronze ring, hanging under the body."""
    parts = []
    c = Vector((0.0, 0.20, 0.125))
    hook = beam((c.x, c.y, 0.30), (c.x, c.y, c.z + 0.09), 0.02, 0.02, 0.004, color=P["bronze_lo"])
    parts.append((hook, "metal", "tail_02", 40))
    ring = torus(0.105, 0.015, n=12, m=4, color=P["bronze_hi"])
    transform(ring, T(c.x, c.y, c.z) @ R('Y', 90))
    parts.append((ring, "metal", "tail_02", 60))
    orb = icosphere(0.082, 2)
    grad_z(orb, P["aether"], P["aether_core"])
    transform(orb, T(c.x, c.y, c.z))
    parts.append((orb, "glow", "tail_02", 60))
    return parts


def skywhale_parts(J):
    """A broad saddle cloth in the team colour over the back, bound in bronze, with an Aether lamp at each front
    corner. The profile is the whale's back, measured across the body a little above the skin."""
    parts = []
    cy, half = 0.0, 0.58
    prof = [(-1.30, 2.45), (-1.27, 2.62), (-1.20, 2.76), (-1.00, 3.21), (-0.80, 3.56), (-0.60, 3.80), (-0.40, 3.94),
            (-0.20, 3.97), (0.00, 4.00), (0.20, 4.00), (0.40, 3.97), (0.60, 3.89), (0.80, 3.77), (1.00, 3.52),
            (1.22, 3.20), (1.36, 2.95), (1.40, 2.62), (1.42, 2.45)]
    path = [Vector((x, cy, z)) for x, z in prof]
    cloth = sweep(path, sec_rect(0.03, 2 * half), up=(0, 1, 0))
    grad_z(cloth, P["team_value_lo"], P["team_value"], z0=2.4, z1=4.0)
    parts.append((cloth, "team", "pelvis", 60))
    for sy in (-1, 1):             # bronze binding along the front and back edges
        edge = sweep([q + Vector((0, sy * half, 0)) for q in path], sec_rect(0.05, 0.07, 0.01), up=(0, 1, 0), color=P["bronze"])
        parts.append((edge, "metal", "pelvis", 60))
    for sx in (-1, 1):
        lamp = icosphere(0.10, 2)
        grad_z(lamp, P["aether_dk"], P["aether_core"])
        transform(lamp, T(sx * 0.50, cy - half, 4.02))
        parts.append((lamp, "glow", "pelvis", 60))
        ring = torus(0.085, 0.018, n=10, m=4, color=P["bronze_hi"])
        transform(ring, T(sx * 0.50, cy - half, 3.96))
        parts.append((ring, "metal", "pelvis", 60))
    return parts


ATTACH = {"kindling": kindling_parts, "glintshot": glintshot_parts, "cragback": cragback_parts, "orrin": orrin_parts,
          "magpie": magpie_parts, "flarecaster": flarecaster_parts, "vaulter": vaulter_parts, "phasewalker": phasewalker_parts,
          "siegetortoise": siegetortoise_parts, "thundermanta": thundermanta_parts, "mendwing": mendwing_parts,
          "skywhale": skywhale_parts}
'''
assert a in s
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("sky_units.py patched")
