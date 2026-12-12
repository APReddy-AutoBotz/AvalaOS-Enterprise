// A company's Word template, as Avala OS's Word files use it (third chat, block 4 of the review of 12 December 2026:
// documents at size with a company's Word template). The template's styles replace ours (`externalStyles` in
// docx.ts), but only its styles.xml is carried, never its numbering.xml, and our document names its styles by their
// ids. Two things then go wrong with real templates, found on made-up ones:
//   1. A heading style that numbers itself (w:numPr) points at a list of the template's that is not in our file. Word
//      then takes our own list of that number, so headings come out as bullets or "1." beside our own "2.1". Our
//      headings carry their numbers in their text, so a style's own numbering is taken off.
//   2. A template made in another language names its styles by other ids (German "berschrift1" for "heading 1"), so
//      "Heading1" is not there: headings fall back to plain text and the contents (Word's field over headings 1 and 2)
//      stays empty. A style our file names that the template lacks is added, based on the template's own style of the
//      same built-in name, else on its default paragraph style, so it keeps the template's font.
// Pure: text in, text out. Nothing here reads or keeps a file.

/** The paragraph styles our Word files name by id (docx.ts), with Word's built-in name and outline level. */
export const STYLES_WE_NAME: readonly { id: string; name: string; outline?: number; look: string }[] = [
  { id: 'Heading1', name: 'heading 1', outline: 0, look: '<w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr>' },
  { id: 'Heading2', name: 'heading 2', outline: 1, look: '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="25"/></w:rPr>' },
  { id: 'Title', name: 'Title', look: '<w:rPr><w:b/><w:sz w:val="60"/></w:rPr>' },
  { id: 'ListParagraph', name: 'List Paragraph', look: '<w:pPr><w:ind w:left="720"/></w:pPr>' },
];

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
const xmlAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

interface StyleInfo { id: string; name: string; type: string; isDefault: boolean }
function stylesOf(xml: string): StyleInfo[] {
  return [...xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)].map(m => {
    const nameTag = /<w:name\b[^>]*\/>/.exec(m[2]!)?.[0] ?? '';
    return { id: attr(m[1]!, 'w:styleId') ?? '', type: attr(m[1]!, 'w:type') ?? '', isDefault: /\bw:default="(1|true)"/.test(m[1]!), name: (attr(nameTag, 'w:val') ?? '').toLowerCase() };
  });
}

/** What was changed in the template's styles, for the test's report and the screens' notes. */
export interface TemplateChanges { numberingTakenOff: string[]; added: { id: string; basedOn: string | null }[] }

/** The template's styles.xml as our Word file uses it, with what was changed. */
export function templateStyles(stylesXml: string): { xml: string; changes: TemplateChanges } {
  const changes: TemplateChanges = { numberingTakenOff: [], added: [] };
  // 1. A paragraph style's own numbering, taken off.
  let xml = stylesXml.replace(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g, (whole, head: string, body: string) => {
    if (attr(head, 'w:type') !== 'paragraph' || !/<w:numPr\b/.test(body)) return whole;
    changes.numberingTakenOff.push(attr(head, 'w:styleId') ?? '');
    return `<w:style${head}>${body.replace(/<w:numPr\b[^>]*\/>|<w:numPr\b[^>]*>[\s\S]*?<\/w:numPr>/g, '')}</w:style>`;
  });
  // 2. The styles our file names that the template lacks.
  const styles = stylesOf(xml);
  const paragraph = styles.filter(s => s.type === 'paragraph');
  const base = paragraph.find(s => s.isDefault)?.id ?? paragraph.find(s => s.name === 'normal')?.id ?? null;
  const add: string[] = [];
  for (const want of STYLES_WE_NAME) {
    if (styles.some(s => s.id === want.id)) continue;
    const same = paragraph.find(s => s.name === want.name.toLowerCase());
    const basedOn = same?.id ?? base;
    changes.added.push({ id: want.id, basedOn });
    // Named apart from the template's own, so Word keeps both; based on it, so its look carries over.
    add.push(`<w:style w:type="paragraph" w:customStyle="1" w:styleId="${want.id}"><w:name w:val="${xmlAttr(`${want.name} (Avala OS)`)}"/>${basedOn ? `<w:basedOn w:val="${xmlAttr(basedOn)}"/>` : ''}${
      same ? (want.outline !== undefined ? `<w:pPr><w:outlineLvl w:val="${want.outline}"/></w:pPr>` : '') : want.look}</w:style>`);
  }
  if (add.length) xml = /<\/w:styles>\s*$/.test(xml) ? xml.replace(/<\/w:styles>\s*$/, `${add.join('')}</w:styles>`) : xml;
  return { xml, changes };
}
