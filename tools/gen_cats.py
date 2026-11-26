#!/usr/bin/env python3
"""Generates 16x16 pixel-art kitten heads (16 breeds x {plain, bow, hat}) as SVG,
plus a PNG contact sheet for review.

Usage: python3 tools/gen_cats.py <out_dir> [preview.png]
"""
import sys
from pathlib import Path

# Left half of the head (cols 0-7); the right half is its mirror.
# O outline, F fur, S shade, W muzzle, P inner ear, E eye, K pupil, N nose, M marking, . empty
EARS = {
    "normal": [
        "........",
        ".OO.....",
        ".OPO....",
        ".OPPO...",
        ".OPPFOOO",
    ],
    "tuft": [
        ".O......",
        ".OO.....",
        ".OPO....",
        ".OPPO...",
        ".OPPFOOO",
    ],
    "big": [
        ".OO.....",
        ".OPO....",
        ".OPPO...",
        ".OPPPO..",
        ".OPPPFOO",
    ],
    "fold": [
        "........",
        "........",
        "........",
        ".OOOOOOO",
        "OSSSOFFF",
    ],
}
FACE = [
    ".OFFFFFF",  # 5
    "OFFFFFFF",  # 6
    "OFFFFFFF",  # 7
    "OFFEEFFF",  # 8
    "OFFEKFFF",  # 9
    "OFFFFFWN",  # 10
    "OFFFFWWK",  # 11
    ".OFFFFWW",  # 12
    "..OFFFFF",  # 13
    "...OOOOO",  # 14
    "........",  # 15
]
RUFF = {  # long-haired cheeks/chin replace rows 12-14
    12: "OFFFFFWW",
    13: "OSFFFFFF",
    14: ".OSOSOOO",
}


def mirror(rows):
    return [r + r[::-1] for r in rows]


# Overlays: full 16-wide rows keyed by row index; '.' keeps what is below.
def sym(d):
    return {k: v + v[::-1] for k, v in d.items()}


TABBY = sym({5: ".....M.M", 6: ".....M.M", 7: "......M.", 10: ".MM.....", 11: ".M......"})
TICKED = {5: "...M....M.......", 6: "......M.....M...", 7: ".M..........M...", 11: "...M.......M...."}
SPOTS = {5: "....MM...M......", 6: "..M.......MM....", 7: "......M.....M...", 10: ".M..........M...", 12: "....M......M...."}
TORTIE = {4: "....MMM.........", 5: "..MMMM......MM..", 6: ".MMMM.......MMM.", 7: ".MM........MMMM.",
          10: ".........MMM....", 11: "..........MMM...", 12: "..MM......MM....", 13: "...MM..........."}
WRINKLES = {5: "......MMMM......", 6: ".....M....M.....", 7: "......MMMM......"}
BLAZE = sym({5: ".......W", 6: ".......W", 7: "......WW", 8: "......WW", 9: "......WW"})
TUX_CHIN = sym({11: "..WWWWWW", 12: "...WWWWW", 13: "...WWWWW"})
POINT_MASK = sym({9: "......MM", 10: ".....MM.", 11: ".....M..", 12: "......MM"})
COW = {5: "..MMM...........", 6: ".MMMM.......MM..", 7: ".MMM.......MMMM.", 8: "..........M.....",
       12: "...........MM...", 13: "...........MM..."}

BREEDS = {
    #            ears     ruff   fur        shade      muzzle     ear-pink   eye        mark       overlays
    "persian":   ("normal", True,  "#f4ece0", "#d8c8b0", "#ffffff", "#f2a7b0", "#e0862a", "#d8c8b0", []),
    "siamese":   ("normal", False, "#efe2c8", "#cdb48e", "#4a3226", "#4a3226", "#4aa3e8", "#5a3d2c", [POINT_MASK]),
    "mainecoon": ("tuft",   True,  "#9a7450", "#6e5034", "#f0e6d8", "#e8a0a0", "#c8b032", "#4a3420", [TABBY]),
    "british":   ("normal", False, "#8f9cab", "#6f7c8b", "#a8b4c2", "#c99aa4", "#f0a030", "#6f7c8b", []),
    "ginger":    ("normal", False, "#ee8a3c", "#c0601c", "#fbe3c8", "#f6a0a0", "#7ccf5a", "#b5551a", [TABBY]),
    "black":     ("normal", False, "#2a2630", "#1a171e", "#2a2630", "#d97a90", "#f5cf3c", "#2a2630", []),
    "sphynx":    ("big",    False, "#ecc4b6", "#d0a090", "#f4d4c8", "#e690a0", "#58b8a8", "#c99a8a", [WRINKLES]),
    "tortie":    ("normal", False, "#2e2622", "#1c1714", "#3a2e28", "#d98a90", "#e6a032", "#e07a30", [TORTIE]),
    "ragdoll":   ("normal", True,  "#f6f1e8", "#d8cfc2", "#ffffff", "#8c7462", "#3f8ee0", "#8c7462", [POINT_MASK]),
    "bengal":    ("normal", False, "#e0a84c", "#b88232", "#f6e2b8", "#e09a90", "#6cc048", "#4e321a", [SPOTS]),
    "scottishfold": ("fold", False, "#cbbaa6", "#a89480", "#ece2d6", "#e0a0a0", "#e8902a", "#a89480", []),
    "russianblue": ("normal", False, "#7e8ea4", "#61708a", "#94a3b8", "#b88a98", "#56c46a", "#61708a", []),
    "abyssinian": ("big",   False, "#c27840", "#94542a", "#e8c6a0", "#e8a090", "#d8b02a", "#7a4220", [TICKED]),
    "norwegian": ("tuft",   True,  "#7a6250", "#54402e", "#f4efe8", "#e0a0a0", "#8ccf4a", "#3e2c1e", [TABBY]),
    "devonrex":  ("big",    False, "#b8ada2", "#958a80", "#d8d0c8", "#e6a0a8", "#e8c030", "#958a80", []),
    "tuxedo":    ("normal", False, "#24222a", "#141218", "#f6f6f6", "#d97a90", "#6cd06a", "#24222a", [BLAZE, TUX_CHIN]),
}
OUTLINE = "#14121a"
# Dark coats get a lighter outline so they stay visible on dark sidebars.
DARK_OUTLINE = {"black": "#5a5266", "tuxedo": "#5a5266", "tortie": "#5a4a40"}
NOSE = "#e8758f"
PUPIL = "#14121a"

# Accessories: full-width rows on the empty space between the ears.
ACCESSORIES = {
    "bow": ({2: ".....BB..BB.....", 3: ".....BBDDBB.....", 4: ".....BB..BB....."},
            {"B": "#ff4f86", "D": "#c2185b"}),
    "hat": ({0: ".......RR.......", 1: ".......HH.......", 2: "......HHHH......", 3: "......YYYY......", 4: ".....HHHHHH....."},
            {"R": "#ffffff", "H": "#4f8cff", "Y": "#ffd23f"}),
}


def grid(breed):
    ears, ruff, *_, overlays = BREEDS[breed]
    rows = mirror(EARS[ears] + FACE)
    if ruff:
        for i, r in RUFF.items():
            rows[i] = r + r[::-1]
    # The nose sits between the eyes' mirror at cols 7-8: mirrored 'N' already covers both.
    rows = [list(r) for r in rows]
    for ov in overlays:
        for i, r in ov.items():
            for c, ch in enumerate(r):
                if ch != "." and rows[i][c] not in ".OEKNP":
                    rows[i][c] = ch
    # Pupils look inward: mirrored row 9 already puts K beside E on both sides.
    return rows


def colors(breed):
    _, _, fur, shade, muzzle, pink, eye, mark, _ = BREEDS[breed]
    return {"O": DARK_OUTLINE.get(breed, OUTLINE), "F": fur, "S": shade, "W": muzzle, "P": pink, "E": eye,
            "K": PUPIL, "N": NOSE, "M": mark}


def with_accessory(rows, acc):
    rows = [r[:] for r in rows]
    layer, pal = ACCESSORIES[acc]
    for i, r in layer.items():
        for c, ch in enumerate(r):
            if ch != ".":
                rows[i][c] = ch
    return rows, pal


def svg(rows, pal):
    rects = []
    for y, row in enumerate(rows):
        x = 0
        while x < 16:
            ch = row[x]
            if ch == ".":
                x += 1
                continue
            run = 1
            while x + run < 16 and row[x + run] == ch:
                run += 1
            rects.append(f'<rect x="{x}" y="{y}" width="{run}" height="1" fill="{pal[ch]}"/>')
            x += run
    body = "".join(rects)
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" '
            f'shape-rendering="crispEdges">{body}</svg>\n')


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    sheet = []
    for breed in BREEDS:
        base, pal = grid(breed), colors(breed)
        line = [(breed, base, pal)]
        (out / f"{breed}.svg").write_text(svg(base, pal))
        for acc in ACCESSORIES:
            rows, extra = with_accessory(base, acc)
            p = {**pal, **extra}
            (out / f"{breed}-{acc}.svg").write_text(svg(rows, p))
            line.append((f"{breed}-{acc}", rows, p))
        sheet.append(line)
    # PNGs for macOS notifications (they don't take SVG reliably).
    from PIL import Image, ImageDraw
    png_dir = out / "png"
    png_dir.mkdir(exist_ok=True)
    for line in sheet:
        for name, rows, pal in line:
            img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
            for y, row in enumerate(rows):
                for x, ch in enumerate(row):
                    if ch != ".":
                        img.putpixel((x, y), tuple(int(pal[ch][i:i + 2], 16) for i in (1, 3, 5)) + (255,))
            img.resize((128, 128), Image.NEAREST).save(png_dir / f"{name}.png")
    if len(sys.argv) > 2:
        from PIL import Image, ImageDraw
        scale, pad = 8, 8
        cell = 16 * scale + pad
        for bg_name, bg in (("dark", (30, 30, 36)), ("light", (245, 245, 245))):
            img = Image.new("RGB", (cell * 3 + pad, cell * len(sheet) + pad), bg)
            d = ImageDraw.Draw(img)
            for r, line in enumerate(sheet):
                for c, (_, rows, pal) in enumerate(line):
                    ox, oy = pad + c * cell, pad + r * cell
                    for y, row in enumerate(rows):
                        for x, ch in enumerate(row):
                            if ch != ".":
                                d.rectangle([ox + x * scale, oy + y * scale, ox + (x + 1) * scale - 1, oy + (y + 1) * scale - 1], fill=pal[ch])
            path = Path(sys.argv[2]).with_suffix(f".{bg_name}.png")
            img.save(path)
            print(path)
    print(len(list(out.glob("*.svg"))), "svg")


if __name__ == "__main__":
    main()
