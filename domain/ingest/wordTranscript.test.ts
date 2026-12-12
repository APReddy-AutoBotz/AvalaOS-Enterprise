// A Word file that looks like a meeting transcript, as Teams saves one (parsers/wordTranscript.ts, readAs.ts; round 3 of
// 11 to 12 December 2026, second chat, block 1; the person's choice since 12 December 2026, after the review chat's six
// files). Every file is made up and built here; the shape is Teams' export as I know it, not a file saved by Teams. A
// file of that shape is read as a Word document and offered; only the person's press reads it as a transcript.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseFile } from './parsers/index.ts';
import { parseDocx } from './parsers/docx.ts';
import { READER_WORDS } from './parsers/words.ts';
import { TURN_LINE, wordTurns } from './parsers/wordTranscript.ts';
import { asTranscript, chosenTranscript, offersTranscript, rekey, wordReadingOf, type ReadAsRow } from './readAs.ts';
import { CASES } from '../../eval/corpus/cases.ts';
import type { IngestSegment } from './segment.ts';
import { docx, p, r, tbl } from './fixtures/awkward/build.ts';

/** A line break inside a paragraph, as Word writes it. */
const br = '<w:r><w:br/></w:r>';
const MEETING = [p('Made-up invoice exceptions review', { style: 'Heading1' }), p('2 December 2026, 10:00'), p('31m 12s')].join('');
const TURNS: [string, string, string[]][] = [
  ['Asha Rao', '0:03', ['We check the invoice against the PO first.']],
  ['Ben Kumar (Guest)', '0:41', ['And the goods receipt.', 'If there is none, it goes to the buyer.']],
  ['Asha Rao', '12:45', ['The buyer has two days.']],
  ['Chitra Nair', '1:02:15', ['After that the team lead decides.']],
];
const teams = (turns = TURNS, before = MEETING, oneParagraph = false) => docx({
  body: before + turns.map(([who, at, words]) => oneParagraph
    ? p(r(`${who}   ${at}`) + br + r(words[0])) + words.slice(1).map(w => p(w)).join('')
    : p(`${who}   ${at}`) + words.map(w => p(w)).join('')).join(''),
});

async function read(name: string, bytes: Uint8Array) {
  const res = await parseFile({ name, bytes, sourceId: 'doc-1' });
  assert.equal(res.status, 'ok');
  if (res.status !== 'ok') throw new Error('not read');
  return res;
}
const said = (segs: IngestSegment[]) => segs.map(s => [s.kind, s.locator.speaker, s.locator.timestamp, s.text]);

/** Read as on upload: a Word document, offered as a transcript; then as the person's press reads it. */
async function offeredThenRead(name: string, bytes: Uint8Array) {
  const res = await read(name, bytes);
  assert.ok(!res.segments.some(s => s.kind === 'cue'), `${name}: nothing is a transcript before the press`);
  assert.equal(res.warnings[0], READER_WORDS.looksLikeTranscript, `${name}: the line offers it`);
  const pressed = asTranscript(res.segments, 'doc-2');
  assert.ok(pressed, `${name}: the press reads it as one`);
  return { res, pressed: pressed! };
}

test('a Teams transcript saved as Word is read as a Word document and offered; the press reads it turn by turn', async () => {
  const { res, pressed } = await offeredThenRead('made-up-review.docx', teams());
  assert.equal(res.segments.length, 3 + 4 * 2 + 1, 'as a Word document: every paragraph');
  assert.deepEqual(res.warnings, [READER_WORDS.looksLikeTranscript]);
  assert.deepEqual(said(pressed.segments), [
    ['heading', undefined, undefined, 'Made-up invoice exceptions review'],
    ['paragraph', undefined, undefined, '2 December 2026, 10:00'],
    ['paragraph', undefined, undefined, '31m 12s'],
    ['cue', 'Asha Rao', '00:00:03', 'We check the invoice against the PO first.'],
    ['cue', 'Ben Kumar', '00:00:41', 'And the goods receipt.\nIf there is none, it goes to the buyer.'],
    ['cue', 'Asha Rao', '00:12:45', 'The buyer has two days.'],
    ['cue', 'Chitra Nair', '01:02:15', 'After that the team lead decides.'],
  ]);
  assert.ok(pressed.segments.every(s => s.sourceId === 'doc-2' && s.id.startsWith('doc-2:')), 'the new reading’s passages name its own key');
  assert.equal(pressed.kind, 'Meeting transcript');
  assert.deepEqual(pressed.warnings, [READER_WORDS.readAsTranscript(4)]);
  // The name line may also be the first line of the paragraph that holds the words.
  const joined = await offeredThenRead('made-up-joined.docx', teams(TURNS, MEETING, true));
  assert.deepEqual(said(joined.pressed.segments), said(pressed.segments));
});

test('once read as a transcript, it has the same lines as other transcripts: times going back are named', async () => {
  const back: typeof TURNS = [TURNS[0], TURNS[3], ['Asha Rao', '0:05', ['We are recording again.']]];
  const { pressed } = await offeredThenRead('made-up-joined-recordings.docx', teams(back));
  assert.deepEqual(pressed.warnings, [READER_WORDS.readAsTranscript(3), READER_WORDS.timesBack('01:02:15', '00:00:05')]);
});

const notOffered = async (name: string, bytes: Uint8Array, why: string) => {
  const res = await read(name, bytes);
  assert.ok(!res.segments.some(s => s.kind === 'cue'), why);
  assert.ok(!res.warnings.includes(READER_WORDS.looksLikeTranscript), why);
  assert.equal(asTranscript(res.segments, 'doc-2'), null, why);
};
/** Turns that have the shape (three, each with words), each case below spoiling one thing. */
const talk = (...extra: string[]) => p('Asha Rao   0:03') + p('We check the PO.') + p('Ben Kumar   0:10') + p('And the receipt.') + extra.join('') + p('Asha Rao   0:20') + p('Then we post it.');

test('a file without the shape is not even offered: it stays a Word document, with no line and no button', async () => {
  await notOffered('made-up-sop.docx', docx({ body: p('Who approves', { style: 'Heading1' }) + tbl([['Approver', 'Cut-off', 'Step'], ['Asha Rao', '0:03', 'Approve up to 50,000'], ['Ben Kumar', '0:10', 'Approve above 50,000'], ['Asha Rao', '0:20', 'Release the payment']]) + p('Payments run at 17:00.') }), 'an SOP with names and times in a table');
  await notOffered('made-up-heading.docx', docx({ body: talk(p('Item one', { style: 'Heading2' })) }), 'a heading after the first turn');
  await notOffered('made-up-two.docx', docx({ body: p('Asha Rao   0:03') + p('Yes.') + p('Ben Kumar   0:10') + p('No.') }), 'fewer than three turns');
  await notOffered('made-up-empty-turn.docx', docx({ body: MEETING + p('Asha Rao   0:03') + p('Ben Kumar   0:10') + p('Yes.') + p('Asha Rao   0:20') + p('Good.') + p('Ben Kumar   0:30') + p('Done.') }), 'a turn with no words');
  await notOffered('made-up-long-start.docx', docx({ body: MEETING + p('Attendees') + p('Made Up Traders') + p('Agenda') + talk() }), 'six lines before the first turn');
  const numbering = '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>';
  await notOffered('made-up-list.docx', docx({ numbering, body: talk(p('Check the PO', { num: [1, 0] })) }), 'a list among the turns');
  await notOffered('made-up-plain.docx', docx({ body: p('Purpose', { style: 'Heading1' }) + p('This procedure covers invoices.') + p('Cut-off 17:00') + p('Invoices after this wait a day.') }), 'no turns');
});

test('the review chat’s six Word documents: none is a transcript until the person presses, each is one after', async () => {
  // Made up by the review chat (claude/review-round-3-12-dec.md and claude/review-after-round-3-fixes-12-dec.md, "#439"):
  // plain paragraphs, no heading, list or table; built here from their descriptions.
  const six: [string, string][][] = [
    [['Opening Remarks 9:00', 'The chair welcomes everyone and sets out the day.'], ['Budget Review 9:30', 'Finance walks through the quarter.'], ['Next Steps 10:15', 'Owners and dates are agreed.']],
    [['Morning Run 06:00', 'Invoices approved overnight are paid.'], ['Midday Run 12:30', 'Urgent payments approved by noon are paid.'], ['Evening Run 18:00', 'Everything approved by five is paid.']],
    [['Europe 17:00', 'Invoices received after this wait a day.'], ['Asia 12:00', 'Invoices received after this wait a day.'], ['Americas 20:00', 'Invoices received after this wait a day.']],
    [['Morning Shift 06:00', 'The first-line desk opens.'], ['Evening Shift 14:00', 'The second team takes the queue.'], ['Morning Shift 22:00', 'The night cover starts.']],
    [['Opening Remarks 9:00', 'Day one opens.'], ['Workshop 9:30', 'Teams map the process.'], ['Opening Remarks 9:00', 'Day two opens.'], ['Workshop 9:30', 'Teams review the map.']],
    [['Bank File 06:30', 'The morning file is sent to the bank.'], ['Ledger Close 07:00', 'The ledger closes for posting.'], ['Bank File 08:30', 'The second file is sent.']],
  ];
  for (const [n, lines] of six.entries()) {
    const { pressed } = await offeredThenRead(`made-up-${n}.docx`, docx({ body: lines.map(([head, words]) => p(head) + p(words)).join('') }));
    assert.equal(pressed.segments.filter(s => s.kind === 'cue').length, lines.length, `file ${n + 1}: each turn after the press`);
  }
});

test('two real shapes a rule refused are offered and read at the press: three people once each, and a late start', async () => {
  const meeting = (t: [string, string][]) => docx({ body: MEETING + t.map(([who, at]) => p(`${who}   ${at}`) + p('Made-up words.')).join('') });
  for (const [name, t] of [['made-up-once-each.docx', [['Asha Rao', '0:03'], ['Ben Kumar', '0:20'], ['Chitra Nair', '0:45']]], ['made-up-late.docx', [['Asha Rao', '14:02'], ['Ben Kumar', '14:30'], ['Asha Rao', '15:10']]]] as const) {
    const { pressed } = await offeredThenRead(name, meeting(t.map(x => [...x]) as [string, string][]));
    assert.deepEqual(pressed.segments.filter(s => s.kind === 'cue').map(s => s.locator.speaker), t.map(x => x[0]));
  }
});

test('the choices under a source: offered for a Word reading with the line, the way back for a transcript reading', () => {
  const row = (over: Partial<ReadAsRow>): ReadAsRow => ({ id: 'a', fileName: 'made-up.docx', format: 'docx', kind: 'Word document', warnings: [READER_WORDS.looksLikeTranscript], archived: false, createdAt: '2026-12-12T03:00:00Z', ...over });
  assert.equal(offersTranscript(row({})), true);
  assert.equal(offersTranscript(row({ warnings: [] })), false, 'no line, no offer');
  assert.equal(offersTranscript(row({ archived: true })), false);
  assert.equal(offersTranscript(row({ kind: 'Meeting transcript' })), false);
  assert.equal(chosenTranscript(row({ kind: 'Meeting transcript', warnings: [] })), true);
  assert.equal(chosenTranscript(row({ format: 'vtt', kind: 'Meeting transcript' })), false, 'a real transcript file has no way back');
  // The way back finds the archived Word reading of the same file, added before, the latest.
  const t = row({ id: 't', kind: 'Meeting transcript', createdAt: '2026-12-12T03:10:00Z' });
  const older = row({ id: 'w1', archived: true, createdAt: '2026-12-12T02:00:00Z' });
  const word = row({ id: 'w2', archived: true, createdAt: '2026-12-12T03:00:00Z' });
  const other = row({ id: 'x', archived: true, fileName: 'another.docx', createdAt: '2026-12-12T03:05:00Z' });
  const later = row({ id: 'y', archived: true, createdAt: '2026-12-12T04:00:00Z' });
  assert.equal(wordReadingOf(t, [older, word, other, later, t])?.id, 'w2');
  assert.equal(wordReadingOf(t, [other, t]), undefined);
  assert.deepEqual(rekey([{ id: 'doc-1:1', sourceId: 'doc-1', kind: 'paragraph', text: 'Made up.', locator: { lineStart: 4 } }], 'doc-3'), [{ id: 'doc-3:1', sourceId: 'doc-3', kind: 'paragraph', text: 'Made up.', locator: { lineStart: 4 } }]);
});

test('a turn’s name line: a speaker’s name, a bracketed note, spaces, a time; and nothing else', () => {
  for (const line of ['Asha Rao   0:03', 'Ben Kumar (Guest) 12:45', 'Chitra Nair\t1:02:15', 'Speaker 2   0:07', "D'Souza 0:09", 'Ana-Maria Ionescu (External) 59:59']) assert.ok(TURN_LINE.test(line), line);
  for (const line of ['Step 2 10:00', 'asha rao 0:03', 'Asha Rao: 0:03', 'Asha Rao 0:03 We check it.', 'Asha Rao 0:3', 'Asha Rao (Finance) 0:03', 'Payments run at 17:00', 'One Two Three Four Five 0:01']) assert.ok(!TURN_LINE.test(line), line);
  // "Cut-off 17:00" has the shape of a name line; the rule still needs three turns and nothing else from the first on.
  assert.ok(TURN_LINE.test('Cut-off 17:00'));
  const seg = (kind: IngestSegment['kind'], text: string, n: number): IngestSegment => ({ id: `x:${n}`, sourceId: 'x', kind, text, locator: { lineStart: n } });
  assert.equal(wordTurns([seg('heading', 'Payment run', 1), seg('paragraph', 'Cut-off 17:00', 2), seg('paragraph', 'Late invoices wait.', 3), seg('heading', 'Exceptions', 4)]), null);
});

// The extraction check cuts the made-up cases' files itself (parseCorpusFile in journey-extract: parseDocx for a Word
// file). None of the four cases' Word sources is a transcript, so each is cut into the same passages as on `next`.
// The fingerprints are those of awkward.test.ts, which covers every text and Word source of all four cases; this test
// fails if a case gains a Word source that neither lists.
const WORD_SOURCES: Record<string, string> = {
  'ap-invoice/04-SOP-FIN-AP-004-vendor-invoice-processing.docx': '0e0575183a1810ecdd99babc189fe0ebb89a2fdeaf1f3d135ab9d4bda3089ebe',
  'badge-tool/01-visitor-badge-tool-requirements-note.docx': '8c72a6f023b77617baf1a884bcaca5edbc4658607272bdb7251f4409cfda114d',
  'onboarding/02-SOP-HR-ON-002-new-starter-onboarding.docx': 'b26d3682f655f9a1629187a8ded966efa932b29e5aebce96415b7e1d6ea27e1e',
  'refunds/01-SOP-CS-RF-003-customer-refunds.docx': 'c1fb57a62227b5a00ab12fc9e64c44770c1ff02f5baae79d7ad2e5cd7d66d5e1',
};

test('every Word source of the four made-up cases is cut as the extraction check cuts it, and as before', async () => {
  const words = new Set<string>();
  for (const c of Object.values(CASES)) for (const s of c.sources) if (s.file.endsWith('.docx')) words.add(`${c.dir}/${s.file.replace(/^sources\//, '')}`);
  assert.deepEqual([...words].sort(), Object.keys(WORD_SOURCES).sort(), 'a new Word source in a case gets its fingerprint here');
  for (const [file, sha] of Object.entries(WORD_SOURCES)) {
    const bytes = new Uint8Array(readFileSync(new URL(`../../eval/corpus/${file.replace('/', '/sources/')}`, import.meta.url)));
    const segments = await parseDocx(bytes, 's');
    assert.ok(!segments.some(s => s.kind === 'cue'), `${file} is not a transcript`);
    assert.equal(createHash('sha256').update(JSON.stringify(segments)).digest('hex'), sha, file);
  }
});
