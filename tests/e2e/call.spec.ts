// A call with the people who know (package C, C3b; plans `claude/package-c-plan-26-nov.md`, revision 2, section 8.3,
// and `claude/package-c-c3-plan-28-nov.md`, section 6). "Prepare a call" opens the briefing in a window of its own;
// the panel suggests what to ask next from the list and from the notes; End reads the notes once more; Save writes one
// "Call notes" source and one edit. The readings are recorded replies (journey/store/standIns.ts), and the call is
// kept on this device only: nothing is written to the store before Save.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { approveFirst, signInAndCreateProcess } from './helpers.ts';
import { SENT_LINE } from '../../domain/ai/sentLine.ts';
import { PLATFORM_UNAVAILABLE } from '../../domain/ai/refused.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const NOTE = 'The AP Clerk does the three-way match every morning.';
const FOUND = { questionId: 'q:5', value: 'AP Clerk', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'The AP Clerk does the three-way match' };
// The first reading finds who does the match (question 5 of the first reading: the list in its order); later ones find nothing.
const replies = { answerFromNotes: [{ answers: [FOUND] }, { answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] };
const FIRST = 'Which is right? Price tolerance: policy is 2% or INR 5,000 (whichever is lower); SAP is configured at 5% with no amount limit.';
const SECOND = 'Which is right? Monthly volume: about 9,000 to 10,000 in recent months versus about 8,500 as the FY 2025-26 average in the SOP.';
const THIRD = 'Is the work done today?';
const MATCH = 'Who does "Three-way match"?';

type Logged = { task: string; answered: boolean; said?: string[] };
const standInLog = (page: Page) => page.evaluate(() => (window as unknown as { __avalaStandInLog?: Logged[] }).__avalaStandInLog ?? []);
const memory = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!), KEY);
/** What the store holds that a call could write: the sources, the revisions and the edits. */
const written = async (page: Page) => { const m = await memory(page); return JSON.stringify({ sources: m.sources, revisions: m.revisions, edits: m.edits }); };
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('avala:call:')));

async function withStandIns(context: BrowserContext, r: unknown) {
  // On the context, so the call's own window gets them too.
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, r);
}

/** A process holding the sample record, as an editor; Closing the gaps open on Assessment. */
async function processWithRecord(page: Page, role: 'admin' | 'viewer' = 'admin', model: unknown = gold) {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY, role }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    s.workspaces[0].role = role;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold: model, KEY, role });
  return processUrl;
}

/** "Prepare a call" in Closing the gaps: the call's own window. */
async function prepareCall(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.waitForURL(/\/call$/); // a new window has no address for a moment
  // Under the journey's own prefix (none here), not the page's address (review chat, 29 November 2026).
  expect(new URL(call.url()).pathname).toMatch(/^\/process\/[0-9a-f-]{36}\/call$/);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  return call;
}

async function startPanel(call: Page) {
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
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

/**
 * Downloads the "Call measure" from the page and reads it: numbers only, so it must hold no note's words, no question,
 * no name and no email address (tranche 3, domain/meeting/measure.ts).
 */
async function measureFile(call: Page): Promise<any> {
  const [file] = await Promise.all([call.waitForEvent('download'), call.getByTestId('download-measure').click()]);
  expect(file.suggestedFilename()).toMatch(/^call-measure-\d{4}-\d{2}-\d{2}\.json$/);
  const text = fs.readFileSync((await file.path())!, 'utf8');
  for (const never of [NOTE, MATCH, FIRST, SECOND, THIRD, 'Meera', '@', 'item:', 'said:']) expect(text).not.toContain(never);
  return JSON.parse(text);
}

test('the briefing: for each kind of person and length, in order, with the agenda holding the questions only', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);

  await expect(call.getByRole('heading', { level: 1 })).toHaveText(/^Prepare a call about /);
  await expect(call.getByTestId('briefing-standing')).toContainText('steps,');
  await expect(call.getByTestId('briefing-open')).toContainText('where the sources disagree');
  // Nothing to start until someone is on the call.
  await expect(call.getByTestId('start-panel')).toBeDisabled();

  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await expect(call.getByRole('button', { name: '30 minutes' })).toHaveAttribute('aria-pressed', 'true');
  await expect(call.getByRole('heading', { name: 'For this call (8)' })).toBeVisible();
  await expect(call.getByRole('heading', { name: 'If there is time (6)' })).toBeVisible();
  await expect(call.getByTestId('briefing-item').first()).toContainText(FIRST);
  await call.getByRole('button', { name: '45 minutes' }).click();
  await expect(call.getByRole('heading', { name: 'For this call (13)' })).toBeVisible();
  // The sample's figure question Discovery gives no card ("How long does a non-PO invoice take to handle?") is on the list too.
  await expect(call.getByRole('heading', { name: 'If there is time (1)' })).toBeVisible();
  await expect(call.getByTestId('briefing-item').last()).toContainText('How long does a non-PO invoice take to handle?');
  await call.getByRole('button', { name: '30 minutes' }).click();

  // Copy the agenda: the questions, numbered, and nothing of why or where from.
  await call.getByRole('button', { name: 'Copy the agenda' }).click();
  await expect(call.getByRole('status').filter({ hasText: 'Copied: 14 questions' })).toBeVisible();
  const agenda = await call.evaluate(() => navigator.clipboard.readText());
  expect(agenda.split('\n')[0]).toBe(`1. ${FIRST}`);
  expect(agenda).toContain(`5. ${MATCH}`);
  expect(agenda).toContain('If there is time:');
  expect(agenda).not.toMatch(/Why it matters|From the record|Who can answer/);

  // The other kinds of person.
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).uncheck();
  await call.getByRole('checkbox', { name: 'IT or application owner', exact: true }).check();
  await expect(call.getByRole('heading', { name: 'For this call (4)' })).toBeVisible();
  await call.getByRole('checkbox', { name: 'IT or application owner', exact: true }).uncheck();
  await call.getByRole('checkbox', { name: 'Finance or controls', exact: true }).check();
  await expect(call.getByRole('heading', { name: 'For this call (1)' })).toBeVisible();
  // Nothing was sent to the AI, and nothing kept.
  expect(await standInLog(call)).toEqual([]);
  expect(await kept(call)).toEqual([]);
});

test('a whole call: notes, a reading, Ask next, the end reading and the review; Save writes one source and one edit', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const before = await written(call);
  const sourcesBefore = (await memory(call)).sources.length;
  const panel = await startPanel(call);

  await expect(panel.getByTestId('private-line')).toBeVisible();
  await panel.getByTestId('private-line').getByRole('button', { name: 'Got it' }).click();
  await expect(panel.getByTestId('private-line')).toHaveCount(0);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);
  // #311's follow-up: the line under the notes box, read out with it, while the notes are read.
  await expect(call.getByRole('textbox', { name: 'Your notes' })).toHaveAccessibleDescription(SENT_LINE);

  // A note is read within the minute: who does the match is found in it.
  await addNote(call, NOTE);
  await expect.poll(async () => (await standInLog(call)).filter(c => c.task === 'answerFromNotes').length, { timeout: 20_000 }).toBeGreaterThan(0);
  const found = panel.getByTestId('found');
  await expect(found).toContainText(`May answer: ${MATCH}`);
  await expect(found).toContainText('Stated in your notes');
  await expect(panel.getByTestId('read-status')).toContainText('Read at');

  // Asked, Skip, Someone else knows.
  await panel.getByTestId('asked').click();
  await expect(panel.getByTestId('asked-list')).toContainText(FIRST);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(SECOND);
  await panel.getByRole('button', { name: 'Skip' }).click();
  await expect(panel.getByTestId('ask-next-question')).toHaveText(THIRD);
  await panel.getByRole('button', { name: 'Someone else knows' }).click();
  await panel.getByLabel('Who knows?').fill('Meera');
  await panel.getByRole('button', { name: 'Leave it with them' }).click();
  await expect(panel.getByTestId('ask-next-question')).not.toHaveText(THIRD);

  // Nothing is written to the store during the call; the call is kept on this device.
  expect(await written(call)).toBe(before);
  expect(await kept(call)).toHaveLength(1);

  // A reload keeps the call: Continue opens it where it was. The window's own question, if the browser asks it, is accepted.
  call.once('dialog', d => void d.accept());
  await call.reload();
  await expect(call.getByTestId('call-unfinished')).toContainText('was not finished');
  await call.getByRole('button', { name: 'Continue' }).click();
  await expect(call.getByTestId('notes')).toContainText(NOTE);
  await expect(call.getByTestId('asked-list')).toContainText(FIRST);

  // End: the notes are read once more, then the review.
  const reads = (await standInLog(call)).filter(c => c.task === 'answerFromNotes').length;
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  expect((await standInLog(call)).filter(c => c.task === 'answerFromNotes').length).toBeGreaterThan(reads);
  await expect(review.getByTestId('review-answers')).toContainText(MATCH);
  await expect(review.getByTestId('review-answers').getByRole('checkbox').first()).toBeChecked();
  await expect(review.getByTestId('review-left')).toContainText('Meera');
  await expect(review.getByTestId('notes-kept')).toContainText('Call notes');
  expect(await written(call)).toBe(before);

  // The "Call measure" from the review (tranche 3): numbers only, as the review stands; nothing is written.
  const fromReview = await measureFile(call);
  expect(fromReview.review).toMatchObject({ ticked: 1, leftWithSomeone: 1, saved: false });
  expect(fromReview.review.answersFound).toBeGreaterThanOrEqual(1);
  expect(fromReview.counts).toMatchObject({ asked: 1, skipped: 1, leftWithSomeone: 1 });
  expect(fromReview.suggestions.length).toBeGreaterThanOrEqual(3);
  expect(fromReview.suggestions[0]).toMatchObject({ n: 1, from: 'list', asked: true, sinceNoteSeconds: null, notesBefore: 0 });
  expect(fromReview.suggestions[0].question).toMatch(/^[a-z]+ #1$/);
  expect(fromReview.notes).toMatchObject({ count: 1 });
  expect(await written(call)).toBe(before);

  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: 1 answer recorded, 1 left with someone.');
  // And after Save, with the ticks saved.
  expect((await measureFile(call)).review).toMatchObject({ ticked: 1, saved: true });

  // One source, the call's notes; one edit, with History's line; the role recorded on the match; the call forgotten.
  const after = await memory(call);
  expect(after.sources.length).toBe(sourcesBefore + 1);
  const source = after.sources.at(-1);
  // Readiness plan 3.1 and 3.2 (owner, 6 December 2026): the title as before; History's line keeps the length
  // planned and the kinds of people, and names the notes.
  expect(source.title).toMatch(/^Call notes.*, \d{2}:\d{2} to \d{2}:\d{2}$/);
  expect(source.segments.map((s: { text: string }) => s.text)).toEqual([NOTE]);
  const editsBefore = JSON.parse(before).edits.length;
  expect(after.edits.length).toBe(editsBefore + 1);
  expect(after.edits.at(-1).summary).toMatch(/^Call of [^(]+\(30 minutes planned, with Process owner or SME\): /);
  expect(after.edits.at(-1).summary).toContain(`Notes kept as "${source.title}"`);
  const model = after.revisions.find((r: { state: string }) => r.state === 'working').model;
  const clerk = model.roles.find((r: { name: string }) => r.name === 'AP Clerk').id;
  expect(model.steps.find((s: { id: string }) => s.id === 's-match').roleIds).toContain(clerk);
  expect(await kept(call)).toEqual([]);

  // The evidence pack's "Calls" (readiness plan 3.3, tranche 2): one block for the call, read from its notes' title,
  // History's line for its Save, and who, when and how on what it recorded. "Questions answered" keeps section 7.
  await page.goto(`${processUrl}/documents?doc=evidence`);
  const calls = page.locator('section#s-8');
  await expect(calls.getByRole('heading', { name: /Calls/ })).toBeVisible();
  await expect(calls).toContainText('section 7');
  await expect(page.locator('section#s-7').getByRole('heading', { name: /Questions answered/ })).toBeVisible();
  const block = calls.getByRole('table', { name: source.title });
  await expect(block.getByRole('row', { name: /^When/ })).toContainText(/\d{2}:\d{2} to \d{2}:\d{2} \(\d+ minutes?\)/);
  await expect(block.getByRole('row', { name: /Planned, and who took part/ })).toContainText('30 minutes planned, with Process owner or SME');
  await expect(block.getByRole('row', { name: /Recorded at Save/ })).toContainText('1 answer, ');
  await expect(block.getByRole('row', { name: /Answered on this call/ })).toContainText('1');
  await expect(block.getByRole('row', { name: /Left with someone on this call/ })).toContainText('1');
});

test('the review: a time with its unit, the change expected picked with its own field, and Save says what it recorded', async ({ page, context }) => {
  test.setTimeout(150_000);
  // Preview walk, 28 November 2026: "Do you expect the process to change …?" came with nothing to pick, and "40" with no unit.
  const said = 'We expect a minor change to approvals next quarter, and each case takes about 40 minutes.';
  await withStandIns(context, {
    answerFromNotes: [{ answers: [
      { questionId: 'q:8', value: '40', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'each case takes about 40 minutes' },
      { questionId: 'q:9', value: 'A minor change to approvals', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'We expect a minor change to approvals next quarter' },
    ] }, { answers: [] }],
    discoveryQuestions: [{ questions: [], wanted: [] }],
  });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call);
  await addNote(call, said);
  await expect(panel.getByTestId('found')).toContainText('This would record: 40 minutes', { timeout: 20_000 });

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  const answers = review.getByTestId('review-answers');
  await expect(answers).toContainText('This will record: 40 minutes');
  await expect(answers).toContainText("Recorded in the assessment's inputs, which keep no quote");
  const choose = review.getByTestId('review-choose');
  // The sample records neither half, and its steps use applications: one card asks both, each under its own heading.
  await expect(choose).toContainText('Do you expect the process, or the applications it uses, to change in the next six months?');
  await choose.getByTestId('review-field').getByRole('group', { name: 'The process' }).getByLabel('Minor changes').check();
  await expect(review.getByTestId('notes-kept')).toContainText('recorded without a quote');

  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: 2 answers recorded.');
  const model = (await memory(call)).revisions.find((r: { state: string }) => r.state === 'working').model;
  expect(model.meta.profile.processChange.value).toBe('minor');
  const time = model.meta.metrics.find((x: { kind: string; appliesTo: string }) => x.kind === 'handling_time' && x.appliesTo === 'process');
  expect([time.value, time.unit]).toEqual([40, 'minutes']);
});

test('What you want to change: noticed in the notes, listed in the review not ticked, kept on Save in The brief only', async ({ page, context }) => {
  test.setTimeout(150_000);
  const wish = 'In future the system should match the invoices on its own';
  await withStandIns(context, {
    answerFromNotes: [{ answers: [] }],
    discoveryQuestions: [{ questions: [], wanted: [{ segmentId: 'n:1', excerpt: wish }] }, { questions: [], wanted: [] }],
  });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  await startPanel(call);
  await addNote(call, `${wish}, without the clerk.`);
  await expect.poll(async () => (await standInLog(call)).filter(c => c.task === 'discoveryQuestions').length, { timeout: 20_000 }).toBeGreaterThan(0);
  const before = (await memory(call)).revisions.find((r: { state: string }) => r.state === 'working').model;

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  const wanted = review.getByTestId('review-wanted');
  await expect(wanted).toContainText('What you want to change (1)');
  await expect(wanted).toContainText(wish);
  const box = wanted.getByRole('checkbox');
  await expect(box).not.toBeChecked();
  await box.check();
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: 1 change you want kept.');

  const after = (await memory(call)).revisions.find((r: { state: string }) => r.state === 'working').model;
  expect(after.meta.wanted.at(-1).statement).toBe(wish);
  // Never the work done today: the steps, rules and flows are as they were.
  expect([after.steps, after.rules, after.flows]).toEqual([before.steps, before.rules, before.flows]);
});

// Guide note 12 (owner, 1 December 2026): a wish typed after the last reading, then End at once, still reaches the review.
test('a wish typed after the last reading and End at once: the end reads it for what you want to change', async ({ page, context }) => {
  test.setTimeout(150_000);
  const wish = 'In future the system should match the invoices on its own';
  await withStandIns(context, {
    answerFromNotes: [{ answers: [] }],
    discoveryQuestions: [{ questions: [], wanted: [] }, { questions: [], wanted: [{ segmentId: 'n:2', excerpt: wish }] }],
  });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  await startPanel(call);
  await addNote(call, 'Invoices arrive by email.');
  await expect.poll(async () => (await standInLog(call)).filter(c => c.task === 'discoveryQuestions').length, { timeout: 20_000 }).toBe(1);
  await addNote(call, `${wish}, without the clerk.`);

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  const noticing = (await standInLog(call)).filter(c => c.task === 'discoveryQuestions');
  expect(noticing).toHaveLength(2);
  expect(noticing[1]!.said!.join(' ')).toContain(wish);
  await expect(review.getByTestId('review-wanted')).toContainText(wish);
  await expect(review.getByTestId('end-notice-failed')).toHaveCount(0);
});

// The owner's question answered from a note about one task (plan `claude/whole-process-check-plan-1-dec.md`, owner,
// 1 December 2026): "Found in your notes" shows "Check this one", words only; what the panel counts does not change.
const OWNER_Q = 'Who owns this process as a whole?';
const noOwner = { ...gold, meta: { ...gold.meta, owner: { value: null, status: 'unknown', sources: [] } } };
for (const [note, quote, line] of [
  ['The HR coordinator owns scheduling the orientation meetings and books them within three working days.', 'The HR coordinator owns scheduling the orientation meetings', true],
  ['Priya owns the onboarding process end to end.', 'Priya owns the onboarding process end to end', false],
] as const) {
  test(`the panel's "Found in your notes" for the owner: ${line ? 'a task\'s owner shows "Check this one"' : 'the process\'s owner shows no line'}; the count is the same`, async ({ page, context }) => {
    test.setTimeout(150_000);
    const owner = { questionId: `@${OWNER_Q}`, value: quote.split(' owns')[0], interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: quote };
    await withStandIns(context, { answerFromNotes: [{ answers: [owner] }, { answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] });
    const processUrl = await processWithRecord(page, 'admin', noOwner);
    const call = await prepareCall(page, processUrl);
    await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
    // The owner's question first, so the first reading reads it.
    for (let i = 0; i < 20 && !(await call.getByTestId('briefing-item').first().textContent())?.includes(OWNER_Q); i++) {
      await call.getByTestId('briefing-item').first().getByRole('button', { name: 'Leave out' }).click();
    }
    await expect(call.getByTestId('briefing-item').first()).toContainText(OWNER_Q);
    await call.getByTestId('start-panel').click();
    const panel = call.getByTestId('call-panel');
    await addNote(call, note);
    const found = panel.getByTestId('found');
    await expect(found).toContainText(`May answer: ${OWNER_Q}`, { timeout: 20_000 });
    await expect(found).toContainText('Stated in your notes');
    await expect(found.getByTestId('check-whole')).toHaveCount(line ? 1 : 0);
    if (line) await expect(found.getByTestId('check-whole')).toHaveText('Check this one: the note may be about one task, not the whole process.');
    // Counted as answered either way: it is not suggested next.
    await expect(panel.getByTestId('ask-next-question')).not.toHaveText(OWNER_Q);
  });
}

test('"Prepare a call" in Discovery\'s "Where discovery stands" opens the same call window', async ({ page, context }) => {
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: 'Discovery' }).click();
  const discovery = panel.getByTestId('discovery');
  await discovery.getByRole('button', { name: 'Where discovery stands' }).click();
  const summary = discovery.getByTestId('discovery-summary');
  await expect(summary.getByTestId('discovery-prepare-call')).toContainText('Ask the people who know in a call');
  const [call] = await Promise.all([page.waitForEvent('popup'), summary.getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.waitForURL(/\/call$/); // a new window has no address for a moment
  expect(new URL(call.url()).pathname).toMatch(/^\/process\/[0-9a-f-]{36}\/call$/);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
});

test('"Prepare a call" from Discovery run on My work opens the call, not My work (review chat, 29 November 2026)', async ({ page, context }) => {
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  const id = processUrl.split('/process/')[1]!;
  const name = (await memory(page)).processes.find((p: { id: string }) => p.id === id).name;
  await page.goto('/work');
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByLabel('Asking about').selectOption({ label: name });
  await panel.getByRole('tab', { name: 'Discovery' }).click();
  const discovery = panel.getByTestId('discovery');
  await discovery.getByRole('button', { name: 'Where discovery stands' }).click();
  const [call] = await Promise.all([page.waitForEvent('popup'), discovery.getByTestId('discovery-summary').getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.waitForURL(/\/call$/); // a new window has no address for a moment
  expect(new URL(call.url()).pathname).toBe(`/process/${id}/call`);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await expect(page).toHaveURL(/\/work$/);
});

test('Discard writes nothing and forgets the call', async ({ page, context }) => {
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const before = await written(call);
  await startPanel(call);
  await addNote(call, NOTE);
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  await expect(call.getByTestId('call-review')).toBeVisible({ timeout: 20_000 });
  call.once('dialog', d => d.accept());
  await call.getByRole('button', { name: 'Discard the call' }).click();
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  expect(await written(call)).toBe(before);
  expect(await kept(call)).toEqual([]);
});

test('a viewer gets the briefing and no "Start the call panel"', async ({ page, context }) => {
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  // The call page opened by someone who is a viewer in this workspace (Closing the gaps offers no Answer them to a viewer).
  await call.evaluate(KEY => { const s = JSON.parse(localStorage.getItem(KEY)!); s.workspaces[0].role = 'viewer'; localStorage.setItem(KEY, JSON.stringify(s)); }, KEY);
  await call.reload();
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await expect(call.getByRole('heading', { name: 'For this call (8)' })).toBeVisible();
  await expect(call.getByTestId('start-panel')).toHaveCount(0);
  await expect(call.getByTestId('viewer-line')).toHaveText('Someone who can edit this process can run the call panel.');
});

test('the fallback lines: a failed reading, the minute limit and the month\'s allowance, with the list still followed', async ({ page, context }) => {
  test.setTimeout(150_000);
  const minute = 'Too many AI requests in the last minute. Try again in a moment.';
  await withStandIns(context, {
    // The first reading fails (noticing has no reply), the second meets the minute limit, the third the allowance.
    answerFromNotes: [{ answers: [] }, { standInError: { status: 429, code: 'RATE_LIMITED', message: minute } }, { standInError: { status: 402, code: 'BUDGET_EXCEEDED', message: 'The allowance is used.' } }],
    discoveryQuestions: [],
  });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call);

  await addNote(call, 'Invoices arrive by email.');
  await expect(panel.getByTestId('read-status')).toContainText('Your last notes could not be read. They are kept, and Avala OS tries again with your next note.', { timeout: 20_000 });
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);

  await addNote(call, 'The clerk checks the mandatory fields.');
  await panel.getByRole('button', { name: 'Read now' }).click();
  await expect(panel.getByTestId('read-status')).toContainText(minute, { timeout: 20_000 });

  await addNote(call, 'Exceptions go to the team lead.');
  await panel.getByRole('button', { name: 'Read now' }).click();
  await expect(panel.getByTestId('panel-line')).toContainText('This workspace has used its AI allowance for the month', { timeout: 20_000 });
  await expect(panel.getByRole('button', { name: 'Read now' })).toHaveCount(0);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);
});

// The review chat's walk of preview 340 (9 December 2026, the platform key out of credit): an unavailable AI is said in
// the usual words, never "tries again with your next note"; a review after a failed end reading never says the notes
// answered nothing; and a call saved with nothing ticked still records what was planned and who took part.
test('the AI unavailable: the usual words in the panel and the review; Save with nothing ticked keeps the call\'s facts with its notes', async ({ page, context }) => {
  test.setTimeout(150_000);
  const noCredit = { standInError: { status: 429, code: 'KEY_NO_CREDIT', message: PLATFORM_UNAVAILABLE } };
  // Every reading meets the key out of credit: the minute reading, then the end's answer call (noticing has none).
  await withStandIns(context, { answerFromNotes: Array(10).fill(noCredit), discoveryQuestions: Array(4).fill(noCredit) });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const before = await written(call);
  const panel = await startPanel(call);

  await addNote(call, 'Invoices arrive by email.');
  await expect(panel.getByTestId('read-status')).toContainText(PLATFORM_UNAVAILABLE, { timeout: 20_000 });
  await expect(panel.getByTestId('read-status')).not.toContainText('tries again with your next note');
  await expect(panel.getByTestId('panel-line')).toHaveText('The AI cannot read your notes for now, so the next question follows the list. Your notes are kept for the end of the call.');
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);
  // A second failure in a row: the reason is known, so the usual words stay and no count of failures is added.
  await addNote(call, 'The clerk checks the mandatory fields.');
  await panel.getByRole('button', { name: 'Read now' }).click();
  await expect.poll(async () => (await standInLog(call)).filter(c => c.task === 'answerFromNotes').length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await expect(panel.getByTestId('read-status')).toContainText(PLATFORM_UNAVAILABLE);
  await expect(panel.getByTestId('read-failed-row')).toHaveCount(0);

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('review-line')).toHaveText('Nothing to tick: your notes could not be read at the end of the call. Save keeps your notes with the process, so they can be read later.');
  await expect(review).not.toContainText('did not answer or raise anything');
  await expect(review.getByTestId('review-ai-down')).toHaveText(PLATFORM_UNAVAILABLE);
  expect(await written(call)).toBe(before);

  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: your notes are kept as a source.');
  // One source, which keeps what was planned and who took part; no edit, so the draft's edit number does not move.
  const after = await memory(call);
  const source = after.sources.at(-1);
  expect(source.fileName).toBe('30 minutes planned, with Process owner or SME; nothing recorded in the process at Save');
  expect(after.edits.length).toBe(JSON.parse(before).edits.length);
  const working = (m: any) => m.revisions.find((r: { state: string }) => r.state === 'working');
  expect(working(after).seq).toBe(working(JSON.parse(before)).seq);
  expect(JSON.stringify(working(after).model)).toBe(JSON.stringify(working(JSON.parse(before)).model));

  // "Calls" in the evidence pack: no "Not recorded" for this call.
  await page.goto(`${processUrl}/documents?doc=evidence`);
  const block = page.locator('section#s-8').getByRole('table', { name: source.title });
  await expect(block.getByRole('row', { name: /Planned, and who took part/ })).toContainText('30 minutes planned, with Process owner or SME');
  await expect(block.getByRole('row', { name: /Recorded at Save/ })).toContainText('Nothing in the process; the notes were kept as a source');
  for (const row of [/Planned, and who took part/, /Recorded at Save/]) await expect(block.getByRole('row', { name: row })).not.toContainText('Not recorded');
});

// The overnight plan of 9 December 2026, choice 1: on an approved process, a call saved with nothing ticked writes no
// edit; its notes are a new source, which counts as a change since approval, as any new source does; the header, the
// approval window and Documents name the source as that change; "Calls" says what was planned and who took part.
test('an approved process: a call saved with nothing ticked moves no edit number, and its notes are the change named', async ({ page, context }) => {
  test.setTimeout(180_000);
  await withStandIns(context, { answerFromNotes: Array(10).fill({ answers: [] }), discoveryQuestions: Array(4).fill({ questions: [], wanted: [] }) });
  const processUrl = await processWithRecord(page);
  await page.goto(`${processUrl}/process`);
  const status = page.getByTestId('revision-status');
  await approveFirst(page);
  await expect(status).toHaveText('Approved version 1', { timeout: 30_000 });
  const approved = await memory(page);
  const seqOf = (m: any) => m.revisions.map((r: { state: string; seq: number }) => `${r.state}:${r.seq}`).join(',');

  const call = await prepareCall(page, processUrl);
  await startPanel(call);
  await addNote(call, 'Invoices arrive by email.');
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('review-line')).toHaveText('Nothing to tick: your notes did not answer or raise anything. Save keeps your notes with the process.');
  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('call-saved')).toContainText('Saved: your notes are kept as a source.');

  // No edit: the edit number of every revision is as it was at approval; one new source, keeping the call's facts.
  const after = await memory(call);
  expect(after.edits.length).toBe(approved.edits.length);
  expect(seqOf(after)).toBe(seqOf(approved));
  const source = after.sources.at(-1);
  expect(source.fileName).toBe('30 minutes planned, with Process owner or SME; nothing recorded in the process at Save');

  // The new source is the change since approval: the header, Documents and the approval window say so.
  await page.goto(`${processUrl}/documents`);
  await expect(status).toHaveText('Approved version 1 · unapproved changes');
  await page.getByRole('tab', { name: /^PDD/ }).click();
  const line = page.getByTestId('version-line');
  await expect(line).toContainText('reads differently');
  await line.getByRole('button', { name: 'Review changes' }).click();
  await expect(line.getByTestId('change-list')).toContainText(source.title);
  await page.getByTestId('approve').click();
  const dialog = page.getByTestId('approve-dialog');
  await expect(dialog.getByTestId('approve-changes')).toContainText('PDD: Sources changed.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(status).toHaveText('Approved version 1 · unapproved changes');

  // "Calls": what was planned and who took part, read from the notes, and that Save recorded nothing in the process.
  await page.goto(`${processUrl}/documents?doc=evidence`);
  const block = page.locator('section#s-8').getByRole('table', { name: source.title });
  await expect(block.getByRole('row', { name: /Planned, and who took part/ })).toContainText('30 minutes planned, with Process owner or SME');
  await expect(block.getByRole('row', { name: /Recorded at Save/ })).toContainText('Nothing in the process; the notes were kept as a source');
});

// The overnight plan of 9 December 2026, item 3: the call's screens under every failure. A workspace's own key refused,
// then one that can no longer be read: the workspace's own words, that the notes are kept, and the list followed.
test('a workspace\'s own key refused, then missing: its own words in the panel, the notes kept, the list followed', async ({ page, context }) => {
  test.setTimeout(150_000);
  const refusedWords = 'Your organization\'s AI key was refused by the provider. An admin can check it in Settings → AI.';
  const missingWords = 'This workspace is set to use its own AI key, which can no longer be read. An administrator should enter it again in Settings → AI provider.';
  await withStandIns(context, {
    answerFromNotes: [{ standInError: { status: 401, code: 'KEY_REFUSED', message: refusedWords } }, { standInError: { status: 409, code: 'WORKSPACE_KEY_MISSING', message: missingWords } }],
    discoveryQuestions: [],
  });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call);

  await addNote(call, 'Invoices arrive by email.');
  await expect(panel.getByTestId('read-status')).toContainText(`${refusedWords} Your notes are kept, and you can carry on from the list.`, { timeout: 20_000 });
  await expect(panel.getByTestId('panel-line')).toHaveText('The AI cannot read your notes for now, so the next question follows the list. Your notes are kept for the end of the call.');
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);

  await addNote(call, 'The clerk checks the mandatory fields.');
  await panel.getByRole('button', { name: 'Read now' }).click();
  await expect(panel.getByTestId('read-status')).toContainText(`${missingWords} Your notes are kept, and you can carry on from the list.`, { timeout: 20_000 });
  await expect(panel).not.toContainText('tries again with your next note');
  await expect(panel.getByTestId('read-failed-row')).toHaveCount(0);
  await expect(call.getByTestId('notes')).toContainText('Invoices arrive by email.');
  await expect(call.getByTestId('notes')).toContainText('The clerk checks the mandatory fields.');
});

// The month's allowance used up at the end: no answer call can run, so the review says the notes could not be read.
test('the month\'s allowance used up at the end: the review says the notes could not be read, never that they answered nothing', async ({ page, context }) => {
  test.setTimeout(150_000);
  const used = { standInError: { status: 402, code: 'BUDGET_EXCEEDED', message: 'This workspace has used its AI allowance for the month.' } };
  // The minute reading works and finds nothing; every answer call of the end meets the allowance.
  await withStandIns(context, { answerFromNotes: [{ answers: [] }, used, used, used, used], discoveryQuestions: [{ questions: [], wanted: [] }, { questions: [], wanted: [] }] });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call);
  await addNote(call, 'Invoices arrive by email.');
  await expect(panel.getByTestId('read-status')).toContainText('Read at', { timeout: 20_000 });

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('review-line')).toHaveText('Nothing to tick: your notes could not be read at the end of the call. Save keeps your notes with the process, so they can be read later.');
  await expect(review).not.toContainText('did not answer or raise anything');
  await expect(review.getByTestId('review-ai-down')).toHaveCount(0);
});

// The call's cap reached (its tokens for reading during the call used): the order still works, nothing more is read
// during the call, and the end reading still runs on the share kept for it.
test('the cap reached: the list\'s order with its line, no reading during the call, and the end reading still runs', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, { answerFromNotes: Array(6).fill({ answers: [] }), discoveryQuestions: Array(4).fill({ questions: [], wanted: [] }) });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  await startPanel(call);
  await addNote(call, 'Invoices arrive by email.');
  // The call kept on this device has used its share for the call (30 minutes: 150,000 tokens, of which 23,000 kept for the end).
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
  await expect(panel.getByTestId('panel-line')).toHaveText('This call has used its share of AI for reading during the call. The order still works, and your notes are read once when you end the call.');
  await expect(panel.getByRole('button', { name: 'Read now' })).toHaveCount(0);
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);
  const before = (await standInLog(call)).length;
  await addNote(call, 'The clerk checks the mandatory fields.');
  await call.waitForTimeout(7_000);
  expect((await standInLog(call)).length).toBe(before);

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  await expect(call.getByTestId('call-review')).toBeVisible({ timeout: 20_000 });
  expect((await standInLog(call)).filter(c => c.task === 'answerFromNotes').length).toBeGreaterThan(0);
});

// Readiness plan 5.4: past 60 open questions the end reads the 60 that matter most; the rest are read on the
// analyst's word, within the call's cap, and what they find joins the review ticked as the review ticks it.
test('past 60 questions: "Read the other N" reads the rest, and what it finds joins the review', async ({ page, context }) => {
  test.setTimeout(180_000);
  const topics = ['freight', 'rebates', 'duty', 'retention', 'escrow', 'royalties', 'samples', 'consignment', 'warranty', 'insurance'];
  const many = { ...gold, openQuestions: [...gold.openQuestions, ...Array.from({ length: 70 }, (_, i) => ({ id: `q-many-${i + 1}`, target: { kind: 'meta', field: 'flow' }, question: `How are ${topics[i % 10]} charges of kind ${i + 1} approved in batch ${Math.floor(i / 10) + 1}?`, whyItMatters: 'Asked in a made-up test.', owner: null, status: 'open' }))] };
  // Every reply names the last of them; it is kept only when that question is in the call read.
  const found = { answers: [{ questionId: '@kind 70 approved', value: 'The buyer', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'Freight is approved by the buyer' }] };
  await withStandIns(context, { answerFromNotes: Array(10).fill(found), discoveryQuestions: Array(4).fill({ questions: [], wanted: [] }) });
  const processUrl = await processWithRecord(page, 'admin', many);
  const call = await prepareCall(page, processUrl);
  await startPanel(call);
  await addNote(call, 'Freight is approved by the buyer.');
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByTestId('end-limited')).toHaveText('Read against the 60 questions that matter most. The rest can be answered from these notes in Closing the gaps.');
  await expect(review.getByTestId('review-line')).toHaveText('Nothing to tick in the questions read so far. Save keeps your notes with the process.');
  const before = (await standInLog(call)).filter(c => c.task === 'answerFromNotes').length;
  const button = review.getByTestId('read-rest');
  await expect(button).toHaveText(/^Read the other \d+ questions$/);

  await button.click();
  await expect(review.getByTestId('review-answers')).toContainText('The buyer', { timeout: 20_000 });
  expect((await standInLog(call)).filter(c => c.task === 'answerFromNotes').length).toBeGreaterThan(before);
  await expect(review.getByTestId('read-rest')).toHaveCount(0);
  await expect(review.getByTestId('end-limited')).toHaveCount(0);
  await expect(review.getByTestId('review-line')).toHaveText('Tick what to keep. Nothing is saved until you press Save.');
  // Found after End, it comes in ticked, as a stated answer is.
  await expect(review.getByTestId('review-answers').getByRole('checkbox').first()).toBeChecked();
});

// Readiness plan 1.5: two analysts on one process. A question someone answered in another window while this call ran
// is listed in the review with that answer and not ticked, so Save keeps it.
test('a question answered elsewhere while the call ran: the review shows that answer and leaves this one unticked', async ({ page, context }) => {
  test.setTimeout(150_000);
  const QUESTION = 'Who approves credit notes above the limit?';
  const withCredit = { ...gold, openQuestions: [...gold.openQuestions, { id: 'q-credit', target: { kind: 'meta', field: 'flow' }, question: QUESTION, whyItMatters: 'Made up for this test.', owner: null, status: 'open' }] };
  const found = { answers: [{ questionId: '@Who approves credit notes', value: 'The finance manager', interface: '', certainty: 'stated', segmentId: 'n:1', excerpt: 'Credit notes above the limit go to the finance manager' }] };
  await withStandIns(context, { answerFromNotes: Array(8).fill(found), discoveryQuestions: Array(4).fill({ questions: [], wanted: [] }) });
  const processUrl = await processWithRecord(page, 'admin', withCredit);
  const call = await prepareCall(page, processUrl);
  await startPanel(call);
  await addNote(call, 'Credit notes above the limit go to the finance manager.');

  // Another analyst answers it meanwhile (here, written from the main window, as a Save there would).
  await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const w = s.revisions.find((r: { state: string }) => r.state === 'working');
    const q = w.model.openQuestions.find((x: { id: string }) => x.id === 'q-credit');
    Object.assign(q, { status: 'answered', answer: 'The controller', answeredAt: new Date().toISOString(), answeredHow: 'typed' });
    w.seq += 1;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, KEY);

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  const entry = review.getByTestId('review-answers').locator('li').filter({ hasText: QUESTION });
  await expect(entry.getByTestId('answered-since')).toHaveText('Answered since this call started: "The controller". Not ticked, so Save keeps that answer; tick it to record this call\'s answer in its place.');
  await expect(entry.getByRole('checkbox')).not.toBeChecked();
});

// Readiness plan 1.1 and 5.1 (owner, 6 December 2026): two readings failed in a row say so, with no good one yet;
// from 80% of the notes' room the panel says what is left. Download my notes is on the panel all through the call (1.2).
test('two failed readings in a row say so; nearly full notes say what is left; Download my notes is on the panel', async ({ page, context }) => {
  test.setTimeout(150_000);
  // Noticing has no reply, so both readings fail.
  await withStandIns(context, { answerFromNotes: [{ answers: [] }, { answers: [] }], discoveryQuestions: [] });
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  const panel = await startPanel(call);
  await expect(panel.getByRole('button', { name: 'Download my notes' })).toBeVisible();

  await addNote(call, 'Invoices arrive by email.');
  await expect(panel.getByTestId('read-status')).toContainText('Your last notes could not be read.', { timeout: 20_000 });
  await expect(panel.getByTestId('read-failed-row')).toHaveCount(0);
  await addNote(call, 'The clerk checks the mandatory fields.');
  await panel.getByRole('button', { name: 'Read now' }).click();
  await expect(panel.getByTestId('read-failed-row')).toHaveText('2 readings in a row have failed, and none has worked yet on this call. Your notes are kept, and you can carry on from the list.', { timeout: 20_000 });
  await expect(panel.getByTestId('ask-next-question')).toHaveText(FIRST);

  await expect(panel.getByTestId('nearly-full')).toHaveCount(0);
  for (let i = 0; i < 8; i++) await addNote(call, `Note ${i}: ${'a'.repeat(1_990)}`);
  await expect(panel.getByTestId('nearly-full')).toContainText('Your notes are nearly full:');
  await expect(panel.getByTestId('nearly-full')).toContainText('notes left. End the call before then to keep them all.');
});

// Readiness plan 2.2 and 6.2 (owner, 6 December 2026): the briefing says what to tell the people on the call, and
// names a provider no call has been measured on.
test('the briefing: what to tell the people on the call; a provider not measured for calls is named', async ({ page, context }) => {
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  let call = await prepareCall(page, processUrl);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await expect(call.getByTestId('tell-them')).toHaveText('At the start of the call, tell the people on it that your notes are read by an AI service to suggest questions.');
  await expect(call.getByTestId('not-measured')).toHaveCount(0);
  await call.close();

  // The workspace on its own Azure OpenAI key.
  await page.evaluate(KEY => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.ai = { [s.workspaces[0].id]: { provider: 'azure_openai', model: 'avala', endpoint: 'https://example.openai.azure.com', keyHint: '…abcd', updatedAt: new Date().toISOString(), lastUsedAt: null, lastTestedAt: null, lastTestOk: null } };
    localStorage.setItem(KEY, JSON.stringify(s));
  }, KEY);
  call = await prepareCall(page, processUrl);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await expect(call.getByTestId('not-measured')).toHaveText('Calls have not been measured with Azure OpenAI yet, so the panel may suggest questions less well. Your notes are kept and read as usual.');
});

// Readiness plan 7.1 to 7.4 (owner, 6 December 2026): the briefing, the panel and the review pass the automatic
// accessibility check; the briefing's buttons name their question; the panel's lines are announced; focus moves to the
// next question after Asked, to the review's heading after End, and to what was saved after Save.
async function noSeriousFaults(page: Page, testId: string) {
  const result = await new AxeBuilder({ page }).include(`[data-testid="${testId}"]`).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('the call screens: no serious accessibility faults; buttons name their question; focus follows the analyst', async ({ page, context }) => {
  test.setTimeout(150_000);
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  const first = call.getByTestId('briefing-item').first();
  await expect(first.getByRole('button', { name: `Move down: ${FIRST}`, exact: true })).toBeVisible();
  await expect(first.getByRole('button', { name: `Leave out: ${FIRST}`, exact: true })).toBeVisible();
  await noSeriousFaults(call, 'call-briefing');

  await call.getByTestId('start-panel').click();
  const panel = call.getByTestId('call-panel');
  await addNote(call, NOTE);
  await expect(panel.getByTestId('found')).toContainText('May answer:', { timeout: 20_000 });
  await expect(panel.getByTestId('ask-next-question')).toHaveAttribute('aria-live', 'polite');
  await noSeriousFaults(call, 'call-panel');
  const before = await panel.getByTestId('ask-next-question').textContent();
  await panel.getByTestId('asked').click();
  await expect(panel.getByTestId('ask-next-question')).not.toHaveText(before ?? '');
  await expect(panel.getByTestId('ask-next-question')).toBeFocused();

  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByRole('heading', { name: 'What the call settled' })).toBeFocused();
  await noSeriousFaults(call, 'call-review');

  await review.getByTestId('save-call').click();
  await expect(call.getByTestId('saved-line')).toBeFocused();
});

test('signing out with a call not finished asks first; the window warns before it closes with notes not saved', async ({ page, context }) => {
  await withStandIns(context, replies);
  const processUrl = await processWithRecord(page);
  const call = await prepareCall(page, processUrl);
  await startPanel(call);
  await addNote(call, NOTE);

  // The window's own question before it closes.
  const asked = new Promise<string>(resolve => call.once('dialog', d => { resolve(d.type()); void d.dismiss(); }));
  await call.close({ runBeforeUnload: true });
  expect(await asked).toBe('beforeunload');

  // Signing out in the main window: asked first; Cancel keeps the call, Sign out anyway removes it.
  await page.reload();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  const ask = page.getByTestId('sign-out-call');
  await expect(ask).toContainText('You have a call that is not finished.');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  expect(await kept(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByTestId('sign-out-call').getByRole('button', { name: 'Sign out anyway' }).click();
  await expect(page).toHaveURL(/\/signin/);
  expect(await kept(page)).toEqual([]);
});

test('in the demo, the call opens under /demo with the briefing, and says the notes cannot be read', async ({ page }) => {
  await page.goto('/demo/processes');
  await page.getByRole('link', { name: /Vendor invoice processing/ }).first().click();
  await expect(page).toHaveURL(/\/demo\/process\/[0-9a-f-]{36}\/sources$/);
  await page.goto(page.url().replace(/\/sources$/, '/call'));
  await expect(page.getByTestId('call-briefing')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  // Guide notes 8 and 9 (1 December 2026): the demo's own words, and a review with nothing to tick says so.
  await expect(page.getByTestId('no-ai-line')).toHaveText('The demo does not read your notes: that needs the AI, which the demo does not call. The panel still keeps your notes and follows this order.');
  await page.getByTestId('start-panel').click();
  await expect(page.getByTestId('call-panel')).toBeVisible();
  // Nothing is sent in the demo, so no line under the notes box.
  await expect(page.getByTestId('call-panel').getByTestId('sent-line')).toHaveCount(0);
  await page.getByTestId('end-call').click();
  await page.getByTestId('end-and-review').click();
  await expect(page.getByTestId('review-line')).toHaveText('Nothing to tick: the demo does not read your notes. Nothing is saved until you press Save.');
});
