// A tall map in a Word file, page by page (round 2 of the night of 11 to 12 December 2026, third chat, block 1).
// A map of a big process (150 steps) is about 18,000 pixels tall. Squeezed onto one page it was drawn at a twentieth of
// its size, which nobody can read, and at twice its size for sharpness the picture was taller than a browser can draw
// (32,767 pixels), so Word got no map at all. Instead the map is cut into slices, each a page high at the scale that
// fits the page's width, and each cut falls between shapes and their words, never through them. Pure.

/** The room Word gives a picture: the text width, and a page's height less its caption. */
export const WORD_PAGE = { width: 620, height: 820 } as const;

/**
 * How much larger than the map a picture of it is drawn, for sharpness in print. A map that fits a page keeps twice,
 * as before; a map cut into page slices is drawn at one and a half times (round 3 of 11 to 12 December 2026): a big
 * process's PDD at twice was 5.9 MB, nearly all pictures.
 */
export const pictureScale = (slices: number) => (slices > 1 ? 1.5 : 2);

/** Where a slice starts and how tall it is, in the map's own pixels. */
export interface Slice { top: number; height: number }

const num = (s: string | undefined) => (s === undefined ? NaN : Number(s));

/**
 * The bands the map's shapes and words take up from top to bottom, read from the picture Avala OS draws
 * (domain/flowchart/svg.ts): a step's box, an event's circle, a decision's diamond, and every line of text.
 */
export function shapeBands(svg: string): [number, number][] {
  const bands: [number, number][] = [];
  for (const m of svg.matchAll(/<rect\b[^>]*?\by="([\d.]+)"[^>]*?\bheight="([\d.]+)"[^>]*\brx="[\d.]+"/g)) bands.push([num(m[1]), num(m[1]) + num(m[2])]);
  for (const m of svg.matchAll(/<circle\b[^>]*?\bcy="([\d.]+)"[^>]*?\br="([\d.]+)"/g)) bands.push([num(m[1]) - num(m[2]), num(m[1]) + num(m[2])]);
  // A diamond: from its top point down twice the distance to its right point.
  for (const m of svg.matchAll(/<path d="M[\d.]+,([\d.]+) L[\d.]+,([\d.]+) L[\d.]+,[\d.]+ L[\d.]+,[\d.]+ Z"/g)) bands.push([num(m[1]), num(m[1]) + 2 * (num(m[2]) - num(m[1]))]);
  // Text: a line from its baseline up about one font size; lines below it in the same element, 11 pixels each.
  for (const m of svg.matchAll(/<text\b[^>]*?\by="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g)) {
    const lines = Math.max(1, (m[2]!.match(/<tspan\b/g) ?? []).length);
    bands.push([num(m[1]) - 12, num(m[1]) + 4 + (lines - 1) * 11]);
  }
  return bands.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)).sort((x, y) => x[0] - y[0]);
}

/** The scale a map is drawn at in Word: its width fits the text width, and it is never enlarged. */
export const wordScale = (width: number) => Math.min(1, WORD_PAGE.width / width);

/**
 * The slices a map is cut into for Word. A map that fits one page at its scale is one slice, as before. Otherwise
 * each slice is as tall as a page allows and ends at the lowest point above that which no shape or word crosses;
 * where there is none (a page with no gap), the page's height.
 */
export function figureSlices(f: { svg: string; width: number; height: number }): Slice[] {
  const pageH = Math.floor(WORD_PAGE.height / wordScale(f.width));
  if (f.height <= pageH) return [{ top: 0, height: f.height }];
  const bands = shapeBands(f.svg);
  const crossed = (y: number) => bands.some(([a, b]) => a < y && y < b);
  const out: Slice[] = [];
  let top = 0;
  while (top < f.height) {
    if (f.height - top <= pageH) { out.push({ top, height: f.height - top }); break; }
    let cut = top + pageH;
    // The lowest clear line in the lower half of the page, so a slice is never nearly empty.
    while (cut > top + pageH / 2 && crossed(cut)) cut--;
    if (crossed(cut)) cut = top + pageH;
    out.push({ top, height: cut - top });
    top = cut;
  }
  return out;
}
