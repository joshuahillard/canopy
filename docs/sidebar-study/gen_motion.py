"""Writes motion-study.html: motion.html with the picked sidebar and two spring curves as CSS linear() stops."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.chdir(os.path.dirname(os.path.abspath(__file__)))

def spring_points(mass=1.0, stiffness=170.0, damping=26.0, n=40, dur=1.0):
    """Damped spring from 0 to 1 sampled at n points over dur seconds; CSS linear() takes value-percent pairs."""
    w0 = math.sqrt(stiffness / mass); zeta = damping / (2 * math.sqrt(stiffness * mass))
    pts = []
    for i in range(n + 1):
        t = dur * i / n
        if zeta < 1:
            wd = w0 * math.sqrt(1 - zeta * zeta)
            x = 1 - math.exp(-zeta * w0 * t) * (math.cos(wd * t) + (zeta * w0 / wd) * math.sin(wd * t))
        else:
            x = 1 - math.exp(-w0 * t) * (1 + w0 * t)
        pts.append(f"{x:.4f} {100 * i / n:.1f}%")
    return ", ".join(pts)

import gen  # builds NAV_E and writes the variants as a side effect
html = open("motion.html", encoding="utf-8").read()
html = html.replace("NAV_E", gen.NAV_E, 1)
html = html.replace("SPRING_POINTS", spring_points(1, 170, 26, 40, 0.9)).replace("SPRING_SOFT_POINTS", spring_points(1, 220, 30, 30, 0.5))
open("motion-study.html", "w", encoding="utf-8").write(html)
print("wrote motion-study.html")
