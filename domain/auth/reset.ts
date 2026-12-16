// What a person is told when they ask for a link to choose a new password (night of 15 to 16 December 2026).
// The page says "If an account uses this address, we have emailed it a link" whether or not the address has an
// account, so that the page never tells anyone which addresses do. Two failures are said all the same, because
// neither depends on the address: too many requests, and a request that never reached Supabase (no connection, or
// Supabase cannot be reached). Before this, the second was told a link had been emailed. Any answer Supabase gave
// is kept quiet: an error sending the email comes only for an address that has an account.
import { troubleKind } from '../site/trouble.ts';

export const RESET_TOO_MANY = 'Too many requests. Wait a few minutes and try again.';

/** The failure to say for a request for a reset link, or null to say the usual line. `status` 0 means nothing was answered. */
export function resetFailure(error: { message?: string; status?: number; name?: string } | null | undefined): { message: string; status: number } | null {
  if (!error) return null;
  if (error.status === 429) return { message: RESET_TOO_MANY, status: 429 };
  // Unreachable and never answered: Supabase's client gives such a failure the status 0 (a gateway's 502 to 504
  // carry their own status and may come after the email was tried, so they stay quiet).
  if (!error.status && troubleKind(error) === 'unreachable') return { message: 'Failed to fetch', status: 0 };
  return null;
}
