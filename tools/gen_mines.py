#!/usr/bin/env python3
"""Draws the Minesweeper panel's cat (gen_cats.py's ginger one) in its four moods.

Usage: python3 tools/gen_mines.py mods/kitty-mines
"""
import sys
from pathlib import Path

from gen_cats import colors, grid, svg

# Full rows laid over the face; '.' keeps what is below.
# G glasses, L their shine, D closed or crossed eye, T tongue, Q open mouth, U soot
MOODS = {
    "smile": {},
    "ooh": {7: "...EE......EE...", 8: "...EE......EE...", 9: "...EK......KE...", 11: ".......QQ.......", 12: ".......QQ......."},
    "cool": {7: ".GGGGGGGGGGGGGG.", 8: "..GLGGG..GLGGG..", 9: "..GGGG....GGGG..", 12: "......KTTK......"},
    "dead": {5: "...U......U.....", 6: ".UU..........U..", 7: "..D.D......D.D..", 8: "...D........D...", 9: "..D.D......D.D..",
             12: ".......TT.......", 13: "..U....TT...U..."},
}
EXTRA = {"G": "#1b1b24", "L": "#8fd3ff", "D": "#14121a", "T": "#ff6f91", "Q": "#7a2438", "U": "#6b5a50"}


def main():
    out = Path(sys.argv[1])
    for mood, layer in MOODS.items():
        rows = grid("ginger")
        if mood == "dead":  # no eyes under the crosses
            rows = [["F" if c in "EK" and y in (8, 9) else c for c in r] for y, r in enumerate(rows)]
        for y, r in layer.items():
            for x, ch in enumerate(r):
                if ch != ".":
                    rows[y][x] = ch
        (out / f"cat-{mood}.svg").write_text(svg(rows, {**colors("ginger"), **EXTRA}))


if __name__ == "__main__":
    main()
