// The facts of one process that My work and the Processes page show: where it stands, who is named on
// it, what is open, and what its assessment says. Read through the store; what they mean is decided in
// domain/work/home.ts and domain/assess.
import type { JourneyStore, ProcessListRead, ProcessRow, RevisionRow, VersionStateRow } from './store/types.ts';
import type { ProcessModel } from '../domain/processModel/types.ts';
import type { Decisions } from '../domain/assess/decisions.ts';
import type { SharedLook } from '../domain/assistant/sharedLook.ts';
import type { SectionComment } from '../domain/docs/review.ts';
import type { ProcessFacts } from '../domain/work/home.ts';
import { revisionStatus } from '../domain/workspace/route.ts';
import { versionTag } from '../domain/docs/versions.ts';
import { assessProcess } from '../domain/assess/process.ts';
import { processCard, type ProcessCard } from '../domain/assess/portfolio.ts';
import type { AssessmentSettings } from '../domain/assess/settings.ts';
import { localLookOf, sharedLookOf } from './process/sourceLook.ts';
import { firstListCounts } from '../domain/questions/counts.ts';
import { DECIDED_LIST_LINE, purposeOf, whatFollows } from '../domain/plan/purpose.ts';
import { APPROACH_LABEL } from '../domain/assess/scoring.ts';
import { lastChanged } from '../domain/work/changed.ts';

export type LoadedFacts = ProcessFacts & {
  statusLabel: string; statusTone: 'neutral' | 'draft' | 'approved' | 'changed';
  /** The assessment in short; null until the process has a step to assess, and for a process documented as it is or with its approach decided. */
  card: ProcessCard | null;
  /** "Approach decided by a person: Rule-based RPA", when how it will be built is already decided. */
  decidedLine?: string;
  /** When the process last changed: the later of its own change and its working draft's last saved edit. */
  changedAt: string | null;
};
export const STATUS_TONE = { neutral: 'neutral', draft: 'info', approved: 'ok', changed: 'warn' } as const;

/**
 * One process's facts for a list. `version` is its row of version_states, read once for the whole workspace by
 * the page (`versionRows`); without it (the read failed) the list says "Approved" with no number.
 */
export async function loadProcessFacts(store: JourneyStore, p: ProcessRow, settings?: AssessmentSettings, version?: VersionStateRow | null): Promise<LoadedFacts> {
  const revisions = await store.listRevisions(p.id);
  const current = revisions.find(r => r.state === 'working') ?? revisions.find(r => r.state === 'approved');
  // The look in the sources as the server shares it, so every page and the weekday email count the same.
  const [model, proposals, decisions, shared, comments] = await Promise.all([current ? store.getModel(current.id) : Promise.resolve(null), store.listProposals(p.id), store.getAssessmentDecisions(p.id).catch(() => null), sharedLookOf(store, p.id), store.listSectionComments(p.id).catch(() => [])]);
  const sources = model?.steps.length ? undefined : await sourceCount(store, p.id);
  return factsFrom(p, { revisions, model, proposalStates: proposals.map(x => x.state), decisions, shared, comments, sources }, settings, version);
}

/** What one process's facts are made of: its reads, one at a time (`loadProcessFacts`) or in one (`loadWorkspaceFacts`). */
export interface FactsRead {
  revisions: RevisionRow[];
  /** The working draft's model, else the latest approved one's. */
  model: ProcessModel | null;
  proposalStates: string[];
  decisions: Decisions | null;
  shared: SharedLook;
  comments: SectionComment[];
  /** How many sources it has, archived ones aside; only while it has no steps, and absent when they could not be read. */
  sources?: number;
}

/** How many sources a process has, archived ones aside; undefined when they cannot be read. */
const sourceCount = (store: JourneyStore, processId: string): Promise<number | undefined> =>
  store.listSources(processId).then(l => l.filter(s => !s.archived).length, () => undefined);

/** One process's facts for a list, from its reads. */
export function factsFrom(p: ProcessRow, read: FactsRead, settings?: AssessmentSettings, version?: VersionStateRow | null): LoadedFacts {
  const { revisions, model, decisions, shared, comments } = read;
  // With a kept version (package 14) the list says what the process page's tag says.
  const v = version ?? null;
  const tag = v ? versionTag({ latest: v.latest, processChanged: v.processChanged, legacyRevision: v.approvedHasVersion ? null : v.approvedRevNo }) : null;
  const byRevision = revisionStatus(revisions);
  // Without the versions read, the list names no number: a revision's number is not its version's (the glossary,
  // claude/glossary-10-dec.md: a person reads "version"; "revision" stays inside).
  const unnumbered = { label: byRevision.tone === 'approved' ? 'Approved' : byRevision.tone === 'changed' ? 'Approved · unapproved changes' : byRevision.label, tone: byRevision.tone };
  const status: { label: string; tone: typeof byRevision.tone } = v?.latest && tag ? { label: tag, tone: v.processChanged ? 'changed' : 'approved' } : tag ? { label: tag, tone: byRevision.tone } : unnumbered;
  return {
    id: p.id, name: p.name, analystId: p.analystId ?? null, architectId: p.architectId ?? null, approverId: p.approverId ?? null,
    status: revisions.length === 0 ? 'none' : status.tone === 'approved' ? 'approved' : status.tone === 'changed' ? 'changed' : 'draft',
    openQuestions: model ? model.openQuestions.filter(q => q.status === 'open').length : 0,
    // A working draft with no steps yet is a process still to be started (domain/work/home.ts, `needsFor`).
    ...(model ? { noSteps: model.steps.length === 0 } : {}),
    ...(read.sources !== undefined ? { sources: read.sources } : {}),
    // The first list (part D): what only people can answer now, what the sources answer, what can wait.
    questions: firstListCounts(model, shared.look, shared.dismissed),
    proposalsWaiting: read.proposalStates.filter(x => x === 'proposed' || x === 'selected').length,
    // Open review comments, for the people named on the process (as the weekday email lists them).
    comments: comments.filter(c => !c.resolvedAt).map(c => ({ id: c.id, docType: c.docType, sectionKey: c.sectionKey, sectionTitle: c.sectionTitle, authorId: c.authorId, author: '', createdAt: c.createdAt })),
    statusLabel: status.label, statusTone: status.tone,
    changedAt: lastChanged(p.updatedAt, revisions),
    // The approach in effect for each step, people's choices included, as on the process's own pages.
    // A process documented as it is has no assessment: no score, no recommendation, no place in a ranking.
    card: model && whatFollows(model).assessed ? processCard(assessProcess(model, { settings, decisions })) : null,
    ...(purposeOf(model) !== 'assess' ? { purpose: purposeOf(model) } : {}),
    ...(purposeOf(model) === 'decided' && model?.meta.decidedApproach ? { decidedLine: DECIDED_LIST_LINE(APPROACH_LABEL[model.meta.decidedApproach.approach]) } : {}),
  };
}

/** The look as `sharedLookOf` gives it: the server's, else this browser's own copy. */
export const sharedFrom = (processId: string, stored: ProcessListRead['look']): SharedLook =>
  (stored ? { look: stored.look, dismissed: stored.dismissed } : localLookOf(processId));

/**
 * Every process's facts for a list in one read (block 2 of 12 to 13 December 2026; #431's finding 1): the workspace's
 * `listProcessFacts`, made into the same facts `loadProcessFacts` makes. Null when the one read is not there or fails:
 * the list then reads each process as before. A process the one read does not hold (added meanwhile) is read alone.
 */
export async function loadWorkspaceFacts(store: JourneyStore, workspaceId: string, processes: readonly ProcessRow[], settings?: AssessmentSettings, versions?: Map<string, VersionStateRow>): Promise<LoadedFacts[] | null> {
  let all: Map<string, ProcessListRead> | null;
  try { all = await store.listProcessFacts(workspaceId); } catch { return null; }
  if (!all) return null;
  return Promise.all(processes.map(async p => {
    const r = all!.get(p.id);
    if (!r) return loadProcessFacts(store, p, settings, versions?.get(p.id));
    // The one read does not say which sources are archived, so a process with sources and no steps has them read.
    const sources = r.model?.steps.length ? undefined : r.sources.length ? await sourceCount(store, p.id) : 0;
    return factsFrom(p, { revisions: r.revisions, model: r.model, proposalStates: r.proposalStates, decisions: r.decisions, shared: sharedFrom(p.id, r.look), comments: r.comments, sources }, settings, versions?.get(p.id));
  }));
}

/** Where each process of a workspace stands with its approved versions, in one call; empty when it cannot be read. */
export async function versionRows(store: JourneyStore, workspaceId: string): Promise<Map<string, VersionStateRow>> {
  const rows: VersionStateRow[] = await store.versionStates(workspaceId).catch(() => []);
  return new Map(rows.map((r): [string, VersionStateRow] => [r.processId, r]));
}
