# The homepage's pictures in the sizes they are shown (the 50-item check's item 43, 19 December 2026): a copy of each
# at 960 and 1,280 pixels wide beside the original, for the browser to choose from (domain/site/pictures.ts lists
# them; its test checks every copy is there at its width). Run from the repository's root after a picture changes:
#   python3 scripts/picture-sizes.py
import os
from PIL import Image

DIR = 'public/marketing/tour'
WIDTHS = (960, 1280)
for name in sorted(os.listdir(DIR)):
    base, ext = os.path.splitext(name)
    if ext != '.webp' or any(base.endswith(f'-{w}') for w in WIDTHS):
        continue
    im = Image.open(os.path.join(DIR, name))
    for w in WIDTHS:
        if im.width <= w:
            continue
        h = round(im.height * w / im.width)
        out = os.path.join(DIR, f'{base}-{w}.webp')
        im.resize((w, h), Image.LANCZOS).save(out, 'WEBP', quality=82, method=6)
        print(out, (w, h), os.path.getsize(out))
