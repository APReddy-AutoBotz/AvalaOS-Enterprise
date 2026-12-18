import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allowanceAtStartLine, allowanceStands, archivedSince, archivedSinceLine, quotedKeys } from './afterTrouble.ts';

const gold = () => JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

test('the allowance used up at a reading\'s start: the server\'s line, then that nothing was read and what still works', () => {
  assert.equal(
    allowanceAtStartLine('This workspace has used its AI allowance for the month.', 'January'),
    'This workspace has used its AI allowance for the month. Nothing was read, and your sources are kept. Until it starts again on 1 January, you can still edit the process by hand and answer its questions by typing or choosing.',
  );
  assert.match(allowanceAtStartLine('Used up', 'May'), /^Used up\. Nothing was read/);
});

test('the refusal stands until its calendar month ends in UTC, as the server counts the allowance', () => {
  const refusal = { at: '2026-12-16T04:30:00.000Z', line: 'Used up.' };
  assert.equal(allowanceStands(null, '2026-12-16T04:30:00.000Z'), null, 'nothing refused');
  assert.equal(allowanceStands(refusal, '2026-12-16T04:30:01.000Z'), 'Used up.');
  assert.equal(allowanceStands(refusal, '2026-12-31T23:59:59.999Z'), 'Used up.');
  assert.equal(allowanceStands(refusal, '2027-01-01T00:00:00.000Z'), null, 'the allowance starts again');
  assert.equal(allowanceStands(refusal, '2027-12-16T04:30:00.000Z'), null, 'the same month of another year');
  // Half past midnight on 1 January in India is still December in UTC.
  assert.equal(allowanceStands(refusal, '2027-01-01T00:30:00.000+05:30'), 'Used up.');
});

test('a reading quotes the sources its excerpts name, anywhere in the model', () => {
  assert.deepEqual([...quotedKeys(gold())].sort(), ['call-1', 'call-2', 'call-3', 'flow', 'sop']);
  assert.deepEqual([...quotedKeys({ steps: [{ sources: [{ sourceId: 'a' }] }] })], [], 'a source id with no excerpt is not a quote');
});

test('an archived source the reading quotes is named above the review; one it does not quote, or a source kept, is not', () => {
  const sources = [
    { key: 'call-1', title: 'Discovery call', archived: false },
    { key: 'call-2', title: 'Exceptions deep dive', archived: true },
    { key: 'doc-9', title: 'Not quoted', archived: true },
  ];
  assert.deepEqual(archivedSince(gold(), sources), ['Exceptions deep dive']);
  assert.equal(archivedSinceLine(['Exceptions deep dive']), '"Exceptions deep dive" was archived after this reading. What the reading took from it is still in the changes below. Read your sources again to leave it out.');
  assert.equal(archivedSinceLine(['A', 'B', 'C']), '"A", "B" and "C" were archived after this reading. What the reading took from them is still in the changes below. Read your sources again to leave them out.');
  assert.equal(archivedSinceLine([]), null);
  // Away from the Sources stage (Discovery's update), the line says where the sources are read again.
  assert.equal(archivedSinceLine(['A'], 'elsewhere'), '"A" was archived after this reading. What the reading took from it is still in the changes below. Read your sources again on the Sources stage to leave it out.');
  assert.equal(archivedSinceLine([], 'elsewhere'), null);
});
