import json, struct, sys
for path in sys.argv[1:]:
    with open(path, "rb") as fh:
        fh.read(12)
        n, _ = struct.unpack("<I4s", fh.read(8))
        doc = json.loads(fh.read(n))
    t = 0
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            acc = doc["accessors"][prim["indices"]] if "indices" in prim else doc["accessors"][prim["attributes"]["POSITION"]]
            t += acc["count"] // 3
    print(path.replace("\\", "/").split("/")[-1], t)
