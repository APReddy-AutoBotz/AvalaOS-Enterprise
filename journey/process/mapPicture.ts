// "Download PNG" and "Download SVG" on Flows (the overnight plan of 13 December 2026, third chat, block 3; kept open
// for the owner): the map in view, as drawn there, under its title. The SVG is the titled picture itself; the PNG is
// that picture drawn through a canvas at `pngScale`, on white. Rules in domain/flowchart/picture.ts.
import { pngScale, titledPicture } from '../../domain/flowchart/picture.ts';
import type { FlowPicture } from '../../domain/flowchart/svg.ts';

export function mapSvgBlob(p: Pick<FlowPicture, 'svg' | 'width' | 'height'>, title: string): Blob {
  return new Blob([titledPicture(p, title).svg], { type: 'image/svg+xml;charset=utf-8' });
}

export async function mapPngBlob(p: Pick<FlowPicture, 'svg' | 'width' | 'height'>, title: string): Promise<Blob> {
  const t = titledPicture(p, title);
  const url = URL.createObjectURL(new Blob([t.svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('The map could not be drawn as a picture.')); i.src = url; });
    const k = pngScale(t.width, t.height);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(t.width * k), height: Math.round(t.height * k) });
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('The map could not be drawn as a picture.');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(k, k); ctx.drawImage(img, 0, 0, t.width, t.height);
    return await new Promise<Blob>((ok, bad) => canvas.toBlob(b => (b ? ok(b) : bad(new Error('The map could not be drawn as a picture.'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
