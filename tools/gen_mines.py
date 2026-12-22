#!/usr/bin/env python3
"""Draws the Minesweeper panel's cat (gen_cats.py's ginger one) in its four moods, and Kitty mode's
pieces: a hissing cat (mine), a fish (flag) and paw prints with a number cut out (1 to 8).

Usage: python3 tools/gen_mines.py mods/kitty-mines
"""
import re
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

# A hissing black cat: slanted glowing eyes, V fangs, Q open mouth, T tongue.
HISS = {7: "..KK........KK..", 8: "..EEKF....FKEE..", 9: "..FEEK....KEEF..", 11: "....VQQQQQQV....", 12: ".....QQTTQQ.....", 13: "......QTTQ......"}
HISS_COLORS = {"V": "#ffffff", "Q": "#8e1f38", "T": "#ff6f91", "E": "#ffd83d"}

# O outline, B body, H light belly, S fins and stripes, E eye, K pupil
FISH = [
    "................",
    "................",
    "......OOO.......",
    ".....OSSSO......",
    "OO..OOOOOOOO....",
    "OSOOBBSBBSBBOO..",
    "OSSOBBSBBSBBBBO.",
    ".OSSBBSBBSBBEKBO",
    ".OSSBBSBBSBBEEBO",
    "OSSOHHHHHHHHHHO.",
    "OSOOHHHHHHHHOO..",
    "OO..OOOOOOOO....",
    ".....OSSO.......",
    "......OO........",
    "................",
    "................",
]
FISH_COLORS = {"O": "#5a2413", "B": "#ff9a3d", "H": "#ffd9a0", "S": "#e8651f", "E": "#ffffff", "K": "#14121a"}

PAW = [
    "....##....##....",
    "...####..####...",
    "...####..####...",
    "##.####..####.##",
    "###.##....##.###",
    "###..######..###",
    ".#.##########.#.",
    "..############..",
    ".##############.",
    ".##############.",
    ".##############.",
    ".##############.",
    ".##############.",
    ".##############.",
    "..############..",
    "...####..####...",
]
DIGITS = {
    1: ["..##..", ".###..", "..##..", "..##..", "..##..", "..##..", "######"],
    2: [".####.", "##..##", "....##", "..###.", ".##...", "##....", "######"],
    3: [".####.", "##..##", "....##", "..###.", "....##", "##..##", ".####."],
    4: ["...###", "..####", ".##.##", "##..##", "######", "....##", "....##"],
    5: ["######", "##....", "#####.", "....##", "....##", "##..##", ".####."],
    6: ["..###.", ".##...", "##....", "#####.", "##..##", "##..##", ".####."],
    7: ["######", "##..##", "....##", "...##.", "..##..", "..##..", "..##.."],
    8: [".####.", "##..##", "##..##", ".####.", "##..##", "##..##", ".####."],
}


# One color, so the panel can tint it; one path, so no seams show between the pixels.
def paw(digit):
    rows = [list(r) for r in PAW]
    for y, r in enumerate(DIGITS[digit]):
        for x, ch in enumerate(r):
            if ch == "#":
                rows[7 + y][5 + x] = "."
    d = "".join(f"M{m.start()} {y}h{len(m.group())}v1h-{len(m.group())}z" for y, r in enumerate(rows) for m in re.finditer("#+", "".join(r)))
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><path fill="#000" d="{d}"/></svg>\n'


def lay(rows, layer):
    for y, r in layer.items():
        for x, ch in enumerate(r):
            if ch != ".":
                rows[y][x] = ch
    return rows


def main():
    out = Path(sys.argv[1])
    (out / "cat-hiss.svg").write_text(svg(lay(grid("black"), HISS), {**colors("black"), **HISS_COLORS}))
    (out / "fish.svg").write_text(svg(FISH, FISH_COLORS))
    for digit in DIGITS:
        (out / f"paw-{digit}.svg").write_text(paw(digit))
    for mood, layer in MOODS.items():
        rows = grid("ginger")
        if mood == "dead":  # no eyes under the crosses
            rows = [["F" if c in "EK" and y in (8, 9) else c for c in r] for y, r in enumerate(rows)]
        (out / f"cat-{mood}.svg").write_text(svg(lay(rows, layer), {**colors("ginger"), **EXTRA}))


if __name__ == "__main__":
    main()
