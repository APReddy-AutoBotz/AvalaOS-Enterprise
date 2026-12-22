// Night 2 of 9 to 10 December 2026, second chat, item 2: the second chat's screens for accessibility and narrow
// windows. On Sources, Process, Assessment, Closing the gaps, Discovery and Ask Avala's tabs: axe at WCAG 2 A and AA
// finds no serious or critical fault; every action tried is done by keyboard alone; what an action did is announced
// (a status or an alert); and at 380 pixels wide nothing is cut off: the page does not scroll sideways and no control
// runs past the window's edge. Discovery's cards and "Answer several" are scanned in discovery-a11y.spec.ts.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

/** axe at WCAG 2 A and AA on one part of the page: no serious or critical fault. */
async function noSeriousFaults(page: Page, selector: string, what: string) {
  const result = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${what}: ${v.id} (${v.nodes.map(n => n.target.join(' ')).slice(0, 5).join(', ')})`)).toEqual([]);
}

/**
 * At the window's width, nothing is cut off: the page does not scroll sideways, and no visible control or line of
 * text in `selector` runs past the window's right edge (a table that scrolls inside its own box is allowed).
 */
async function nothingCutOff(page: Page, selector: string, what: string) {
  const out = await page.evaluate(sel => {
    const width = document.documentElement.clientWidth;
    const bad: string[] = [];
    if (document.documentElement.scrollWidth > width + 1) bad.push(`the page scrolls sideways (${document.documentElement.scrollWidth} > ${width})`);
    const root = document.querySelector(sel);
    if (!root) return [`${sel} not found`];
    const inScroller = (el: Element) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX)) return true; } return false; };
    for (const el of Array.from(root.querySelectorAll('button, a, input, select, textarea, h1, h2, h3, h4, p, label'))) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.right > width + 1 && !inScroller(el)) bad.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 40)}" ends at ${Math.round(r.right)}`);
    }
    return bad.slice(0, 8);
  }, selector);
  expect(out, what).toEqual([]);
}

/**
 * One press of Tab. Past the page's last control, Chrome brings the focus round to the page's first control; Firefox
 * sends it to its own toolbar, which a test browser does not have, so the focus stays where it was (on the control,
 * or on the page). A person's next press would come round to the top: so does this.
 */
async function tabOnce(page: Page) {
  const before = await page.evaluateHandle(() => document.activeElement);
  await page.keyboard.press('Tab');
  const stuck = await before.evaluate(el => document.activeElement === el);
  await before.dispose();
  if (stuck) await page.evaluate(() => {
    const first = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')]
      .find(el => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
    first?.focus();
  });
}

/**
 * Presses Tab until the control has the focus, within `max` presses: it is reached by keyboard. With `fromTop`, the
 * keyboard starts from the top of the page, as after a page opens, whatever an earlier step left focused.
 */
async function tabTo(page: Page, control: Locator, max = 80, fromTop = false) {
  await control.waitFor();
  if (fromTop) await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  for (let i = 0; i < max; i++) {
    if (await control.evaluate(el => el === document.activeElement)) return;
    await tabOnce(page);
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

    test('Sources, Process and Assessment: no serious fault, nothing cut off', async ({ page }) => {
      test.setTimeout(150_000);
      await withStandIns(page, { answerFromNotes: [{ answers: [] }] });
      const processUrl = await sampleProcess(page);
      await page.goto(`${processUrl}/sources`);
      await page.getByLabel('Upload source files').setInputFiles(['eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt']);
      await expect(page.getByTestId('source-row')).toHaveCount(1, { timeout: 20_000 });
      await noSeriousFaults(page, 'main', 'sources');
      await nothingCutOff(page, 'main', 'sources');

      await page.goto(`${processUrl}/process`);
      await expect(page.getByRole('tab', { name: /^Steps/ })).toBeVisible();
      await noSeriousFaults(page, 'main', 'process');
      await nothingCutOff(page, 'main', 'process');

      await page.goto(`${processUrl}/assessment`);
      await expect(page.getByTestId('questions-line')).toBeVisible();
      await noSeriousFaults(page, 'main', 'assessment');
      await nothingCutOff(page, 'main', 'assessment');

      await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
      const assistant = page.getByTestId('gaps-assistant');
      await assistant.getByTestId('gaps-view-wait').click();
      await assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /vendor credit notes/ }).click();
      await noSeriousFaults(page, '[data-testid="gaps-assistant"]', 'closing the gaps');
      await nothingCutOff(page, '[data-testid="gaps-assistant"]', 'closing the gaps');
    });

    test('Ask Avala\'s Ask, Questions and Suggestions tabs: no serious fault, nothing cut off', async ({ page }) => {
      test.setTimeout(150_000);
      await withStandIns(page, { answerFromNotes: [{ answers: [] }], askProcess: [{ sentences: [] }] });
      const processUrl = await sampleProcess(page);
      await page.goto(`${processUrl}/process`);
      await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
      const panel = page.getByTestId('ask-panel');
      for (const tab of [/^Ask$/, /^Questions/, /^Suggestions$/, /^Discovery/]) {
        await panel.getByRole('tab', { name: tab }).click();
        await noSeriousFaults(page, '[data-testid="ask-panel"]', `ask avala ${tab}`);
        await nothingCutOff(page, '[data-testid="ask-panel"]', `ask avala ${tab}`);
      }
    });

    test('"Tell us in your own words" and Discovery\'s first screen: no serious fault, nothing cut off', async ({ page }) => {
      test.setTimeout(120_000);
      await withStandIns(page, { extraction: [gold] });
      await signInAndCreateProcess(page);
      await noSeriousFaults(page, 'main', 'own words');
      await nothingCutOff(page, 'main', 'own words');
      await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
      await expect(page.getByTestId('ask-panel').getByTestId('discovery')).toBeVisible();
      await noSeriousFaults(page, '[data-testid="ask-panel"]', 'discovery describe');
      await nothingCutOff(page, '[data-testid="ask-panel"]', 'discovery describe');
    });
  });
}

test('by keyboard alone: a role added on the Process stage, said as saved', async ({ page }) => {
  test.setTimeout(90_000);
  await signInAndCreateProcess(page);
  await page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name: 'Process' }).click();
  await page.getByRole('button', { name: 'Start the process model' }).click();
  const tab = page.getByRole('tab', { name: /^Roles and systems/ });
  await tabTo(page, tab);
  await page.keyboard.press('Enter');
  const box = page.getByLabel('New role', { exact: true });
  await tabTo(page, box);
  await page.keyboard.type('AP Clerk');
  await tabTo(page, page.getByRole('button', { name: 'Add role' }));
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Name of role AP Clerk')).toBeVisible();
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
});

test('by keyboard alone: a question answered in Closing the gaps, and what was saved announced', async ({ page }) => {
  test.setTimeout(120_000);
  const processUrl = await sampleProcess(page);
  await page.goto(`${processUrl}/assessment`);
  await tabTo(page, page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }));
  await page.keyboard.press('Enter');
  const assistant = page.getByTestId('gaps-assistant');
  await tabTo(page, assistant.getByTestId('gaps-view-wait'));
  await page.keyboard.press('Enter');
  await tabTo(page, assistant.getByRole('list', { name: 'Questions' }).getByRole('button', { name: /vendor credit notes/ }));
  await page.keyboard.press('Enter');
  const card = assistant.getByTestId('gap-question');
  await tabTo(page, card.getByLabel('Answer'));
  await page.keyboard.type('Credit notes go to the AP lead.');
  await tabTo(page, card.getByRole('button', { name: 'Save answer' }));
  await page.keyboard.press('Enter');
  // What was saved is said in a region a screen reader reads out, and the next question has the focus.
  await expect(assistant.getByTestId('gaps-saved')).toHaveText(/^Saved\. /);
  await expect(assistant.getByTestId('gaps-saved')).toHaveAttribute('role', 'status');
  await expect(assistant.getByTestId('gap-question-heading')).toBeFocused();
  await expect(assistant.getByTestId('gap-question-heading')).not.toHaveText('How are vendor credit notes processed?');
  const q = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model.openQuestions.find((x: { question: string }) => x.question === 'How are vendor credit notes processed?'), KEY);
  expect(q.status).toBe('answered');
});

test('by keyboard alone: a question asked on Ask Avala\'s Ask tab, its answer in a live region', async ({ page }) => {
  test.setTimeout(120_000);
  await withStandIns(page, { askProcess: [{ sentences: [] }] });
  const processUrl = await sampleProcess(page);
  await page.goto(`${processUrl}/process`);
  await expect(page.getByTestId('save-state')).toBeVisible();
  // The top bar comes first in the keyboard's order: the first control on the page is its first link. From there,
  // Tab reaches "Ask Avala". (Chrome carries on from where the focus last was, not from the top, so the walk starts
  // at the bar's first link rather than relying on where the page put it.)
  const first = await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);
    return all[0]?.closest('header') ? 'header' : all[0]?.outerHTML.slice(0, 80);
  });
  expect(first).toBe('header');
  await page.getByRole('banner').getByRole('link').first().focus();
  await tabTo(page, page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }), 10);
  await page.keyboard.press('Enter');
  const panel = page.getByTestId('ask-panel');
  await expect(panel).toBeVisible();
  const box = panel.getByLabel('Your question');
  await tabTo(page, box);
  await page.keyboard.type('Who approves the invoices?');
  await page.keyboard.press('Enter');
  await expect(panel.getByTestId('ask-turn')).toContainText('Who approves the invoices?');
  // The turns are in a polite live region, so the answer or its failure is read out.
  await expect(panel.locator('[aria-live="polite"]').filter({ has: page.getByTestId('ask-turn') })).toHaveCount(1);
});
