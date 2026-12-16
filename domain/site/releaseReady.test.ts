import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitsWithMarkers, functionsTouched, migrationsAgainstRecord, readRecorded, readySummary, resolveImport, walk, wayBack, type ReadyInput } from './releaseReady.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

test('run markers: each of the four is found in a subject or a body, and nothing else is taken for one', () => {
  const found = commitsWithMarkers([
    { sha: 'a'.repeat(40), message: 'Fix the board [deploy]' },
    { sha: 'b'.repeat(40), message: 'Notes\n\n[call-replay b1 said]' },
    { sha: 'c'.repeat(40), message: 'Ask measure [ask-eval]' },
    { sha: 'd'.repeat(40), message: 'Facts [facts-replay read]' },
    { sha: 'e'.repeat(40), message: 'Deployed the docs; [deploy-trial] is not ours; a [deployment] note' },
    { sha: 'f'.repeat(40), message: 'Nothing here' },
  ]);
  assert.deepEqual(found.map(f => [f.sha[0], f.markers]), [['a', ['[deploy]']], ['b', ['[call-replay']], ['c', ['[ask-eval']], ['d', ['[facts-replay']]]);
  assert.equal(found[1]!.subject, 'Notes');
});

test('the way back: a branch at main\'s head counts; one elsewhere or of another name does not', () => {
  const main = '1'.repeat(40);
  const w = wayBack([
    { name: 'claude/functions-before-twenty-second-release', sha: main },
    { name: 'claude/functions-before-twenty-first-release', sha: '2'.repeat(40) },
    { name: 'claude/something-else', sha: main },
  ], main);
  assert.deepEqual(w.atMain, ['claude/functions-before-twenty-second-release']);
  assert.deepEqual(w.elsewhere.map(b => b.name), ['claude/functions-before-twenty-first-release']);
  assert.deepEqual(wayBack([{ name: 'claude/functions-before-twenty-first-release', sha: '2'.repeat(40) }], main).atMain, []);
});

test('the recorded list: records, folded records and notes; a line that does not read is named, never guessed', () => {
  const { records, unread } = readRecorded([
    '# a note', '', '20261111085400 baseline', '20261111153112 process_sources_segment_count # folded into 20261111152932_process_sources.sql',
    '2026111 short_version', 'baseline',
  ].join('\n'));
  assert.deepEqual(records, [
    { version: '20261111085400', name: 'baseline', folded: null },
    { version: '20261111153112', name: 'process_sources_segment_count', folded: '20261111152932_process_sources.sql' },
  ]);
  assert.deepEqual(unread, ['2026111 short_version', 'baseline']);
});

test('migrations against the list: files not recorded, records with no file and no note, folded ones apart', () => {
  const recorded = readRecorded(['20261111085400 baseline', '20261111153112 segment_count # folded into 20261111085400_baseline.sql', '20261113000000 gone'].join('\n')).records;
  const m = migrationsAgainstRecord(['20261111085400_baseline.sql', '20261212040000_digest_by_workspace.sql', 'README.md', 'notes.sql'], recorded);
  assert.deepEqual(m.notRecorded, ['20261212040000_digest_by_workspace.sql']);
  assert.deepEqual(m.recordedNoFile.map(r => r.name), ['gone']);
  assert.deepEqual(m.folded.map(r => r.name), ['segment_count']);
  assert.deepEqual(m.unreadFiles, ['notes.sql']);
});

test('the repository\'s own list reads whole: one record a line, versions in order and each once, each folded record naming a file that exists', () => {
  const text = fs.readFileSync(path.join(ROOT, 'supabase/recorded-migrations.txt'), 'utf8');
  const { records, unread } = readRecorded(text);
  assert.deepEqual(unread, []);
  const versions = records.map(r => r.version);
  assert.deepEqual(versions, [...versions].sort());
  assert.equal(new Set(versions).size, versions.length);
  const files = fs.readdirSync(path.join(ROOT, 'supabase/migrations'));
  for (const r of records.filter(x => x.folded)) assert.ok(files.includes(r.folded!), `${r.name} is folded into ${r.folded}, which is not a file`);
  // Every record that is not folded has its file: the list holds what was applied, from files the repository keeps.
  assert.deepEqual(migrationsAgainstRecord(files, records).recordedNoFile, []);
});

test('the import walk: a function loads a changed file through relative imports, another does not', () => {
  const files: Record<string, string> = {
    'supabase/functions/a/index.ts': "import { x } from '../../../domain/x.ts';\nimport type { T } from './types';\nconst m = await import('../_shared/m.ts');",
    'supabase/functions/a/types.ts': 'export type T = 1;',
    'supabase/functions/_shared/m.ts': "export * from '../../../domain/y';",
    'domain/x.ts': "import { z } from './z';\nimport lib from 'npm:lib';",
    'domain/z.ts': 'export const z = 1;',
    'domain/y/index.ts': 'export const y = 1;',
    'supabase/functions/b/index.ts': "import { z } from '../../../domain/z.ts';",
  };
  const read = (p: string) => files[p] ?? null;
  const a = walk('supabase/functions/a/index.ts', read), b = walk('supabase/functions/b/index.ts', read);
  assert.deepEqual([...a].sort(), ['domain/x.ts', 'domain/y/index.ts', 'domain/z.ts', 'supabase/functions/_shared/m.ts', 'supabase/functions/a/index.ts', 'supabase/functions/a/types.ts']);
  const t = functionsTouched([{ name: 'a', loads: a }, { name: 'b', loads: b }], ['domain/y/index.ts', 'journey/Page.tsx']);
  assert.deepEqual(t.map(f => [f.name, f.files]), [['a', ['domain/y/index.ts']], ['b', []]]);
  assert.equal(resolveImport('domain/x.ts', 'react', p => p in files), null);
});

test('the walk agrees with the repository: every function loads its own index and nothing outside the repository', () => {
  const read = (p: string) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch { return null; } };
  for (const name of fs.readdirSync(path.join(ROOT, 'supabase/functions')).filter(d => fs.existsSync(path.join(ROOT, 'supabase/functions', d, 'index.ts')))) {
    const loads = walk(`supabase/functions/${name}/index.ts`, read);
    assert.ok(loads.size > 1, `${name} loads only its index`);
    for (const f of loads) assert.ok(!f.startsWith('..') && !f.includes('node_modules'), f);
  }
});

const input = (over: Partial<ReadyInput> = {}): ReadyInput => ({
  base: '5b99524' + '0'.repeat(33), head: '031f469' + '0'.repeat(33), mainSha: '5b99524' + '0'.repeat(33),
  commits: [{ sha: '9'.repeat(40), message: 'A change' }],
  branches: [{ name: 'claude/functions-before-twenty-second-release', sha: '5b99524' + '0'.repeat(33) }],
  dates: { ok: true, lines: ['Release dates set: every date the release sets is filled in.', '- the privacy page\'s "Last updated" date: 12 December 2026'] },
  functions: [{ name: 'journey-ai', files: ['domain/assess/scoring.ts'], total: 78 }, { name: 'journey-invite', files: [], total: 9 }],
  migrations: { notRecorded: ['20261212040000_digest_by_workspace.sql'], recordedNoFile: [], folded: [{ version: '20261111153112', name: 'process_sources_segment_count', folded: 'x.sql' }], unreadFiles: [], unreadRecords: [], recordedListFound: true, newInRelease: [], md5: { '20261212040000_digest_by_workspace.sql': 'cd6f4bd3' } },
  ...over,
});

test('the summary: every check in one table, in plain words, and nothing to look at when all is well', () => {
  const { markdown, lookAt } = readySummary(input());
  assert.deepEqual(lookAt, []);
  for (const row of ['The way back at main\'s head | Yes: `claude/functions-before-twenty-second-release` at `5b99524`.', 'No run marker in a commit message | Yes: none of the 1 commits', 'The dates the release sets | Yes', 'Server functions that load a changed file | 1 of 2: `journey-ai`.', 'Migration files not in the recorded list | 1: not applied on the live database']) assert.ok(markdown.includes(row), row);
  assert.ok(markdown.includes('**It never blocks a merge.**'));
  assert.ok(markdown.includes('| `20261212040000_digest_by_workspace.sql` | `cd6f4bd3` | no, already on main |'));
  assert.ok(markdown.includes('folded into another file as the list notes: `process_sources_segment_count`'));
});

test('the summary: each thing found is said, with what to do; nothing makes it fail', () => {
  const { markdown, lookAt } = readySummary(input({
    branches: [{ name: 'claude/functions-before-twenty-first-release', sha: 'df8b2cf' + '0'.repeat(33) }],
    commits: [{ sha: 'abcdef1' + '0'.repeat(33), message: 'Try it [deploy]' }],
    dates: { ok: false, lines: ['Release dates not set: 1 of 5 still shows "[release date]".', '- the privacy page…'] },
  }));
  assert.equal(lookAt.length, 3);
  assert.ok(lookAt[0]!.startsWith('No way-back branch stands at main\'s head (5b99524).'));
  assert.ok(lookAt[1]!.includes('abcdef1 carries [deploy]: "Try it [deploy]"'));
  assert.ok(markdown.includes('1 other way-back branch stands at older commits, from earlier releases.'));
  assert.ok(markdown.includes('### Commits with a run marker'));
  const notRead = readySummary(input({ branches: null }));
  assert.ok(notRead.markdown.includes('Not read: the list of branches could not be read.'));
  const noList = readySummary(input({ migrations: { ...input().migrations, recordedListFound: false } }));
  assert.ok(noList.markdown.includes('`supabase/recorded-migrations.txt` is not in this branch'));
});
