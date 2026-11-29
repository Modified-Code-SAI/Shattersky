import math
from mathutils import Matrix, Vector
for deg in (-32, 32, -90, 90):
    print("ROT X", deg, tuple(round(c, 3) for c in (Matrix.Rotation(math.radians(deg), 4, 'X') @ Vector((0, 0, 1)))))
d = Vector((0, -0.8, 0.6)).normalized()
print("TRACK", [tuple(round(c, 3) for c in (d.to_track_quat('Z', 'X').to_matrix() @ v)) for v in (Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0)))])
