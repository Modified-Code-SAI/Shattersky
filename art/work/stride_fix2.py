"""One-off: measure a run's stride over the frames its feet are known to be planted, and sweep a planted leg at
an even rate.

Two things were wrong with the first attempt. A sole's height is no guide to contact in these clips (the feet
are not locked to the ground, and in a walk the body dips at the ends of a step), and counting every frame in
which a sole moves backward takes in the heel's kick-up after it leaves the ground. The run, the hurry and the
charge are built from a phase and a count of planted frames, so the planted frames of each foot are known
exactly: the stride is the distance the sole covers in them, at that rate, over the whole cycle. And the planted
leg now turns at an even rate, so the sole passes at very nearly one speed for the whole contact."""
import io, os
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "unit_animate.py")
s = io.open(p, encoding="utf-8").read()
pairs = [
# even sweep while planted: run
('''            thigh, fold, foot = -A * cos(pi * k), 8 + 10 * sin(pi * k), 12 * k
''',
'''            thigh, fold, foot = -A + 2 * A * k, 8 + 10 * sin(pi * k), 12 * k   # an even sweep: one speed over the ground
'''),
# q_run
('''        if u < f:
            ang, lift = -A * cos(pi * u / f), 0.0
        else:
            k = (u - f) / (1 - f)
            ang, lift = A * cos(pi * k), sin(pi * k)
        pose[up + side] = (ang, 0, 0)
        pose[low + side] = (G["fold"] * lift, 0, 0)
''',
'''        if u < f:
            ang, lift = -A + 2 * A * u / f, 0.0
        else:
            k = (u - f) / (1 - f)
            ang, lift = A * cos(pi * k), sin(pi * k)
        pose[up + side] = (ang, 0, 0)
        pose[low + side] = (G["fold"] * lift, 0, 0)
'''),
# q_charge
('''        if u < f:                      # planted: the leg sweeps from forward to back
            ang, lift = -A * cos(pi * u / f), 0.0
''',
'''        if u < f:                      # planted: the leg sweeps from forward to back at an even rate
            ang, lift = -A + 2 * A * u / f, 0.0
'''),
# stride measurement
('''    """The ground one cycle covers. The clip plays in place, so a planted sole moves backward (+Y: the body
    faces -Y) at the speed the ground would pass. A sole counts as planted between two frames when it is low at
    both (in the lowest third of its travel up and down) and moves backward: in a run the heel also swings back
    after it has left the ground, and that must not count. Average the distance a frame over those steps and
    multiply by the frames in the cycle."""
    per_frame = []
    for pts in track.values():
        ys = [q[0] for q in pts]
        zs = [q[1] for q in pts]
        low = min(zs) + (max(zs) - min(zs)) / 3 + 1e-4
        back = [ys[i + 1] - ys[i] for i in range(len(ys) - 1)
                if ys[i + 1] > ys[i] and zs[i] <= low and zs[i + 1] <= low]
        if back:
            per_frame.append(sum(back) / len(back))
    return sum(per_frame) / len(per_frame) * length if per_frame else 0.0
''',
'''    """The ground one cycle covers. The clip plays in place, so a planted sole moves backward (+Y: the body
    faces -Y) at the speed the ground would pass; that speed times the length of the cycle is the stride.

    planted: for the gaits built from a phase and a count of planted frames (run, hurry, charge), the first
    planted frame of each foot and how many frames it stays down. The sole's travel over exactly those frames
    is used. Without it (the walks) every frame in which the sole moves backward counts; that would not do for
    a run, where the heel also swings back after it has left the ground."""
    per_frame = []
    for foot, pts in track.items():
        ys = [q[0] for q in pts]
        if planted is not None:
            start, frames = planted[foot]
            per_frame.append((ys[start + frames] - ys[start]) / frames)
            continue
        back = [ys[i + 1] - ys[i] for i in range(len(ys) - 1) if ys[i + 1] > ys[i]]
        if back:
            per_frame.append(sum(back) / len(back))
    return sum(per_frame) / len(per_frame) * length if per_frame else 0.0


def planted_frames(unit, name, length):
    """For a gait built from a phase and a count of planted frames: {foot: (first planted frame, frames down)}.
    The phases are the ones in run(), q_run() and q_charge()."""
    if name == "run" and unit in RUN:
        n = RUN[unit]["stance"]
        if unit in QUADS:
            return {"hind L": (0, n), "front R": (0, n), "hind R": (length // 2, n), "front L": (length // 2, n)}
        return {"L": (0, n), "R": (length // 2, n)}
    if name == "charge":
        n = round(CHARGE_STANCE * length)
        return {"hind L": (0, n), "hind R": (11, n), "front L": (6, n), "front R": (5, n)}
    return None
'''),
('''def stride_of(track, length):
''',
'''def stride_of(track, length, planted=None):
'''),
('''        if track:
            strides[name] = stride_of(track, length)
''',
'''        if track:
            strides[name] = stride_of(track, length, planted_frames(unit, name, length))
'''),
]
for a, b in pairs:
    assert s.count(a) == 1, a[:70]
    s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("ok")
