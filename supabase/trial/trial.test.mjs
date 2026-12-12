// Unit tests for the trial project's tool (supabase/trial/trial.mjs). Run by the workflow "Database tests", with the
// build of a trial database from nothing that compares its shape with the scratch database's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LIVE_REF, applyStatement, fillStatement, migrationFiles, quoteTag, refusedRef, toApply } from './trial.mjs';

const OWNER = '11111111-1111-4111-8111-111111111111';

test('live\'s reference is the one the deploy workflow names, and it is refused', () => {
  // A new live project or a changed workflow fails this until both say the same.
  const deploy = readFileSync(new URL('../../.github/workflows/deploy-functions.yml', import.meta.url), 'utf8');
  assert.equal(/PROJECT_REF: ([a-z]{20})/.exec(deploy)?.[1], LIVE_REF);
  assert.match(refusedRef(LIVE_REF), /^Refused: .*live project/);
});

test('only a project reference other than live\'s is used', () => {
  assert.match(refusedRef(undefined), /not set/);
  assert.match(refusedRef('Not-a-ref'), /not a project reference/);
  assert.equal(refusedRef('abcdefghijklmnopqrst'), null);
});

test('every migration file, in file order, with its version, name and MD5', () => {
  const files = migrationFiles();
  const names = readdirSync(new URL('../migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort();
  assert.deepEqual(files.map(f => `${f.version}_${f.name}.sql`), names);
  assert.ok(files.every(f => /^[0-9a-f]{32}$/.test(f.md5)));
});

test('a migration is recorded and checked by its MD5 before it runs, in one transaction', () => {
  const s = applyStatement({ version: '20990101000000', name: 'made_up', text: 'select 1; -- $mig$ inside', md5: '0'.repeat(32) });
  assert.match(s, /^begin;/);
  assert.match(s, /commit;$/);
  assert.ok(s.includes("values ('20990101000000', 'made_up', array[$mig1$select 1; -- $mig$ inside$mig1$])"), 'a tag the text does not hold');
  assert.ok(s.includes(`is distinct from '${'0'.repeat(32)}'`));
  assert.ok(s.indexOf('insert into supabase_migrations') < s.indexOf('execute t'), 'recorded, checked, then run');
  assert.equal(quoteTag('no dollar here'), '$mig$');
});

test('only the files not yet recorded are applied, in file order', () => {
  const files = [{ version: '1' }, { version: '2' }, { version: '3' }];
  assert.deepEqual(toApply(files, new Set(['2'])).map(f => f.version), ['1', '3']);
});

test('the fill takes the owner\'s account id and the made-up sample, once each', () => {
  assert.throws(() => fillStatement('someone@example.test'), /must be the id of your own account/);
  const sql = fillStatement(OWNER.toUpperCase(), '{"meta": {"name": "a $& b $\' c"}}', "x '{{OWNER}}' $model${{SAMPLE_MODEL}}$model$");
  assert.equal(sql, "x '" + OWNER + "' $model$" + '{"meta": {"name": "a $& b $\' c"}}' + '$model$', 'replaced as given, never read as a pattern');
  assert.throws(() => fillStatement(OWNER, '{}', '-- {{OWNER}} {{SAMPLE_MODEL}}\n{{OWNER}}'), /exactly once/);
  const real = fillStatement(OWNER);
  assert.ok(!real.includes('{{'), 'every marker put in');
  assert.ok(real.includes("$model${\n"), 'the sample model, inside its quote');
});
