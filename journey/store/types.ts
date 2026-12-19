import type { ReadSoFar } from '../../domain/extract/readSoFar.ts';
import type { HeldCounts } from '../../domain/ai/holdBack.ts';
import type { AssessmentSettings, SettingsRecord } from '../../domain/assess/settings.ts';
import type { DocumentSettings } from '../../domain/docs/branding.ts';
import type { KeepSetting } from '../../domain/ai/keepSwitch.ts';
import type { UseReport } from '../../domain/ai/useReport.ts';
import type { CompanySignInStatus, PeopleCompanySignIn, SignInKind } from '../../domain/site/companySignIn.ts';
// Everything the journey screens read and write goes through this interface. The Supabase store is
// the real one; the memory store backs browser tests and local runs without a backend.
import type { ProcessModel } from '../../domain/processModel/types.ts';
import type { JsonPatchOp } from '../../domain/processModel/jsonPatch.ts';
import type { IngestSegment } from '../../domain/ingest/segment.ts';
import type { StoredFormat } from '../../domain/workspace/sources.ts';
import type { Decisions } from '../../domain/assess/decisions.ts';
import type { SharedLook, StoredLook } from '../../domain/assistant/sharedLook.ts';
import type { SaveAnswer, SessionState, StoredSession } from '../../domain/discovery/session.ts';
import type { StoredRequirement } from '../../domain/requirements/register.ts';
import type { SectionEdit } from '../../domain/docs/edits.ts';
import type { SectionComment } from '../../domain/docs/review.ts';
import type { TestCaseEdit } from '../../domain/docs/testEdits.ts';
import type { Proposal } from '../../domain/workitems/register.ts';
import type { Project, validateNewItem, WorkItem, WorkItemEdit } from '../../domain/workitems/board.ts';
import type { BoardColumn } from '../../domain/workitems/columns.ts';
import type { ItemComment, ItemEvent } from '../../domain/workitems/collab.ts';
import type { Sprint, validateSprint } from '../../domain/workitems/sprints.ts';
import type { PlannedItem } from '../../domain/workitems/jiraImport.ts';
import type { Module } from '../../domain/workspace/modules.ts';
import type { Segment } from '../../domain/ai/gateway.ts';
import type { AuditEntry, Job, RoleDef } from '../../domain/people/roles.ts';
import type { ProviderId } from '../../domain/auth/providers.ts';
import type { AiProvider } from '../../domain/ai/providers.ts';
import type { Allowance, UsageRow } from '../../domain/ai/usage.ts';
import type { Application, ApplicationInput } from '../../domain/workspace/applications.ts';
import type { InquiryStatus, WalkthroughRequest } from '../../domain/site/inquiry.ts';
import type { Fingerprints, KeptDocuments, KeptInputs, KeptLook } from '../../domain/docs/keep.ts';
import type { VersionChanges, WorkspaceChange } from '../../domain/docs/versions.ts';
import type { ReadAt } from '../../domain/docs/readStamp.ts';

export interface Me {
  id: string; email: string;
  /**
   * Two-step sign-in (domain/site/twoStep.ts): true while this session has a confirmed authenticator app and has not
   * yet given its code. The app then shows the code step and nothing of the product.
   */
  codeNeeded?: boolean;
}
/** A confirmed authenticator app on the signed-in person's account. Never its key. */
export interface TwoStepFactor { id: string; createdAt: string; name: string | null }
/** What setting up an authenticator app shows once: the QR picture (a data URL) and the key to type. Kept in the page only. */
export interface TwoStepSetup { factorId: string; qrCode: string; secret: string }
/** A workspace's own AI provider. The key is never here: only its last four characters. */
export interface WorkspaceAi {
  provider: AiProvider; model: string; endpoint: string | null; keyHint: string;
  updatedAt: string; lastUsedAt: string | null; lastTestedAt: string | null; lastTestOk: boolean | null;
}
/** This month's AI use in a workspace: its usage rows (members may read them) and the platform allowance. */
export interface AiUsage {
  rows: UsageRow[];
  /** Null when the server could not say (it is the only place that knows the allowance). */
  allowance: (Allowance & { source: 'workspace' | 'platform' }) | null;
  /** True when there were more rows than were read. */
  partial: boolean;
  /**
   * For the platform owner only: the platform key's last refusal, while no call on it has worked since
   * (domain/ai/refused.ts), or for seven days after one has, with when it worked again (domain/ai/watch.ts).
   */
  keyTrouble?: { at: string; kind: 'refused' | 'no_credit'; workedAgainAt?: string | null } | null;
}
export interface Workspace {
  id: string; name: string; organizationName: string; role: 'admin' | 'editor' | 'viewer'; canApprove: boolean; job?: Job | null;
  organizationId?: string;
  /** The person made the organisation, so may add workspaces to it (one per client: people see only the workspaces they are in). */
  canAddWorkspace?: boolean;
  /** The parts of Avala OS its organisation uses (domain/workspace/modules.ts); missing means all of them. */
  modules?: Module[];
}
/** A person in a workspace, as others see them: a name, never an email address. */
export interface Member { userId: string; name: string; role: Workspace['role'] }
/** A person as an admin sees them in the People screen. `email` is set for admins only. */
export interface Person {
  userId: string; name: string; email: string | null; role: Workspace['role']; job: Job | null; canApprove: boolean; since: string;
  /** Where the organization has company sign-in (migration company_sign_in): how this person signs in. */
  signIn?: SignInKind;
  /** For an admin: a company account with the same address exists, so they can be moved to it. */
  movable?: boolean;
}
export interface Invite { email: string; role: Workspace['role']; job: Job | null; canApprove: boolean; at: string }
export type RoleChoice = Pick<RoleDef, 'access' | 'job' | 'canApprove'>;
export interface ProcessRow { id: string; workspaceId: string; name: string; description: string; updatedAt: string; analystId?: string | null; architectId?: string | null; approverId?: string | null }
/** The people named on a process. Each is a workspace member or null. */
export interface ProcessPeople { analystId: string | null; architectId: string | null; approverId: string | null }

export interface RevisionRow {
  id: string;
  revNo: number;
  state: 'working' | 'approved' | 'superseded';
  seq: number;
  modelHash: string | null;
  basedOn: string | null;
  createdAt: string;
  /** When it was last saved (an edit to a working draft); absent when the store does not say. */
  updatedAt?: string | null;
  approvedAt: string | null;
  /** Who approved it (a user id); null when not approved or not recorded. */
  approvedBy?: string | null;
}

/**
 * Where a process stands with its approved versions (package 14), as the database's version_states says.
 * Read before the inputs an approval is built from, and the count of changes it saw goes with the approval.
 */
export interface VersionStateRow {
  processId: string;
  latest: { id: string; number: number; approvedAt: string; approvedBy: string | null; approvedByName: string | null; keptAt: string | null } | null;
  approvedRevisionId: string | null;
  approvedRevNo: number | null;
  /** The approved revision of the record has a kept version (false: approved before copies were kept). */
  approvedHasVersion: boolean;
  /** A person changed something of this process after the latest version (the tag's "unapproved changes"). */
  processChanged: boolean;
  /** Changes made for the whole workspace since the latest version. */
  workspaceChanges: WorkspaceChange[];
  /** The count of change-record rows the page saw: an approval is refused when it moved meanwhile. */
  changesSeen: number;
}
/** One approved version in the list, without its documents. */
/** How many rows of the change record History reads. */
export const DRAFT_CHANGES_SHOWN = 200;
export type DraftChangeKind = 'section_edit' | 'choice' | 'rate' | 'costs' | 'map_shape' | 'requirement' | 'test_edit' | 'source' | 'assessment_settings' | 'layout' | 'look';
/** One row of the change record (`draft_changes`), as the database's triggers write it. */
export interface DraftChangeRow {
  id: number;
  /** Null: a change made for the whole workspace. */
  processId: string | null;
  kind: DraftChangeKind;
  change: 'added' | 'changed' | 'removed';
  /** 'follows': saved because something else changed (requirements re-derived). */
  origin: 'person' | 'follows';
  /** The first items by their names in the product; null where the kind has none. */
  items: (string | null)[];
  itemCount: number;
  actor: string | null;
  createdAt: string;
}
export interface VersionRow {
  id: string;
  number: number;
  revisionId: string;
  approvedAt: string;
  approvedBy: string | null;
  /** The approver's name as it read at approval; null when the profile had none. */
  approvedByName: string | null;
  reason: string | null;
  changes: VersionChanges;
  keptAt: string | null;
  keptByName: string | null;
}
/**
 * What the Documents page fetches of the latest version: its fingerprints, inputs index and the look's fingerprint.
 * Never its documents, and never the look itself (a logo and a Word template): getVersionLook reads that.
 */
export interface VersionPrints { fingerprints: Fingerprints; inputs: KeptInputs | null; lookFingerprint: string }
/** A version opened: its kept documents and the look they are downloaded with. */
export interface KeptVersion extends VersionRow { kept: KeptDocuments; look: KeptLook }
/** What "Keep it as it reads now" sends: an approval's input without a draft to approve. */
export type KeepVersionInput = Omit<ApproveVersionInput, 'revisionId' | 'expectedSeq'>;
export interface ApproveVersionInput {
  processId: string;
  /** The working draft to approve with it, or null to keep the approved record as its documents read now. */
  revisionId: string | null;
  expectedSeq: number | null;
  /** The latest version's number the page saw, 0 for none. */
  expectedVersion: number;
  expectedChanges: number;
  reason: string | null;
  documents: KeptDocuments;
  fingerprints: Fingerprints;
  look: KeptLook;
  changes: VersionChanges;
  inputs: KeptInputs;
}

export interface EditRow { revisionId: string; seq: number; origin: string; summary: string; createdAt: string; operations: number }

export interface Draft { revisionId: string; revNo: number; seq: number; model: ProcessModel; modelHash: string | null }

export interface SourceRow {
  id: string;
  key: string;
  title: string;
  fileName: string;
  format: StoredFormat;
  kind: string;
  inferred: boolean;
  segmentCount: number;
  warnings: string[];
  createdAt: string;
  archived: boolean;
}

export interface NewSource {
  key: string;
  title: string;
  fileName: string;
  format: StoredFormat;
  kind: string;
  segments: IngestSegment[];
  inferred: boolean;
  warnings: string[];
  byteSize: number;
}

export type ExtractionStatus = 'queued' | 'running' | 'merging' | 'reviewing' | 'assembling' | 'done' | 'failed';
export interface ExtractionRow {
  id: string; status: ExtractionStatus; error: string | null; createdAt: string; updatedAt: string; model: ProcessModel | null;
  /**
   * The tokens its own totals record (package B: the session's cap counts them). The sources a run read are not read
   * back: a signed-in person may not select `source_ids` (column grants); Discovery keeps its own in the session.
   */
  tokens?: number;
  /** A failed run: which sources it had read through and how far it had combined them (`domain/extract/readSoFar.ts`). */
  readSoFar?: ReadSoFar | null;
}

/** A failed request, with the HTTP-like status the server returned. */
export class StoreError extends Error {
  readonly status: number;
  /** The server function's own error code, when it gave one (for example BUDGET_EXCEEDED, RATE_LIMITED). */
  readonly code?: string;
  /** The reading under way that a refused start names (`READING_IN_PROGRESS`, domain/extract/startLimit.ts). */
  readonly runId?: string;
  constructor(status: number, message: string, code?: string, extra?: { runId?: string }) {
    super(message); this.status = status; if (code) this.code = code; if (extra?.runId) this.runId = extra.runId;
  }
}

/** Which stored assessment row a person's choices were read from, and when it was last written (domain/docs/readStamp.ts). */
export interface AssessmentStamp { revisionId: string; at: string }

export interface JourneyStore {
  readonly kind: 'supabase' | 'memory' | 'demo';
  currentUser(): Promise<Me | null>;
  onAuthChange(listener: (me: Me | null) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  /** The sign-in providers (Google, Microsoft) the server has turned on; none when it cannot tell. */
  signInProviders(): Promise<ProviderId[]>;
  /** Leaves for the provider's sign-in page; the provider sends the person back to /signin. */
  signInWithProvider(provider: ProviderId): Promise<void>;
  /**
   * Company sign-in (single sign-on with SAML; domain/site/companySignIn.ts): leaves for the company's sign-in page found
   * by the work email's domain, which sends the person back to /signin. Refused in words when nobody set it up for the
   * domain (NO_COMPANY_SIGN_IN).
   */
  signInWithCompany(email: string): Promise<void>;
  /** Whether the sign-in page offers company sign-in: SAML switched on in the project's authentication. */
  companySignInOffered(): Promise<boolean>;
  /**
   * How this session and account signed in, and the person's organizations with company sign-in; null where the
   * database has no company sign-in yet (the migration not applied) or it cannot be read.
   */
  companySignInStatus(): Promise<CompanySignInStatus | null>;
  /** After a sign-in through a company's provider: takes up the invitations this account may take; how many. */
  takeCompanyInvitations(): Promise<number>;
  /**
   * Admins only: moves a member who signs in with a password to their company account (the same address, through the
   * organization's provider), in each workspace of the organization the admin administers.
   */
  moveToCompanySignIn(workspaceId: string, userId: string): Promise<{ moved: number; left: number }>;
  signOut(): Promise<void>;
  /** Two-step sign-in: the signed-in person's confirmed authenticator apps. */
  listTwoStep(): Promise<TwoStepFactor[]>;
  /** Starts setting up an authenticator app: a new, unconfirmed factor with its QR picture and key, shown once. */
  startTwoStep(): Promise<TwoStepSetup>;
  /** Confirms a factor being set up with a code from the app; the session then counts as past the second step. */
  confirmTwoStep(factorId: string, code: string): Promise<void>;
  /** Drops a factor whose setup was not finished (Cancel). Nothing else. */
  cancelTwoStep(factorId: string): Promise<void>;
  /** Removes a confirmed factor; needs a current code from it, as Supabase does. */
  removeTwoStep(factorId: string, code: string): Promise<void>;
  /** At sign-in, when `Me.codeNeeded`: checks a code from one of the person's apps. */
  signInCode(factorId: string, code: string): Promise<void>;
  /** Emails a link to choose a new password, if an account uses the address (never says whether one does). */
  requestPasswordReset(email: string): Promise<void>;
  /** Sets a new password for the signed-in person (after following the emailed link). */
  setNewPassword(password: string): Promise<void>;

  listWorkspaces(): Promise<Workspace[]>;
  /** The people in a workspace, for assigning work. */
  listMembers(workspaceId: string): Promise<Member[]>;
  /** Everyone in a workspace with their role, and pending invitations (admins only). */
  listPeople(workspaceId: string): Promise<{ members: Person[]; invites: Invite[]; companySignIn?: PeopleCompanySignIn | null }>;
  /** Admins only. Someone with a confirmed account joins at once; otherwise the invitation waits for their sign-up or their confirmation. */
  invitePerson(workspaceId: string, email: string, role: RoleChoice): Promise<{ state: 'member' | 'invited' }>;
  /** Admins only. The last admin cannot be demoted. */
  changePerson(workspaceId: string, userId: string, role: RoleChoice): Promise<void>;
  /** Admins only. Their work items stay on the board, unassigned. */
  removePerson(workspaceId: string, userId: string): Promise<void>;
  cancelInvite(workspaceId: string, email: string): Promise<void>;
  /** The workspace's own AI provider, or null when it uses the platform's (members read). */
  getWorkspaceAi(workspaceId: string): Promise<WorkspaceAi | null>;
  /** Admins only. The key is sent once and kept encrypted on the server; omit it to keep the current key (same provider only). */
  saveWorkspaceAi(workspaceId: string, input: { provider: AiProvider; model: string; endpoint: string | null; apiKey?: string }): Promise<void>;
  /** Admins only. Deletes the key; the workspace goes back to the platform's AI and its monthly allowance. */
  clearWorkspaceAi(workspaceId: string): Promise<void>;
  /** A tiny real request with the workspace's provider (or the platform's), to prove the key works. */
  testWorkspaceAi(workspaceId: string): Promise<{ model: string; source: 'workspace' | 'platform' }>;
  /** The signed-in person's own name as others see it (profiles.display_name); null when it cannot be read. */
  getMyName(): Promise<string | null>;
  /**
   * Sets the signed-in person's own name (domain/people/name.ts: trimmed, 1 to 80 characters, never an email
   * address; the database holds the same rule) and returns it as saved. Refused with 422 NAME_INVALID in words.
   */
  setMyName(name: string): Promise<string>;
  /** Whether the signed-in person gets the weekday "Needs you" email; null when it cannot be read. */
  getNeedsEmail(): Promise<boolean | null>;
  setNeedsEmail(on: boolean): Promise<void>;
  /** This calendar month's AI use (UTC) and, from the server, the platform allowance. Members. */
  getAiUsage(workspaceId: string): Promise<AiUsage>;
  /**
   * Admins only: the workspace's AI use from `fromMonth` ('YYYY-MM-01', at most 24 months back) to now, summed by month,
   * person, task, key and model, and the readings of the sources by process (domain/ai/useReport.ts). Until the
   * migration ai_use_report is applied, this month only, read as getAiUsage reads it (`thisMonthOnly`).
   */
  getAiUseReport(workspaceId: string, fromMonth: string): Promise<UseReport>;
  /**
   * The allowance alone, without the month's usage rows (night of 10 to 11 December 2026, round 2): one call to the
   * server's existing `allowance` action, for the line before a reading. Null when the server could not say. Members.
   */
  getAiAllowance(workspaceId: string): Promise<AiUsage['allowance']>;
  /**
   * Whether the workspace keeps a person's own words away from the AI (domain/ai/keepFromAi.ts; #383), and who last
   * switched it and when (#417; the database records both). Readers ask for `on`: the readings then leave a person's
   * own sources out. Off where the database has no such setting yet. Members.
   */
  getKeepFromAi(workspaceId: string): Promise<KeepSetting>;
  /** Admins only. Emails the invitation for an open invite (server function journey-invite); throws when email is not set up. */
  sendInviteEmail(workspaceId: string, email: string): Promise<void>;
  /** Admins only. Membership changes and approvals, newest first. */
  auditLog(workspaceId: string): Promise<AuditEntry[]>;
  /** Whether the signed-in person may create an organization (only the platform owner, once one is listed). */
  canCreateOrganization(): Promise<boolean>;
  /** Whether Settings shows the walkthrough requests (the platform owner). The database itself refuses anyone else. */
  isPlatformOwner(): Promise<boolean>;
  /** The platform owner only: walkthrough requests from the homepage, newest first (package 11). */
  listWalkthroughRequests(): Promise<WalkthroughRequest[]>;
  /** The platform owner only. Setting a status counts as contact. */
  setWalkthroughRequestStatus(id: string, status: InquiryStatus): Promise<void>;
  /** The platform owner only: "Reply by email" was used, which counts as contact. */
  noteWalkthroughReply(id: string): Promise<void>;
  /** The platform owner only: removal on request. */
  deleteWalkthroughRequest(id: string): Promise<void>;
  createOrganization(organizationName: string, workspaceName: string): Promise<{ workspaceId: string }>;
  /** The organisation's creator adds a workspace and becomes its admin. Returns its id. */
  createWorkspace(organizationId: string, name: string): Promise<string>;
  /** The platform owner only: which parts the organisation uses (one of the four set-ups). Nothing is deleted. */
  setOrganizationModules(organizationId: string, modules: Module[]): Promise<Module[]>;

  /** The assessment settings of a workspace; the defaults when none are set. */
  getSettings(workspaceId: string): Promise<SettingsRecord>;
  /** Admins only. */
  saveSettings(workspaceId: string, settings: AssessmentSettings): Promise<void>;
  /** Admins only: switches keeping a person's words away from the AI on or off. Returns the setting as the database recorded it. */
  setKeepFromAi(workspaceId: string, on: boolean): Promise<KeepSetting>;
  /** How the workspace's documents look and are laid out; the defaults when none are set. */
  getDocumentSettings(workspaceId: string): Promise<DocumentSettings>;
  /** Admins only. */
  saveDocumentSettings(workspaceId: string, settings: DocumentSettings): Promise<void>;

  listProcesses(workspaceId: string): Promise<ProcessRow[]>;
  createProcess(workspaceId: string, name: string): Promise<ProcessRow>;
  getProcess(processId: string): Promise<ProcessRow | null>;
  /** Editors and admins. Everyone named must be a member of the workspace. */
  setProcessPeople(processId: string, people: ProcessPeople): Promise<void>;

  /** Revisions of a process, newest first. */
  listRevisions(processId: string): Promise<RevisionRow[]>;
  /** The model of one revision. */
  getModel(revisionId: string): Promise<ProcessModel | null>;
  startDraft(processId: string): Promise<Draft>;
  /** Saves one edit to the working draft. 409 when the draft moved on or was approved: reload and redo. */
  savePatch(revisionId: string, expectedSeq: number, patch: JsonPatchOp[], origin: 'user' | 'extraction' | 'diagram' | 'import', summary: string): Promise<{ seq: number }>;
  /** Package 14: where each process of a workspace (or one process) stands with its approved versions. */
  versionStates(workspaceId: string, processId?: string): Promise<VersionStateRow[]>;
  /** Approves and keeps the documents in one step: both happen or neither. Approvers only. 409 when someone saved or approved meanwhile. */
  approveVersion(input: ApproveVersionInput): Promise<{ versionId: string; number: number }>;
  /**
   * "Keep it as it reads now" (part J): keeps the approved revision that has no kept copy as its documents read
   * now, recording who approved it and when, and who kept it and when. Approvers only. 409 when it is already
   * kept, a version was kept meanwhile or someone saved meanwhile.
   */
  keepVersionAsReadsNow(input: KeepVersionInput): Promise<{ versionId: string; number: number }>;
  /** The approved versions of a process, newest first, without their documents. */
  listVersions(processId: string): Promise<VersionRow[]>;
  /**
   * The change record of a process (pull request 5): its rows and its workspace's workspace-wide rows, newest
   * first, at most `DRAFT_CHANGES_SHOWN`. Members read it. No values, only what changed, who and when.
   */
  listDraftChanges(processId: string): Promise<DraftChangeRow[]>;
  getVersionPrints(versionId: string): Promise<VersionPrints>;
  /** A version's look (logo, Word template), read only to approve again (what changed) and to open the version. */
  getVersionLook(versionId: string): Promise<KeptLook>;
  /** A version's kept documents, refused when kept in a format this release cannot read. */
  getVersion(versionId: string): Promise<KeptVersion>;
  history(processId: string): Promise<{ revisions: RevisionRow[]; edits: EditRow[] }>;
  /**
   * The model as it was just before edit `seq` of a revision, rebuilt from the record: the revision's starting point
   * and each earlier edit's patch, in order (`stateBefore`). Null when it cannot be rebuilt exactly. Put back from
   * History (night plan 3 of 13 December 2026, kept open for the owner).
   */
  modelBefore(revisionId: string, seq: number): Promise<ProcessModel | null>;

  /** Sources of a process, oldest first, without their content. Archived ones are included and marked. */
  listSources(processId: string): Promise<SourceRow[]>;
  getSourceSegments(sourceId: string): Promise<IngestSegment[]>;
  /**
   * The text of every source of a process, by source id, each as `getSourceSegments` gives it, in a few requests
   * (round 3 of 11 to 12 December 2026; the workspace download read one request per source).
   */
  listSourceSegments(processId: string): Promise<Record<string, IngestSegment[]>>;
  addSource(processId: string, source: NewSource): Promise<SourceRow>;
  archiveSource(sourceId: string): Promise<void>;

  /** Whether AI tasks (image reading, extraction) are available with this store. */
  readonly aiAvailable: boolean;
  /** Reads a flowchart image with the AI; returns the raw reading for readingToGraph. */
  readFlowchartImage(workspaceId: string, dataUrl: string): Promise<unknown>;
  /** The text of a recorded answer (a data URL of audio). */
  transcribe(workspaceId: string, audioDataUrl: string): Promise<string>;
  startExtraction(workspaceId: string, processId: string, sourceIds: string[]): Promise<{ runId: string }>;
  /** The latest extraction of a process, with its model once done. */
  latestExtraction(processId: string): Promise<ExtractionRow | null>;
  /** Asks the server to end a reading whose step was stopped from outside (it decides; see domain/extract/failure.ts). */
  lookAtExtraction(runId: string): Promise<void>;
  /** Runs a registered AI task on segments; quotes in the result are already checked against them. */
  /** `recorded`: the demo's recorded reply on the sample case, not a live answer (domain/assistant/recorded.ts). */
  runAiTask(workspaceId: string, task: string, segments: Segment[]): Promise<{ data: unknown; recorded?: boolean; /** Tokens the call used, as the server reports them. */ usage?: { input: number; output: number }; /** What the server held back before sending, counts by kind only (domain/ai/holdBack.ts). */ held?: HeldCounts }>;

  /** Overrides and the cost rate for a process's assessment (the latest saved). */
  /** What was looked up in the process's sources, shared by everyone (table process_source_looks); null when nothing is kept yet. */
  getSourceLook(processId: string): Promise<StoredLook | null>;
  /** Saves the shared look read at `version` (null: none yet). Returns the new version, or null when another page wrote first. */
  saveSourceLook(processId: string, workspaceId: string, next: SharedLook, version: number | null): Promise<number | null>;
  /**
   * Package B's discovery sessions (table discovery_sessions; rules in domain/discovery/session.ts). The process's
   * open session, or null. Every write names the version it read (review, 24 November 2026): a write from an older
   * copy is refused ('stale') and never overwrites; the page applies its step to the newer copy (commitSessionStep).
   */
  getDiscoverySession(processId: string): Promise<StoredSession | null>;
  /** Starts the process's session (editors and admins); null when another page started one first: read that one. */
  startDiscoverySession(processId: string, workspaceId: string, state: SessionState): Promise<StoredSession | null>;
  /** Saves a session's state read at `version`. 'full': past its size; 'finished': someone finished it. */
  saveDiscoverySession(sessionId: string, state: SessionState, version: number): Promise<SaveAnswer>;
  /** Finishes a session read at `version` (any editor may). */
  finishDiscoverySession(sessionId: string, version: number): Promise<SaveAnswer>;
  getAssessmentDecisions(processId: string): Promise<Decisions>;
  /** Saves the decisions with a snapshot of the result for the model revision it was computed on. */
  saveAssessment(processId: string, input: { revisionId: string; modelHash: string; rulesVersion: string; result: unknown; decisions: Decisions; /** A person's save: the row it read (`getAssessmentRead`), null when none; refused with `CHANGED_MEANWHILE` when another save came first. */ read?: AssessmentStamp | null }): Promise<AssessmentStamp | void>;
  /** The decisions as stored, with the stamp of the row they came from (a person's save names it); null stamp when none is stored. */
  getAssessmentRead?(processId: string): Promise<{ decisions: Decisions; stamp: AssessmentStamp | null }>;

  /** The process's requirements register (every requirement ever given an ID). */
  listRequirements(processId: string): Promise<StoredRequirement[]>;
  /**
   * What a board's cards show of requirements, for every process of a workspace, by process, each in the order
   * `listRequirements` gives (round 3 of 11 to 12 December 2026; a board read every process's whole register).
   */
  listRequirementCodes(workspaceId: string): Promise<Record<string, RequirementCode[]>>;
  /**
   * What My work, Processes and the Portfolio need of every process of a workspace, in one read, by process id (block 2
   * of 12 to 13 December 2026; #431's finding 1: six reads a process, and every model downloaded one at a time). Null
   * when the database does not have the read yet (migration `process_list_facts`): the lists then read each process as
   * before.
   */
  listProcessFacts(workspaceId: string): Promise<Map<string, ProcessListRead> | null>;
  /** Inserts or updates requirements by their ID; editors and admins only. Nothing is deleted. */
  saveRequirements(processId: string, rows: StoredRequirement[]): Promise<void>;

  /** People's edits to section narratives, for every document of the process. */
  listDocumentEdits(processId: string): Promise<SectionEdit[]>;
  /** Saves an edit (one per section); editors and admins only. */
  /** `readAt`: when the section's edit was last written as the person read it (null: none); refused with `CHANGED_MEANWHILE` when it moved on. Returns the new stamp. */
  /** `was`: the key the edit read is stored under, when that is not the one it is saved under now (domain/docs/editPlace.ts): the same row, renamed in the one write. */
  saveDocumentEdit(processId: string, edit: SectionEdit, readAt?: ReadAt, was?: string): Promise<string | void>;
  /** Removes an edit, so the section shows the generated text again ("take update"). `readAt` as for a save. */
  removeDocumentEdit(processId: string, docType: SectionEdit['docType'], sectionKey: string, readAt?: ReadAt): Promise<void>;

  /** Review comments on the process's document sections, oldest first. Every member reads and adds them. */
  listSectionComments(processId: string): Promise<SectionComment[]>;
  addSectionComment(processId: string, c: Pick<SectionComment, 'docType' | 'sectionKey' | 'sectionTitle' | 'body'>): Promise<SectionComment>;
  /** The author changes the text. */
  editSectionComment(id: string, body: string): Promise<SectionComment>;
  /** The author or an editor resolves a comment, or reopens it. */
  resolveSectionComment(id: string, resolved: boolean): Promise<SectionComment>;
  /** The author or an admin deletes it. */
  deleteSectionComment(id: string): Promise<void>;

  /** Testers' edits to the process's test pack. */
  listTestEdits(processId: string): Promise<TestCaseEdit[]>;
  /** Saves a tester's edit (one per case); editors and admins only. */
  saveTestEdit(processId: string, edit: TestCaseEdit): Promise<void>;
  /** Removes a tester's edit, so the case is the derived one again ("take update"), or an added case goes. */
  removeTestEdit(processId: string, caseCode: string): Promise<void>;

  /** The process's work proposals, every one ever derived (by derivation key). */
  listProposals(processId: string): Promise<Proposal[]>;
  /** Inserts or updates proposals by derivation key; editors and admins only. Nothing is deleted. */
  /** `readAt`, for a person's save: each named row's stamp as read (null: not stored); nothing is saved when one moved on (`CHANGED_MEANWHILE`). Returns the new stamps. */
  saveProposals(processId: string, rows: Proposal[], readAt?: Record<string, string | null>): Promise<Record<string, string> | void>;

  /**
   * Delivery board projects of the workspace, each with its own columns (`boardColumns`: null for the eight). Where the
   * database cannot keep a board's own columns yet (migration board_columns not applied), `boardColumns` is left out.
   */
  listProjects(workspaceId: string): Promise<Project[]>;
  createProject(workspaceId: string, name: string): Promise<Project>;
  /**
   * Sets a board's own columns (domain/workitems/columns.ts, as `checkColumns` checks them with the board's columns
   * before and its items' statuses): none removed, none retired while it holds work. Editors and admins. Returns them as saved.
   */
  saveBoardColumns(projectId: string, columns: BoardColumn[]): Promise<BoardColumn[]>;
  /** Puts the selected proposals on the board once: a repeat creates nothing. */
  confirmProposals(processId: string, projectId: string, keys: string[]): Promise<{ created: number; skipped: number }>;
  listWorkItems(projectId: string): Promise<WorkItem[]>;
  /**
   * A board's cards (block 3 of 12 to 13 December 2026): its items in `listWorkItems`'s order, each without its
   * description and acceptance criteria ('' and []), which only an item's panel shows. Read in pages.
   */
  listBoardCards(projectId: string): Promise<WorkItem[]>;
  /** One item whole, for its panel; null when it is gone or not visible. */
  getWorkItem(itemId: string): Promise<WorkItem | null>;
  /** A person's own items on the given boards, as `listWorkItems` gives them (round 3: My work read every item). */
  listOwnWorkItems(projectIds: string[], userId: string): Promise<WorkItem[]>;
  /**
   * Writes the fields `edit` names. With `readAt`, the item's stamp as the page read it (the database keeps one on every
   * item, `delivery_work_items_touch`), the write happens only while the stamp still matches: when someone changed the
   * item first it is refused as CHANGED_MEANWHILE (409), and GONE when it was deleted (two people at once, review of the
   * late evening of 12 December 2026). Without it, as before.
   */
  updateWorkItem(id: string, edit: WorkItemEdit, readAt?: string | null): Promise<WorkItem>;
  /** An item a person adds by hand (checked by validateNewItem); editors and admins. */
  createWorkItem(projectId: string, item: ReturnType<typeof validateNewItem>): Promise<WorkItem>;
  /** Deletes an item for good; the items directly under it stay, without a parent. Editors and admins. */
  deleteWorkItem(id: string): Promise<void>;
  /** Comments on an item, oldest first. Every member reads and adds them. */
  listComments(workItemId: string): Promise<ItemComment[]>;
  addComment(workItemId: string, body: string): Promise<ItemComment>;
  /** The author only. */
  editComment(id: string, body: string): Promise<ItemComment>;
  /** The author or an admin. */
  deleteComment(id: string): Promise<void>;
  /** What changed on an item and who changed it, written by the database (members read). */
  listItemHistory(workItemId: string): Promise<ItemEvent[]>;
  /**
   * Every board item's comments and history in a workspace, by item, each list as `listComments` and
   * `listItemHistory` give it, in a few requests (round 3; the workspace download read two requests per item).
   */
  listWorkspaceActivity(workspaceId: string): Promise<WorkspaceActivity>;
  /** A board's sprints (domain/workitems/sprints.ts). Members read; editors and admins change them. */
  /** The workspace's applications list, by name. Members read; editors and admins write. */
  listApplications(workspaceId: string): Promise<Application[]>;
  /** Adds an application, or changes one when `id` is given; validated first. */
  saveApplication(workspaceId: string, input: ApplicationInput, id?: string): Promise<Application>;
  deleteApplication(id: string): Promise<void>;
  listSprints(projectId: string): Promise<Sprint[]>;
  createSprint(projectId: string, s: ReturnType<typeof validateSprint>): Promise<Sprint>;
  /** Rename, set the goal or dates, or start it (one sprint runs at a time). */
  updateSprint(id: string, s: Partial<ReturnType<typeof validateSprint>> & { state?: 'active' }): Promise<Sprint>;
  /** Completes the running sprint; its unfinished work moves to the planned sprint given, or the backlog. Returns how many moved. */
  closeSprint(id: string, moveTo: string | null): Promise<number>;
  /** Its work goes back to the backlog. */
  deleteSprint(id: string): Promise<void>;
  /** Adds the items of an import (planJiraImport) in one go, all or nothing, after the board's items. Editors and admins. */
  importWorkItems(projectId: string, items: PlannedItem[]): Promise<number>;
}

/**
 * One process as the lists read it (`listProcessFacts`): what `listRevisions`, `getModel`, `listProposals`,
 * `getAssessmentDecisions`, `getSourceLook`, `listSectionComments`, `listSources` and `history` give, cut to what the
 * lists use.
 */
export interface ProcessListRead {
  revisions: RevisionRow[];
  /** The working draft's model, else the latest approved revision's; null with neither (My work and Processes). */
  model: ProcessModel | null;
  /** The latest revision's model, whatever its state (the Portfolio's); null with no revision. */
  latestModel: ProcessModel | null;
  /** The states of its work proposals, as `listProposals` gives them. */
  proposalStates: Proposal['state'][];
  decisions: Decisions;
  look: StoredLook | null;
  comments: SectionComment[];
  /** Its sources' keys and when each was added, in that order (the Portfolio's effort). */
  sources: { key: string; createdAt: string }[];
  /**
   * The model's history as the effort counts it (`effortOf`): the first start from a typical process, the first
   * reading, and the first edit by a person, each the earliest of its kind (`firstEdits`).
   */
  firstEdits: { origin: string; summary: string; createdAt: string }[];
}

/** A requirement as a board's card shows it (`listRequirementCodes`). */
export interface RequirementCode { code: string; statement: string; state: StoredRequirement['state'] }
/** Every board item's comments and history in a workspace, by item id (`listWorkspaceActivity`). */
export interface WorkspaceActivity { comments: Record<string, ItemComment[]>; history: Record<string, ItemEvent[]> }
