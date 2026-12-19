import test from 'node:test';
import assert from 'node:assert/strict';
import { passesLeft, readingVersionText, REUSE, reusablePasses, reusedReport, sameSource, type FailedRun, type RunSource, type StoredPart } from './reuse.ts';

const NOW = new Date('2026-12-11T01:00:00Z');
const seg = (id: string, text: string) => ({ id, sourceId: id.split(':')[0]!, kind: 'paragraph', text, locator: { section: id } });
const SOP: RunSource = { sourceId: 'sop', title: 'SOP', kind: 'docx', segments: [seg('sop:1', 'Log the invoice in the AP tracker.'), seg('sop:2', 'Check for duplicates in SAP.')] };
const CALL: RunSource = { sourceId: 'call-1', title: 'Discovery call', kind: 'vtt', segments: [seg('call-1:1', 'We get about 9,000 invoices a month.')] };
const V = 'v-1';
const failed = (over: Partial<FailedRun> = {}): FailedRun => ({ id: 'run-a', status: 'failed', kind: 'process', createdAt: '2026-12-11T00:30:00Z', input: { readingVersion: V, sources: [SOP, CALL] }, ...over });
const pass = (name: string, usage: unknown = { input: 1200, output: 400 }, extra: Record<string, unknown> = {}): StoredPart => ({ part: name, output: { data: { steps: [] }, dropped: [], usage, ...extra } });
const PARTS = [pass('pass:facts:sop'), pass('pass:steps:sop'), pass('pass:facts:call-1'), pass('pass:steps:call-1', { input: 900, output: 300 }), { part: 'merge:flow', output: { steps: [] } }, { part: 'failed:merge', output: {} }];

test('every pass of a recent failed reading of the same sources, version and model is taken over, with what it saved', () => {
  const r = reusablePasses({ now: NOW, version: V, sources: [SOP, CALL], failed: failed(), parts: PARTS });
  assert.deepEqual(r.map(x => x.part), ['pass:facts:sop', 'pass:steps:sop', 'pass:facts:call-1', 'pass:steps:call-1'], 'passes only: a merge is never taken over');
  assert.deepEqual(r[3]!.saved, { input: 900, output: 300 });
  assert.deepEqual(r[0]!.output, { data: { steps: [] }, dropped: [], usage: { input: 0, output: 0 }, reusedFrom: 'run-a', saved: { input: 1200, output: 400 } });
  assert.deepEqual(passesLeft(['sop', 'call-1'], r), []);
});

test('a source changed by one word, retitled, re-marked or archived is read afresh; the others are taken over', () => {
  const changed: RunSource = { ...SOP, segments: [SOP.segments[0]!, { ...SOP.segments[1]!, text: 'Check for duplicates in SAP and the tracker.' }] };
  for (const now of [changed, { ...SOP, title: 'SOP v2' }, { ...SOP, inferred: true }, { ...SOP, segments: SOP.segments.slice(0, 1) }, { ...SOP, segments: [{ ...SOP.segments[0]!, locator: { section: 'x' } }, SOP.segments[1]!] }]) {
    const r = reusablePasses({ now: NOW, version: V, sources: [now, CALL], failed: failed(), parts: PARTS });
    assert.deepEqual(r.map(x => x.sourceId), ['call-1', 'call-1']);
    assert.deepEqual(passesLeft(['sop', 'call-1'], r), [{ sourceId: 'sop', pass: 'facts' }, { sourceId: 'sop', pass: 'steps' }]);
  }
  // Archived since: not among the new reading's sources, so nothing of it is stored in the new run.
  const r = reusablePasses({ now: NOW, version: V, sources: [CALL], failed: failed(), parts: PARTS });
  assert.deepEqual(r.map(x => x.part), ['pass:facts:call-1', 'pass:steps:call-1']);
  // A source added since is read afresh.
  const added: RunSource = { sourceId: 'own-1', title: 'Description', kind: 'text', segments: [seg('own-1:1', 'Words.')] };
  assert.deepEqual(passesLeft(['sop', 'call-1', 'own-1'], reusablePasses({ now: NOW, version: V, sources: [SOP, CALL, added], failed: failed(), parts: PARTS })), [{ sourceId: 'own-1', pass: 'facts' }, { sourceId: 'own-1', pass: 'steps' }]);
});

test('when in any doubt, nothing is taken over', () => {
  const none = (f: FailedRun | null, parts: StoredPart[] = PARTS, version = V) => assert.deepEqual(reusablePasses({ now: NOW, version, sources: [SOP, CALL], failed: f, parts }), []);
  none(null);
  none(failed({ status: 'done' }), PARTS);
  none(failed({ status: 'running' }));
  none(failed({ kind: 'eval' }), PARTS);
  none(failed(), PARTS, 'v-2');                                     // another reading code or model
  none(failed({ input: { sources: [SOP, CALL] } }));                // a run from before versions
  none(failed(), PARTS, '');
  none(failed({ input: null }));
  none(failed({ createdAt: new Date(NOW.getTime() - REUSE.maxAgeMs - 1).toISOString() })); // too old
  none(failed({ createdAt: '2026-12-11T02:00:00Z' }));               // a clock that does not add up
  none(failed(), [pass('pass:facts:sop', null), pass('pass:steps:sop', { input: -1, output: 3 })]); // no record of what it used
  none(failed(), [{ part: 'pass:facts:sop', output: { dropped: [] } }]); // no data
  none(failed({ input: { readingVersion: V, sources: [CALL] } }), [pass('pass:facts:sop')]); // the failed run did not read it
});

test('a pass taken over twice keeps the tokens it first saved and the run it first came from', () => {
  const again = reusablePasses({ now: NOW, version: V, sources: [SOP], failed: failed(), parts: [pass('pass:facts:sop', { input: 0, output: 0 }, { reusedFrom: 'run-0', saved: { input: 1200, output: 400 } })] });
  assert.deepEqual([again[0]!.from, again[0]!.saved], ['run-0', { input: 1200, output: 400 }]);
});

test('the report lists each pass taken over and the tokens saved', () => {
  const r = reusablePasses({ now: NOW, version: V, sources: [SOP, CALL], failed: failed(), parts: PARTS });
  const stored: StoredPart[] = [...r.map(x => ({ part: x.part, output: x.output })), pass('pass:facts:own-1')];
  const rep = reusedReport(stored);
  assert.equal(rep.passes.length, 4);
  assert.equal(rep.savedTokens, 3 * 1600 + 1200);
  assert.deepEqual(reusedReport([pass('pass:facts:sop')]), { passes: [], savedTokens: 0 });
});

test('the reading version changes with the passes\' instructions, the pass code, the provider, the model, the address and the effort', () => {
  const base = { provider: 'openai', model: 'gpt-5.5', endpoint: null };
  const v = readingVersionText(base);
  assert.equal(v, readingVersionText({ ...base }));
  for (const other of [{ ...base, model: 'gpt-5.6' }, { ...base, provider: 'anthropic' }, { ...base, endpoint: 'https://example.openai.azure.com' }, { ...base, effort: 'medium' }]) assert.notEqual(readingVersionText(other), v);
  assert.match(v, /"pass":"\d{4}-\d{2}-\d{2}\.\d+"/);
  assert.match(v, /source_facts/);
  assert.match(v, /source_steps/);
});

test('sameSource compares every passage', () => {
  assert.equal(sameSource(SOP, structuredClone(SOP)), true);
  assert.equal(sameSource(SOP, { ...SOP, sourceId: 'sop2' }), false);
  assert.equal(sameSource(SOP, { ...SOP, kind: 'pdf' }), false);
  assert.equal(sameSource(SOP, { ...SOP, segments: [...SOP.segments].reverse() }), false);
});
