"""Print the median colour of boxes in an image, for matching a render to the style reference by numbers.

    python sample_colors.py image.png name=x0,y0,x1,y1 [name=...]      (box corners as fractions of width and height)

Prints sRGB 0-255, the hex code and the linear value of each box. Optional --crops <dir> saves each box as a PNG so
the sampled area can be checked by eye.
"""
import os
import sys

from PIL import Image


def to_linear(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def main(argv):
    crops = None
    if "--crops" in argv:
        i = argv.index("--crops")
        crops = argv[i + 1]
        del argv[i:i + 2]
        os.makedirs(crops, exist_ok=True)
    im = Image.open(argv[0]).convert("RGB")
    w, h = im.size
    print(f"{os.path.basename(argv[0])} {w}x{h}")
    for spec in argv[1:]:
        name, box = spec.split("=")
        x0, y0, x1, y1 = (float(v) for v in box.split(","))
        crop = im.crop((int(x0 * w), int(y0 * h), max(int(x0 * w) + 1, int(x1 * w)), max(int(y0 * h) + 1, int(y1 * h))))
        px = sorted(crop.getdata(), key=lambda p: 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2])
        n = len(px)

        def band(a, b):
            part = px[int(n * a):max(int(n * a) + 1, int(n * b))]
            return tuple(sum(p[k] for p in part) / len(part) for k in range(3))

        mid, lo, hi = band(0.35, 0.65), band(0.05, 0.20), band(0.80, 0.95)
        lin = tuple(to_linear(c) for c in mid)
        print(f"  {name:12s} mid #{int(mid[0]):02x}{int(mid[1]):02x}{int(mid[2]):02x} ({mid[0]:.0f},{mid[1]:.0f},{mid[2]:.0f})"
              f"  dark ({lo[0]:.0f},{lo[1]:.0f},{lo[2]:.0f})  light ({hi[0]:.0f},{hi[1]:.0f},{hi[2]:.0f})"
              f"  linear ({lin[0]:.3f},{lin[1]:.3f},{lin[2]:.3f})")
        if crops:
            crop.save(os.path.join(crops, f"{name}.png"))


if __name__ == "__main__":
    main(sys.argv[1:])
