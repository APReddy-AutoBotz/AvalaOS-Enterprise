import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { admitThenRead, NOT_SIGNED_IN } from './admit.ts';
import { TASKS } from './tasks.ts';
import { validateRequest } from './gateway.ts';

const count = () => { let n = 0; return { body: (b: unknown) => async () => { n++; return b; }, read: () => n }; };

test('a caller who has not signed in gets 401 and the body is never read, whatever it holds', async () => {
  for (const sent of [null, 'not json', { task: 'nope' }, { task: 'readBrief', workspaceId: 'x' }]) {
    const c = count();
    const r = await admitThenRead({ serverCaller: false, currentUser: async () => null, readBody: c.body(sent) });
    assert.deepEqual(r, { ok: false, status: 401, code: 'UNAUTHENTICATED', message: NOT_SIGNED_IN });
    assert.equal(c.read(), 0, 'the body was not read');
  }
});

test('before this, the same stranger was told the task names: what the check first in line no longer gives away', () => {
  const v = validateRequest({ task: 'nope', workspaceId: '00000000-0000-4000-8000-000000000000' }, TASKS);
  assert.equal(v.ok, false);
  // validateRequest still names what is wrong for a signed-in caller; a stranger never reaches it now.
  assert.ok(!v.ok && v.message.length > 0);
});

test('a signed-in person is let through to the body, with their id; the server by its own key, with no person', async () => {
  const c = count();
  const person = await admitThenRead({ serverCaller: false, currentUser: async () => ({ id: 'u1' }), readBody: c.body({ task: 'readBrief' }) });
  assert.deepEqual(person, { ok: true, caller: { kind: 'person', id: 'u1' }, body: { task: 'readBrief' } });
  let asked = false;
  const server = await admitThenRead({ serverCaller: true, currentUser: async () => { asked = true; return null; }, readBody: c.body({ task: 'x' }) });
  assert.deepEqual(server, { ok: true, caller: { kind: 'server' }, body: { task: 'x' } });
  assert.equal(asked, false, 'the server is not looked up as a person');
  assert.equal(c.read(), 2);
});

test('journey-ai checks who is calling before it reads the body, and reads it nowhere else', () => {
  const src = readFileSync(new URL('../../supabase/functions/journey-ai/index.ts', import.meta.url), 'utf8');
  const admit = src.indexOf('await admitThenRead({');
  assert.ok(admit > 0, 'journey-ai uses admitThenRead');
  assert.equal(src.match(/req\.json\(/g)?.length, 1, 'the body is read in one place');
  assert.ok(src.indexOf('req.json(') > admit, 'and that place is inside admitThenRead\'s call');
  assert.ok(src.indexOf('validateRequest(admitted.body, TASKS)') > admit, 'the body is checked only after the caller is known');
  assert.match(src, /if \(!\('caller' in admitted\)\) return fail\(admitted\.status, admitted\.code, admitted\.message\);/);
  // The membership check and the admins-only key test are still before the key is read.
  assert.ok(src.indexOf('isMember(authHeader, request.workspaceId)') > src.indexOf('validateRequest(admitted.body'));
  assert.ok(src.indexOf('isMember(authHeader, request.workspaceId)') < src.indexOf('let conn: AiConnection;'));
});
