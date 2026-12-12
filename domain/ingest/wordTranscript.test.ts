// A Word file that is a meeting transcript, as Teams saves one (parsers/wordTranscript.ts; round 3 of 11 to 12 December
// 2026, second chat, block 1; the signs of a conversation after the review chat's three files, 12 December 2026). Every file is made up and built here; the shape is Teams' export as I know it, not a
// file saved by Teams. The rule that decides it is in wordTranscript.ts; each case below that is not a transcript fails
// one of its conditions, named in the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseFile } from './parsers/index.ts';
import { parseDocx } from './parsers/docx.ts';
import { READER_WORDS } from './parsers/words.ts';
import { conversationSigns, TURN_LINE, wordTurns } from './parsers/wordTranscript.ts';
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
  const res = await parseFile({ name, bytes, sourceId: 'made-up' });
  assert.equal(res.status, 'ok');
  if (res.status !== 'ok') throw new Error('not read');
  return res;
}
const said = (segs: IngestSegment[]) => segs.map(s => [s.kind, s.locator.speaker, s.locator.timestamp, s.text]);

test('a Teams transcript saved as Word: one passage per turn, with its speaker and time, after the meeting’s own lines', async () => {
  const res = await read('made-up-review.docx', teams());
  assert.equal(res.transcript, true);
  assert.deepEqual(said(res.segments), [
    ['heading', undefined, undefined, 'Made-up invoice exceptions review'],
    ['paragraph', undefined, undefined, '2 December 2026, 10:00'],
    ['paragraph', undefined, undefined, '31m 12s'],
    ['cue', 'Asha Rao', '00:00:03', 'We check the invoice against the PO first.'],
    ['cue', 'Ben Kumar', '00:00:41', 'And the goods receipt.\nIf there is none, it goes to the buyer.'],
    ['cue', 'Asha Rao', '00:12:45', 'The buyer has two days.'],
    ['cue', 'Chitra Nair', '01:02:15', 'After that the team lead decides.'],
  ]);
  assert.deepEqual(res.warnings, [READER_WORDS.wordTranscript(4)]);
  // The name line may also be the first line of the paragraph that holds the words.
  const joined = await read('made-up-joined.docx', teams(TURNS, MEETING, true));
  assert.deepEqual(said(joined.segments), said(res.segments));
});

test('a Word transcript has the same lines as other transcripts: times going back are named', async () => {
  const back: typeof TURNS = [TURNS[0], TURNS[3], ['Asha Rao', '0:05', ['We are recording again.']]];
  const res = await read('made-up-joined-recordings.docx', teams(back));
  assert.deepEqual(res.warnings, [READER_WORDS.wordTranscript(3), READER_WORDS.timesBack('01:02:15', '00:00:05')]);
});

const asDocument = async (name: string, bytes: Uint8Array, why: string) => {
  const res = await read(name, bytes);
  assert.equal(res.transcript, undefined, why);
  assert.ok(!res.segments.some(s => s.kind === 'cue'), why);
  assert.ok(!res.warnings.some(w => w.includes('meeting transcript')), why);
};
/** Turns that read as a conversation (two people, one speaking twice, from the start), each case below spoiling one thing. */
const talk = (...extra: string[]) => p('Asha Rao   0:03') + p('We check the PO.') + p('Ben Kumar   0:10') + p('And the receipt.') + extra.join('') + p('Asha Rao   0:20') + p('Then we post it.');

test('a file shaped like a transcript but not clearly one stays a Word document', async () => {
  await asDocument('made-up-sop.docx', docx({ body: p('Who approves', { style: 'Heading1' }) + tbl([['Approver', 'Cut-off', 'Step'], ['Asha Rao', '0:03', 'Approve up to 50,000'], ['Ben Kumar', '0:10', 'Approve above 50,000'], ['Asha Rao', '0:20', 'Release the payment']]) + p('Payments run at 17:00.') }), 'an SOP with names and times in a table: a table is never part of a transcript');
  await asDocument('made-up-heading.docx', docx({ body: talk(p('Item one', { style: 'Heading2' })) }), 'a heading after the first turn');
  await asDocument('made-up-two.docx', docx({ body: p('Asha Rao   0:03') + p('Yes.') + p('Ben Kumar   0:10') + p('No.') }), 'fewer than three turns');
  await asDocument('made-up-empty-turn.docx', docx({ body: MEETING + p('Asha Rao   0:03') + p('Ben Kumar   0:10') + p('Yes.') + p('Asha Rao   0:20') + p('Good.') + p('Ben Kumar   0:30') + p('Done.') }), 'a turn with no words');
  await asDocument('made-up-long-start.docx', docx({ body: MEETING + p('Attendees') + p('Made Up Traders') + p('Agenda') + talk() }), 'six lines before the first turn');
  const numbering = '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>';
  await asDocument('made-up-list.docx', docx({ numbering, body: talk(p('Check the PO', { num: [1, 0] })) }), 'a list among the turns');
  await asDocument('made-up-plain.docx', docx({ body: p('Purpose', { style: 'Heading1' }) + p('This procedure covers invoices.') + p('Cut-off 17:00') + p('Invoices after this wait a day.') }), 'no turns');
});

test('the review chat’s three Word documents stay Word documents: an agenda, payment runs, cut-off times by region', async () => {
  // Made up by the review chat (claude/review-round-3-12-dec.md, "#439"): plain paragraphs, no heading, list or table.
  await asDocument('made-up-agenda.docx', docx({ body: p('Opening Remarks 9:00') + p('The chair welcomes everyone and sets out the day.') + p('Budget Review 9:30') + p('Finance walks through the quarter.') + p('Next Steps 10:15') + p('Owners and dates are agreed.') }), 'an agenda');
  await asDocument('made-up-runs.docx', docx({ body: p('Morning Run 06:00') + p('Invoices approved overnight are paid.') + p('Midday Run 12:30') + p('Urgent payments approved by noon are paid.') + p('Evening Run 18:00') + p('Everything approved by five is paid.') }), 'a schedule of payment runs');
  await asDocument('made-up-cutoffs.docx', docx({ body: p('Europe 17:00') + p('Invoices received after this wait a day.') + p('Asia 12:00') + p('Invoices received after this wait a day.') + p('Americas 20:00') + p('Invoices received after this wait a day.') }), 'cut-off times by region');
});

test('each sign of a conversation is needed: a name twice, two people, the first words at once, no time before the first', async () => {
  const turns = (...t: [string, string][]) => docx({ body: t.map(([who, at]) => p(`${who}   ${at}`) + p('Made-up words.')).join('') });
  // All four signs: a transcript.
  assert.equal((await read('made-up-yes.docx', turns(['Asha Rao', '0:03'], ['Ben Kumar', '0:10'], ['Asha Rao', '0:20']))).transcript, true);
  await asDocument('made-up-once-each.docx', turns(['Asha Rao', '0:03'], ['Ben Kumar', '0:10'], ['Chitra Nair', '0:20']), 'nobody speaks twice');
  await asDocument('made-up-one-person.docx', turns(['Asha Rao', '0:03'], ['Asha Rao', '0:10'], ['Asha Rao', '0:20']), 'one person only');
  await asDocument('made-up-late-start.docx', turns(['Asha Rao', '10:01'], ['Ben Kumar', '10:10'], ['Asha Rao', '10:20']), 'the first words after ten minutes');
  await asDocument('made-up-before-first.docx', turns(['Asha Rao', '0:30'], ['Ben Kumar', '0:40'], ['Asha Rao', '0:10']), 'a time before the first turn’s');
  assert.deepEqual(conversationSigns([{ speaker: 'A', time: '00:10:00' }, { speaker: 'B', time: '00:10:01' }, { speaker: 'A', time: '00:10:02' }]), { people: true, speaksTwice: true, startsAtOnce: true, neverBeforeFirst: true }, 'exactly ten minutes still counts');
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
