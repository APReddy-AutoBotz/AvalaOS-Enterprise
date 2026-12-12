import test from 'node:test';
import assert from 'node:assert/strict';
import { factorIdsToRemove, namesInWords, NO_REQUIREMENT, readStatus, REQUIRED, requiredTrouble, setupFirst } from './twoStepRequired.ts';

const org = (name: string, required: boolean, owner = false) => ({ id: `id-${name}`, name, required, owner, setAt: null });

test('the setup comes first only for a person with no app in an organization that requires it', () => {
  const status = { level: 'aal1', organizations: [org('Made-up A', false), org('Made-up B', true), org('Made-up C', true)] };
  assert.deepEqual(setupFirst(status, 0), ['Made-up B', 'Made-up C']);
  assert.equal(setupFirst(status, 1), null, 'a person with an app is asked for the code instead');
  assert.equal(setupFirst({ level: 'aal1', organizations: [org('Made-up A', false)] }, 0), null);
  assert.equal(setupFirst(NO_REQUIREMENT, 0), null);
});

test('the status is read defensively: anything unreadable requires nothing, since the database still holds', () => {
  assert.deepEqual(readStatus(null), NO_REQUIREMENT);
  assert.deepEqual(readStatus('x'), NO_REQUIREMENT);
  const s = readStatus({ level: 'aal2', organizations: [{ id: 'o1', name: 'Made-up', required: true, owner: true, setAt: '2026-12-12T00:00:00Z' }, { id: 7 }, null] });
  assert.equal(s.level, 'aal2');
  assert.deepEqual(s.organizations, [{ id: 'o1', name: 'Made-up', required: true, owner: true, setAt: '2026-12-12T00:00:00Z' }]);
  assert.equal(readStatus({ organizations: [{ id: 'o', name: 'n', required: 'yes' }] }).organizations[0].required, false, 'only true is true');
});

test('the names read as a sentence', () => {
  assert.equal(namesInWords(['A']), 'A');
  assert.equal(namesInWords(['A', 'B']), 'A and B');
  assert.equal(namesInWords(['A', 'B', 'C']), 'A, B and C');
  assert.match(REQUIRED.setupWhy(['A']), /^A asks everyone/);
  assert.match(REQUIRED.setupWhy(['A', 'B']), /^A and B ask everyone/);
});

test('the server says a code is needed by its code; nothing else is guessed', () => {
  assert.equal(requiredTrouble({ code: 'CODE_NEEDED' }), REQUIRED.codeNeeded);
  assert.equal(requiredTrouble({ message: 'CODE_NEEDED: sign in with the code' }), REQUIRED.codeNeeded);
  assert.equal(requiredTrouble({ code: 'FORBIDDEN' }), null);
  assert.equal(requiredTrouble(null), null);
});

test('every authenticator app is removed, confirmed or not, from either shape of the admin answer', () => {
  const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
  assert.deepEqual(factorIdsToRemove([{ id: a, factor_type: 'totp', status: 'verified' }, { id: b, status: 'unverified' }]), [a, b]);
  assert.deepEqual(factorIdsToRemove({ factors: [{ id: a, factor_type: 'totp' }] }), [a]);
  assert.deepEqual(factorIdsToRemove([{ id: a, factor_type: 'phone' }, { id: 'not-an-id' }, null]), [], 'a phone factor or anything unshaped is left alone');
  assert.deepEqual(factorIdsToRemove('nonsense'), []);
});

test('the words promise only what the database does', () => {
  const all = Object.values(REQUIRED).map(v => (typeof v === 'function' ? (v as (...a: any[]) => string)(['X'], 1) : v)).join(' ');
  assert.doesNotMatch(all, /recovery code|backup code/i, 'Supabase has no recovery codes');
  assert.doesNotMatch(all, /\bSMS\b|text message/i, 'only authenticator apps');
  assert.match(REQUIRED.whatChanges, /can open nothing/);
});
