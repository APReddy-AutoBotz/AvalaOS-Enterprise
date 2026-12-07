// The doors (hold-back rule, part 2 of 4, plan `claude/hold-back-rule-plan-6-dec.md`): what `journey-ai` and
// `journey-extract` do around a provider call, step by step, with the gateway's own builders: the request carries
// placeholders and no planted value; the reply's placeholders become the person's values; its quotes then verify against
// the person's own text, as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildListingRequest, buildOpenAIRequest, verifyExcerpts } from './gateway.ts';
import { holdBackSegments, holdBackTexts, restoreHeld } from './holdBack.ts';
import { answerFromNotes } from '../questions/notes.ts';

const PLANTED = ['4111 1111 1111 1111', 'DE89 3704 0044 0532 0130 00', '50100123456789', '2345 6789 0124', '+91 98765 43210'];
const NOTES = [
  { id: 'n:1', text: 'Refunds go to the supplier IBAN DE89 3704 0044 0532 0130 00 after the AP lead approves.' },
  { id: 'n:2', text: 'Meera keeps the corporate card 4111 1111 1111 1111 for urgent fees; a/c no. 50100123456789 is the float.' },
  { id: 'n:3', text: 'Her Aadhaar 2345 6789 0124 was on the vendor form; ring her on +91 98765 43210.' },
  { id: 'n:4', text: 'We approve about 9,000 invoices a month in SAP using MIRO.' },
];

test('journey-ai: the request holds no planted value; the reply is restored and its quotes verify against the notes', () => {
  const { segments, held } = holdBackSegments(NOTES);
  const body = JSON.stringify(buildOpenAIRequest(answerFromNotes, segments, 'gpt-5.5'));
  for (const v of PLANTED) assert.ok(!body.includes(v), `sent: ${v}`);
  for (const p of ['[bank account number 1]', '[card number 1]', '[bank account number 2]', '[identity number 1]', '[phone number 1]']) assert.ok(body.includes(p), p);
  assert.ok(body.includes('about 9,000 invoices a month in SAP using MIRO'), 'business figures go as written');
  assert.deepEqual(held.counts, { bank_account: 2, card: 1, identity: 1, phone: 1 });

  // What a provider sends back quotes the text it was sent.
  const reply = { answers: [
    { questionId: 'q1', value: 'The supplier IBAN [bank account number 1]', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'Refunds go to the supplier IBAN [bank account number 1] after the AP lead approves.' },
    { questionId: 'q2', value: 'About 9,000 a month', interface: '', certainty: 'stated', segmentId: 'n:4', excerpt: 'about 9,000 invoices a month' },
    { questionId: 'q3', value: 'x', interface: '', certainty: 'stated', segmentId: 'n:3', excerpt: 'ring her on [phone number 7]' },
  ] };
  const restored = restoreHeld(reply, held.restore);
  const v = verifyExcerpts(restored, answerFromNotes.verifyArrays, NOTES);
  const answers = (v.data as typeof reply).answers;
  assert.deepEqual(answers.map(a => a.questionId), ['q1', 'q2']);
  assert.equal(answers[0].value, 'The supplier IBAN DE89 3704 0044 0532 0130 00');
  assert.equal(answers[0].excerpt, NOTES[0].text);
  assert.deepEqual(v.dropped.map(d => d.reason), ['excerpt_not_found'], 'a placeholder the reply made up is not a quote');
});

test('journey-extract: a listing is held back with its own map; the reply comes back in the person\'s words', () => {
  const listing = 'S3 [call-1 #4] Pay the supplier at DE89 3704 0044 0532 0130 00\nF2 [sop #9] Call +91 98765 43210 when blocked';
  const held = holdBackTexts([listing]);
  const body = JSON.stringify(buildListingRequest(answerFromNotes, held.texts[0], 'gpt-5.5'));
  for (const v of PLANTED) assert.ok(!body.includes(v), `sent: ${v}`);
  const back = restoreHeld({ steps: [{ name: 'Pay the supplier at [bank account number 1]' }], note: 'Call [phone number 1]' }, held.restore);
  assert.deepEqual(back, { steps: [{ name: 'Pay the supplier at DE89 3704 0044 0532 0130 00' }], note: 'Call +91 98765 43210' });
});

test('a call with nothing to hold back sends exactly what it sent before', () => {
  const plain = [NOTES[3]];
  const { segments, held } = holdBackSegments(plain);
  assert.equal(segments[0], plain[0]);
  assert.equal(JSON.stringify(buildOpenAIRequest(answerFromNotes, segments, 'm')), JSON.stringify(buildOpenAIRequest(answerFromNotes, plain, 'm')));
  assert.deepEqual(held.counts, {});
  assert.equal(held.restore.size, 0);
});
