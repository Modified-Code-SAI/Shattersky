#!/usr/bin/env bash
# Shattersky web export: raw GLBs -> three levels of detail with Meshopt compression.
# Usage (Git Bash):  SKY_ART_DIR=<art work folder> bash make_web.sh
#   optional: SKY_RAW=<folder with buildings/ and terrain/>, SKY_WEB_OUT=<models folder>, SKY_UNIT_DIR=<animated units>
# Needs gltf-transform (npm i -g @gltf-transform/cli). Style B models carry no textures (colour is in COLOR_0);
# a unit that still has one gets it resized and stored as WebP.
set -u
ART="${SKY_ART_DIR:?Set SKY_ART_DIR to the art work folder}"
RAW="${SKY_RAW:-$ART/models/_raw}"
OUT="${SKY_WEB_OUT:-$ART/models/web}"
TMP="$ART/work/web_tmp"
mkdir -p "$OUT/structures" "$OUT/terrain" "$OUT/units" "$TMP"

lod() { # in out ratio error
  gltf-transform weld "$1" "$TMP/w.glb" >/dev/null 2>&1 || cp "$1" "$TMP/w.glb"
  if [ "$3" != "1" ]; then
    gltf-transform simplify "$TMP/w.glb" "$TMP/s.glb" --ratio "$3" --error "$4" >/dev/null 2>&1 || cp "$TMP/w.glb" "$TMP/s.glb"
  else
    cp "$TMP/w.glb" "$TMP/s.glb"
  fi
  gltf-transform meshopt "$TMP/s.glb" "$2" >/dev/null 2>&1 || cp "$TMP/s.glb" "$2"
}

for kind in buildings terrain; do
  for f in "$RAW/$kind"/*.glb; do
    n=$(basename "$f" .glb)
    dest=$kind
    [ "$kind" = "buildings" ] && dest=structures   # the game calls them structures
    lod "$f" "$OUT/$dest/$n.glb" 1 0
    case "$n" in
      grass_tuft|flower|rock_*|bush_*|mound_*|wall_arm) ;;  # already tiny: one level is enough
      *) lod "$f" "$OUT/$dest/${n}_lod1.glb" 0.5 0.004
         lod "$f" "$OUT/$dest/${n}_lod2.glb" 0.2 0.02 ;;
    esac
    echo "WEB $dest/$n $(stat -c %s "$OUT/$dest/$n.glb") bytes"
  done
done

for n in kindling glintshot cragback orrin; do
  f="${SKY_UNIT_DIR:-$ART/work/anim}/$n.glb"
  [ -f "$f" ] || continue
  size=1024
  case "$n" in kindling|glintshot) size=512 ;; esac
  gltf-transform resize "$f" "$TMP/u.glb" --width $size --height $size >/dev/null 2>&1 || cp "$f" "$TMP/u.glb"
  gltf-transform webp "$TMP/u.glb" "$TMP/uw.glb" --quality 88 >/dev/null 2>&1 || cp "$TMP/u.glb" "$TMP/uw.glb"
  lod "$TMP/uw.glb" "$OUT/units/$n.glb" 1 0
  lod "$TMP/uw.glb" "$OUT/units/${n}_lod1.glb" 0.5 0.004
  lod "$TMP/uw.glb" "$OUT/units/${n}_lod2.glb" 0.22 0.02
  echo "WEB units/$n $(stat -c %s "$OUT/units/$n.glb") / $(stat -c %s "$OUT/units/${n}_lod1.glb") / $(stat -c %s "$OUT/units/${n}_lod2.glb") bytes"
done
rm -rf "$TMP"
echo WEB_DONE
