// The six roles people hold in a workspace, and how each maps onto what the database enforces.
// The database knows three access levels (admin, editor, viewer) and a can-approve flag; a job
// title says what an editor does. Everything a role may do is derived here, once.

export type AccessLevel = 'admin' | 'editor' | 'viewer';
export type Job = 'business_analyst' | 'solution_architect' | 'developer' | 'approver';
export type RoleKey = 'admin' | Job | 'viewer';

export interface RoleDef {
  key: RoleKey;
  label: string;
  summary: string;
  access: AccessLevel;
  canApprove: boolean;
  job: Job | null;
}

export const ROLES: readonly RoleDef[] = [
  { key: 'admin', label: 'Admin', summary: 'Manages people and settings, and can do everything else.', access: 'admin', canApprove: true, job: null },
  { key: 'business_analyst', label: 'Business analyst', summary: 'Adds sources, assesses processes and writes the documents.', access: 'editor', canApprove: false, job: 'business_analyst' },
  { key: 'solution_architect', label: 'Solution architect', summary: 'Reviews approaches and designs, and confirms work to the board.', access: 'editor', canApprove: false, job: 'solution_architect' },
  { key: 'developer', label: 'Developer', summary: 'Works the items assigned on the delivery board.', access: 'editor', canApprove: false, job: 'developer' },
  { key: 'approver', label: 'Approver', summary: 'Reviews and approves process versions. Cannot change them.', access: 'viewer', canApprove: true, job: 'approver' },
  { key: 'viewer', label: 'Viewer', summary: 'Reads everything. Changes nothing.', access: 'viewer', canApprove: false, job: null },
];

export interface MemberFacts { access: AccessLevel; canApprove: boolean; job: Job | null }

export function roleOf(m: MemberFacts): RoleDef {
  if (m.access === 'admin') return ROLES[0]!;
  const exact = ROLES.find(r => r.access === m.access && r.job === m.job && r.canApprove === m.canApprove);
  if (exact) return exact;
  // An editor with no job, or an approval flag set by hand, keeps its access and is named by it.
  if (m.access === 'viewer') return m.canApprove ? ROLES.find(r => r.key === 'approver')! : ROLES.find(r => r.key === 'viewer')!;
  return (m.job ? ROLES.find(r => r.job === m.job) : undefined) ?? ROLES.find(r => r.key === 'business_analyst')!;
}

export type Action = 'manage_people' | 'change_settings' | 'edit_process' | 'confirm_work' | 'work_items' | 'approve' | 'read';

export function can(m: MemberFacts, action: Action): boolean {
  switch (action) {
    case 'read': return true;
    case 'manage_people': case 'change_settings': return m.access === 'admin';
    case 'edit_process': case 'confirm_work': case 'work_items': return m.access !== 'viewer';
    case 'approve': return m.canApprove;
  }
}

export class PeopleError extends Error {}

export function validateEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new PeopleError('Enter a work email address, like name@company.com.');
  return email;
}

/** Whether a change would leave the workspace without an admin. */
export function leavesNoAdmin(members: { userId: string; access: AccessLevel }[], userId: string, nextAccess: AccessLevel | null): boolean {
  const others = members.filter(m => m.userId !== userId && m.access === 'admin').length;
  return others === 0 && nextAccess !== 'admin';
}

/**
 * Every kind of line the audit trail holds: the database's own (`workspace_audit.kind`, its check constraint) and
 * `approved`, which `workspace_audit_log` reads from approved revisions. domain/people/audit.test.ts compares this
 * list with the migrations and walks every Settings screen's change to the kind it writes.
 */
export const AUDIT_KINDS = [
  'invited', 'joined', 'role_changed', 'removed', 'invite_cancelled', 'approved',
  'application_added', 'application_changed', 'application_removed',
  'assessment_changed', 'keep_from_ai_on', 'keep_from_ai_off', 'documents_changed',
  'ai_set', 'ai_cleared', 'parts_changed',
  'company_sign_in_added', 'company_sign_in_required', 'company_sign_in_optional', 'company_sign_in_removed',
  'company_second_step_confirmed', 'company_second_step_withdrawn', 'moved_to_company_sign_in',
  // Two-step sign-in required (migration 20261219020000_two_step_required, #437's words).
  'two_step_required', 'two_step_not_required', 'two_step_removed',
] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];
/**
 * The kinds the Avala OS team writes, by the runbook (migration company_sign_in): no person of the workspace made the
 * change, so the database records no one and the line names Avala OS, never "Someone".
 */
export const TEAM_AUDIT_KINDS: ReadonlySet<AuditKind> = new Set([
  'company_sign_in_added', 'company_sign_in_required', 'company_sign_in_optional', 'company_sign_in_removed',
  'company_second_step_confirmed', 'company_second_step_withdrawn',
]);
export interface AuditEntry { id: string; at: string; kind: AuditKind; actor: string; subject: string; detail: string }

export function describeAudit(e: Pick<AuditEntry, 'kind' | 'actor' | 'subject' | 'detail'>): string {
  switch (e.kind) {
    case 'invited': return `${e.actor} invited ${e.subject} as ${e.detail}`;
    case 'joined': return `${e.subject} joined as ${e.detail}`;
    case 'role_changed': return `${e.actor} changed ${e.subject} to ${e.detail}`;
    case 'removed': return `${e.actor} removed ${e.subject}`;
    case 'approved': return `${e.actor} approved ${e.subject}${e.detail ? ` (${e.detail})` : ''}`;
    // The database has recorded this kind since the people and roles migration; the trail showed nothing for it.
    case 'invite_cancelled': return `${e.actor} cancelled the invitation to ${e.subject}`;
    // Settings (migration audit_complete): the change, never a setting's content, a key or its hint.
    case 'application_added': return `${e.actor} added the application ${e.subject}`;
    case 'application_changed': return e.detail ? `${e.actor} changed the application ${e.detail}, now called ${e.subject}` : `${e.actor} changed the application ${e.subject}`;
    case 'application_removed': return `${e.actor} removed the application ${e.subject}`;
    case 'assessment_changed': return `${e.actor} changed the assessment settings`;
    case 'keep_from_ai_on': return `${e.actor} switched on keeping what people type, say or note away from the AI`;
    case 'keep_from_ai_off': return `${e.actor} switched off keeping what people type, say or note away from the AI`;
    case 'documents_changed': return `${e.actor} changed how documents look`;
    case 'ai_set': return `${e.actor} set the AI provider to ${e.subject}${e.detail ? `, ${e.detail}` : ''}`;
    case 'ai_cleared': return `${e.actor} removed the AI provider and its key`;
    case 'parts_changed': return `${e.actor} set the parts of Avala OS for ${e.subject} to ${e.detail}`;
    // Company sign-in (migration company_sign_in): the team's steps, and an admin moving a person to it.
    case 'company_sign_in_added': return `Avala OS set up sign-in with the company account for ${e.subject}${e.detail ? ` (${e.detail})` : ''}`;
    case 'company_sign_in_required': return `Avala OS made sign-in with the company account required for ${e.subject}`;
    case 'company_sign_in_optional': return `Avala OS made sign-in with the company account optional for ${e.subject}`;
    case 'company_sign_in_removed': return `Avala OS removed sign-in with the company account for ${e.subject}`;
    case 'company_second_step_confirmed': return `Avala OS recorded that the company sign-in of ${e.subject} asks for a second factor, so it counts as two-step sign-in`;
    case 'company_second_step_withdrawn': return `Avala OS recorded that the company sign-in of ${e.subject} no longer counts as two-step sign-in`;
    case 'moved_to_company_sign_in': return `${e.actor} moved ${e.subject} from a password to their company account`;
    case 'two_step_required': return `${e.actor} required two-step sign-in for everyone in ${e.subject}`;
    case 'two_step_not_required': return `${e.actor} stopped requiring two-step sign-in in ${e.subject}`;
    case 'two_step_removed': return `${e.actor} removed the two-step sign-in of ${e.subject}${e.detail ? ` (${e.detail})` : ''}`;
  }
  // A kind this page does not know yet (a database ahead of the screens): still a line, never an empty one.
  return `${e.actor} made a change in Settings`;
}
