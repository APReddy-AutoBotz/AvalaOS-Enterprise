// The weekday email's runs on the load check's made-up organization (long day of 12 to 13 December 2026, block 3:
// migration digest_resume). journey-notify's own code is run under Node against a local scratch database, run after
// run, with the email service stood in for (nothing leaves this machine) and the run's clock moved on, so a time
// budget cuts every run. Every scenario starts from the same filled copy. Run by hand only; no workflow runs it.
//
//   KEEP=1 supabase/scratch/load/run.sh            build and fill avala_load, and keep it
//   node --experimental-strip-types supabase/scratch/load/digest-runs.mjs
//
// It refuses a database server that is not on this machine, as ../run.sh does. Each line is one run: the workspaces
// it read (W1 to W10 in id order), the emails it sent, and what it left.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const fn = `${root}supabase/functions/journey-notify/index.ts`;
const DB = process.env.DB || 'avala_digest_runs';

const host = process.env.PGHOST || 'localhost';
if (!['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/')) {
  console.error(`Refused: PGHOST is ${host}. These runs use only a local Postgres.`);
  process.exit(2);
}
const psql = (sql) => execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', DB],
  { input: sql, maxBuffer: 1 << 30, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

if (process.argv[2] === '--one') await oneRun(); else scenarios();

/** One run of journey-notify's digest, as the schedule calls it. Prints a JSON summary on its last line. */
async function oneRun() {
  const env = { DIGEST_BUDGET_SECONDS: process.env.BUDGET, SUPABASE_URL: 'https://scratch.invalid', SUPABASE_SERVICE_ROLE_KEY: 'made-up', RESEND_API_KEY: 'made-up', SITE_URL: 'https://avalaos.com' };
  let handler;
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => realSetTimeout(f, ms === 600 ? 0 : ms, ...a); // the pause between emails
  // The run's clock moves on by ADVANCE_MS at each workspace read and ADVANCE_EMAIL_MS at each email.
  let shift = 0; const realNow = Date.now; Date.now = () => realNow() + shift;
  const emails = [], reads = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url === 'https://api.resend.com/emails') {
      shift += Number(process.env.ADVANCE_EMAIL_MS || 0);
      const b = JSON.parse(init.body); emails.push({ to: b.to[0], text: b.text });
      return new Response('{"id":"made-up"}', { status: 200 });
    }
    const m = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url);
    if (!m) throw new Error(`unexpected fetch ${url}`);
    const name = m[1]; const args = JSON.parse(init.body || '{}');
    if (name === 'needs_digest_input_for') { shift += Number(process.env.ADVANCE_MS || 0); reads.push(args.target_workspace); }
    if (name === 'needs_digest_secret_ok') return new Response('true', { status: 200 });
    if (psql(`select count(*) from pg_proc where proname = '${name}' and pronamespace = 'public'::regnamespace`) === '0')
      return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404 });
    // As PostgREST does: the list of people (a uuid[] parameter) becomes a Postgres array; the rest goes as JSON.
    const named = Object.entries(args).map(([k, v]) => `${k} => $j$${k === 'people' ? `{${v.join(',')}}` : typeof v === 'string' ? v : JSON.stringify(v)}$j$`).join(', ');
    const out = psql(`begin; set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); select to_json(public.${name}(${named})); commit;`);
    return new Response(out.split('\n').filter(l => l && l !== '{"role":"service_role"}').pop(), { status: 200 });
  };
  await import(fn);
  const res = await handler(new Request('https://scratch.invalid/functions/v1/journey-notify', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-digest-secret': 'a'.repeat(64) }, body: JSON.stringify({ action: 'digest' }) }));
  console.log(JSON.stringify({ status: res.status, body: await res.json(), reads, emails }));
}

function scenarios() {
  // `quiet` drops what the command says on stderr (dropdb's notice that the copy is not there yet).
  const sh = (cmd, args, env = {}, quiet = false) => execFileSync(cmd, args, { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', quiet ? 'ignore' : 'inherit'] });
  const reset = () => { sh('dropdb', ['--if-exists', DB], {}, true); sh('createdb', ['-T', process.env.FROM || 'avala_load', DB]); };
  const names = () => new Map(psql('select string_agg(id::text, \',\' order by id) from public.workspaces').split(',').map((id, i) => [id, `W${i + 1}`]));
  const byNumber = (a, b) => +a.slice(1) - +b.slice(1);
  const withoutResume = () => psql('drop function public.needs_digest_run_note(uuid, boolean, uuid[]); drop function public.needs_digest_run_state()');
  const newMorning = () => { psql('update app_private.needs_digest_run set day = day - 1'); sent.clear(); };
  const done = (W) => psql('select coalesce(string_agg(distinct workspace_id::text, \',\'), \'\') from app_private.needs_digest_state').split(',').filter(Boolean).map(x => W.get(x)).sort(byNumber);
  // Emails by person and workspace this morning: the workspace is the one the email's text names (longest name first).
  const sent = new Map();
  const twice = () => [...sent.values()].filter(n => n > 1).length;
  const total = () => [...sent.values()].reduce((a, b) => a + b, 0);
  const addComments = (workspaces) => psql(`insert into public.document_comments (workspace_id, process_id, doc_type, section_key, section_title, author_id, body)
    select p.workspace_id, p.id, 'pdd', 'made-up-new', 'Made-up section', (select user_id from public.workspace_members m where m.workspace_id = p.workspace_id order by user_id limit 1), 'Made-up new comment'
    from public.processes p where p.workspace_id in (${workspaces.map(w => `'${w}'`).join(', ')}) and p.archived_at is null`);

  function run(label, { budget, perWorkspaceMs = 0, perEmailMs = 0 }, W) {
    const out = sh('node', ['--experimental-strip-types', '--no-warnings', fileURLToPath(import.meta.url), '--one'],
      { DB, BUDGET: String(budget), ADVANCE_MS: String(perWorkspaceMs), ADVANCE_EMAIL_MS: String(perEmailMs) });
    const r = JSON.parse(out.trim().split('\n').pop());
    const wsNames = psql('select string_agg(name, \'|\' order by length(name) desc) from public.workspaces').split('|');
    for (const e of r.emails) { const key = `${e.to}|${wsNames.find(n => e.text.includes(n)) ?? '?'}`; sent.set(key, (sent.get(key) ?? 0) + 1); }
    const reads = r.reads.map(id => W.get(id)).join(' ') || '(none)';
    console.log(`  ${label.padEnd(18)} read ${reads.padEnd(32)} emails ${String(r.emails.length).padStart(3)}   left ${r.body.left ?? '-'}${r.body.today !== undefined ? ` of ${r.body.today} today` : ''}`);
    return r;
  }

  const cut = { budget: 100, perWorkspaceMs: 30_000 }; // workspaces read at 0, 30, 60 and 90 s of 100
  const cutInside = { budget: 100, perEmailMs: 1000 }; // 1 s an email: a run stops after about 100 emails
  let W;

  console.log('\nA. Before (digest_resume not applied): one run a morning, cut after 4 workspace reads');
  reset(); W = names(); withoutResume();
  for (let m = 1; m <= 3; m++) run(`morning ${m}`, cut, W);
  console.log(`  workspaces done in 3 mornings: ${done(W).join(' ')} (${done(W).length} of 10)`);

  console.log('\nB. With it: one run a morning, cut the same way');
  reset(); W = names();
  let all = null;
  for (let m = 1; m <= 4; m++) { run(`morning ${m}`, cut, W); if (all === null && done(W).length === 10) all = m; newMorning(); }
  console.log(`  workspaces done: ${done(W).length} of 10, all by morning ${all}`);

  console.log('\nC. With it: runs again the same morning, each cut the same way');
  reset(); W = names(); sent.clear();
  for (let n = 1; n <= 4; n++) run(`run ${n}`, cut, W);
  console.log(`  workspaces done this morning: ${done(W).length} of 10; a person emailed twice for one workspace: ${twice()}; emails: ${total()}`);

  console.log('\nD. With it: a run cut inside a workspace, and new comments added between runs');
  reset(); W = names(); sent.clear();
  run('run 1', cutInside, W);
  const s = JSON.parse(psql('select public.needs_digest_run_state()'));
  console.log(`  stopped inside ${W.get(s.partial?.workspace)} with ${s.partial?.people.length} of its people done; finished: ${s.finished.map(x => W.get(x)).sort(byNumber).join(' ')}`);
  const commented = [[...W.keys()][0], s.partial?.workspace].filter(Boolean);
  addComments(commented);
  run('run 2', cutInside, W);
  run('run 3', cutInside, W);
  console.log(`  a person emailed twice for one workspace this morning: ${twice()}; emails: ${total()}`);
  newMorning();
  run('next morning', { budget: 380 }, W);
  console.log(`  the new comments go out the next morning: ${total()} emails`);

  console.log('\nE. Before, the same as D');
  reset(); W = names(); sent.clear(); withoutResume();
  run('run 1', cutInside, W);
  addComments(commented); // the same workspaces as in D: every copy holds the same ids
  run('run 2', cutInside, W);
  run('run 3', cutInside, W);
  console.log(`  a person emailed twice for one workspace this morning: ${twice()}; emails: ${total()}`);

  sh('dropdb', ['--if-exists', DB], {}, true);
}
