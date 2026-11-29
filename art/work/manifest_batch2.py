"""One-off patch for the repository's tools/assets/make_manifest.py (run from the repository root):
the seven new buildings, each moving part's joint, and each structure's measured height and extent."""
p = "tools/assets/make_manifest.py"
s = open(p, encoding="utf-8").read()

pairs = [
    ('              "aetherWell": "aether_well", "aetherCistern": "aether_cistern", "shardReliquary": "shard_reliquary"}',
     '              "aetherWell": "aether_well", "aetherCistern": "aether_cistern", "shardReliquary": "shard_reliquary",\n'
     '              "invocationForge": "invocation_forge", "paragonSanctum": "paragon_sanctum", "garrisonHall": "garrison_hall",\n'
     '              "musterField": "muster_field", "skyDock": "sky_dock", "researchSpire": "research_spire",\n'
     '              "wispLodge": "wisp_lodge"}'),
    ('    "shardReliquary": {"crystal": ("shard_reliquary.crystal", "bob"), "fill1": ("shard_reliquary.fill_1", "show"),\n'
     '                       "fill2": ("shard_reliquary.fill_2", "show"), "fill3": ("shard_reliquary.fill_3", "show")},\n',
     '    "shardReliquary": {"crystal": ("shard_reliquary.crystal", "bob"), "fill1": ("shard_reliquary.fill_1", "show"),\n'
     '                       "fill2": ("shard_reliquary.fill_2", "show"), "fill3": ("shard_reliquary.fill_3", "show")},\n'
     '    "invocationForge": {"float": ("invocation_forge.float", "bob")},\n'
     '    "researchSpire": {"rings": ("research_spire.rings", "spin"), "crystal": ("research_spire.crystal", "bob")},\n'
     '    "wispLodge": {"float": ("wisp_lodge.float", "bob")},\n'),
    ('''def footprint(kind, stem):
''',
     '''def pivots(kind, stem):
    """Each moving part's joint, in the model's own space (glTF axes: Y up, front toward +Z), in tiles.

    The web optimiser moves a part's node to the middle of the part, so the node's own position is no longer the
    joint. The build scripts write the joint into the node's extras (sky_pivot, in Blender axes) for this reason.
    """
    out = {}
    for n in read_gltf(os.path.join(MODELS, kind, stem + ".glb")).get("nodes", []):
        pv = (n.get("extras") or {}).get("sky_pivot")
        if pv:
            out[n.get("name", "")] = [round(pv[0], 3), round(pv[2], 3), round(-pv[1], 3)]
    return out


def _matrix(node):
    """A node's own transform as a 4 x 4 matrix (rows of a list), from its matrix or its T, R and S."""
    if "matrix" in node:
        m = node["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    tx, ty, tz = node.get("translation", [0.0, 0.0, 0.0])
    x, y, z, w = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
    sx, sy, sz = node.get("scale", [1.0, 1.0, 1.0])
    rot = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
           [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
           [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[rot[0][0] * sx, rot[0][1] * sy, rot[0][2] * sz, tx],
            [rot[1][0] * sx, rot[1][1] * sy, rot[1][2] * sz, ty],
            [rot[2][0] * sx, rot[2][1] * sy, rot[2][2] * sz, tz],
            [0.0, 0.0, 0.0, 1.0]]


def _mul(a, b):
    return [[sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)] for r in range(4)]


def bounds(kind, stem):
    """The model's measured height and its extent on the ground (width along X, depth along Z), in tiles."""
    doc = read_gltf(os.path.join(MODELS, kind, stem + ".glb"))
    nodes = doc.get("nodes", [])
    lo, hi = [1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]

    def visit(index, parent):
        node = nodes[index]
        world = _mul(parent, _matrix(node))
        if "mesh" in node:
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                acc = doc["accessors"][prim["attributes"]["POSITION"]]
                amin, amax = acc["min"], acc["max"]
                for cx in (amin[0], amax[0]):
                    for cy in (amin[1], amax[1]):
                        for cz in (amin[2], amax[2]):
                            for k in range(3):
                                v = world[k][0] * cx + world[k][1] * cy + world[k][2] * cz + world[k][3]
                                lo[k] = min(lo[k], v)
                                hi[k] = max(hi[k], v)
        for child in node.get("children", []):
            visit(child, world)

    identity = [[1.0 if r == c else 0.0 for c in range(4)] for r in range(4)]
    for root in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        visit(root, identity)
    return round(hi[1], 2), [round(hi[0] - lo[0], 2), round(hi[2] - lo[2], 2)]


def footprint(kind, stem):
'''),
    ('''        names = node_names("structures", stem)
        parts = {}
        for part_id, (node, motion) in PARTS.get(data_id, {}).items():
            if node not in names:
                problems.append(f"{stem}: node {node} not found")
            parts[part_id] = {"node": node, "motion": motion}
''',
     '''        entry["height"], entry["size"] = bounds("structures", stem)
        if fp and (entry["size"][0] > fp[0] + 0.08 or entry["size"][1] > fp[1] + 0.08):
            problems.append(f"{stem}: {entry['size']} does not fit its footprint {fp}")
        names = node_names("structures", stem)
        joints = pivots("structures", stem)
        parts = {}
        for part_id, (node, motion) in PARTS.get(data_id, {}).items():
            if node not in names:
                problems.append(f"{stem}: node {node} not found")
            parts[part_id] = {"node": node, "motion": motion}
            if node in joints:
                parts[part_id]["pivot"] = joints[node]
'''),
    ('                "player colour). Units are at game size and skinned to at most two bones a vertex.",',
     '                "player colour). Units are at game size and skinned to at most two bones a vertex. A structure\'s "\n'
     '                "height and size (width along X, depth along Z) are measured from the model, in tiles. A part\'s "\n'
     '                "pivot is its joint in the model\'s space; the optimiser moves the part\'s node to the part\'s middle, "\n'
     '                "so turn the part about the pivot, not about the node.",'),
    ('        "version": 2,', '        "version": 3,'),
]
for a, b in pairs:
    if a not in s:
        raise SystemExit(f"anchor not found: {a[:70]}")
    s = s.replace(a, b, 1)
open(p, "w", encoding="utf-8", newline="\n").write(s)
print("manifest script updated")
