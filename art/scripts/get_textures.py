"""Download CC0 PBR texture sets from Poly Haven (https://polyhaven.com, licence CC0) for style B.

  python get_textures.py <out_dir> [--list keyword ...]     plain Python 3, no dependencies

With --list it only prints matching asset ids (to choose from). Without it, it downloads the sets
named in WANT at 2K: colour (jpg), roughness (jpg), displacement (jpg, used as a height map) and the
OpenGL normal map (jpg). One folder per role, plus textures.json describing what was fetched.
"""
import json
import os
import sys
import urllib.request

API = "https://api.polyhaven.com"
UA = {"User-Agent": "shattersky-art-pipeline/1.0"}

# role -> Poly Haven asset id. Chosen for style B (stylised realism). Change an id and re-run to swap a surface.
WANT = {
    "stone": "", "plaster": "", "timber": "", "roof": "", "grass": "", "rock": "", "bark": "", "path": "",
}
MAPS = {"Diffuse": "color", "Rough": "rough", "Displacement": "height", "nor_gl": "normal"}


def get_json(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    if "--list" in sys.argv:
        words = [w.lower() for w in sys.argv[sys.argv.index("--list") + 1:]]
        assets = get_json(API + "/assets?t=textures")
        for word in words:
            hits = [(a["download_count"], k) for k, a in assets.items()
                    if word in k.lower() or any(word in c.lower() for c in a.get("categories", []) + a.get("tags", []))]
            hits.sort(reverse=True)
            print(word.upper(), ":", ", ".join(k for _, k in hits[:14]))
        return
    cfg_path = os.path.join(out, "want.json")
    want = dict(WANT)
    if os.path.isfile(cfg_path):
        want.update(json.load(open(cfg_path, encoding="utf-8")))
    report = {}
    total = 0
    for role, asset in want.items():
        if not asset:
            continue
        files = get_json(f"{API}/files/{asset}")
        folder = os.path.join(out, role)
        os.makedirs(folder, exist_ok=True)
        got = {}
        for key, name in MAPS.items():
            entry = files.get(key, {}).get("2k", {})
            fmt = entry.get("jpg") or entry.get("png")
            if not fmt:
                continue
            ext = ".jpg" if "jpg" in entry else ".png"
            dest = os.path.join(folder, name + ext)
            if not os.path.isfile(dest):
                with urllib.request.urlopen(urllib.request.Request(fmt["url"], headers=UA), timeout=180) as r, open(dest, "wb") as fh:
                    fh.write(r.read())
            got[name] = os.path.basename(dest)
            total += os.path.getsize(dest)
        report[role] = {"asset": asset, "source": f"https://polyhaven.com/a/{asset}", "licence": "CC0", "maps": got}
        print("GOT", role, asset, sorted(got))
    json.dump(report, open(os.path.join(out, "textures.json"), "w", encoding="utf-8"), indent=2)
    print(f"TOTAL {total / 1048576:.1f} MB in {out}")


if __name__ == "__main__":
    main()
