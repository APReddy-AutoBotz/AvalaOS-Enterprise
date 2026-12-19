// Sending board items to Jira Cloud, and reading their status back (overnight plan, round 2, item 11; plan
// `claude/tracker-push-plan-10-dec.md`). **Behind a switch that is off: it awaits the owner's decision.** Nothing in
// the product calls this file yet: no screen, no server function, no table in use. `sendToJira` and `lookInJira`
// refuse while `TRACKER_PUSH.on` is false, so turning it on is one line that a person changes, with a release.
//
// Pure, apart from the `fetch` the caller passes in, so the tests run it against a stand-in Jira
// (`jiraStandIn` below) and never call the real one. The rules follow the plan's advice:
//   - Jira Cloud first; a service account's API token (Basic auth with its email), held only on the server;
//   - our kinds to Jira's as the CSV export does (`toJiraCsv`): Epic, Story, Task, Bug, Sub-task under a story or
//     task; spike and decision as a Task with a label;
//   - parents before children, each child naming its parent's key;
//   - the description: the story line, the acceptance criteria as a list, the requirement codes and a link back;
//   - status back by Jira's status category (new, indeterminate, done), never by a status's name, which every team
//     renames; our finer statuses are not set from Jira;
//   - an owner is never sent: no email address leaves Avala OS, and Jira's assignee stays empty;
//   - an item already sent is never sent again (`alreadySent`), so a second send makes no duplicate.
// Endpoints (checked against Atlassian's documentation, 10 December 2026): POST /rest/api/3/issue to create one
// issue; POST /rest/api/3/search/jql (the legacy /search is removed) with `nextPageToken` to read statuses.
import { inOrder } from './export.ts';
import type { WorkItem, WorkStatus } from './board.ts';

/** The switch. Off until the owner decides (plan, "For the owner to decide"). */
export const TRACKER_PUSH = { on: false, awaits: "the owner's decision" } as const;

export interface JiraConnection {
  /** The site, `https://<name>.atlassian.net`. */
  site: string;
  /** The project's key, for example `PROC`. */
  projectKey: string;
  /** The service account's email and API token, joined only into the Authorization header on the server. */
  account: string;
  token: string;
}

/** What Avala OS keeps for each item sent (the table `tracker_links` in the migration file). */
export interface TrackerLink { itemId: string; key: string; id: string; url: string; category: JiraCategory | null; readAt: string | null }

export type JiraCategory = 'new' | 'indeterminate' | 'done';

export class TrackerError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

const SITE = /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/;
const PROJECT = /^[A-Z][A-Z0-9_]{1,9}$/;

/** A connection as an admin would enter it; refuses anything but a Jira Cloud site and a project key. */
export function checkConnection(c: JiraConnection): JiraConnection {
  const site = c.site.trim().replace(/\/+$/, '').toLowerCase();
  if (!SITE.test(site)) throw new TrackerError('BAD_SITE', 'Give the Jira Cloud address, like https://yourcompany.atlassian.net.');
  const projectKey = c.projectKey.trim().toUpperCase();
  if (!PROJECT.test(projectKey)) throw new TrackerError('BAD_PROJECT', 'Give the Jira project key, like PROC.');
  if (!c.account.trim() || !c.token.trim()) throw new TrackerError('NO_CREDENTIAL', "Give the service account's email and its API token.");
  return { site, projectKey, account: c.account.trim(), token: c.token.trim() };
}

/** Jira's issue type for each item, as the CSV export decides it. */
export function jiraType(item: WorkItem, parent: WorkItem | null): 'Epic' | 'Story' | 'Task' | 'Bug' | 'Sub-task' {
  if (item.type === 'epic') return 'Epic';
  if (parent && parent.type !== 'epic') return 'Sub-task';
  if (item.type === 'story') return 'Story';
  if (item.type === 'bug') return 'Bug';
  return 'Task';
}

/** Labels: spike or decision as a label, then the requirement codes; Jira labels have no spaces. */
export function jiraLabels(item: WorkItem): string[] {
  const kind = item.type === 'spike' ? ['spike'] : item.type === 'decision' ? ['decision'] : [];
  return [...kind, ...item.requirements, ...(item.labels ?? [])].map(l => l.trim().replace(/\s+/g, '-')).filter(Boolean).slice(0, 10);
}

type Adf = { type: string; content?: Adf[]; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[] };
const para = (text: string): Adf => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });

/** The description in Atlassian Document Format: the text, the acceptance criteria as a list, the codes, a link back. */
export interface AdfDoc { type: 'doc'; version: 1; content: Adf[] }
export function jiraDescription(item: WorkItem, linkBack: string): AdfDoc {
  const content: Adf[] = item.description.trim() ? item.description.trim().split(/\n{2,}/).map(p => para(p.replace(/\n/g, ' '))) : [];
  if (item.acceptance.length) {
    content.push(para('Acceptance criteria:'));
    content.push({ type: 'orderedList', content: item.acceptance.map(a => ({ type: 'listItem', content: [para(a)] })) });
  }
  if (item.requirements.length) content.push(para(`Requirements: ${item.requirements.join(', ')}`));
  content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Open in Avala OS', marks: [{ type: 'link', attrs: { href: linkBack } }] }] });
  return { type: 'doc', version: 1, content };
}

const PRIORITY = { high: 'High', medium: 'Medium', low: 'Low' } as const;

/** The body of POST /rest/api/3/issue for one item. No assignee: no email address is sent. */
export function jiraIssueBody(item: WorkItem, parent: WorkItem | null, parentKey: string | null, projectKey: string, linkBack: string) {
  const fields: Record<string, unknown> = {
    project: { key: projectKey },
    issuetype: { name: jiraType(item, parent) },
    summary: item.title.slice(0, 255),
    description: jiraDescription(item, linkBack),
    labels: jiraLabels(item),
  };
  if (parentKey) fields.parent = { key: parentKey };
  if (item.priority) fields.priority = { name: PRIORITY[item.priority] };
  if (item.dueDate) fields.duedate = item.dueDate;
  return { fields };
}

/** Which of the chosen items are not sent yet: an item sent once is never sent again. */
export function alreadySent(items: WorkItem[], links: TrackerLink[]): { toSend: WorkItem[]; sent: WorkItem[] } {
  const done = new Set(links.map(l => l.itemId));
  return { toSend: items.filter(i => !done.has(i.id)), sent: items.filter(i => done.has(i.id)) };
}

/** Jira's status category to the board's status: only the three it can say; the finer ones stay ours. */
export function statusFromJira(category: JiraCategory, current: WorkStatus): WorkStatus {
  if (category === 'done') return 'done';
  if (category === 'new') return 'todo';
  // In progress there: in progress here, unless the board already says a finer stage of it.
  return ['in_review', 'testing', 'ready_for_release', 'blocked', 'on_hold'].includes(current) ? current : 'in_progress';
}

const auth = (c: JiraConnection) => `Basic ${btoa(`${c.account}:${c.token}`)}`;
const headers = (c: JiraConnection) => ({ Authorization: auth(c), Accept: 'application/json', 'Content-Type': 'application/json' });

function off(): never {
  throw new TrackerError('TRACKER_OFF', `Sending to Jira is not switched on: it awaits ${TRACKER_PUSH.awaits}.`);
}

/** Jira's answer as plain words: never Jira's own text, which can carry field names and account details. */
function refused(status: number): TrackerError {
  if (status === 401) return new TrackerError('JIRA_REFUSED', "Jira refused the service account's token. An admin can check it in Settings.");
  if (status === 403) return new TrackerError('JIRA_FORBIDDEN', 'The service account may not create issues in this Jira project.');
  if (status === 404) return new TrackerError('JIRA_NOT_FOUND', 'Jira does not know this project, or an issue type it needs.');
  if (status === 429) return new TrackerError('JIRA_BUSY', 'Jira asked us to slow down. Try again in a minute.');
  return new TrackerError('JIRA_ERROR', 'Jira answered with an error. Try again in a few minutes.');
}

/**
 * Sends the chosen items of a board not sent yet, parents first. Returns the new links in the order sent. Stops at the first
 * refusal and returns what was sent before it with the error, so nothing sent is forgotten.
 */
export async function sendToJira(
  conn: JiraConnection, board: WorkItem[], chosenIds: string[], links: TrackerLink[], linkBack: (item: WorkItem) => string, send: typeof fetch,
  switchOn: boolean = TRACKER_PUSH.on,
): Promise<{ links: TrackerLink[]; error: TrackerError | null }> {
  if (!switchOn) off();
  const c = checkConnection(conn);
  // The whole board gives each item its parent, so a child sent later still names a parent sent earlier.
  const { toSend } = alreadySent(board.filter(i => chosenIds.includes(i.id)), links);
  const chosen = new Set(toSend.map(i => i.id));
  const keyOf = new Map(links.map(l => [l.itemId, l.key]));
  const made: TrackerLink[] = [];
  for (const n of inOrder(board)) {
    if (!chosen.has(n.item.id)) continue;
    const parentKey = n.parent ? keyOf.get(n.parent.id) ?? null : null;
    const res = await send(`${c.site}/rest/api/3/issue`, { method: 'POST', headers: headers(c), body: JSON.stringify(jiraIssueBody(n.item, n.parent, parentKey, c.projectKey, linkBack(n.item))) });
    if (!res.ok) return { links: made, error: refused(res.status) };
    const got = await res.json().catch(() => null) as { id?: unknown; key?: unknown } | null;
    if (typeof got?.key !== 'string' || typeof got?.id !== 'string') return { links: made, error: new TrackerError('JIRA_ERROR', 'Jira answered with an error. Try again in a few minutes.') };
    keyOf.set(n.item.id, got.key);
    made.push({ itemId: n.item.id, key: got.key, id: got.id, url: `${c.site}/browse/${got.key}`, category: 'new', readAt: null });
  }
  return { links: made, error: null };
}

/** Reads the status category of every sent item, page by page. Returns key → category. */
export async function lookInJira(conn: JiraConnection, links: TrackerLink[], send: typeof fetch, switchOn: boolean = TRACKER_PUSH.on): Promise<Map<string, JiraCategory>> {
  if (!switchOn) off();
  const c = checkConnection(conn);
  const out = new Map<string, JiraCategory>();
  for (let i = 0; i < links.length; i += 100) {
    const keys = links.slice(i, i + 100).map(l => l.key).filter(k => /^[A-Z][A-Z0-9_]+-\d+$/.test(k));
    if (!keys.length) continue;
    let nextPageToken: string | undefined;
    do {
      const res = await send(`${c.site}/rest/api/3/search/jql`, { method: 'POST', headers: headers(c), body: JSON.stringify({ jql: `key in (${keys.join(',')})`, fields: ['status'], maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }) });
      if (!res.ok) throw refused(res.status);
      const page = await res.json().catch(() => null) as { issues?: { key?: string; fields?: { status?: { statusCategory?: { key?: string } } } }[]; nextPageToken?: string } | null;
      for (const issue of page?.issues ?? []) {
        const cat = issue.fields?.status?.statusCategory?.key;
        if (typeof issue.key === 'string' && (cat === 'new' || cat === 'indeterminate' || cat === 'done')) out.set(issue.key, cat);
      }
      nextPageToken = typeof page?.nextPageToken === 'string' ? page.nextPageToken : undefined;
    } while (nextPageToken);
  }
  return out;
}

// ---- The stand-in Jira, for tests only -----------------------------------------------------------------------------

export interface StandInJira {
  fetch: typeof fetch;
  issues: { id: string; key: string; fields: Record<string, unknown>; category: JiraCategory }[];
  calls: { url: string; auth: string | null }[];
  /** Move an issue to another status category, as a team would in Jira. */
  move(key: string, category: JiraCategory): void;
  /** Answer the next request with this status instead. */
  failNext(status: number): void;
}

/** A Jira that lives in memory: creates issues with keys PROJ-1, PROJ-2 …, and answers searches page by page. */
export function jiraStandIn(projectKey = 'PROC', pageSize = 2): StandInJira {
  const issues: StandInJira['issues'] = [];
  const calls: StandInJira['calls'] = [];
  let failing: number | null = null;
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const standIn: StandInJira = {
    issues, calls,
    move(key, category) { const i = issues.find(x => x.key === key); if (i) i.category = category; },
    failNext(status) { failing = status; },
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const h = new Headers(init?.headers);
      calls.push({ url, auth: h.get('Authorization') });
      if (failing !== null) { const s = failing; failing = null; return answer(s, { errorMessages: ['stand-in refusal'] }); }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (url.endsWith('/rest/api/3/issue')) {
        const f = body.fields ?? {};
        if (f.project?.key !== projectKey) return answer(404, { errorMessages: ['No project'] });
        if (f.parent && !issues.some(i => i.key === f.parent.key)) return answer(400, { errors: { parent: 'Parent not found' } });
        const n = issues.length + 1;
        const issue = { id: String(10000 + n), key: `${projectKey}-${n}`, fields: f, category: 'new' as JiraCategory };
        issues.push(issue);
        return answer(201, { id: issue.id, key: issue.key, self: `stand-in/${issue.id}` });
      }
      if (url.endsWith('/rest/api/3/search/jql')) {
        const keys: string[] = String(body.jql ?? '').match(/[A-Z][A-Z0-9_]+-\d+/g) ?? [];
        const all = issues.filter(i => keys.includes(i.key));
        const from = body.nextPageToken ? Number(body.nextPageToken) : 0;
        const page = all.slice(from, from + pageSize);
        return answer(200, { issues: page.map(i => ({ key: i.key, fields: { status: { name: 'Renamed by the team', statusCategory: { key: i.category } } } })), ...(from + pageSize < all.length ? { nextPageToken: String(from + pageSize) } : {}) });
      }
      return answer(404, {});
    }) as typeof fetch,
  };
  return standIn;
}
