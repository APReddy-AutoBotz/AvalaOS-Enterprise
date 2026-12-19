// A limit on sending invitation emails (security read of 10 December 2026, finding S1, in the owner's project:
// claude/security-read-10-dec.md). Before it, an admin could press "Send the invitation" for the same address
// again and again, and Avala OS would email that person each time. The count is kept by the database
// (migration `invite_send_limit`, `public.invite_send_admit`), which locks the workspace so two presses at once
// cannot both pass. Until that migration is applied, journey-invite sends as before.

/** Working defaults: per invited address, per workspace. */
export const INVITE_SEND_LIMIT = {
  /** Emails to one address from one workspace in any 24 hours. */
  perAddressDay: 3,
  /** Invitation emails from one workspace in any hour. */
  perWorkspaceHour: 20,
} as const;

export type InviteRefusal = 'address' | 'workspace';

/** The admin's words when the database refuses a send. */
export function inviteLimitWords(reason: InviteRefusal): string {
  return reason === 'address'
    ? `This address has been sent the invitation ${INVITE_SEND_LIMIT.perAddressDay} times today. Ask the person to check their spam folder, or to sign in at avalaos.com with this address.`
    : `This workspace has sent ${INVITE_SEND_LIMIT.perWorkspaceHour} invitations in the last hour. Try again later.`;
}

/** What the database's answer means: sent may go on, or refused with a reason; anything else is unknown. */
export function readAdmit(body: unknown): { ok: true } | { ok: false; reason: InviteRefusal } | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { ok?: unknown; reason?: unknown };
  if (b.ok === true) return { ok: true };
  if (b.ok === false && (b.reason === 'address' || b.reason === 'workspace')) return { ok: false, reason: b.reason };
  return null;
}
