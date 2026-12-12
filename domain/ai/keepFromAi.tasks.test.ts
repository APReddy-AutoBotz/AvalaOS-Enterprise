// #383, review of 11 December 2026: with the workspace keeping a person's own words away from the AI, every AI task
// that sends source passages leaves `own-N` and `ans-N` out and reads the uploaded documents, instead of the whole
// call being refused; and every task of ours labels what it sends, so the server's rule sees a person's words.
//
// The process here (made up) holds one uploaded document ("sop"), Discovery's own words ("own-1") and a saved
// call's answers ("ans-1"). Each test fails if a person's words reach what is sent with the setting on, or (the
// other way round) if the case is built so that nothing of theirs would have been sent anyway.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { keptFromAi, personsWords, sourcesForAi } from './keepFromAi.ts';
import type { Segment } from './gateway.ts';
import type { IngestSegment } from '../ingest/segment.ts';
import type { ProcessModel } from '../processModel/types.ts';
import { briefSegments } from '../plan/readBrief.ts';
import { traitSegments } from '../assess/traits.ts';
import { profileSegments } from '../assess/profileFacts.ts';
import { sourceSegments } from '../assistant/suggest.ts';
import { askFacts, askSegments, type Passage } from '../assistant/ask.ts';
import { workspaceFacts } from '../assistant/workspace.ts';
import { notesSegments } from '../questions/notes.ts';
import { interviewSegments } from '../questions/interview.ts';
import { noticeSegments } from '../discovery/notice.ts';
import { triage } from '../questions/triage.ts';
import { assessProcess } from '../assess/process.ts';
import { loadAskRecord } from '../../journey/process/askRecord.ts';

const gold: ProcessModel = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const t = triage(gold, assessProcess(gold));
const QUESTION = t.items[0]!.question;
const UPLOADED = 'UPLOADED';
const OWN = 'OWNWORDS';
const ANSWERED = 'ANSWERWORDS';
const MARK: Record<string, string> = { sop: UPLOADED, 'own-1': OWN, 'ans-1': ANSWERED };

// One passage each, made to be picked by every task: it quotes the first step's passage (step facts), names a change
// and a tool (the brief's and the profile's cues), and repeats the first open question's words (the look, Ask).
const STEP = gold.steps[0]!;
const QUOTE = STEP.sources[0]!.excerpt;
const words = (key: string) => `${MARK[key]} ${QUOTE}. Currently the team plans to move to a new tool. ${QUESTION}`;
const seg = (key: string): IngestSegment => ({ id: `${key}:1`, sourceId: key, kind: 'paragraph', text: words(key), locator: { section: '1' } });
const SOURCES = ['sop', 'own-1', 'ans-1'].map(key => ({ key, title: key === 'sop' ? 'The SOP (made up)' : key, segments: [seg(key)] }));
// The first step cites each of the three, so the step facts would read all three.
const model: ProcessModel = { ...gold, steps: gold.steps.map((s, i) => (i === 0 ? { ...s, sources: SOURCES.map(x => ({ sourceId: x.key, locator: { section: '1' }, excerpt: QUOTE })) } : s)) };

const person = (segments: readonly Segment[]) => segments.filter(s => personsWords(s.sourceId) || s.text.includes(OWN) || s.text.includes(ANSWERED));
const fromUpload = (segments: readonly Segment[]) => segments.some(s => s.sourceId === 'sop' && s.text.includes(UPLOADED));

/** Every segment that holds a source's words carries that source's key: what the server's rule reads. */
function labelled(segments: readonly Segment[]) {
  for (const s of segments) for (const [key, mark] of Object.entries(MARK)) if (s.text.includes(mark)) assert.equal(s.sourceId, key, `${s.id} holds ${key}'s words but is labelled ${s.sourceId ?? 'with nothing'}`);
}

/** The case for one task: off, a person's words go (and the server would refuse them); on, only the document goes. */
function caseFor(name: string, build: (sources: typeof SOURCES) => Segment[]) {
  test(`${name}: with the setting on, nothing of own-1 or ans-1 is sent, and the uploaded document is`, () => {
    const off = build(sourcesForAi(SOURCES, false));
    labelled(off);
    assert.ok(person(off).length > 0, 'the case must send a person\'s words when the setting is off');
    assert.ok(keptFromAi(true, { action: 'run', segments: off }), 'the server refuses a call that holds them');
    const on = build(sourcesForAi(SOURCES, true));
    labelled(on);
    assert.deepEqual(person(on).map(s => s.id), []);
    assert.ok(fromUpload(on), 'the uploaded document is still read');
    assert.equal(keptFromAi(true, { action: 'run', segments: on }), null);
  });
}

const passagesOf = (sources: typeof SOURCES): Passage[] => sources.flatMap(s => s.segments.map(x => ({ sourceKey: s.key, sourceTitle: s.title, locator: x.locator, text: x.text })));

caseFor('The brief\'s reading (readBrief)', s => briefSegments(model, s).segments);
caseFor('The step facts (stepTraits)', s => traitSegments(model, [model.steps[0]!], s).segments);
caseFor('The profile facts (profileFacts)', s => profileSegments(model, s).segments);
caseFor('The look in the sources (answerFromNotes with passages)', s => sourceSegments(model, [t.items[0]!], passagesOf(s)).segments);
caseFor('Ask Avala\'s Ask tab on a process (askProcess)', s => askSegments(QUESTION, askFacts(QUESTION, { model, passages: passagesOf(s) })));
caseFor('Ask Avala\'s Ask tab on the workspace, naming a process (askWorkspace)', s => askSegments(QUESTION, workspaceFacts(QUESTION, {
  workspace: { name: 'Made-up workspace' }, processesInUse: 1, processes: [], portfolio: null, applications: [], people: [], boards: [], today: '2026-12-11',
} as never, { processId: 'p1', facts: askFacts(QUESTION, { model, passages: passagesOf(s) }) })));

test('Ask\'s record, as the panel loads it: with the setting on, own-1 and ans-1 are not among its passages; when the setting cannot be read, neither', async () => {
  const rows = SOURCES.map(s => ({ id: `row-${s.key}`, key: s.key, title: s.title }));
  const store = (keep: boolean | 'unreadable') => ({
    getKeepFromAi: async () => { if (keep === 'unreadable') throw new Error('made up'); return { on: keep, byId: null, at: null }; },
    getSettings: async () => { throw new Error('none'); }, getAssessmentDecisions: async () => null,
    listRequirements: async () => [], listProjects: async () => [], listMembers: async () => [], listWorkItems: async () => [],
    getSourceSegments: async (id: string) => SOURCES.find(s => `row-${s.key}` === id)!.segments,
  });
  const keys = async (keep: boolean | 'unreadable') => {
    const record = await loadAskRecord(store(keep) as never, { processId: 'p1', workspaceId: 'w1', model, sources: rows as never });
    return [...new Set((record.passages ?? []).map(p => p.sourceKey))];
  };
  assert.deepEqual(await keys(false), ['sop', 'own-1', 'ans-1']);
  assert.deepEqual(await keys(true), ['sop']);
  assert.deepEqual(await keys('unreadable'), ['sop']);
});

test('every task of ours labels what it sends: a person\'s notes and answers, Discovery\'s words and a call\'s', () => {
  const notes = `${ANSWERED} The AP lead approves within two days.`;
  for (const segs of [notesSegments(model, [t.items[0]!], notes).segments, interviewSegments(model, t.items[0]!, notes).segments]) {
    const said = segs.filter(s => s.text.includes(ANSWERED));
    assert.ok(said.length > 0);
    for (const s of said) assert.equal(s.sourceId, 'answers');
  }
  // Discovery's noticing: words kept in a source carry its key; words said now and not yet kept carry "answers".
  const notice = noticeSegments(model, [{ ref: 'a', text: `${OWN} kept`, sourceId: 'own-1' }, { ref: 'b', text: `${ANSWERED} said now` }], []).segments;
  assert.equal(notice.find(s => s.text.includes(OWN))!.sourceId, 'own-1');
  assert.equal(notice.find(s => s.text.includes(ANSWERED))!.sourceId, 'answers');
  assert.ok(keptFromAi(true, { action: 'run', segments: notice }));
});

test('every call to the AI in the screens is one of the tasks tested here (a new one fails until it is added)', () => {
  // File → the calls it makes, and the builder each one's segments come from (each tested above, or sending no passage).
  const known: Record<string, number> = {
    'journey/pages/ProcessWorkspace.tsx': 1, // readBrief: briefSegments
    'journey/process/AssessmentStage.tsx': 2, // profileFacts, stepTraits: profileSegments, traitSegments
    'journey/process/sourceLook.ts': 1, // the look: sourceSegments
    'journey/process/AskPanel.tsx': 1, // askProcess, askWorkspace: askSegments
    'journey/process/GapsAssistant.tsx': 1, // notesSegments
    'journey/process/InterviewPanel.tsx': 1, // interviewSegments
    'journey/process/AnswerFromNotes.tsx': 1, // notesSegments
    'journey/process/DiscoveryPanel.tsx': 2, // interviewSegments, noticeSegments
    'journey/process/callNotes.ts': 1, // notesSegments, noticeSegments (one helper, four calls)
    'journey/process/DocumentsStage.tsx': 1, // draftNarrative: the section's brief and the model's facts, no source passage
  };
  const root = new URL('../../', import.meta.url);
  const found: Record<string, number> = {};
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(new URL(dir, root), { withFileTypes: true })) {
      const rel = `${dir}${e.name}`;
      if (e.isDirectory()) { if (e.name !== 'store') walk(`${rel}/`); continue; }
      if (!/\.tsx?$/.test(e.name) || /\.test\./.test(e.name)) continue;
      const n = (fs.readFileSync(new URL(rel, root), 'utf8').match(/\.runAiTask\(/g) ?? []).length;
      if (n) found[rel] = n;
    }
  };
  walk('journey/');
  assert.deepEqual(found, known);
});
