// The readers of Word, Excel, PDF and transcript files on awkward files (overnight plan, round 2 of 11 to 12
// December 2026, second chat, block 1). Each file is made up and built here (fixtures/awkward/build.ts); each test
// says what is read, what is left out, and the line a person sees under the source. The rule stays: nothing is
// guessed, and what a file does not let Avala OS read is left out and named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CASES } from '../../eval/corpus/cases.ts';
import { parseFile } from './parsers/index.ts';
import { READER_WORDS } from './parsers/words.ts';
import { columnsOf, fieldLine, type Placed } from './parsers/pdf.ts';
import { excelDate, shownAs, showsAsDate } from './parsers/xlsx.ts';
import { VOICE_DASH } from './parsers/text.ts';
import type { IngestSegment, ParseResult } from './segment.ts';
import { commented, decimalList, del, docx, ins, moveFrom, moveTo, num, p, pdf, picture, r, tbl, textBox, xlsx, type XlsxCell } from './fixtures/awkward/build.ts';

const pdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<any>;
const read = (name: string, bytes: Uint8Array | string) =>
  parseFile({ name, bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes, sourceId: 'made-up' }, { pdfjs });
async function ok(name: string, bytes: Uint8Array | string): Promise<{ segments: IngestSegment[]; warnings: string[] }> {
  const res: ParseResult = await read(name, bytes);
  assert.equal(res.status, 'ok', res.status === 'ok' ? '' : res.message);
  if (res.status !== 'ok') throw new Error('not read');
  return res;
}
const texts = (segs: IngestSegment[]) => segs.map(s => s.text);

// ---------- Word ----------

test('Word, tracked changes and comments: read as accepted, moved text once, comments left out and named', async () => {
  const r1 = await ok('changes.docx', docx({
    body: p('Steps') + p(r('Check the ') + del('old ') + ins('new ') + r('vendor.')) + p(moveFrom('Post the invoice.'))
      + p(r('Approve the invoice. ') + commented(1, 'Within two days.') + commented(2, ' Always.')) + p(moveTo('Post the invoice.')),
    comments: [{ id: 1, text: 'Made up: is two days right?' }, { id: 2, text: 'Made up: who checks this?' }],
  }));
  assert.deepEqual(texts(r1.segments), ['Steps', 'Check the new vendor.', 'Approve the invoice. Within two days. Always.', 'Post the invoice.']);
  assert.ok(!r1.segments.some(s => /old|Made up/.test(s.text)), 'deleted text and the comments’ own words are not read');
  assert.deepEqual(r1.warnings, [READER_WORDS.trackedChanges, READER_WORDS.comments(2)]);
});

test('Word, a table inside a table: the outer row, then the inner table’s rows with where they sit', async () => {
  const r1 = await ok('nested.docx', docx({
    body: p('Approvals', { style: 'Heading1' }) + tbl([['Amount', 'Who'], ['Up to 50,000', tbl([['Team lead', 'Same day'], ['Backup', 'Next day']])], ['Above 50,000', 'Controller']]) + p('After the table.'),
  }));
  assert.deepEqual(r1.segments.map(s => [s.kind, s.text, s.locator.cell]), [
    ['heading', 'Approvals', undefined],
    ['table_row', 'Amount | Who', 'Table 1, row 1'],
    ['table_row', 'Up to 50,000 |', 'Table 1, row 2'],
    ['table_row', 'Team lead | Same day', 'Table 2 (inside table 1, row 2), row 1'],
    ['table_row', 'Backup | Next day', 'Table 2 (inside table 1, row 2), row 2'],
    ['table_row', 'Above 50,000 | Controller', 'Table 1, row 3'],
    ['paragraph', 'After the table.', undefined],
  ]);
  assert.deepEqual(r1.warnings, []);
});

test('Word, text boxes: read once, after the paragraph that holds them, not glued to it', async () => {
  const r1 = await ok('boxes.docx', docx({ body: p('Intro.') + p(r('Anchor text.') + textBox(['Note in a box.', 'Second line in the box.'])) + p('After.') }));
  assert.deepEqual(texts(r1.segments), ['Intro.', 'Anchor text.', 'Note in a box.', 'Second line in the box.', 'After.']);
});

test('Word, headers, footers and footnotes: left out and named', async () => {
  const r1 = await ok('headers.docx', docx({ body: p('Body text.'), headers: ['Made-up SOP, version 3'], footers: ['Confidential'] }));
  assert.deepEqual(texts(r1.segments), ['Body text.']);
  assert.deepEqual(r1.warnings, [READER_WORDS.headersFooters]);
  const empty = await ok('blank-headers.docx', docx({ body: p('Body text.'), headers: [''] }));
  assert.deepEqual(empty.warnings, [], 'an empty header is not named');
  const notes = await ok('notes.docx', docx({ body: p(r('A rule.') + '<w:r><w:footnoteReference w:id="1"/></w:r>') }));
  assert.deepEqual(notes.warnings, [READER_WORDS.notes(1)]);
});

test('Word, numbered lists: lists sharing a definition count on; "Restart at" restarts', async () => {
  const r1 = await ok('lists.docx', docx({
    numbering: decimalList(1) + num(1, 1) + num(2, 1) + num(3, 1, 1),
    body: p('First', { num: [1, 0] }) + p('Second', { num: [1, 0] }) + p('A paragraph between.') + p('Third', { num: [2, 0] })
      + p('Restarted', { num: [3, 0] }) + p('Its child', { num: [3, 1] }) + p('Next', { num: [3, 0] }),
  }));
  assert.deepEqual(texts(r1.segments), ['1. First', '2. Second', 'A paragraph between.', '3. Third', '1. Restarted', '1.1 Its child', '2. Next']);
});

test('Word, a document that is one picture: nothing read, and the person is told why and what to do', async () => {
  const res = await read('scan.docx', docx({ body: p(picture(1)) }));
  assert.equal(res.status, 'needs_ocr');
  assert.equal((res as { message?: string }).message, READER_WORDS.onlyPictures);
  const some = await ok('pictures.docx', docx({ body: p('Text') + p(picture(1)) + p(picture(2)) }));
  assert.deepEqual(some.warnings, [READER_WORDS.pictures(2)]);
  assert.equal((await read('blank.docx', docx({ body: p('') }))).status, 'empty', 'no text and no picture stays "empty"');
});

// ---------- Excel ----------

test('Excel, merged cells: the value read once where the merge starts, and the merges named', async () => {
  const r1 = await ok('merged.xlsx', xlsx({ sheets: [{ name: 'Approvals', merges: ['B1:D1', 'A2:A3'], cells: [
    { ref: 'B1', text: 'Quarter 1' }, { ref: 'A2', text: 'Finance' }, { ref: 'B2', number: 10 }, { ref: 'C2', number: 20 }, { ref: 'D2', number: 30 },
    { ref: 'B3', number: 11 }, { ref: 'C3', number: 21 }, { ref: 'D3', number: 31 },
  ] }] }));
  assert.deepEqual(r1.segments.map(s => [s.locator.cell, s.text]), [['Approvals!B1', 'Quarter 1'], ['Approvals!A2:D2', 'Finance | 10 | 20 | 30'], ['Approvals!B3:D3', '11 | 21 | 31']]);
  assert.deepEqual(r1.warnings, [READER_WORDS.merged('Approvals', ['B1:D1', 'A2:A3'])]);
});

test('Excel, several sheets with hidden ones: visible sheets read in order, each hidden one named', async () => {
  const r1 = await ok('sheets.xlsx', xlsx({ sheets: [
    { name: 'Steps', cells: [{ ref: 'A1', text: 'Step' }] },
    { name: 'Old rates', state: 'hidden', cells: [{ ref: 'A1', text: 'Made up hidden rate' }] },
    { name: 'Lists', state: 'veryHidden', cells: [{ ref: 'A1', text: 'Made up list' }] },
    { name: 'Notes', cells: [{ ref: 'B2', text: 'A note' }] },
  ] }));
  assert.deepEqual(r1.segments.map(s => s.locator.cell), ['Steps!A1', 'Notes!B2']);
  assert.ok(!r1.segments.some(s => /hidden|list/i.test(s.text)));
  assert.deepEqual(r1.warnings, [READER_WORDS.hiddenSheet('Old rates'), READER_WORDS.hiddenSheet('Lists')]);
});

test('Excel, formulas with no saved result: not worked out, named by cell with what to do', async () => {
  const r1 = await ok('formulas.xlsx', xlsx({ sheets: [{ name: 'Totals', cells: [
    { ref: 'A1', text: 'Total' }, { ref: 'B1', formula: 'SUM(B2:B3)' }, { ref: 'B2', number: 5 }, { ref: 'C2', formula: 'B2*2', number: 10 }, { ref: 'B3', number: 6 }, { ref: 'C3', formula: 'B3*2' },
  ] }] }));
  assert.deepEqual(texts(r1.segments), ['Total', '5 | 10', '6'], 'a saved result is read; a formula is never worked out');
  assert.deepEqual(r1.warnings, [READER_WORDS.noSavedResult('Totals', ['B1', 'C3'])]);
});

test('Excel, a sheet of 20,000 rows: the first 5,000 read within two seconds, the rest counted', async () => {
  const cells: XlsxCell[] = [];
  for (let i = 1; i <= 20_000; i++) cells.push({ ref: `A${i}`, text: `Made-up case ${i}` }, { ref: `B${i}`, number: i });
  const bytes = xlsx({ sheets: [{ name: 'Cases', cells }] });
  const t = performance.now();
  const r1 = await ok('big.xlsx', bytes);
  assert.ok(performance.now() - t < 2000, `read in ${Math.round(performance.now() - t)} ms`);
  assert.equal(r1.segments.length, 5000);
  assert.equal(r1.segments.at(-1)!.text, 'Made-up case 5000 | 5000');
  assert.deepEqual(r1.warnings, [READER_WORDS.tooManyRows('Cases', 20_000, 5000)]);
  assert.equal(r1.warnings[0], 'Sheet "Cases" has 20,000 rows with values; the first 5,000 were read and the other 15,000 were not.');
});

test('Excel, dates and times: shown as the cell’s format shows them, from the workbook’s own date system', async () => {
  const r1 = await ok('dates.xlsx', xlsx({ numFmts: { 164: 'dd/mm/yyyy hh:mm', 165: '0.00%', 166: '[h]:mm' }, cellXfs: [0, 14, 164, 165, 20, 166],
    sheets: [{ name: 'Log', cells: [
      { ref: 'A1', text: 'Received' }, { ref: 'B1', number: 46357, style: 1 }, { ref: 'C1', number: 46357.395833333336, style: 2 },
      { ref: 'D1', number: 0.125, style: 3 }, { ref: 'E1', number: 0.6875, style: 4 }, { ref: 'F1', number: 1.5, style: 5 }, { ref: 'G1', number: 45000 },
    ] }] }));
  // 46357 is 1 December 2026; a plain number stays as stored. A percentage reads as Excel shows it, "12.50%", since
  // 13 December 2026 (#527: a tolerance of 2% read "0.02"); before, it stayed as stored.
  assert.equal(r1.segments[0].text, 'Received | 2026-12-01 | 2026-12-01 09:30 | 12.50% | 16:30 | 36:00 | 45000');
  const in1904 = await ok('mac.xlsx', xlsx({ date1904: true, cellXfs: [0, 14], sheets: [{ name: 'Log', cells: [{ ref: 'A1', number: 44895, style: 1 }] }] }));
  assert.equal(in1904.segments[0].text, '2026-12-01', 'a workbook from the 1904 date system counts from 1 January 1904');
  assert.equal(excelDate(1, 'date'), '1900-01-01');
  assert.equal(excelDate(59, 'date'), '1900-02-28');
  assert.equal(excelDate(61, 'date'), '1900-03-01');
  assert.equal(shownAs('"Due "dd mmm'), 'date');
  assert.equal(shownAs('#,##0.00'), undefined);
  assert.equal(shownAs('0.00" hrs"'), undefined, 'letters inside quotes are not a date');
});

test('Excel, numbers Excel cannot show as dates: read as stored and named, never turned into a day', async () => {
  const r1 = await ok('odd-dates.xlsx', xlsx({ cellXfs: [0, 14, 22, 20, 47], sheets: [{ name: 'Log', cells: [
    { ref: 'A1', number: 0, style: 1 }, { ref: 'B1', number: -3, style: 1 }, { ref: 'C1', number: 60, style: 1 }, { ref: 'D1', number: 0.5, style: 2 },
    { ref: 'E1', number: 61, style: 1 }, { ref: 'F1', number: 0.5, style: 3 }, { ref: 'G1', number: -0.25, style: 3 }, { ref: 'H1', number: 65.3 / 86400, style: 4 },
  ] }] }));
  // 0, -3, 60 and 0.5 shown as dates stay as stored; 61 is 1 March 1900; 0.5 as a time is noon; a negative time stays.
  assert.equal(r1.segments[0].text, '0 | -3 | 60 | 0.5 | 1900-03-01 | 12:00 | -0.25 | 01:05.3');
  assert.deepEqual(r1.warnings, [READER_WORDS.notADate('Log', ['A1', 'B1', 'C1', 'D1', 'G1'])]);
  const mac = await ok('mac-zero.xlsx', xlsx({ date1904: true, cellXfs: [0, 14], sheets: [{ name: 'Log', cells: [{ ref: 'A1', number: 0, style: 1 }, { ref: 'B1', number: 60, style: 1 }] }] }));
  assert.equal(mac.segments[0].text, '1904-01-01 | 1904-03-01', 'in the 1904 system day 0 and day 60 are real days');
  assert.deepEqual(mac.warnings, []);
  assert.deepEqual([showsAsDate(1, 'date'), showsAsDate(59.9, 'datetime'), showsAsDate(60.5, 'datetime'), showsAsDate(0.99, 'date'), showsAsDate(0, 'time'), showsAsDate(-1, 'elapsed')], [true, true, false, false, true, false]);
  assert.equal(excelDate(1.5 / 1440, 'minutes'), '01:30.0', 'format 47: minutes and seconds with tenths');
});

// ---------- PDF ----------

const col = (x: number, lines: string[], top = 740) => lines.map((text, i) => ({ x, y: top - i * 14, text }));

test('PDF, two columns: each read down, left then right, with the title above them first', async () => {
  const r1 = await ok('columns.pdf', pdf({ pages: [{ lines: [
    { x: 72, y: 780, text: 'Made-up two column procedure', size: 16 },
    ...col(72, ['Receive the invoice in the', 'shared mailbox and log it in', 'the register the same day.']),
    ...col(320, ['Post the invoice in the', 'ledger once the goods receipt', 'is in and the price matches.']),
  ] }] }));
  assert.deepEqual(texts(r1.segments), [
    'Made-up two column procedure',
    'Receive the invoice in the shared mailbox and log it in the register the same day.',
    'Post the invoice in the ledger once the goods receipt is in and the price matches.',
  ]);
  assert.deepEqual(r1.warnings, [READER_WORDS.twoColumns([1])]);
});

test('PDF, a table of names and values is not taken for two columns', async () => {
  const rows = [['Vendor', 'Made Up Traders'], ['Invoice number', 'MU-0042'], ['Amount', '52,000'], ['Approver', 'Team lead']];
  const r1 = await ok('table.pdf', pdf({ pages: [{ lines: rows.flatMap(([k, v], i) => [{ x: 72, y: 740 - i * 14, text: k }, { x: 320, y: 740 - i * 14, text: v }]) }] }));
  assert.ok(r1.segments.some(s => s.text.includes('Vendor Made Up Traders')), 'each row stays a line');
  assert.deepEqual(r1.warnings, []);
  const placed = (x: number, y: number, str: string): Placed => ({ x, end: x + str.length * 5, y, h: 11, str });
  assert.equal(columnsOf(rows.flatMap(([k, v], i) => [placed(72, 740 - i * 14, k), placed(320, 740 - i * 14, v)])), undefined);
});

test('PDF, a scanned page among pages of text: the text is read, the page is named', async () => {
  const r1 = await ok('mixed.pdf', pdf({ pages: [
    { lines: [{ x: 72, y: 780, text: 'Page one of a made-up procedure, with text that can be selected.' }] },
    { scan: true },
    { lines: [{ x: 72, y: 780, text: 'Page three of a made-up procedure, with text that can be selected.' }] },
  ] }));
  assert.deepEqual(r1.segments.map(s => s.locator.page), [1, 3]);
  assert.deepEqual(r1.warnings, [READER_WORDS.pageWithoutText([2])]);
  assert.equal((await read('all-scans.pdf', pdf({ pages: [{ scan: true }, { scan: true }] }))).status, 'needs_ocr', 'a file of scans still needs OCR as a whole');
});

test('PDF, a form: filled-in fields read as "name: value", empty and unticked ones counted, never guessed', async () => {
  const r1 = await ok('form.pdf', pdf({ pages: [{
    lines: [{ x: 72, y: 780, text: 'Made-up vendor change request, filled in by the requester.' }],
    fields: [
      { name: 'vendor', label: 'Vendor name', kind: 'text', value: 'Made Up Traders', rect: [72, 700, 300, 720] },
      { name: 'reason', kind: 'text', value: 'New bank account', rect: [72, 670, 300, 690] },
      { name: 'approver', kind: 'text', rect: [72, 640, 300, 660] },
      { name: 'urgent', label: 'Urgent', kind: 'check', value: 'Yes', rect: [72, 610, 90, 628] },
      { name: 'late', label: 'Late', kind: 'check', rect: [72, 580, 90, 598] },
    ],
  }] }));
  assert.deepEqual(r1.segments.map(s => [s.text, s.locator.cell]), [
    ['Made-up vendor change request, filled in by the requester.', undefined],
    ['Vendor name: Made Up Traders', 'field vendor'],
    ['reason: New bank account', 'field reason'],
    ['Urgent: ticked', 'field urgent'],
  ]);
  assert.deepEqual(r1.warnings, [READER_WORDS.formFields(3, 2)]);
  assert.equal(fieldLine({ subtype: 'Widget', fieldType: 'Btn', fieldName: 'send' }), null, 'a push button holds no answer');
});

test('PDF, a file with a password: not read, and the person is told what to do', async () => {
  const res = await read('locked.pdf', pdf({ password: true, pages: [{ lines: [{ x: 72, y: 780, text: 'Made-up text behind a password.' }] }] }));
  assert.equal(res.status, 'error');
  assert.equal((res as { message?: string }).message, READER_WORDS.password);
});

// ---------- Transcripts ----------

test('Transcripts, two people at once: one passage per person at the cue’s time, and the line says so', async () => {
  const r1 = await ok('overlap.vtt', `WEBVTT

00:00:01.000 --> 00:00:04.000
<v Asha Rao>We check the invoice first.</v>

00:00:03.000 --> 00:00:05.000
<v Ben Kumar>No, the PO comes first.</v>

00:00:05.000 --> 00:00:07.000
<v Asha Rao>Right.</v><v Ben Kumar>Then the invoice.</v>
`);
  assert.deepEqual(r1.segments.map(s => [s.locator.timestamp, s.locator.speaker, s.text]), [
    ['00:00:01', 'Asha Rao', 'We check the invoice first.'],
    ['00:00:03', 'Ben Kumar', 'No, the PO comes first.'],
    ['00:00:05', 'Asha Rao', 'Right.'],
    ['00:00:05', 'Ben Kumar', 'Then the invoice.'],
  ]);
  assert.deepEqual(r1.warnings, [READER_WORDS.together(1)]);
  const srt = await ok('dashes.srt', '1\n00:00:07,000 --> 00:00:09,000\n- Asha Rao: Who approves it?\n- The team lead.\n');
  assert.deepEqual(srt.segments.map(s => [s.locator.speaker, s.text]), [['Asha Rao', 'Who approves it?'], [undefined, 'The team lead.']]);
});

test('Transcripts, a minus sign is never taken for a new voice, and never dropped', async () => {
  const r1 = await ok('minus.vtt', 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n-5 was the low\n-3 was the high\n\n00:00:05.000 --> 00:00:07.000\n- 2.5 days on average\n- $40 is the fee\n\n00:00:08.000 --> 00:00:09.000\n- Who approves it?\n- The team lead.\n');
  assert.deepEqual(r1.segments.map(s => s.text), ['-5 was the low -3 was the high', '- 2.5 days on average - $40 is the fee', 'Who approves it?', 'The team lead.']);
  assert.deepEqual(r1.warnings, [READER_WORDS.noSpeaker(4, 4), READER_WORDS.together(1)]);
  const srt = await ok('minus.srt', '1\n00:00:01,000 --> 00:00:03,000\n-40 euros\n-€12 more\n');
  assert.deepEqual(srt.segments.map(s => s.text), ['-40 euros -€12 more']);
  for (const line of ['- Yes.', '-Yes.', '- Asha Rao: yes', '- "Quoted"']) assert.ok(VOICE_DASH.test(line), line);
  for (const line of ['-5 was the low', '- 5 days', '-0.5', '-.5', '-$40', '-€3', '-₹500', '--', '- ']) assert.ok(!VOICE_DASH.test(line), line);
});

test('Transcripts, a speaker with no name: kept as the file labels them, or read without one and counted', async () => {
  const r1 = await ok('unnamed.vtt', `WEBVTT

00:00:01.000 --> 00:00:03.000
<v Speaker 1>We post on Fridays.

00:00:03.000 --> 00:00:05.000
Speaker 2: Only after the check.

00:00:05.000 --> 00:00:07.000
And nobody names who says this.
`);
  assert.deepEqual(r1.segments.map(s => s.locator.speaker), ['Speaker 1', 'Speaker 2', undefined]);
  assert.deepEqual(r1.warnings, [READER_WORDS.noSpeaker(1, 3)]);
  const step = await ok('steps.vtt', 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nStep 2: check the vendor.\n');
  assert.equal(step.segments[0].locator.speaker, undefined, '"Step 2:" is not a speaker');
});

test('Transcripts, times that go backwards: passages kept in the file’s order, the jump named', async () => {
  const r1 = await ok('joined.srt', `1
00:41:08,000 --> 00:41:10,000
Asha Rao: That ends the first part.

2
00:00:02,000 --> 00:00:04,000
Asha Rao: We are recording again.

3
00:00:05,000 --> 00:00:07,000
Ben Kumar: Back to approvals.
`);
  assert.deepEqual(r1.segments.map(s => s.locator.timestamp), ['00:41:08', '00:00:02', '00:00:05']);
  assert.deepEqual(r1.warnings, [READER_WORDS.timesBack('00:41:08', '00:00:02')]);
});

test('Transcripts, a Teams file and a Zoom file of the same meeting read the same', async () => {
  const teams = await ok('teams.vtt', `WEBVTT

3f1a7c2e-1d4b-4e8a-9b0c-5d6e7f8a9b0c/12-0
00:00:01.120 --> 00:00:04.560
<v Asha Rao>We check the invoice against the PO.</v>

3f1a7c2e-1d4b-4e8a-9b0c-5d6e7f8a9b0c/13-0
00:00:04.900 --> 00:00:06.200
<v Ben Kumar>And the goods receipt.</v>
`);
  const zoom = await ok('zoom.vtt', `WEBVTT

1
00:00:01.120 --> 00:00:04.560
Asha Rao: We check the invoice against the PO.

2
00:00:04.900 --> 00:00:06.200
Ben Kumar: And the goods receipt.
`);
  const captions = await ok('zoom-captions.txt', '[Asha Rao] 00:00:01\nWe check the invoice against the PO.\n\n[Ben Kumar] 00:00:04\nAnd the goods receipt.\n\n[Asha Rao] 00:00:07\nThen we post it.\n');
  const said = (segs: IngestSegment[]) => segs.map(s => [s.locator.timestamp, s.locator.speaker, s.text]);
  assert.deepEqual(said(teams.segments), said(zoom.segments));
  assert.deepEqual(said(captions.segments).slice(0, 2), said(zoom.segments), 'saved captions, "[Name] time" above each turn, read the same too');
  assert.deepEqual([teams.warnings, zoom.warnings, captions.warnings], [[], [], []]);
});

// ---------- Every reader ----------

test('the lines a person sees are plain: no file’s words, no internal names, each a sentence', () => {
  const W = READER_WORDS;
  const lines = [
    W.trackedChanges, W.comments(1), W.comments(2), W.notes(1), W.notes(3), W.headersFooters, W.pictures(1), W.pictures(4), W.onlyPictures,
    W.hiddenSheet('Rates'), W.tooManyRows('Cases', 20_000, 5000), W.noSavedResult('Totals', ['B1']), W.noSavedResult('Totals', ['A1', 'A2', 'A3', 'A4', 'A5', 'A6']),
    W.errorCells('Calc', ['C3']), W.errorCells('Calc', ['A1', 'A2', 'A3', 'A4', 'A5', 'A6']), W.merged('Plan', ['A1:B1']), W.notADate('Log', ['A1']), W.notADate('Log', ['A1', 'B1']), W.pageWithoutText([2]), W.pageWithoutText([2, 3, 4, 5, 6, 7, 8]), W.twoColumns([1]), W.twoColumns([1, 3]),
    W.formFields(1, 0), W.formFields(3, 2), W.password, W.noSpeaker(1, 3), W.noSpeaker(2, 3), W.timesBack('00:41:08', '00:00:02'), W.together(1), W.together(2),
  ];
  assert.equal(new Set(lines.map(l => l.split(' ')[0])).size > 5, true);
  for (const line of lines) {
    assert.match(line, /^[A-Z0-9"].*[.]$/s, line);
    assert.doesNotMatch(line, /Exception|mc:|w:|xml|undefined|NaN|should|\b1 (comments|pictures|fields|passages|lines|rows)\b/i, line);
  }
  assert.equal(W.pageWithoutText([2, 3, 4, 5, 6, 7, 8]).startsWith('Pages 2, 3, 4, 5, 6, 7 and 1 more have'), true);
});

// The extraction check reads the made-up cases with these readers itself (journey-extract's eval cases), so their
// passages must not move. Each source's passages, as JSON, by SHA-256; a change here is a change to every
// stored reading of the sample: update the fingerprint only with the review chat's yes.
const SAMPLE = [
  ['ap-invoice/01-discovery-call-2026-10-06.vtt', '8ebea4010728fb3dc3d755d71bc15dbd349e96e10ecf1145ef006e9e96b1a9a2'],
  ['ap-invoice/02-exceptions-deep-dive-2026-10-09.srt', 'f3af14231946bc9829a86bf4bb622aee483c1ae34676f242f74b43a77bbe5d2a'],
  ['ap-invoice/03-sap-integration-call-2026-10-14.txt', 'e3b1b16947fe5eeb5f0eb87d161ab59d6d8685f66629074184f119391894d803'],
  ['ap-invoice/04-SOP-FIN-AP-004-vendor-invoice-processing.docx', '0e0575183a1810ecdd99babc189fe0ebb89a2fdeaf1f3d135ab9d4bda3089ebe'],
  ['badge-tool/01-visitor-badge-tool-requirements-note.docx', '8c72a6f023b77617baf1a884bcaca5edbc4658607272bdb7251f4409cfda114d'],
  ['badge-tool/02-visitor-badge-tool-kickoff-2026-12-02.vtt', 'dcdc18647a07ccadd2c552a616e22b2d2d7d6de4d5e1ca60012061d4d85bbaf1'],
  ['onboarding/01-onboarding-workshop-2026-11-18.vtt', '881461e7bd047ef69ce13c81f7f7992cf89a09517e06c75dcd45f078d06189a2'],
  ['onboarding/02-SOP-HR-ON-002-new-starter-onboarding.docx', 'b26d3682f655f9a1629187a8ded966efa932b29e5aebce96415b7e1d6ea27e1e'],
  ['onboarding/03-equipment-and-access-policy.md', '5581a8609e7b163895db96132d0b2410049ccb4ed271e381e2b6f6e67fbaaec0'],
  ['refunds/01-SOP-CS-RF-003-customer-refunds.docx', 'c1fb57a62227b5a00ab12fc9e64c44770c1ff02f5baae79d7ad2e5cd7d66d5e1'],
  ['refunds/03-refunds-review-call-2026-11-24.txt', '01049a2a8700039804211fd498ae5f81bcd2424f05b5ab2388988d2def5caac2'],
] as const;

test('the made-up cases’ sources are cut into the same passages as before', async () => {
  // Every text and Word source of every case (ap-invoice, badge-tool, onboarding, refunds) has its fingerprint here.
  const listed = new Set<string>();
  for (const c of Object.values(CASES)) for (const s of c.sources) if (/\.(docx|vtt|srt|txt|md)$/.test(s.file)) listed.add(`${c.dir}/${s.file.replace(/^sources\//, '')}`);
  assert.deepEqual([...listed].sort(), SAMPLE.map(([f]) => f).sort(), 'a new text or Word source in a case gets its fingerprint here');
  for (const [file, sha] of SAMPLE) {
    const bytes = new Uint8Array(readFileSync(new URL(`../../eval/corpus/${file.replace('/', '/sources/')}`, import.meta.url)));
    const res = await parseFile({ name: file.split('/')[1], bytes, sourceId: 's' });
    assert.equal(res.status, 'ok', file);
    if (res.status !== 'ok') continue;
    assert.equal(createHash('sha256').update(JSON.stringify(res.segments)).digest('hex'), sha, file);
  }
});
