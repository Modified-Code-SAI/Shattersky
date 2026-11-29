import io, sys
root = sys.argv[1]
p = root + "/docs/art/README.md"
s = io.open(p, encoding="utf-8").read()
a = """`falling`. Orrin Vale also has `boulder_hurl`, `ground_slam` and `titanform`. The
files are at game size already, so they need no scaling.
"""
b = """`falling`. Orrin Vale also has `boulder_hurl`, `ground_slam` and `titanform`. The
files are at game size already, so they need no scaling.

Three units have a special move of their own:

- **Vaulter, `leap`.** A short plant of the pole, a tucked forward somersault and a
  landing crouch, played in place: the simulation carries the body up and over. The
  manifest gives `landMs`, the moment the feet touch, so the game can stretch the clip
  to meet the real landing.
- **Phasewalker, `blink`.** The pose it arrives in: folded small, snapping open and
  settling in 417 ms, the nearest whole frames to the 400 ms in which it cannot attack.
- **Tuskram, `charge`.** A low gallop with the head down, 500 ms a cycle.

Every clip starts at time 0 and lasts a whole number of frames at 24 a second. A walk
or a charge also gives `strideTiles`: the ground one cycle covers, measured from the
soles of the skinned feet while the clip is baked. The game paces the clip by the
unit's real speed over that distance, so the feet do not slide. Flyers have no stride.
"""
assert s.count(a) == 1, "characters paragraph"
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
p = root + "/tools/assets/README.md"
s = io.open(p, encoding="utf-8").read()
a = """A flyer rests on the ground in its file with the origin under the middle of its body,
and its flying cycle is the clip named `walk`.
"""
b = """A flyer rests on the ground in its file with the origin under the middle of its body,
and its flying cycle is the clip named `walk`.

`unit_animate.py` writes two things about clips into the unit's file, and the manifest
reads them from there: `strideTiles`, the ground one cycle of a walk or a charge covers,
and `landMs`, the moment a leap's feet touch down. The stride is measured while the
clip is baked, from the lowest vertices that the foot bones hold. Clips start at time 0:
keys run from frame 0 to the clip's last frame.
"""
assert s.count(a) == 1, "flyer paragraph"
s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("docs ok")
