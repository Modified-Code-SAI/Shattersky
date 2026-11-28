#!/usr/bin/env bash
# Shattersky web export: raw GLBs -> three levels of detail with Meshopt compression.
# Usage (Git Bash):  SKY_ART_DIR=<art work folder> bash make_web.sh
#   optional: SKY_RAW=<folder with buildings/ and terrain/>, SKY_WEB_OUT=<models folder>, SKY_UNIT_DIR=<animated units>
#             SKY_ONLY="name name ..." packs only those models (for adding or replacing a few)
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

wanted() { # name: true when SKY_ONLY is empty or lists the name
  [ -z "${SKY_ONLY:-}" ] && return 0
  case " $SKY_ONLY " in *" $1 "*) return 0 ;; esac
  return 1
}

for kind in buildings terrain; do
  for f in "$RAW/$kind"/*.glb; do
    n=$(basename "$f" .glb)
    wanted "$n" || continue
    dest=$kind
    [ "$kind" = "buildings" ] && dest=structures   # the game calls them structures
    lod "$f" "$OUT/$dest/$n.glb" 1 0
    case "$n" in
      grass_tuft|flower|rock_*|bush_*|mound_*) ;;  # already tiny: one level is enough
      wall_*)  # walls come by the hundred and are drawn again for every shadow pass, so they go further
         lod "$f" "$OUT/$dest/${n}_lod1.glb" 0.5 0.02
         lod "$f" "$OUT/$dest/${n}_lod2.glb" 0.25 0.06 ;;
      *) lod "$f" "$OUT/$dest/${n}_lod1.glb" 0.5 0.004
         lod "$f" "$OUT/$dest/${n}_lod2.glb" 0.2 0.02 ;;
    esac
    echo "WEB $dest/$n $(stat -c %s "$OUT/$dest/$n.glb") bytes"
  done
done

for n in kindling glintshot cragback orrin magpie flarecaster vaulter phasewalker colossus tuskram siegetortoise thundermanta mendwing skywhale; do
  f="${SKY_UNIT_DIR:-$ART/work/anim}/$n.glb"
  [ -f "$f" ] || continue
  wanted "$n" || continue
  size=1024
  case "$n" in kindling|glintshot) size=512 ;; esac
  gltf-transform resize "$f" "$TMP/u.glb" --width $size --height $size >/dev/null 2>&1 || cp "$f" "$TMP/u.glb"
  gltf-transform webp "$TMP/u.glb" "$TMP/uw.glb" --quality 88 >/dev/null 2>&1 || cp "$TMP/u.glb" "$TMP/uw.glb"
  # troops come by the hundred: the lightest level aims at about 1,800 triangles whatever the full model has
  r1=0.5; r2=0.22
  case "$n" in cragback) r1=0.42; r2=0.105 ;; orrin) r1=0.45; r2=0.16 ;; colossus) r1=0.42; r2=0.13 ;; siegetortoise|skywhale) r1=0.42; r2=0.16 ;; thundermanta|mendwing) r1=0.5; r2=0.28 ;; esac
  lod "$TMP/uw.glb" "$OUT/units/$n.glb" 1 0
  lod "$TMP/uw.glb" "$OUT/units/${n}_lod1.glb" $r1 0.006
  lod "$TMP/uw.glb" "$OUT/units/${n}_lod2.glb" $r2 0.04
  echo "WEB units/$n $(stat -c %s "$OUT/units/$n.glb") / $(stat -c %s "$OUT/units/${n}_lod1.glb") / $(stat -c %s "$OUT/units/${n}_lod2.glb") bytes"
done
rm -rf "$TMP"
echo WEB_DONE
