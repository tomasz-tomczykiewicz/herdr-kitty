#!/usr/bin/env python3
"""Ring gauges for the Sesja panel: rings/<level>-<pct>.svg, pct 0..100.
The track is translucent gray so it works on light and dark themes."""
import math, sys
from pathlib import Path
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
COLORS = {"ok": "#3fb950", "warn": "#d29922", "over": "#f85149", "ctx": "#58a6ff"}
R, W, C = 26, 6, 32
for level, color in COLORS.items():
    for pct in range(101):
        p = max(0, min(100, pct)) / 100
        arc = ""
        if p >= 0.999:
            arc = f'<circle cx="{C}" cy="{C}" r="{R}" fill="none" stroke="{color}" stroke-width="{W}"/>'
        elif p > 0:
            a = 2 * math.pi * p - math.pi / 2
            x, y = C + R * math.cos(a), C + R * math.sin(a)
            large = 1 if p > 0.5 else 0
            arc = (f'<path d="M {C} {C - R} A {R} {R} 0 {large} 1 {x:.2f} {y:.2f}" fill="none" '
                   f'stroke="{color}" stroke-width="{W}" stroke-linecap="round"/>')
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">'
               f'<circle cx="{C}" cy="{C}" r="{R}" fill="none" stroke="#8b949e" stroke-opacity="0.22" stroke-width="{W}"/>'
               f'{arc}</svg>\n')
        (out / f"{level}-{pct}.svg").write_text(svg)
print(len(list(out.glob("*.svg"))), "rings")

# Time markers: rings/tick-<pct>.svg, a dot riding on the track at pct of the circle
# (one color: the mod tints it with the theme's text color).
for pct in range(101):
    a = 2 * math.pi * pct / 100 - math.pi / 2
    x, y = C + R * math.cos(a), C + R * math.sin(a)
    (out / f"tick-{pct}.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">'
        f'<circle cx="{x:.2f}" cy="{y:.2f}" r="3.8" fill="#000"/></svg>\n')
print(len(list(out.glob("tick-*.svg"))), "ticks")
