// "Calls" in the evidence pack when Save's count and the record's differ (the review chat's walk of 10 December 2026:
// "Recorded at Save: 2 answers" beside "Answered on this call, as the record stands: 1", the second answer a choice
// picked on the call, which is not a question). Block 2 of 10 December 2026 says why in words. Made-up call only.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { callFacts, callNotesTitle, callSourceFacts, callSummary } from '../../domain/meeting/words.ts';
import { historyLine } from '../../domain/questions/answered.ts';
import { CALLS_WORDS } from '../../domain/docs/evidenceCalls.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const TITLE = callNotesTitle('Asha Rao', { day: '9 December 2026', start: '10:00', end: '10:30' });

test('a call whose Save counted a choice as well as an answer says why its two counts differ', async ({ page }) => {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  const question = gold.openQuestions.find((q: { status: string }) => q.status === 'open');
  const summary = historyLine(callSummary('9 December 2026', { answers: 2, kept: 0, left: 0, wanted: 0 }, { notes: TITLE, facts: callFacts(30, ['business']) }), [question.question], 'call');
  await page.evaluate(({ model, KEY, title, fileName, summary, qid }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const w = s.revisions.find((r: { state: string }) => r.state === 'working');
    const at = '2026-12-09T10:31:00.000Z';
    const q = model.openQuestions.find((x: { id: string }) => x.id === qid);
    Object.assign(q, { status: 'answered', answer: 'The AP Clerk (from ans-1: "The AP Clerk does it")', answeredBy: 'u-made-up', answeredAt: at, answeredHow: 'call' });
    w.model = model;
    w.seq = 1;
    s.sources.push({ id: 'src-call', processId: w.processId, key: 'ans-1', title, fileName, format: 'txt', kind: 'Call notes', inferred: false, segmentCount: 1, warnings: [], createdAt: at, archived: false,
      segments: [{ id: 'ans-1:1', sourceId: 'ans-1', kind: 'paragraph', text: 'Made-up note: The AP Clerk does it, and the work is done today.', locator: { lineStart: 1 } }] });
    s.edits.push({ processId: w.processId, revisionId: w.id, seq: 1, origin: 'user', summary, createdAt: at, operations: 2 });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model: gold, KEY, title: TITLE, fileName: callSourceFacts(callFacts(30, ['business']), false), summary, qid: question.id });
  await page.goto(`${processUrl}/documents?doc=evidence`);
  const block = page.locator('section#s-8').getByRole('table', { name: TITLE });
  await expect(block.getByRole('row', { name: /Recorded at Save/ })).toContainText('2 answers');
  await expect(block.getByRole('row', { name: /Answered on this call/ })).toContainText('1');
  await expect(block.getByRole('row', { name: /Why the two answer counts differ/ })).toContainText(CALLS_WORDS.differ(2, 1));
});
