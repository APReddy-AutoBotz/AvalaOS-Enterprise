// How journey-notify runs the weekday email when it can read one workspace at a time (migration
// digest_by_workspace; finding 2 of the load check, #431). Pure, so the function's choices are tested here.
//
// - `workspaceList`: the answer of needs_digest_workspaces() as a list of ids, or null when the function is not
//   there (the migration not applied yet): journey-notify then reads everything at once, as before.
// - `DIGEST_RUN.budgetMs` and `startAnother`: a run starts a workspace only while it has time left. Supabase stops a
//   function after 150 seconds on the free plan and 400 on a paid one; each workspace is recorded as soon as its
//   emails are sent, so a run that stops early has recorded every workspace it finished, and what it did not reach
//   is read at the next run with nothing sent twice.

export const DIGEST_RUN = {
  /** Time a run gives itself before starting no further workspace: inside the free plan's 150 s, with room for one. */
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
