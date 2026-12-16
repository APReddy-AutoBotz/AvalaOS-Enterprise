// The call screens on a tablet and in a narrow window (plan `claude/plan-12-to-13-dec.md`, third chat, block 5), by
// touch. Two made-up calls are run on each: one with notes (the briefing, the panel, the review with an answer and a
// choice to pick, the saved screen) and one "Ask only" (its panel, and the review with the meeting's transcript).
// On every screen: nothing scrolls sideways, no control is cut at the window's edge, nothing is clipped, and on a touch
// screen every control is at least 36 pixels tall and 24 wide (WCAG 2.2 asks 24 by 24), the call's main actions 44.
// Every word typed here is made up for Avala OS.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { CALL_WORDS as W } from '../../domain/meeting/words.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const SLA = 'What turnaround should buyers meet when AP refers a variance?';
const NOTE = 'Made up for Avala OS: buyers answer a variance within two working days; the policy tolerance is two percent.';
const VTT = ['WEBVTT', '', '00:04:10.000 --> 00:04:20.000', '<v Ravi Kumar>Made up for Avala OS: buyers answer a variance within two working days.', ''].join('\n');
// What the stand-in finds: an answer to a plain question, and one to a choice (the review's "pick the answer").
const replies = {
  answerFromNotes: [{ answers: [
    { questionId: `@${SLA}`, value: 'Within two working days.', interface: '', certainty: 'stated', segmentId: '@within two working days', excerpt: 'buyers answer a variance within two working days' },
    { questionId: '@Which is right? Price tolerance', value: 'The policy: 2%', interface: '', certainty: 'stated', segmentId: '@within two working days', excerpt: 'the policy tolerance is two percent' },
  ] }],
  discoveryQuestions: [{ questions: [], wanted: [] }],
};

/** The call's main actions, which a touch screen makes at least 44 pixels tall. */
const MAIN = ['asked', 'end-call', 'end-and-review', 'save-call', 'add-transcript'];

/** What is wrong with the window as it shows now: sideways scrolling, a control cut at the edge or too small to touch, text clipped. */
async function problems(page: Page, touch: boolean): Promise<string[]> {
  return page.evaluate(({ touch, MAIN }) => {
    const out: string[] = [];
    const width = window.innerWidth;
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollWidth > width + 1) out.push(`the page scrolls sideways: ${root.scrollWidth} > ${width}`);
    const nameOf = (el: Element) => (el.getAttribute('aria-label') || el.getAttribute('data-testid') || el.textContent || el.getAttribute('placeholder') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 50);
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, summary, [role="button"]')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      // A control kept only for a screen reader or behind a button (the file chooser) is not tapped.
      if (r.width <= 2 || r.height <= 2) continue;
      if (r.left < -1 || r.right > width + 1) out.push(`cut at the edge: "${nameOf(el)}" (${Math.round(r.left)} to ${Math.round(r.right)})`);
      if (!touch) continue;
      // A box ticked by tapping its words is as large as its label.
      const box = el.matches('input[type=checkbox], input[type=radio]') && el.closest('label') ? el.closest('label')!.getBoundingClientRect() : r;
      const main = MAIN.includes(el.getAttribute('data-testid') ?? '');
      if (box.height < (main ? 44 : 36) - 0.5 || box.width < 24) out.push(`too small to touch: "${nameOf(el)}" ${Math.round(box.width)} by ${Math.round(box.height)}`);
    }
    // Text clipped: a box that hides what overflows it, holding more than it shows.
    for (const el of document.querySelectorAll('main *')) {
      const cs = getComputedStyle(el);
      if (!['hidden', 'clip'].includes(cs.overflowX) || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') continue;
      // Kept only for a screen reader (a box of one pixel) is not clipped text.
      if ((el as HTMLElement).clientWidth <= 2) continue;
      if ((el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1 && (el.textContent ?? '').trim()) out.push(`text clipped: "${nameOf(el)}"`);
    }
    return out;
  }, { touch, MAIN });
}

async function check(page: Page, touch: boolean, where: string) {
  expect(await problems(page, touch), where).toEqual([]);
}

async function processWithRecord(page: Page, context: BrowserContext) {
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
  return processUrl;
}

async function briefing(page: Page, processUrl: string) {
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const prepare = page.getByTestId('gaps-assistant').getByTestId('prepare-call');
  const [call] = await Promise.all([page.waitForEvent('popup'), prepare.getByRole('button', { name: 'Prepare a call' }).click()]);
  await expect(call.getByTestId('call-briefing')).toBeVisible();
  return call;
}

const LAYOUTS = [
  { name: 'a tablet held upright', viewport: { width: 768, height: 1024 }, touch: true },
  { name: 'a tablet held sideways', viewport: { width: 1024, height: 768 }, touch: true },
  { name: 'a narrow window', viewport: { width: 380, height: 800 }, touch: false },
] as const;

for (const l of LAYOUTS) {
  test.describe(l.name, () => {
    test.use({ viewport: l.viewport, hasTouch: l.touch, isMobile: l.touch });
    // Taps on a touch screen, clicks in a window.
    const press = (x: ReturnType<Page['getByTestId']>) => (l.touch ? x.tap() : x.click());

    test(`${l.name}: a call with notes, from the briefing to the saved screen`, async ({ page, context }) => {
      test.setTimeout(180_000);
      const processUrl = await processWithRecord(page, context);
      const call = await briefing(page, processUrl);
      if (l.touch) expect(await call.evaluate(() => matchMedia('(pointer: coarse)').matches), 'a touch screen').toBe(true);
      await press(call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }));
      await expect(call.getByRole('checkbox', { name: 'Process owner or SME', exact: true })).toBeChecked();
      await check(call, l.touch, 'the briefing');
      await press(call.getByTestId('start-panel'));
      const panel = call.getByTestId('call-panel');
      await expect(panel).toBeVisible();
      await call.getByRole('textbox', { name: 'Your notes' }).fill(NOTE);
      await call.getByRole('textbox', { name: 'Your notes' }).press('Enter');
      await expect(call.getByTestId('notes')).toContainText('within two working days');
      await check(call, l.touch, 'the panel');
      await press(panel.getByTestId('asked'));
      await press(call.getByTestId('end-call'));
      await check(call, l.touch, 'the end of the call');
      await press(call.getByTestId('end-and-review'));
      const review = call.getByTestId('call-review');
      await expect(review.getByTestId('review-answers')).toContainText(SLA, { timeout: 30_000 });
      await expect(review.getByTestId('review-choose')).toBeVisible();
      await check(call, l.touch, 'the review');
      await press(review.getByTestId('save-call'));
      await expect(call.getByTestId('call-saved')).toBeVisible();
      await check(call, l.touch, 'the saved screen');
    });

    test(`${l.name}: an Ask only call, its panel and the review with the meeting's transcript`, async ({ page, context }) => {
      test.setTimeout(180_000);
      const processUrl = await processWithRecord(page, context);
      const call = await briefing(page, processUrl);
      await press(call.getByRole('checkbox', { name: 'Process owner or SME', exact: true }));
      await press(call.getByTestId('call-mode').getByRole('button', { name: W.modeAskOnly }));
      await expect(call.getByTestId('ask-only-help')).toBeVisible();
      await check(call, l.touch, 'the briefing, Ask only');
      await press(call.getByTestId('start-panel'));
      const panel = call.getByTestId('call-panel');
      await expect(panel).toHaveAttribute('data-mode', 'ask-only');
      await check(call, l.touch, 'the Ask only panel');
      await press(panel.getByTestId('asked'));
      await press(panel.getByRole('button', { name: 'Skip' }));
      await press(panel.getByRole('button', { name: 'Someone else knows' }));
      await panel.getByLabel('Who knows?').fill('Meera');
      await check(call, l.touch, 'the Ask only panel, leaving a question with someone');
      await press(panel.getByRole('button', { name: 'Leave it with them' }));
      await press(call.getByTestId('end-call'));
      await press(call.getByTestId('end-and-review'));
      const review = call.getByTestId('call-review');
      await expect(review).toBeVisible();
      await check(call, l.touch, 'the Ask only review');
      await review.getByTestId('transcript-file').setInputFiles({ name: 'Made-up meeting.vtt', mimeType: 'text/vtt', buffer: Buffer.from(VTT) });
      await expect(review.getByTestId('review-answers')).toContainText(SLA, { timeout: 30_000 });
      await check(call, l.touch, 'the Ask only review with the transcript');
    });
  });
}
