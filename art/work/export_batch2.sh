#!/usr/bin/env bash
# Batch 2: units re-exported with welded bodies, then every structure and unit repacked for the web.
set -u
A="C:/GameDev/projects/shattersky/art"
B=/c/GameDev/apps/blender/blender.exe
cd /c/GameDev/projects/shattersky/art
for n in kindling glintshot cragback orrin; do
  "$B" -b --factory-startup -P scripts/unit_animate.py -- --name $n --in "$A/work/units/${n}_rigged.glb" --out "$A/work/anim/$n.glb" 2>&1 | grep -E "ERROR|Error|Traceback"
  "$B" -b --factory-startup -P scripts/unit_animate.py -- --name $n --in "$A/work/units/${n}_rigged.glb" --out "$A/work/anim_game/$n.glb" --scale 0.5 2>&1 | grep -E "WELDED|WROTE|ERROR|Error|Traceback" | sed -e 's/.*anim_game/anim_game/' | cut -c1-110
done
ONLY="kindling glintshot cragback orrin"
for f in "$A"/models/_raw_b/buildings/*.glb; do ONLY="$ONLY $(basename "$f" .glb)"; done
SKY_ONLY="$ONLY" SKY_ART_DIR="$A" SKY_RAW="$A/models/_raw_b" SKY_WEB_OUT="$A/models/web_b" SKY_UNIT_DIR="$A/work/anim_game" bash scripts/make_web.sh
