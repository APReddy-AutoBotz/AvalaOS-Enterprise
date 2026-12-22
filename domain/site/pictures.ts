// The homepage's pictures in the sizes they are shown (the 50-item check's item 43, 19 December 2026). Each picture
// is 1,600 to 2,000 pixels wide and was sent whole wherever it showed, often at 600 to 1,000. Beside each original
// there is now a copy 960 and 1,280 pixels wide (scripts/picture-sizes.py, `npm run pictures`), and the page offers all three with the
// width it shows them at (`sizes`), so a browser fetches the smallest that is sharp on its screen. Every picture
// carries its width and height, so the page keeps its place while it loads. Pure: the test reads the files.

export const PICTURE_DIR = '/marketing/tour';
/** The widths of the smaller copies made of every picture wider than each. */
export const PICTURE_WIDTHS = [960, 1280] as const;

/** Every picture the homepage shows, with its width and height in pixels. */
export const PICTURES = {
  'ask': { w: 1600, h: 1173 },
  'assessment': { w: 2000, h: 1250 },
  'assessment-phone': { w: 780, h: 1688 },
  'audit': { w: 2000, h: 1250 },
  'board': { w: 2000, h: 1250 },
  'board-item': { w: 2000, h: 1250 },
  'document': { w: 2000, h: 1250 },
  'document-2': { w: 2000, h: 1250 },
  'flows': { w: 2000, h: 1250 },
  'motto-split': { w: 1800, h: 563 },
  'process': { w: 2000, h: 1250 },
  'reason-facts': { w: 1700, h: 1172 },
  'reason-people': { w: 1700, h: 963 },
  'reason-score': { w: 1700, h: 907 },
  'sources': { w: 2000, h: 1250 },
  'work-items': { w: 2000, h: 1250 },
} as const satisfies Record<string, { w: number; h: number }>;
export type PictureName = keyof typeof PICTURES;

/** The tour's pictures on a phone (22 December 2026): the main content of the same screen, cut from the product's own
 * phone screen, because a whole desktop screen 327 pixels wide cannot be read. Two pixels to one, as the phone shows it;
 * scripts/picture-sizes.py makes them all this size. */
export const NARROW = { w: 780, h: 975, media: '(max-width: 639px)' } as const;
export const narrowFile = (name: PictureName) => `/marketing/tour/${name}-narrow.webp`;

/** How wide each kind of picture shows, for the browser's choice (`sizes`). The tour zooms its pictures as they play
 * on a wide screen (to 1.1), so it asks for that much more; on a phone the pictures are shown whole (design review,
 * 20 December 2026). */
export const SHOWN = {
  hero: '(min-width: 1024px) 55vw, 100vw',
  tour: '(min-width: 1024px) 72vw, 100vw',
  reason: '(min-width: 640px) 55vw, 160vw',
  wide: '92vw',
  ask: '(min-width: 1024px) 46vw, 100vw',
  /** A tour picture opened larger: the dialog's width, and never under 1,100 pixels, so a phone gets a readable copy. */
  large: '(min-width: 1200px) 94vw, 1100px',
} as const;

// Written out in full so scripts/in-use.mjs sees the folder beside the names above.
export const pictureFile = (name: PictureName, width?: number) => width ? `/marketing/tour/${name}-${width}.webp` : `/marketing/tour/${name}.webp`;

/** What an <img> needs: the original as `src`, every size in `srcSet`, the width it shows at, and its own size. */
export function picture(name: PictureName, shown: keyof typeof SHOWN) {
  const { w, h } = PICTURES[name];
  const copies = PICTURE_WIDTHS.filter(x => x < w).map(x => `${pictureFile(name, x)} ${x}w`);
  return { src: pictureFile(name), srcSet: [...copies, `${pictureFile(name)} ${w}w`].join(', '), sizes: SHOWN[shown], width: w, height: h };
}
