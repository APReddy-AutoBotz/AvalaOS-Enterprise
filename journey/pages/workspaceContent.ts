// Reads one workspace's content through the store, with the admin's own rights, for the download in Settings →
// Content (domain/workspace/exportFile.ts builds the file). One process and one board at a time, so the screen can
// say how far it has got. In few requests (round 3 of 11 to 12 December 2026): a process's sources' text in a few
// pages (`listSourceSegments`) and every board item's comments and history in two reads for the workspace
// (`listWorkspaceActivity`), where it read one request per source and two per item; when one of those fails, the
// reader goes back to one at a time, so a failure is still listed against its own source or item. A read that fails is recorded with where it was, in plain
// words, and the rest is still read: the file then lists it under "problems".
//
// Read: the people (names and roles), applications, settings, each process (its sources' text, its revisions, its
// working draft, its approved versions with their kept documents, the working draft's documents, requirements,
// proposals, review comments, testers' edits, people's choices, history) and each board (sprints, items, each
// item's comments and history). Not read: AI keys or settings, AI use, walkthrough requests, invites, other
// workspaces.
import type { JourneyStore, Workspace, WorkspaceActivity } from '../store/types.ts';
import { buildExportFile, type BoardInput, type ExportProblem, type ProcessInput, type WorkspaceExport } from '../../domain/workspace/exportFile.ts';
import { keepInputFrom } from '../../domain/docs/approving.ts';
import { buildKeptDocuments } from '../../domain/docs/keep.ts';
import type { DocTree } from '../../domain/docs/tree.ts';
import { loadRecord } from '../process/keepVersion.ts';
import type { BoardColumn } from '../../domain/workitems/columns.ts';

export interface ReadProgress { done: number; total: number; line: string }

/** Where the reading has got, in words for the screen. */
const dayOf = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const stepLine = (what: string, i?: number, n?: number) => (n ? `Reading ${what} (${i} of ${n})…` : `Reading ${what}…`);

export async function readWorkspaceContent(store: JourneyStore, workspace: Workspace, onProgress: (p: ReadProgress) => void = () => {}, now: () => Date = () => new Date()): Promise<WorkspaceExport> {
  const problems: ExportProblem[] = [];
  /** A read that may fail: its failure is recorded with where and what, and the file holds null there. */
  async function attempt<T>(where: string, what: string, read: () => Promise<T>): Promise<T | null> {
    try { return await read(); } catch { problems.push({ where, what }); return null; }
  }
  const wsWhere = `The workspace ${workspace.name}`;
  let done = 0; let total = 4;
  const tick = (line: string) => { onProgress({ done, total, line }); };

  tick(stepLine('who works here'));
  const me = await attempt(wsWhere, 'who is downloading', () => store.currentUser());
  const listed = await attempt(wsWhere, 'the people', () => store.listPeople(workspace.id));
  const people = listed?.members ?? [];
  done++;
  tick(stepLine('the applications and settings'));
  const applications = (await attempt(wsWhere, 'the applications', () => store.listApplications(workspace.id))) ?? [];
  const [assessment, documents] = await Promise.all([
    attempt(wsWhere, 'the assessment settings', () => store.getSettings(workspace.id)),
    attempt(wsWhere, 'how documents look', () => store.getDocumentSettings(workspace.id)),
  ]);
  done++;
  const processRows = (await attempt(wsWhere, 'the list of processes', () => store.listProcesses(workspace.id))) ?? [];
  const projects = (await attempt(wsWhere, 'the list of boards', () => store.listProjects(workspace.id))) ?? [];
  total = 2 + processRows.length + projects.length;

  const processes: ProcessInput[] = [];
  for (const [i, row] of processRows.entries()) {
    tick(stepLine(`the process ${row.name}`, i + 1, processRows.length));
    processes.push(await readProcess(store, workspace, row, attempt));
    done++;
  }
  const boards: BoardInput[] = [];
  const activity = projects.length ? await store.listWorkspaceActivity(workspace.id).catch(() => null) : null;
  for (const [i, project] of projects.entries()) {
    tick(stepLine(`the board ${project.name}`, i + 1, projects.length));
    boards.push(await readBoard(store, project, attempt, activity));
    done++;
  }
  tick('Putting the file together…');
  const myName = me ? people.find(p => p.userId === me.id)?.name ?? null : null;
  return buildExportFile({
    exportedAt: now().toISOString(), exportedByName: myName,
    workspace: { id: workspace.id, name: workspace.name, organizationName: workspace.organizationName },
    // Email addresses are dropped here: buildExportFile never receives them.
    // Their addresses go in only to be replaced by their names wherever they appear (exportFile.ts, withoutAddresses).
    people: people.map(p => ({ userId: p.userId, name: p.name, role: p.role, job: p.job, canApprove: p.canApprove, since: p.since, email: p.email })),
    invited: (listed?.invites ?? []).map(i => i.email),
    applications,
    settings: assessment || documents ? { assessment: assessment?.settings ?? null, documents: documents ?? null } : null,
    processes, boards, problems,
  });
}

type Attempt = <T>(where: string, what: string, read: () => Promise<T>) => Promise<T | null>;

async function readProcess(store: JourneyStore, workspace: Workspace, row: { id: string; name: string; description: string; updatedAt: string; analystId?: string | null; architectId?: string | null; approverId?: string | null }, attempt: Attempt): Promise<ProcessInput> {
  const where = `The process ${row.name}`;
  const [sourceRows, revisions, versionRows, requirements, proposals, reviewComments, testEdits, choices, history] = await Promise.all([
    attempt(where, 'the list of sources', () => store.listSources(row.id)),
    attempt(where, 'the revisions of the record', () => store.listRevisions(row.id)),
    attempt(where, 'the approved versions', () => store.listVersions(row.id)),
    attempt(where, 'the requirements', () => store.listRequirements(row.id)),
    attempt(where, 'the work proposals', () => store.listProposals(row.id)),
    attempt(where, 'the review comments', () => store.listSectionComments(row.id)),
    attempt(where, "testers' edits", () => store.listTestEdits(row.id)),
    attempt(where, "people's choices of approach", () => store.getAssessmentDecisions(row.id)),
    attempt(where, 'the history', () => store.history(row.id)),
  ]);
  // Every source's text in a few pages; one source at a time when that read fails.
  const sources: ProcessInput['sources'] = [];
  const texts = sourceRows?.length ? await store.listSourceSegments(row.id).catch(() => null) : null;
  for (const s of sourceRows ?? []) {
    const segments = texts && s.id in texts ? texts[s.id]! : await attempt(where, `the text of the source ${s.title}`, () => store.getSourceSegments(s.id));
    sources.push({ key: s.key, title: s.title, fileName: s.fileName, kind: s.kind, format: s.format, createdAt: s.createdAt, archived: s.archived,
      passages: segments ? segments.map(g => ({ locator: g.locator, kind: g.kind, text: g.text })) : null });
  }
  // The working draft, and the documents as the Documents page builds them: from the working draft, or from the
  // approved revision when there is no draft.
  const working = revisions?.find(r => r.state === 'working') ?? null;
  const approved = revisions?.find(r => r.state === 'approved') ?? null;
  const workingModel = working ? await attempt(where, 'the working draft', () => store.getModel(working.id)) : null;
  const shown = working ?? approved;
  const shownModel = working ? workingModel : approved ? await attempt(where, 'the approved record', () => store.getModel(approved.id)) : null;
  let documents: DocTree[] | null = null;
  if (shown && shownModel) {
    documents = await attempt(where, 'the documents', async () => {
      const record = await loadRecord(store, row.id, workspace.id, shownModel);
      const revision = shown === working
        ? { label: `Working draft (revision ${shown.revNo})`, state: 'working' as const, date: dayOf(new Date()) }
        : { label: `Approved revision ${shown.revNo}`, state: 'approved' as const, date: shown.approvedAt ? dayOf(new Date(shown.approvedAt)) : 'Not recorded' };
      const kept = buildKeptDocuments(keepInputFrom(record, revision));
      return Object.values(kept.documents).filter((d): d is DocTree => Boolean(d));
    });
  }
  // Each approved version: its record and its documents as they were kept.
  const revNoOf = new Map((revisions ?? []).map(r => [r.id, r.revNo]));
  const versions: ProcessInput['versions'] = [];
  for (const v of versionRows ?? []) {
    const [kept, model] = await Promise.all([
      attempt(where, `approved version ${v.number}'s documents`, () => store.getVersion(v.id)),
      attempt(where, `approved version ${v.number}'s record`, () => store.getModel(v.revisionId)),
    ]);
    versions.push({
      number: v.number, revNo: revNoOf.get(v.revisionId) ?? null, approvedAt: v.approvedAt, approvedByName: v.approvedByName, reason: v.reason,
      keptAt: v.keptAt, keptByName: v.keptByName, model,
      documents: kept ? Object.values(kept.kept.documents).filter((d): d is DocTree => Boolean(d)) : null,
    });
  }
  // An approval made before copies were kept has no version: its record is still in the file, with no documents.
  const keptRevisions = new Set((versionRows ?? []).map(v => v.revisionId));
  for (const r of (revisions ?? []).filter(r => r.approvedAt && !keptRevisions.has(r.id)).sort((a, b) => a.revNo - b.revNo)) {
    const model = r === approved && shownModel && shown === approved ? shownModel : await attempt(where, `approved revision ${r.revNo}'s record`, () => store.getModel(r.id));
    versions.push({ number: null, revNo: r.revNo, approvedAt: r.approvedAt!, approvedByName: null, approvedById: r.approvedBy ?? null, reason: null, keptAt: null, keptByName: null, model, documents: null });
  }
  return {
    id: row.id, name: row.name, description: row.description, updatedAt: row.updatedAt,
    people: { analystId: row.analystId, architectId: row.architectId, approverId: row.approverId },
    sources,
    revisions: (revisions ?? []).map(r => ({ revNo: r.revNo, state: r.state, createdAt: r.createdAt, updatedAt: r.updatedAt, approvedAt: r.approvedAt, approvedBy: r.approvedBy })),
    workingDraft: working && workingModel ? { revNo: working.revNo, model: workingModel } : null,
    versions, documents, requirements, proposals, reviewComments, testEdits, choices,
    history: history ? history.edits.map(e => ({ summary: e.summary, origin: e.origin, createdAt: e.createdAt, operations: e.operations })) : null,
  };
}

async function readBoard(store: JourneyStore, project: { id: string; name: string; description: string; boardColumns?: BoardColumn[] | null }, attempt: Attempt, activity: WorkspaceActivity | null): Promise<BoardInput> {
  const where = `The board ${project.name}`;
  const [sprints, items] = await Promise.all([
    attempt(where, 'the sprints', () => store.listSprints(project.id)),
    attempt(where, 'the work items', () => store.listWorkItems(project.id)),
  ]);
  const comments: BoardInput['comments'] = {};
  const history: BoardInput['history'] = {};
  // Each item's comments and history from the workspace's read; one item at a time when that read failed.
  for (const item of items ?? []) {
    if (activity) { comments[item.id] = activity.comments[item.id] ?? []; history[item.id] = activity.history[item.id] ?? []; continue; }
    const [c, h] = await Promise.all([
      attempt(where, `the comments on "${item.title}"`, () => store.listComments(item.id)),
      attempt(where, `the history of "${item.title}"`, () => store.listItemHistory(item.id)),
    ]);
    comments[item.id] = c; history[item.id] = h;
  }
  return { id: project.id, name: project.name, description: project.description, columns: project.boardColumns ?? null, sprints, items, comments, history };
}
