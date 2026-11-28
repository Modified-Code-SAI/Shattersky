"""Write apps/client/public/models/manifest.json from the GLB files in that folder.

  python tools/assets/make_manifest.py            (run from the repository root; no dependencies)

The manifest ties game data ids (lower camel case, from packages/data) to model files, levels of
detail, moving parts and animation clips. File, node and clip names keep the art pipeline's
snake_case. Clip lengths are read from the files; the moment a blow lands (hitMs) comes from the
tables below, which mirror the timing written in tools/assets/blender/unit_animate.py.
"""
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MODELS = os.path.join(ROOT, "apps", "client", "public", "models")

STRUCTURES = {"starheart": "starheart", "warHall": "war_hall", "stoneVault": "stone_vault", "quarry": "quarry",
              "watchspire": "watchspire", "boltTurret": "bolt_turret", "gate": "wall_gate",
              "aetherWell": "aether_well", "aetherCistern": "aether_cistern", "shardReliquary": "shard_reliquary"}
WALL_PIECES = {"post": "wall_post", "arm": "wall_arm", "straight": "wall_straight", "gate": "wall_gate"}
UNITS = {"kindling": "kindling", "glintshot": "glintshot", "cragback": "cragback"}
PARAGONS = {"orrinVale": "orrin"}
# data id of the part -> (node name, how the game moves it)
PARTS = {
    "boltTurret": {"head": ("bolt_turret.head", "yaw")},
    "watchspire": {"head": ("watchspire.head", "yaw")},
    "starheart": {"crystal": ("starheart.crystal", "bob"), "rings": ("starheart.rings", "spin")},
    "quarry": {"float": ("quarry.float", "bob")},
    "stoneVault": {"fill1": ("stone_vault.fill_1", "show"), "fill2": ("stone_vault.fill_2", "show"),
                   "fill3": ("stone_vault.fill_3", "show")},
    "aetherWell": {"float": ("aether_well.float", "bob")},
    "aetherCistern": {"fill1": ("aether_cistern.fill_1", "show"), "fill2": ("aether_cistern.fill_2", "show"),
                      "fill3": ("aether_cistern.fill_3", "show")},
    "shardReliquary": {"crystal": ("shard_reliquary.crystal", "bob"), "fill1": ("shard_reliquary.fill_1", "show"),
                       "fill2": ("shard_reliquary.fill_2", "show"), "fill3": ("shard_reliquary.fill_3", "show")},
}
# clip id used by the game -> clip name in the file
# The renderer looks for idle, walk, attack, stunned, airborne, die and land; a missing clip falls back to idle.
CLIPS = {"idle": "idle", "walk": "walk", "attack": "attack", "die": "die", "land": "land", "stunned": "stunned",
         "airborne": "airborne", "falling": "falling",
         "boulderHurl": "boulder_hurl", "groundSlam": "ground_slam", "titanform": "titanform"}
LOOPS = {"idle", "walk", "stunned", "airborne", "falling"}
# fraction of the clip at which the blow lands or the power takes effect
HIT = {
    ("kindling", "attack"): 0.52, ("glintshot", "attack"): 0.50, ("cragback", "attack"): 0.56, ("orrin", "attack"): 0.50,
    ("orrin", "boulder_hurl"): 0.76, ("orrin", "ground_slam"): 0.54, ("orrin", "titanform"): 0.56,
}


def read_gltf(path):
    with open(path, "rb") as fh:
        magic, _version, _length = struct.unpack("<4sII", fh.read(12))
        if magic != b"glTF":
            raise ValueError(f"not a GLB file: {path}")
        chunk_len, chunk_type = struct.unpack("<I4s", fh.read(8))
        if chunk_type != b"JSON":
            raise ValueError(f"first chunk is not JSON: {path}")
        return json.loads(fh.read(chunk_len))


def lods(kind, stem):
    out = []
    for suffix in ("", "_lod1", "_lod2"):
        rel = f"{kind}/{stem}{suffix}.glb"
        if os.path.isfile(os.path.join(MODELS, rel)):
            out.append(rel)
    if not out:
        raise SystemExit(f"missing model: {kind}/{stem}.glb")
    return out


def clip_info(kind, stem):
    doc = read_gltf(os.path.join(MODELS, kind, stem + ".glb"))
    by_name = {}
    for anim in doc.get("animations", []):
        length = 0.0
        for sampler in anim["samplers"]:
            acc = doc["accessors"][sampler["input"]]
            length = max(length, float(acc.get("max", [0.0])[0]))
        by_name[anim.get("name", "")] = length
    clips = {}
    for clip_id, name in CLIPS.items():
        if name not in by_name:
            continue
        entry = {"clip": name, "loop": clip_id in LOOPS, "durationMs": round(by_name[name] * 1000)}
        if (stem, name) in HIT:
            entry["hitMs"] = round(by_name[name] * 1000 * HIT[(stem, name)])
        clips[clip_id] = entry
    return clips


def node_names(kind, stem):
    return {n.get("name", "") for n in read_gltf(os.path.join(MODELS, kind, stem + ".glb")).get("nodes", [])}


def footprint(kind, stem):
    for n in read_gltf(os.path.join(MODELS, kind, stem + ".glb")).get("nodes", []):
        fp = (n.get("extras") or {}).get("sky_footprint")
        if fp:
            return [int(fp[0]), int(fp[1])]
    return None


def main():
    problems = []
    manifest = {
        "version": 2,
        "note": "Written by tools/assets/make_manifest.py. One tile is one metre, the origin is the centre of the "
                "footprint on the ground and the front faces +Z. No model has a texture: colour is in COLOR_0, with "
                "the style B grade baked in. Material names say what the surface is: sky_stone, sky_timber, "
                "sky_roof, sky_foliage, sky_base, sky_team (grey, multiply by the player colour), sky_glow, "
                "sky_metal, sky_crystal, sky_water, sky_cloud, sky_unit, sky_unit_team (grey, multiply by the "
                "player colour). Units are at game size and skinned to at most two bones a vertex.",
        "structures": {}, "units": {}, "paragons": {}, "terrain": {},
    }
    for data_id, stem in STRUCTURES.items():
        entry = {"lods": lods("structures", stem)}
        fp = footprint("structures", stem)
        if fp:
            entry["footprint"] = fp
        names = node_names("structures", stem)
        parts = {}
        for part_id, (node, motion) in PARTS.get(data_id, {}).items():
            if node not in names:
                problems.append(f"{stem}: node {node} not found")
            parts[part_id] = {"node": node, "motion": motion}
        if parts:
            entry["parts"] = parts
        manifest["structures"][data_id] = entry
    manifest["structures"]["wall"] = {
        "footprint": [1, 1],
        "pieces": {piece: {"lods": lods("structures", stem)} for piece, stem in WALL_PIECES.items()},
        "note": "post: tile centre. arm: one per neighbouring wall tile, built pointing +X. straight: a tile with "
                "exactly two opposite neighbours, built along X. gate: wall along X, units pass along Z.",
    }
    for group, table in (("units", UNITS), ("paragons", PARAGONS)):
        for data_id, stem in table.items():
            files = lods("units", stem)
            if files:
                manifest[group][data_id] = {"lods": files, "clips": clip_info("units", stem)}
    stems = sorted({f[:-4] for f in os.listdir(os.path.join(MODELS, "terrain"))
                    if f.endswith(".glb") and "_lod" not in f})
    for stem in stems:
        manifest["terrain"][stem] = {"lods": lods("terrain", stem)}
    total = 0
    count = 0
    for folder, _dirs, files in os.walk(MODELS):
        for f in files:
            if f.endswith(".glb"):
                total += os.path.getsize(os.path.join(folder, f))
                count += 1
    manifest["files"] = count
    manifest["bytes"] = total
    with open(os.path.join(MODELS, "manifest.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")
    print(f"manifest.json: {count} files, {total} bytes ({total / 1048576:.2f} MB)")
    for p in problems:
        print("PROBLEM", p)
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
