// Whether Supabase accepts the deploy's token (16 December 2026, after the twenty-second release went out with its
// website and without its functions: "Invalid access token"). Two workflows ask the same read-only question of
// Supabase's management API, GET /v1/projects/<ref>, with the deploy's token, a repository secret in GitHub:
//   - "Release ready", on a pull request into main, before anything is merged: one row of its summary; it never blocks;
//   - "Deploy edge functions", before the first function: refused, it stops with nothing deployed and says what to do.
// The workflows hand this file only the answer's status code; the token never reaches it, so it cannot print it.
// Runbook: claude/runbook-deploy-failed-16-dec.md in the project.

/** What the workflow saw: the token not set, an HTTP status, or no answer (curl's 000). */
export type TokenAnswer = { kind: 'unset' } | { kind: 'status'; status: number } | { kind: 'unreachable' };

export type TokenState = 'accepted' | 'refused' | 'not-this-project' | 'unset' | 'unknown';

export type TokenVerdict = {
  state: TokenState;
  /** One plain line on what the answer means. */
  line: string;
  /** What the owner does, when anything; never the token itself. */
  todo: string | null;
  /** Whether a deploy must stop before its first function. */
  stopsDeploy: boolean;
};

/** The owner's three minutes, as in claude/twenty-second-release-13-dec.md. The secret's name is handed in by the
 * scripts (`scripts/`), so this folder, which the browser's bundle may draw on, names no server-only setting
 * (scripts/check-secret-hygiene.mjs). */
export const tokenTodo = (secretName: string) =>
  'In Supabase, signed in as the owner: Account → Access Tokens → Generate new token, and copy it. ' +
  `In GitHub: Settings → Secrets and variables → Actions → ${secretName} → Update → paste → Save. ` +
  'Never paste it in a chat. Then run "Deploy edge functions" again on main (claude/runbook-deploy-failed-16-dec.md).';

/** Reads what the workflow wrote: "unset", "000" (no answer) or a status code. Anything else is no answer. */
export function readAnswer(text: string | null | undefined): TokenAnswer {
  const t = (text ?? '').trim();
  if (t === 'unset') return { kind: 'unset' };
  if (/^\d{3}$/.test(t) && t !== '000') return { kind: 'status', status: Number(t) };
  return { kind: 'unreachable' };
}

export function tokenVerdict(a: TokenAnswer, secretName: string): TokenVerdict {
  const TOKEN_TODO = tokenTodo(secretName);
  if (a.kind === 'unset') {
    return { state: 'unset', stopsDeploy: false, todo: TOKEN_TODO,
      line: 'The token is not set for this run, so it could not be asked. A deploy would deploy nothing.' };
  }
  if (a.kind === 'unreachable') {
    return { state: 'unknown', stopsDeploy: false, todo: null,
      line: 'Supabase did not answer, so whether it accepts the token is not known. Look again before the release.' };
  }
  const s = a.status;
  if (s >= 200 && s < 300) {
    return { state: 'accepted', stopsDeploy: false, todo: null,
      line: `Yes: Supabase accepts the token and it can reach the project (answer ${s}).` };
  }
  if (s === 401) {
    return { state: 'refused', stopsDeploy: true, todo: TOKEN_TODO,
      line: 'No: Supabase refuses the token (401, "Invalid access token"): it has expired or been revoked. A deploy would fail at its first function.' };
  }
  if (s === 403 || s === 404) {
    return { state: 'not-this-project', stopsDeploy: true, todo: TOKEN_TODO,
      line: `No: Supabase accepts the token but it cannot reach this project (answer ${s}): it belongs to an account without access. A deploy would fail at its first function.` };
  }
  return { state: 'unknown', stopsDeploy: false, todo: null,
    line: `Supabase answered ${s}, which says nothing about the token. Look again before the release.` };
}

/** The deploy's own words before its first function, and whether it goes on. */
export function deployGate(a: TokenAnswer, secretName: string): { goOn: boolean; annotation: string; summary: string } {
  const v = tokenVerdict(a, secretName);
  if (v.state === 'unset') return { goOn: true, annotation: `::warning title=The token is not set::${v.line}`, summary: `**The deploy's token:** not set. Nothing will be deployed.\n\n${v.todo}` };
  if (v.stopsDeploy) {
    return {
      goOn: false,
      annotation: `::error title=Nothing was deployed: ${v.state === 'refused' ? 'Supabase refuses the token' : 'the token cannot deploy to this project'}::${v.line} ${v.todo}`,
      summary: [
        '## Nothing was deployed',
        '',
        `**${v.state === 'refused' ? 'Supabase refuses the deploy\'s token.' : 'The deploy\'s token cannot reach this project.'}** ${v.line}`,
        '',
        'No function was touched: every one is still the version that was live before this run.',
        '',
        `**What the owner does (about three minutes):** ${v.todo}`,
      ].join('\n'),
    };
  }
  if (v.state === 'unknown') return { goOn: true, annotation: `::warning title=The token could not be checked::${v.line} The deploy goes on; if it fails, see claude/runbook-deploy-failed-16-dec.md.`, summary: `**The deploy's token:** not checked. ${v.line}` };
  return { goOn: true, annotation: `::notice title=The token is accepted::${v.line}`, summary: `**The deploy's token:** ${v.line}` };
}

/** "Release ready"'s row, and its line to look at when there is one. */
export function readyRow(a: TokenAnswer | null, secretName: string): { result: string; lookAt: string | null } {
  if (!a) return { result: '**Not read:** this run did not ask. Look on GitHub before saying "release".', lookAt: 'Whether Supabase accepts the deploy\'s token was not asked.' };
  const v = tokenVerdict(a, secretName);
  if (v.state === 'accepted') return { result: v.line, lookAt: null };
  if (v.state === 'unknown') return { result: `**Not known:** ${v.line}`, lookAt: v.line };
  if (v.state === 'unset') return { result: `**Not asked:** ${v.line} ${v.todo}`, lookAt: 'The deploy\'s token is not set for this run.' };
  return { result: `**${v.line}** Before saying "release": ${v.todo}`, lookAt: `Supabase refuses the deploy's token: the website would go out and the functions would not. ${v.todo}` };
}
