// The check "Release ready" (.github/workflows/release-ready.yml). Read-only: it reads this checkout, git's history
// between main and the release, and the list of branches the workflow hands it; never the live database, never a
// secret. It writes the summary to the file named by GITHUB_STEP_SUMMARY (else prints it) and always ends with
// exit code 0: it never blocks a merge. Rules: domain/site/releaseReady.ts.
//
//   node scripts/release-ready.ts <base sha> <head sha> [branches file] [token answer file]
//
// The branches file holds `git ls-remote --heads origin` lines ("<sha>\trefs/heads/<name>"); without it, the way
// back is said to be not read. The token answer file holds what Supabase answered the workflow about the deploy's
// token ("unset", a status code, or "000"); without it, the token is said to be not asked.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { functionsTouched, migrationsAgainstRecord, readRecorded, readySummary, walk, type Branch, type Commit } from '../domain/site/releaseReady.ts';
import { releaseDatesReport } from '../domain/site/releaseDates.ts';
import { readAnswer, readyRow } from '../domain/site/deployToken.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [base, head, branchesFile, tokenFile] = process.argv.slice(2);

function main(): void {
  if (!base || !head) throw new Error('Give the base and head commits.');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

  // The commits in the release: each one's whole message, subject and body.
  const log = git('log', '--format=%H%x1f%B%x1e', `${base}..${head}`);
  const commits: Commit[] = log.split('\x1e').map(x => x.trim()).filter(Boolean).map(x => {
    const [sha, ...rest] = x.split('\x1f');
    return { sha: sha!.trim(), message: rest.join('\x1f').trim() };
  });

  // What changed between main and the release.
  const changed = git('diff', '--name-only', `${base}...${head}`).split('\n').filter(Boolean);

  // The functions, walked in the release's files.
  const read = (p: string): string | null => {
    const full = path.join(ROOT, p);
    try { return fs.statSync(full).isFile() ? fs.readFileSync(full, 'utf8') : null; } catch { return null; }
  };
  const fnDir = path.join(ROOT, 'supabase/functions');
  const names = fs.readdirSync(fnDir).filter(d => fs.existsSync(path.join(fnDir, d, 'index.ts'))).sort();
  const functions = functionsTouched(names.map(name => ({ name, loads: walk(`supabase/functions/${name}/index.ts`, read) })), changed);

  // The migrations against the recorded list.
  const files = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).sort();
  const listText = read('supabase/recorded-migrations.txt');
  const { records, unread } = readRecorded(listText ?? '');
  const against = migrationsAgainstRecord(files, records);
  const md5: Record<string, string> = {};
  for (const f of against.notRecorded) md5[f] = createHash('md5').update(fs.readFileSync(path.join(ROOT, 'supabase/migrations', f))).digest('hex');
  const newInRelease = against.notRecorded.filter(f => changed.includes(`supabase/migrations/${f}`));

  // The branches, as the workflow read them.
  let branches: Branch[] | null = null;
  if (branchesFile) {
    try {
      branches = fs.readFileSync(branchesFile, 'utf8').split('\n').filter(Boolean).map(l => {
        const [sha, ref] = l.split('\t');
        return { sha: sha!.trim(), name: (ref ?? '').trim().replace(/^refs\/heads\//, '') };
      });
    } catch { branches = null; }
  }

  // The token's answer, as the workflow wrote it (a status code, "unset" or "000"); no file: not asked.
  let tokenText: string | null = null;
  if (tokenFile) { try { tokenText = fs.readFileSync(tokenFile, 'utf8'); } catch { tokenText = null; } }
  const token = readyRow(tokenText === null ? null : readAnswer(tokenText), 'SUPABASE_ACCESS_TOKEN');

  const { markdown, lookAt } = readySummary({
    token,
    base, head, mainSha: base, commits, branches,
    dates: releaseDatesReport(),
    functions,
    migrations: { ...against, unreadRecords: unread, recordedListFound: listText !== null, newInRelease, md5 },
  });

  const out = process.env.GITHUB_STEP_SUMMARY;
  if (out) fs.appendFileSync(out, `${markdown}\n`);
  else console.log(markdown);
  // One line each on the check itself, as notices: never an error, so nothing is blocked.
  console.log(lookAt.length ? `::notice title=Release ready: ${lookAt.length} to look at::${lookAt.join(' ')}` : '::notice title=Release ready::Nothing to look at. Read the summary before saying "release".');
}

try { main(); } catch (e) {
  // Even a failure of this script is a line to read, not a red check.
  const why = e instanceof Error ? e.message : String(e);
  console.log(`::notice title=Release ready could not finish::${why.split('\n')[0]}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Release ready\n\nThe check could not finish: ${why.split('\n')[0]}\n\nCheck the release by hand as before.\n`);
}
process.exit(0);
