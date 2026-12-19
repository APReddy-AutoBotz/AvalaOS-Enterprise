import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkItem } from './board.ts';
import {
  alreadySent, checkConnection, jiraDescription, jiraIssueBody, jiraLabels, jiraStandIn, jiraType, lookInJira, sendToJira,
  statusFromJira, TRACKER_PUSH, TrackerError, type JiraConnection,
} from './tracker.ts';

const item = (id: string, type: WorkItem['type'], parentId: string | null = null, more: Partial<WorkItem> = {}): WorkItem => ({
  id, projectId: 'p1', parentId, type, title: `${type} ${id}`, description: '', acceptance: [], status: 'todo', priority: null,
  ownerId: 'owner-1', estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [], requirements: [], snapshot: {},
  updatedAt: '2026-12-10T00:00:00Z', ...more,
});
const CONN: JiraConnection = { site: 'https://acme.atlassian.net', projectKey: 'PROC', account: 'svc@acme.test', token: 'test-token-not-real' };
const back = (i: WorkItem) => `https://avalaos.com/board/p1/${i.id}`;
const board = [item('e', 'epic'), item('s', 'story', 'e', { acceptance: ['Totals match', 'A receipt is kept'], requirements: ['FR-001'] }), item('t', 'task', 's'), item('k', 'spike', 'e'), item('b', 'bug')];

test('the switch is off, and both calls refuse while it is', async () => {
  assert.equal(TRACKER_PUSH.on, false);
  assert.equal(TRACKER_PUSH.awaits, "the owner's decision");
  const jira = jiraStandIn();
  await assert.rejects(sendToJira(CONN, board, ['e'], [], back, jira.fetch), (e: unknown) => e instanceof TrackerError && e.code === 'TRACKER_OFF');
  await assert.rejects(lookInJira(CONN, [], jira.fetch), (e: unknown) => e instanceof TrackerError && e.code === 'TRACKER_OFF');
  assert.equal(jira.calls.length, 0, 'nothing reached Jira');
});

test('a connection is a Jira Cloud site, a project key and a credential', () => {
  assert.deepEqual(checkConnection({ ...CONN, site: 'https://ACME.atlassian.net/', projectKey: ' proc ' }).site, 'https://acme.atlassian.net');
  assert.throws(() => checkConnection({ ...CONN, site: 'https://jira.acme.com' }), /Jira Cloud address/);
  assert.throws(() => checkConnection({ ...CONN, site: 'http://acme.atlassian.net' }), /Jira Cloud address/);
  assert.throws(() => checkConnection({ ...CONN, projectKey: 'proc key' }), /project key/);
  assert.throws(() => checkConnection({ ...CONN, token: ' ' }), /API token/);
});

test("our kinds become Jira's as the CSV export makes them, spikes and decisions as a labelled Task", () => {
  const [e, s, t, k, b] = board;
  assert.equal(jiraType(e!, null), 'Epic');
  assert.equal(jiraType(s!, e!), 'Story');
  assert.equal(jiraType(t!, s!), 'Sub-task');
  assert.equal(jiraType(k!, e!), 'Task');
  assert.equal(jiraType(b!, null), 'Bug');
  assert.deepEqual(jiraLabels(k!), ['spike']);
  assert.deepEqual(jiraLabels(item('x', 'decision', null, { requirements: ['FR-002'], labels: ['two words'] })), ['decision', 'FR-002', 'two-words']);
});

test('the issue holds the description, criteria, codes and a link back, and never an owner', () => {
  const body = jiraIssueBody(board[1]!, board[0]!, 'PROC-1', 'PROC', back(board[1]!));
  assert.deepEqual(body.fields.parent, { key: 'PROC-1' });
  assert.equal(JSON.stringify(body).includes('owner-1'), false);
  assert.equal('assignee' in body.fields, false);
  const doc = jiraDescription(board[1]!, 'https://avalaos.com/board/p1/s');
  assert.equal(doc.version, 1);
  const text = JSON.stringify(doc);
  for (const want of ['Acceptance criteria:', 'Totals match', 'Requirements: FR-001', 'https://avalaos.com/board/p1/s']) assert.ok(text.includes(want), want);
});

test('sending: parents first, each child names its parent, and a second send makes no duplicate', async () => {
  const jira = jiraStandIn('PROC');
  const first = await sendToJira(CONN, board, ['e', 's', 't'], [], back, jira.fetch, true);
  assert.equal(first.error, null);
  assert.deepEqual(first.links.map(l => [l.itemId, l.key]), [['e', 'PROC-1'], ['s', 'PROC-2'], ['t', 'PROC-3']]);
  assert.deepEqual(jira.issues.map(i => (i.fields.parent as { key: string } | undefined)?.key ?? null), [null, 'PROC-1', 'PROC-2']);
  assert.ok(jira.calls.every(c => c.auth === `Basic ${btoa('svc@acme.test:test-token-not-real')}`));
  // Later, the spike under the same epic: it names the epic sent the first time.
  const again = await sendToJira(CONN, board, ['e', 's', 'k'], first.links, back, jira.fetch, true);
  assert.deepEqual(again.links.map(l => [l.itemId, l.key]), [['k', 'PROC-4']]);
  assert.equal((jira.issues[3]!.fields.parent as { key: string }).key, 'PROC-1');
  assert.equal(jira.issues.length, 4);
  assert.deepEqual(alreadySent(board, [...first.links, ...again.links]).toSend.map(i => i.id), ['b']);
});

test("a refusal stops the send, keeps what was sent before it, and never shows Jira's own text", async () => {
  const jira = jiraStandIn('PROC');
  const ok = await sendToJira(CONN, board, ['e'], [], back, jira.fetch, true);
  jira.failNext(401);
  const r = await sendToJira(CONN, board, ['s', 't'], ok.links, back, jira.fetch, true);
  assert.deepEqual(r.links, []);
  assert.equal(r.error?.code, 'JIRA_REFUSED');
  assert.doesNotMatch(r.error!.message, /stand-in/);
  const wrong = await sendToJira({ ...CONN, projectKey: 'OTHER' }, board, ['b'], [], back, jira.fetch, true);
  assert.equal(wrong.error?.code, 'JIRA_NOT_FOUND');
});

test("status comes back by category, page by page, whatever the team calls the status", async () => {
  const jira = jiraStandIn('PROC', 2);
  const sent = await sendToJira(CONN, board, ['e', 's', 't', 'b'], [], back, jira.fetch, true);
  jira.move('PROC-2', 'indeterminate');
  jira.move('PROC-3', 'done');
  const seen = await lookInJira(CONN, sent.links, jira.fetch, true);
  assert.deepEqual([...seen.entries()].sort(), [['PROC-1', 'new'], ['PROC-2', 'indeterminate'], ['PROC-3', 'done'], ['PROC-4', 'new']]);
  assert.equal(jira.calls.filter(c => c.url.endsWith('/search/jql')).length, 2, 'two pages of two');
});

test("Jira's category sets only the three statuses it can say", () => {
  assert.equal(statusFromJira('done', 'testing'), 'done');
  assert.equal(statusFromJira('new', 'in_progress'), 'todo');
  assert.equal(statusFromJira('indeterminate', 'todo'), 'in_progress');
  assert.equal(statusFromJira('indeterminate', 'testing'), 'testing');
  assert.equal(statusFromJira('indeterminate', 'blocked'), 'blocked');
});
