import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INVITE_SEND_LIMIT, inviteLimitWords, readAdmit } from './inviteLimit.ts';

test('the limits are small enough to stop a flood and large enough for a real retry', () => {
  assert.equal(INVITE_SEND_LIMIT.perAddressDay, 3);
  assert.equal(INVITE_SEND_LIMIT.perWorkspaceHour, 20);
});

test("the database's answer is read strictly", () => {
  assert.deepEqual(readAdmit({ ok: true }), { ok: true });
  assert.deepEqual(readAdmit({ ok: false, reason: 'address' }), { ok: false, reason: 'address' });
  assert.deepEqual(readAdmit({ ok: false, reason: 'workspace' }), { ok: false, reason: 'workspace' });
  assert.equal(readAdmit({ ok: false, reason: 'other' }), null);
  assert.equal(readAdmit({ ok: 'yes' }), null);
  assert.equal(readAdmit(null), null);
  assert.equal(readAdmit([{ ok: true }]), null);
});

test('the words say what to do, and never name the address', () => {
  assert.match(inviteLimitWords('address'), /3 times today/);
  assert.match(inviteLimitWords('address'), /spam folder/);
  assert.match(inviteLimitWords('workspace'), /20 invitations in the last hour/);
  for (const r of ['address', 'workspace'] as const) assert.doesNotMatch(inviteLimitWords(r), /@/);
});
