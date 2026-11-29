"""Shrink the Poly Haven texture sets for the game and write textures.json.

  python pack_textures.py <art/textures folder> <out folder> [size]      needs Pillow (ComfyUI venv python)

For each set listed in <textures>/textures.json it writes color.jpg, rough.jpg and normal.jpg at <size>
(default 1024) and records the repeat size in tiles, the average colour (linear) and the source.
"""
import json
import os
import sys

from PIL import Image

# set name -> (material names that use it, repeat size in tiles)
USE = {
    "stone": (["sky_stone"], 1.8), "timber": (["sky_timber"], 1.3), "roof": (["sky_roof", "sky_team"], 1.1),
    "grass": (["sky_foliage"], 2.4), "rock": ([], 3.0),
}


def to_linear(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def main():
    src, out = sys.argv[1], sys.argv[2]
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
    info = json.load(open(os.path.join(src, "textures.json"), encoding="utf-8"))
    result = {"note": "Tileable texture sets, projected triplanar in object space. Colour is multiplied onto the "
                      "model's vertex colour after dividing by averageColour. Source: Poly Haven, CC0.", "sets": {}}
    total = 0
    for name, entry in info.items():
        folder = os.path.join(out, name)
        os.makedirs(folder, exist_ok=True)
        maps = {}
        for key in ("color", "rough", "normal"):
            path = next((os.path.join(src, name, key + e) for e in (".jpg", ".png") if os.path.isfile(os.path.join(src, name, key + e))), None)
            if path is None:
                continue
            im = Image.open(path).convert("RGB").resize((size, size), Image.LANCZOS)
            dest = os.path.join(folder, key + ".jpg")
            im.save(dest, quality=88)
            total += os.path.getsize(dest)
            maps[key] = f"{name}/{key}.jpg"
            if key == "color":
                small = im.resize((32, 32), Image.BOX)
                px = list(small.getdata())
                avg = [round(sum(to_linear(p[i]) for p in px) / len(px), 4) for i in range(3)]
        materials, repeat = USE.get(name, ([], 2.0))
        result["sets"][name] = {"maps": maps, "repeatTiles": repeat, "averageColour": avg, "materials": materials,
                                "source": entry["source"], "licence": "CC0"}
    json.dump(result, open(os.path.join(out, "textures.json"), "w", encoding="utf-8"), indent=2)
    print(f"PACKED {len(result['sets'])} sets, {total / 1048576:.1f} MB -> {out}")


if __name__ == "__main__":
    main()
