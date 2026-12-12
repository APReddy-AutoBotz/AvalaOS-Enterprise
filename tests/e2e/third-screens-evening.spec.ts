// The third chat's newer screens by keyboard, screen reader and in a narrow window (block 3 of the review of the
// twenty-second release's walk, 12 December 2026), as the other chats did for theirs: the Board with sprints, Flows
// with "Find a step", and the call's review with a meeting's transcript. Each: axe's WCAG 2 A and AA checks with no
// serious or critical fault; every control reached with Tab, visible when it has focus, and named; the actions done
// by keyboard; and at 380 pixels nothing runs off the page (what is wider scrolls in its own box). Made-up content.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { CALL_WORDS as W } from '../../domain/meeting/words.ts';
import { FIND_WORDS as F } from '../../domain/flowchart/find.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();

async function noSeriousFaults(page: Page, selector: string) {
  const r = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** At 380 pixels wide the page does not run off to the side; anything wider scrolls inside its own box. */
async function fitsAt380(page: Page) {
  await page.setViewportSize({ width: 380, height: 800 });
  await page.waitForTimeout(300);
  const over = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean => { for (let x = el; x; x = x.parentElement) { const s = getComputedStyle(x); if ((s.overflowX === 'auto' || s.overflowX === 'scroll' || s.overflowX === 'hidden') && x !== document.documentElement && x !== document.body) return true; } return false; };
    const cut = [...document.querySelectorAll('main *')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > w + 1 && !scrolls(el.parentElement);
    }).slice(0, 5).map(el => `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}: ${(el.textContent ?? '').trim().slice(0, 40)}`);
    return { page: document.documentElement.scrollWidth - w, cut };
  });
  expect(over.cut).toEqual([]);
  expect(over.page).toBeLessThanOrEqual(1);
}

/**
 * Tab from the first control of `within` to the end of it: every stop is named and visible, and the names wanted
 * are among them. Returns the names reached.
 */
async function tabThrough(page: Page, within: string, wanted: (string | RegExp)[], max = 80) {
  await page.locator(within).first().evaluate(box => {
    // The first control Tab would reach: one that takes Tab (not tabindex -1, such as a hidden file input) and is drawn.
    const f = [...box.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]')]
      .find(el => el.tabIndex >= 0 && el.getBoundingClientRect().width > 2 && el.getBoundingClientRect().height > 2);
    f?.focus();
  });
  const stops: { name: string; visible: boolean; inside: boolean }[] = [];
  for (let n = 0; n < max; n++) {
    const s = await page.evaluate(sel => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const box = document.querySelector(sel);
      const by = el.getAttribute('aria-labelledby');
      const label = (el as HTMLInputElement).labels?.[0]?.textContent;
      const name = (el.getAttribute('aria-label') ?? (by ? by.split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ') : null) ?? label ?? el.textContent ?? el.getAttribute('title') ?? '').replace(/\s+/g, ' ').trim();
      const r = el.getBoundingClientRect();
      return { name, visible: r.width > 2 && r.height > 2, inside: Boolean(box?.contains(el)) };
    }, within);
    if (!s || !s.inside) break;
    stops.push(s);
    await page.keyboard.press('Tab');
  }
  expect(stops.filter(s => !s.name), 'every stop has a name').toEqual([]);
  expect(stops.filter(s => !s.visible).map(s => s.name), 'every stop can be seen').toEqual([]);
  for (const w of wanted) expect(stops.some(s => (typeof w === 'string' ? s.name === w : w.test(s.name))), `Tab reaches ${w}`).toBe(true);
  return stops.map(s => s.name);
}

/** Focus a control as Tab would reach it, and press a key. */
async function press(page: Page, target: ReturnType<Page['locator']>, key = 'Enter') {
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press(key);
}

test('the Board with sprints: no serious fault; sprints planned, started, viewed and completed by keyboard; dialogs close with Escape; nothing cut off at 380 pixels', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInAndCreateProcess(page);
  await page.goto('/board');
  const board = page.getByTestId('board');
  await board.getByRole('button', { name: 'New project' }).click();
  await board.getByLabel('New project name').fill('Made-up website');
  await board.getByRole('button', { name: 'Create project' }).click();
  for (const title of ['Made-up pay by card', 'Made-up show receipts', 'Made-up refund a card']) {
    await board.getByRole('button', { name: 'New item' }).click();
    const d = page.getByTestId('new-item');
    await d.getByLabel('Kind').selectOption({ label: 'Story' });
    await d.getByLabel('Title').fill(title);
    await d.getByRole('button', { name: 'Add item' }).click();
    await expect(d).toHaveCount(0);
  }

  // Sprints by keyboard: open, add one, start it; Escape closes and focus is back on the button.
  const sprintsButton = board.getByRole('button', { name: 'Sprints', exact: true });
  await press(page, sprintsButton);
  const sprints = page.getByTestId('sprints');
  await press(page, sprints.getByRole('button', { name: 'New sprint' }));
  await expect(sprints.getByLabel('Sprint name')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Made-up goal');
  await press(page, sprints.getByRole('button', { name: 'Add sprint' }));
  await press(page, sprints.getByTestId('sprint-row').first().getByRole('button', { name: 'Start' }));
  await expect(sprints.getByTestId('sprint-row').first()).toContainText('Active');
  await noSeriousFaults(page, '[data-testid="sprints"]');
  await page.keyboard.press('Escape');
  await expect(sprints).toHaveCount(0);
  await expect(sprintsButton).toBeFocused();

  // Two items into the sprint from their panels, by keyboard.
  const panel = page.getByTestId('item-panel');
  for (const title of ['Made-up pay by card', 'Made-up show receipts']) {
    await press(page, board.getByTestId('board-card').filter({ hasText: title }).getByRole('button'));
    await panel.getByLabel('Sprint').focus();
    await panel.getByLabel('Sprint').selectOption({ label: 'Sprint 1 (active)' });
    if (title === 'Made-up pay by card') await panel.getByLabel('Status').selectOption({ label: 'Done' });
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  }
  await board.getByLabel('Sprint', { exact: true }).focus();
  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'Sprint 1 (active)' });
  await expect(board.getByTestId('board-card')).toHaveCount(2);

  // The board: named, reachable, no serious fault; the burndown opened by keyboard.
  await tabThrough(page, 'main', ['Sprints', /^Complete sprint$/, 'Show the burndown and cycle time', 'Export', 'New item', /^Made-up pay by card/]);
  await press(page, page.getByTestId('sprint-flow').getByRole('button', { name: 'Show the burndown and cycle time' }));
  await expect(page.getByTestId('burndown')).toBeVisible();
  await noSeriousFaults(page, 'main');

  // Complete by keyboard: Escape closes the dialog first, with focus back on its button; then completed.
  const completeButton = board.getByTestId('sprint-bar').getByRole('button', { name: 'Complete sprint' });
  await press(page, completeButton);
  const complete = page.getByTestId('complete-sprint');
  await expect(complete).toBeVisible();
  await noSeriousFaults(page, '[data-testid="complete-sprint"]');
  await page.keyboard.press('Escape');
  await expect(complete).toHaveCount(0);
  await expect(completeButton).toBeFocused();
  await press(page, completeButton);
  await press(page, complete.getByRole('button', { name: 'Complete sprint' }));
  await expect(complete).toHaveCount(0);

  await board.getByLabel('Sprint', { exact: true }).selectOption({ label: 'Sprint 1 (completed)' });
  await expect(board.getByTestId('board-card')).toHaveCount(1);
  await fitsAt380(page);
  await noSeriousFaults(page, 'main');
});

test('Flows with "Find a step": no serious fault; a step found and picked by keyboard alone; nothing cut off at 380 pixels', async ({ page }) => {
  test.setTimeout(150_000);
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
  await page.reload();
  await stage(page, 'Flows');
  const find = page.getByTestId('find-step');
  await expect(find).toBeVisible();
  await tabThrough(page, '[data-testid="find-step"]', [F.label]);

  // Type, Tab to the steps found, Enter on one: the step is outlined and said.
  const box = find.getByLabel(F.label);
  await box.focus();
  await page.keyboard.type('invoice');
  const first = find.getByTestId('find-results').getByRole('button').first();
  await expect(first).toBeVisible();
  for (let n = 0; n < 4 && !(await first.evaluate(el => el === document.activeElement)); n++) await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('found-step')).toBeInViewport();
  await expect(page.getByTestId('find-shown')).toContainText('It is outlined on the map.');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  // The result and the line are read out: the line is a status.
  await expect(page.getByTestId('find-shown')).toHaveAttribute('role', 'status');
  await noSeriousFaults(page, 'main');

  // Enter in the box takes the first step found; Clear by keyboard takes the outline away.
  await box.focus();
  await page.keyboard.press('Enter');
  await press(page, find.getByRole('button', { name: F.clear }));
  await expect(page.getByTestId('found-step')).toHaveCount(0);

  await box.focus();
  await page.keyboard.type('invoice');
  await fitsAt380(page);
  await noSeriousFaults(page, 'main');
});

// ---------------------------------------------------------------------- the call's review with a meeting's transcript

const SLA = 'What turnaround should buyers meet when AP refers a variance?';
const VTT = [
  'WEBVTT', '',
  '00:00:05.000 --> 00:00:09.000', '<v Priya Shah>Made up for Avala OS: good morning, shall we start?', '',
  '00:04:10.000 --> 00:04:20.000', '<v Ravi Kumar>Made up for Avala OS: buyers answer a variance within two working days.', '',
].join('\n');
const replies = {
  answerFromNotes: [{ answers: [{ questionId: `@${SLA}`, value: 'Within two working days.', interface: '', certainty: 'stated', segmentId: '@within two working days', excerpt: 'buyers answer a variance within two working days' }] }],
  discoveryQuestions: [{ questions: [], wanted: [] }],
};

async function reviewWithTranscript(page: Page, context: BrowserContext) {
  await context.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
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
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await call.getByTestId('call-mode').getByRole('button', { name: W.modeAskOnly }).click();
  await call.getByTestId('start-panel').click();
  const panel = call.getByTestId('call-panel');
  await panel.getByTestId('private-line').getByRole('button', { name: 'Got it' }).click();
  await panel.getByTestId('asked').click();
  await call.getByTestId('end-call').click();
  await call.getByTestId('end-and-review').click();
  const review = call.getByTestId('call-review');
  await expect(review).toBeVisible({ timeout: 20_000 });
  return { call, review };
}

test('the call\'s review with a transcript: no serious fault; the transcript added and the review saved by keyboard; every stop named and seen; nothing cut off at 380 pixels', async ({ page, context }) => {
  test.setTimeout(180_000);
  const { call, review } = await reviewWithTranscript(page, context);
  await noSeriousFaults(call, '[data-testid="call-review"]');

  // Before a transcript: its button is reached with Tab and named; the file chooser behind it is not a stop of its own.
  await tabThrough(call, '[data-testid="call-review"]', [W.addTranscript, W.save]);
  const add = review.getByTestId('add-transcript');
  const [chooser] = await Promise.all([call.waitForEvent('filechooser'), press(call, add)]);
  await chooser.setFiles({ name: 'Made-up meeting transcript.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT) });
  await expect(review.getByTestId('transcript-status')).toContainText('answered in it', { timeout: 20_000 });
  await expect(review.getByTestId('transcript-status')).toHaveAttribute('role', 'status');

  // After it: the answer's tick and the transcript's own buttons are reached and named; no serious fault.
  await tabThrough(call, '[data-testid="call-review"]', [W.transcriptRemove, W.save]);
  await expect(review.getByTestId('review-answers').getByRole('checkbox').first()).toBeChecked();
  await noSeriousFaults(call, '[data-testid="call-review"]');

  await fitsAt380(call);
  await noSeriousFaults(call, '[data-testid="call-review"]');
  await call.setViewportSize({ width: 1280, height: 900 });
  await press(call, review.getByTestId('save-call'));
  await expect(call.getByTestId('call-saved')).toBeVisible();
});
