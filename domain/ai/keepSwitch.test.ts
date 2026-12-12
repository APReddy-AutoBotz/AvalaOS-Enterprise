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

test('the four sentences are the owner\'s, word for word (approved 12 December 2026)', () => {
  // claude/review-keep-from-ai-second-look-11-dec.md, "The words". Change them only on the owner's word.
  assert.equal(KEEP_SWITCH.what, 'When this is on, the AI does not read what people type or say in Discovery, notes pasted to answer questions, answers typed in Ask Avala\'s Questions tab, or a call\'s notes. Spoken answers are not written down.');
  assert.equal(KEEP_SWITCH.stillWorks, 'Still works: the documents you upload are read, and people type and choose their answers themselves. What people save becomes part of the process record, which Ask Avala and "Draft with AI" still use. A question typed into Ask Avala is still sent.');
  assert.equal(KEEP_SWITCH.nowOn, 'Switched on. From now on, the AI does not read what people type, say or note in this workspace.');
  assert.equal(KEEP_PRIVACY_SENTENCE, 'A workspace can stop the AI reading what people type, say or note in Discovery, answers and calls. The documents it uploads are still read, and so is the process record its people have saved.');
});

test('no line promises that nothing a person types is sent: the record and Ask Avala\'s questions still are', () => {
  for (const w of [...Object.values(KEEP_SWITCH), KEEP_PRIVACY_SENTENCE]) {
    assert.doesNotMatch(w, /sends the AI nothing|nothing (?:people|a person) (?:type|types)[^.]*sent|is sent to the AI/i, w);
  }
});

test('the privacy page says it, in its AI section, from the release that carries the switch', async () => {
  // The twenty-second release's own commit put it there. Taking it out, or moving it to another section, fails this.
  const { TRUST } = await import('../site/trust.ts');
  const ai = TRUST.privacy.sections.find(s => s.id === 'ai')!;
  assert.equal(ai.body.filter(b => b === KEEP_PRIVACY_SENTENCE).length, 1);
});
