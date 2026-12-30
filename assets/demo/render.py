#!/usr/bin/env python3
"""Draws the README's terminal pictures from the text files beside this script.

    python3 assets/demo/render.py        (needs Pillow: pip install pillow)

kensho-demo.txt becomes kensho-demo.gif, an animation. Each steps/<name>.txt becomes
steps/<name>.png. See README.md in this folder for what the text is taken from.
"""
import glob
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
BACK, TEXT, DIM, BRIGHT = "#0d1117", "#c9d1d9", "#8b949e", "#ffffff"
GOOD, BAD, NOTE = "#3fb950", "#ff7b72", "#d29922"
SIZE, LINE, PAD = 16, 24, 28
FONTS = [
    ("/System/Library/Fonts/Menlo.ttc", 0, 1),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 0, 0),
    ("C:/Windows/Fonts/consola.ttf", 0, 0),
]


def fonts():
    """(regular, bold) of the first monospace font found on this computer."""
    for path, regular, bold in FONTS:
        if os.path.exists(path):
            both = [ImageFont.truetype(path, SIZE, index=i) for i in (regular, bold)]
            if path.endswith("DejaVuSansMono.ttf"):
                both[1] = ImageFont.truetype(path.replace("Mono.ttf", "Mono-Bold.ttf"), SIZE)
            return both
    sys.exit("no monospace font found: add one to FONTS in render.py")


REGULAR, BOLD = fonts()
CHAR = REGULAR.getlength("M")


def paint(line):
    """[(text, colour, bold)] for one line, by what kind of line it is."""
    if line.startswith("> "):
        return [(line, BRIGHT, True)]
    if line.startswith("# "):
        return [(line[2:], NOTE, True)]
    if line.startswith("● "):
        call = re.match(r"^● ([\w:-]+)(\(.*?\))(\s{2,}.*)?$", line)
        if not call:
            return [("● ", BRIGHT, False), (line[2:], TEXT, False)]
        return [("● ", BRIGHT, False), (call[1], BRIGHT, True), (call[2] + (call[3] or ""), DIM, False)]
    body = line.strip()
    indent = line[: len(line) - len(line.lstrip())]
    if body.startswith(("FAILED", "Received:")):
        return [(line, BAD, False)]
    if re.match(r"^(└ )?(created|added|Everything is ready|\d+ of \d+ tests prove|Expected:)", body):
        return [(line, GOOD, False)]
    if re.match(r"^(└ )?(warning|next:|\d+ passed|approve )", body):
        return [(line, NOTE, False)]
    if body.startswith("└") or indent and not line.startswith("  " + body[:1].upper()):
        return [(line, DIM, False)]
    return [(line, TEXT, False)]


def draw(lines, width, height):
    """A picture of these lines. A line may be a list of spans already painted."""
    image = Image.new("RGB", (width, height), BACK)
    pen = ImageDraw.Draw(image)
    for row, line in enumerate(lines):
        x = PAD
        for text, colour, bold in line if isinstance(line, list) else paint(line):
            pen.text((x, PAD + row * LINE), text, fill=colour, font=BOLD if bold else REGULAR)
            x += CHAR * len(text)
    return image


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read().rstrip("\n").split("\n")


def still(path):
    lines = read(path)
    width = int(max(len(l) for l in lines) * CHAR) + PAD * 2
    out = path[:-4] + ".png"
    draw(lines, width, len(lines) * LINE + PAD * 2 - (LINE - SIZE)).save(out, optimize=True)
    return out


def pause(line):
    """Milliseconds the animation waits after showing a line."""
    if line.startswith("● Agent"):
        return 1100
    if line.startswith(("● ", "# ")):
        return 800
    return 350 if line.strip() else 150


def animation(path, rows=22):
    lines = read(path)
    width = int(max(len(l) for l in lines) * CHAR) + PAD * 2
    height = rows * LINE + PAD * 2
    frames, waits, shown = [], [], []

    def frame(extra, wait):
        visible = (shown + extra)[-rows:]
        frames.append(draw(visible, width, height).quantize(colors=128, dither=Image.Dither.NONE))
        waits.append(wait)

    for line in lines:
        if line.startswith("> "):
            # What the user types appears a few letters at a time.
            for end in range(2, len(line) + 1, 3):
                frame([[(line[:end] + "▌", BRIGHT, True)]], 60)
            frame([line], 600)
        else:
            frame([line], pause(line))
        shown.append(line)
    waits[-1] = 5000
    out = path[:-4] + ".gif"
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=waits, loop=0, optimize=True)
    return out


if __name__ == "__main__":
    made = [animation(os.path.join(HERE, "kensho-demo.txt"))]
    made += [still(p) for p in sorted(glob.glob(os.path.join(HERE, "steps", "*.txt")))]
    for path in made:
        print("wrote", os.path.relpath(path), os.path.getsize(path) // 1024, "KB")
