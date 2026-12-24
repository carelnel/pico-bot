#!/usr/bin/env python3
"""Puts the single-part pictures on one sheet with their names. Used by pictures.sh."""
import os, sys
from PIL import Image, ImageDraw, ImageFont

folder, out = sys.argv[1], sys.argv[2]
items = [a.split('=', 1) for a in sys.argv[3:]]      # file=caption
cols, cell, pad = 4, 520, 56
rows = -(-len(items) // cols)
sheet = Image.new('RGB', (cols * cell, rows * (cell + pad)), (248, 248, 248))
draw = ImageDraw.Draw(sheet)
font = ImageFont.load_default(size=30)
for i, (f, cap) in enumerate(items):
    im = Image.open(os.path.join(folder, f + '.png')).convert('RGB').resize((cell, cell), Image.LANCZOS)
    x, y = (i % cols) * cell, (i // cols) * (cell + pad)
    sheet.paste(im, (x, y))
    w = draw.textlength(cap, font=font)
    draw.text((x + (cell - w) / 2, y + cell + 6), cap, fill=(40, 40, 40), font=font)
sheet.save(out)
