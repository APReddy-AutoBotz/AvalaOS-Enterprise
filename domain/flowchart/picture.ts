// A map as a picture to download, for slides and documents (the overnight plan of 13 December 2026, third chat, block
// 3; kept open for the owner, rule 25): the same picture as on Flows (`flowPicture`), whole, under a band with the
// map's title ("As-Is map of …"), as an SVG file, or as a PNG drawn at a size that prints sharp on a slide. The PNG is
// drawn by the browser (journey/process/mapPicture.ts); the sizes and the titled picture are worked out here. Pure.
import type { FlowPicture } from './svg.ts';

/** The band above the map that carries its title. */
export const TITLE_BAND = 44;
/** A slide at about 180 dots an inch is 2,400 pixels wide: the PNG's longer side reaches it when the canvas allows. */
export const SLIDE_PIXELS = 2400;
/** What a browser's canvas can hold: a side and an area, kept well inside every current browser's limit. */
export const CANVAS_LIMITS = { side: 16000, area: 60_000_000 } as const;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The title as one line that fits the picture's width, with the whole title on hover. */
export function titleLine(title: string, width: number): string {
  const room = Math.max(12, Math.floor((width - 24) / 8.2));
  return title.length <= room ? title : `${title.slice(0, room - 1).trimEnd()}…`;
}

/** The map under its title band: a picture of its own, the map's drawing untouched inside it. */
export function titledPicture(p: Pick<FlowPicture, 'svg' | 'width' | 'height'>, title: string): { svg: string; width: number; height: number } {
  const width = p.width, height = p.height + TITLE_BAND;
  // The map's own picture goes in as it is drawn on Flows, below the band.
  const inner = p.svg.replace(/^<svg\b/, `<svg x="0" y="${TITLE_BAND}"`);
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Segoe UI, Calibri, Arial, sans-serif" role="img" aria-label="${esc(title)}">`,
    `<title>${esc(title)}</title>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<text x="12" y="${Math.round(TITLE_BAND / 2 + 6)}" font-size="16" font-weight="600" fill="#002C4B">${esc(titleLine(title, width))}</text>`,
    inner,
    '</svg>',
  ].join('');
  return { svg, width, height };
}

/**
 * How many pixels to the picture's unit for the PNG: at least twice, and enough for the longer side to reach a slide's
 * width, but never more than the canvas can hold. A very large map is drawn smaller rather than not at all.
 */
export function pngScale(width: number, height: number): number {
  const longest = Math.max(width, height, 1);
  const want = Math.max(2, SLIDE_PIXELS / longest);
  const fit = Math.min(CANVAS_LIMITS.side / longest, Math.sqrt(CANVAS_LIMITS.area / Math.max(1, width * height)));
  return Math.max(0.1, Math.min(want, fit));
}

/** The file's name: "{process} - As-Is map.png", without characters a file name cannot hold. */
export const pictureFileName = (process: string, map: string, ext: 'png' | 'svg'): string =>
  `${process.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)} - ${map}.${ext}`;
