// Tests for compare-shape.mjs (first chat, round 2 of 11 December 2026, block 1). Run by the workflow
// "Database tests": node --test supabase/scratch/compare-shape.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compare, groupOf, groups, groupsQuery, parseLine, readShape, report } from './compare-shape.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fn = (code, text, execute = 'authenticated') =>
  `function public.save_it(target uuid) | returns jsonb owner=postgres definer=t config=search_path="" execute=${execute} code=${code} text=${text}`;
const CODE = 'a'.repeat(32);
const TEXT = 'b'.repeat(32);
const BASE = [
  'table public.notes | rls=t force=f',
  'column public.notes.id | uuid null=f default=gen_random_uuid()',
  'policy public.notes.members can read | PERMISSIVE SELECT to=authenticated using=true check=-',
  'grant public.notes.anon | -',
  fn(CODE, TEXT),
  'job nightly-clean | 41 2 * * *',
];
const full = (lines) => readShape(lines.join('\n') + '\n');

test('two equal shapes have no difference', () => {
  const diffs = compare(full(BASE), full([...BASE].reverse()));
  assert.deepEqual(diffs, []);
  assert.match(report(diffs, 'scratch', 'live'), /^No difference/);
});

test('a function differing in its comments alone does not matter; in its code, it does', () => {
  const comments = compare(full(BASE), full(BASE.map((l) => (l === fn(CODE, TEXT) ? fn(CODE, 'c'.repeat(32)) : l))));
  assert.equal(comments.length, 1);
  assert.equal(comments[0].matters, false);
  assert.match(report(comments), /no: comments only/);

  const code = compare(full(BASE), full(BASE.map((l) => (l === fn(CODE, TEXT) ? fn('d'.repeat(32), 'c'.repeat(32)) : l))));
  assert.equal(code[0].matters, true);

  const rights = compare(full(BASE), full(BASE.map((l) => (l === fn(CODE, TEXT) ? fn(CODE, TEXT, 'anon,authenticated') : l))));
  assert.equal(rights[0].matters, true, 'who may execute is never a comment');
});

test('an object on one side only is named with its side', () => {
  const extra = 'column public.notes.body | text null=t default=-';
  const diffs = compare(full(BASE), full([...BASE, extra]));
  assert.deepEqual(diffs.map((d) => [d.kind, d.name, d.side, d.matters]), [['column', 'public.notes.body', 'b only', true]]);
  assert.match(report(diffs, 'scratch', 'live'), /\| column \| public\.notes\.body \| live only \| check \|/);
});

test('a row rule named with spaces is read whole', () => {
  assert.deepEqual(parseLine(BASE[2]), {
    kind: 'policy', name: 'public.notes.members can read', details: 'PERMISSIVE SELECT to=authenticated using=true check=-',
  });
  assert.equal(groupOf(BASE[2]), 'policy public.notes');
  assert.equal(groupOf(fn(CODE, TEXT)), 'function public.save_it');
  assert.equal(groupOf(BASE[5]), 'job nightly-clean.');
});

test('a database\'s groups compare with a full shape, and a changed line flags its group', () => {
  const asGroups = (lines) => [...groups(lines)].map(([g, { hash, count }]) => `${g} ${hash} ${count}`).join('\n');
  const g = readShape(asGroups(BASE));
  assert.equal(g.form, 'groups');
  assert.deepEqual(compare(full(BASE), g), []);

  const changed = BASE.map((l) => (l.startsWith('table ') ? 'table public.notes | rls=f force=f' : l));
  const diffs = compare(full(BASE), readShape(asGroups(changed)));
  assert.deepEqual(diffs.map((d) => [d.kind, d.name, d.side]), [['table', 'public.notes', 'both, differing']]);
  assert.match(report(diffs), /read these lines on both sides/);
});

test('the groups query is built from shape.sql itself', () => {
  const sql = readFileSync(join(here, 'shape.sql'), 'utf8');
  const q = groupsQuery(sql);
  assert.ok(q.startsWith('with ours as'));
  assert.ok(q.includes(sql.slice(sql.indexOf('lines as ('), sql.lastIndexOf('select line from lines')).trim()));
  assert.ok(!/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke)\s/i.test(q.replace(/'[^']*'/g, '')), 'reads only');
  assert.throws(() => groupsQuery('select 1;'));
});

// The restore rehearsal (supabase/scratch/restore.sh; overnight plan of 11 December 2026, first chat, block 2).
import { flatBool, forRestore, notBackLine } from './compare-shape.mjs';

test('a restore: rights and scheduled jobs are set aside and counted, everything else is compared', () => {
  const lines = [
    'grant public.processes.authenticated | select,insert',
    'job needs-email | 30 3 * * 1-5',
    'function public.f(x uuid) | returns void owner=postgres definer=true config=search_path="" execute=authenticated code=aa text=bb',
    'trigger public.processes.t | CREATE TRIGGER t AFTER INSERT ON public.processes FOR EACH ROW EXECUTE FUNCTION f()',
  ];
  const { kept, notBack } = forRestore(lines);
  assert.deepEqual(notBack, { grants: 1, rights: 1, jobs: 1 });
  assert.equal(kept.length, 2);
  assert.ok(kept[0].startsWith('function public.f(x uuid) | returns void owner=postgres definer=true') && !kept[0].includes('execute='));
  assert.equal(kept[1], lines[3]);
  assert.match(notBackLine(notBack), /1 table and role pairs.*1 functions.*1 scheduled jobs/);
});

test('a missing trigger or table is still a difference after a restore', () => {
  const built = forRestore(['table public.a | rls=true force=false', 'trigger public.a.t | CREATE TRIGGER t …']).kept;
  const restored = forRestore(['table public.a | rls=true force=false']).kept;
  const diffs = compare({ form: 'full', lines: built }, { form: 'full', lines: restored });
  assert.deepEqual(diffs.map((d) => [d.kind, d.name, d.side, d.matters]), [['trigger', 'public.a.t', 'a only', true]]);
});

test('the brackets Postgres drops when it reads a restored rule are dropped on both sides alike, and no others', () => {
  // As the live database and a restored one write the same rule (organizations_modules_plan, walkthrough_requests).
  const built = "CHECK (((((modules = '{a,b}'::text[]) OR (modules = '{a}'::text[])) OR (modules = '{b}'::text[])) OR (modules = '{c}'::text[])))";
  const restored = "CHECK (((modules = '{a,b}'::text[]) OR (modules = '{a}'::text[]) OR (modules = '{b}'::text[]) OR (modules = '{c}'::text[])))";
  assert.equal(flatBool(built), flatBool(restored));
  assert.equal(flatBool('CHECK ((((length(e) >= 3) AND (length(e) <= 254)) AND (e ~ \'(x)\'::text)))'), flatBool('CHECK (((length(e) >= 3) AND (length(e) <= 254) AND (e ~ \'(x)\'::text)))'));
  // A different rule stays different: an OR inside an AND keeps its brackets.
  assert.notEqual(flatBool('CHECK (((a) OR (b)) AND (c))'), flatBool('CHECK ((a) OR ((b) AND (c)))'));
  assert.notEqual(flatBool('CHECK (((a) AND (b)) OR (c))'), flatBool('CHECK ((a) AND (b) OR (c))'));
  // A function's brackets and text in quotes are never touched.
  assert.equal(flatBool("CHECK ((length(name) > 0) AND (name <> '(a) AND (b)'))"), "CHECK ((length(name) > 0) AND (name <> '(a) AND (b)'))");
  // Unbalanced text is compared as written.
  assert.equal(flatBool('CHECK ((a)'), 'CHECK ((a)');
});
