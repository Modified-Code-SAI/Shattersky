import json, struct, sys
for path in sys.argv[1:]:
    with open(path, "rb") as fh:
        fh.read(12)
        n, _ = struct.unpack("<I4s", fh.read(8))
        doc = json.loads(fh.read(n))
    out = []
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            acc = doc["accessors"][prim["indices"]]
            mat = doc["materials"][prim["material"]]["name"] if "material" in prim else "-"
            out.append(f"{mat} {acc['count'] // 3} tris / {doc['accessors'][prim['attributes']['POSITION']]['count']} verts")
    print(path.replace("\\", "/").split("/")[-1], "|", "; ".join(out))
