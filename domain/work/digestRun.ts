// How journey-notify runs the weekday email when it can read one workspace at a time (migration
// digest_by_workspace; finding 2 of the load check, #431). Pure, so the function's choices are tested here.
//
// - `workspaceList`: the answer of needs_digest_workspaces() as a list of ids, or null when the function is not
//   there (the migration not applied yet): journey-notify then reads everything at once, as before.
// - `DIGEST_RUN.budgetMs` and `startAnother`: a run starts a workspace, and a person's email, only while it has
//   time left. Supabase stops a function after 150 seconds on the free plan and 400 on a paid one; what a run did is
//   recorded as soon as it stops, so the next run reads what it did not reach, and sends nothing twice.
// - `runStateFrom`, `runOrder`, `doneEarlier` (migration digest_resume): the next run starts after the workspace the
//   last one finished, round to the first, so every workspace takes its turn; a second run the same morning skips the
//   workspaces finished and the people done, so nobody gets two emails in a morning.

export const DIGEST_RUN = {
  /** Time a run gives itself before starting no further workspace or email: inside the free plan's 150 s, with room to record. */
  budgetMs: 120_000,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The workspaces to read, in order, from needs_digest_workspaces(); `undefined` (not there) gives null. */
export function workspaceList(answer: unknown): string[] | null {
  if (answer === undefined) return null;
  if (!Array.isArray(answer)) throw new Error('needs_digest_workspaces gave no list');
  return answer.filter((x): x is string => typeof x === 'string' && UUID.test(x));
}

/** Whether a run that began at `startedAt` may start another workspace at `now`. */
export function startAnother(startedAt: number, now: number, budgetMs: number = DIGEST_RUN.budgetMs): boolean {
  return now - startedAt < budgetMs;
}

/** The time budget from the optional setting DIGEST_BUDGET_SECONDS (whole seconds, 10 to 380), else the default. */
export function budgetFrom(setting: string | undefined): number {
  const s = Number(setting);
  return Number.isInteger(s) && s >= 10 && s <= 380 ? s * 1000 : DIGEST_RUN.budgetMs;
}

/**
 * Where the runs are (migration digest_resume; long day of 12 to 13 December 2026, block 3): the last workspace a run
 * finished, the workspaces finished today, and the workspace a run stopped inside today with the people it had done.
 * `null` while needs_digest_run_state() is not there: every run then starts at the first workspace, as before.
 */
export interface RunState { lastFinished: string | null; finished: string[]; partial: { workspace: string; people: string[] } | null }

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && UUID.test(x)).map(x => x.toLowerCase()) : []);

/** The answer of needs_digest_run_state(); `undefined` (not there) gives null. */
export function runStateFrom(answer: unknown): RunState | null {
  if (answer === undefined) return null;
  const a = (answer ?? {}) as { lastFinished?: unknown; finished?: unknown; partial?: { workspace?: unknown; people?: unknown } | null };
  const last = typeof a.lastFinished === 'string' && UUID.test(a.lastFinished) ? a.lastFinished.toLowerCase() : null;
  const w = a.partial?.workspace;
  const partial = typeof w === 'string' && UUID.test(w) ? { workspace: w.toLowerCase(), people: ids(a.partial?.people) } : null;
  return { lastFinished: last, finished: ids(a.finished), partial };
}

/**
 * The order this run reads the workspaces in: after the last one finished, round to the first, leaving out those
 * finished today. `workspaces` comes in id order (needs_digest_workspaces()), the order lastFinished was taken in,
 * so a workspace deleted since still has its place: the turn goes on from the first id after it. With no state, as
 * before: every workspace from the first.
 */
export function runOrder(workspaces: readonly string[], state: RunState | null): string[] {
  const list = workspaces.map(w => w.toLowerCase());
  if (!state) return list;
  const start = state.lastFinished === null ? 0 : list.findIndex(w => w > state.lastFinished!);
  const turned = start <= 0 ? list : [...list.slice(start), ...list.slice(0, start)];
  const done = new Set(state.finished);
  return turned.filter(w => !done.has(w));
}

/** The people a run skips in this workspace: those an earlier run the same morning did, when it stopped inside it. */
export function doneEarlier(state: RunState | null, workspace: string): Set<string> {
  return new Set(state?.partial?.workspace === workspace.toLowerCase() ? state.partial.people : []);
}
