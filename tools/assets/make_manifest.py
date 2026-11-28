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
              "aetherWell": "aether_well", "aetherCistern": "aether_cistern", "shardReliquary": "shard_reliquary",
              "invocationForge": "invocation_forge", "paragonSanctum": "paragon_sanctum", "garrisonHall": "garrison_hall",
              "musterField": "muster_field", "skyDock": "sky_dock", "researchSpire": "research_spire",
              "wispLodge": "wisp_lodge", "snapmine": "snapmine", "launchPlate": "launch_plate",
              "skyburstMine": "skyburst_mine", "greatCharge": "great_charge", "whirlwindSnare": "whirlwind_snare",
              "phantomCage": "phantom_cage", "cometcaster": "cometcaster", "stormpiercer": "stormpiercer",
              "prismTower": "prism_tower", "ambushCoil": "ambush_coil", "galeHorn": "gale_horn",
              "aetherRepeater": "aether_repeater", "repulsorPylon": "repulsor_pylon", "sunlance": "sunlance",
              "shardScatterer": "shard_scatterer", "starOrrery": "star_orrery"}
WALL_PIECES = {"post": "wall_post", "arm": "wall_arm", "straight": "wall_straight", "gate": "wall_gate"}
UNITS = {"kindling": "kindling", "glintshot": "glintshot", "cragback": "cragback",
         "magpie": "magpie", "flarecaster": "flarecaster", "vaulter": "vaulter", "phasewalker": "phasewalker",
         "colossus": "colossus", "tuskram": "tuskram", "siegeTortoise": "siegetortoise",
         "thunderManta": "thundermanta", "mendwing": "mendwing", "skywhale": "skywhale"}
PARAGONS = {"orrinVale": "orrin"}
# data id of the part -> (node name, how the game moves it)
PARTS = {
    "boltTurret": {"head": ("bolt_turret.head", "yaw")},
    "watchspire": {"head": ("watchspire.head", "yaw")},
    "cometcaster": {"head": ("cometcaster.head", "yaw")},
    "stormpiercer": {"head": ("stormpiercer.head", "yaw")},
    "prismTower": {"head": ("prism_tower.head", "yaw")},
    "starheart": {"crystal": ("starheart.crystal", "bob"), "rings": ("starheart.rings", "spin")},
    "quarry": {"float": ("quarry.float", "bob")},
    "stoneVault": {"fill1": ("stone_vault.fill_1", "show"), "fill2": ("stone_vault.fill_2", "show"),
                   "fill3": ("stone_vault.fill_3", "show")},
    "aetherWell": {"float": ("aether_well.float", "bob")},
    "aetherCistern": {"fill1": ("aether_cistern.fill_1", "show"), "fill2": ("aether_cistern.fill_2", "show"),
                      "fill3": ("aether_cistern.fill_3", "show")},
    "shardReliquary": {"crystal": ("shard_reliquary.crystal", "bob"), "fill1": ("shard_reliquary.fill_1", "show"),
                       "fill2": ("shard_reliquary.fill_2", "show"), "fill3": ("shard_reliquary.fill_3", "show")},
    "invocationForge": {"float": ("invocation_forge.float", "bob")},
    "researchSpire": {"rings": ("research_spire.rings", "spin"), "crystal": ("research_spire.crystal", "bob")},
    "wispLodge": {"float": ("wisp_lodge.float", "bob")},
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
# clip id used by the game -> clip name in the file
# The renderer looks for idle, walk, attack, stunned, airborne, die and land; a missing clip falls back to idle.
CLIPS = {"idle": "idle", "walk": "walk", "attack": "attack", "die": "die", "land": "land", "stunned": "stunned",
         "airborne": "airborne", "falling": "falling",
         # special moves: the Vaulter's leap, the Phasewalker's arrival out of a blink, the Tuskram's charging run
         "leap": "leap", "blink": "blink", "charge": "charge",
         # a unit has one speed in the game, and "run" is the cycle timed to it; the Tuskram's is its "charge"
         "run": "run",
         "boulderHurl": "boulder_hurl", "groundSlam": "ground_slam", "titanform": "titanform"}
LOOPS = {"idle", "walk", "stunned", "airborne", "falling", "charge", "run"}
# fraction of the clip at which the blow lands or the power takes effect
HIT = {
    ("kindling", "attack"): 0.52, ("glintshot", "attack"): 0.50, ("cragback", "attack"): 0.56, ("orrin", "attack"): 0.50,
    ("magpie", "attack"): 0.46, ("flarecaster", "attack"): 0.58, ("vaulter", "attack"): 0.50, ("phasewalker", "attack"): 0.46,
    ("colossus", "attack"): 0.56, ("tuskram", "attack"): 0.50, ("siegetortoise", "attack"): 0.50,
    ("thundermanta", "attack"): 0.52, ("mendwing", "attack"): 0.52, ("skywhale", "attack"): 0.52,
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
    # unit_animate.py writes two things about clips into the file: the ground one cycle of a walk or a charge
    # covers, in tiles (sky_stride_<clip>), and the moment a leap's feet touch down, in seconds (sky_land_<clip>)
    stride, landing = {}, {}
    for node in doc.get("nodes", []):
        for key, value in (node.get("extras") or {}).items():
            if key.startswith("sky_stride_"):
                stride[key[len("sky_stride_"):]] = value
            elif key.startswith("sky_land_"):
                landing[key[len("sky_land_"):]] = value
    clips = {}
    for clip_id, name in CLIPS.items():
        if name not in by_name:
            continue
        entry = {"clip": name, "loop": clip_id in LOOPS, "durationMs": round(by_name[name] * 1000)}
        if (stem, name) in HIT:
            entry["hitMs"] = round(by_name[name] * 1000 * HIT[(stem, name)])
        if name in stride:
            entry["strideTiles"] = round(stride[name], 2)
        if name in landing:
            entry["landMs"] = round(landing[name] * 1000)
        clips[clip_id] = entry
    return clips


def node_names(kind, stem):
    return {n.get("name", "") for n in read_gltf(os.path.join(MODELS, kind, stem + ".glb")).get("nodes", [])}


def pivots(kind, stem):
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


def _to_model_axes(v):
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
                # the optimiser stores positions as normalised integers; the node's transform scales them back
                unit = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}.get(acc["componentType"], 1.0) if acc.get("normalized") else 1.0
                amin, amax = [v / unit for v in acc["min"]], [v / unit for v in acc["max"]]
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
    # how far the model reaches past the centre on its worst side, along X and along Z
    reach = [round(max(-lo[0], hi[0]), 3), round(max(-lo[2], hi[2]), 3)]
    return round(hi[1], 2), [round(hi[0] - lo[0], 2), round(hi[2] - lo[2], 2)], reach


def footprint(kind, stem):
    for n in read_gltf(os.path.join(MODELS, kind, stem + ".glb")).get("nodes", []):
        fp = (n.get("extras") or {}).get("sky_footprint")
        if fp:
            return [int(fp[0]), int(fp[1])]
    return None


def main():
    problems = []
    manifest = {
        "version": 5,
        "note": "Written by tools/assets/make_manifest.py. One tile is one metre, the origin is the centre of the "
                "footprint on the ground and the front faces +Z. No model has a texture: colour is in COLOR_0, with "
                "the style B grade baked in. Material names say what the surface is: sky_stone, sky_timber, "
                "sky_roof, sky_foliage, sky_base, sky_team (grey, multiply by the player colour), sky_glow, "
                "sky_metal, sky_crystal, sky_water, sky_cloud, sky_unit, sky_unit_team (grey, multiply by the "
                "player colour). Units are at game size and skinned to at most two bones a vertex. Every clip "
                "starts at time 0. A walk, a run or a charge gives strideTiles, the ground one cycle covers, so the "
                "clip can be paced by the unit's speed; a leap gives landMs, the moment the feet touch. A structure's "
                "height and size (width along X, depth along Z) are measured from the model, in tiles. A part's "
                "pivot is its joint in the model's space; the optimiser moves the part's node to the part's middle, "
                "so turn the part about the pivot, not about the node. A show part with fromLevel is a look the "
                "building gains at that level; a show part without it is a store heap. A rise part is in its risen "
                "place in the file: draw it travel tiles lower while the structure hides. A drop part is in its "
                "raised place: move it down by travel to fire. A spin part may carry an axis (left out means up) "
                "and a speed in radians a second. A structure's points are places the game aims from, in the "
                "model's space.",
        "structures": {}, "units": {}, "paragons": {}, "terrain": {},
    }
    for data_id, stem in STRUCTURES.items():
        entry = {"lods": lods("structures", stem)}
        fp = footprint("structures", stem)
        if fp:
            entry["footprint"] = fp
        entry["height"], entry["size"], reach = bounds("structures", stem)
        # the simulation treats the footprint as the whole building, so no side may reach past it (4 cm of grace)
        if fp and (reach[0] > fp[0] / 2 + 0.04 or reach[1] > fp[1] / 2 + 0.04):
            problems.append(f"{stem}: reaches {reach} from its centre, outside its footprint {fp}")
        names = node_names("structures", stem)
        joints = pivots("structures", stem)
        extras = part_extras("structures", stem)
        aim = points("structures", stem)
        if aim:
            entry["points"] = aim
        parts = {}
        for part_id, (node, motion) in PARTS.get(data_id, {}).items():
            if node not in names:
                problems.append(f"{stem}: node {node} not found")
            parts[part_id] = {"node": node, "motion": motion}
            if node in joints:
                parts[part_id]["pivot"] = joints[node]
            parts[part_id].update(extras.get(node, {}))
            if motion in ("rise", "drop") and "travel" not in parts[part_id]:
                problems.append(f"{stem}: part {node} moves by {motion} but the file gives no travel")
        for step in (3, 5):   # looks by level: an add-on node the game shows once the building reaches that level
            node = f"{stem}.level_{step}"
            if node in names:
                parts[f"level{step}"] = {"node": node, "motion": "show", "fromLevel": step}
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
