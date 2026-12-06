import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findHeld, heldCounts } from '../../../domain/ai/holdBack.ts';
import { readTranscript } from '../replay.ts';
import { HELD_SET, PLANTED, heldReadout, renderHeld, sentCounts } from './held.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f: string) => fs.readFileSync(path.join(here, f), 'utf8');

test('H1 is M1\'s notes with exactly the five planted lines added; the rule finds each, and nothing in M1', () => {
  const m1 = readTranscript(read('d1-notes.txt'));
  const h1 = readTranscript(read(HELD_SET.file));
  assert.deepEqual(h1.slice(0, m1.length).map(p => p.text), m1.map(p => p.text));
  const added = h1.slice(m1.length).map(p => p.text);
  assert.equal(added.length, 5);
  for (const line of added) assert.equal(findHeld(line).length, 1, line);
  assert.deepEqual(heldCounts(m1.map(p => p.text).join('\n')), {});
  assert.deepEqual(heldCounts(added.join('\n')), Object.fromEntries(Object.entries(PLANTED).filter(([, n]) => n > 0)));
  const answers = JSON.parse(read('answers.json')).cases as { id: string; file: string; expected: unknown }[];
  const h = answers.find(a => a.id === HELD_SET.planted)!;
  assert.equal(h.file, HELD_SET.file);
  assert.deepEqual(h.expected, answers.find(a => a.id === HELD_SET.plain)!.expected, 'the same hand-written answers');
});

test('the readout: passes when the server reports what the rule finds on every call and the measure is within one', () => {
  const planted = sentCounts(readTranscript(read(HELD_SET.file)).map(p => p.text));
  const calls = [{ sent: {}, reported: {} }, { sent: planted, reported: planted }, { sent: { phone: 1 }, reported: { phone: 1 } }];
  const ok = heldReadout(calls, { plain: 6, planted: 5 });
  assert.equal(ok.passed, true);
  assert.deepEqual([ok.calls, ok.withHeld, ok.matched, ok.unreported], [3, 2, 2, 0]);
  assert.match(renderHeld(ok), /M1 6, H1 5 \(within one: yes\)\.\nPassed\.$/);

  assert.equal(heldReadout([{ sent: planted, reported: { card: 1 } }], { plain: 6, planted: 6 }).passed, false, 'a count the server missed');
  assert.equal(heldReadout([{ sent: planted, reported: planted }, { sent: {}, reported: { phone: 1 } }], { plain: 6, planted: 6 }).passed, false, 'a hold the rule does not explain');
  assert.equal(heldReadout([{ sent: planted, reported: planted }], { plain: 6, planted: 4 }).passed, false, 'the measure fell by two');
  const before = heldReadout([{ sent: planted, reported: undefined }, { sent: {}, reported: undefined }], { plain: 6, planted: 6 });
  assert.equal(before.passed, false);
  assert.match(renderHeld(before), /does not carry the rule yet/);
  assert.doesNotMatch(renderHeld(ok), /\d{4} \d{4}|DE89|\+91/, 'no value is printed');
});
