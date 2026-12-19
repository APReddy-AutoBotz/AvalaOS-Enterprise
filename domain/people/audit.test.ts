// The audit trail, complete (migration audit_complete), walked from both ends:
// 1. every kind the database records (the migrations' list for workspace_audit.kind, and `approved`, which
//    workspace_audit_log reads from approved revisions) is in AUDIT_KINDS and has a line a person can read;
// 2. every change a Settings screen can save (each store call those screens make that is not a read) either writes a
//    line of a kind on that list, proven on the in-browser store, or is named below with why it writes none.
// supabase/tests/audit_complete.sql proves the database side of 2. Made-up content only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AUDIT_KINDS, describeAudit, ROLES, TEAM_AUDIT_KINDS, type AuditKind } from './roles.ts';
import { AI_PROVIDERS } from '../ai/providers.ts';
import { PLANS } from '../workspace/modules.ts';
import { DEFAULT_SETTINGS } from '../assess/settings.ts';
import { DEFAULT_DOCUMENT_SETTINGS } from '../docs/branding.ts';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';

const root = new URL('../../', import.meta.url).pathname;
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

/** The kinds the migrations allow, in the order they are applied: a fixed list, or kinds added to the list as it stands. */
function databaseKinds(): Set<string> {
  let kinds = new Set<string>();
  for (const f of fs.readdirSync(path.join(root, 'supabase/migrations')).filter(f => f.endsWith('.sql')).sort()) {
    const sql = read(`supabase/migrations/${f}`);
    const made = /create table public\.workspace_audit \([\s\S]*?kind text not null check \(kind in \(([^)]*)\)\)/.exec(sql);
    const fixed = /add constraint workspace_audit_kind_check\s+check \(kind in \(('[^)]*)\)\)/.exec(sql);
    for (const m of [made?.[1], fixed?.[1]]) if (m) kinds = new Set([...m.matchAll(/'([a-z_]+)'/g)].map(x => x[1]!));
    const added = /do \$kinds\$[\s\S]*?union\s+select unnest\(array\[([^\]]*)\]\)/.exec(sql);
    if (added) for (const x of added[1]!.matchAll(/'([a-z_]+)'/g)) kinds.add(x[1]!);
  }
  return kinds;
}

test('every kind the database records is in AUDIT_KINDS, and only those', () => {
  const kinds = databaseKinds();
  assert.ok(kinds.has('invited') && kinds.has('parts_changed'), `read from the migrations: ${[...kinds]}`);
  assert.deepEqual([...AUDIT_KINDS].sort(), [...kinds, 'approved'].sort());
});

test('every kind has a line a person can read, naming who and what', () => {
  const fallback = describeAudit({ kind: 'not_a_kind' as AuditKind, actor: 'Asha', subject: 'S', detail: 'D' });
  assert.equal(fallback, 'Asha made a change in Settings');
  for (const kind of AUDIT_KINDS) {
    const line = describeAudit({ kind, actor: 'Asha', subject: 'Made-up subject', detail: 'made-up detail' });
    assert.equal(typeof line, 'string', kind);
    assert.notEqual(line, fallback, `${kind} has no line of its own`);
    assert.ok(!/undefined|null|_/.test(line), `${kind}: ${line}`);
    assert.ok(line.startsWith(kind === 'joined' ? 'Made-up subject' : TEAM_AUDIT_KINDS.has(kind) ? 'Avala OS' : 'Asha'), `${kind}: ${line}`);
  }
  assert.equal(describeAudit({ kind: 'ai_set', actor: 'Asha', subject: 'OpenAI', detail: 'model gpt-5.5, with a new key' }), 'Asha set the AI provider to OpenAI, model gpt-5.5, with a new key');
  assert.equal(describeAudit({ kind: 'application_changed', actor: 'Asha', subject: 'Made-up ERP Cloud', detail: 'Made-up ERP' }), 'Asha changed the application Made-up ERP, now called Made-up ERP Cloud');
  assert.equal(describeAudit({ kind: 'parts_changed', actor: 'Asha', subject: 'Made-up company', detail: 'Assess' }), 'Asha set the parts of Avala OS for Made-up company to Assess');
});

test('the migration names providers and set-ups as the product does', () => {
  const sql = read('supabase/migrations/20261213020000_audit_complete.sql');
  for (const [id, info] of Object.entries(AI_PROVIDERS)) assert.ok(sql.includes(`when '${id}' then '${info.label}'`), id);
  for (const p of PLANS) assert.ok(sql.includes(`when '${p.modules.join(',')}' then '${p.label}'`), p.id);
});

/** Every Settings screen's file and the files of journey/pages it imports, from SettingsPage.tsx. */
function settingsFiles(): string[] {
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of read(file).matchAll(/from '\.\/([A-Za-z]+)(\.tsx?)'/g)) walk(`journey/pages/${m[1]}${m[2]}`);
  };
  walk('journey/pages/SettingsPage.tsx');
  return [...seen];
}

const READS = /^(get|list|can|is|current|auditLog|history)/;
/** The changes that write a line, by store call, and the kind each writes. */
const RECORDED: Record<string, AuditKind[]> = {
  invitePerson: ['invited'], changePerson: ['role_changed'], removePerson: ['removed'], cancelInvite: ['invite_cancelled'],
  moveToCompanySignIn: ['moved_to_company_sign_in'],
  saveApplication: ['application_added', 'application_changed'], deleteApplication: ['application_removed'],
  saveSettings: ['assessment_changed'], setKeepFromAi: ['keep_from_ai_on', 'keep_from_ai_off'],
  saveWorkspaceAi: ['ai_set'], clearWorkspaceAi: ['ai_cleared'],
  saveDocumentSettings: ['documents_changed'], setOrganizationModules: ['parts_changed'],
};
/** The calls that write none, each with why. */
const NOT_RECORDED: Record<string, string> = {
  sendInviteEmail: 'emails an invitation the trail already holds; it changes nothing in the workspace',
  companySignInStatus: 'reads how the person signed in and their organizations\' company sign-in; it changes nothing',
  testWorkspaceAi: 'tries the key; it changes no setting, and its result shows under AI provider',
  setMyName: 'a person\'s own name, not a setting of the workspace',
  // Two-step sign-in (#421, Settings → You): the person's own authenticator app on their own account, not a setting of
  // the workspace; Supabase keeps it, and the database records nothing of it.
  listTwoStep: 'reads the person\'s own authenticator apps; it changes nothing',
  startTwoStep: 'begins setting up the person\'s own authenticator app, on their own account; not a setting of the workspace',
  confirmTwoStep: 'confirms the person\'s own authenticator app, on their own account; not a setting of the workspace',
  cancelTwoStep: 'drops an app the person began to set up and did not confirm; not a setting of the workspace',
  removeTwoStep: 'removes the person\'s own authenticator app from their own account; not a setting of the workspace',
  signInCode: 'gives the code from the person\'s own app to finish their own sign-in; changes nothing',
  signOut: 'the code step\'s "another account": signs the person out; changes nothing in the workspace',
  listWalkthroughRequests: 'a read',
  noteWalkthroughReply: 'the Avala OS team\'s list of visitors\' requests, not a workspace\'s',
  setWalkthroughRequestStatus: 'the Avala OS team\'s list of visitors\' requests, not a workspace\'s',
  deleteWalkthroughRequest: 'the Avala OS team\'s list of visitors\' requests, not a workspace\'s',
};

test('every change a Settings screen can save is walked: it writes a line, or says why not', () => {
  const calls = new Set<string>();
  for (const f of settingsFiles()) for (const m of read(f).matchAll(/store\.([a-zA-Z]+)\(/g)) calls.add(m[1]!);
  assert.ok(calls.has('saveWorkspaceAi') && calls.has('setOrganizationModules'), `found: ${[...calls]}`);
  for (const c of calls) {
    if (READS.test(c) && !(c in NOT_RECORDED)) continue;
    assert.ok((c in RECORDED) !== (c in NOT_RECORDED), `${c}: a Settings screen saves it; say which line it writes, or why none`);
  }
  for (const c of [...Object.keys(RECORDED), ...Object.keys(NOT_RECORDED)]) assert.ok(calls.has(c), `${c} is listed but no Settings screen calls it`);
  for (const kinds of Object.values(RECORDED)) for (const k of kinds) assert.ok((AUDIT_KINDS as readonly string[]).includes(k), k);
});

test('on the in-browser store, each change writes its line once, and a save of the same writes none', async () => {
  const demo = JSON.parse(read('public/demo-data/sample.json'));
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  const kinds = async () => (await store.auditLog(ws.id)).map(e => e.kind);
  const before = (await kinds()).length;
  const wrote = async (run: () => Promise<unknown>, expected: AuditKind[]) => {
    const n = (await kinds()).length;
    await run();
    assert.deepEqual((await kinds()).slice(0, (await kinds()).length - n).reverse(), expected);
  };
  const editor = ROLES.find(r => r.access === 'editor')!;
  const { members } = await store.listPeople(ws.id);
  const other = members.find(m => m.role === 'viewer')!;

  await wrote(() => store.invitePerson(ws.id, 'made-up.person@example.test', editor), ['invited']);
  await wrote(() => store.cancelInvite(ws.id, 'made-up.person@example.test'), ['invite_cancelled']);
  await wrote(() => store.changePerson(ws.id, other.userId, editor), ['role_changed']);
  await wrote(() => store.removePerson(ws.id, other.userId), ['removed']);
  let app = await store.saveApplication(ws.id, { name: 'Made-up ERP', aliases: [], kind: 'other', access: [], uiAllowed: null, remote: null, notes: '' } as never);
  assert.equal((await kinds())[0], 'application_added');
  await wrote(async () => { app = await store.saveApplication(ws.id, { ...app, name: 'Made-up ERP Cloud' } as never, app.id); }, ['application_changed']);
  await wrote(() => store.saveApplication(ws.id, { ...app } as never, app.id), []);
  assert.equal((await store.auditLog(ws.id)).find(e => e.kind === 'application_changed')!.detail, 'Made-up ERP');
  await wrote(() => store.deleteApplication(app.id), ['application_removed']);
  await wrote(() => store.saveSettings(ws.id, { ...DEFAULT_SETTINGS, hoursPerFte: 1500 }), ['assessment_changed']);
  await wrote(() => store.saveSettings(ws.id, { ...DEFAULT_SETTINGS, hoursPerFte: 1500 }), []);
  await wrote(() => store.setKeepFromAi(ws.id, true), ['keep_from_ai_on']);
  await wrote(() => store.setKeepFromAi(ws.id, true), []);
  await wrote(() => store.setKeepFromAi(ws.id, false), ['keep_from_ai_off']);
  await wrote(() => store.saveDocumentSettings(ws.id, { ...DEFAULT_DOCUMENT_SETTINGS, layouts: { pdd: { sections: [] } } } as never), ['documents_changed']);
  await wrote(() => store.saveDocumentSettings(ws.id, { ...DEFAULT_DOCUMENT_SETTINGS, layouts: { pdd: { sections: [] } } } as never), []);
  const key = 'made-up-test-key-not-real-0000000000';
  await wrote(() => store.saveWorkspaceAi(ws.id, { provider: 'openai', model: 'gpt-5.5', endpoint: null, apiKey: key }), ['ai_set']);
  await wrote(() => store.saveWorkspaceAi(ws.id, { provider: 'openai', model: 'gpt-4.1', endpoint: null }), ['ai_set']);
  await wrote(() => store.clearWorkspaceAi(ws.id), ['ai_cleared']);
  await wrote(() => store.setOrganizationModules(ws.organizationId!, ['assess', 'documents']), ['parts_changed']);
  await wrote(() => store.setOrganizationModules(ws.organizationId!, ['assess', 'documents']), []);

  const log = await store.auditLog(ws.id);
  const ai = log.filter(e => e.kind === 'ai_set').map(e => describeAudit(e));
  assert.deepEqual(ai, ['Rahul set the AI provider to OpenAI, model gpt-4.1', 'Rahul set the AI provider to OpenAI, model gpt-5.5, with a new key'].map(l => l.replace('Rahul', log[0]!.actor)));
  assert.ok(!JSON.stringify(log).includes(key.slice(-4)), 'no line holds the key or its hint');
  assert.equal(describeAudit(log[0]!), `${log[0]!.actor} set the parts of Avala OS for ${ws.organizationName} to Assess and Documents`);
  assert.equal(log.length - before, 15);
});
