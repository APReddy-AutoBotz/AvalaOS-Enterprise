// Whether Supabase accepts the deploy's token (domain/site/deployToken.ts): each answer's meaning, the deploy's gate
// before its first function, "Release ready"'s row, and the two workflows asking it without ever printing the token.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deployGate, readAnswer, readyRow, tokenTodo, tokenVerdict as verdict } from './deployToken.ts';
import { readySummary } from './releaseReady.ts';

const SECRET = 'SUPABASE_ACCESS_TOKEN';
const TOKEN_TODO = tokenTodo(SECRET);
const tokenVerdict = (a: Parameters<typeof verdict>[0]) => verdict(a, SECRET);
const gate = (a: Parameters<typeof deployGate>[0]) => deployGate(a, SECRET);
const row = (a: Parameters<typeof readyRow>[0]) => readyRow(a, SECRET);

const root = new URL('../../', import.meta.url);
const read = (f: string) => fs.readFileSync(new URL(f, root), 'utf8');

test('what the workflow wrote is read as unset, a status, or no answer', () => {
  assert.deepEqual(readAnswer('unset\n'), { kind: 'unset' });
  assert.deepEqual(readAnswer('401'), { kind: 'status', status: 401 });
  assert.deepEqual(readAnswer('200\n'), { kind: 'status', status: 200 });
  assert.deepEqual(readAnswer('000'), { kind: 'unreachable' });
  assert.deepEqual(readAnswer(''), { kind: 'unreachable' });
  assert.deepEqual(readAnswer(null), { kind: 'unreachable' });
  assert.deepEqual(readAnswer('sbp_not-a-status'), { kind: 'unreachable' });
});

test('each answer means one thing: accepted, refused, another account, not set, not known', () => {
  assert.equal(tokenVerdict({ kind: 'status', status: 200 }).state, 'accepted');
  const refused = tokenVerdict({ kind: 'status', status: 401 });
  assert.equal(refused.state, 'refused');
  assert.equal(refused.stopsDeploy, true);
  assert.match(refused.line, /Invalid access token/);
  assert.equal(refused.todo, TOKEN_TODO);
  for (const s of [403, 404]) {
    const v = tokenVerdict({ kind: 'status', status: s });
    assert.equal(v.state, 'not-this-project');
    assert.equal(v.stopsDeploy, true);
  }
  for (const a of [{ kind: 'status', status: 500 }, { kind: 'status', status: 429 }, { kind: 'unreachable' }] as const) {
    const v = tokenVerdict(a);
    assert.equal(v.state, 'unknown');
    assert.equal(v.stopsDeploy, false, 'an answer that says nothing about the token does not stop a deploy');
  }
  assert.equal(tokenVerdict({ kind: 'unset' }).stopsDeploy, false);
});

test('the owner\'s steps name where the token goes and never ask for it in a chat', () => {
  assert.match(TOKEN_TODO, /Account → Access Tokens/);
  assert.match(TOKEN_TODO, /SUPABASE_ACCESS_TOKEN → Update/);
  assert.match(TOKEN_TODO, /Never paste it in a chat/);
  assert.match(TOKEN_TODO, /runbook-deploy-failed-16-dec/);
});

test('the deploy stops before its first function when the token is refused, and says what to do', () => {
  const g = gate({ kind: 'status', status: 401 });
  assert.equal(g.goOn, false);
  assert.match(g.annotation, /^::error title=Nothing was deployed: Supabase refuses the token::/);
  assert.match(gate({ kind: 'status', status: 403 }).annotation, /^::error title=Nothing was deployed: the token cannot deploy to this project::/);
  assert.match(g.summary, /^## Nothing was deployed/);
  assert.match(g.summary, /No function was touched/);
  assert.ok(g.summary.includes(TOKEN_TODO));
  assert.equal(gate({ kind: 'status', status: 200 }).goOn, true);
  assert.equal(gate({ kind: 'unreachable' }).goOn, true);
  assert.match(gate({ kind: 'unreachable' }).annotation, /^::warning/);
  assert.equal(gate({ kind: 'unset' }).goOn, true, 'the deploy step itself says nothing was deployed');
});

test('"Release ready" shows the token as a row, and as a line to look at unless it is accepted; it never blocks', () => {
  const base = {
    base: 'a'.repeat(40), head: 'b'.repeat(40), mainSha: 'a'.repeat(40), commits: [], branches: [],
    dates: { ok: true, lines: [] }, functions: [],
    migrations: { notRecorded: [], recordedNoFile: [], folded: [], unreadFiles: [], unreadRecords: [], recordedListFound: true, newInRelease: [], md5: {} },
  } as unknown as Parameters<typeof readySummary>[0];
  const ok = readySummary({ ...base, token: row({ kind: 'status', status: 200 }) });
  assert.match(ok.markdown, /\| Supabase accepts the deploy's token \| Yes: Supabase accepts the token/);
  assert.ok(!ok.lookAt.some(l => /token/.test(l)));
  const no = readySummary({ ...base, token: row({ kind: 'status', status: 401 }) });
  assert.match(no.markdown, /\| Supabase accepts the deploy's token \| \*\*No: Supabase refuses the token/);
  assert.ok(no.lookAt.some(l => /the website would go out and the functions would not/.test(l)));
  const notAsked = readySummary({ ...base, token: row(null) });
  assert.ok(notAsked.lookAt.some(l => /was not asked/.test(l)));
  // Without the field (an older caller), no row: nothing else changes.
  assert.ok(!readySummary(base).markdown.includes('deploy\'s token |'));
});

test('both workflows ask the same project, write only the status code, and never print the token', () => {
  const ready = read('.github/workflows/release-ready.yml');
  const deploy = read('.github/workflows/deploy-functions.yml');
  for (const [name, yml] of [['release-ready', ready], ['deploy-functions', deploy]] as const) {
    assert.match(yml, /PROJECT_REF: zpblzjedhqiuopfurjxh/, name);
    assert.match(yml, /curl -s -o \/dev\/null -w '%\{http_code\}' -m 20 -H "Authorization: Bearer \$SUPABASE_ACCESS_TOKEN"/, name);
    assert.match(yml, /https:\/\/api\.supabase\.com\/v1\/projects\/\$PROJECT_REF/, name);
    // The token is used in the header only: never echoed, written to a file, or put in a summary.
    const uses = yml.split('\n').filter(l => l.includes('$SUPABASE_ACCESS_TOKEN'));
    for (const l of uses) assert.match(l, /-z "\$SUPABASE_ACCESS_TOKEN"|Authorization: Bearer \$SUPABASE_ACCESS_TOKEN/, `${name}: ${l.trim()}`);
  }
  // The deploy asks before its first function.
  assert.ok(deploy.indexOf('node scripts/deploy-token.ts') < deploy.indexOf('supabase functions deploy'));
  // "Release ready" asks in a step of its own and hands the script only the answer's file.
  assert.match(ready, /node scripts\/release-ready\.ts "\$BASE_SHA" "\$HEAD_SHA" "\$RUNNER_TEMP\/branches\.txt" "\$RUNNER_TEMP\/token\.txt"/);
  const writeStep = ready.slice(ready.indexOf('- name: Write the summary'));
  assert.ok(!writeStep.includes('SUPABASE_ACCESS_TOKEN'), 'the step that runs the script does not get the token');
  assert.match(ready, /continue-on-error: true/);
});

test('the deploy says which functions went out when it stops part of the way', () => {
  const deploy = read('.github/workflows/deploy-functions.yml');
  assert.match(deploy, /## The deploy stopped part of the way/);
  assert.match(deploy, /Not deployed, still the version before/);
  assert.match(deploy, /## Deployed/);
});
