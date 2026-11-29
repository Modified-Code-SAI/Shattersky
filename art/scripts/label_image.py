"""Add a caption bar to the top of an image. Usage: python label_image.py in.png out.png "Caption text"
Needs Pillow (use the ComfyUI venv python)."""
import sys

from PIL import Image, ImageDraw, ImageFont


def main():
    src, out, caption = sys.argv[1], sys.argv[2], sys.argv[3]
    im = Image.open(src).convert("RGB")
    bar = max(56, im.height // 11)
    try:
        font = ImageFont.truetype("segoeuib.ttf", int(bar * 0.56))
    except OSError:
        font = ImageFont.load_default()
    sheet = Image.new("RGB", (im.width, im.height + bar), (27, 30, 46))
    sheet.paste(im, (0, bar))
    ImageDraw.Draw(sheet).text((int(bar * 0.4), int(bar * 0.16)), caption, fill=(255, 255, 255), font=font)
    sheet.save(out)
    print("LABELLED", out, sheet.size)


if __name__ == "__main__":
    main()
