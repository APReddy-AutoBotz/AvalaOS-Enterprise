// Whole journeys where something goes wrong with a reading (second pass of 12 December 2026, second chat, block 3), each
// through to what the person sees and what they can do next, with nothing half-saved: a reading that fails half-way,
// the month's allowance used up, the workspace's own key refused, and a source archived between a reading and its
// review. The server and the AI are the browser tests' stand-ins (journey/store/standIns.ts): a reading is the
// sample's hand-checked model, or ends as failed with the sentence the server stores, or is refused at its start with
// the server's own code and words.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { plainFailure } from '../../domain/extract/failure.ts';
import { allowanceAtStartLine, archivedSinceLine, quotedKeys } from '../../domain/extract/afterTrouble.ts';
import { nextMonthName } from '../../domain/meeting/words.ts';
import { titleFromFileName } from '../../domain/workspace/sources.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8')) as ProcessModel;
const CALL = 'eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt';
const DEEP_DIVE = 'eval/corpus/ap-invoice/sources/02-exceptions-deep-dive-2026-10-09.srt';
const RUN = '0123456789abcdef0123456789abcdef';
const ALLOWANCE = 'This workspace has used its AI allowance for the month.';
// Assembled at run time so the secret-hygiene scan never sees a key-shaped literal; made up.
const OLD_KEY = ['sk', 'proj', '0123456789abcdefghijklmnopqrstuvAA11'].join('-');
const NEW_KEY = ['sk', 'proj', '0123456789abcdefghijklmnopqrstuvBB22'].join('-');

// The second reading: the sample with one more rule, so its review has one change, ticked.
const withRule = (() => {
  const m = structuredClone(gold);
  m.rules.push({ ...structuredClone(m.rules[0]!), id: 'r-made-up', name: 'Made-up: invoices over 50,000 need a second approver', condition: 'The invoice total is over 50,000', action: 'A second approver approves it' });
  return m;
})();

const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
/** What the store holds: the working draft as text, the sources' keys and whether each is archived, and the readings. */
const stored = (page: Page) => page.evaluate(KEY => {
  const s = JSON.parse(localStorage.getItem(KEY)!);
  const working = s.revisions.find((r: { state: string }) => r.state === 'working');
  return {
    working: working ? JSON.stringify(working.model) : null,
    sources: s.sources.map((x: { key: string; archived?: boolean }) => `${x.key}${x.archived ? ' (archived)' : ''}`) as string[],
    readings: (s.extractions ?? []).map((x: { status: string }) => x.status) as string[],
  };
}, KEY);
const workingModel = async (page: Page) => JSON.parse((await stored(page)).working!) as ProcessModel;

/** A process holding the sample as its working draft; the page on its Sources stage. */
async function sampleProcess(page: Page): Promise<string> {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });
  await page.goto(`${processUrl}/sources`);
  return processUrl;
}

async function upload(page: Page, files: string[]) {
  await page.getByLabel('Upload source files').setInputFiles(files);
  await expect(page.getByTestId('upload-note')).toHaveCount(files.length, { timeout: 20_000 });
}

test('a reading that fails half-way: the sentence and what it had read, the draft as it was, and the next reading applied', async ({ page }) => {
  test.setTimeout(150_000);
  const stopped = plainFailure({ key: 'merge' }, 'TIMEOUT', RUN, '', true);
  await withStandIns(page, { extraction: [{ failedWith: stopped, readSoFar: { readFirst: 1 } }, withRule] });
  await sampleProcess(page);
  await upload(page, [CALL, DEEP_DIVE]);
  const before = await stored(page);

  await page.getByRole('button', { name: 'Read 2 sources' }).click();
  const failed = page.getByRole('alert').filter({ hasText: 'The last reading stopped.' });
  await expect(failed).toHaveText(`The last reading stopped. ${stopped}`, { timeout: 20_000 });
  await expect(page.getByTestId('read-so-far')).toHaveText(/^Before it stopped, 1 of 2 sources had been read through/);
  // Nothing half-saved: the draft is as it was, both sources are kept, no review is offered.
  const after = await stored(page);
  expect(after.working).toBe(before.working);
  expect(after.sources).toEqual(before.sources);
  expect(after.readings).toEqual(['failed']);
  await expect(page.getByTestId('change-review')).toHaveCount(0);

  // What the person can do next: read again, which works, and take its one change.
  await page.getByRole('button', { name: 'Read 2 sources' }).click();
  const review = page.getByTestId('change-review');
  const apply = review.getByRole('button', { name: 'Apply 1 change' });
  await expect(apply).toBeEnabled({ timeout: 30_000 });
  await expect(failed).toHaveCount(0);
  await apply.click();
  await expect.poll(async () => (await workingModel(page)).rules.length, { timeout: 20_000 }).toBe(gold.rules.length + 1);
  expect((await workingModel(page)).steps.length).toBe(gold.steps.length);
});

test('the month\'s allowance used up: nothing read, nothing started, the sources kept, and what still works', async ({ page }) => {
  test.setTimeout(150_000);
  await withStandIns(page, { extraction: [{ standInError: { status: 429, code: 'BUDGET_EXCEEDED', message: ALLOWANCE } }] });
  const processUrl = await sampleProcess(page);
  await upload(page, [CALL]);
  const before = await stored(page);

  await page.getByRole('button', { name: 'Read 1 source' }).click();
  const line = allowanceAtStartLine(ALLOWANCE, nextMonthName(new Date().toISOString()));
  await expect(page.getByRole('alert').filter({ hasText: ALLOWANCE })).toHaveText(line, { timeout: 20_000 });
  // Nothing was started, so nothing is followed or half-saved.
  const after = await stored(page);
  expect(after).toEqual({ ...before, readings: [] });
  await expect(page.getByTestId('change-review')).toHaveCount(0);

  // Pressing again would be refused the same way for the rest of the month, so the button cannot be pressed, and the
  // line stays beside it whatever else is done on the page (16 December 2026, rule 24): here another source is added.
  await expect(page.getByRole('button', { name: 'Read 1 source' })).toBeDisabled();
  await page.getByLabel('Upload source files').setInputFiles([DEEP_DIVE]);
  await expect(page.getByTestId('source-row')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Read 2 sources' })).toBeDisabled();
  await expect(page.getByRole('alert').filter({ hasText: ALLOWANCE })).toHaveText(line);
  // Opened again, the page asks once more: an admin may have raised the allowance meanwhile.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Read 2 sources' })).toBeEnabled({ timeout: 20_000 });

  // What the line says still works: a question answered without the AI, here set aside for a named person.
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const assistant = page.getByTestId('gaps-assistant');
  const asked = (await assistant.getByTestId('gap-question').getByRole('heading').textContent())!;
  await assistant.getByRole('button', { name: 'Ask someone later' }).click();
  await assistant.getByLabel('Who should answer it').fill('Made-up AP Team Lead');
  await assistant.getByRole('button', { name: 'Set aside' }).click();
  await expect.poll(async () => (await workingModel(page)).openQuestions.some(q => q.owner === 'Made-up AP Team Lead'), { timeout: 20_000 }).toBe(true);
  await expect(assistant.getByRole('list', { name: 'Questions' }).getByRole('button').filter({ hasText: asked })).toHaveCount(0);
});

test('the workspace\'s own key refused: the sentence names Settings → AI, an admin replaces the key there, and the next reading starts the process', async ({ page }) => {
  test.setTimeout(180_000);
  const refused = plainFailure({ key: 'passes' }, 'KEY_REFUSED', RUN, 'workspace openai HTTP 401');
  // Each page load starts the stand-in afresh, and this journey goes to Settings and back: the reading fails until the
  // key has been replaced and works after it (the mark is kept for the tab only).
  await page.addInitScript(({ refused, gold }) => {
    const replaced = sessionStorage.getItem('made-up-key-replaced') === 'yes';
    (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = { extraction: [replaced ? gold : { failedWith: refused }] };
    (window as unknown as { __avalaKeyTest: unknown }).__avalaKeyTest = { ok: replaced };
  }, { refused, gold });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  // The workspace runs on its own key (made up).
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await ai.getByLabel('Provider').selectOption({ label: 'OpenAI' });
  await ai.getByLabel('Model').fill('gpt-5.5');
  await ai.getByLabel('API key').fill(OLD_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('OpenAI key ending AA11');

  await page.goto(`${processUrl}/sources`);
  await upload(page, [CALL]);
  const before = await stored(page);
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  const failed = page.getByRole('alert').filter({ hasText: 'The last reading stopped.' });
  await expect(failed).toHaveText(`The last reading stopped. ${refused}`, { timeout: 20_000 });
  await expect(failed).toContainText('An admin can check it in Settings → AI.');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  // Nothing half-saved: no draft was started, the source is kept.
  const after = await stored(page);
  expect(after.working).toBe(before.working);
  expect(after.sources).toEqual(before.sources);

  // Settings → AI, as the sentence says: the key is refused there too; a new one is pasted, and it works.
  await page.goto('/settings/ai');
  await ai.getByRole('button', { name: 'Test this key' }).click();
  await expect(ai.getByRole('alert')).toHaveText('The AI provider refused the key.');
  await ai.getByRole('button', { name: 'Change' }).click();
  await ai.getByLabel('Provider').selectOption({ label: 'OpenAI' });
  await ai.getByLabel('Model').fill('gpt-5.5');
  await ai.getByLabel('API key').fill(NEW_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('OpenAI key ending BB22');
  await page.evaluate(() => {
    sessionStorage.setItem('made-up-key-replaced', 'yes');
    (window as unknown as { __avalaKeyTest: unknown }).__avalaKeyTest = { ok: true };
  });
  await ai.getByRole('button', { name: 'Test this key' }).click();
  await expect(ai.getByRole('status')).toContainText('The key works with gpt-5.5.');

  // Back on Sources: the reading again, and the process started from it.
  await page.goto(`${processUrl}/sources`);
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  const start = page.getByTestId('change-review').getByRole('button', { name: 'Start the process from this' });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await start.click();
  await expect.poll(async () => (await stored(page)).working && (await workingModel(page)).steps.length, { timeout: 20_000 }).toBe(gold.steps.length);
});

test('a source archived between a reading and its review: the review says so, and reading again leaves it out', async ({ page }) => {
  test.setTimeout(150_000);
  // The second reading reads the call alone: what came from the deep dive now quotes the call (a stand-in's shortcut).
  const callOnly = JSON.parse(JSON.stringify(gold).replaceAll('"sourceId":"call-2"', '"sourceId":"call-1"')) as ProcessModel;
  await withStandIns(page, { extraction: [gold, callOnly] });
  await signInAndCreateProcess(page);
  await upload(page, [CALL, DEEP_DIVE]);
  const deepDive = titleFromFileName(DEEP_DIVE.split('/').pop()!);

  await page.getByRole('button', { name: 'Read 2 sources' }).click();
  const review = page.getByTestId('change-review');
  await expect(review.getByRole('button', { name: 'Start the process from this' })).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('archived-since')).toHaveCount(0);

  // The deep dive is archived while the review is open: the review says what that means, and nothing was saved.
  await page.getByTestId('source-row').filter({ hasText: deepDive }).getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByTestId('archived-since')).toHaveText(archivedSinceLine([deepDive])!);
  expect((await stored(page)).working).toBeNull();
  expect((await stored(page)).sources).toEqual(['call-1', 'call-2 (archived)']);

  // Reading again reads the call alone; the line goes, and the process starts with nothing from the deep dive.
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  await expect(page.getByTestId('archived-since')).toHaveCount(0, { timeout: 30_000 });
  const start = review.getByRole('button', { name: 'Start the process from this' });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await start.click();
  await expect.poll(async () => (await stored(page)).working !== null && (await workingModel(page)).steps.length, { timeout: 20_000 }).toBe(gold.steps.length);
  expect(quotedKeys(await workingModel(page)).has('call-2')).toBe(false);
});
