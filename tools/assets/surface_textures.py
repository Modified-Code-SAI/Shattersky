"""Fetches the tiling surface textures and turns them into the files the game loads.

The game's surfaces are painted colours, chosen by hand. A photo scan of each
kind of surface only adds a faint, blurred grain on top, so that paint does
not look like plastic. The scans come from Poly Haven and ambientCG, which
publish everything under CC0 (public domain), so they are free to ship in a
released game. Each one is listed in docs/licences.md.

There are two groups, each in its own folder under
apps/client/public/textures/:

    terrain/    grass and rock, for the island
    surfaces/   stone, masonry, timber, roof tiles, plaster and metal, for
                buildings and props

For each material this writes one small WebP file, <name>_colour.webp, and
one list per group, <group>.json, giving each material's name, how many tiles
one repeat covers, and its average colour. The shader divides by the average,
so only the scan's light and dark is used and the painted colour decides the
rest. The scans' bump and roughness maps are not used: the look is soft.

Run it from the repository root with Python 3 and Pillow:

    python3 tools/assets/surface_textures.py            every group
    python3 tools/assets/surface_textures.py surfaces   one group

It needs the internet. The results are committed, so the game's build does
not run this.
"""

from __future__ import annotations

import io
import json
import sys
import urllib.request
import zipfile
from pathlib import Path

from PIL import Image

# The game blurs the scans, so they need not be large.
SIZE = 512
OUT = Path(__file__).resolve().parents[2] / "apps/client/public/textures"

# group -> name in the game -> (source, asset, tiles covered by one repeat)
# The order within a group is the order of the layers the game stacks them in.
GROUPS = {
    "terrain": {
        "grass": ("ambientcg", "Grass004", 3.1),
        "rock": ("polyhaven", "rock_face_03", 6.4),
    },
    "surfaces": {
        "stone": ("polyhaven", "sandstone_cracks", 1.8),
        "masonry": ("polyhaven", "castle_wall_slates", 1.7),
        "timber": ("polyhaven", "weathered_brown_planks", 1.3),
        "roof": ("polyhaven", "clay_roof_tiles_02", 1.1),
        "plaster": ("polyhaven", "white_rough_plaster", 1.6),
        "metal": ("polyhaven", "rusty_metal_02", 0.9),
    },
}


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "shattersky-asset-tools"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def open_image(data: bytes, mode: str) -> Image.Image:
    image = Image.open(io.BytesIO(data)).convert(mode)
    if image.size != (SIZE, SIZE):
        image = image.resize((SIZE, SIZE), Image.LANCZOS)
    return image


def from_polyhaven(asset: str) -> Image.Image:
    files = json.loads(fetch(f"https://api.polyhaven.com/files/{asset}"))
    return open_image(fetch(files["Diffuse"]["1k"]["jpg"]["url"]), "RGB")


def from_ambientcg(asset: str) -> Image.Image:
    archive = zipfile.ZipFile(io.BytesIO(fetch(f"https://ambientcg.com/get?file={asset}_1K-JPG.zip")))
    return open_image(archive.read(f"{asset}_1K-JPG_Color.jpg"), "RGB")


def average_linear(image: Image.Image) -> list[float]:
    """The average colour in linear light, each part from 0 to 1."""
    data = image.resize((64, 64), Image.BOX).tobytes()
    total = [0.0, 0.0, 0.0]
    for i, value in enumerate(data):
        c = value / 255
        total[i % 3] += c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return [round(part / (len(data) / 3), 4) for part in total]


def build(group: str) -> None:
    out = OUT / group
    out.mkdir(parents=True, exist_ok=True)
    listing = []
    for name, (source, asset, repeat) in GROUPS[group].items():
        colour = from_polyhaven(asset) if source == "polyhaven" else from_ambientcg(asset)
        target = out / f"{name}_colour.webp"
        colour.save(target, quality=84, method=6)
        listing.append({"name": name, "repeat": repeat, "average": average_linear(colour)})
        print(f"{group}/{name}: {source} {asset}, {target.stat().st_size // 1024} KB")
    (out / f"{group}.json").write_text(json.dumps({"materials": listing}, indent=2) + "\n")


def main() -> int:
    wanted = sys.argv[1:] or list(GROUPS)
    for group in wanted:
        if group not in GROUPS:
            print(f"There is no group called {group}. Choose from: {', '.join(GROUPS)}")
            return 1
        build(group)
    return 0


if __name__ == "__main__":
    sys.exit(main())
