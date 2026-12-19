// The AI use report for an admin (domain/ai/useReport.ts), and the in-browser store's side of it. Made-up people only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  byMonth, byPerson, byProcess, byWork, csvFileName, firstMonth, monthsCovered, monthWords, personWords, readingsCsv, readUseReport,
  reportFromThisMonth, REPORT_MONTHS, useCsv, type UseReport, type UseRow,
} from './useReport.ts';
import { parseCsv } from '../workitems/jiraImport.ts';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';

const NOW = new Date('2026-12-13T01:00:00Z');
const ASHA = 'a0000000-0000-4000-8000-000000000001';
const RAVI = 'a0000000-0000-4000-8000-000000000002';
const row = (o: Partial<UseRow>): UseRow => ({ month: '2026-12', userId: ASHA, task: 'askProcess', keySource: 'platform', model: 'gpt-5.5', provider: 'openai', calls: 1, failed: 0, inputTokens: 100, outputTokens: 10, ...o });
const report: UseReport = {
  from: '2026-10',
  use: [
    row({ calls: 3, failed: 1, inputTokens: 1800, outputTokens: 300 }),
    row({ userId: RAVI, task: 'source_steps', inputTokens: 4000, outputTokens: 800 }),
    row({ userId: RAVI, task: 'merge_flow', inputTokens: 1000, outputTokens: 200 }),
    row({ month: '2026-11', userId: RAVI, task: 'answerFromNotes', keySource: 'workspace', provider: 'anthropic', model: 'claude-made-up', inputTokens: 700, outputTokens: 70 }),
    row({ month: '2026-11', userId: null, task: 'health', inputTokens: 10, outputTokens: 1 }),
  ],
  readings: [
    { month: '2026-12', processId: 'p1', process: 'Made-up invoice process', runs: 1, failed: 0, inputTokens: 5000, outputTokens: 1000 },
    { month: '2026-11', processId: 'p1', process: 'Made-up invoice process', runs: 1, failed: 1, inputTokens: 1200, outputTokens: 0 },
    { month: '2026-12', processId: 'p2', process: '=HYPERLINK("x")', runs: 2, failed: 0, inputTokens: 100, outputTokens: 10 },
  ],
};
const names = new Map([[ASHA, 'Asha Made-up'], [RAVI, 'Ravi Made-up']]);

test('every month covered is listed, newest first, a month with no use included', () => {
  assert.deepEqual(monthsCovered(report, NOW), ['2026-12', '2026-11', '2026-10']);
  const m = byMonth(report, NOW);
  assert.deepEqual(m.map(x => [x.month, x.tokens, x.calls, x.failed, x.platform, x.own]), [
    ['2026-12', 2100 + 4800 + 1200, 5, 1, 8100, 0],
    ['2026-11', 770 + 11, 2, 0, 11, 770],
    ['2026-10', 0, 0, 0, 0, 0],
  ]);
  assert.deepEqual(monthsCovered({ from: '2025-11' }, new Date('2026-02-01T00:00:00Z')), ['2026-02', '2026-01', '2025-12', '2025-11']);
  assert.equal(monthWords('2026-12'), 'December 2026');
});

test('by person, by kind of work and by process: most first, one month or all', () => {
  assert.deepEqual(byPerson(report, '2026-12').map(p => [personWords(p.userId, names), p.tokens, p.calls]), [['Ravi Made-up', 6000, 2], ['Asha Made-up', 2100, 3]]);
  assert.deepEqual(byPerson(report, null).map(p => personWords(p.userId, names)), ['Ravi Made-up', 'Asha Made-up', 'Not tied to a person']);
  // The reading's three tasks are one kind of work, in the words "AI use this month" uses.
  assert.deepEqual(byWork(report, '2026-12').map(w => [w.work, w.tokens]), [['Reading sources', 6000], ['Ask Avala', 2100]]);
  assert.deepEqual(byWork(report, '2026-11').map(w => w.work), ['Answers from notes', 'Testing the AI key']);
  assert.deepEqual(byProcess(report, null).map(p => [p.process, p.calls, p.failed, p.tokens]), [['Made-up invoice process', 2, 1, 7200], ['=HYPERLINK("x")', 2, 0, 110]]);
});

test('people are named, never by an address; someone gone or nobody is said so', () => {
  assert.equal(personWords(ASHA, names), 'Asha Made-up');
  assert.equal(personWords('a0000000-0000-4000-8000-00000000000f', names), 'Someone no longer in this workspace');
  assert.equal(personWords(null, names), 'Not tied to a person');
  assert.equal(personWords(ASHA, new Map([[ASHA, 'asha@made-up.example']])), 'Name not recorded');
});

test('the AI use CSV: one line per month, person, work, key and model; names only; a formula stays text', () => {
  const text = useCsv(report, new Map([...names, [RAVI, '+Ravi']]));
  assert.ok(text.startsWith('﻿'), 'marked as UTF-8 for Excel');
  const rows = parseCsv(text.replace(/^﻿/, ''));
  assert.deepEqual(rows[0], ['Month', 'Person', 'Kind of work', 'AI used', 'Provider', 'Model', 'Requests', 'Did not complete', 'Tokens sent', 'Tokens received', 'Tokens']);
  assert.equal(rows.filter(r => r.length > 1).length - 1, report.use.length);
  assert.ok(rows.some(r => r[0] === 'November 2026' && r[1] === "'+Ravi" && r[2] === 'Answers from notes' && r[3] === 'Your own key' && r[4] === 'anthropic' && r[10] === '770'));
  assert.ok(rows.some(r => r[1] === 'Not tied to a person' && r[2] === 'Testing the AI key'));
  assert.ok(!text.includes('@'), 'no address');
  const total = rows.slice(1).filter(r => r.length > 1).reduce((s, r) => s + Number(r[10]), 0);
  assert.equal(total, byMonth(report, NOW).reduce((s, m) => s + m.tokens, 0), 'the file adds up to the months');
});

test('the readings CSV: by month and process, a process named like a formula kept as text', () => {
  const rows = parseCsv(readingsCsv(report).replace(/^﻿/, '')).filter(r => r.length > 1);
  assert.deepEqual(rows[0], ['Month', 'Process', 'Readings', 'Did not complete', 'Tokens sent', 'Tokens received', 'Tokens']);
  assert.deepEqual(rows.slice(1).map(r => [r[0], r[1], r[2], r[6]]), [
    ['December 2026', '\'=HYPERLINK("x")', '2', '110'], ['December 2026', 'Made-up invoice process', '1', '6000'], ['November 2026', 'Made-up invoice process', '1', '1200'],
  ]);
  assert.equal(csvFileName('Finance & Ops: AP', 'AI use', report, NOW), 'Finance  Ops AP - AI use 2026-10 to 2026-12.csv');
});

test("at most 24 months back; the database's answer is read, anything else left out", () => {
  assert.equal(firstMonth(NOW, 0), '2026-12-01');
  assert.equal(firstMonth(NOW, 11), '2026-01-01');
  assert.equal(firstMonth(NOW, 100), firstMonth(NOW, REPORT_MONTHS - 1));
  assert.equal(firstMonth(NOW, REPORT_MONTHS - 1), '2025-01-01');
  assert.equal(readUseReport(null), null);
  assert.equal(readUseReport({ from: 'December', use: [], readings: [] }), null);
  const r = readUseReport({ from: '2026-11', use: [{ month: '2026-11', userId: null, task: 'health', keySource: 'other', model: 'm', provider: 'p', calls: '2', failed: 0, inputTokens: 5, outputTokens: 1 }, { month: 'bad' }], readings: [{ processId: 'p1', month: '2026-11', process: 'P', runs: 1, failed: 0, inputTokens: 1, outputTokens: 1 }, {}] });
  assert.deepEqual(r?.use.map(u => [u.keySource, u.calls]), [['platform', 2]]);
  assert.equal(r?.readings.length, 1);
});

test('before the database sums the months: this month, from the rows "AI use this month" reads', () => {
  const r = reportFromThisMonth([
    { createdAt: '2026-12-02T10:00:00Z', task: 'askProcess', userId: ASHA, inputTokens: 100, outputTokens: 10, status: 'ok', keySource: 'platform' },
    { createdAt: '2026-12-03T10:00:00Z', task: 'askProcess', userId: ASHA, inputTokens: 50, outputTokens: 0, status: 'provider_error', keySource: 'platform' },
    { createdAt: '2026-11-30T23:59:00Z', task: 'askProcess', userId: ASHA, inputTokens: 999, outputTokens: 0, status: 'ok', keySource: 'platform' },
  ], [{ createdAt: '2026-12-02T09:00:00Z', processId: 'p1', process: 'P', status: 'failed', inputTokens: 10, outputTokens: 0 }], NOW, true);
  assert.equal(r.thisMonthOnly, true);
  assert.equal(r.partial, true);
  assert.deepEqual(r.use.map(u => [u.month, u.calls, u.failed, u.inputTokens]), [['2026-12', 2, 1, 150]]);
  assert.deepEqual(r.readings.map(x => [x.runs, x.failed]), [[1, 1]]);
  assert.deepEqual(byMonth(r, NOW).map(m => m.month), ['2026-12']);
});

test('the in-browser store: an admin only, this workspace only, at most 24 months', async () => {
  const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
  const ws = demo.workspaces[0].id as string;
  const back = (n: number) => firstMonth(new Date(), n).slice(0, 7);
  demo.aiUse = [
    { ...row({ month: back(0) }), workspaceId: ws },
    { ...row({ month: '2020-01' }), workspaceId: ws },
    { ...row({ month: back(0), inputTokens: 77777 }), workspaceId: 'another-workspace' },
  ];
  demo.readingUse = [{ month: back(1), processId: 'p1', process: 'P', runs: 1, failed: 0, inputTokens: 1, outputTokens: 1, workspaceId: ws }];
  const store = createMemoryStore({ demo });
  const r = await store.getAiUseReport(ws, '2020-01-01');
  assert.equal(r.from, back(REPORT_MONTHS - 1));
  assert.deepEqual(r.use.map(u => u.inputTokens), [100], 'this workspace, within 24 months');
  assert.equal(r.readings.length, 1);
  assert.equal((await store.getAiUseReport(ws, `${back(0)}-01`)).readings.length, 0, 'from this month on');
  demo.workspaces[0].role = 'editor';
  await assert.rejects(createMemoryStore({ demo }).getAiUseReport(ws, '2020-01-01'), /admin/i);
});
