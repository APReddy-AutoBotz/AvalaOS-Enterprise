// The password rule, as set in Supabase on 19 December 2026 (Authentication → Email: at least 8 characters, with
// letters and digits). The screens say the same rule, so a person is told it before Supabase refuses a password.
// Sign-in keeps no rule of its own: a password chosen before the rule still signs in.

export const PASSWORD_MIN = 8;
export const PASSWORD_HINT = 'At least 8 characters, with both letters and digits.';
export const PASSWORD_REFUSED = 'That password is too weak. Use at least 8 characters, with both letters and digits.';

/** Plain words when Supabase refuses a new password as weak (its code `weak_password`), else null. */
export function weakPasswordWords(error: { code?: string; name?: string } | null | undefined): string | null {
  if (!error) return null;
  return error.code === 'weak_password' || error.name === 'AuthWeakPasswordError' ? PASSWORD_REFUSED : null;
}
