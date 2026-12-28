"""Build Pantry Square Bold from the bundled OFL Geist Pixel Square.
Run with uv run --with fonttools --with pyclipper assets/fonts/arka/title.py.
"""

from pathlib import Path

import pyclipper
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

folder = Path(__file__).parent
face = TTFont(folder / "Square.ttf", recalcTimestamp=False)
glyphs = face["glyf"]
# Stroke the grid-aligned contours once, preserving square corners. Decompose
# accents before replacing the source outlines so they get the same weight.
result = {}
for name in face.getGlyphOrder():
    glyph = glyphs[name]
    if not glyph.numberOfContours:
        continue
    coords, ends, flags = glyph.getCoordinates(glyphs)
    outline = pyclipper.PyclipperOffset()
    start = 0
    for end in ends:
        outline.AddPath(
            list(coords[start : end + 1]),
            pyclipper.JT_MITER,
            pyclipper.ET_CLOSEDPOLYGON,
        )
        start = end + 1
    pen = TTGlyphPen(None)
    for path in outline.Execute(24):
        pen.moveTo((path[0][0] + 17, path[0][1]))
        for x, y in path[1:]:
            pen.lineTo((x + 17, y))
        pen.closePath()
    result[name] = pen.glyph()
    width, bearing = face["hmtx"][name]
    face["hmtx"][name] = (width + 34 if width else 0, bearing - 7)
for name, glyph in result.items():
    glyphs[name] = glyph
for key in ("fpgm", "prep", "cvt "):
    del face[key]
face["OS/2"].usWeightClass = 700
face["OS/2"].fsSelection = (face["OS/2"].fsSelection & ~64) | 32
face["head"].macStyle |= 1
names = {
    1: "Pantry Square",
    2: "Bold",
    3: "1.000;PantrySquare-Bold",
    4: "Pantry Square Bold",
    5: "Version 1.000",
    6: "PantrySquare-Bold",
    16: "Pantry Square",
    17: "Bold",
}
for record in face["name"].names:
    if record.nameID in names:
        record.string = names[record.nameID].encode(record.getEncoding())
face.save(folder / "PantrySquare-Bold.ttf")
