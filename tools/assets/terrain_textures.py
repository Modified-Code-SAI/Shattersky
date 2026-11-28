"""Fetches the ground textures and turns them into the files the game loads.

The island's ground is drawn from a few tiling photo-scanned materials: grass,
soil, sand and rock. They come from Poly Haven and ambientCG, which publish
everything under CC0 (public domain), so they are free to ship in a released
game. Each one is listed in docs/licences.md.

For each material this writes three WebP files into
apps/client/public/textures/terrain/:

    <name>_colour.webp   the surface colour
    <name>_normal.webp   the small bumps (OpenGL convention, green is up)
    <name>_arh.webp      red: ambient occlusion, green: roughness, blue: height

Run it from the repository root with Python 3 and Pillow:

    python3 tools/assets/terrain_textures.py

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

SIZE = 1024
OUT = Path(__file__).resolve().parents[2] / "apps/client/public/textures/terrain"

# name in the game -> where it comes from
MATERIALS = {
    "grass": ("ambientcg", "Grass004"),
    "soil": ("polyhaven", "dirt"),
    "sand": ("polyhaven", "sand_01"),
    "rock": ("polyhaven", "rock_face_03"),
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


def from_polyhaven(asset: str) -> dict[str, Image.Image]:
    files = json.loads(fetch(f"https://api.polyhaven.com/files/{asset}"))

    def get(kind: str, mode: str) -> Image.Image:
        return open_image(fetch(files[kind]["1k"]["jpg"]["url"]), mode)

    arm = get("arm", "RGB")
    occlusion, roughness, _metal = arm.split()
    return {
        "colour": get("Diffuse", "RGB"),
        "normal": get("nor_gl", "RGB"),
        "occlusion": occlusion,
        "roughness": roughness,
        "height": get("Displacement", "L"),
    }


def from_ambientcg(asset: str) -> dict[str, Image.Image]:
    archive = zipfile.ZipFile(io.BytesIO(fetch(f"https://ambientcg.com/get?file={asset}_1K-JPG.zip")))

    def get(kind: str, mode: str) -> Image.Image | None:
        name = f"{asset}_1K-JPG_{kind}.jpg"
        if name not in archive.namelist():
            return None
        return open_image(archive.read(name), mode)

    white = Image.new("L", (SIZE, SIZE), 255)
    grey = Image.new("L", (SIZE, SIZE), 128)
    colour = get("Color", "RGB")
    normal = get("NormalGL", "RGB")
    if colour is None or normal is None:
        raise RuntimeError(f"{asset} is missing its colour or normal map")
    return {
        "colour": colour,
        "normal": normal,
        "occlusion": get("AmbientOcclusion", "L") or white,
        "roughness": get("Roughness", "L") or grey,
        "height": get("Displacement", "L") or grey,
    }


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (source, asset) in MATERIALS.items():
        maps = from_polyhaven(asset) if source == "polyhaven" else from_ambientcg(asset)
        maps["colour"].save(OUT / f"{name}_colour.webp", quality=86, method=6)
        maps["normal"].save(OUT / f"{name}_normal.webp", quality=92, method=6)
        packed = Image.merge("RGB", (maps["occlusion"], maps["roughness"], maps["height"]))
        packed.save(OUT / f"{name}_arh.webp", quality=88, method=6)
        sizes = [
            (OUT / f"{name}_{kind}.webp").stat().st_size // 1024
            for kind in ("colour", "normal", "arh")
        ]
        print(f"{name}: {source} {asset}, {sizes[0]} + {sizes[1]} + {sizes[2]} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
