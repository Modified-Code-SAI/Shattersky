"""One-off: teach tools/assets/make_manifest.py the seven later defenses, the motions "rise" and "drop" with their
travel, a spin part's axis and speed, and a structure's named points."""
import io
import os
import sys

p = os.path.join(sys.argv[1], "tools", "assets", "make_manifest.py")
s = io.open(p, encoding="utf-8").read()
assert "ambushCoil" not in s
pairs = [
    ('''              "prismTower": "prism_tower"}
''',
     '''              "prismTower": "prism_tower", "ambushCoil": "ambush_coil", "galeHorn": "gale_horn",
              "aetherRepeater": "aether_repeater", "repulsorPylon": "repulsor_pylon", "sunlance": "sunlance",
              "shardScatterer": "shard_scatterer", "starOrrery": "star_orrery"}
'''),
    ('''    "wispLodge": {"float": ("wisp_lodge.float", "bob")},
}
''',
     '''    "wispLodge": {"float": ("wisp_lodge.float", "bob")},
    # rise: the file holds the part risen; the game draws it "travel" tiles lower while the structure hides.
    # drop: the file holds the part raised; to fire, the game moves it down by "travel" and lets it climb back.
    "ambushCoil": {"coil": ("ambush_coil.coil", "rise")},
    "aetherRepeater": {"head": ("aether_repeater.head", "yaw")},
    "repulsorPylon": {"ring": ("repulsor_pylon.ring", "drop")},
    "sunlance": {"head": ("sunlance.head", "yaw")},
    "shardScatterer": {"head": ("shard_scatterer.head", "yaw")},
    # each ring spins about its own slanted axis, so its orb travels round it; the axis and speed come from the file
    "starOrrery": {"ring1": ("star_orrery.ring_1", "spin"), "ring2": ("star_orrery.ring_2", "spin"),
                   "ring3": ("star_orrery.ring_3", "spin")},
}
'''),
    ('''def _matrix(node):
''',
     '''def _to_model_axes(v):
    """Blender axes (Z up, front toward -Y) to the model's glTF axes (Y up, front toward +Z)."""
    return [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]


def part_extras(kind, stem):
    """What the build scripts wrote next to a moving part's pivot: how far a rise or drop part travels, in tiles,
    and for a spin part the axis it turns about (left out means the up axis) and its speed in radians a second."""
    out = {}
    for n in read_gltf(os.path.join(MODELS, kind, stem + ".glb")).get("nodes", []):
        ex = n.get("extras") or {}
        e = {}
        if "sky_travel" in ex:
            e["travel"] = round(ex["sky_travel"], 3)
        if "sky_axis" in ex:
            e["axis"] = _to_model_axes(ex["sky_axis"])
        if "sky_speed" in ex:
            e["speed"] = round(ex["sky_speed"], 3)
        if e:
            out[n.get("name", "")] = e
    return out


def points(kind, stem):
    """Named places on the model that the game aims from: a muzzle, a horn's mouth, a lens, a coil's tip. They are
    in the model's own space with every part where the file has it, so a point on a turning head turns with it."""
    out = {}
    for n in read_gltf(os.path.join(MODELS, kind, stem + ".glb")).get("nodes", []):
        for k, v in (n.get("extras") or {}).items():
            if k.startswith("sky_point_"):
                out[k[len("sky_point_"):]] = [round(c, 3) for c in _to_model_axes(v)]
    return out


def _matrix(node):
'''),
    ('''        "version": 4,
''', '''        "version": 5,
'''),
    ('''                "so turn the part about the pivot, not about the node. A show part with fromLevel is a look the "
                "building gains at that level; a show part without it is a store heap.",
''',
     '''                "so turn the part about the pivot, not about the node. A show part with fromLevel is a look the "
                "building gains at that level; a show part without it is a store heap. A rise part is in its risen "
                "place in the file: draw it travel tiles lower while the structure hides. A drop part is in its "
                "raised place: move it down by travel to fire. A spin part may carry an axis (left out means up) "
                "and a speed in radians a second. A structure's points are places the game aims from, in the "
                "model's space.",
'''),
    ('''        names = node_names("structures", stem)
        joints = pivots("structures", stem)
''',
     '''        names = node_names("structures", stem)
        joints = pivots("structures", stem)
        extras = part_extras("structures", stem)
        aim = points("structures", stem)
        if aim:
            entry["points"] = aim
'''),
    ('''            if node in joints:
                parts[part_id]["pivot"] = joints[node]
''',
     '''            if node in joints:
                parts[part_id]["pivot"] = joints[node]
            parts[part_id].update(extras.get(node, {}))
            if motion in ("rise", "drop") and "travel" not in parts[part_id]:
                problems.append(f"{stem}: part {node} moves by {motion} but the file gives no travel")
'''),
]
for a, b in pairs:
    assert s.count(a) == 1, a
    s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("make_manifest.py patched")
