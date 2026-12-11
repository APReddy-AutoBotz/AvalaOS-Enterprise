// Two-step sign-in required by an organization (round 2, block 2 of claude/review-and-overnight-round-2-12-dec.md;
// pull requests 2 and 3 of claude/plan-two-step-sign-in-11-dec.md). Waits for the owner's decision.
//
// The wall is the database's (migration two_step_required): a session that has not given its code reads and writes
// nothing of a requiring organization, whatever the screens do. These rules decide only what the screens show:
// - `setupFirst`: a person in a requiring organization with no authenticator app sees the setup first, and nothing
//   else, until it is on. A person with an app is asked for the code at sign-in as before (`codeNeeded`).
// - `REQUIRED`: every line of the organization's setting, the setup page and an admin removing another person's app.
// - `factorIdsToRemove`: which factors journey-invite removes from Supabase's answer.

/** What the database says of the signed-in person (`two_step_status`): the session's level and their organizations. */
export interface TwoStepStatus {
  level: string | null;
  organizations: { id: string; name: string; required: boolean; owner: boolean; setAt: string | null }[];
}

/** Nothing required anywhere: also what the screens assume when the status cannot be read (the database still holds). */
export const NO_REQUIREMENT: TwoStepStatus = { level: null, organizations: [] };

/** The status as the database's function returns it, read defensively; anything unreadable counts as none. */
export function readStatus(raw: unknown): TwoStepStatus {
  const r = raw as { level?: unknown; organizations?: unknown } | null;
  if (!r || typeof r !== 'object') return NO_REQUIREMENT;
  const organizations = Array.isArray(r.organizations) ? r.organizations.flatMap((o: any) =>
    o && typeof o.id === 'string' && typeof o.name === 'string'
      ? [{ id: o.id, name: o.name, required: o.required === true, owner: o.owner === true, setAt: typeof o.setAt === 'string' ? o.setAt : null }]
      : []) : [];
  return { level: typeof r.level === 'string' ? r.level : null, organizations };
}

/** The names of the organizations that require two-step sign-in, in order, when the person has no app; else null. */
export function setupFirst(status: TwoStepStatus, confirmedApps: number): string[] | null {
  if (confirmedApps > 0) return null;
  const names = status.organizations.filter(o => o.required).map(o => o.name);
  return names.length ? names : null;
}

/** "A", "A and B", "A, B and C". */
export function namesInWords(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Every line about two-step sign-in being required. Proposed to the owner; one file to change. */
export const REQUIRED = {
  // The setup first, for a person in a requiring organization with no authenticator app.
  setupTitle: 'Set up two-step sign-in to continue',
  setupWhy: (names: readonly string[]) => `${namesInWords(names)} ${names.length === 1 ? 'asks' : 'ask'} everyone to sign in with a code from an authenticator app as well as their password. Set it up now; Avala OS opens once it is on.`,
  setupSignOut: 'Sign out',
  // The organization's setting, for its owner (Settings → You).
  settingTitle: (org: string) => `Two-step sign-in for everyone in ${org}`,
  settingOff: 'Not required. Each person chooses whether to use it.',
  settingOn: (when: string) => `Required since ${when}. Everyone gives a code from an authenticator app when they sign in.`,
  whatChanges: 'When you require it, everyone in this organization who has no authenticator app is asked to set one up the next time they open Avala OS, and can open nothing of this organization until they have. Anyone signed in at that moment without having given a code sees nothing of it until they reload the page and give one, or set an app up. The weekday email still reaches everyone.',
  require: 'Require it for everyone',
  stopRequiring: 'Stop requiring it',
  confirmRequire: 'Require two-step sign-in',
  confirmStop: 'Stop requiring two-step sign-in',
  stopWhat: 'People who set it up keep it; those who did not can sign in with a password alone again.',
  ownFirst: 'Your own account must have two-step sign-in on, and you must have signed in with its code. Set it up above, then sign out and sign in again.',
  cancel: 'Cancel',
  // An admin removing another person's apps (Settings → People).
  removeTheirs: 'Remove their two-step sign-in',
  removeAsk: (name: string) => `Remove two-step sign-in for ${name}? Do this only when they have lost their phone and you have checked it is them. They are signed out everywhere and sign in with their password alone until they set it up again; in an organization that requires it, they are asked to set it up at once.`,
  removeConfirm: 'Remove it',
  removed: (name: string, n: number) => `Removed ${n === 1 ? 'the authenticator app' : `${n} authenticator apps`} of ${name}. This is in the audit trail.`,
  noneToRemove: (name: string) => `${name} has no authenticator app to remove.`,
  codeNeeded: 'Sign in with the code from your own authenticator app first. Only an admin who has can do this.',
  notHere: 'This needs the server; it is not available here.',
} as const;

/** One line for what went wrong when switching the setting or removing someone's apps, from the server's code; null for anything else. */
export function requiredTrouble(e: unknown): string | null {
  const err = e as { code?: unknown; message?: unknown } | null;
  const code = typeof err?.code === 'string' ? err.code : '';
  const message = typeof err?.message === 'string' ? err.message : '';
  if (code === 'CODE_NEEDED' || message.startsWith('CODE_NEEDED')) return REQUIRED.codeNeeded;
  return null;
}

/**
 * The factors to remove, from Supabase's admin answer for a person's factors (a list, or `{ factors }`): every
 * authenticator app, confirmed or not. Anything not shaped like a factor is left alone.
 */
export function factorIdsToRemove(answer: unknown): string[] {
  const list = Array.isArray(answer) ? answer : Array.isArray((answer as { factors?: unknown } | null)?.factors) ? (answer as { factors: unknown[] }).factors : [];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return list.flatMap((f: any) => (f && typeof f.id === 'string' && UUID.test(f.id) && (f.factor_type ?? 'totp') === 'totp' ? [f.id] : []));
}
