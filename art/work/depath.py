"""One-off: replace hard-coded machine paths in the art scripts with environment variables."""
import os

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def sub(name, pairs):
    path = os.path.join(D, name)
    s = open(path, encoding="utf-8").read()
    for a, b in pairs:
        if a not in s:
            raise SystemExit(f"{name}: not found: {a[:70]!r}")
        s = s.replace(a, b)
    open(path, "w", encoding="utf-8", newline="\n").write(s)


sub("unit_animate.py", [
    (r"like C:\\GameDev\\tools\\animate_character.py:", "like the pipeline's animate_character.py:"),
])
sub("unit_rig.py", [
    (r"Builds on C:\\GameDev\\tools\\rig_from_joints.py (", "Builds on the art PC's pipeline tool rig_from_joints.py ("),
    ('sys.path.insert(0, r"C:\\GameDev\\tools")'.replace("\\\\", "\\"),
     '# SKY_PIPELINE_TOOLS: folder holding the pipeline tools rig_from_joints.py and blender_common.py\n'
     'sys.path.insert(0, os.environ.get("SKY_PIPELINE_TOOLS", ""))'),
])
sub("gen_characters.ps1", [
    ("$art = 'C:\\GameDev\\projects\\shattersky\\art'\n$hp = 'C:\\GameDev\\apps\\hunyuan3d\\.venv\\Scripts\\python.exe'",
     "# Needs three environment variables: SKY_ART_DIR (art work folder), SKY_PIPELINE_TOOLS (pipeline tools\n"
     "# folder) and SKY_HUNYUAN3D_DIR (the Hunyuan3D-2 install with its .venv).\n"
     "foreach ($v in 'SKY_ART_DIR', 'SKY_PIPELINE_TOOLS', 'SKY_HUNYUAN3D_DIR') {\n"
     "    if (-not (Test-Path \"env:$v\")) { throw \"Set the $v environment variable first.\" }\n"
     "}\n"
     "$art = $env:SKY_ART_DIR\n$tools = $env:SKY_PIPELINE_TOOLS\n$hy = $env:SKY_HUNYUAN3D_DIR\n"
     "$hp = Join-Path $hy '.venv\\Scripts\\python.exe'"),
    ("& 'C:\\GameDev\\tools\\gpu-stop.ps1'", "& (Join-Path $tools 'gpu-stop.ps1')"),
    ("Push-Location 'C:\\GameDev\\apps\\hunyuan3d'", "Push-Location $hy"),
    ("& $hp C:\\GameDev\\tools\\hy3d_generate.py --front", "& $hp (Join-Path $tools 'hy3d_generate.py') --front"),
])
sub("gen_concepts.ps1", [
    ("# Shattersky character concept images (SDXL through C:\\GameDev\\tools\\gen-image.ps1).",
     "# Shattersky character concept images (SDXL through the pipeline's gen-image.ps1).\n"
     "# Needs two environment variables: SKY_ART_DIR (art work folder) and SKY_PIPELINE_TOOLS (pipeline tools folder)."),
    ("    [string]$OutDir = 'C:\\GameDev\\projects\\shattersky\\art\\concepts'", "    [string]$OutDir = ''"),
    ("$gen = 'C:\\GameDev\\tools\\gen-image.ps1'",
     "foreach ($v in 'SKY_ART_DIR', 'SKY_PIPELINE_TOOLS') {\n"
     "    if (-not (Test-Path \"env:$v\")) { throw \"Set the $v environment variable first.\" }\n"
     "}\n"
     "if (-not $OutDir) { $OutDir = Join-Path $env:SKY_ART_DIR 'concepts' }\n"
     "$gen = Join-Path $env:SKY_PIPELINE_TOOLS 'gen-image.ps1'"),
    ("& 'C:\\GameDev\\tools\\gpu-stop.ps1'", "& (Join-Path $env:SKY_PIPELINE_TOOLS 'gpu-stop.ps1')"),
])
sub("make_web.sh", [
    ('ART="C:/GameDev/projects/shattersky/art"', 'ART="${SKY_ART_DIR:?Set SKY_ART_DIR to the art work folder}"'),
    ("# Usage (Git Bash):  bash make_web.sh",
     "# Usage (Git Bash):  SKY_ART_DIR=<art work folder> bash make_web.sh   (optional: SKY_WEB_OUT=<models folder>)"),
    ('OUT="$ART/models/web"', 'OUT="${SKY_WEB_OUT:-$ART/models/web}"'),
    ('mkdir -p "$OUT/buildings" "$OUT/terrain" "$OUT/units" "$TMP"', 'mkdir -p "$OUT/structures" "$OUT/terrain" "$OUT/units" "$TMP"'),
    ('    lod "$f" "$OUT/$kind/$n.glb" 1 0\n', '    dest=$kind\n    [ "$kind" = "buildings" ] && dest=structures   # the game calls them structures\n    lod "$f" "$OUT/$dest/$n.glb" 1 0\n'),
    ('      *) lod "$f" "$OUT/$kind/${n}_lod1.glb" 0.5 0.004\n         lod "$f" "$OUT/$kind/${n}_lod2.glb" 0.2 0.02 ;;',
     '      *) lod "$f" "$OUT/$dest/${n}_lod1.glb" 0.5 0.004\n         lod "$f" "$OUT/$dest/${n}_lod2.glb" 0.2 0.02 ;;'),
    ('    echo "WEB $kind/$n $(stat -c %s "$OUT/$kind/$n.glb") bytes"', '    echo "WEB $dest/$n $(stat -c %s "$OUT/$dest/$n.glb") bytes"'),
])
print("depath ok")
