// PowerPoint files as sources (overnight plan of 12 to 13 December 2026, second chat, block 1; kept open for the owner).
// The files are made up and built when the test runs (fixtures/pptx/build.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { READER_WORDS } from './parsers/words.ts';
import { LIMIT_WORDS } from './limits.ts';
import { locatorLabel, type ParseResult } from './segment.ts';
import { pptx, pptxParts, slideXml, type MadeUpSlide } from './fixtures/pptx/build.ts';
import { zip, nestedXml, cutShort } from './fixtures/hostile/build.ts';

const read = (bytes: Uint8Array, name = 'made-up-refunds.pptx') => parseFile({ name, bytes, sourceId: 'doc-1' });
const ok = (r: ParseResult) => { assert.equal(r.status, 'ok', String((r as { message?: string }).message ?? '')); return r as Extract<ParseResult, { status: 'ok' }>; };

const DECK: MadeUpSlide[] = [
  { title: 'Made-up refunds: how it works today', body: ['A customer asks for a refund by email.', 'The agent checks the order in the shop system.'], notes: ['Say that most refunds are under 50 euros.'] },
  { title: 'Who does what', table: [['Step', 'Who', 'System'], ['Check the order', 'Service agent', 'Shop admin'], ['Pay the refund', 'Finance clerk', 'Made-up Ledger']] },
  { title: 'Draft ideas', body: ['Made-up: a robot could pay small refunds.'], hidden: true, notes: ['Not for the customer.'] },
  { title: 'Numbers', body: ['About 400 refunds a month.'], chart: true },
  { body: ['A slide with no title: the closing words.'] },
];

test('slides in the presentation\'s order, each passage saying its slide; titles, text, table rows and speaker notes', async () => {
  // The slide list orders them 2, 1, 4, 3, 5 though the parts are numbered 1 to 5.
  const r = ok(await read(pptx(DECK, [1, 0, 3, 2, 4])));
  assert.equal(r.format, 'pptx');
  assert.deepEqual(r.segments.map(s => [s.kind, s.locator.heading, s.text]), [
    ['heading', 'Slide 1: Who does what', 'Who does what'],
    ['table_row', 'Slide 1: Who does what', 'Step | Who | System'],
    ['table_row', 'Slide 1: Who does what', 'Check the order | Service agent | Shop admin'],
    ['table_row', 'Slide 1: Who does what', 'Pay the refund | Finance clerk | Made-up Ledger'],
    ['heading', 'Slide 2: Made-up refunds: how it works today', 'Made-up refunds: how it works today'],
    ['paragraph', 'Slide 2: Made-up refunds: how it works today', 'A customer asks for a refund by email.'],
    ['paragraph', 'Slide 2: Made-up refunds: how it works today', 'The agent checks the order in the shop system.'],
    ['paragraph', 'Slide 2: Made-up refunds: how it works today, speaker notes', 'Say that most refunds are under 50 euros.'],
    ['heading', 'Slide 3: Numbers', 'Numbers'],
    ['paragraph', 'Slide 3: Numbers', 'About 400 refunds a month.'],
    ['paragraph', 'Slide 5', 'A slide with no title: the closing words.'],
  ]);
  // Every passage's label says its slide.
  for (const s of r.segments) assert.match(locatorLabel(s.locator), /^Slide \d+/);
  // The hidden slide (fourth in the list) is named by its number and none of it read, notes included; the chart named.
  assert.deepEqual(r.warnings, [READER_WORDS.hiddenSlides([4]), READER_WORDS.slideCharts([3])]);
  assert.equal(READER_WORDS.hiddenSlides([4]), 'Slide 4 is hidden in the presentation, so it was not read.');
  assert.equal(READER_WORDS.hiddenSlides([2, 4, 7]), 'Slides 2, 4 and 7 are hidden in the presentation, so they were not read.');
  assert.ok(!r.segments.some(s => /robot|customer\./.test(s.text) && /Draft/.test(String(s.locator.heading))));
});

test('groups, a text box, line breaks, a slide number and an empty paragraph; a .pptm reads the same', async () => {
  const raw = '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
    + '<p:sp><p:nvSpPr><p:cNvPr id="21" name="Box"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>First line</a:t></a:r><a:br/><a:r><a:t>second line &amp; more</a:t></a:r></a:p><a:p/></p:txBody></p:sp></p:grpSp>'
    + '<p:sp><p:nvSpPr><p:cNvPr id="22" name="Num"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>7</a:t></a:r></a:p></p:txBody></p:sp>';
  const r = ok(await read(pptx([{ title: 'Made-up title', raw }])));
  assert.deepEqual(r.segments.map(s => s.text), ['Made-up title', 'First line\nsecond line & more']);
  const m = ok(await read(pptx([{ title: 'Made-up title', raw }]), 'made-up.pptm'));
  assert.deepEqual(m.segments.map(s => s.text), r.segments.map(s => s.text));
});

test('a presentation with no words says so; one with no slides too', async () => {
  const empty = await read(pptx([{ chart: true }]));
  assert.deepEqual([empty.status, (empty as { message: string }).message], ['empty', READER_WORDS.noSlideText]);
  const none = await read(pptx([]));
  assert.equal(none.status, 'empty');
});

test('hostile PowerPoint files end in plain words, within #447\'s limits', async () => {
  const deck = pptx(DECK);
  const cases: [string, Uint8Array, string, RegExp | string][] = [
    ['cut short', cutShort(deck), 'error', LIMIT_WORDS.damaged('a PowerPoint presentation')],
    ['random bytes', new Uint8Array(4096).map((_, i) => (i * 7919) % 251), 'error', LIMIT_WORDS.damaged('a PowerPoint presentation')],
    ['a text file renamed', new TextEncoder().encode('Made-up words, not a presentation.'), 'error', LIMIT_WORDS.damaged('a PowerPoint presentation')],
    ['a slide that unpacks to 100 MB', zip(pptxParts([{ title: 'Made-up' }]).map(e => (e.name === 'ppt/slides/slide1.xml' ? { ...e, data: slideXml({ title: 'Made-up', raw: `<!--${' '.repeat(100 * 1024 * 1024)}-->` }) } : e))), 'unsupported', /unpacks to far more than its own size/],
    ['groups nested 2,000 deep', pptx([{ title: 'Made-up', raw: nestedXml('p:grpSp', 2000) }]), 'unsupported', /nests its parts more than 1,000 deep/],
    ['a slide never closed', zip(pptxParts([{ title: 'Made-up' }]).map(e => (e.name === 'ppt/slides/slide1.xml' ? { ...e, data: slideXml({ title: 'Made-up' }).replace('</p:sld>', '') } : e))), 'error', LIMIT_WORDS.damaged('a PowerPoint presentation')],
    ['no presentation part', zip([{ name: '[Content_Types].xml', data: '<Types/>' }]), 'error', LIMIT_WORDS.damaged('a PowerPoint presentation')],
    ['six thousand passages', pptx([{ title: 'Made-up', body: Array.from({ length: 6000 }, (_, i) => `Made-up line ${i}.`) }]), 'unsupported', /gives 6,00\d passages; a source holds at most 5,000/],
  ];
  for (const [what, bytes, status, says] of cases) {
    const started = Date.now();
    const r = await read(bytes);
    assert.equal(r.status, status, what);
    const message = (r as { message?: string }).message ?? '';
    if (typeof says === 'string') assert.equal(message, says, what); else assert.match(message, says, what);
    assert.ok(Date.now() - started < 8000, `${what} took ${Date.now() - started} ms`);
  }
  // Protected with a password or a sensitivity label: its own line, now that PowerPoint files are read.
  const head = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const locked = new Uint8Array([...head, ...new Array(512).fill(0x2e), ...[...'EncryptedPackage'].flatMap(c => [c.charCodeAt(0), 0])]);
  const p = await read(locked);
  assert.deepEqual([p.status, (p as { message: string }).message], ['unsupported', 'This PowerPoint file is protected with a password or a sensitivity label, so it cannot be read. Save a copy without the protection, if your organization allows it, and add that copy.']);
});
