// Whole sessions, scripted (night 2 of 9 to 10 December 2026, second chat, item 4): Discovery from a person's first
// words to a draft and to "Where discovery stands", on the invoice sample and on the made-up onboarding process
// (eval/ask/hr/model.ts); Closing the gaps down to no open question; Ask Avala's Ask and Questions tabs through a
// whole session. Each test is one session from its start to its end, with the AI as the browser tests' stand-in.
// A session's cards and questions depend on the process, so the scripts work through whatever the screen asks, by
// the means every card offers, until the screen says it has ended; then the record is checked.
import fs from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { hrModel } from '../../eval/ask/hr/model.ts';
import { triage } from '../../domain/questions/triage.ts';
import { assessProcess } from '../../domain/assess/process.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const hr = hrModel();
const INVOICE_WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt in SAP.';
const HR_WORDS = 'Once the offer is signed, the HR coordinator creates the employee record in Workday. The hiring manager requests a laptop and accounts in ServiceNow.';

type Log = { task: string; answered: boolean }[];
const log = (page: Page) => page.evaluate(() => ((window as unknown as { __avalaStandInLog?: Log }).__avalaStandInLog ?? []));
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working')?.model ?? null, KEY);
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

/** A process holding `model` as its working draft; the page at the process's address. */
async function processWith(page: Page, model: unknown): Promise<string> {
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

/** Discovery from the first words: the words, the reading, "Start the process from this". */
async function discoveryFromWords(page: Page, words: string, purpose = 'Assess it and document it') {
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await discovery.getByLabel(purpose).check();
  await discovery.getByLabel('In your own words').fill(words);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await expect(discovery.getByTestId('discovery-steps')).toBeVisible({ timeout: 20_000 });
  await discovery.getByRole('button', { name: 'Start the process from this' }).click();
  return discovery;
}

/**
 * Every card Discovery asks, until it shows where discovery stands: a choice saved where the card offers one (every
 * other card), otherwise left with a named person. Returns how many cards were answered each way.
 */
async function workThroughCards(discovery: Locator, max = 150) {
  const card = discovery.getByTestId('discovery-card');
  const summary = discovery.getByTestId('discovery-summary');
  const done = { chosen: 0, left: 0 };
  for (let i = 0; i < max; i++) {
    await expect(card.or(summary).first()).toBeVisible({ timeout: 20_000 });
    if (!(await card.isVisible())) return done;
    const question = await card.getByTestId('discovery-question').textContent();
    const radios = card.getByRole('radio');
    let chose = false;
    if (i % 2 === 0 && await radios.count()) {
      await radios.first().check();
      const save = card.getByRole('button', { name: 'Save', exact: true });
      if (await save.isVisible() && await save.isEnabled()) { await save.click(); chose = true; done.chosen++; }
    }
    if (!chose) {
      await card.getByRole('button', { name: 'Not known, ask someone' }).click();
      await card.getByLabel('Who would know?').fill('Rahul in AP');
      await card.getByRole('button', { name: 'Leave it with them' }).click();
      done.left++;
    }
    try {
      await expect.poll(async () => !(await card.isVisible()) || (await card.getByTestId('discovery-question').textContent()) !== question, { timeout: 20_000 }).toBe(true);
    } catch {
      // What the screen showed, so a card that does not move on can be told apart from a slow one.
      throw new Error(`Discovery's card did not move on after ${chose ? 'a choice was saved' : 'it was left with someone'}: ${(await discovery.innerText()).slice(0, 1500)}`);
    }
  }
  throw new Error(`Discovery still had cards after ${max}`);
}

/**
 * Closing the gaps, every question until "No open questions left": each in turn marked not applicable or set aside
 * for a named person, through the views that list them. Returns how many of each.
 */
async function closeEveryQuestion(assistant: Locator, max = 200) {
  const done = assistant.getByTestId('gaps-done');
  const card = assistant.getByTestId('gap-question');
  const counts = { notApplicable: 0, setAside: 0 };
  let views = ['now', 'wait'];
  await assistant.getByTestId('gaps-view-now').click();
  for (let i = 0; i < max; i++) {
    await expect(card.or(done).first()).toBeVisible({ timeout: 20_000 });
    if (await done.isVisible()) {
      if (/No open questions left/.test((await done.textContent()) ?? '')) return counts;
      views = views.slice(1);
      if (!views.length) throw new Error(`Closing the gaps ended with: ${await done.textContent()}`);
      await assistant.getByTestId(`gaps-view-${views[0]}`).click();
      continue;
    }
    const question = await card.getByRole('heading').first().textContent();
    // An application's access has no "Not applicable": only the way-in answer settles it.
    const notApplicable = card.getByRole('button', { name: 'Not applicable' });
    if (i % 2 === 0 && await notApplicable.isVisible()) {
      await notApplicable.click();
      counts.notApplicable++;
    } else {
      await card.getByRole('button', { name: 'Ask someone later' }).click();
      await card.getByLabel('Who should answer it').fill('Rahul in AP');
      await card.getByRole('button', { name: 'Set aside' }).click();
      counts.setAside++;
    }
    try {
      await expect.poll(async () => (await done.isVisible()) || (await card.getByRole('heading').first().textContent()) !== question, { timeout: 20_000 }).toBe(true);
    } catch {
      throw new Error(`Closing the gaps' question did not move on: ${(await assistant.innerText()).slice(0, 1500)}`);
    }
  }
  throw new Error(`Closing the gaps still had questions after ${max}`);
}

async function openGaps(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  return page.getByTestId('gaps-assistant');
}

const openCount = (model: { openQuestions: { status: string }[] }) => model.openQuestions.filter(q => q.status === 'open').length;

test('Discovery on the invoice sample, from the first words to a draft and where discovery stands', async ({ page }) => {
  test.setTimeout(300_000);
  await withStandIns(page, { extraction: [gold], answerFromNotes: [{ answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] });
  const discovery = await discoveryFromWords(page, INVOICE_WORDS);
  const done = await workThroughCards(discovery);
  await expect(discovery.getByTestId('discovery-summary')).toContainText('Where discovery stands');
  const m = await working(page);
  expect(m.steps.length).toBe(gold.steps.length);
  expect(done.chosen + done.left).toBeGreaterThan(5);
  // Left with someone: each such question is set aside with the name given.
  expect(m.openQuestions.filter((q: { status: string; owner: string | null }) => q.status === 'deferred' && q.owner === 'Rahul in AP').length).toBeGreaterThan(0);
});

test('Discovery on the onboarding process, from the first words to a draft and where discovery stands', async ({ page }) => {
  test.setTimeout(300_000);
  await withStandIns(page, { extraction: [hr], answerFromNotes: [{ answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] });
  const discovery = await discoveryFromWords(page, HR_WORDS);
  await workThroughCards(discovery);
  const m = await working(page);
  expect(m.steps.map((s: { name: string }) => s.name)).toEqual(hr.steps.map(s => s.name));
  await expect(discovery.getByTestId('discovery-summary')).toBeVisible();
});

test('Discovery documenting the invoice process as it is, from the first words to where discovery stands', async ({ page }) => {
  test.setTimeout(300_000);
  await withStandIns(page, { extraction: [gold], answerFromNotes: [{ answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] });
  const discovery = await discoveryFromWords(page, INVOICE_WORDS, 'Document it as it is');
  await workThroughCards(discovery);
  expect((await working(page)).meta.purpose.value).toBe('as_is');
  await expect(discovery.getByTestId('discovery-summary')).toBeVisible();
});

test('Closing the gaps on the onboarding process, down to no open question', async ({ page }) => {
  test.setTimeout(300_000);
  const processUrl = await processWith(page, hr);
  const assistant = await openGaps(page, processUrl);
  const counts = await closeEveryQuestion(assistant);
  expect(counts.notApplicable + counts.setAside).toBeGreaterThan(10);
  const m = await working(page);
  expect(openCount(m)).toBe(0);
  // Set aside for a named person: still on the record, with that person, not open.
  expect(m.openQuestions.filter((q: { status: string; owner: string | null }) => q.status === 'deferred' && q.owner === 'Rahul in AP').length).toBeGreaterThan(0);
});

test('Closing the gaps on the invoice sample, down to no open question', async ({ page }) => {
  test.setTimeout(300_000);
  const processUrl = await processWith(page, gold);
  const assistant = await openGaps(page, processUrl);
  await closeEveryQuestion(assistant);
  // What is still open in the record is only what the screens leave out as already answered by the record.
  const after = await working(page);
  expect(openCount(after)).toBe(triage(after, assessProcess(after)).alreadyKnown.length);
});

test('Closing the gaps on the onboarding process: three answered at once from notes, the rest one by one, down to none', async ({ page }) => {
  test.setTimeout(300_000);
  const said = (q: string, value: string, segmentId: string) => ({ questionId: `@${q}`, value, interface: '', certainty: 'stated', segmentId, excerpt: value.replace(/\.$/, '') });
  await withStandIns(page, { answerFromNotes: [{ answers: [
    said('How many people start each month?', 'About forty people start each month.', 'n:1'),
    said('What equipment does a new starter get?', 'A laptop, a phone and a badge.', 'n:2'),
    said('What does the 30-day check-in cover?', 'Training, access and first goals.', 'n:3'),
  ] }] });
  const processUrl = await processWith(page, hr);
  const assistant = await openGaps(page, processUrl);
  await assistant.getByTestId('gaps-view-wait').click();
  await assistant.getByRole('tab', { name: /^Several at once/ }).click();
  await assistant.getByLabel('Your answers').fill('About forty people start each month.\n\nA laptop, a phone and a badge.\n\nTraining, access and first goals.');
  await assistant.getByRole('button', { name: 'Find the answers' }).click();
  await expect(assistant.getByTestId('proposals').getByRole('listitem')).toHaveCount(3);
  await assistant.getByTestId('proposals').getByRole('button', { name: 'Save 3 answers' }).click();
  await expect(assistant.getByTestId('meeting-result-count')).toHaveText(/^3 of \d+ open questions closed$/);
  const before = await working(page);
  expect(before.openQuestions.filter((q: { status: string; answer?: string }) => q.status === 'answered' && /forty|laptop|Training/.test(q.answer ?? '')).length).toBe(3);
  // The rest, one by one.
  const again = await openGaps(page, processUrl);
  await closeEveryQuestion(again);
  expect(openCount(await working(page))).toBe(0);
});

test('Ask Avala\'s Ask tab on the invoice sample: a session of three questions, each answered in turn', async ({ page }) => {
  test.setTimeout(180_000);
  const answers = ['The record does not say who approves invoices over the limit.', 'The record does not give a monthly volume.', 'The record does not name the process owner.'];
  await withStandIns(page, { askProcess: answers.map(missing => ({ sentences: [], missing })) });
  const processUrl = await processWith(page, gold);
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: /^Ask$/ }).click();
  const box = panel.getByLabel('Your question');
  const asked = ['Who approves invoices over the limit?', 'How many invoices come in each month?', 'Who owns this process?'];
  for (const [i, q] of asked.entries()) {
    await box.fill(q);
    await box.press('Enter');
    await expect(panel.getByTestId('ask-turn').nth(i)).toContainText(answers[i]!, { timeout: 20_000 });
  }
  await expect(panel.getByTestId('ask-turn')).toHaveCount(3);
  expect((await log(page)).filter(c => c.task === 'askProcess').length).toBe(3);
});

test('Ask Avala\'s Ask tab on the onboarding process: questions asked while one is being answered wait, then are asked in order', async ({ page }) => {
  test.setTimeout(180_000);
  await withStandIns(page, { askProcess: [{ sentences: [], missing: 'First answer.' }, { sentences: [], missing: 'Second answer.' }] });
  const processUrl = await processWith(page, hr);
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('tab', { name: /^Ask$/ }).click();
  const box = panel.getByLabel('Your question');
  await box.fill('Who owns onboarding?');
  await box.press('Enter');
  await box.fill('How many people start each month?');
  await box.press('Enter');
  await expect(panel.getByTestId('ask-turn')).toHaveCount(2, { timeout: 20_000 });
  await expect(panel.getByTestId('ask-turn').nth(0)).toContainText('First answer.');
  await expect(panel.getByTestId('ask-turn').nth(1)).toContainText('Second answer.');
});

/** Ask Avala's Questions tab, every question in turn: an answer read, a follow-up read, then the next question. */
async function questionsSession(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  const tab = panel.getByRole('tab', { name: /^Questions \(\d+\)$/ });
  const count = Number((await tab.textContent())!.match(/\((\d+)\)/)![1]);
  await tab.click();
  const interview = panel.getByTestId('interview');
  for (let i = 0; i < count; i++) {
    await expect(interview.getByTestId('interview-question')).toBeVisible({ timeout: 20_000 });
    const box = interview.getByLabel('Your answer, in your own words');
    await box.fill('I am not sure.');
    await interview.getByRole('button', { name: 'Read my answer' }).click();
    await expect(interview.getByTestId('interview-follow-up')).toBeVisible({ timeout: 20_000 });
    await box.fill('Still not sure.');
    await interview.getByRole('button', { name: 'Read my answer' }).click();
    await interview.getByTestId('interview-unanswered').getByRole('button', { name: 'Next question' }).click();
  }
  // The end is said in the panel, where the question's section was.
  const done = panel.getByTestId('interview-done');
  try { await expect(done).toBeVisible({ timeout: 20_000 }); } catch {
    throw new Error(`The Questions tab did not end after ${count} questions: ${(await panel.innerText()).slice(0, 1500)}`);
  }
  return { count, done };
}

test('Ask Avala\'s Questions tab on the invoice sample: every question of the first list, each read twice, to the end', async ({ page }) => {
  test.setTimeout(300_000);
  await withStandIns(page, { answerFromNotes: [{ answers: [] }] });
  const processUrl = await processWith(page, gold);
  const { count, done } = await questionsSession(page, processUrl);
  await expect(done).toContainText(`No more questions for now: ${count} ${count === 1 ? 'was' : 'were'} skipped.`);
  expect((await log(page)).filter(c => c.task === 'answerFromNotes').length).toBe(count * 2);
  // Nothing was recorded: no answer was given.
  expect(openCount(await working(page))).toBe(openCount(gold));
});

test('Ask Avala\'s Questions tab on the onboarding process: every question of the first list to the end', async ({ page }) => {
  test.setTimeout(300_000);
  await withStandIns(page, { answerFromNotes: [{ answers: [] }] });
  const processUrl = await processWith(page, hr);
  const { count } = await questionsSession(page, processUrl);
  expect(count).toBeGreaterThan(0);
  expect((await log(page)).filter(c => c.task === 'answerFromNotes').length).toBe(count * 2);
});

test('the whole journey on onboarding: Discovery to a draft, then Closing the gaps down to no open question', async ({ page }) => {
  test.setTimeout(360_000);
  await withStandIns(page, { extraction: [hr], answerFromNotes: [{ answers: [] }], discoveryQuestions: [{ questions: [], wanted: [] }] });
  const discovery = await discoveryFromWords(page, HR_WORDS);
  await workThroughCards(discovery);
  const processUrl = page.url().match(/^(.*\/process\/[^/?#]+)/)![1];
  await page.keyboard.press('Escape');
  // Every card was answered or left with someone, so the Assessment counts nothing that could change the
  // recommendation and has no "Answer them": Closing the gaps opens from the Documents page, where what can wait is.
  await page.goto(`${processUrl}/documents`);
  const banner = page.getByTestId('gaps-banner');
  await expect(page.getByTestId('document')).toBeVisible({ timeout: 20_000 });
  if (await banner.isVisible()) {
    await banner.getByRole('button').click();
    await closeEveryQuestion(page.getByTestId('gaps-assistant'));
  }
  const after = await working(page);
  expect(openCount(after)).toBe(triage(after, assessProcess(after)).alreadyKnown.length);
});
