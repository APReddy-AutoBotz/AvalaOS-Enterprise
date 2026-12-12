// MADE UP FOR AVALA OS: PowerPoint files for the reader's tests (overnight plan of 12 to 13 December 2026, second chat,
// block 1), built when a test asks for one and never kept as a binary. The parts are those PowerPoint writes: the
// presentation with its slide list, each slide's shapes (title and body placeholders, text boxes, groups, tables), its
// speaker notes and its relationships. They hold no real content.
import { zip, type ZipEntry } from '../hostile/build.ts';
import { esc } from '../awkward/build.ts';

export interface MadeUpSlide {
  title?: string;
  /** Body paragraphs, in order. */
  body?: string[];
  /** A table, row by row. */
  table?: string[][];
  /** Speaker notes, paragraph by paragraph. */
  notes?: string[];
  hidden?: boolean;
  /** A chart or a SmartArt diagram on the slide, which the reader names and does not read. */
  chart?: boolean;
  /** Raw XML put in the slide's shape tree, for hostile cases. */
  raw?: string;
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const para = (text: string) => `<a:p><a:r><a:rPr lang="en-GB"/><a:t>${esc(text)}</a:t></a:r></a:p>`;
const shape = (id: number, ph: string | null, paras: string[]) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr>${ph ? `<p:ph type="${ph}"/>` : ''}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${paras.map(para).join('')}</p:txBody></p:sp>`;
const table = (rows: string[][]) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="90" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>${rows.map(r => `<a:tr h="370840">${r.map(c => `<a:tc><a:txBody><a:bodyPr/>${para(c)}</a:txBody></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
const chart = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="91" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId9"/></a:graphicData></a:graphic></p:graphicFrame>';

/** A slide part, as PowerPoint writes it. */
export function slideXml(s: MadeUpSlide): string {
  const tree = [
    s.title !== undefined ? shape(2, 'title', [s.title]) : '',
    s.body?.length ? shape(3, 'body', s.body) : '',
    s.table ? table(s.table) : '',
    s.chart ? chart : '',
    s.raw ?? '',
  ].join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}${s.hidden ? ' show="0"' : ''}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${tree}</p:spTree></p:cSld></p:sld>`;
}

/** The parts of a presentation: its slides listed in `order` (the slide list's order, not the parts' numbering). */
export function pptxParts(slides: MadeUpSlide[], order: number[] = slides.map((_, i) => i)): ZipEntry[] {
  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: '_rels/.rels', data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>' },
    { name: 'ppt/presentation.xml', data: `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${order.map((i, n) => `<p:sldId id="${256 + n}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst></p:presentation>` },
    { name: 'ppt/_rels/presentation.xml.rels', data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${slides.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>` },
  ];
  slides.forEach((s, i) => {
    entries.push({ name: `ppt/slides/slide${i + 1}.xml`, data: slideXml(s) });
    if (s.notes) {
      entries.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${i + 1}.xml"/></Relationships>` });
      entries.push({ name: `ppt/notesSlides/notesSlide${i + 1}.xml`, data: `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shape(2, 'sldImg', [])}${shape(3, 'body', s.notes)}${shape(4, 'sldNum', ['7'])}</p:spTree></p:cSld></p:notes>` });
    }
  });
  return entries;
}

/** A made-up presentation, as a .pptx file's bytes. */
export const pptx = (slides: MadeUpSlide[], order?: number[]) => zip(pptxParts(slides, order));
