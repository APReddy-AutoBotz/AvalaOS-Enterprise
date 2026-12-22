# The homepage's pictures in the sizes they are shown (the 50-item check's item 43, 19 December 2026): a copy of each
# at 960 and 1,280 pixels wide beside the original, for the browser to choose from (domain/site/pictures.ts lists
# them; its test checks every copy is there at its width). Run from the repository's root after a picture changes:
#   python3 scripts/picture-sizes.py
#
# And the tour's pictures for a phone (22 December 2026): `name-narrow.webp`, the main content of each screen, cut from
# the product's own phone screen. The walk takes those screens at 390 wide, two pixels to one (`npx playwright test
# tour.spec.ts` writes test-results/screens/phone-<name>.png); PHONE says from which row down each is cut. Without the
# walk's screens the committed crops are left as they are.
import os
from PIL import Image

DIR = 'public/marketing/tour'
WIDTHS = (960, 1280)
SCREENS = 'test-results/screens'
NARROW = (780, 975)  # domain/site/pictures.ts, NARROW
PHONE = {
    'sources': 80, 'assessment': 205, 'process': 150, 'document-2': 180, 'document': 45,
    'flows': 412, 'work-items': 155, 'board': 90, 'board-item': 397, 'audit': 630,
}
for name, top in PHONE.items():
    screen = os.path.join(SCREENS, f'phone-{name}.png')
    if not os.path.exists(screen):
        print(f'{screen} is not there: {name}-narrow.webp left as it is')
        continue
    out = os.path.join(DIR, f'{name}-narrow.webp')
    im = Image.open(screen).convert('RGB')
    assert im.width == NARROW[0] and im.height >= top + NARROW[1], (name, im.size)
    im.crop((0, top, NARROW[0], top + NARROW[1])).save(out, 'WEBP', quality=82, method=6)
    print(out, NARROW, os.path.getsize(out))
for name in sorted(os.listdir(DIR)):
    base, ext = os.path.splitext(name)
    if ext != '.webp' or base.endswith('-narrow') or any(base.endswith(f'-{w}') for w in WIDTHS):
        continue
    im = Image.open(os.path.join(DIR, name))
    for w in WIDTHS:
        if im.width <= w:
            continue
        h = round(im.height * w / im.width)
        out = os.path.join(DIR, f'{base}-{w}.webp')
        im.resize((w, h), Image.LANCZOS).save(out, 'WEBP', quality=82, method=6)
        print(out, (w, h), os.path.getsize(out))
