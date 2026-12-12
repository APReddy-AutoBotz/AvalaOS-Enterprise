// The trial project (long day of 12 to 13 December 2026, first chat, block 4; plan
// claude/plan-second-supabase-project-11-dec.md): a second Supabase project, built from this repository's migrations,
// holding made-up content only, for previews and for migrations tried for real before live. Run by the workflow
// "Trial project" (.github/workflows/trial-project.yml), by hand only. See supabase/trial/README.md.
//
//   node supabase/trial/trial.mjs status    what the trial project holds: migrations recorded against the files, counts
//   node supabase/trial/trial.mjs migrate   apply every migration file it has not recorded, in file order
//   node supabase/trial/trial.mjs fill      the made-up content (fill.sql), for the account id in TRIAL_OWNER
//
// It talks to Supabase's Management API (POST /v1/projects/{ref}/database/query) with SUPABASE_ACCESS_TOKEN, to the
// project in TRIAL_PROJECT_REF. It refuses live's reference, and a database that was not made as the trial project.
// With LOCAL_DB set it runs the same SQL with psql on that local database instead, which is how it is tested.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Live's project reference, as .github/workflows/deploy-functions.yml names it (a test holds the two equal). */
export const LIVE_REF = 'zpblzjedhqiuopfurjxh';

/** Why this reference may not be used, or null when it may: a project reference is 20 lower-case letters. */
export function refusedRef(ref) {
  if (!ref) return 'TRIAL_PROJECT_REF is not set: the owner adds the trial project\'s reference as a GitHub variable.';
  if (!/^[a-z]{20}$/.test(ref)) return 'TRIAL_PROJECT_REF is not a project reference (20 lower-case letters).';
  if (ref === LIVE_REF) return 'Refused: TRIAL_PROJECT_REF is the live project. The trial project is a project of its own.';
  return null;
}

/** The migration files in file order: version, name, text and the text's MD5. */
export function migrationFiles(dir = `${root}supabase/migrations`) {
  return readdirSync(dir).filter(f => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort().map(f => {
    const text = readFileSync(`${dir}/${f}`, 'utf8');
    return { version: f.slice(0, 14), name: f.slice(15, -4), text, md5: createHash('md5').update(text).digest('hex') };
  });
}

/** A dollar-quote tag the text does not hold. */
export function quoteTag(text, base = 'mig') {
  let tag = `$${base}$`;
  for (let n = 1; text.includes(tag); n++) tag = `$${base}${n}$`;
  return tag;
}

/**
 * One migration as one statement: the file's text recorded under its own version, the database checks the MD5 of
 * what it recorded, then runs it, all in one transaction. The same way the live database's migrations are applied.
 */
export function applyStatement(m) {
  const tag = quoteTag(m.text);
  return `begin;
insert into supabase_migrations.schema_migrations (version, name, statements) values ('${m.version}', '${m.name}', array[${tag}${m.text}${tag}]);
do $apply$ declare t text; begin
  select statements[1] into t from supabase_migrations.schema_migrations where version = '${m.version}';
  if md5(t) is distinct from '${m.md5}' then raise exception 'MD5 of % is %, not the file''s; nothing applied', '${m.version}', md5(t); end if;
  execute t;
end $apply$;
commit;`;
}

/** The files not yet recorded, in file order. */
export const toApply = (files, recorded) => files.filter(f => !recorded.has(f.version));

/** fill.sql with the owner's account id and the made-up sample model put in. */
export function fillStatement(owner, model = readFileSync(`${root}eval/corpus/ap-invoice/expected.model.json`, 'utf8'), sql = readFileSync(`${root}supabase/trial/fill.sql`, 'utf8')) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(owner ?? '')) throw new Error('TRIAL_OWNER must be the id of your own account on the trial project (a uuid).');
  JSON.parse(model);
  if (model.includes('$model$')) throw new Error('The sample model holds the quote tag $model$.');
  for (const marker of ['{{OWNER}}', '{{SAMPLE_MODEL}}']) {
    if (sql.split(marker).length !== 2) throw new Error(`fill.sql must hold ${marker} exactly once.`);
  }
  // A function as the replacement: a string would read "$'" and "$&" in the model as patterns.
  return sql.replace('{{OWNER}}', () => owner.toLowerCase()).replace('{{SAMPLE_MODEL}}', () => model);
}

// The mark made on the trial project's first migrate: a project with migrations recorded and no mark was not made as
// the trial project, so nothing is done to it.
const MARK = `create schema if not exists trial;
create table if not exists trial.this_is_the_trial_project (made_at timestamptz not null default now());
insert into trial.this_is_the_trial_project select where not exists (select 1 from trial.this_is_the_trial_project);
revoke all on schema trial from public, anon, authenticated;`;
const LEDGER = `create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);`;

function runner() {
  if (process.env.LOCAL_DB) {
    const db = process.env.LOCAL_DB;
    const host = process.env.PGHOST || 'localhost';
    if (!['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/')) throw new Error(`Refused: PGHOST is ${host}; LOCAL_DB is for a local Postgres only.`);
    return async (sql, { rows } = {}) => {
      const q = rows ? `select coalesce(json_agg(t), '[]') from (${sql}) t` : sql;
      const out = execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', process.env.LOCAL_USER || 'postgres', '-d', db],
        { input: q, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] });
      return rows ? JSON.parse(out.trim()) : [];
    };
  }
  const ref = process.env.TRIAL_PROJECT_REF;
  const why = refusedRef(ref);
  if (why) throw new Error(why);
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN is not set.');
  return async (sql) => {
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: sql }),
    });
    const text = await res.text();
    // Only the status and Postgres's own message: never the statement, which holds the migration's text.
    if (!res.ok) throw new Error(`The trial project refused it (${res.status}): ${(() => { try { return JSON.parse(text).message ?? ''; } catch { return ''; } })().slice(0, 300)}`);
    try { return JSON.parse(text); } catch { return []; }
  };
}

async function marked(run) {
  const [r] = await run(`select to_regclass('trial.this_is_the_trial_project') is not null as marked,
    to_regclass('supabase_migrations.schema_migrations') is not null as ledger`, { rows: true });
  const recorded = r.ledger ? (await run('select version from supabase_migrations.schema_migrations', { rows: true })).map(x => x.version) : [];
  return { marked: r.marked, recorded: new Set(recorded) };
}

async function main(action) {
  const run = runner();
  const files = migrationFiles();
  const state = await marked(run);
  if (action === 'status') {
    const missing = toApply(files, state.recorded);
    console.log(`Made as the trial project: ${state.marked ? 'yes' : 'no'}`);
    console.log(`Migrations: ${state.recorded.size} recorded, ${files.length} files, ${missing.length} not applied${missing.length ? `: ${missing.map(m => m.name).join(', ')}` : ''}`);
    if (state.marked) {
      const [c] = await run(`select (select count(*) from public.organizations) as organizations, (select count(*) from public.workspaces) as workspaces,
        (select count(*) from public.processes) as processes, (select count(*) from auth.users) as accounts`, { rows: true });
      console.log(`Holds: ${c.organizations} organizations, ${c.workspaces} workspaces, ${c.processes} processes, ${c.accounts} accounts`);
    }
    return;
  }
  if (!state.marked && state.recorded.size > 0) throw new Error('Refused: this database has migrations recorded but was not made as the trial project. Nothing was done.');
  if (action === 'migrate') {
    if (!state.marked) { await run(LEDGER); await run(MARK); console.log('Marked as the trial project.'); }
    const missing = toApply(files, state.recorded);
    for (const m of missing) { await run(applyStatement(m)); console.log(`Applied ${m.version} ${m.name} (MD5 ${m.md5})`); }
    console.log(`${missing.length} applied; ${files.length} of ${files.length} files recorded.`);
    return;
  }
  if (action === 'fill') {
    if (!state.marked) throw new Error('Refused: migrate the trial project first.');
    const missing = toApply(files, state.recorded);
    if (missing.length) throw new Error(`Refused: ${missing.length} migrations are not applied yet. Run migrate first.`);
    await run(fillStatement(process.env.TRIAL_OWNER));
    console.log('Filled (or already filled): see status.');
    return;
  }
  throw new Error(`Unknown action "${action}": status, migrate or fill.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv[2]).catch(e => { console.error(String(e.message ?? e)); process.exit(1); });
}
