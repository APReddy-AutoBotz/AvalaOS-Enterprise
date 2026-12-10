// Whole calls, scripted (overnight plan, round 2, item 2): made-up calls of 30, 45 and 60 minutes on the invoice sample
// and on the made-up onboarding process, each from the briefing to Save and the evidence pack's "Calls". The AI is a
// stand-in with recorded replies (journey/store/standIns.ts); a reply names its question and its note by their words,
// so it lands only in the reading that sends that note. Where the script makes it possible, measures 1, 2 and 6 are
// worked out from the call's own "Call measure" file and checked against the call replay's thresholds.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { hrModel } from '../../eval/ask/hr/model.ts';
import { noteToSuggestion, readMeasureFile, type MeasureFile } from '../../eval/discovery/call/measures.ts';
import { CALL_THRESHOLDS } from '../../eval/discovery/call/replay.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const onboarding = hrModel();
const FIRST = 'Which is right? Price tolerance: policy is 2% or INR 5,000 (whichever is lower); SAP is configured at 5% with no amount limit.';
const SECOND = 'Which is right? Monthly volume: about 9,000 to 10,000 in recent months versus about 8,500 as the FY 2025-26 average in the SOP.';
const MATCH = 'Who does "Three-way match"?';
const OWNER = 'Who owns this process as a whole?';
const NOTHING = { answers: [] };
const QUIET = { questions: [], wanted: [] };

type Logged = { task: string; answered: boolean };
const standInLog = (page: Page) => page.evaluate(() => (window as unknown as { __avalaStandInLog?: Logged[] }).__avalaStandInLog ?? []);
const reads = async (page: Page) => (await standInLog(page)).filter(c => c.task === 'answerFromNotes').length;
const memory = (page: Page) => page.evaluate(K => JSON.parse(localStorage.getItem(K)!), KEY);
const working = (m: any) => m.revisions.find((r: { state: string }) => r.state === 'working').model;

/** An answer the stand-in gives whenever the reading sends both the question and the note with these words. */
const said = (question: string, note: string, value: string, excerpt = note) =>
  ({ questionId: `@${question}`, value, interface: '', certainty: 'stated', segmentId: `@${note}`, excerpt });

async function withStandIns(context: BrowserContext, r: unknown) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, r);
}

async function processWith(page: Page, model: unknown) {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model, KEY });
  return processUrl;
}

async function prepareCall(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  return call;
}

/** The briefing's choices, then the panel: who is on the call and how long it is planned for. */
async function startPanel(call: Page, minutes: 30 | 45 | 60, people: string[] = ['Process owner or SME']) {
  for (const p of people) await call.getByRole('checkbox', { name: p, exact: true }).check();
  await call.getByRole('button', { name: `${minutes} minutes` }).click();
  await expect(call.getByRole('button', { name: `${minutes} minutes` })).toHaveAttribute('aria-pressed', 'true');
  await call.getByTestId('start-panel').click();
  const panel = call.getByTestId('call-panel');
  await expect(panel).toBeVisible();
  return panel;
}

async function addNote(call: Page, text: string) {
  const box = call.getByRole('textbox', { name: 'Your notes' });
  await box.fill(text);
  await box.press('Enter');
  await expect(call.getByTestId('notes')).toContainText(text);
}

async function readNow(call: Page) {
  const before = await reads(call);
  await call.getByTestId('call-panel').getByRole('button', { name: 'Read now' }).click();
  await expect.poll(() => reads(call), { timeout: 20_000 }).toBeGreaterThan(before);
}

async function endAndReview(call: Page) {
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  return review;
}

/** The call's "Call measure" file: as downloaded, and as the reader for real calls reads it. */
async function measure(call: Page): Promise<{ raw: any; file: MeasureFile }> {
  const [d] = await Promise.all([call.waitForEvent('download'), call.getByTestId('download-measure').click()]);
  const raw = JSON.parse(fs.readFileSync((await d.path())!, 'utf8'));
  const file = readMeasureFile(raw);
  if ('refused' in file) throw new Error(file.refused);
  return { raw, file };
}

/** Save, then the call's block in the evidence pack's "Calls", found by its notes' title. */
async function saveAndOpenCalls(page: Page, call: Page, processUrl: string, saved: RegExp | string) {
  await call.getByTestId('call-review').getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText(saved);
  const source = (await memory(call)).sources.at(-1);
  await page.goto(`${processUrl}/documents?doc=evidence`);
  // Two calls saved within one minute carry the same title (its times are to the minute), so the last block with it.
  const block = page.locator('section#s-8').getByRole('table', { name: source.title }).last();
  await expect(block).toBeVisible();
  return { block, source };
}
const row = (block: ReturnType<Page['locator']>, name: RegExp) => block.getByRole('row', { name });

test('30 minutes on the invoice sample: a note answers "Ask next", which moves on; measures 1 and 6 from the call\'s own file', async ({ page, context }) => {
  test.setTimeout(180_000);
  const tolerance = said('Price tolerance', 'The policy is right', 'The policy: 2% or INR 5,000', 'The policy is right: 2% or INR 5,000');
  const match = said(MATCH, 'The AP Clerk does the three-way match', 'AP Clerk', 'The AP Clerk does the three-way match');
  await withStandIns(context, { answerFromNotes: Array(12).fill({ answers: [tolerance, match] }), discoveryQuestions: Array(12).fill(QUIET) });
  const processUrl = await processWith(page, gold);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call, 30);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);

  await addNote(call, 'The policy is right: 2% or INR 5,000, whichever is lower.');
  await expect(panel.getByTestId('ask-next-question')).toHaveText(SECOND, { timeout: 20_000 });
  await addNote(call, 'The AP Clerk does the three-way match every morning.');
  await readNow(call);
  await expect(panel.getByTestId('found')).toContainText(`May answer: ${MATCH}`);
  await panel.getByTestId('asked').click();
  await expect(panel.getByTestId('asked-list')).toContainText(SECOND);

  const review = await endAndReview(call);
  await expect(review.getByTestId('review-choose')).toContainText('Price tolerance');
  await expect(review.getByTestId('review-answers')).toContainText(MATCH);

  // Measure 6: from each note after which "Ask next" changed, the seconds to the change; measure 1: the question the
  // first note answered is never suggested again after it.
  const { raw, file } = await measure(call);
  const times = noteToSuggestion(file);
  expect(times.length).toBeGreaterThanOrEqual(1);
  for (const t of times) expect(t).toBeLessThanOrEqual(CALL_THRESHOLDS.medianSeconds);
  const firstShown = raw.suggestions[0];
  expect(firstShown).toMatchObject({ notesBefore: 0 });
  expect(raw.suggestions.filter((x: { question: string; notesBefore: number }) => x.question === firstShown.question && x.notesBefore >= 1)).toEqual([]);

  const { block } = await saveAndOpenCalls(page, call, processUrl, 'Saved: 1 answer recorded');
  await expect(row(block, /Planned, and who took part/)).toContainText('30 minutes planned, with Process owner or SME');
  await expect(row(block, /Recorded at Save/)).toContainText('1 answer, ');
  await expect(row(block, /Answered on this call/)).toContainText('1');
});

test('45 minutes on the invoice sample: a question raised from a note is held, then answered, never suggested before it', async ({ page, context }) => {
  test.setTimeout(180_000);
  const raised = { segmentId: '@Price exceptions are sent on', excerpt: 'Price exceptions are sent on for a decision', pattern: 'who_handles', about: '', question: 'Who decides on a price exception?', whyItMatters: 'It decides who the exception goes to.' };
  const answer = said('Who decides on a price exception', 'The finance controller decides', 'The finance controller', 'The finance controller decides price exceptions');
  await withStandIns(context, { answerFromNotes: Array(12).fill({ answers: [answer] }), discoveryQuestions: [{ questions: [raised], wanted: [] }, ...Array(11).fill(QUIET)] });
  const processUrl = await processWith(page, gold);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call, 45);

  await addNote(call, 'Price exceptions are sent on for a decision.');
  await expect(panel.getByTestId('raised')).toContainText('Who decides on a price exception?', { timeout: 20_000 });
  await addNote(call, 'The finance controller decides price exceptions above the tolerance.');
  await readNow(call);

  const review = await endAndReview(call);
  await expect(review.getByTestId('review-answers')).toContainText('Who decides on a price exception?');
  // Measure 2: the raised question was not suggested before the note that answers it (it was held, then answered).
  const { raw } = await measure(call);
  expect(raw.counts.raised).toBeGreaterThanOrEqual(1);
  expect(raw.suggestions.filter((x: { from: string; notesBefore: number }) => x.from === 'raised' && x.notesBefore < 2)).toEqual([]);

  const { block } = await saveAndOpenCalls(page, call, processUrl, 'Saved: 1 answer recorded');
  await expect(row(block, /Planned, and who took part/)).toContainText('45 minutes planned, with Process owner or SME');
  await expect(row(block, /Recorded at Save/)).toContainText('1 answer, ');
});

test('60 minutes on the invoice sample: a question left with someone and a wish kept, both recorded at Save', async ({ page, context }) => {
  test.setTimeout(180_000);
  const wish = 'In future the system should match the invoices on its own';
  await withStandIns(context, { answerFromNotes: Array(12).fill(NOTHING), discoveryQuestions: [{ questions: [], wanted: [{ segmentId: `@${wish}`, excerpt: wish }] }, ...Array(11).fill(QUIET)] });
  const processUrl = await processWith(page, gold);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call, 60, ['Process owner or SME', 'Finance or controls']);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);
  await panel.getByRole('button', { name: 'Someone else knows' }).click();
  await panel.getByLabel('Who knows?').fill('Meera');
  await panel.getByRole('button', { name: 'Leave it with them' }).click();
  await expect(panel.getByTestId('ask-next-question')).not.toHaveText(FIRST);
  await addNote(call, `${wish}, without the clerk.`);
  await expect.poll(async () => (await standInLog(call)).filter(c => c.task === 'discoveryQuestions').length, { timeout: 20_000 }).toBeGreaterThan(0);

  const review = await endAndReview(call);
  await expect(review.getByTestId('review-left')).toContainText('Meera');
  await review.getByTestId('review-wanted').getByRole('checkbox').first().check();
  const { block } = await saveAndOpenCalls(page, call, processUrl, '1 left with someone');
  await expect(row(block, /Planned, and who took part/)).toContainText('60 minutes planned, with Process owner or SME and Finance or controls');
  await expect(row(block, /Recorded at Save/)).toContainText('1 left with someone, 1 change wanted kept');
  // As the pack is built today: a question left with someone is tied to a call only by an answer's time, and this
  // call recorded no answer, so the row says it cannot be told (CALLS_WORDS.notTold). Reported for the owner.
  await expect(row(block, /Left with someone on this call/)).toContainText('Cannot be told from the record');
});

test('30 minutes on onboarding: a task\'s owner given for the process\'s is listed unticked; Save records nothing but the facts', async ({ page, context }) => {
  test.setTimeout(180_000);
  const trap = said(OWNER, 'The HR coordinator owns scheduling', 'The HR coordinator', 'The HR coordinator owns scheduling the orientation meetings');
  await withStandIns(context, { answerFromNotes: Array(12).fill({ answers: [trap] }), discoveryQuestions: Array(12).fill(QUIET) });
  const processUrl = await processWith(page, onboarding);
  const call = await prepareCall(page, processUrl);
  await startPanel(call, 30);
  await addNote(call, 'The HR coordinator owns scheduling the orientation meetings and books the rooms.');
  await expect.poll(() => reads(call), { timeout: 20_000 }).toBeGreaterThan(0);

  const review = await endAndReview(call);
  const entry = review.getByTestId('review-answers').locator('li').filter({ hasText: OWNER });
  await expect(entry.getByTestId('check-whole')).toBeVisible();
  await expect(entry.getByRole('checkbox')).not.toBeChecked();
  const before = working(await memory(call));
  const { block } = await saveAndOpenCalls(page, call, processUrl, 'Saved: your notes are kept as a source.');
  expect(working(await memory(page)).meta.owner).toEqual(before.meta.owner);
  await expect(row(block, /Planned, and who took part/)).toContainText('30 minutes planned, with Process owner or SME');
  await expect(row(block, /Recorded at Save/)).toContainText('Nothing in the process; the notes were kept as a source');
});

test('45 minutes on onboarding: a figure the end reading finds is recorded on its question, by call', async ({ page, context }) => {
  test.setTimeout(180_000);
  const starters = said('How many people start each month', 'Thirty in a quiet month', 'Thirty in a quiet month, sixty when the graduates join', 'Thirty in a quiet month, sixty when the graduates join');
  await withStandIns(context, { answerFromNotes: Array(12).fill({ answers: [starters] }), discoveryQuestions: Array(12).fill(QUIET) });
  const processUrl = await processWith(page, onboarding);
  const call = await prepareCall(page, processUrl);
  await startPanel(call, 45);
  await addNote(call, 'Thirty in a quiet month, sixty when the graduates join.');

  const review = await endAndReview(call);
  const entry = review.getByTestId('review-answers').locator('li').filter({ hasText: 'How many people start each month?' });
  await expect(entry.getByRole('checkbox')).toBeChecked();
  const { block } = await saveAndOpenCalls(page, call, processUrl, 'Saved: 1 answer recorded');
  const q = working(await memory(page)).openQuestions.find((x: { question: string }) => x.question === 'How many people start each month?');
  expect(q).toMatchObject({ status: 'answered', answeredHow: 'call' });
  expect(q.answer).toContain('Thirty in a quiet month');
  await expect(row(block, /Planned, and who took part/)).toContainText('45 minutes planned, with Process owner or SME');
  await expect(row(block, /Answered on this call/)).toContainText('1');
});

test('60 minutes on onboarding with two kinds of people: Skip, Asked and the list followed; the facts name both kinds', async ({ page, context }) => {
  test.setTimeout(180_000);
  await withStandIns(context, { answerFromNotes: Array(12).fill(NOTHING), discoveryQuestions: Array(12).fill(QUIET) });
  const processUrl = await processWith(page, onboarding);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call, 60, ['Process owner or SME', 'IT or application owner']);
  const ask = panel.getByTestId('ask-next-question');
  const one = (await ask.textContent())!.trim();
  await panel.getByRole('button', { name: 'Skip' }).click();
  await expect(ask).not.toHaveText(one);
  const two = (await ask.textContent())!.trim();
  await panel.getByTestId('asked').click();
  await expect(panel.getByTestId('asked-list')).toContainText(two);
  await addNote(call, 'The IT service desk needs the request five working days before the start date.');
  await expect.poll(() => reads(call), { timeout: 20_000 }).toBeGreaterThan(0);

  const review = await endAndReview(call);
  await expect(review.getByTestId('review-line')).toHaveText('Nothing to tick: your notes did not answer or raise anything. Save keeps your notes with the process.');
  const { block } = await saveAndOpenCalls(page, call, processUrl, 'Saved: your notes are kept as a source.');
  await expect(row(block, /Planned, and who took part/)).toContainText('60 minutes planned, with Process owner or SME and IT or application owner');
});

test('two calls on one process, one after the other: each is its own block in "Calls", with its own facts and what it recorded', async ({ page, context }) => {
  test.setTimeout(240_000);
  const match = said(MATCH, 'The AP Clerk does the three-way match', 'AP Clerk', 'The AP Clerk does the three-way match');
  await withStandIns(context, { answerFromNotes: Array(20).fill({ answers: [match] }), discoveryQuestions: Array(20).fill(QUIET) });
  const processUrl = await processWith(page, gold);

  let call = await prepareCall(page, processUrl);
  await startPanel(call, 30);
  await addNote(call, 'The AP Clerk does the three-way match every morning.');
  await endAndReview(call);
  const first = await saveAndOpenCalls(page, call, processUrl, 'Saved: 1 answer recorded');
  await call.close();

  call = await prepareCall(page, processUrl);
  await startPanel(call, 45, ['IT or application owner']);
  await addNote(call, 'SAP holds the invoices once they are posted.');
  await endAndReview(call);
  const second = await saveAndOpenCalls(page, call, processUrl, 'Saved: your notes are kept as a source.');
  expect(second.source.key).not.toBe(first.source.key);

  await expect(page.locator('section#s-8').getByRole('table')).toHaveCount(2);
  // Each block found by what it holds: two calls saved within one minute carry the same title.
  const one = page.locator('section#s-8').getByRole('table').filter({ hasText: '30 minutes planned' });
  const two = page.locator('section#s-8').getByRole('table').filter({ hasText: '45 minutes planned' });
  await expect(one).toHaveCount(1);
  await expect(two).toHaveCount(1);
  await expect(one).toHaveAccessibleName(first.source.title);
  await expect(two).toHaveAccessibleName(second.source.title);
  await expect(row(one, /Planned, and who took part/)).toContainText('30 minutes planned, with Process owner or SME');
  await expect(row(one, /Recorded at Save/)).toContainText('1 answer, ');
  await expect(row(two, /Planned, and who took part/)).toContainText('45 minutes planned, with IT or application owner');
  await expect(row(two, /Recorded at Save/)).toContainText('Nothing in the process; the notes were kept as a source');
});

test('more than 60 questions, to Save: "Read the other N" finds an answer the end did not read, and Save records it', async ({ page, context }) => {
  test.setTimeout(240_000);
  const topics = ['freight', 'rebates', 'duty', 'retention', 'escrow', 'royalties', 'samples', 'consignment', 'warranty', 'insurance'];
  const many = { ...gold, openQuestions: [...gold.openQuestions, ...Array.from({ length: 70 }, (_, i) => ({ id: `q-many-${i + 1}`, target: { kind: 'meta', field: 'flow' }, question: `How are ${topics[i % 10]} charges of kind ${i + 1} approved in batch ${Math.floor(i / 10) + 1}?`, whyItMatters: 'Asked in a made-up test.', owner: null, status: 'open' }))] };
  const found = said('kind 70 approved', 'Freight is approved by the buyer', 'The buyer');
  await withStandIns(context, { answerFromNotes: Array(12).fill({ answers: [found] }), discoveryQuestions: Array(8).fill(QUIET) });
  const processUrl = await processWith(page, many);
  const call = await prepareCall(page, processUrl);
  await startPanel(call, 30);
  await addNote(call, 'Freight is approved by the buyer.');
  const review = await endAndReview(call);
  await review.getByTestId('read-rest').click();
  await expect(review.getByTestId('review-answers')).toContainText('The buyer', { timeout: 20_000 });
  const { block } = await saveAndOpenCalls(page, call, processUrl, 'Saved: 1 answer recorded');
  expect(working(await memory(page)).openQuestions.find((q: { id: string }) => q.id === 'q-many-70')).toMatchObject({ status: 'answered', answeredHow: 'call' });
  await expect(row(block, /Recorded at Save/)).toContainText('1 answer, ');
});

test('the cap reached, to Save: no reading during the call, the end still reads, and "Calls" keeps the facts', async ({ page, context }) => {
  test.setTimeout(240_000);
  const match = said(MATCH, 'The AP Clerk does the three-way match', 'AP Clerk', 'The AP Clerk does the three-way match');
  await withStandIns(context, { answerFromNotes: Array(12).fill({ answers: [match] }), discoveryQuestions: Array(8).fill(QUIET) });
  const processUrl = await processWith(page, gold);
  const call = await prepareCall(page, processUrl);
  await startPanel(call, 30);
  await addNote(call, 'Invoices arrive by email.');
  await call.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('avala:call:'))!;
    const s = JSON.parse(localStorage.getItem(key)!);
    s.use = { tokens: 140_000, calls: 10 };
    s.changedAt = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(s));
  });
  await call.reload();
  await call.getByRole('button', { name: 'Continue' }).click();
  const panel = call.getByTestId('call-panel');
  await expect(panel.getByTestId('panel-line')).toContainText('This call has used its share of AI for reading during the call.');
  await addNote(call, 'The AP Clerk does the three-way match every morning.');
  await call.waitForTimeout(6_000);
  expect(await reads(call)).toBe(0);

  const review = await endAndReview(call);
  expect(await reads(call)).toBeGreaterThan(0);
  await expect(review.getByTestId('review-answers')).toContainText(MATCH);
  const { block } = await saveAndOpenCalls(page, call, processUrl, 'Saved: 1 answer recorded');
  await expect(row(block, /Planned, and who took part/)).toContainText('30 minutes planned, with Process owner or SME');
  await expect(row(block, /Recorded at Save/)).toContainText('1 answer, ');
});

test('a call open in two tabs: notes typed in either are shown in both, read at End and saved in one source', async ({ page, context }) => {
  test.setTimeout(240_000);
  await withStandIns(context, { answerFromNotes: Array(12).fill(NOTHING), discoveryQuestions: Array(12).fill(QUIET) });
  const processUrl = await processWith(page, gold);
  const one = await prepareCall(page, processUrl);
  await startPanel(one, 30);
  await addNote(one, 'Invoices arrive by email to the shared mailbox.');

  // The same call in a second tab of this browser: "not finished", Continue, and both notes are there.
  const two = await context.newPage();
  await two.goto(one.url());
  await expect(two.getByTestId('call-unfinished')).toBeVisible();
  await two.getByRole('button', { name: 'Continue' }).click();
  await expect(two.getByTestId('notes')).toContainText('Invoices arrive by email to the shared mailbox.');
  await addNote(two, 'The clerk scans paper invoices on Mondays.');
  // The first tab shows the note typed in the second.
  await expect(one.getByTestId('notes')).toContainText('The clerk scans paper invoices on Mondays.', { timeout: 10_000 });
  await addNote(one, 'Exceptions go to the team lead.');

  await endAndReview(one);
  const { source } = await saveAndOpenCalls(page, one, processUrl, 'Saved: your notes are kept as a source.');
  const texts = source.segments.map((s: { text: string }) => s.text);
  expect(texts).toEqual(expect.arrayContaining(['Invoices arrive by email to the shared mailbox.', 'The clerk scans paper invoices on Mondays.', 'Exceptions go to the team lead.']));
  expect(texts).toHaveLength(3);
});
