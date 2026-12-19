// The weekday "Needs you" email. Pure: the server function journey-notify gathers the facts, sends the
// email through Resend and records what each person was told.
//
// Agreed rules (November 2026):
// - Only work a person is named for on a process (an analyst, architect or approver named on it). A duty
//   nobody is named for is shown in My work to everyone holding that role, but is not emailed.
// - One email per person and workspace on weekdays, and only when something new needs them since the last
//   run. The email lists everything still waiting, with the new things marked.
// - Every email says why it came and has a link that stops these emails (and a one-click header).
// - Board work someone else gave the person (assigned, or created or imported with them as owner) is in the
//   same email: only what is new since the last one, never work they took themselves (migration assigned_email).
// - The questions are counted as My work counts them: the first list, from the process's current model and
//   what was looked up in its sources (package 5 of docs/next-plan.md; `digestFacts`, `firstListCounts`).
// - A new open review comment on a document reaches the people named on the process, never its author:
//   only those new since the person's last email, a few shown with a count of the rest; an email can go for
//   comments alone (migration digest_counts_and_comments). My work shows the same under "Needs you".
import { asksQuestions, commentsFor, GAPS_MARK, needsFor, type Need, type OpenComment, type Person, type ProcessFacts } from './home.ts';
import type { StageId } from '../workspace/route.ts';
import type { ProcessModel } from '../processModel/types.ts';
import type { SourceLook } from '../assistant/sourceLook.ts';
import { firstListCounts } from '../questions/counts.ts';
import { purposeOf } from '../plan/purpose.ts';

/** A need's identity across runs: the process and the kind of work (each kind has its own stage). */
export const needKey = (n: Pick<Need, 'processId' | 'duty' | 'stage'>) => `${n.processId}:${n.duty}:${n.stage}`;

/** What is waiting on this person by name; duties nobody is named for are left out of email. */
export const namedNeeds = (me: Person, processes: ProcessFacts[]): Need[] => needsFor(me, processes).filter(n => !n.unassigned);

/** An open board item someone else made this person the owner of (needs_digest_input().assigned). */
export interface AssignedItem { id: string; title: string; type: string; projectId: string; project: string; assignedBy: string }
export const itemKey = (i: Pick<AssignedItem, 'id'>) => `item:${i.id}`;
export const ASSIGNED_SHOWN = 10;

/** A review comment as the email lists it: the process, the document, the section, who wrote it. */
export interface CommentLine extends OpenComment { processId: string; processName: string }
export const commentKey = (c: Pick<CommentLine, 'id'>) => `comment:${c.id}`;
export const COMMENTS_SHOWN = 10;
const DOC_NAME: Record<string, string> = { brd: 'BRD', pdd: 'PDD', frd: 'FRD', sdd: 'SDD', agent: 'Agent definition', tests: 'Test pack' };

/**
 * One process as needs_digest_input() returns it, made into the facts My work counts from: the first list is
 * worked out from its current model and its shared look, with the same function the screens use. A model
 * that cannot be read leaves the stored count, as before.
 */
export interface DigestProcessRow extends ProcessFacts { model?: ProcessModel | null; look?: SourceLook | null; dismissed?: string[] }
export function digestFacts(row: DigestProcessRow): ProcessFacts {
  const { model, look, dismissed, ...facts } = row;
  let questions: ProcessFacts['questions'];
  try { questions = firstListCounts(model, look && typeof look.sources === 'string' ? look : null, Array.isArray(dismissed) ? dismissed : []); } catch { questions = undefined; }
  let purpose: ProcessFacts['purpose'];
  try { purpose = model && typeof model === 'object' ? purposeOf(model) : undefined; } catch { purpose = undefined; }
  // A working draft with no steps yet is a process still to be started, as on My work (domain/work/home.ts).
  const steps = model && typeof model === 'object' ? (model as { steps?: unknown }).steps : undefined;
  const base = questions ? { ...facts, questions } : facts;
  const out = Array.isArray(steps) ? { ...base, noSteps: steps.length === 0 } : base;
  return purpose && purpose !== 'assess' ? { ...out, purpose } : out;
}

/** The open comments for one person on the processes of a workspace: named on the process, not the author, oldest first. */
export function commentLines(userId: string, processes: (ProcessFacts & { id: string; name: string })[], comments: (OpenComment & { processId: string })[]): CommentLine[] {
  return processes.flatMap(p => commentsFor(userId, { ...p, comments: comments.filter(c => c.processId === p.id) })
    .map(c => ({ ...c, processId: p.id, processName: p.name })))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
const TYPE_WORD: Record<string, string> = { epic: 'Epic', story: 'Story', task: 'Task', bug: 'Bug', subtask: 'Sub-task', spike: 'Spike', decision: 'Decision' };

export interface DigestInput {
  to: string;
  /** The person's display name; blank when the profile has none. */
  name: string;
  workspace: string;
  organization: string;
  needs: Need[];
  /** Board work someone else gave this person, still open. */
  assigned?: AssignedItem[];
  /** Open review comments on processes this person is named on, not their own. */
  comments?: CommentLine[];
  /** The need keys this person had at the last run, for this workspace. */
  seen: string[];
  emailOn: boolean;
  /** The site people sign in at, for example https://avalaos.com. */
  siteUrl: string;
  /** The page that stops these emails (carries the person's own token). */
  unsubscribeUrl: string;
}

export interface DigestEmail { to: string; subject: string; text: string; html: string }
export interface Digest {
  /** Record these as seen after this run (when the email was sent, or there was none to send). */
  keys: string[];
  fresh: string[];
  email: DigestEmail | null;
}

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const stagePath = (site: string, processId: string, stage: StageId) => `${site}/process/${processId}/${stage}`;
// A need for questions carries the marker, so the page opens Closing the gaps where the process answers them
// (questionsLanding: Documents, or the Assessment stage on the "Assess" set-up). needKey is unchanged.
const needPath = (site: string, n: Need) => `${stagePath(site, n.processId, n.stage)}${asksQuestions(n) ? `?${GAPS_MARK.name}=${GAPS_MARK.value}` : ''}`;

export function needsDigest(input: DigestInput): Digest {
  const assigned = input.assigned ?? [];
  const comments = input.comments ?? [];
  const keys = [...new Set([...input.needs.map(needKey), ...assigned.map(itemKey), ...comments.map(commentKey)])].sort();
  const seen = new Set(input.seen);
  const fresh = keys.filter(k => !seen.has(k));
  if (!input.emailOn || fresh.length === 0) return { keys, fresh, email: null };
  const freshNeeds = input.needs.filter(n => !seen.has(needKey(n)));
  const freshItems = assigned.filter(i => !seen.has(itemKey(i)));
  const freshComments = comments.filter(c => !seen.has(commentKey(c)));
  const freshNeedCount = new Set(freshNeeds.map(needKey)).size;

  const to = input.to.trim().toLowerCase();
  if (!EMAIL.test(to)) return { keys: input.seen, fresh, email: null }; // nothing sent: keep what was seen
  const site = input.siteUrl.replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+$/.test(site) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(site)) throw new Error('siteUrl must be an https origin');
  if (!/^https?:\/\//.test(input.unsubscribeUrl)) throw new Error('unsubscribeUrl must be an address');

  const workspace = oneLine(input.workspace) || 'your workspace';
  const where = oneLine(input.organization) ? `${workspace} (${oneLine(input.organization)})` : workspace;
  const hello = oneLine(input.name) ? `Hello ${oneLine(input.name)},` : 'Hello,';
  const isFresh = (n: Need) => fresh.includes(needKey(n));
  const markNew = (n: Need) => isFresh(n) && freshNeedCount < input.needs.length;

  // Group by process, keeping the order needsFor gives (most pressing first within each process).
  const groups = new Map<string, { name: string; needs: Need[] }>();
  for (const n of input.needs) {
    const g = groups.get(n.processId) ?? { name: oneLine(n.processName) || 'A process', needs: [] };
    g.needs.push(n);
    groups.set(n.processId, g);
  }

  const count = input.needs.length;
  const fi = freshItems.length;
  const one = freshItems[0];
  const givenSubject = fi === 1 && one
    ? `${oneLine(one.assignedBy) ? `${oneLine(one.assignedBy)} assigned you` : 'You were assigned'} "${oneLine(one.title)}" in ${workspace}`
    : `${fi} board items were assigned to you in ${workspace}`;
  const fc = freshComments.length;
  const commentSubject = fc === 1
    ? `${oneLine(freshComments[0]!.author) || 'Someone'} commented on the ${DOC_NAME[freshComments[0]!.docType] ?? 'document'} of ${oneLine(freshComments[0]!.processName) || 'a process'}`
    : `${fc} new review comments in ${workspace}`;
  const subject = oneLine(freshNeedCount === 0
    ? (fi ? givenSubject + (fc ? ` · ${fc} new ${fc === 1 ? 'comment' : 'comments'}` : '') : commentSubject)
    : (freshNeedCount === count
      ? `${count === 1 ? 'Something needs' : `${count} things need`} you in ${workspace}`
      : `${freshNeedCount} new, ${count} in all, need you in ${workspace}`) + (fi ? ` · ${fi} assigned to you` : '') + (fc ? ` · ${fc} new ${fc === 1 ? 'comment' : 'comments'}` : '')).slice(0, 200);
  const myWork = `${site}/work`;
  const why = 'You get this email on weekdays when something new needs you on a process you are named on, when someone comments on its documents, or when someone gives you work on the board.';
  const commentPath = (c: CommentLine) => `${site}/process/${c.processId}/documents?doc=${encodeURIComponent(c.docType)}#${encodeURIComponent(c.sectionKey)}`;
  const commentLine = (c: CommentLine) => `${DOC_NAME[c.docType] ?? 'Document'} of ${oneLine(c.processName) || 'a process'}, "${oneLine(c.sectionTitle) || 'a section'}"${oneLine(c.author) ? `, from ${oneLine(c.author)}` : ''}`;
  const shownComments = freshComments.slice(0, COMMENTS_SHOWN);
  const moreComments = fc - shownComments.length;
  const itemPath = (i: AssignedItem) => `${site}/board/${i.projectId}/${i.id}`;
  const itemLine = (i: AssignedItem) => `${oneLine(i.title) || 'An item'} (${TYPE_WORD[i.type] ?? 'Item'} in ${oneLine(i.project) || 'a board'})${oneLine(i.assignedBy) ? `, from ${oneLine(i.assignedBy)}` : ''}`;
  const shownItems = freshItems.slice(0, ASSIGNED_SHOWN);
  const moreItems = fi - shownItems.length;
  const intro = count ? `Here is what needs you in ${where} on Avala OS.${freshNeedCount && freshNeedCount < count ? ' New since the last email is marked "New".' : ''}` : fi ? `Here is new work given to you in ${where} on Avala OS.` : `Here are new review comments in ${where} on Avala OS.`;

  const text = [
    hello, '',
    intro, '',
    ...[...groups.values()].flatMap(g => [
      g.name,
      ...g.needs.flatMap(n => [`- ${markNew(n) ? 'New: ' : ''}${n.text}`, `  ${needPath(site, n)}`]),
      '',
    ]),
    ...(fi ? [
      'Assigned to you on the board',
      ...shownItems.flatMap(i => [`- ${itemLine(i)}`, `  ${itemPath(i)}`]),
      ...(moreItems > 0 ? [`- and ${moreItems} more on My work`] : []),
      '',
    ] : []),
    ...(fc ? [
      'New review comments',
      ...shownComments.flatMap(c => [`- ${commentLine(c)}`, `  ${commentPath(c)}`]),
      ...(moreComments > 0 ? [`- and ${moreComments} more on My work`] : []),
      '',
    ] : []),
    `Open My work: ${myWork}`, '',
    why,
    `Stop these emails: ${input.unsubscribeUrl}`,
    '',
    `Avala OS · ${site} · Privacy: ${site}/privacy`,
  ].join('\n');

  const items = [...groups.values()].map(g => `
<p style="margin:16px 0 6px;font-size:15px;font-weight:bold;color:#0f172a">${esc(g.name)}</p>
<ul style="margin:0;padding-left:20px;font-size:15px;line-height:22px">${g.needs.map(n => `
<li style="margin:0 0 6px">${markNew(n) ? '<span style="display:inline-block;margin-right:6px;padding:0 6px;border-radius:6px;background:#FEF3C7;color:#92400E;font-size:12px;font-weight:bold">New</span>' : ''}<a href="${esc(needPath(site, n))}" style="color:#002C4B">${esc(n.text)}</a></li>`).join('')}
</ul>`).join('') + (fi ? `
<p style="margin:16px 0 6px;font-size:15px;font-weight:bold;color:#0f172a">Assigned to you on the board</p>
<ul style="margin:0;padding-left:20px;font-size:15px;line-height:22px">${shownItems.map(i => `
<li style="margin:0 0 6px"><a href="${esc(itemPath(i))}" style="color:#002C4B">${esc(itemLine(i))}</a></li>`).join('')}${moreItems > 0 ? `
<li style="margin:0 0 6px">and ${moreItems} more on My work</li>` : ''}
</ul>` : '') + (fc ? `
<p style="margin:16px 0 6px;font-size:15px;font-weight:bold;color:#0f172a">New review comments</p>
<ul style="margin:0;padding-left:20px;font-size:15px;line-height:22px">${shownComments.map(c => `
<li style="margin:0 0 6px"><a href="${esc(commentPath(c))}" style="color:#002C4B">${esc(commentLine(c))}</a></li>`).join('')}${moreComments > 0 ? `
<li style="margin:0 0 6px">and ${moreComments} more on My work</li>` : ''}
</ul>` : '');

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
<tr><td style="padding:28px 32px">
<p style="margin:0 0 16px;font-size:20px;font-weight:bold;color:#002C4B">Avala O<span style="color:#E69F00">S</span></p>
<p style="margin:0 0 8px;font-size:16px;line-height:24px">${esc(hello)}</p>
<p style="margin:0 0 8px;font-size:16px;line-height:24px">${esc(count ? `Here is what needs you in ${where}.` : fi ? `Here is new work given to you in ${where}.` : `Here are new review comments in ${where}.`)}</p>${items}
<p style="margin:24px 0 0"><a href="${esc(myWork)}" style="display:inline-block;background:#002C4B;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">Open My work</a></p>
</td></tr>
<tr><td style="padding:16px 32px;border-top:1px solid #e2e8f0;font-size:12px;line-height:18px;color:#64748b">${esc(why)} <a href="${esc(input.unsubscribeUrl)}" style="color:#64748b">Stop these emails</a>.<br>Avala OS · <a href="${esc(site)}" style="color:#64748b">${esc(site.replace(/^https?:\/\//, ''))}</a> · <a href="${esc(site)}/privacy" style="color:#64748b">Privacy</a></td></tr>
</table></body></html>`;

  return { keys, fresh, email: { to, subject, text, html } };
}
