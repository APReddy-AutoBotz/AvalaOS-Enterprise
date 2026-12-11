// "Test this key" is for a workspace's admins (security read S5, claude/security-read-10-dec.md; first chat, round 2
// of 11 December 2026, block 3). Only an admin sets, changes or removes the key, so only an admin tests it: a test is
// a real request on the key, and a viewer or editor has nothing to do with the answer. The screen shows the button to
// admins only, and journey-ai refuses the test to anyone else before any provider is called.
/** Words for a person who is not an admin and asks the server to test the key. */
export const KEY_TEST_ADMINS_ONLY = 'Only an admin of this workspace can test its AI key.';

/** Whether a member with this role may test the workspace's AI key. An unknown role may not. */
export function mayTestKey(role: string | null | undefined): boolean {
  return role === 'admin';
}
