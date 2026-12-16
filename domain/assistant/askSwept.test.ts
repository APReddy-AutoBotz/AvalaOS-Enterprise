// Ask Avala, swept with the stand-in (second chat, overnight plan of 16 December 2026, block 3): every kind of
// question it offers, on a process (assessed and documented as it is), a board and the workspace; whatever an answer
// cites exists where it says; with the keep-from-AI switch on, nothing kept away is in what the browser would send;
// and each refusal reads in plain words. No AI: the reply is a stand-in, checked by the gateway's own rule.
// MADE UP FOR AVALA OS: the demo's sample and every added source are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { boardSubject, processSubject, workspaceSubject, STARTERS, STARTERS_AS_IS, type AskSubject } from '../../journey/process/askSubjects.ts';
import { askFailure, askSegments, readAnswer, type Fact, type Target } from './ask.ts';
import { verifyExcerpts, comparable } from '../ai/gateway.ts';
import { troubleWords } from '../site/trouble.ts';
import { setPurpose } from '../processModel/patch.ts';
import { stagesFor } from '../workspace/modules.ts';
import type { ProcessModel } from '../processModel/types.ts';
import type { JourneyStore, SourceRow } from '../../journey/store/types.ts';

// Three made-up sources the AI must or must not see, each with a word nothing else holds.
const OWN = 'Made-up own words on vendor invoice processing (India, company code 1000): the zebracorn clerk keys every invoice twice.';
const NOTES = 'Made-up call notes on vendor invoice processing (India, company code 1000): the quokkafin team parks invoices on Fridays.';
const ARCHIVED = 'Made-up old procedure for vendor invoice processing (India, company code 1000): the narwhalpost approver signs on paper.';
const DOC = 'Made-up procedure for vendor invoice processing (India, company code 1000): the axolotlic check runs before posting.';
const WORD = { own: 'zebracorn', notes: 'quokkafin', archived: 'narwhalpost', doc: 'axolotlic' };
// Words of each passage that no question here holds: what is looked for in what is sent.
const SAID = { own: 'keys every invoice twice', notes: 'parks invoices on Fridays', archived: 'signs on paper', doc: 'runs before posting' };

const segment = (key: string, text: string) => ({ id: `${key}#1`, sourceId: key, kind: 'text' as const, locator: { lineStart: 1, lineEnd: 1 }, text });

async function setUp() {
  const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
  const store = createMemoryStore({ demo }) as JourneyStore;
  const ws = (await store.listWorkspaces())[0]!;
  const p = (await store.listProcesses(ws.id))[0]!;
  const add = (key: string, title: string, text: string) => store.addSource(p.id, { key, title, fileName: `${key}.txt`, format: 'text' as never, kind: 'document', inferred: false, warnings: [], byteSize: text.length, segments: [segment(key, text) as never] });
  await add('own-9', 'Described in own words (made up)', OWN);
  await add('ans-9', 'Call notes (made up)', NOTES);
  await add('doc-98', 'A made-up procedure', DOC);
  const old = await add('doc-99', 'An old made-up procedure', ARCHIVED);
  await store.archiveSource(old.id);
  const revisions = await store.listRevisions(p.id);
  const model = (await store.getModel((revisions.find(r => r.state === 'working') ?? revisions[0])!.id))!;
  const projects = await store.listProjects(ws.id);
  return { store, ws, p, model, project: projects[0]! };
}

/** What the browser would send for a question: the task's segments, as the panel builds them. */
async function sent(subject: AskSubject, record: unknown, q: string): Promise<{ text: string; facts: Fact[] }> {
  const facts = await subject.facts(q, record);
  return { text: JSON.stringify(askSegments(q, facts, [])), facts };
}

/** Whether a cited target exists where it says, in the store as it stands. */
async function exists(store: JourneyStore, t: Target, ctx: { processId: string; model: ProcessModel; sources: SourceRow[]; workspaceId: string }): Promise<string | null> {
  switch (t.kind) {
    case 'step': return ctx.model.steps.some(s => s.id === t.stepId) ? null : `no step ${t.stepId}`;
    case 'assessment': return !t.stepId || ctx.model.steps.some(s => s.id === t.stepId) ? null : `no step ${t.stepId}`;
    case 'requirement': return (await store.listRequirements(ctx.processId)).some(r => r.code === t.code && r.state === 'active') ? null : `no active requirement ${t.code}`;
    case 'item': {
      const items = (await store.listWorkItems(t.projectId)).filter(i => i.id === t.itemId);
      return items.length ? null : `no board item ${t.itemId}`;
    }
    case 'board': return (await store.listProjects(ctx.workspaceId)).some(x => x.id === t.projectId) ? null : `no board ${t.projectId}`;
    case 'open-process': return (await store.listProcesses(ctx.workspaceId)).some(x => x.id === t.processId) ? null : `no process ${t.processId}`;
    case 'within': {
      const model = t.processId === ctx.processId ? ctx.model : null;
      return model ? exists(store, t.target, ctx) : null;
    }
    case 'platform': return stagesFor(['assess', 'documents', 'board']).includes(t.stage as never) || ['sources', 'process'].includes(t.stage) ? null : `no stage ${t.stage}`;
    case 'source': {
      const src = ctx.sources.find(s => s.key === t.ref.sourceId);
      if (!src) return `no source ${t.ref.sourceId}`;
      if (src.archived) return `the source "${src.title}" is archived`;
      const segs = await store.getSourceSegments(src.id);
      const at = segs.filter(s => Object.entries(t.ref.locator).every(([k, v]) => v === undefined || (s.locator as Record<string, unknown>)[k] === v));
      return at.some(s => comparable(s.text).norm.includes(comparable(t.ref.excerpt).norm)) ? null : `"${t.ref.excerpt.slice(0, 40)}" is not at ${JSON.stringify(t.ref.locator)} in ${src.title}`;
    }
    default: return null;
  }
}

/** A stand-in reply citing every fact sent with a few of its own words, as a good answer would. */
function standInReply(facts: Fact[]) {
  // The sources' passages first, so they are among the sentences an answer may hold.
  const order = [...facts.filter(f => f.target.kind === 'source' || (f.target.kind === 'within' && f.target.target.kind === 'source')), ...facts.filter(f => !(f.target.kind === 'source' || (f.target.kind === 'within' && f.target.target.kind === 'source')))];
  return { sentences: order.slice(0, 9).map((f, i) => ({ text: `Made-up point ${i + 1}.`, segmentId: f.id, excerpt: f.text.slice(0, 30), role: i === 0 ? 'answer' : 'point', group: 'Made-up' })), missing: '' };
}

test('with the switch on, nothing a person typed, said or noted is in what Ask Avala sends; an archived source never is', async () => {
  const { store, ws, p, model, project } = await setUp();
  const sources = await store.listSources(p.id);
  const subjects = (): [string, AskSubject][] => [
    ['the process', processSubject(store, { processId: p.id, workspaceId: ws.id, model, sources })],
    ['the board', boardSubject(store, { workspaceId: ws.id, project: { id: project.id, name: project.name } })],
    ['the workspace', workspaceSubject(store, { workspace: { id: ws.id, name: ws.name }, processesInUse: true, boardsInUse: true })],
  ];
  // Questions offered on each, and questions that name each made-up source's own word, about the process by name.
  const named = (w: string) => `About ${model.meta.name}: what does the ${w} part say?`;
  const found: string[] = [];
  for (const on of [false, true]) {
    await store.setKeepFromAi(ws.id, on);
    for (const [name, subject] of subjects()) {
      const record = await subject.load();
      for (const q of [...subject.suggested, ...Object.values(WORD).map(named)]) {
        const { text } = await sent(subject, record, q);
        if (text.includes(SAID.archived)) found.push(`${name}, switch ${on ? 'on' : 'off'}, "${q}": the archived source is sent`);
        if (on && (text.includes(SAID.own) || text.includes(SAID.notes))) found.push(`${name}, switch on, "${q}": a person's own words are sent`);
      }
    }
  }
  // The test can see them: with the switch off, a question naming them sends the person's words and the document.
  await store.setKeepFromAi(ws.id, false);
  const off = processSubject(store, { processId: p.id, workspaceId: ws.id, model, sources });
  const recOff = await off.load();
  assert.ok((await sent(off, recOff, named(WORD.own))).text.includes(SAID.own), 'with the switch off, own words are sent');
  assert.ok((await sent(off, recOff, named(WORD.doc))).text.includes(SAID.doc), 'an uploaded document is sent');
  await store.setKeepFromAi(ws.id, true);
  const recOn = await off.load();
  assert.ok((await sent(off, recOn, named(WORD.doc))).text.includes(SAID.doc), 'with the switch on, an uploaded document is still sent');
  assert.deepEqual(found, []);
});

test('every question Ask Avala offers, on every subject: whatever a stand-in answer cites exists where it says', async () => {
  const { store, ws, p, model, project } = await setUp();
  const sources = await store.listSources(p.id);
  const asIs = setPurpose(model, { value: 'as_is', by: null, at: '2026-12-16T00:00:00Z' }).model;
  const cases: [string, AskSubject, ProcessModel][] = [
    ['the process', processSubject(store, { processId: p.id, workspaceId: ws.id, model, sources }), model],
    ['the process documented as it is', processSubject(store, { processId: p.id, workspaceId: ws.id, model: asIs, sources }), asIs],
    ['the board', boardSubject(store, { workspaceId: ws.id, project: { id: project.id, name: project.name } }), model],
    ['the workspace', workspaceSubject(store, { workspace: { id: ws.id, name: ws.name }, processesInUse: true, boardsInUse: true }), model],
  ];
  assert.deepEqual(cases[0]![1].suggested, [...STARTERS.process]);
  assert.deepEqual(cases[1]![1].suggested, [...STARTERS_AS_IS]);
  const found: string[] = [];
  let cited = 0;
  for (const [name, subject, m] of cases) {
    const record = await subject.load();
    for (const q of [...subject.suggested, `What does ${WORD.doc} say?`, `What does ${WORD.archived} say?`, `About ${model.meta.name}: what does the ${WORD.doc} check do?`]) {
      const { facts } = await sent(subject, record, q);
      const v = verifyExcerpts(standInReply(facts), ['sentences'], facts.map(f => ({ id: f.id, text: f.text })) as never);
      const answer = readAnswer(v.data, facts);
      for (const s of answer.sentences) {
        cited++;
        const why = await exists(store, s.fact.target, { processId: p.id, model: m, sources, workspaceId: ws.id });
        if (why) found.push(`${name}, "${q}": ${s.fact.label}: ${why}`);
      }
    }
  }
  assert.ok(cited > 50, `only ${cited} citations`);
  assert.deepEqual(found, []);
});

test('each refusal reads in plain words: no code, no provider\'s message, no JSON', () => {
  // Every code journey-ai answers a question with, with the message it sends (supabase/functions/journey-ai/index.ts
  // and the providers' readers in domain/ai), as a StoreError carries them to the panel.
  const refusals: { code: string; message: string }[] = [
    { code: 'INVALID_OUTPUT', message: 'Output was not valid JSON.' },
    { code: 'INVALID_OUTPUT', message: 'No output text.' },
    { code: 'INVALID_OUTPUT', message: 'No output.' },
    { code: 'TRUNCATED', message: 'Response incomplete: max_output_tokens.' },
    { code: 'TRUNCATED', message: 'Response incomplete: max_tokens.' },
    { code: 'REFUSED', message: 'The model refused.' },
    { code: 'REFUSED', message: 'I\'m sorry, but I can\'t help with that.' },
    { code: 'PROVIDER_ERROR', message: 'The AI provider answered with an error. Try again in a few minutes.' },
    { code: 'BUDGET_EXCEEDED', message: 'This workspace has used its AI allowance for the month.' },
    { code: 'UNKNOWN_TASK', message: 'Unknown task askProcess.' },
  ];
  const technical = /\b[A-Z][A-Z_]{4,}\b|JSON|max_(output_)?tokens|\bmodel\b|I'm sorry/;
  const found: string[] = [];
  for (const r of refusals) {
    const e = Object.assign(new Error(r.message), { code: r.code, status: 502 });
    const line = askFailure(troubleWords(e), r.code);
    if (technical.test(line) || !/[.]$/.test(line)) found.push(`${r.code} "${r.message}" reads "${line}"`);
  }
  assert.deepEqual(found, []);
});
