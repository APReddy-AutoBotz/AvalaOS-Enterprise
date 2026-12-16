// Every quote is true (overnight plan 3 of 13 December 2026, second chat, task 3): wherever a quote from a source is
// shown, it is in that source word for word, at the place named. One test over every made-up process and every
// reader. MADE UP FOR AVALA OS: every file read here is made up.
//
// Where quotes are shown, and what this test holds each one to:
// - A reading's review and the Process stage's facts show a fact's sources (journey/process/widgets.tsx SourceList):
//   the quote, its source and its place. A quote gets there only through the gateway's check (verifyExcerpts, which
//   keeps a quote found in the passage it names and stores the passage's own characters) and the candidates'
//   places (buildCandidates, which takes the place from that passage). Part 1 reads every made-up process's gold
//   (the reading a person would accept) with the product's own readers; part 2 sends every reader's passages through
//   the gateway's check and the candidates as a reading does.
// - Each document and the evidence pack name a quote's place ("Title (place)", locatorLabel) and, for an answered
//   question, its words ("quote" (title, key)). Parts 1 and 2 hold every place label; part 4 the answered questions.
// - Ask Avala's answers in the stand-in: a cited passage shows the passage's opening words and its place (askFacts
//   builds both from the passage). Part 3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { locatorLabel, toGatewaySegments, type IngestSegment } from '../../domain/ingest/segment.ts';
import { comparable, verifyExcerpts } from '../../domain/ai/gateway.ts';
import { buildCandidates } from '../../domain/extract/candidates.ts';
import type { SourceLocator, SourceRef } from '../../domain/processModel/types.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { askFacts, readAnswer, type Passage } from '../../domain/assistant/ask.ts';
import { answerParts } from '../../domain/docs/answeredQuestions.ts';
import { workbook } from '../../domain/ingest/fixtures/excel/build.ts';
import { pptx } from '../../domain/ingest/fixtures/pptx/build.ts';
import { eml, THREAD } from '../../domain/ingest/fixtures/eml/build.ts';
import { png, pptxWithPictures, wordWithPictures } from '../../domain/ingest/fixtures/pictures/build.ts';
import type { RecognizedPage, ScanReader } from '../../domain/ingest/scan.ts';
import { CASES } from './cases.ts';

const pdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<any>;
const root = new URL('../../', import.meta.url);
const bytesOf = (path: string) => new Uint8Array(fs.readFileSync(new URL(path, root)));

async function read(name: string, bytes: Uint8Array, sourceId: string, scan?: ScanReader): Promise<IngestSegment[]> {
  const r = await parseFile({ name, bytes, sourceId }, { pdfjs, ...(scan ? { scan } : {}) });
  assert.equal(r.status, 'ok', `${name}: ${r.status !== 'ok' ? r.message : ''}`);
  return r.status === 'ok' ? r.segments : [];
}

/** Found in the text as the product finds a quote: ignoring case, runs of spaces, and curly quotes and dashes. */
const holds = (text: string, quote: string) => { const q = comparable(quote).norm; return q.length > 0 && comparable(text).norm.includes(q); };

/**
 * The passages at the place a quote names: every part of the place it gives is the passage's. The invoice sample's
 * gold (written before the Word reader named a table row "Table 3, row 4" in one part) names a table row as
 * { heading: "Table 3", cell: "row 4" }: the same place, written the older way, read as it.
 */
function atPlace(segments: IngestSegment[], l: SourceLocator): IngestSegment[] {
  const given = Object.entries(l).filter(([, v]) => v !== undefined && v !== '');
  const older = /^Table \d+$/.test(String(l.heading ?? '')) && /^row \d+$/.test(String(l.cell ?? '')) ? `${l.heading}, ${l.cell}` : null;
  return segments.filter(s => given.every(([k, v]) => {
    const own = (s.locator as Record<string, unknown>)[k];
    if (own === v) return true;
    return older !== null && (k === 'heading' || k === 'cell') && s.locator.cell === older;
  }));
}

/** A place as the documents and the evidence pack name it is named by a passage that holds the quote. */
function labelHolds(segments: IngestSegment[], ref: SourceRef): boolean {
  const parts = (l: SourceLocator) => locatorLabel(l).split(', ').filter(Boolean);
  const named = parts(ref.locator);
  return segments.some(s => holds(s.text, ref.excerpt) && named.every(p => parts(s.locator).includes(p)));
}

function refsOf(v: unknown, out: SourceRef[] = []): SourceRef[] {
  if (Array.isArray(v)) v.forEach(x => refsOf(x, out));
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.sourceId === 'string' && typeof o.excerpt === 'string' && o.locator && typeof o.locator === 'object') out.push(o as unknown as SourceRef);
    Object.values(o).forEach(x => refsOf(x, out));
  }
  return out;
}

// ---- Part 1: every made-up process. ----------------------------------------------------------------------------

const PROCESSES = ['ap-invoice', 'onboarding', 'refunds', 'badge-tool'] as const;

for (const id of PROCESSES) {
  test(`${id}: every quote in the gold is in its source word for word, at the place named, read by the product's readers`, async () => {
    const c = CASES[id]!;
    const gold = JSON.parse(fs.readFileSync(new URL(`eval/corpus/${c.dir}/expected.model.json`, root), 'utf8'));
    const bySource = new Map<string, IngestSegment[]>();
    for (const s of c.sources) bySource.set(s.sourceId, await read(s.file.split('/').pop()!, bytesOf(`eval/corpus/${c.dir}/${s.file}`), s.sourceId));
    const refs = refsOf(gold);
    assert.ok(refs.length >= 39, `${id}: only ${refs.length} quotes`);
    const notIn: string[] = [], notAt: string[] = [], notNamed: string[] = [];
    for (const r of refs) {
      const segs = bySource.get(r.sourceId) ?? [];
      const what = `${r.sourceId} ${JSON.stringify(r.locator)} "${r.excerpt.slice(0, 60)}"`;
      if (!segs.some(s => holds(s.text, r.excerpt))) { notIn.push(what); continue; }
      if (!atPlace(segs, r.locator).some(s => holds(s.text, r.excerpt))) notAt.push(what);
      if (!labelHolds(segs, r)) notNamed.push(what);
    }
    assert.deepEqual({ notIn, notAt, notNamed }, { notIn: [], notAt: [], notNamed: [] });
  });
}

// ---- Part 2: every reader. -------------------------------------------------------------------------------------

const PLAIN = 'MADE UP FOR AVALA OS.\nThe clerk checks the claim form first.\n\nThen the line manager approves it within two working days. Claims above 500 go to the finance controller as well.\n';
const BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d1"><process id="p1" name="Made-up claims">
<startEvent id="s" name="Claim received"/><task id="t1" name="Check the claim form"/><exclusiveGateway id="g" name="Within the limit?"/>
<task id="t2" name="Approve the claim"/><task id="t3" name="Return to the claimant"/><endEvent id="e" name="Claim closed"/>
<sequenceFlow id="f1" sourceRef="s" targetRef="t1"/><sequenceFlow id="f2" sourceRef="t1" targetRef="g"/>
<sequenceFlow id="f3" sourceRef="g" targetRef="t2" name="Yes"/><sequenceFlow id="f4" sourceRef="g" targetRef="t3" name="No"/>
<sequenceFlow id="f5" sourceRef="t2" targetRef="e"/><sequenceFlow id="f6" sourceRef="t3" targetRef="e"/></process></definitions>`;
const enc = (s: string) => new TextEncoder().encode(s);

/** One made-up file per reader on next, by the name it would be added with. */
/**
 * The new readers' stand-in for what reads on the device (the scan engine): each scanned page and each picture
 * "recognised" as made-up words, sure, so their passages are kept and labelled as read from a scan or a picture.
 */
const page = (n: number, paragraphs: string[]): RecognizedPage => ({ page: n, paragraphs, words: paragraphs.join(' ').split(/\s+/).map(text => ({ text, confidence: 94 })) });
const DEVICE: ScanReader = {
  async readPages(_bytes, wanted) { return wanted.map(n => page(n, [`Made-up scanned page ${n}: the clerk’s “three-way match” comes first.`, 'Then the AP Team Lead approves the invoice.'])); },
  async readPictures(pics) { return pics.map(p => page(p.id, [`Made-up screenshot ${p.id}: Enter supplier invoice`, 'Supplier  Amount  Due date'])); },
};
const SHOT = png(800, 400);

const READERS: { reader: string; name: string; bytes: () => Uint8Array; scan?: ScanReader }[] = [
  { reader: 'meeting transcript (.vtt)', name: 'call.vtt', bytes: () => bytesOf('eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt') },
  { reader: 'meeting transcript (.srt)', name: 'call.srt', bytes: () => bytesOf('eval/corpus/ap-invoice/sources/02-exceptions-deep-dive-2026-10-09.srt') },
  { reader: 'meeting transcript (.txt)', name: 'call.txt', bytes: () => bytesOf('eval/discovery/d1-expense-claims.txt') },
  { reader: 'plain text', name: 'note.txt', bytes: () => enc(PLAIN) },
  { reader: 'Markdown', name: 'policy.md', bytes: () => bytesOf('eval/corpus/onboarding/sources/03-equipment-and-access-policy.md') },
  { reader: 'Word', name: 'sop.docx', bytes: () => bytesOf('eval/corpus/refunds/sources/01-SOP-CS-RF-003-customer-refunds.docx') },
  { reader: 'PDF with text', name: 'sop.pdf', bytes: () => bytesOf('domain/ingest/fixtures/text-sop.pdf') },
  { reader: 'Excel', name: 'tracker.xlsx', bytes: () => bytesOf('domain/ingest/fixtures/tracker.xlsx') },
  { reader: 'Excel, made up as companies keep it', name: 'raci.xlsx', bytes: () => workbook([
    { name: 'RACI', rows: [['Step', 'AP Clerk', 'AP Team Lead', 'Finance Controller'], ['Log invoice', 'R', 'A', null], ['Approve non-PO invoice', null, 'R', 'A']] },
    { name: 'Q1 & Q2 (draft)', rows: [['Made-up note: the clerk’s “three-way match” comes first.']] },
  ]) },
  { reader: 'PowerPoint (#491)', name: 'deck.pptx', bytes: () => pptx([
    { title: 'Made-up invoice process', body: ['The clerk logs the invoice.', 'The AP Team Lead approves it.'], notes: ['Say that “three-way match” comes first.'] },
    { title: 'Exceptions', table: [['Exception', 'Who'], ['No goods receipt', 'Buyer']] },
  ]) },
  { reader: 'email (#505)', name: 'thread.eml', bytes: () => eml({ from: 'Made-up Clerk <clerk@example.com>', subject: 'Made-up: invoices without a goods receipt', body: THREAD }) },
  { reader: 'scanned PDF read on the device (#517)', name: 'scanned.pdf', bytes: () => bytesOf('domain/ingest/fixtures/scanned.pdf'), scan: DEVICE },
  { reader: 'pictures inside Word (#521)', name: 'sop.docx', bytes: () => wordWithPictures(['Made-up SOP: enter the supplier invoice.', { pic: 'shot.png' }, 'Then post it.'], { 'shot.png': SHOT }), scan: DEVICE },
  { reader: 'pictures inside PowerPoint (#521)', name: 'deck.pptx', bytes: () => pptxWithPictures([{ title: 'Enter the invoice', body: ['As the screen shows.'], pictures: [{ pic: 'shot.png' }] }], { 'shot.png': SHOT }), scan: DEVICE },
  { reader: 'draw.io', name: 'flow.drawio', bytes: () => bytesOf('eval/corpus/refunds/sources/02-Refunds-AsIs.drawio') },
  { reader: 'BPMN', name: 'flow.bpmn', bytes: () => enc(BPMN) },
  { reader: 'Visio', name: 'flow.vsdx', bytes: () => bytesOf('domain/flowchart/fixtures/visio/cross-functional.vsdx') },
];

/**
 * What a reading's AI might quote from a passage, as replies come: a run of its words from the middle, with the
 * spaces doubled and the apostrophes and quotation marks made curly. The gateway must find it and store the
 * passage's own characters.
 */
function quoteFrom(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const from = Math.min(2, Math.max(0, words.length - 3));
  return words.slice(from, from + 10).join('  ').replace(/'/g, '’').replace(/"([^"]*)"/g, '“$1”');
}

/** The passages as the gateway sends them, and the reading's items after the gateway's check and the candidates. */
function readingOf(segments: IngestSegment[]): SourceRef[] {
  const replies = segments.map(s => ({ segmentId: s.id, excerpt: quoteFrom(s.text), name: 'Made-up rule' }));
  // Two a reading must never keep: a quote from another passage, and words the passage does not hold.
  if (segments.length > 1) replies.push({ segmentId: segments[0]!.id, excerpt: segments[segments.length - 1]!.text.split(/\s+/).slice(0, 12).join(' ') + ' made-up tail', name: 'Wrong place' });
  replies.push({ segmentId: segments[0]!.id, excerpt: 'Words that no made-up source holds anywhere', name: 'Not there' });
  const v = verifyExcerpts({ rules: replies }, ['rules'], toGatewaySegments(segments) as never);
  const kept = (v.data as { rules: { name: string }[] }).rules;
  assert.ok(!kept.some(k => k.name === 'Not there' || k.name === 'Wrong place'), 'a quote that is not in the passage it names is dropped');
  const facts = { roles: [], systems: [], interfaces: [], rules: kept, exceptions: [], metrics: [], unknowns: [] };
  const sourceId = segments[0]!.sourceId;
  return buildCandidates([{ sourceId, title: 'Made-up source', kind: 'document' }], [{ sourceId, facts, steps: { steps: [], decisions: [] } }], segments).items.map(c => c.ref);
}

for (const r of READERS) {
  test(`${r.reader}: every quote a reading keeps is the passage's own words, at the place named on every screen`, async () => {
    const segments = await read(r.name, r.bytes(), 'src-1', r.scan);
    assert.ok(segments.length > 0);
    const refs = readingOf(segments);
    // Every passage with words gives its quote (a passage of one or two words gives them all).
    assert.equal(refs.length, segments.filter(s => s.text.trim()).length);
    for (const ref of refs) {
      const own = segments.filter(s => s.text.includes(ref.excerpt));
      assert.ok(own.length > 0, `word for word: "${ref.excerpt}"`);
      assert.ok(atPlace(segments, ref.locator).some(s => s.text.includes(ref.excerpt)), `at ${JSON.stringify(ref.locator)}: "${ref.excerpt}"`);
      assert.ok(labelHolds(segments, ref), `named "${locatorLabel(ref.locator)}": "${ref.excerpt}"`);
    }
  });
}

// ---- Part 3: Ask Avala's answers in the stand-in. ------------------------------------------------------------

test('Ask Avala: a cited passage shows its own opening words and its own place, for every reader', async () => {
  for (const r of READERS) {
    const segments = await read(r.name, r.bytes(), 'src-1', r.scan);
    const passages: Passage[] = segments.map(s => ({ sourceKey: 'src-1', sourceTitle: 'Made-up source', locator: s.locator, text: s.text }));
    // A question made of a passage's words, so the passage is among those sent.
    for (const s of segments.filter(x => /[a-z]{4,}/i.test(x.text)).slice(0, 6)) {
      const question = `What does this say: ${s.text.slice(0, 200)}?`;
      const facts = askFacts(question, { model: emptyModel('Made-up process'), passages }).filter(f => f.target.kind === 'source');
      assert.ok(facts.length > 0, `${r.reader}: the passage is sent`);
      // The stand-in's reply cites each passage with a quote from it; the panel reads it as a live one.
      const reply = { sentences: facts.map((f, i) => ({ text: `Made-up point ${i + 1}.`, segmentId: f.id, excerpt: f.text.slice(0, 40), role: i === 0 ? 'answer' : 'point', group: 'From the sources' })), missing: '' };
      const v = verifyExcerpts(reply, ['sentences'], facts.map(f => ({ id: f.id, text: f.text })) as never);
      const answer = readAnswer(v.data, facts);
      assert.equal(answer.sentences.length, Math.min(9, facts.length));
      for (const sentence of answer.sentences) {
        const t = sentence.fact.target;
        assert.equal(t.kind, 'source');
        if (t.kind !== 'source') continue;
        // What the panel shows when the citation is opened: the passage's words and its place (SourceList).
        assert.ok(t.ref.excerpt.length > 0);
        assert.ok(atPlace(segments, t.ref.locator).some(x => x.text.includes(t.ref.excerpt)), `${r.reader}: "${t.ref.excerpt.slice(0, 50)}" at ${JSON.stringify(t.ref.locator)}`);
        assert.ok(labelHolds(segments, t.ref), `${r.reader}: named "${locatorLabel(t.ref.locator)}"`);
        // The sentence's own quote is from the passage too.
        assert.ok(segments.some(x => holds(x.text, sentence.quote)), `${r.reader}: "${sentence.quote}"`);
      }
    }
  }
});

// ---- Part 4: an answered question's quote, in the documents and the evidence pack. ----------------------------

test('an answered question keeps its quote word for word, as the documents show it, for every reader', async () => {
  for (const r of READERS) {
    const segments = await read(r.name, r.bytes(), 'doc-1', r.scan);
    for (const s of segments.filter(x => x.text.trim()).slice(0, 8)) {
      // As Ask Avala's suggestion is kept (domain/questions/interview.ts) and as a call's answer is (meeting/review.ts).
      const flat = s.text.replace(/\s+/g, ' ').trim();
      for (const answer of [`Made-up answer. (from doc-1: "${flat}")`, `Made-up answer (from doc-1: "${flat.slice(0, 160)}")`]) {
        const p = answerParts(answer);
        assert.equal(p.from, 'doc-1');
        assert.ok(p.quote && holds(s.text, p.quote), `${r.reader}: the documents show "${p.quote}"`);
      }
    }
  }
});
