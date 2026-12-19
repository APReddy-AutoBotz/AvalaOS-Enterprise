// An invitation ends 14 days after it was sent (the owner's word, 17 December 2026). The database decides
// (migration invite_ends: app_private.invite_open); this holds the same number for the words on People, at sign-in
// and in the invitation's email. "Sent" is when it was saved, or when it was last sent again.

export const INVITE_DAYS = 14;

export const inviteEnd = (sentAt: string): Date => new Date(new Date(sentAt).getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000);

/** Over at the very moment of its end, as the database has it (sent > now() - 14 days). */
export const inviteEnded = (sentAt: string, now = Date.now()): boolean => inviteEnd(sentAt).getTime() <= now;

/** The admin's line beside a waiting invitation. `day` writes a date as the screen does. */
export function inviteLine(sentAt: string, day: (d: Date) => string, now = Date.now()): string {
  const end = day(inviteEnd(sentAt));
  return inviteEnded(sentAt, now)
    ? `Ended ${end}. They cannot sign up with it. Send it again to give them ${INVITE_DAYS} more days.`
    : `Ends ${end}`;
}

/** After "Send again". */
export const sentAgainWords = (email: string): string => `Invitation emailed again to ${email}. It ends in ${INVITE_DAYS} days.`;

/**
 * Added to the refusal of an address with no invitation. Said to everyone refused: the server answers an ended
 * invitation and no invitation alike, so nobody can learn who was invited.
 */
export const IF_YOURS_ENDED = `An invitation ends ${INVITE_DAYS} days after it was sent. If yours has ended, ask for it to be sent again.`;

/** In the invitation's email. */
export const EMAIL_ENDS = `This invitation ends in ${INVITE_DAYS} days. After that, ask a workspace admin to send it again.`;
