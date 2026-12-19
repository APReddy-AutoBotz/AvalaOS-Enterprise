// PowerPoint .pptx (overnight plan of 12 to 13 December 2026, second chat, block 1; kept open for the owner): the slides
// in the presentation's own order, each with its title, its text, its tables row by row and its speaker notes. Every
// passage says its slide ("Slide 3: Title", or "Slide 3: Title, speaker notes"). A hidden slide is named by its number,
// not read as shown. Charts and SmartArt diagrams are named, not read. Macros are never run. The parts come through the zip reader,
// so #447's limits hold: the archive's budget, each part's size, XML whole and at most 1,000 deep.
import { attr, openZip, xmlUnescape } from '../zip.ts';
import { SegmentBuilder, type IngestSegment } from '../segment.ts';
import { READER_WORDS } from './words.ts';
import type { Picture } from '../pictures.ts';

// Each pattern stops at its own closing tag and never matches a self-closing one (`(?<!\/)>`): the parts are whole XML
// by then (`checkXml`), so each search ends at the next closing tag of its kind.
const SHAPES = /<p:sp(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/p:sp>|<p:graphicFrame(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/p:graphicFrame>/g;
const PARAS = /<a:p(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/a:p>/g;
const RUNS = /<a:t(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/a:t>|<a:br(?:\s[^>]*)?\/>/g;
const ROWS = /<a:tr(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/a:tr>/g;
// A picture on a slide (alone or in a group): its file by relationship, its shown size in EMU.
const PICS = /<p:pic(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/p:pic>/g;
const CELLS = /<a:tc(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/a:tc>|<a:tc(?:\s[^>]*)?\/>/g;

/** A paragraph's words, line breaks kept. */
const words = (para: string) => [...para.matchAll(RUNS)].map(m => (m[0].startsWith('<a:br') ? '\n' : xmlUnescape(m[1] ?? ''))).join('').trim();
/** A text body's paragraphs, empty ones left out. */
const paragraphs = (xml: string) => [...xml.matchAll(PARAS)].map(m => words(m[1] ?? '')).filter(Boolean);
/** A placeholder's type: title, body, sldNum and the like; '' for a shape that is not a placeholder. */
const placeholder = (shape: string) => { const ph = /<p:ph\b[^>]*>/.exec(shape)?.[0]; return ph ? attr(ph, 'type') ?? 'body' : ''; };
const isTitle = (shape: string) => ['title', 'ctrTitle'].includes(placeholder(shape));

/** The part a relationship's target names, from the folder of the part that names it. */
function resolve(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

const relsOf = (xml: string | null) => [...(xml ?? '').matchAll(/<Relationship\b[^>]*>/g)].map(m => ({ id: attr(m[0], 'Id') ?? '', type: attr(m[0], 'Type') ?? '', target: attr(m[0], 'Target') ?? '' }));
const relsPath = (part: string) => { const i = part.lastIndexOf('/'); return `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`; };

export async function parsePptx(bytes: Uint8Array, sourceId: string, opts: { pictures?: boolean } = {}): Promise<{ segments: IngestSegment[]; warnings: string[]; /** With `pictures: true`: each picture with its bytes and its place. */ found?: Picture[] }> {
  const zip = openZip(bytes);
  const presentation = await zip.readText('ppt/presentation.xml');
  if (presentation === null) throw new Error('This file has no PowerPoint presentation.');
  const rels = relsOf(await zip.readText('ppt/_rels/presentation.xml.rels'));
  const target = new Map(rels.map(r => [r.id, r.target]));
  // The presentation's own order: its slide list, not the parts' numbers.
  const slideParts = [...presentation.matchAll(/<p:sldId\b[^>]*>/g)]
    .map(m => attr(m[0], 'r:id'))
    .map(id => (id ? target.get(id) : undefined))
    .filter((t): t is string => Boolean(t))
    .map(t => resolve('ppt/presentation.xml', t));

  const b = new SegmentBuilder(sourceId);
  const warnings: string[] = [];
  const hidden: number[] = [];
  const unread: number[] = [];
  const found: Picture[] = [];
  for (const [i, part] of slideParts.entries()) {
    const n = i + 1;
    const xml = await zip.readText(part);
    if (xml === null) continue;
    const shapes = [...xml.matchAll(SHAPES)].map(m => ({ sp: m[1] !== undefined ? m[0] : null, frame: m[2] !== undefined ? m[0] : null }));
    const titleShape = shapes.find(s => s.sp && isTitle(s.sp));
    const title = titleShape?.sp ? paragraphs(titleShape.sp).join(' ').replace(/\s+/g, ' ').trim() : '';
    const where = title ? `Slide ${n}: ${title}` : `Slide ${n}`;
    // A hidden slide is named with its title, and none of it is read as if it were shown.
    if (/<p:sld\b[^>]*\bshow="(0|false)"/.test(xml)) { hidden.push(n); continue; }

    if (title) b.add('heading', title, { heading: where }, 2);
    for (const s of shapes) {
      if (s.sp) {
        if (s === titleShape) continue;
        const type = placeholder(s.sp);
        // The slide number, the date and the footer repeat on every slide: not the slide's words.
        if (['sldNum', 'dt', 'ftr', 'hdr'].includes(type)) continue;
        for (const text of paragraphs(s.sp)) b.add('paragraph', text, { heading: where });
      } else if (s.frame) {
        if (/<a:tbl\b/.test(s.frame)) {
          for (const row of s.frame.matchAll(ROWS)) {
            const cells = [...(row[1] ?? '').matchAll(CELLS)].map(c => paragraphs(c[1] ?? '').join(' '));
            if (cells.some(Boolean)) b.add('table_row', cells.join(' | '), { heading: where });
          }
        } else if (/drawingml\/2006\/(chart|diagram)/.test(s.frame)) unread.push(n);
      }
    }
    const slideRels = relsOf(await zip.readText(relsPath(part)));
    // The slide's pictures, after its own words and before its notes (domain/ingest/pictures.ts). A layout's or a
    // master's picture (a logo on every slide) is not the slide's and is not read.
    if (opts.pictures) {
      for (const m of xml.matchAll(PICS)) {
        const rel = attr(/<a:blip\b[^>]*>/.exec(m[0])?.[0] ?? '', 'r:embed');
        const target = rel ? slideRels.find(r => r.id === rel)?.target : undefined;
        if (!target || /^https?:/i.test(target)) continue;
        const media = resolve(part, target);
        const bytesOf = await zip.read(media);
        if (!bytesOf) continue;
        const ext = /<a:ext\b[^>]*>/.exec(m[0])?.[0];
        const cx = ext ? Number(attr(ext, 'cx')) : NaN, cy = ext ? Number(attr(ext, 'cy')) : NaN;
        found.push({ part: media, after: b.segments.length, at: { heading: where }, bytes: bytesOf, ...(Number.isFinite(cx) && Number.isFinite(cy) ? { cx, cy } : {}) });
      }
    }
    // Speaker notes: the notes page's body, after the slide's own words.
    const notesRel = slideRels.find(r => r.type.endsWith('/notesSlide'));
    if (notesRel) {
      const notes = await zip.readText(resolve(part, notesRel.target));
      if (notes) {
        for (const m of notes.matchAll(SHAPES)) {
          if (!m[1] || placeholder(m[0]) !== 'body') continue;
          for (const text of paragraphs(m[0])) b.add('paragraph', text, { heading: `${where}, speaker notes` });
        }
      }
    }
  }
  if (hidden.length) warnings.push(READER_WORDS.hiddenSlides(hidden));
  if (unread.length) warnings.push(READER_WORDS.slideCharts([...new Set(unread)]));
  if (!slideParts.length) warnings.push(READER_WORDS.noSlides);
  return { segments: b.segments, warnings, ...(opts.pictures ? { found } : {}) };
}
