// A company's Word template as Avala OS's Word files use it (block 4 of 12 December 2026). Made-up templates only
// (fixtures/wordTemplates.ts). The Word files themselves, at size, are built by bigWord.test.ts where the docx library
// is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readWordTemplate } from './branding.ts';
import { STYLES_WE_NAME, templateStyles } from './wordTemplate.ts';
import { KAVERI_STYLES, PLAIN_STYLES, RHEINWERK_STYLES, TEMPLATES, templateFile } from './fixtures/wordTemplates.ts';

/** Each paragraph style's id and whether it numbers itself. */
const paragraphStyles = (xml: string) => [...xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)]
  .filter(m => /w:type="paragraph"/.test(m[1]!)).map(m => ({ id: /w:styleId="([^"]*)"/.exec(m[1]!)![1]!, numbered: /<w:numPr\b/.test(m[2]!), basedOn: /<w:basedOn w:val="([^"]*)"/.exec(m[2]!)?.[1] ?? null }));
const balanced = (xml: string) => (xml.match(/<w:style\b/g) ?? []).length === (xml.match(/<\/w:style>/g) ?? []).length && xml.trimEnd().endsWith('</w:styles>');

test('each made-up template reads as a company\'s would: its styles, font, heading colour and headings', async () => {
  for (const t of TEMPLATES) {
    const r = await readWordTemplate(`${t.name}.dotx`, templateFile(t.styles, t.h1, t.h2));
    assert.equal(r.template.stylesXml, t.styles, t.name);
    assert.equal(r.font, t.font, t.name);
    assert.equal(r.accent, t.accent, `${t.name}: the heading colour is read only from a style with the id Heading1`);
    assert.deepEqual(r.template.headings.map(h => h.level), t.h1 === 'Normal' ? [] : [1, 2], t.name);
  }
});

test('headings that number themselves: their numbering is taken off, since our headings carry their numbers', () => {
  for (const styles of [KAVERI_STYLES, RHEINWERK_STYLES]) {
    assert.ok(paragraphStyles(styles).some(s => s.numbered), 'the template numbers its headings');
    const { xml, changes } = templateStyles(styles);
    assert.ok(changes.numberingTakenOff.length >= 2);
    assert.deepEqual(paragraphStyles(xml).filter(s => s.numbered), []);
    assert.ok(balanced(xml));
  }
  // Nothing else of a style changes: Kaveri's heading keeps its colour, size, spacing and outline level.
  const h1 = /<w:style[^>]*w:styleId="Heading1"[^>]*>[\s\S]*?<\/w:style>/.exec(templateStyles(KAVERI_STYLES).xml)![0];
  for (const kept of ['<w:color w:val="7A1F5C"/>', '<w:sz w:val="36"/>', '<w:spacing w:before="480" w:after="120"/>', '<w:outlineLvl w:val="0"/>', '<w:keepNext/>']) assert.ok(h1.includes(kept), kept);
  // And a template whose styles do not number themselves is left exactly as it is.
  assert.equal(templateStyles(PLAIN_STYLES.replace('</w:styles>', STYLES_WE_NAME.map(s => `<w:style w:type="paragraph" w:styleId="${s.id}"><w:name w:val="${s.name}"/></w:style>`).join('') + '</w:styles>')).changes.numberingTakenOff.length, 0);
});

test('a template in another language: the styles our file names are added, based on the template\'s own, so headings and the contents work', () => {
  const { xml, changes } = templateStyles(RHEINWERK_STYLES);
  assert.deepEqual(changes.added, [
    { id: 'Heading1', basedOn: 'berschrift1' }, { id: 'Heading2', basedOn: 'berschrift2' }, { id: 'Title', basedOn: 'Titel' }, { id: 'ListParagraph', basedOn: 'Standard' },
  ]);
  const styles = paragraphStyles(xml);
  for (const s of STYLES_WE_NAME) assert.ok(styles.some(x => x.id === s.id), s.id);
  // The added headings keep their outline level, which Word's contents reads.
  assert.match(/<w:style[^>]*w:styleId="Heading1"[^>]*>[\s\S]*?<\/w:style>/.exec(xml)![0], /<w:outlineLvl w:val="0"\/>/);
  assert.match(/<w:style[^>]*w:styleId="Heading2"[^>]*>[\s\S]*?<\/w:style>/.exec(xml)![0], /<w:outlineLvl w:val="1"\/>/);
  // Named apart, so the template's own "heading 1" keeps its name.
  assert.equal((xml.match(/<w:name w:val="heading 1"\/>/g) ?? []).length, 1);
  assert.ok(balanced(xml));
});

test('a template with almost nothing: our styles are added on its default paragraph style, with a look of their own', () => {
  const { xml, changes } = templateStyles(PLAIN_STYLES);
  assert.deepEqual(changes.added.map(a => [a.id, a.basedOn]), STYLES_WE_NAME.map(s => [s.id, 'Normal']));
  assert.match(/<w:style[^>]*w:styleId="Heading1"[^>]*>[\s\S]*?<\/w:style>/.exec(xml)![0], /<w:outlineLvl w:val="0"\/>[\s\S]*<w:b\/>/);
  assert.ok(balanced(xml));
});

test('the change is made once: a template already changed is left as it is', () => {
  for (const styles of [KAVERI_STYLES, RHEINWERK_STYLES, PLAIN_STYLES]) {
    const once = templateStyles(styles).xml;
    const twice = templateStyles(once);
    assert.equal(twice.xml, once);
    assert.deepEqual(twice.changes, { numberingTakenOff: [], added: [] });
  }
});
