// When the provider refuses the key, or the account behind it is out of credit or quota (the owner's plan of
// 6 December 2026, claude/ai-key-refused-plan-6-dec.md, approved with three changes). Decided from the HTTP status
// and the provider's own error type or code, never from its wording, which changes. The provider's text never
// reaches a screen: it goes to the function's log only.
//
// The codes, from the providers' own pages (read 6 December 2026):
// - Anthropic: 401 authentication_error (the key is malformed, revoked or expired); 402 billing_error;
//   403 permission_error is a key that may not use a model or resource, so it is not counted.
// - OpenAI: 401 invalid_api_key; 429 with insufficient_quota, credit_balance_exhausted or
//   organization_usage_limit_exceeded (a rate limit is rate_limit_exceeded, and is not counted).
// - Amazon Bedrock answers 403 for a bad or expired credential: UnrecognizedClientException,
//   ExpiredTokenException, InvalidSignatureException (AWS's common error codes).

/** A refused key, or an account out of credit or quota. */
export type KeyTrouble = 'refused' | 'no_credit';

/** The error code a function answers with, and keeps in ai_usage.error_code. */
export const KEY_CODE: Record<KeyTrouble, string> = { refused: 'KEY_REFUSED', no_credit: 'KEY_NO_CREDIT' };
export const KEY_CODES = Object.values(KEY_CODE);

/** On a 403, only these say the key itself is at fault (a 403 is also a model or region the key may not use). */
const KEY_ERROR_CODES = new Set(['invalid_api_key', 'authentication_error', 'UnrecognizedClientException', 'ExpiredTokenException', 'InvalidSignatureException']);
/** Out of credit or quota, whatever the status (OpenAI answers 429; Anthropic 402). */
const CREDIT_CODES = new Set(['insufficient_quota', 'credit_balance_exhausted', 'organization_usage_limit_exceeded', 'billing_error']);

/** The provider's error type and code, where each provider puts them. */
export function errorCodesOf(body: unknown): string[] {
  const b = (body ?? {}) as Record<string, any>;
  const e = (b.error && typeof b.error === 'object') ? b.error : {};
  const out = [e.code, e.type, b.code, b.__type, b.type === 'error' ? undefined : b.type]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    // AWS may send "com.amazon.coral.service#UnrecognizedClientException".
    .map(v => v.includes('#') ? v.slice(v.lastIndexOf('#') + 1) : v);
  return [...new Set(out)];
}

/** Whether a provider's answer is a refused key or an account out of credit; null for any other answer. */
export function keyTroubleOf(status: number, body: unknown): KeyTrouble | null {
  if (status >= 200 && status < 300) return null;
  const codes = errorCodesOf(body);
  if (codes.some(c => CREDIT_CODES.has(c)) || status === 402) return 'no_credit';
  if (status === 401) return 'refused';
  if (status === 403 && codes.some(c => KEY_ERROR_CODES.has(c))) return 'refused';
  return null;
}

/** What a person sees. On the platform key: AI is unavailable for now and they need do nothing (the owner's words). */
export const PLATFORM_UNAVAILABLE = 'AI is unavailable for now. There is nothing you need to do; we are fixing it. Your work is saved, and you can carry on without AI.';
/** Any other provider error: a fixed line, never the provider's text. */
export const PROVIDER_ERROR_PLAIN = 'The AI provider answered with an error. Try again in a few minutes.';

/** The words for a key trouble, by whose key it is and whether the person is an admin of the workspace. */
export function keyTroubleWords(trouble: KeyTrouble, source: 'platform' | 'workspace', isAdmin: boolean): string {
  if (source === 'platform') return PLATFORM_UNAVAILABLE;
  const what = trouble === 'refused'
    ? 'Your organization\'s AI key was refused by the provider.'
    : 'Your organization\'s AI account is out of credit with the provider.';
  return `${what} ${isAdmin ? 'An admin can check it in Settings → AI.' : 'Ask an admin to check it in Settings → AI.'}`;
}

/**
 * The owner is emailed on the first platform-key trouble of each calendar day in UTC (owner, 6 December 2026): a
 * look back over the last 24 hours would find the day before's row and, while an outage lasts, never send again.
 */
export function alertDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
/** Whether to email: no earlier platform-key trouble since 00:00 UTC today (the times are those already logged). */
export function alertDue(now: Date, earlierTroubleAt: string[]): boolean {
  const start = alertDayStart(now).getTime();
  return !earlierTroubleAt.some(at => Date.parse(at) >= start);
}

/** The owner's email. It names no key, no customer content and no provider text beyond the status. */
export function ownerAlert(input: { trouble: KeyTrouble; at: Date; fn: string; provider: string; status: number }): { subject: string; text: string } {
  const what = input.trouble === 'refused' ? 'refused' : 'out of credit or quota';
  return {
    subject: `Avala OS: the platform AI key was ${input.trouble === 'refused' ? 'refused' : 'refused for credit or quota'}`,
    text: [
      `The platform AI key was ${what} at ${input.at.toISOString()}.`,
      `Function: ${input.fn}. Provider: ${input.provider}. HTTP status: ${input.status}.`,
      'People see "AI is unavailable for now" until it works again.',
      input.trouble === 'refused'
        ? 'Renew or replace the key in the server\'s secrets; then test it with Settings → AI → Test this key.'
        : 'Add credit or raise the limit with the provider; then test it with Settings → AI → Test this key.',
      'While it lasts, this email is sent once a day, at the first refusal after 00:00 UTC.',
    ].join('\n'),
  };
}

/** The platform owner's line in Settings → AI, with the time already in words. */
export function platformTroubleLine(kind: KeyTrouble, when: string): string {
  return kind === 'refused'
    ? `The platform AI key was last refused on ${when}. People see "AI is unavailable for now" until a call on it works again.`
    : `The platform AI key was last refused for credit or quota on ${when}. People see "AI is unavailable for now" until a call on it works again.`;
}

/** For the platform owner's line in Settings → AI: shown while the last trouble is later than the last success. */
export function troubleStillOpen(lastTroubleAt: string | null, lastOkAt: string | null): boolean {
  if (!lastTroubleAt) return false;
  return !lastOkAt || Date.parse(lastTroubleAt) > Date.parse(lastOkAt);
}
