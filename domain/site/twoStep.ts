// Two-step sign-in with an authenticator app, offered to everyone and forced on nobody (overnight plan of
// 11 December 2026, first chat, block 1; plan claude/plan-two-step-sign-in-11-dec.md, pull request 1 of 3).
//
// Supabase does the work (its "TOTP" factors): it makes the key and the QR picture, checks the codes, and marks a
// session "aal2" once a code was right. These rules decide only what the screens ask and say:
// - `codeNeeded`: a person with a confirmed factor whose session is not yet aal2 is asked for a code before any page
//   of the product loads. A person with none signs in as before.
// - `codeTrouble`: one plain line for a wrong code, a code that ran out, and too many tries.
// - `cleanCode`: the six digits a person typed, spaces allowed.
//
// Nothing here keeps or shows the key after setup. There is no enforcement: the database does not yet refuse an aal1
// session (pull requests 2 and 3 of the plan).

/** What the screens need of a session: its level ("aal1" after a password, "aal2" after a code) and its factors. */
export interface SessionFactors { level: string | null; factors: readonly { status?: string | null; factor_type?: string | null }[] }

/** Whether this session must give a code before the product opens: it has a confirmed factor and is not yet aal2. */
export function codeNeeded(s: SessionFactors): boolean {
  const confirmed = s.factors.some(f => f.status === 'verified' && (f.factor_type ?? 'totp') === 'totp');
  return confirmed && s.level !== 'aal2';
}

/**
 * The session's level, read from its access token (a JWT's `aal` claim). Read without checking the signature: it
 * decides only what the screens ask, and the server checks every token it is given. Null for anything unreadable.
 */
export function levelOf(accessToken: string | null | undefined): string | null {
  const part = accessToken?.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = JSON.parse(globalThis.atob(b64)) as { aal?: unknown };
    return typeof json.aal === 'string' ? json.aal : null;
  } catch {
    return null;
  }
}

/** The six digits a person typed (spaces and dashes allowed between them), or null when it is not six digits. */
export function cleanCode(typed: string): string | null {
  const digits = typed.replace(/[\s-]/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

/** Every line the two-step screens say. Proposed to the owner; one file to change. */
export const TWO_STEP = {
  title: 'Two-step sign-in',
  why: 'After your password, Avala OS asks for a 6-digit code from an authenticator app on your phone, so a password alone is not enough to sign in as you.',
  off: 'Off. You sign in with your password alone.',
  on: (when: string) => `On since ${when}.`,
  lostPhone: 'Before you set it up: if you lose your phone or delete the app, you cannot sign in until we remove two-step sign-in from your account, once we have checked it is you.',
  setUp: 'Set it up',
  scan: 'Scan this code with an authenticator app, such as Google Authenticator or Microsoft Authenticator. Or type the key below into the app.',
  keyLabel: 'Key to type into the app',
  keyOnce: 'The key is shown only now. Avala OS does not keep it in this page once you leave.',
  codeLabel: 'The 6-digit code the app shows',
  turnOn: 'Turn it on',
  cancel: 'Cancel',
  turnedOn: 'Two-step sign-in is on. Next time you sign in, Avala OS asks for a code from the app.',
  remove: 'Remove',
  removeAsk: 'To remove two-step sign-in, type a code the app shows now.',
  removeConfirm: 'Remove two-step sign-in',
  removed: 'Two-step sign-in is removed. You sign in with your password alone.',
  stepTitle: 'Enter the code from your authenticator app',
  stepWhy: 'Two-step sign-in is on for your account. Open the app on your phone and type the 6-digit code it shows for Avala OS.',
  stepConfirm: 'Continue',
  whichApp: 'Which app',
  otherAccount: 'Sign in as someone else',
  shape: 'Type the 6 digits the app shows.',
  wrong: 'That code is not right. Type the code the app shows now.',
  expired: 'That code has run out. Type the new code the app shows.',
  tooMany: 'Too many tries. Wait a few minutes, then try again.',
  notHere: 'Two-step sign-in needs the server; it is not available here.',
} as const;

/**
 * One plain line for what went wrong with a code, from Supabase's own error code (never its wording); null for any
 * other failure, which the screen says as usual (`troubleOf`).
 */
export function codeTrouble(e: unknown): string | null {
  const err = e as { code?: unknown; status?: unknown } | null;
  const code = typeof err?.code === 'string' ? err.code : '';
  const status = typeof err?.status === 'number' ? err.status : 0;
  if (code === 'mfa_verification_failed' || code === 'invalid_code') return TWO_STEP.wrong;
  if (code === 'mfa_challenge_expired') return TWO_STEP.expired;
  if (code === 'over_request_rate_limit' || code === 'mfa_verification_rejected' || status === 429) return TWO_STEP.tooMany;
  return null;
}
