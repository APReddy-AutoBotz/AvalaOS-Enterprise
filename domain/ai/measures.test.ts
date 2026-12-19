// The providers' list (tranche 5, awaits the owner's decision): one list of measures, what each provider passed, and
// two views that, tonight, change nothing on screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_PROVIDERS, selectableProviders, type AiProvider } from './providers.ts';
import { CALLS_MEASURED_ON } from '../meeting/measured.ts';
import { callsMeasured, measureRows, offered, OFFERED_MEANWHILE, PASSED, passDate, passedAll, PROVIDER_MEASURES, standingLine } from './measures.ts';

const PROVIDERS = Object.keys(AI_PROVIDERS) as AiProvider[];

test('the list: six measures, each once, each with what it covers, how it runs and its target', () => {
  assert.deepEqual(PROVIDER_MEASURES.map(m => m.id), ['extraction', 'call_replay', 'interview', 'suggest', 'several', 'discovery']);
  for (const m of PROVIDER_MEASURES) for (const k of ['name', 'covers', 'run', 'target'] as const) assert.ok(m[k].trim(), `${m.id}.${k}`);
  // Set B runs only on the platform key, so no measure of a provider names it.
  assert.ok(!PROVIDER_MEASURES.some(m => /set B|\bB\b/.test(m.run)));
});

test('what each provider passed: known measures, each once, with a date and where it is written', () => {
  for (const p of PROVIDERS) {
    const ids = PASSED[p].map(x => x.measure);
    assert.equal(new Set(ids).size, ids.length, `${p}: each measure once`);
    for (const x of PASSED[p]) {
      assert.ok(PROVIDER_MEASURES.some(m => m.id === x.measure), `${p}: ${x.measure} is in the list`);
      assert.match(x.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(!Number.isNaN(Date.parse(x.date)));
      assert.ok(x.report.trim());
      assert.ok(x.run === null || /^\d+$/.test(x.run), `${p}: a run's id is GitHub's number`);
    }
  }
  assert.equal(passDate('2026-12-07'), '7 December 2026');
});

test('tonight nothing changes on screen: "offered" is what "checked" is, and "measured for calls" what the briefing uses', () => {
  for (const p of PROVIDERS) {
    assert.equal(offered(p), AI_PROVIDERS[p].checked, `${p}: offered`);
    assert.equal(callsMeasured(p), CALLS_MEASURED_ON.includes(p), `${p}: calls measured`);
  }
  assert.deepEqual(PROVIDERS.filter(offered), selectableProviders(false));
});

test('"offered" means every measure passed; a provider offered meanwhile says why, and no provider is kept there once it has passed', () => {
  for (const p of PROVIDERS) {
    if (p in OFFERED_MEANWHILE) assert.ok(!passedAll(p), `${p}: once every measure is passed, take it out of OFFERED_MEANWHILE`);
    assert.equal(offered(p), passedAll(p) || p in OFFERED_MEANWHILE);
  }
  assert.deepEqual(Object.keys(OFFERED_MEANWHILE).sort(), ['azure_openai', 'openai']);
  assert.equal(passedAll('anthropic'), false);
  assert.equal(offered('anthropic'), false, 'Anthropic failed its extraction check and stays not offered');
});

test('the rows and the line the platform owner reads', () => {
  const rows = measureRows('openai');
  assert.equal(rows.length, PROVIDER_MEASURES.length);
  assert.deepEqual(rows.filter(r => r.pass).map(r => r.measure.id), ['extraction', 'call_replay', 'interview', 'suggest']);
  assert.match(standingLine('openai'), /^OpenAI has passed 4 of 6 measures\. It stays offered until the owner decides: /);
  assert.match(standingLine('azure_openai'), /^Azure OpenAI has passed 0 of 6 measures\. It stays offered until the owner decides: /);
  assert.equal(standingLine('mistral'), 'Mistral AI has passed 0 of 6 measures, so it is not offered to workspaces.');
});
