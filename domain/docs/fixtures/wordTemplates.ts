// Made-up company Word templates for the tests of block 4 of 12 December 2026 (documents at size with a company's
// Word template). Each is made up for Avala OS; none is copied from a real company's file. They hold what real
// templates hold that matters to us: styles in another language's ids, headings that number themselves, many styles,
// and one with almost nothing.
import { zipStored } from '../../flowchart/fixtures/visio/build.ts';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const head = (fonts: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${fonts}<w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>`;
const latent = `<w:latentStyles w:defLockedState="0" w:count="376">${Array.from({ length: 40 }, (_, i) => `<w:lsdException w:name="made-up latent ${i}" w:uiPriority="${i}"/>`).join('')}</w:latentStyles>`;
const numbered = (lvl: number) => `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="1"/></w:numPr>`;

/** "Made-up Kaveri Components": English ids, headings that number themselves, a bullet style that does too, 150 more styles. */
export const KAVERI_STYLES = head('<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>') + latent
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${numbered(0)}<w:spacing w:before="480" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="7A1F5C"/><w:sz w:val="36"/></w:rPr></w:style>`
  + `<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${numbered(1)}<w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="7A1F5C"/><w:sz w:val="28"/></w:rPr></w:style>`
  + '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:sz w:val="56"/><w:color w:val="7A1F5C"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>'
  + `<w:style w:type="paragraph" w:styleId="MadeUpBullet"><w:name w:val="Made-up bullet"/><w:basedOn w:val="Normal"/><w:pPr>${numbered(0)}</w:pPr></w:style>`
  + '<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/></w:style>'
  + '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>'
  + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/></w:tblPr></w:style>'
  + '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/></w:style>'
  + Array.from({ length: 150 }, (_, i) => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="MadeUp${i}"><w:name w:val="Made-up style ${i}"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="${(0x100000 + i * 997).toString(16).toUpperCase()}"/></w:rPr></w:style>`).join('')
  + '</w:styles>';

/** "Made-up Rheinwerk GmbH": a template made in German, so its styles have German ids; headings number themselves; no list style. */
export const RHEINWERK_STYLES = head('<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>')
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + `<w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/><w:basedOn w:val="Standard"/><w:next w:val="Standard"/><w:pPr>${numbered(0)}<w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="32"/></w:rPr></w:style>`
  + `<w:style w:type="paragraph" w:styleId="berschrift2"><w:name w:val="heading 2"/><w:basedOn w:val="Standard"/><w:next w:val="Standard"/><w:pPr>${numbered(1)}<w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>`
  + '<w:style w:type="paragraph" w:styleId="Titel"><w:name w:val="Title"/><w:basedOn w:val="Standard"/><w:rPr><w:sz w:val="52"/></w:rPr></w:style>'
  + '</w:styles>';

/** "Made-up Plain Co": only a default paragraph style; no headings, no title. */
export const PLAIN_STYLES = head('<w:rFonts w:ascii="Verdana" w:hAnsi="Verdana"/>')
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + '</w:styles>';

/** The template's own document: a cover and headings in its own styles, made up. */
const documentXml = (h1: string, h2: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>`
  + `<w:p><w:pPr><w:pStyle w:val="${h1}"/></w:pPr><w:r><w:t>Made-up purpose</w:t></w:r></w:p>`
  + `<w:p><w:pPr><w:pStyle w:val="${h2}"/></w:pPr><w:r><w:t>Made-up scope</w:t></w:r></w:p>`
  + '<w:p><w:r><w:t>Made up for Avala OS.</w:t></w:r></w:p></w:body></w:document>';

/** A .dotx of the template's styles, as a company would upload it. */
export function templateFile(styles: string, h1 = 'Heading1', h2 = 'Heading2'): Uint8Array {
  return zipStored([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml"/></Types>'],
    ['word/document.xml', documentXml(h1, h2)],
    ['word/styles.xml', styles],
  ]);
}

export const TEMPLATES = [
  { name: 'Made-up Kaveri Components', styles: KAVERI_STYLES, h1: 'Heading1', h2: 'Heading2', font: 'Georgia', accent: '7A1F5C' },
  { name: 'Made-up Rheinwerk GmbH', styles: RHEINWERK_STYLES, h1: 'berschrift1', h2: 'berschrift2', font: 'Arial', accent: null },
  { name: 'Made-up Plain Co', styles: PLAIN_STYLES, h1: 'Normal', h2: 'Normal', font: 'Verdana', accent: null },
] as const;
