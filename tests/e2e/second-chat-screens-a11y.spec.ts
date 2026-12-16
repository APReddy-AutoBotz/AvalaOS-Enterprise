// The second chat's screens by keyboard, screen reader and in a narrow window (second pass of 12 December 2026, second
// chat, block 2), for what was added since my-screens-a11y.spec.ts (night of 9 to 10 December 2026): a Word file shaped
// like a meeting transcript and its "Read it as one", a file that cannot be read, the Sources list's buttons, Closing
// the gaps' "Several at once" and the Ask Avala panel's Questions tab. axe at WCAG 2 A and AA finds no serious or
// critical fault; at 380 pixels wide nothing is cut off; every action tried is done by keyboard alone; what it did is
// said in a status a screen reader reads out, and the focus goes where the person carries on.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { docx, p } from '../../domain/ingest/fixtures/awkward/build.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const TEAMS = { name: 'made-up-teams-transcript.docx', mimeType: WORD, buffer: Buffer.from(docx({ body: p('Made-up invoice exceptions review') + p('2 December 2026, 10:00')
  + p('Asha Rao   0:03') + p('We check the invoice against the PO first.') + p('Ben Kumar (Guest)   0:41') + p('And the goods receipt.') + p('Asha Rao   12:45') + p('The buyer has two days.') })) };
const BROKEN = { name: 'made-up-broken.docx', mimeType: WORD, buffer: Buffer.from('not a Word file at all, made up') };
// Playwright takes paths or files made here, not both in one list, so the call is read into one.
const CALL = { name: '01-discovery-call-2026-10-06.vtt', mimeType: 'text/vtt', buffer: fs.readFileSync('eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt') };
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

async function noSeriousFaults(page: Page, selector: string, what: string) {
  const result = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${what}: ${v.id} (${v.nodes.map(n => n.target.join(' ')).slice(0, 5).join(', ')})`)).toEqual([]);
}

/** At the window's width the page does not scroll sideways and no control or line of text runs past its right edge. */
async function nothingCutOff(page: Page, selector: string, what: string) {
  const out = await page.evaluate(sel => {
    const width = document.documentElement.clientWidth;
    const bad: string[] = [];
    if (document.documentElement.scrollWidth > width + 1) bad.push(`the page scrolls sideways (${document.documentElement.scrollWidth} > ${width})`);
    const root = document.querySelector(sel);
    if (!root) return [`${sel} not found`];
    const inScroller = (el: Element) => { for (let q = el.parentElement; q && q !== document.body; q = q.parentElement) { if (/(auto|scroll)/.test(getComputedStyle(q).overflowX)) return true; } return false; };
    for (const el of Array.from(root.querySelectorAll('button, a, input, select, textarea, h1, h2, h3, h4, p, label, li'))) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden' || el.classList.contains('sr-only')) continue;
      if (r.right > width + 1 && !inScroller(el)) bad.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}" ends at ${Math.round(r.right)}`);
    }
    return bad.slice(0, 8);
  }, selector);
  expect(out, what).toEqual([]);
}

/** Presses Tab until the control has the focus, within `max` presses. */
async function tabTo(page: Page, control: Locator, max = 80) {
  await control.waitFor();
  for (let i = 0; i < max; i++) {
    if (await control.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
}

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
  return processUrl;
}

for (const width of [1280, 380]) {
  test.describe(`at ${width} pixels wide`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('Sources with a transcript-shaped Word file and a file that cannot be read: no serious fault, nothing cut off', async ({ page }) => {
      test.setTimeout(120_000);
      await signInAndCreateProcess(page);
      await page.getByLabel('Upload source files').setInputFiles([TEAMS, BROKEN, CALL]);
      await expect(page.getByTestId('upload-note')).toHaveCount(3, { timeout: 20_000 });
      await expect(page.getByTestId('looks-like-transcript')).toContainText(READER_WORDS.looksLikeTranscript);
      // The file that cannot be read says why and is not kept (it was once read as plain text and kept).
      await expect(page.getByTestId('upload-note').filter({ hasText: 'made-up-broken.docx' })).toContainText(READER_WORDS.notWhole('a Word document'));
      await expect(page.getByTestId('source-row')).toHaveCount(2);
      await noSeriousFaults(page, 'main', 'sources');
      await nothingCutOff(page, 'main', 'sources');
      // Each source's buttons say which source they act on: two sources kept, two Archive buttons, each named apart.
      const archive = page.getByRole('button', { name: /^Archive / });
      await expect(archive).toHaveCount(2);
      const names = await archive.evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
      expect(new Set(names).size).toBe(2);
      await expect(page.getByRole('button', { name: /^Read it as one: / })).toHaveCount(1);
    });

    test('Closing the gaps "Several at once" and Ask Avala\'s Questions tab: no serious fault, nothing cut off', async ({ page }) => {
      test.setTimeout(150_000);
      await withStandIns(page, { answerFromNotes: [{ answers: [] }] });
      const processUrl = await sampleProcess(page);
      await page.goto(`${processUrl}/assessment`);
      await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
      const assistant = page.getByTestId('gaps-assistant');
      await assistant.getByRole('tab', { name: /^Several at once/ }).click();
      await assistant.getByLabel('Your answers').fill('Made-up notes: invoices are approved by the AP lead.');
      await noSeriousFaults(page, '[data-testid="gaps-assistant"]', 'several at once');
      await nothingCutOff(page, '[data-testid="gaps-assistant"]', 'several at once');

      await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
      const panel = page.getByTestId('ask-panel');
      await panel.getByRole('tab', { name: /^Questions/ }).click();
      await expect(panel.getByRole('tab', { name: /^Questions/ })).toHaveAttribute('aria-selected', 'true');
      await noSeriousFaults(page, '[data-testid="ask-panel"]', 'questions tab');
      await nothingCutOff(page, '[data-testid="ask-panel"]', 'questions tab');
    });
  });
}

test('by keyboard alone: "Read it as one" and back on the Sources stage, each said and the focus on the way back', async ({ page }) => {
  test.setTimeout(120_000);
  await signInAndCreateProcess(page);
  // The file picker is reached by Tab, and its button shows that it has the focus.
  const picker = page.getByLabel('Upload source files');
  await tabTo(page, picker);
  expect(await page.getByTestId('choose-files').evaluate(el => getComputedStyle(el).boxShadow)).not.toBe('none');
  await picker.setInputFiles([TEAMS]);
  await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
  // The upload's note is in a polite live region.
  await expect(page.locator('[aria-live="polite"]').filter({ has: page.getByTestId('upload-note') })).toHaveCount(1);

  const said = page.getByTestId('sources-said');
  await expect(said).toHaveAttribute('role', 'status');
  const asOne = page.getByRole('button', { name: /^Read it as one: / });
  await tabTo(page, asOne);
  await page.keyboard.press('Enter');
  await expect(said).toContainText('is read as a meeting transcript now; its reading as a Word document is archived.');
  const back = page.getByRole('button', { name: /^Read it as a Word document again: / });
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(said).toContainText('is read as a Word document again; its reading as a transcript is archived.');
  await expect(page.getByRole('button', { name: /^Read it as one: / })).toBeFocused();
});

test('by keyboard alone: a source archived from its own named button', async ({ page }) => {
  test.setTimeout(90_000);
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([CALL]);
  await expect(page.getByTestId('source-row')).toHaveCount(1, { timeout: 20_000 });
  const archive = page.getByRole('button', { name: /^Archive / });
  await expect(archive).toHaveCount(1);
  await tabTo(page, archive);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('source-row')).toContainText('archived');
});

test('by keyboard alone: Ask Avala\'s tabs move with the arrow keys, Home and End, and open the tab reached', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { answerFromNotes: [{ answers: [] }] });
  const processUrl = await sampleProcess(page);
  await page.goto(`${processUrl}/process`);
  await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  const tab = (name: RegExp) => panel.getByRole('tab', { name });
  await tabTo(page, tab(/^Ask$/));
  await page.keyboard.press('ArrowRight');
  await expect(tab(/^Questions/)).toBeFocused();
  await expect(tab(/^Questions/)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(tab(/^Discovery$/)).toBeFocused();
  await expect(tab(/^Discovery$/)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(tab(/^Ask$/)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tab(/^Discovery$/)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tab(/^Ask$/)).toHaveAttribute('aria-selected', 'true');
});
