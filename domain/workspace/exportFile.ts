// A whole workspace's content in one download (first chat, overnight plan of 10 December 2026, block 2): what an
// admin downloads from Settings → Content, as one JSON file. Pure: the screen reads the store
// (journey/pages/workspaceContent.ts) and hands everything here; this builds the file and decides what never goes in.
//
// Never in the file: an AI key or any other secret (none is read); anything of another workspace (only this
// workspace's rows are read, and the file is checked for it in the test); walkthrough requests (not read); a
// member's or an invited person's email address, wherever it appears (the review of 11 December 2026: the product
// itself writes a person's address into some sources' titles). People go by name; see withoutAddresses, below.
import type { DocTree } from '../docs/tree.ts';
import { docShort } from '../docs/tree.ts';
import { toMarkdown } from '../docs/markdown.ts';
import type { WorkItem } from '../workitems/board.ts';
import type { BoardColumn } from '../workitems/columns.ts';

/** What the file says it is, so a reader can tell it apart and know which shape to expect. */
export const EXPORT_FORMAT = 'avala-os.workspace-content';
export const EXPORT_VERSION = 1;
/** What stands where a value was only an email address. */
export const EMAIL_LEFT_OUT = '[email address left out]';
/** Said of an approval made before Avala OS kept a copy of the documents with it. */
export const APPROVED_BEFORE_COPIES = 'Approved before copies were kept: its record is here, its documents were not kept.';
/** What stands for a person the workspace no longer knows by name. */
export const NAME_NOT_RECORDED = 'Not recorded';

/** The lines at the top of the file: what it holds and what it does not, in plain words. */
export const EXPORT_ABOUT: readonly string[] = [
  "This file holds one workspace's content in Avala OS, as an admin could read it at the time shown.",
  'Each process has its sources with their text, its record (the working draft and every approved version), its documents as Markdown, its requirements, its work proposals, its review comments and its history.',
  'Each board has its sprints and its work items, with their comments and their history.',
  'People are given by name and role.',
  "Email addresses: wherever a member's address appears, in any text, it is replaced by that member's name, and an invited person's address by \"" + EMAIL_LEFT_OUT + '". A value that is only an email address reads "' + EMAIL_LEFT_OUT + '". Any other address inside a text (a supplier\'s in a source, say) is kept as it was written, since it is the workspace\'s own content.',
  'Not in the file: AI keys or any other secret, the AI use records, walkthrough requests, and anything of another workspace.',
  'An approved version\'s documents are as they were kept at approval. "documents" are built as the Documents page shows them now, from the working draft (or the approved record when there is none), without the evidence pack.',
  'Anything that could not be read is listed under "problems", with where it was.',
];

export interface ExportProblem { where: string; what: string }

/** A document as the file holds it. */
export interface ExportDocument { type: string; name: string; title: string; markdown: string }

export interface ExportInput {
  exportedAt: string;
  exportedByName: string | null;
  workspace: { id: string; name: string; organizationName: string };
  /** Members, from the people the admin sees. Their email addresses are never written: each is replaced by the name. */
  people: { userId: string; name: string; role: string; job?: string | null; canApprove?: boolean; since?: string | null; email?: string | null }[];
  /** Pending invitations' email addresses, never written: each is replaced by EMAIL_LEFT_OUT. */
  invited?: string[];
  applications: unknown[];
  settings: { assessment: unknown; documents: unknown } | null;
  processes: ProcessInput[];
  boards: BoardInput[];
  problems: ExportProblem[];
}

export interface ProcessInput {
  id: string; name: string; description: string; updatedAt: string;
  people: { analystId?: string | null; architectId?: string | null; approverId?: string | null };
  sources: { key: string; title: string; fileName: string; kind: string; format: string; createdAt: string; archived: boolean;
    passages: { locator: unknown; kind: string; text: string }[] | null }[];
  revisions: { revNo: number; state: string; createdAt: string; updatedAt?: string | null; approvedAt: string | null; approvedBy?: string | null }[];
  workingDraft: { revNo: number; model: unknown } | null;
  /** Each approved version; `number` null for an approval made before copies were kept (its record, no documents). */
  versions: { number: number | null; revNo: number | null; approvedAt: string; approvedByName: string | null; approvedById?: string | null; reason: string | null;
    keptAt: string | null; keptByName: string | null; model: unknown | null; documents: DocTree[] | null }[];
  /** The working draft's documents as the Documents page builds them; null when they could not be built. */
  documents: DocTree[] | null;
  requirements: unknown[] | null;
  proposals: unknown[] | null;
  reviewComments: { docType: string; sectionKey: string; sectionTitle: string; authorId: string | null; body: string; createdAt: string; editedAt: string | null; resolvedAt: string | null; resolvedBy: string | null }[] | null;
  testEdits: { caseCode: string; fields: unknown; setAside: boolean; updatedBy?: string; updatedAt?: string }[] | null;
  choices: unknown | null;
  history: { summary: string; origin: string; createdAt: string; operations: number }[] | null;
}

export interface BoardInput {
  id: string; name: string; description: string;
  /** The board's own columns, when it has them: its items' statuses are their keys. Left out for the eight. */
  columns?: BoardColumn[] | null;
  sprints: unknown[] | null;
  items: WorkItem[] | null;
  comments: Record<string, { authorId: string | null; body: string; createdAt: string; editedAt: string | null }[] | null>;
  history: Record<string, { actorId: string | null; kind: string; field: string | null; oldValue: string | null; newValue: string | null; createdAt: string }[] | null>;
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/;
/** True when a value is only an email address (a sentence that mentions one is not). */
export const isEmailAddress = (s: string) => EMAIL.test(s.trim());

/** An email address anywhere inside a text. */
const ADDRESS_INSIDE = /[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}/;

/**
 * What stands for a member in the file: their name, unless the name is empty, is itself an email address or holds
 * one (a profile can carry the address as its name), when it is EMAIL_LEFT_OUT. So an address never comes back
 * into the file by way of a name, whether a member's address is being replaced or the name is written as it is.
 */
export function standInFor(name: string | null | undefined): string {
  const n = (name ?? '').trim();
  return !n || isEmailAddress(n) || ADDRESS_INSIDE.test(n) ? EMAIL_LEFT_OUT : n;
}

/** A member's name as the file writes it: "Not recorded" when empty, else standInFor. */
const nameInFile = (name: string | null | undefined) => ((name ?? '').trim() ? standInFor(name) : NAME_NOT_RECORDED);

/**
 * The addresses the reader knows, in lower case, each with what stands for it in the file: a member's name
 * (standInFor), and EMAIL_LEFT_OUT for a pending invitation.
 */
export function addressBook(people: ExportInput['people'], invited: readonly string[] = []): Map<string, string> {
  const book = new Map<string, string>();
  for (const address of invited) if (address.trim()) book.set(address.trim().toLowerCase(), EMAIL_LEFT_OUT);
  for (const p of people) if (p.email?.trim()) book.set(p.email.trim().toLowerCase(), standInFor(p.name));
  return book;
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every string in a value with the known addresses replaced wherever they appear, in any letter case, but never
 * inside a longer address; then a string that is still only an email address replaced by EMAIL_LEFT_OUT. Any other
 * address inside a text is kept as written: it is the workspace's own content. Keys are kept.
 */
export function withoutAddresses<T>(value: T, book: ReadonlyMap<string, string>): T {
  const keys = [...book.keys()].sort((a, b) => b.length - a.length);
  const known = keys.length ? new RegExp(`(?<![A-Za-z0-9._%+-])(?:${keys.map(escaped).join('|')})(?![A-Za-z0-9_-]|\\.[A-Za-z0-9])`, 'gi') : null;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const named = known ? v.replace(known, m => book.get(m.toLowerCase()) ?? EMAIL_LEFT_OUT) : v;
      return isEmailAddress(named) ? EMAIL_LEFT_OUT : named;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

/** withoutAddresses with no address known: only a value that is wholly an email address is replaced. */
export function withoutEmailAddresses<T>(value: T): T {
  return withoutAddresses(value, new Map());
}

/** A document as Markdown, with its plain name. */
export const exportDocument = (doc: DocTree): ExportDocument => ({ type: doc.type, name: docShort(doc.type), title: doc.title, markdown: toMarkdown(doc) });

/** The file, from what was read. Names replace people's ids; nothing here reads or adds anything. */
export function buildExportFile(input: ExportInput) {
  const names = new Map(input.people.map(p => [p.userId, nameInFile(p.name)]));
  const nameOf = (id: string | null | undefined) => (id ? names.get(id) ?? NAME_NOT_RECORDED : null);
  // A history row's old and new values may be a person's id (the owner of a work item): shown as the name.
  const valueOf = (v: string | null) => (v && names.has(v) ? names.get(v)! : v);
  const docs = (list: DocTree[] | null) => (list ? list.map(exportDocument) : null);

  const file = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: input.exportedAt,
    exportedBy: nameInFile(input.exportedByName),
    about: [...EXPORT_ABOUT],
    workspace: { ...input.workspace },
    people: input.people.map(p => ({ name: nameInFile(p.name), role: p.role, job: p.job ?? null, canApprove: p.canApprove ?? false, since: p.since ?? null })),
    applications: input.applications,
    settings: input.settings,
    processes: input.processes.map(p => ({
      id: p.id, name: p.name, description: p.description, updatedAt: p.updatedAt,
      people: { analyst: nameOf(p.people.analystId), architect: nameOf(p.people.architectId), approver: nameOf(p.people.approverId) },
      sources: p.sources.map(s => ({
        key: s.key, title: s.title, fileName: s.fileName, kind: s.kind, format: s.format, addedAt: s.createdAt, archived: s.archived,
        passageCount: s.passages?.length ?? null, passages: s.passages,
      })),
      record: {
        revisions: p.revisions.map(r => ({ revNo: r.revNo, state: r.state, createdAt: r.createdAt, savedAt: r.updatedAt ?? null, approvedAt: r.approvedAt, approvedBy: nameOf(r.approvedBy) })),
        workingDraft: p.workingDraft,
        approvedVersions: p.versions.map(v => ({
          number: v.number, revNo: v.revNo, approvedAt: v.approvedAt, approvedBy: v.approvedByName?.trim() ? nameInFile(v.approvedByName) : nameOf(v.approvedById) || NAME_NOT_RECORDED, reason: v.reason,
          keptAt: v.keptAt, keptBy: v.keptAt ? nameInFile(v.keptByName) : null,
          ...(v.number === null ? { note: APPROVED_BEFORE_COPIES } : {}),
          record: v.model, documents: docs(v.documents),
        })),
      },
      documents: docs(p.documents),
      requirements: p.requirements,
      proposals: p.proposals,
      reviewComments: p.reviewComments?.map(c => ({
        document: docShort(c.docType as DocTree['type']), sectionKey: c.sectionKey, section: c.sectionTitle, author: nameOf(c.authorId), body: c.body,
        createdAt: c.createdAt, editedAt: c.editedAt, resolvedAt: c.resolvedAt, resolvedBy: nameOf(c.resolvedBy),
      })) ?? null,
      testEdits: p.testEdits?.map(({ updatedBy, ...e }) => ({ ...e, updatedBy: nameOf(updatedBy) })) ?? null,
      choices: p.choices,
      history: p.history,
    })),
    boards: input.boards.map(b => ({
      id: b.id, name: b.name, description: b.description, ...(b.columns ? { columns: b.columns } : {}), sprints: b.sprints,
      items: b.items?.map(({ ownerId, ...item }) => ({
        ...item, owner: nameOf(ownerId),
        comments: b.comments[item.id]?.map(c => ({ author: nameOf(c.authorId), body: c.body, createdAt: c.createdAt, editedAt: c.editedAt })) ?? null,
        history: b.history[item.id]?.map(e => ({ by: nameOf(e.actorId), kind: e.kind, field: e.field, from: valueOf(e.oldValue), to: valueOf(e.newValue), at: e.createdAt })) ?? null,
      })) ?? null,
    })),
    problems: input.problems,
  };
  return withoutAddresses(file, addressBook(input.people, input.invited));
}
export type WorkspaceExport = ReturnType<typeof buildExportFile>;

/** The file's name: the workspace's name made safe, and the day. */
export function exportFileName(workspaceName: string, at: Date): string {
  const safe = workspaceName.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').toLowerCase().slice(0, 60) || 'workspace';
  return `avala-os-${safe}-content-${at.toISOString().slice(0, 10)}.json`;
}

/** One line for the screen once the file is ready: what it holds, counted. */
export function exportSummary(file: Pick<WorkspaceExport, 'processes' | 'boards' | 'people' | 'problems'>): string {
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const passages = file.processes.reduce((t, p) => t + p.sources.reduce((u, s) => u + (s.passageCount ?? 0), 0), 0);
  const versions = file.processes.reduce((t, p) => t + p.record.approvedVersions.filter(v => v.number !== null).length, 0);
  const items = file.boards.reduce((t, b) => t + (b.items?.length ?? 0), 0);
  const parts = [n(file.processes.length, 'process', 'processes'), n(passages, 'passage') + ' of sources', n(versions, 'approved version'), n(file.boards.length, 'board'), n(items, 'work item'), n(file.people.length, 'person', 'people')];
  const lead = `The file holds ${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}.`;
  return file.problems.length ? `${lead} ${n(file.problems.length, 'part')} could not be read; ${file.problems.length === 1 ? 'it is' : 'they are'} listed below and in the file.` : lead;
}

/** A failure in plain words for the problems list: what could not be read, never a provider's or server's text. */
export function problemLine(p: ExportProblem): string {
  return `${p.where}: ${p.what} could not be read.`;
}

/** The words of Settings → Content (journey/pages/WorkspaceContent.tsx). */
export const CONTENT_WORDS = {
  title: "Download this workspace's content",
  why: "One file with everything this workspace holds: each process with its sources' text, its record and every approved version, its documents, requirements, work proposals and review comments; each board with its items, comments and history; and the people by name and role.",
  leftOut: "Left out: members' and invited people's email addresses (members are named instead), AI keys and any other secret, walkthrough requests, and anything of another workspace.",
  format: 'The file is JSON, which other tools can read. Each document is in it as Markdown.',
  button: 'Download the content',
  again: 'Download it again',
  ready: 'The file is downloaded.',
  failed: 'The file could not be made.',
  adminsOnly: "Only an admin of this workspace can download its content.",
} as const;
