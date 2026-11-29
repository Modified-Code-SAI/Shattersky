#!/usr/bin/env bash
# Style B game export: units, buildings, terrain, then web packing. Run from the art folder.
set -u
A="C:/GameDev/projects/shattersky/art"
B=/c/GameDev/apps/blender/blender.exe
cd /c/GameDev/projects/shattersky/art
for n in kindling glintshot cragback orrin; do
  "$B" -b --factory-startup -P scripts/unit_animate.py -- --name $n --in "$A/work/units/${n}_rigged.glb" --out "$A/work/anim/$n.glb" 2>&1 | grep -E "ERROR|Error|Traceback"
  "$B" -b --factory-startup -P scripts/unit_animate.py -- --name $n --in "$A/work/units/${n}_rigged.glb" --out "$A/work/anim_game/$n.glb" --scale 0.5 2>&1 | grep -E "WROTE|ERROR|Error|Traceback" | sed -e 's/.*anim_game/anim_game/'
done
"$B" -b --factory-startup -P scripts/build.py -- --assets all --style b --export "$A/models/_raw_b/buildings" 2>&1 | grep -E "BUILT|ERROR|Error|Traceback"
"$B" -b --factory-startup -P scripts/export_terrain.py -- --out "$A/models/_raw_b/terrain" --style b 2>&1 | grep -E "EXPORTED|ERROR|Error|Traceback"
SKY_ART_DIR="$A" SKY_RAW="$A/models/_raw_b" SKY_WEB_OUT="$A/models/web_b" SKY_UNIT_DIR="$A/work/anim_game" bash scripts/make_web.sh
