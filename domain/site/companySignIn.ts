// Company sign-in (single sign-on with SAML), the words and the small rules the screens share (pull request 2 of
// claude/plan-single-sign-on-13-dec.md; the database's rules are migration company_sign_in). Pure: the sign-in page,
// People, Settings → Your name, the line when a workspace is out of reach, and the stores all read these.
//
// A person starts on our sign-in page with their work email; Avala OS sends them to their company's sign-in page by
// the address's domain (Supabase's signInWithSSO), and their company sends them back. Password sign-in stays for
// organizations without company sign-in.

/** How an account signs in, as People marks it. "company" is through this organization's own provider. */
export type SignInKind = 'company' | 'password' | 'google' | 'microsoft' | 'other';

/** One organization of the person's with company sign-in, as company_sign_in_status() returns it. */
export interface CompanyOrganization {
  id: string;
  name: string;
  required: boolean;
  /** Whether the person is its owner. */
  owner: boolean;
  /** Whether this session came through its provider, so its workspaces can be reached. */
  reached: boolean;
  /** Its owner confirmed in writing that their company asks for a second factor (the plan's 5(a)). */
  secondStep: boolean;
  domains: string[];
}
export interface CompanySignInStatus {
  /** How this session signed in. */
  session: 'company' | 'other';
  /** Whether this account was made through a company's provider. */
  account: 'company' | 'other';
  organizations: CompanyOrganization[];
}
/** What People reads beside the members, where the organization has company sign-in. */
export interface PeopleCompanySignIn { required: boolean; domains: string[] }

export const COMPANY_WORDS = {
  button: 'Sign in with your company account',
  heading: 'Sign in with your company account',
  lead: 'Enter your work email. We send you to your company’s sign-in page, and it sends you back here.',
  field: 'Work email',
  continue: 'Continue',
  leaving: 'Opening your company’s sign-in…',
  otherWay: 'Sign in another way',
  /** The plan's choice (a): someone of the company with no invitation is refused, with this line. */
  noInvitation: 'Ask an admin of your workspace to invite you.',
  notInBrowser: 'Company sign-in needs the server; this is the in-browser store.',
} as const;

/**
 * Whether the sign-in page offers company sign-in: only where SAML is switched on in the project's authentication
 * (GET /auth/v1/settings, `saml_enabled`). Off, the page is as before.
 */
export const companySignInOn = (settings: unknown): boolean => (settings as { saml_enabled?: unknown } | null)?.saml_enabled === true;

/** The line when nobody has set up company sign-in for the address's domain. */
export const noCompanySignIn = (domain: string) =>
  `${domain} does not sign in to Avala OS with a company account. Sign in with your email, Google or Microsoft, or ask your admin.`;

export class CompanySignInError extends Error {}

/** The domain of a work email, lower case; refused in plain words when it is not an address. */
export function workDomain(email: string): string {
  const addr = email.trim().toLowerCase();
  const m = /^[^\s@]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+)$/.exec(addr);
  if (!m || addr.length > 254) throw new CompanySignInError('Enter your work email address, like name@company.com.');
  return m[1]!;
}

/** People's mark beside a member, where the organization has company sign-in. */
export function signInMark(kind: SignInKind): string {
  switch (kind) {
    case 'company': return 'Signs in with your company account';
    case 'password': return 'Signs in with a password';
    case 'google': return 'Signs in with Google';
    case 'microsoft': return 'Signs in with Microsoft';
    case 'other': return 'Signs in another way';
  }
}
/** Where company sign-in is required, a member who still signs in another way cannot reach the workspace. */
export const NOT_MOVED = 'Not moved yet';
export const notMoved = (kind: SignInKind | undefined, required: boolean) => required && kind !== undefined && kind !== 'company';

/** People's line above the list, where the organization has company sign-in. */
export function peopleLine(c: PeopleCompanySignIn, organization: string): string {
  const where = c.domains.length ? ` (${listWords(c.domains)})` : '';
  return c.required
    ? `${organization} signs in with its company account${where}. Only a sign-in through it reaches this workspace.`
    : `${organization} can sign in with its company account${where}. A password still works.`;
}

export const MOVE_BUTTON = 'Move to company sign-in';
export const moveLabel = (name: string) => `Move ${name} to company sign-in`;
/** The question before an admin moves someone. */
export const moveQuestion = (name: string) =>
  `Move ${name} to their company account? Their role, their name on processes and work items, and their comments move to it, in each workspace of this organization you are an admin of. They then sign in with their company account only.`;
export function moveDone(name: string, r: { moved: number; left: number }): string {
  const moved = r.moved === 1 ? '1 workspace' : `${r.moved} workspaces`;
  const left = r.left ? ` In ${r.left === 1 ? '1 other workspace' : `${r.left} other workspaces`}, an admin of each moves them.` : '';
  return `${name} now signs in with their company account, in ${moved}.${left}`;
}
/** When the person has not signed in with their company account yet, so there is nothing to move to. */
export const NO_COMPANY_ACCOUNT_YET = 'They have not signed in with their company account yet. Ask them to sign in once with “Sign in with your company account”, then move them.';

/** The organizations whose workspaces this session cannot reach: company sign-in required, not signed in through it. */
export const outOfReach = (s: CompanySignInStatus | null): CompanyOrganization[] =>
  (s?.organizations ?? []).filter(o => o.required && !o.reached);
/** The line above every page while some are out of reach. */
export function outOfReachLine(orgs: CompanyOrganization[]): string {
  const names = listWords(orgs.map(o => o.name));
  return `${names} ${orgs.length === 1 ? 'signs' : 'sign'} in with ${orgs.length === 1 ? 'its' : 'their'} company account, so ${orgs.length === 1 ? 'its workspaces are' : 'their workspaces are'} not shown. Sign out, then choose “${COMPANY_WORDS.button}”.`;
}

/** Settings → Your name: how the person signed in, and what their organizations' company sign-in means for them. */
export function youLines(s: CompanySignInStatus): string[] {
  const lines = [s.session === 'company' ? 'You signed in with your company account.' : 'You signed in with a password, or with Google or Microsoft.'];
  for (const o of s.organizations) {
    if (o.required && o.reached) {
      lines.push(o.secondStep
        ? `${o.name} requires its company account. Your password and an authenticator app are not needed for it: your company’s sign-in, with its second step, covers them.`
        : `${o.name} requires its company account. Your password is not needed for it: your company’s sign-in covers it.`);
    } else if (o.required) {
      lines.push(`${o.name} requires its company account. Sign out, then choose “${COMPANY_WORDS.button}” to reach its workspaces.`);
    } else {
      lines.push(`${o.name} can use its company account${o.domains.length ? ` (${listWords(o.domains)})` : ''}. Your password still works.`);
    }
  }
  return lines;
}

/** Reads company_sign_in_status() as the database returns it; null when it is not there or not readable. */
export function readStatus(raw: unknown): CompanySignInStatus | null {
  const r = raw as { session?: unknown; account?: unknown; organizations?: unknown } | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.organizations)) return null;
  const organizations = (r.organizations as Record<string, unknown>[]).filter(o => o && typeof o.id === 'string' && typeof o.name === 'string').map(o => ({
    id: o.id as string, name: o.name as string, required: o.required === true, owner: o.owner === true, reached: o.reached === true,
    secondStep: o.secondStep === true, domains: Array.isArray(o.domains) ? (o.domains as unknown[]).filter((d): d is string => typeof d === 'string') : [],
  }));
  return { session: r.session === 'company' ? 'company' : 'other', account: r.account === 'company' ? 'company' : 'other', organizations };
}
/** A member's sign-in kind as list_people returns it; undefined where the organization has no company sign-in. */
export function readKind(raw: unknown): SignInKind | undefined {
  return raw === 'company' || raw === 'password' || raw === 'google' || raw === 'microsoft' || raw === 'other' ? raw : undefined;
}

const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
