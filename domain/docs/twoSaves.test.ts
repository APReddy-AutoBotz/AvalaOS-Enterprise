// The database test of two people saving at once (supabase/tests/two_saves_stamps.sql) does what the Supabase store
// sends (night of 11 to 12 December 2026, block 2). This holds the two equal: for each save, the table, the columns
// written and the conditions in the store (journey/store/supabaseStore.ts) are those of the statement the database test
// marks "as the store sends". Change one without the other and this fails. Files are found by what they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const store = read('journey/store/supabaseStore.ts');
const sql = read('supabase/tests/two_saves_stamps.sql');

/** The body of one method of the store, from its name to the next method. */
function method(name: string): string {
  const at = store.indexOf(`async ${name}(`);
  assert.ok(at >= 0, `the store has ${name}`);
  const next = store.indexOf('\n    async ', at + 10);
  return store.slice(at, next < 0 ? undefined : next);
}
/** The keys of the object literal `const row = { … }` (or `const row = (r: …) => ({ … })`) in a method. */
function rowKeys(body: string): string[] {
  const m = /const row = (?:\([^)]*\) => \()?\{([^}]*)\}/.exec(body);
  assert.ok(m, 'the method builds its row');
  return [...m[1]!.matchAll(/(\w+):/g)].map(x => x[1]!).filter(k => k !== 'r');
}
/** The columns an `.eq('col', …)` chain names, in a line of the method that contains `marker`, plus any `q.eq(…)` after it. */
function conditions(body: string, marker: string): string[] {
  const line = body.split('\n').find(l => l.includes(marker));
  assert.ok(line, `the method has ${marker}`);
  const cols = [...line.matchAll(/\.eq\('(\w+)'/g)].map(x => x[1]!);
  for (const q of body.matchAll(/\bq\.eq\('(\w+)'/g)) cols.push(q[1]!);
  return [...new Set(cols)];
}

/** The statement after the comment "-- as the store sends: <what>" in the database test. */
function statement(what: string): string {
  const at = sql.indexOf(`-- as the store sends: ${what}\n`);
  assert.ok(at >= 0, `the database test marks ${what}`);
  const from = sql.indexOf('\n', at) + 1;
  return sql.slice(from, sql.indexOf(';', from)).replace(/\s+/g, ' ');
}
const setColumns = (s: string) => [...(/\bset (.*) where /.exec(s)![1]!).matchAll(/(\w+) = /g)].map(x => x[1]!);
const whereColumns = (s: string) => [...(/\bwhere (.*)$/.exec(s)![1]!).matchAll(/(\w+) = /g)].map(x => x[1]!);
const insertColumns = (s: string) => /\(([^)]*)\) values/.exec(s)![1]!.split(',').map(x => x.trim());
const same = (a: string[], b: string[], what: string) => assert.deepEqual([...a].sort(), [...b].sort(), what);

test('Documents: the database test updates, inserts and removes as the store does', () => {
  const save = method('saveDocumentEdit');
  const cols = rowKeys(save);
  same(setColumns(statement('document_edits update')), cols, 'the columns an update writes');
  same(whereColumns(statement('document_edits update')), conditions(save, ".from('document_edits').update(row)"), 'an update\'s conditions');
  same(insertColumns(statement('document_edits insert')), cols, 'the columns an insert writes');
  same(whereColumns(statement('document_edits delete')), conditions(method('removeDocumentEdit'), ".from('document_edits').delete()"), 'a removal\'s conditions');
  assert.ok(conditions(save, ".from('document_edits').update(row)").includes('updated_at'), 'an update names the stamp read');
});

test('Flows and the Assessment stage: the database test reads the latest, updates and inserts as the store does', () => {
  const save = method('saveAssessment');
  const cols = rowKeys(save);
  same(setColumns(statement('assessments update')), cols, 'the columns an update writes');
  same(whereColumns(statement('assessments update')), conditions(save, ".from('assessments').update(row)"), 'an update\'s conditions');
  same(insertColumns(statement('assessments insert')), cols, 'the columns an insert writes');
  // The check before a save: the process's latest row, newest stamp first.
  const latest = save.split('\n').find(l => l.includes(".from('assessments').select('model_revision_id, updated_at')"))!;
  assert.match(latest, /\.eq\('process_id', processId\)\.order\('updated_at', \{ ascending: false \}\)\.limit\(1\)/);
  assert.match(statement('assessments latest'), /from public\.assessments where process_id = p order by updated_at desc limit 1/);
});

test('Work items: the database test updates and inserts as the store does', () => {
  const save = method('saveProposals');
  const cols = rowKeys(save);
  // An update also sends the row's id and batch (`u`); an insert its new batch.
  same(setColumns(statement('work_item_proposals update')), [...cols, 'id', 'batch_id'], 'the columns an update writes');
  same(whereColumns(statement('work_item_proposals update')), conditions(save, ".from('work_item_proposals').update(u)"), 'an update\'s conditions');
  same(insertColumns(statement('work_item_proposals insert')), [...cols, 'batch_id'], 'the columns an insert writes');
  assert.match(save, /const updates = rows\.filter\(r => idOf\.has\(r\.key\)\)\.map\(r => \(\{ \.\.\.row\(r\), id: [^,]+, batch_id: [^}]+\}\)\)/);
  assert.match(save, /const inserts = rows\.filter\(r => !idOf\.has\(r\.key\)\)\.map\(r => \(\{ \.\.\.row\(r\), batch_id: batch \}\)\)/);
});

test('the all-or-nothing function (a file only, awaiting the owner) writes the columns the store writes for a work item', () => {
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const found = readdirSync(dir).filter(f => f.endsWith('_save_work_item_proposals.sql'));
  assert.equal(found.length, 1, 'one migration makes the function');
  const fn = readFileSync(new URL(found[0]!, dir), 'utf8').replace(/\s+/g, ' ');
  const cols = rowKeys(method('saveProposals'));
  const set = [...(/update public\.work_item_proposals set (.*?) where process_id = p_process_id/.exec(fn)![1]!).matchAll(/(\w+) = /g)].map(x => x[1]!);
  same(set, cols.filter(c => !['workspace_id', 'process_id', 'derivation_key'].includes(c)), 'an update writes every column the store writes, but the keys');
  const ins = /insert into public\.work_item_proposals \(([^)]*)\)/.exec(fn)![1]!.split(',').map(x => x.trim());
  same(ins, [...cols, 'batch_id'], 'an insert writes the store\'s columns and a batch');
  // Granted to signed-in people in the same file (rule 9), never to visitors.
  assert.match(fn, /grant execute on function public\.save_work_item_proposals\(uuid, jsonb, jsonb\) to authenticated;/);
  assert.match(fn, /revoke all on function public\.save_work_item_proposals\(uuid, jsonb, jsonb\) from public, anon;/);
  // Nothing calls it yet: the store keeps today's way until the owner says yes.
  assert.ok(!store.includes('save_work_item_proposals'));
});
