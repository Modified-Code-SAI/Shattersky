"""One-off patch for the repository's tools/assets/make_manifest.py (run from the repository root): the two traps,
the level looks as parts with a fromLevel number, and a footprint check on every side of a structure."""
p = "tools/assets/make_manifest.py"
s = open(p, encoding="utf-8").read()

pairs = [
    ('              "wispLodge": "wisp_lodge"}', '              "wispLodge": "wisp_lodge", "snapmine": "snapmine", "launchPlate": "launch_plate"}'),
    ('    return round(hi[1], 2), [round(hi[0] - lo[0], 2), round(hi[2] - lo[2], 2)]\n',
     '    # how far the model reaches past the centre on its worst side, along X and along Z\n'
     '    reach = [round(max(-lo[0], hi[0]), 3), round(max(-lo[2], hi[2]), 3)]\n'
     '    return round(hi[1], 2), [round(hi[0] - lo[0], 2), round(hi[2] - lo[2], 2)], reach\n'),
    ('        entry["height"], entry["size"] = bounds("structures", stem)\n'
     '        if fp and (entry["size"][0] > fp[0] + 0.08 or entry["size"][1] > fp[1] + 0.08):\n'
     '            problems.append(f"{stem}: {entry[\'size\']} does not fit its footprint {fp}")\n',
     '        entry["height"], entry["size"], reach = bounds("structures", stem)\n'
     '        # the simulation treats the footprint as the whole building, so no side may reach past it (4 cm of grace)\n'
     '        if fp and (reach[0] > fp[0] / 2 + 0.04 or reach[1] > fp[1] / 2 + 0.04):\n'
     '            problems.append(f"{stem}: reaches {reach} from its centre, outside its footprint {fp}")\n'),
    ('            if node in joints:\n                parts[part_id]["pivot"] = joints[node]\n',
     '            if node in joints:\n                parts[part_id]["pivot"] = joints[node]\n'
     '        for step in (3, 5):   # looks by level: an add-on node the game shows once the building reaches that level\n'
     '            node = f"{stem}.level_{step}"\n'
     '            if node in names:\n'
     '                parts[f"level{step}"] = {"node": node, "motion": "show", "fromLevel": step}\n'),
    ('                "so turn the part about the pivot, not about the node.",',
     '                "so turn the part about the pivot, not about the node. A show part with fromLevel is a look the "\n'
     '                "building gains at that level; a show part without it is a store heap.",'),
    ('        "version": 3,', '        "version": 4,'),
]
for a, b in pairs:
    if a not in s:
        raise SystemExit(f"anchor not found: {a[:70]}")
    s = s.replace(a, b, 1)
open(p, "w", encoding="utf-8", newline="\n").write(s)
print("manifest script updated for batch 3")
