// "Release ready" (.github/workflows/release-ready.yml, scripts/release-ready.ts): one check on a pull request into
// main that does, read-only, what the review chat did by hand before each release (claude/review-evening-12-dec.md,
// "Next blocks", first chat, block 3):
//   1. the way-back branch exists at main's head;
//   2. no commit message in the release carries a run marker;
//   3. the dates the release sets are set (the same rule as "Release dates set");
//   4. which of the server functions load a changed file (the import walk);
//   5. which migration files are not in the list of migrations the live database recorded, kept in the repository
//      (supabase/recorded-migrations.txt).
// It writes a summary a person can read. It never reads the live database and never blocks a merge by itself: every
// finding is a line to read, not a failure. Pure: the script hands it what it read from git and the files.

/** The markers a commit message can carry that start a run on a push (see each workflow's `if:`). */
export const RUN_MARKERS = ['[deploy]', '[call-replay', '[ask-eval', '[facts-replay'] as const;

/** The name of a release's way-back branch: claude/functions-before-<which>-release. */
export const WAY_BACK = /^claude\/functions-before-[a-z0-9-]+-release$/;

export type Commit = { sha: string; message: string };
export type Branch = { name: string; sha: string };

/** Each commit whose message carries a run marker, with the markers it carries. */
export function commitsWithMarkers(commits: readonly Commit[]): { sha: string; subject: string; markers: string[] }[] {
  return commits.flatMap(c => {
    const markers = RUN_MARKERS.filter(m => c.message.includes(m));
    return markers.length ? [{ sha: c.sha, subject: c.message.split('\n')[0]!.trim(), markers: [...markers] }] : [];
  });
}

/** The way back: the branches named as a way back, and which of them stand at main's head. */
export function wayBack(branches: readonly Branch[], mainSha: string): { atMain: string[]; elsewhere: Branch[] } {
  const named = branches.filter(b => WAY_BACK.test(b.name));
  return { atMain: named.filter(b => b.sha === mainSha).map(b => b.name), elsewhere: named.filter(b => b.sha !== mainSha) };
}

export type Recorded = { version: string; name: string; folded: string | null };

/**
 * The recorded list, one migration per line: `<version> <name>`, then for a record with no file of its own
 * `# folded into <file>`. Blank lines and lines starting with `#` are notes. A line that does not read is returned
 * in `unread`, so the summary can say so rather than guess.
 */
export function readRecorded(text: string): { records: Recorded[]; unread: string[] } {
  const records: Recorded[] = [], unread: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(\d{14})\s+([a-z0-9_]+)\s*(?:#\s*folded into\s+(\S+)\s*)?$/.exec(line);
    if (m) records.push({ version: m[1]!, name: m[2]!, folded: m[3] ?? null }); else unread.push(line);
  }
  return { records, unread };
}

/** The migration files set against the recorded list. Files are names in supabase/migrations/. */
export function migrationsAgainstRecord(files: readonly string[], recorded: readonly Recorded[]): {
  notRecorded: string[]; recordedNoFile: Recorded[]; folded: Recorded[]; unreadFiles: string[];
} {
  const keys = new Set(recorded.map(r => `${r.version}_${r.name}`));
  const sql = files.filter(f => f.endsWith('.sql'));
  const unreadFiles = sql.filter(f => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f));
  const named = sql.filter(f => /^\d{14}_[a-z0-9_]+\.sql$/.test(f));
  const fileKeys = new Set(named.map(f => f.replace(/\.sql$/, '')));
  return {
    notRecorded: named.filter(f => !keys.has(f.replace(/\.sql$/, ''))).sort(),
    recordedNoFile: recorded.filter(r => !r.folded && !fileKeys.has(`${r.version}_${r.name}`)),
    folded: recorded.filter(r => r.folded),
    unreadFiles,
  };
}

/** Where a relative import from `from` leads, given which files exist; null for anything not relative. */
export function resolveImport(from: string, spec: string, exists: (path: string) => boolean): string | null {
  if (!spec.startsWith('.')) return null;
  const parts = from.split('/').slice(0, -1);
  for (const p of spec.split('/')) {
    if (p === '.' || p === '') continue;
    if (p === '..') parts.pop(); else parts.push(p);
  }
  const base = parts.join('/');
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) if (exists(c)) return c;
  return null;
}

const IMPORTS = /(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;

/** Every file a function loads, following its relative imports from its index.ts (the import walk). */
export function walk(entry: string, read: (path: string) => string | null): Set<string> {
  const seen = new Set<string>(), stack = [entry];
  const exists = (p: string) => read(p) !== null;
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    const src = read(file);
    if (src === null) continue;
    seen.add(file);
    for (const m of src.matchAll(IMPORTS)) {
      const next = resolveImport(file, m[1] ?? m[2] ?? m[3] ?? '', exists);
      if (next) stack.push(next);
    }
  }
  return seen;
}

/** For each function, the changed files it loads. */
export function functionsTouched(functions: readonly { name: string; loads: ReadonlySet<string> }[], changed: readonly string[]): { name: string; files: string[]; total: number }[] {
  return functions.map(f => ({ name: f.name, files: changed.filter(c => f.loads.has(c)).sort(), total: f.loads.size }));
}

export type ReadyInput = {
  base: string; head: string; mainSha: string;
  commits: readonly Commit[];
  branches: readonly Branch[] | null;
  dates: { ok: boolean; lines: string[] };
  functions: { name: string; files: string[]; total: number }[];
  migrations: ReturnType<typeof migrationsAgainstRecord> & { unreadRecords: string[]; recordedListFound: boolean; newInRelease: string[]; md5: Record<string, string> };
  /** Whether Supabase accepts the deploy's token (domain/site/deployToken.ts, readyRow); absent: not asked. */
  token?: { result: string; lookAt: string | null };
};

const short = (sha: string) => sha.slice(0, 7);
const list = (xs: readonly string[], and = 'and') => xs.length === 1 ? xs[0]! : `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`;

/**
 * The summary, as Markdown, and the lines to look at. Each row says Yes when nothing needs a look, and otherwise
 * what to look at. Nothing here fails the check: the person reading decides.
 */
export function readySummary(r: ReadyInput): { markdown: string; lookAt: string[] } {
  const lookAt: string[] = [];
  const rows: [string, string][] = [];

  // 1. The way back.
  if (!r.branches) {
    rows.push(['The way back at main\'s head', 'Not read: the list of branches could not be read. Look on GitHub.']);
    lookAt.push('The branches could not be read, so the way back is not checked.');
  } else {
    const w = wayBack(r.branches, r.mainSha);
    if (w.atMain.length) rows.push(['The way back at main\'s head', `Yes: ${w.atMain.map(n => `\`${n}\``).join(', ')} at \`${short(r.mainSha)}\`.`]);
    else {
      const other = w.elsewhere.length ? ` ${w.elsewhere.length} other way-back branch${w.elsewhere.length === 1 ? ' stands' : 'es stand'} at older commits, from earlier releases.` : '';
      rows.push(['The way back at main\'s head', `**No.** No \`claude/functions-before-…-release\` branch stands at main's head (\`${short(r.mainSha)}\`).${other} Make it before the release, then run this check again.`]);
      lookAt.push(`No way-back branch stands at main's head (${short(r.mainSha)}).`);
    }
  }

  // 2. Run markers.
  const marked = commitsWithMarkers(r.commits);
  if (!marked.length) rows.push(['No run marker in a commit message', `Yes: none of the ${r.commits.length} commits carries ${list(RUN_MARKERS.map(m => `\`${m}\``), 'or')}.`]);
  else {
    rows.push(['No run marker in a commit message', `**No:** ${marked.length} commit${marked.length === 1 ? '' : 's'} carr${marked.length === 1 ? 'ies' : 'y'} one (below).`]);
    for (const c of marked) lookAt.push(`Commit ${short(c.sha)} carries ${c.markers.join(', ')}: "${c.subject}".`);
  }

  // 3. The dates.
  rows.push(['The dates the release sets', r.dates.ok ? 'Yes: every date is set (below).' : `**No:** ${r.dates.lines[0]}`]);
  if (!r.dates.ok) lookAt.push(r.dates.lines[0]!);

  // 4. The functions.
  const touched = r.functions.filter(f => f.files.length);
  rows.push(['Server functions that load a changed file', touched.length
    ? `${touched.length} of ${r.functions.length}: ${list(touched.map(f => `\`${f.name}\``))}. Every function is deployed with the release${touched.length < r.functions.length ? '; the others go out unchanged' : ''}.`
    : `None of the ${r.functions.length}. Every function is deployed with the release, unchanged.`]);

  // 5. The migrations.
  const m = r.migrations;
  if (!m.recordedListFound) {
    rows.push(['Migration files not in the recorded list', '**Not read:** `supabase/recorded-migrations.txt` is not in this branch.']);
    lookAt.push('The recorded list of migrations is missing, so the migration files are not checked.');
  } else {
    rows.push(['Migration files not in the recorded list', m.notRecorded.length
      ? `${m.notRecorded.length}: not applied on the live database, as the list says (below). None is applied by the release; each is applied on its own yes.`
      : 'None: every migration file is in the recorded list.']);
    if (m.recordedNoFile.length) lookAt.push(`${m.recordedNoFile.length} recorded migration${m.recordedNoFile.length === 1 ? ' has' : 's have'} no file and no "folded into" note: ${list(m.recordedNoFile.map(x => `${x.version}_${x.name}`))}.`);
    if (m.unreadRecords.length) lookAt.push(`${m.unreadRecords.length} line${m.unreadRecords.length === 1 ? '' : 's'} of the recorded list could not be read: ${list(m.unreadRecords.map(x => `"${x}"`))}.`);
    if (m.unreadFiles.length) lookAt.push(`${m.unreadFiles.length} migration file${m.unreadFiles.length === 1 ? ' is' : 's are'} not named \`<version>_<name>.sql\`: ${list(m.unreadFiles)}.`);
  }

  // 6. The deploy's token, asked of Supabase by the workflow (read-only; the token is never printed).
  if (r.token) {
    rows.push(['Supabase accepts the deploy\'s token', r.token.result]);
    if (r.token.lookAt) lookAt.push(r.token.lookAt);
  }

  const out: string[] = [];
  out.push('## Release ready');
  out.push('');
  out.push(`From \`${short(r.base)}\` (main) to \`${short(r.head)}\`. Read-only: this check reads the repository and its branches, and asks Supabase only whether it accepts the deploy's token; never the live database. **It never blocks a merge.** Each row is for a person to read before saying "release".`);
  out.push('');
  out.push('| Check | Result |');
  out.push('| --- | --- |');
  for (const [k, v] of rows) out.push(`| ${k} | ${v.replace(/\|/g, '\\|')} |`);
  out.push('');
  out.push(lookAt.length ? `### To look at (${lookAt.length})` : '### To look at');
  out.push('');
  out.push(lookAt.length ? lookAt.map(l => `- ${l}`).join('\n') : 'Nothing.');
  out.push('');
  if (marked.length) {
    out.push('### Commits with a run marker');
    out.push('');
    for (const c of marked) out.push(`- \`${short(c.sha)}\` ${c.subject.replace(/[<>]/g, '')} (${c.markers.map(x => `\`${x}\``).join(', ')})`);
    out.push('');
  }
  out.push('### The dates');
  out.push('');
  out.push(r.dates.lines.map(l => l.startsWith('- ') ? l : `${l}`).join('\n'));
  out.push('');
  out.push('### The server functions (the import walk)');
  out.push('');
  out.push('| Function | Files it loads | Changed files it loads |');
  out.push('| --- | ---: | --- |');
  for (const f of r.functions) out.push(`| \`${f.name}\` | ${f.total} | ${f.files.length ? f.files.map(x => `\`${x}\``).join('<br>') : 'none'} |`);
  out.push('');
  if (m.recordedListFound) {
    out.push('### Migration files not in the recorded list');
    out.push('');
    if (m.notRecorded.length) {
      out.push('| File | MD5 | New in this release |');
      out.push('| --- | --- | --- |');
      for (const f of m.notRecorded) out.push(`| \`${f}\` | \`${m.md5[f] ?? 'not read'}\` | ${m.newInRelease.includes(f) ? 'yes' : 'no, already on main'} |`);
    } else out.push('None.');
    out.push('');
    if (m.folded.length) {
      out.push(`Recorded with no file of their own, folded into another file as the list notes: ${list(m.folded.map(x => `\`${x.name}\``))}.`);
      out.push('');
    }
    out.push('After a migration is applied on the live database, its line goes into `supabase/recorded-migrations.txt` in the next pull request into `next`.');
    out.push('');
  }
  return { markdown: out.join('\n'), lookAt };
}
