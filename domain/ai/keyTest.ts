// "Test this key" is for a workspace's admins (security read S5, claude/security-read-10-dec.md; first chat, round 2
// of 11 December 2026, block 3). Only an admin sets, changes or removes the key, so only an admin tests it: a test is
// a real request on the key, and a viewer or editor has nothing to do with the answer. The screen shows the button to
// admins only, and journey-ai refuses the test to anyone else before any provider is called.
/** Words for a person who is not an admin and asks the server to test the key. */
export const KEY_TEST_ADMINS_ONLY = 'Only an admin of this workspace can test its AI key.';

/**
 * What "Test this key" says when the provider refuses the key (HTTP 401 or 403). "Refused", the word Ask Avala and
 * the other screens use for the same thing (`keyTroubleWords` in refused.ts; review chat, 11 December 2026).
 * journey-ai returns it with the code PROVIDER_AUTH.
 */
export const KEY_TEST_REFUSED = 'The AI provider refused the key.';

/** What Settings → AI knows of the workspace's key: when it was last used and last tested, and how that went. */
export interface KeyState { lastUsedAt: string | null; lastTestedAt: string | null; lastTestOk: boolean | null }

/**
 * The line under the key in Settings → AI: "Last used 11 December 2026 at 13:54 (UTC+5:30). Tested … : it did not
 * work." Times in the product's form with their zone (`whenWithZone`), passed in so this file reads no clock.
 */
export function keyStateLine(k: KeyState, when: (iso: string) => string): string {
  const used = k.lastUsedAt ? `Last used ${when(k.lastUsedAt)}.` : 'Not used yet.';
  const tested = k.lastTestedAt ? `Tested ${when(k.lastTestedAt)}: ${k.lastTestOk ? 'it worked' : 'it did not work'}.` : 'Not tested yet.';
  return `${used} ${tested}`;
}

/** Whether a member with this role may test the workspace's AI key. An unknown role may not. */
export function mayTestKey(role: string | null | undefined): boolean {
  return role === 'admin';
}
