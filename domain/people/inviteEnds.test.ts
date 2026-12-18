import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { EMAIL_ENDS, IF_YOURS_ENDED, INVITE_DAYS, inviteEnd, inviteEnded, inviteLine, sentAgainWords } from './inviteEnds.ts';
import { redirectError } from '../auth/providers.ts';
import { inviteEmail } from './inviteEmail.ts';

const sent = '2026-12-01T10:00:00.000Z';
const at = (iso: string) => new Date(iso).getTime();
const day = (d: Date) => d.toISOString().slice(0, 10);

test('the words and the database end an invitation after the same number of days', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261217101000_invite_ends.sql', import.meta.url), 'utf8');
  const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  const days = [...code.matchAll(/interval '(\d+) days'/g)].map(m => Number(m[1]));
  // 14 is the invitation's; 2 is how long invite_send_admit keeps the list of emails sent.
  assert.deepEqual(days, [INVITE_DAYS, 2]);
  assert.equal(INVITE_DAYS, 14);
});

test('an invitation is open until its 14th day is over, to the second', () => {
  assert.equal(inviteEnd(sent).toISOString(), '2026-12-15T10:00:00.000Z');
  assert.equal(inviteEnded(sent, at('2026-12-15T09:59:59.999Z')), false);
  assert.equal(inviteEnded(sent, at('2026-12-15T10:00:00.000Z')), true);
});

test("the admin's line says when it ends, and once ended what to do", () => {
  assert.equal(inviteLine(sent, day, at('2026-12-02T00:00:00Z')), 'Ends 2026-12-15');
  assert.equal(inviteLine(sent, day, at('2026-12-20T00:00:00Z')), 'Ended 2026-12-15. They cannot sign up with it. Send it again to give them 14 more days.');
  assert.equal(sentAgainWords('made-up@example.test'), 'Invitation emailed again to made-up@example.test. It ends in 14 days.');
});

test('a person refused at sign-in is told an invitation ends, whether or not they had one', () => {
  const said = redirectError('?error=server_error&error_description=Database+error+saving+new+user', '')!;
  assert.match(said, /^Sign-up is by invitation\. Ask a workspace admin to invite the email address you sign in with, then try again\. /);
  assert.ok(said.endsWith(IF_YOURS_ENDED));
});

test("the invitation's email says when it ends, in both its forms", () => {
  const m = inviteEmail({ to: 'meera@kaveri.example', workspace: 'Finance', organization: 'Kaveri', inviter: 'Rahul', invite: { access: 'viewer', canApprove: false, job: null }, siteUrl: 'https://avalaos.com' });
  assert.ok(m.text.includes(EMAIL_ENDS));
  assert.ok(m.html.includes(EMAIL_ENDS));
});
