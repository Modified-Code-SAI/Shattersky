"""Count triangles, draw calls and bytes of the web models, and of one reference corner built from them.

    python model_stats.py <models folder with structures/, terrain/, units/> [--lod 0|1|2]

A draw call here is one mesh primitive (one material on one node), which is what a renderer pays if it draws each
model as exported, without merging. Drawing all copies of a model together (instancing) pays it once per model.
The corner is the milestone 1 scene: six structures, the wall ring, the island and its trees, bushes, mounds and
rocks, and a raiding party. No dependencies.
"""
import json
import os
import struct
import sys

# what the reference corner holds: (folder, model, how many)
CORNER = [
    ("structures", "starheart", 1), ("structures", "war_hall", 1), ("structures", "stone_vault", 1), ("structures", "quarry", 1),
    ("structures", "bolt_turret", 2), ("structures", "watchspire", 1),
    ("structures", "wall_post", 76), ("structures", "wall_arm", 152), ("structures", "wall_gate", 2),
    ("terrain", "island_highmeadow", 1), ("terrain", "tree_0", 11), ("terrain", "tree_1", 11), ("terrain", "tree_2", 11), ("terrain", "tree_3", 10),
    ("terrain", "bush_0", 12), ("terrain", "bush_1", 12), ("terrain", "bush_2", 12),
    ("terrain", "mound_0", 57), ("terrain", "mound_1", 57), ("terrain", "mound_2", 56),
    ("terrain", "rock_0", 8), ("terrain", "rock_1", 8), ("terrain", "rock_2", 8), ("terrain", "rock_3", 8),
    ("terrain", "waterfall_east", 3),
    ("units", "kindling", 24), ("units", "glintshot", 12), ("units", "cragback", 4), ("units", "orrin", 1),
]


def read_gltf(path):
    with open(path, "rb") as fh:
        magic, _version, _length = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF":
            raise ValueError(f"not a GLB file: {path}")
        chunk_len, _chunk_type = struct.unpack("<I4s", fh.read(8))
        return json.loads(fh.read(chunk_len))


def stats(path):
    doc = read_gltf(path)
    tris = 0
    calls = 0
    mesh_use = {}
    for node in doc.get("nodes", []):
        if "mesh" in node:
            mesh_use[node["mesh"]] = mesh_use.get(node["mesh"], 0) + 1
    for mi, mesh in enumerate(doc.get("meshes", [])):
        use = mesh_use.get(mi, 0)
        for prim in mesh.get("primitives", []):
            acc = doc["accessors"][prim["indices"]] if "indices" in prim else doc["accessors"][prim["attributes"]["POSITION"]]
            tris += use * acc["count"] // 3
            calls += use
    return tris, calls, os.path.getsize(path), len(doc.get("images", []))


def main(argv):
    root = argv[0]
    lod = int(argv[argv.index("--lod") + 1]) if "--lod" in argv else 0
    suffix = "" if lod == 0 else f"_lod{lod}"
    total_bytes = 0
    files = 0
    images = 0
    table = {}
    for kind in ("structures", "terrain", "units"):
        folder = os.path.join(root, kind)
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            if not name.endswith(".glb"):
                continue
            t, c, b, im = stats(os.path.join(folder, name))
            table[(kind, name[:-4])] = (t, c, b)
            total_bytes += b
            files += 1
            images += im
    print(f"{files} files, {total_bytes / 1048576:.2f} MB, {images} textures")
    for (kind, stem), (t, c, b) in sorted(table.items()):
        if "_lod" not in stem:
            l1 = table.get((kind, stem + "_lod1"))
            l2 = table.get((kind, stem + "_lod2"))
            extra = f"  lod1 {l1[0]}  lod2 {l2[0]}" if l1 and l2 else ""
            print(f"  {kind}/{stem}: {t} triangles, {c} draw calls, {b / 1024:.0f} KB{extra}")
    tris = calls = instanced = 0
    for kind, stem, count in CORNER:
        row = table.get((kind, stem + suffix)) or table.get((kind, stem))
        if row is None:
            print(f"  (corner: {kind}/{stem} is missing)")
            continue
        tris += row[0] * count
        calls += row[1] * count
        instanced += row[1]
    print(f"REFERENCE CORNER at level of detail {lod}: {tris} triangles, {calls} draw calls if every model is drawn on its own, "
          f"{instanced} if copies of a model are drawn together (instanced)")


if __name__ == "__main__":
    main(sys.argv[1:])
