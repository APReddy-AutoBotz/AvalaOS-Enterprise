// The words a person reads when an approval is refused and the page has read everything again. Fails on next at
// 335a929: online the page showed the database's own words, "Not approved: the draft is at edit 5, not 4. The page
// has been reloaded.", and "… reload and approve again. The page has been reloaded."
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StoreError } from '../../journey/store/types.ts';
import { notApprovedWords, NOT_APPROVED_WORDS } from './notApproved.ts';

const migration = fs.readFileSync(new URL('../../supabase/migrations/20261121150000_approved_versions.sql', import.meta.url), 'utf8');

/** A refusal as the Supabase store throws it (`fail` in journey/store/supabaseStore.ts): code from the prefix, words after it. */
function online(raised: string, status: number) {
  const named = /^([A-Z_]+): /.exec(raised)?.[1];
  return new StoreError(status, raised.replace(/^[A-Z_]+: /, ''), named);
}
/** Each refusal approve_version can raise, with a number put in for each %. */
const refusals = [...migration.matchAll(/raise exception '([A-Z_]+: [^']*)'[^;]*errcode = 'PT(\d{3})'/g)]
  .map(m => ({ text: m[1]!.replace(/%/g, '5'), status: Number(m[2]) }))
  .filter(r => /^(FORBIDDEN|EDIT_CONFLICT|CHANGED_MEANWHILE|VERSION_CONFLICT|DRAFT_EXISTS|NOTHING_TO_APPROVE|NOT_EDITABLE|NOT_FOUND|MODEL_INVALID|REASON|VERSION_INVALID)/.test(r.text));

test('every refusal of an approval reads as a sentence, with no edit number, no code and no reload already done', () => {
  assert.ok(refusals.length >= 10, `found ${refusals.length} refusals in the migration`);
  for (const r of refusals) {
    const words = notApprovedWords(online(r.text, r.status));
    assert.match(words, /^Not approved: [A-Z]/, r.text);
    assert.doesNotMatch(words, /\bedit \d+\b|[A-Z]{3,}_[A-Z]+|\bnot \d+\b/, r.text);
    assert.ok(!/reload/i.test(words.replace(/The page has been reloaded\.$/, '').replace(NOT_APPROVED_WORDS.changed, '')), `${r.text}: asks for a reload that has happened`);
  }
});

test('someone changing the process first reads the same on the demo and online', () => {
  for (const text of ['EDIT_CONFLICT: the draft is at edit 5, not 4', 'CHANGED_MEANWHILE: someone saved a change after this page read the documents; reload and approve again', 'VERSION_CONFLICT: approved version 2 exists; reload to see what changed']) {
    assert.equal(notApprovedWords(online(text, 409)), NOT_APPROVED_WORDS.changed, text);
  }
  // The in-browser store's refusal for a stale draft carries no code.
  assert.equal(notApprovedWords(new StoreError(409, 'The draft changed since you opened it. Reload and try again.')), NOT_APPROVED_WORDS.changed);
  assert.equal(notApprovedWords(new StoreError(409, 'Someone else changed this first.', 'CHANGED_MEANWHILE')), NOT_APPROVED_WORDS.changed);
});

test('approval rights, a failed connection and anything else', () => {
  assert.equal(notApprovedWords(online('FORBIDDEN: approving needs approval rights', 403)), NOT_APPROVED_WORDS.rights);
  assert.equal(notApprovedWords(new StoreError(403, 'Only approvers can approve.')), NOT_APPROVED_WORDS.rights);
  assert.match(notApprovedWords(new TypeError('Failed to fetch')), /^Not approved: Avala OS cannot be reached\./);
  assert.equal(notApprovedWords(online('NOTHING_TO_APPROVE: the process has no record to approve', 409)), 'Not approved: The process has no record to approve. The page has been reloaded.');
  assert.equal(notApprovedWords(online('NOT_FOUND: revision', 404)), NOT_APPROVED_WORDS.gone);
  assert.equal(notApprovedWords('nonsense'), 'Not approved: Something went wrong. The page has been reloaded.');
});

test('the process page uses these words for a refused approval', () => {
  const page = fs.readFileSync(new URL('../../journey/pages/ProcessWorkspace.tsx', import.meta.url), 'utf8');
  assert.match(page, /const notApproved = notApprovedWords;/);
});
