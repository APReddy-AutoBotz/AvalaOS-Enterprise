// The switch in Settings → AI that keeps a person's words away from the AI (owner's yes to #383, choice 4A).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_PRIVACY_SENTENCE, KEEP_SWITCH, keepStateLine } from './keepSwitch.ts';
import { KEPT_FROM_AI_WORDS } from './keepFromAi.ts';

const when = (iso: string) => `<${iso}>`;
const names: Record<string, string> = { u1: 'Asha Rao', u2: 'ravi@example.test' };
const nameOf = (id: string) => names[id];

test('the line says on or off, since when and by whom, by name', () => {
  assert.equal(keepStateLine({ on: false, byId: null, at: null }, nameOf, when), 'Off.');
  assert.equal(keepStateLine({ on: true, byId: 'u1', at: 't' }, nameOf, when), 'On since <t>, switched on by Asha Rao.');
  assert.equal(keepStateLine({ on: false, byId: 'u1', at: 't' }, nameOf, when), 'Off since <t>, switched off by Asha Rao.');
});

test('never an email address, and "Not recorded" for someone no longer found', () => {
  assert.equal(keepStateLine({ on: true, byId: 'u2', at: 't' }, nameOf, when), 'On since <t>, switched on by Not recorded.');
  assert.doesNotMatch(keepStateLine({ on: true, byId: 'u2', at: 't' }, nameOf, when), /@/);
  assert.equal(keepStateLine({ on: true, byId: 'gone', at: 't' }, nameOf, when), 'On since <t>, switched on by Not recorded.');
  assert.equal(keepStateLine({ on: true, byId: null, at: 't' }, nameOf, when), 'On since <t>, switched on by Not recorded.');
});

test('the words: what still works names uploaded documents and typing and choosing answers', () => {
  assert.match(KEEP_SWITCH.stillWorks, /documents you upload are read/);
  assert.match(KEEP_SWITCH.stillWorks, /type and choose their answers/);
  // The screens' refusal (#383) and the switch say the same: typing and choosing still work.
  assert.match(KEPT_FROM_AI_WORDS, /Choosing and typing the answer still work\./);
  for (const w of Object.values(KEEP_SWITCH)) assert.doesNotMatch(w, /organisation|Discovery answers and notes away/);
});

test('the privacy sentence is prepared, not yet on the privacy page', async () => {
  assert.equal(KEEP_PRIVACY_SENTENCE, 'A workspace can keep what people type, say or note in Discovery, answers and calls away from the AI; the documents it uploads are still read.');
  const { readFileSync } = await import('node:fs');
  const trust = readFileSync(new URL('../site/trust.ts', import.meta.url), 'utf8');
  assert.ok(!trust.includes('keep what people type, say or note'), 'added by the release\'s own commit only');
});
