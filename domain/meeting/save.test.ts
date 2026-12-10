// Save at the end of a call (review chat, 28 November 2026): who saved is a name, never an email address; when the
// edit fails after the notes were kept in the same press, the result says the notes are kept, and a retry reuses that
// source and adds no second one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { triage } from '../questions/triage.ts';
import { buildBriefing } from './briefing.ts';
import { addNote, newCall, type CallState } from './kept.ts';
import { buildReview, callNotesSource, type NotesSource } from './review.ts';
import { saveCall, savedBy, type SaveWrites } from './save.ts';
import { callFacts, callSourceFacts, readCallSourceFacts, readCallSummary } from './words.ts';
import { callBlocks, callsSection, CALLS_WORDS } from '../docs/evidenceCalls.ts';
import { DocBuilder } from '../docs/tree.ts';
import { TROUBLE_WORDS } from '../site/trouble.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const at = (min: number) => new Date(Date.UTC(2026, 10, 28, 9, min)).toISOString();
const a = assessProcess(gold);
const t = triage(gold, a);
const b = buildBriefing({ model: gold, assessment: a, asksPurpose: true, attendees: [{ kind: 'business' }], minutes: 30, sources: 1, triage: t });
const ctx = { model: gold, list: [...b.forCall, ...b.ifTime], triage: t, timeZone: 'UTC' };
const call = (): CallState => ({ ...(addNote(newCall({ processId: 'p-1', at: at(0), attendees: [{ kind: 'business' }], minutes: 30 }), { id: 'n1', at: at(1), text: 'Invoices arrive by email.' }) as CallState), endedAt: at(20) });
const input = (s: CallState, by: string | null, keptKey: string | null = null) => ({
  s, review: buildReview(s, ctx), choice: { ticked: new Set<string>() }, ctx, takenKeys: ['ans-1'], keptKey,
  by: { id: 'u-1', name: by }, endedAt: at(20), at: at(21), date: '28 November 2026',
});

/** A call with something to record (the analyst's own question, ticked), so Save writes an edit. */
const toRecord = (by: string | null, keptKey: string | null = null) => {
  const s: CallState = { ...call(), own: [{ key: 'own:1', question: 'Who signs off a credit note?' }] };
  const review = buildReview(s, ctx);
  return { ...input(s, by, keptKey), review, choice: { ticked: new Set(review.own.map(x => x.id)) } };
};

/** The store's two writes, recorded; the edit fails as asked. */
function writes(edit: 'ok' | 'throws' | 'refused') {
  const kept: NotesSource[] = [];
  const w: SaveWrites = {
    addSource: async src => { kept.push(src); },
    apply: async (op, _summary) => {
      if (edit === 'throws') throw new Error('The server could not be reached');
      if (edit === 'refused') return { error: 'The draft moved on' };
      return { model: op(gold).model };
    },
  };
  return { kept, w };
}

test('who saved is a name, never an email address: the notes\' title then names no one', () => {
  assert.equal(savedBy('Asha'), 'Asha');
  assert.equal(savedBy('  '), undefined);
  assert.equal(savedBy(null), undefined);
  assert.equal(savedBy('asha@example.com'), undefined);
  const s = call();
  assert.equal(callNotesSource(s, { takenKeys: [], by: 'asha@example.com', endedAt: at(20), timeZone: 'UTC' })!.title, 'Call notes, 28 November 2026, 09:00 to 09:20');
});

test('Save keeps the notes with the person\'s name, or with no name; never an email address', async () => {
  for (const [by, title] of [['Asha', 'Call notes by Asha, 28 November 2026, 09:00 to 09:20'], ['asha@example.com', 'Call notes, 28 November 2026, 09:00 to 09:20'], [null, 'Call notes, 28 November 2026, 09:00 to 09:20']] as const) {
    const { kept, w } = writes('ok');
    const r = await saveCall(input(call(), by), w);
    assert.equal(r.ok, true);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.title, title);
    assert.ok(!kept[0]!.title.includes('@'));
  }
});

test('the edit fails after the notes were kept in the same press: it says the notes are kept, and a retry adds no second source', async () => {
  const thrown = writes('throws');
  const r = await saveCall(toRecord('Asha'), thrown.w);
  assert.equal(r.ok, false);
  assert.equal(thrown.kept.length, 1, 'the notes were kept');
  assert.equal(r.key, 'ans-2');
  assert.ok(r.ok === false && r.error.includes('Your notes are kept as source ans-2'), 'not "nothing changed"');
  assert.ok(r.ok === false && !r.error.includes('Nothing changed'));

  const refused = writes('refused');
  const r2 = await saveCall(toRecord('Asha'), refused.w);
  assert.ok(r2.ok === false && r2.error.includes('The draft moved on') && r2.error.includes('ans-2'));

  // The retry with the kept key: no second source, and the edit saved.
  const again = writes('ok');
  const r3 = await saveCall(toRecord('Asha', 'ans-2'), again.w);
  assert.equal(r3.ok, true);
  assert.equal(again.kept.length, 0);
  assert.equal(r3.key, 'ans-2');

  // When keeping the notes itself fails, nothing was saved, and it says so.
  const failing: SaveWrites = { addSource: async () => { throw new Error('No connection'); }, apply: async () => ({ error: null }) };
  const r4 = await saveCall(input(call(), 'Asha'), failing);
  assert.ok(r4.ok === false && r4.key === null && r4.error.includes('Nothing changed'));
});

// The review chat's walk of preview 340, 9 December 2026, and the overnight plan's choice 1: a call saved with nothing
// ticked keeps what was planned and who took part with its notes, writes no edit (the draft's edit number does not move),
// and the evidence pack's "Calls" reads it from there.
test('Save with nothing ticked: the notes keep what was planned and who took part; no edit is written', async () => {
  const { kept, w } = writes('ok');
  let applied = 0;
  const r = await saveCall(input(call(), 'Priya Nair'), { ...w, apply: async op => { applied++; return { model: op(gold).model }; } });
  assert.equal(r.ok, true);
  assert.equal(applied, 0, 'no edit, so the edit number does not move');
  if (r.ok) { assert.equal(r.after, gold); assert.deepEqual(r.counts, { answers: 0, kept: 0, left: 0, wanted: 0 }); }
  assert.equal(kept.length, 1);
  assert.equal(kept[0]!.fileName, callSourceFacts(callFacts(30, ['business']), true));
  assert.deepEqual(readCallSourceFacts(kept[0]!.fileName), { facts: '30 minutes planned, with Process owner or SME', nothingRecorded: true });

  // "Calls" reads it with no History line: what was planned and who took part, and that Save recorded nothing.
  const row = { key: kept[0]!.key, title: kept[0]!.title, createdAt: at(21), archived: false, fileName: kept[0]!.fileName };
  const { calls } = callBlocks(gold, [row], []);
  assert.equal(calls[0]!.facts, '30 minutes planned, with Process owner or SME');
  assert.equal(calls[0]!.nothingRecorded, true);
  const b = new DocBuilder();
  callsSection(b, '8', '7', gold, [row], []);
  const rows = Object.fromEntries((b.sections[0]!.blocks.find(x => x.kind === 'keyValue') as any).rows.map((x: any) => [x.key, x.value.text]));
  assert.equal(rows['Planned, and who took part'], '30 minutes planned, with Process owner or SME');
  assert.equal(rows['Recorded at Save'], CALLS_WORDS.nothingRecorded);
});

test('Save with something to record: the notes keep the facts too, and the edit is written with History\'s line', async () => {
  // The analyst's own question, ticked: something to record.
  const withOwn: CallState = { ...call(), own: [{ key: 'own:1', question: 'Who signs off a credit note?' }] };
  const r2 = buildReview(withOwn, ctx);
  assert.equal(r2.own.length, 1);
  const tick = r2.own[0]!;
  const { kept, w } = writes('ok');
  const summaries: string[] = [];
  const r = await saveCall({ ...input(withOwn, 'Priya Nair'), review: r2, choice: { ticked: new Set([tick.id]) } }, { ...w, apply: async (op, summary) => { summaries.push(summary); return { model: op(gold).model }; } });
  assert.equal(r.ok, true);
  assert.equal(summaries.length, 1);
  assert.deepEqual(readCallSourceFacts(kept[0]!.fileName), { facts: '30 minutes planned, with Process owner or SME', nothingRecorded: false });
  assert.equal(readCallSummary(summaries[0]!)?.facts, '30 minutes planned, with Process owner or SME');
});

test('a source\'s file name that is not a call\'s facts is not read as one', () => {
  for (const name of ['', 'invoice-sop.docx', '30 minutes', 'minutes planned']) assert.equal(readCallSourceFacts(name), null, name);
  assert.deepEqual(readCallSourceFacts('45 minutes planned'), { facts: '45 minutes planned', nothingRecorded: false });
  assert.deepEqual(readCallSourceFacts(callSourceFacts(callFacts(60, ['business', 'it', 'it']), false))?.facts, callFacts(60, ['business', 'it', 'it']));
});

// Overnight plan, round 2, item 4: the server not reached, the session ended, no access: plain words, never the
// browser's or the database's own.
test('a Save the server refuses or cannot take says so in plain words', async () => {
  const cases: [Error, string][] = [
    [new TypeError('Failed to fetch'), TROUBLE_WORDS.unreachable],
    [Object.assign(new Error('JWT expired'), { status: 401 }), TROUBLE_WORDS.session],
    [Object.assign(new Error('new row violates row-level security policy for table "process_sources"'), { status: 403 }), TROUBLE_WORDS.access],
  ];
  for (const [e, words] of cases) {
    const w: SaveWrites = { addSource: async () => { throw e; }, apply: async () => ({ error: null }) };
    const r = await saveCall(toRecord('Asha'), w);
    assert.equal(r.ok, false);
    assert.ok(r.ok === false && r.error.startsWith(`Not saved: ${words}`), r.ok === false ? r.error : '');
    assert.ok(r.ok === false && !/Failed to fetch|JWT|row-level/.test(r.error));
  }
});
