"""One-off: set each run's swing from the first measurement (stride is close to proportional to the sine of the
swing), and give the Kindling a quicker step: its legs are too short to cover its ground in two frames."""
import io, os, re, sys
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "unit_animate.py")
s = io.open(p, encoding="utf-8").read()
new = dict(a.split("=", 1) for a in sys.argv[1:])
for unit, val in new.items():
    if unit == "colossus":
        s, n = re.subn(r"COLOSSUS_RUN_FRAMES = \d+", "COLOSSUS_RUN_FRAMES = " + val, s)
    elif unit == "charge":
        s, n = re.subn(r'S\.get\("gallop", [0-9.]+\)', 'S.get("gallop", %s)' % val, s)
    elif unit == "kindling_gait":
        s, n = re.subn(r'("kindling": dict\()frames=\d+, stance=\d+', r"\g<1>" + val, s)
    else:
        s, n = re.subn(r'("%s": dict\(frames=\d+, stance=\d+, swing=)[0-9.]+' % unit, r"\g<1>" + val, s)
    assert n == 1, unit
io.open(p, "w", encoding="utf-8", newline=chr(10)).write(s)
print("tuned", new)
