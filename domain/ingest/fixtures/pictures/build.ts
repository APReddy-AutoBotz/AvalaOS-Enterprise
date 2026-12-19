// MADE UP FOR AVALA OS: Word and PowerPoint files with pictures in them, for the picture reader's tests (overnight plan 3
// of 13 December 2026, task 1), built when a test asks and never kept as a binary. The pictures are plain PNGs of a
// given size (a grey box on white): what they "say" is given by the test's stand-in, or, for the real engine, by a
// picture file in the fixtures. Nothing real is in them.
import { deflateSync } from 'node:zlib';
import { zip, type ZipEntry } from '../hostile/build.ts';
import { esc } from '../awkward/build.ts';
import { pptxParts, type MadeUpSlide } from '../pptx/build.ts';

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
const chunk = (type: string, data: Uint8Array) => { const td = new Uint8Array([...new TextEncoder().encode(type), ...data]); return new Uint8Array([...be32(data.length), ...td, ...be32(crc32(td))]); };

/** A PNG of `width` by `height` dots: white, with a grey box in the middle. Decodes in any browser. */
export function png(width: number, height: number): Uint8Array {
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = x > width / 4 && x < (3 * width) / 4 && y > height / 4 && y < (3 * height) / 4 ? 120 : 255;
  }
  const ihdr = new Uint8Array([...be32(width), ...be32(height), 8, 0, 0, 0, 0]);
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', ihdr), ...chunk('IDAT', deflateSync(raw)), ...chunk('IEND', new Uint8Array())]);
}

/** A picture placed in a document: its file's name in the package's media folder and its shown size in centimetres. */
export interface Placed { pic: string; widthCm?: number; heightCm?: number }
const EMU = 360_000;

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const ODR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawing = (rel: string, p: Placed, n: number) => `<w:r><w:drawing><wp:inline>${p.widthCm !== undefined ? `<wp:extent cx="${Math.round(p.widthCm * EMU)}" cy="${Math.round((p.heightCm ?? 1) * EMU)}"/>` : ''}<wp:docPr id="${n}" name="Picture ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${p.pic}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

/**
 * A Word document of paragraphs and pictures, in order: a string is a paragraph (a "# " start makes it a heading), a
 * `Placed` a picture in a paragraph of its own. `media` holds each picture file's bytes by name.
 */
export function wordWithPictures(blocks: (string | Placed)[], media: Record<string, Uint8Array>): Uint8Array {
  const names = Object.keys(media);
  const rel = (name: string) => `rIdM${names.indexOf(name) + 1}`;
  const body = blocks.map((x, i) => typeof x === 'string'
    ? (x.startsWith('# ') ? `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${esc(x.slice(2))}</w:t></w:r></w:p>` : `<w:p><w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r></w:p>`)
    : `<w:p>${drawing(rel(x.pic), x, i + 1)}</w:p>`).join('');
  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="emf" ContentType="image/x-emf"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0"?><Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${ODR}/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>` },
    { name: 'word/styles.xml', data: `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0"?><Relationships xmlns="${REL}"><Relationship Id="rIdS" Type="${ODR}/styles" Target="styles.xml"/>${names.map(n => `<Relationship Id="${rel(n)}" Type="${ODR}/image" Target="media/${n}"/>`).join('')}</Relationships>` },
    ...names.map(n => ({ name: `word/media/${n}`, data: media[n]!, method: 0 as const })),
  ];
  return zip(entries);
}

/** A presentation whose slides may hold pictures, each placed at the given size. */
export function pptxWithPictures(slides: (MadeUpSlide & { pictures?: Placed[] })[], media: Record<string, Uint8Array>): Uint8Array {
  const names = Object.keys(media);
  const pic = (p: Placed, n: number) => `<p:pic><p:nvPicPr><p:cNvPr id="${100 + n}" name="Picture ${n}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdM${names.indexOf(p.pic) + 1}"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round((p.widthCm ?? 10) * EMU)}" cy="${Math.round((p.heightCm ?? 6) * EMU)}"/></a:xfrm></p:spPr></p:pic>`;
  const entries = pptxParts(slides.map(s => ({ ...s, raw: `${s.raw ?? ''}${(s.pictures ?? []).map(pic).join('')}` })));
  slides.forEach((s, i) => {
    if (!s.pictures?.length) return;
    const relsName = `ppt/slides/_rels/slide${i + 1}.xml.rels`;
    const existing = entries.find(e => e.name === relsName);
    const mediaRels = names.map((n, k) => `<Relationship Id="rIdM${k + 1}" Type="${ODR}/image" Target="../media/${n}"/>`).join('');
    if (existing) existing.data = String(existing.data).replace('</Relationships>', `${mediaRels}</Relationships>`);
    else entries.push({ name: relsName, data: `<?xml version="1.0"?><Relationships xmlns="${REL}">${mediaRels}</Relationships>` });
  });
  for (const n of names) entries.push({ name: `ppt/media/${n}`, data: media[n]!, method: 0 });
  return zip(entries);
}
