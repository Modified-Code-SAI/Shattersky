"""Draw the Shattersky style sheet (palette, team colours, shading rule, silhouettes) with Pillow.

  python style_sheet.py <sky_kit.py> <silhouettes.png> <out.png>      (use the ComfyUI venv python)
"""
import re
import sys

from PIL import Image, ImageDraw, ImageFont


def font(size, bold=False):
    for name in (("segoeuib.ttf",) if bold else ()) + ("segoeui.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main():
    kit, sil, out = sys.argv[1:4]
    src = open(kit, encoding="utf-8").read()
    pal = dict(re.findall(r'"([a-z_]+)": "(#[0-9A-Fa-f]{6})"', src))
    teams = re.findall(r'"(poppy|cobalt|sunflower|orchid)": \("(#\w{6})", "(#\w{6})", "(#\w{6})"\)', src)
    groups = [
        ("Meadow and cliff", ["grass_hi", "grass", "grass_lo", "grass_shade", "path", "soil", "cliff_hi", "cliff", "cliff_lo", "cliff_deep", "cliff_abyss"]),
        ("Stone, plaster, timber", ["stone_hi", "stone", "stone_lo", "stone_cool", "stone_moss", "plaster", "plaster_lo", "timber_hi", "timber", "timber_lo", "timber_dk"]),
        ("Metal, cloth, foliage", ["bronze_hi", "bronze", "bronze_lo", "iron", "cloth", "rope", "leaf_hi", "leaf", "leaf_lo", "blossom", "bark"]),
        ("Resources and magic (the only saturated colours besides team colours)", ["skystone_hi", "skystone", "skystone_lo", "aether_core", "aether", "aether_dk", "shard_hi", "shard", "shard_pink", "orrin_amber", "danger"]),
        ("Sky and water", ["cloud_hi", "cloud", "cloud_lo", "water_hi", "water", "water_dk", "foam"]),
    ]
    W = 2400
    sw, sh, gap = 196, 96, 12
    top = 150
    H = top + len(groups) * (sh + 78) + 250 + 660
    im = Image.new("RGB", (W, H), "#F6F1E6")
    d = ImageDraw.Draw(im)
    d.text((48, 36), "Shattersky  ·  Highmeadow style sheet", fill="#2B2F45", font=font(54, True))
    d.text((50, 104), "Painterly storybook heroism: chunky shapes, flat painted colour, soft toon light, light used as magic.", fill="#5B5F75", font=font(26))
    y = top
    for title, names in groups:
        d.text((48, y), title, fill="#2B2F45", font=font(28, True))
        y += 42
        x = 48
        for n in names:
            if n not in pal:
                continue
            d.rounded_rectangle([x, y, x + sw, y + sh], radius=14, fill=pal[n])
            d.text((x + 4, y + sh + 4), f"{n}  {pal[n].upper()}", fill="#4A4E63", font=font(15))
            x += sw + gap
        y += sh + 36
    d.text((48, y), "Team colours: roofs, banners, shields, scarves. Main / dark trim / light trim. Always paired with the player's emblem.", fill="#2B2F45", font=font(28, True))
    y += 44
    x = 48
    for name, main_c, dark, light in teams:
        d.rounded_rectangle([x, y, x + 300, y + 110], radius=14, fill=main_c)
        d.rounded_rectangle([x + 310, y, x + 400, y + 110], radius=14, fill=dark)
        d.rounded_rectangle([x + 410, y, x + 500, y + 110], radius=14, fill=light)
        d.text((x + 4, y + 116), f"{name}  {main_c.upper()}", fill="#4A4E63", font=font(18))
        x += 560
    y += 170
    d.text((48, y), "Silhouettes at one scale (1 tile = 1 m): wall post, wall, gate, Bolt Turret, Watchspire, Quarry, Stone Vault, War Hall, Starheart, Kindling, Glintshot, Cragback, Orrin Vale", fill="#2B2F45", font=font(24, True))
    y += 40
    s = Image.open(sil).convert("RGB")
    s = s.resize((W - 96, round(s.height * (W - 96) / s.width)), Image.LANCZOS)
    im.paste(s, (48, y))
    im = im.crop((0, 0, W, min(H, y + s.height + 40)))
    im.save(out)
    print("STYLE_SHEET", out, im.size)


if __name__ == "__main__":
    main()
