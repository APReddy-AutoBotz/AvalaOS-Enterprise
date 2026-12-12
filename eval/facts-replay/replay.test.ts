// The facts replay (replay.ts): no AI is called and the project is never reached; the project and journey-extract are
// stood in for by a recording `Http`. The passes here are made up from the made-up sample's own passages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CASES } from '../corpus/cases.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { factsListing } from '../../domain/extract/candidates.ts';
import { listingKinds } from '../../domain/extract/factsParts.ts';
import { questionsFound, score } from '../scorer.ts';
import {
  answerCost, answerOf, candidateSet, checkPasses, passRows, readPasses, replayListing, replayOnce, replayRow, REPLAY_ENDED, REPLAY_PART,
  scoreAnswer, scorecard, type Http, type ReplaySource, type StoredPasses, type StoredRun,
} from './replay.ts';

const stored = (JSON.parse(fs.readFileSync(new URL('./stored.json', import.meta.url), 'utf8')) as { runs: StoredRun[] }).runs;
const goldModel = JSON.parse(fs.readFileSync(new URL('../corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const gold = goldModel.openQuestions as { id: string; question: string; matchKeywords?: string[] }[];

async function sample(): Promise<ReplaySource[]> {
  const c = CASES['ap-invoice'];
  const out: ReplaySource[] = [];
  for (const s of c.sources) {
    const bytes = new Uint8Array(fs.readFileSync(new URL(`../corpus/${c.dir}/${s.file}`, import.meta.url)));
    const r = await parseFile({ name: s.file.split('/').pop()!, bytes, sourceId: s.sourceId });
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') out.push({ sourceId: s.sourceId, title: s.title, kind: s.kind, segments: r.segments });
  }
  return out;
}

/** Made-up passes: for each source, a rule, a metric, an unknown and a step quoting its own first passages. */
function passesFor(sources: ReplaySource[], run = '00000000-0000-4000-8000-000000000001'): StoredPasses {
  return {
    run,
    sources: sources.map(s => {
      const [a, b = a, c = a] = s.segments;
      const q = (seg: typeof a) => ({ segmentId: seg.id, excerpt: seg.text.slice(0, 30) });
      return {
        sourceId: s.sourceId,
        facts: {
          roles: [], systems: [], interfaces: [],
          rules: [{ name: `Made-up rule from ${s.sourceId}`, condition: 'an invoice arrives', action: 'log it', ...q(a) }],
          exceptions: [],
          metrics: [{ kind: 'volume', label: `Made-up volume from ${s.sourceId}`, value: 10, low: null, high: null, unit: 'invoices', period: 'a day', appliesTo: '', ...q(b) }],
          unknowns: [{ question: `Made-up unknown from ${s.sourceId}?`, whyItMatters: 'made up', ...q(c) }],
        },
        steps: { steps: [{ name: `Made-up step of ${s.sourceId}`, description: '', actors: [], systems: [], taskType: 'manual', ...q(a) }], decisions: [] },
      };
    }),
  };
}

test('the passes are checked against the sample: a source, a passage or a quote that is not the sample’s is refused', async () => {
  const sources = await sample();
  const good = passesFor(sources);
  assert.deepEqual(checkPasses(good, sources), []);
  const strange = structuredClone(good);
  strange.sources[0].facts.rules[0].excerpt = 'words that are in no passage of the sample';
  strange.sources[1].facts.rules[0].segmentId = 'call-2:9999';
  strange.sources.push({ ...strange.sources[2], sourceId: 'elsewhere' });
  strange.sources.splice(3, 1); // the SOP's passes are missing
  const problems = checkPasses(strange, sources);
  assert.ok(problems.some(p => p.includes('quotes words its passage does not hold')));
  assert.ok(problems.some(p => p.includes('cites a passage it does not have')));
  assert.ok(problems.some(p => p.includes('elsewhere is not a source of the sample')));
  assert.ok(problems.some(p => p.includes('no passes for sop')));
});

test('the answer is given the whole facts listing, numbered as journey-extract numbers it', async () => {
  const sources = await sample();
  const set = candidateSet(passesFor(sources), sources);
  assert.equal(listingKinds(REPLAY_PART), null, 'the conflicts-and-questions answer sees every kind');
  const listing = replayListing(set);
  assert.equal(listing, factsListing(set));
  for (const heading of ['RULES (5)', 'METRICS (5)', 'UNKNOWNS (5)', 'STEP NAMES (context only)']) assert.ok(listing.includes(heading), heading);
  assert.deepEqual(set.items.filter(c => c.kind === 'unknown').map(c => c.id), ['U1', 'U2', 'U3', 'U4', 'U5']);
});

test('the replay run is an extraction check of the sample, marked as a replay, waiting on the facts merge', async () => {
  const sources = await sample();
  const row = replayRow({ run: 'eb8286a4-4b0d-45d1-b272-2a254bfa5978' }, sources, 'a'.repeat(64));
  assert.deepEqual({ kind: row.kind, case_id: row.case_id, ref: row.ref, status: row.status, factsStart: row.input.factsStart }, {
    kind: 'eval', case_id: 'ap-invoice', ref: 'replay:conflicts-questions:eb8286a4-4b0d-45d1-b272-2a254bfa5978', status: 'merging', factsStart: 'pairs',
  });
  assert.equal(row.input.sources.length, 5);
  assert.ok(!('process_id' in row) && !('workspace_id' in row));
  assert.equal(replayRow({ run: 'x' }, sources, 'a'.repeat(64), '11111111-2222-4333-8444-555555555555').workspace_id, '11111111-2222-4333-8444-555555555555');
  // Every part the replay writes passes the database's own check on part names.
  const check = /check \(part ~ '([^']+)'\)/.exec(fs.readFileSync(new URL('../../supabase/migrations/20261120154544_extraction_facts_parts.sql', import.meta.url), 'utf8'))![1];
  const rows = passRows('run', passesFor(sources));
  assert.equal(rows.length, 10);
  for (const r of rows) assert.match(r.part, new RegExp(check));
});

test('the answer is read when it is stored, through a cut-off answer to the two that replaced it', () => {
  const qs = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `Made-up question ${i}?`, whyItMatters: 'made up', members: [] }));
  assert.deepEqual(answerOf({}), { state: 'waiting' });
  const whole = answerOf({ [REPLAY_PART]: { data: { questions: qs(3), conflicts: [{ summary: 'Made up', about: 'other', members: [] }] }, usage: { input: 9000, output: 2000 } } });
  assert.equal(whole.state, 'answered');
  if (whole.state === 'answered') assert.deepEqual([whole.questions.length, whole.conflicts.length, whole.usage, whole.split], [3, 1, { input: 9000, output: 2000 }, false]);
  const cut = { [REPLAY_PART]: { splitInto: ['conflicts', 'questions'], reason: 'TRUNCATED', usage: { input: 9000, output: 12000 } }, conflicts: { data: { conflicts: [] }, usage: { input: 8000, output: 900 } } };
  assert.deepEqual(answerOf(cut), { state: 'waiting' }, 'one of the two still to come');
  const both = answerOf({ ...cut, questions: { data: { questions: qs(4) }, usage: { input: 8000, output: 1700 } } });
  assert.equal(both.state, 'answered');
  if (both.state === 'answered') assert.deepEqual([both.questions.length, both.usage, both.split], [4, { input: 25000, output: 14600 }, true]);
});

test('a replayed answer is scored by the scorer’s own rule for open questions', () => {
  // The scorer's recall on a model, and the replay's on the same questions, are one rule (questionsFound).
  const some = gold.slice(0, 7).map(q => ({ question: q.question, whyItMatters: '' }));
  const model = { ...goldModel, openQuestions: some.map((q, i) => ({ ...gold[i], ...q })) };
  assert.equal(score(goldModel, model).openQuestionRecall, questionsFound(some, gold).found.length / gold.length);
  const r = scoreAnswer('eb8286a4', { state: 'answered', questions: some.map(q => ({ ...q, members: [] })), conflicts: [], usage: { input: 1, output: 1 }, split: false }, gold);
  assert.deepEqual([r.questions, r.found.length, r.missed], [7, 7, gold.slice(7).map(q => q.id)]);
  assert.deepEqual(questionsFound([{ question: 'How long does a non-PO invoice take to handle?' }], gold).found, ['q-aht-nonpo']);
  assert.deepEqual(questionsFound([{ question: 'How long does a non-PO invoice take?', whyItMatters: 'Handling time sizes the work.' }], gold).found, [], '"handling" is not "handle": the scorer’s words as they are');
});

test('the stored checks: fifteen, as read; their mean, and what one answer costs', () => {
  assert.equal(stored.length, 15);
  for (const s of stored) {
    assert.match(s.run, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    for (const id of s.missed) assert.ok(gold.some(g => g.id === id), id);
  }
  assert.equal((stored.reduce((a, s) => a + s.questions, 0) / stored.length).toFixed(1), '25.3', 'the plan’s mean');
  const cost = answerCost(stored);
  assert.deepEqual(cost, { input: 8805, output: 2310, total: 11115, answers: 11 });
  const lines = scorecard(stored, [], gold.length);
  assert.ok(lines.includes('Questions: stored mean 25.3 (20 to 30); replayed mean — (—).'));
  assert.ok(lines.includes('Missed: stored q-aht-nonpo (13), q-dept-head (1), q-invoice-api (11).'));
});

/** A stand-in for the project: records every call and answers as journey-extract would. */
function standIn(answers: { extract?: number; parts?: unknown[][]; status?: string } = {}) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const parts = [...(answers.parts ?? [])];
  const http: Http = {
    get: async p => {
      calls.push({ method: 'GET', path: p });
      if (p.startsWith('extraction_run_parts') && p.includes('like.pass:*')) return [
        { part: 'pass:facts:call-1', output: { data: { rules: [] } } }, { part: 'pass:steps:call-1', output: { data: { steps: [] } } }, { part: 'merge:facts', output: {} },
      ];
      if (p.startsWith('extraction_run_parts')) return parts.shift() ?? [];
      return [{ status: answers.status ?? 'merging' }];
    },
    post: async (p, body) => { calls.push({ method: 'POST', path: p, body }); return p === 'extraction_runs' ? [{ id: 'replay-run' }] : null; },
    patch: async (p, body) => { calls.push({ method: 'PATCH', path: p, body }); return null; },
    extract: async body => { calls.push({ method: 'EXTRACT', path: String(body.action), body }); return answers.extract ?? 202; },
  };
  return { http, calls };
}

test('reading the stored checks uses GET only', async () => {
  const { http, calls } = standIn();
  const passes = await readPasses(http, 'eb8286a4-4b0d-45d1-b272-2a254bfa5978');
  assert.deepEqual(passes.sources.map(s => s.sourceId), ['call-1']);
  assert.deepEqual(calls.map(c => c.method), ['GET']);
  await assert.rejects(readPasses(http, "x' or 1=1"), /named by its id/);
});

test('one replay: the run, its passes, the one answer asked for, read back, and the run ended', async () => {
  const sources = await sample();
  const s = stored[0];
  const wait = async () => {};
  const answered = [{ part: `facts:${REPLAY_PART}`, output: { data: { questions: [{ question: 'Made up?', whyItMatters: '', members: [] }], conflicts: [] }, usage: { input: 9000, output: 2000 } } }];
  const one = standIn({ parts: [[], answered] });
  const r = await replayOnce(one.http, { stored: s, passes: passesFor(sources, s.run), sources, token: 't'.repeat(48), tokenHash: 'a'.repeat(64), wait });
  assert.ok('answer' in r);
  assert.deepEqual(one.calls.map(c => `${c.method} ${c.path.split('?')[0]}`), [
    'POST extraction_runs', 'POST extraction_run_parts', 'EXTRACT merge', 'GET extraction_run_parts', 'GET extraction_runs', 'GET extraction_run_parts', 'PATCH extraction_runs',
  ]);
  assert.deepEqual(one.calls[2].body, { action: 'merge', runId: 'replay-run', token: 't'.repeat(48), which: 'facts', part: REPLAY_PART });
  assert.deepEqual(one.calls.at(-1), { method: 'PATCH', path: 'extraction_runs?id=eq.replay-run&status=eq.merging', body: { status: 'failed', error: REPLAY_ENDED } });

  const failed = standIn({ status: 'failed' });
  assert.deepEqual(await replayOnce(failed.http, { stored: s, passes: passesFor(sources, s.run), sources, token: 't'.repeat(48), tokenHash: 'a'.repeat(64), wait }), { failed: 'the answer failed (see the run in extraction_runs)' });
  assert.equal(failed.calls.at(-1)!.method, 'PATCH', 'ended either way');
  const refused = standIn({ extract: 404 });
  assert.deepEqual(await replayOnce(refused.http, { stored: s, passes: passesFor(sources, s.run), sources, token: 't'.repeat(48), tokenHash: 'a'.repeat(64), wait }), { failed: 'journey-extract did not take the request (404)' });
  assert.equal(refused.calls.at(-1)!.method, 'PATCH');
});
