"""One-off: count a foot as planted only while its sole is low as well as moving backward. In a run the heel
kicks up behind after the foot leaves the ground, which also moves the sole backward, and counting those frames
made a run's stride come out far too short."""
import io, os
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "unit_animate.py")
s = io.open(p, encoding="utf-8").read()
pairs = [
('''def sole_positions(ob, soles):
    """Where each sole is now, front to back, on the posed mesh."""
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    out = {k: sum((ev.matrix_world @ me.vertices[i].co).y for i in idx) / len(idx) for k, idx in soles.items()}
    ev.to_mesh_clear()
    return out
''',
'''def sole_positions(ob, soles):
    """Where each sole is now on the posed mesh: (front to back, height)."""
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    out = {}
    for k, idx in soles.items():
        pts = [ev.matrix_world @ me.vertices[i].co for i in idx]
        out[k] = (sum(q.y for q in pts) / len(pts), sum(q.z for q in pts) / len(pts))
    ev.to_mesh_clear()
    return out
'''),
('''    """The ground one cycle covers. The clip plays in place, so a planted sole moves backward (+Y: the body
    faces -Y) at the speed the ground would pass. Take the frames in which each sole moves backward, average the
    distance a frame, and multiply by the frames in the cycle."""
    per_frame = []
    for ys in track.values():
        back = [ys[i + 1] - ys[i] for i in range(len(ys) - 1) if ys[i + 1] > ys[i]]
        if back:
            per_frame.append(sum(back) / len(back))
    return sum(per_frame) / len(per_frame) * length if per_frame else 0.0
''',
'''    """The ground one cycle covers. The clip plays in place, so a planted sole moves backward (+Y: the body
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
'''),
('''                for k, y in sole_positions(body, soles).items():
                    track[k].append(y)
''',
'''                for k, where in sole_positions(body, soles).items():
                    track[k].append(where)
'''),
]
for a, b in pairs:
    assert s.count(a) == 1, a[:60]
    s = s.replace(a, b)
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("ok")
