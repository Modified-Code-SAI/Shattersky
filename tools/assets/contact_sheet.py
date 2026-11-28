"""Tile images into one contact sheet. Usage: python contact_sheet.py out.png cols cell_w img1 img2 ...
Labels each cell with the file name. Needs Pillow (use the ComfyUI venv python)."""
import os
import sys

from PIL import Image, ImageDraw


def main():
    out, cols, cell_w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    paths = sys.argv[4:]
    ims = []
    for p in paths:
        im = Image.open(p).convert("RGB")
        h = round(im.height * cell_w / im.width)
        ims.append((os.path.basename(p), im.resize((cell_w, h), Image.LANCZOS)))
    cell_h = max(im.height for _, im in ims)
    rows = (len(ims) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (30, 32, 44))
    d = ImageDraw.Draw(sheet)
    for i, (name, im) in enumerate(ims):
        x, y = (i % cols) * cell_w, (i // cols) * cell_h
        sheet.paste(im, (x, y))
        d.rectangle([x, y, x + 8 + 7 * len(name), y + 16], fill=(0, 0, 0))
        d.text((x + 4, y + 2), name, fill=(255, 255, 255))
    sheet.save(out)
    print("SHEET", out, sheet.size)


if __name__ == "__main__":
    main()
