// The demo's recorded sample call (third chat, 20 December 2026; `claude/demo-recorded-call-plan-20-dec.md`): a
// visitor sees the requirements assistant at work on the invoice sample, from public/demo-data/sample-call.json,
// played through the call's own screens: the briefing, the notes one at a time with the suggested next question in
// its words, and the review with answers to tick. It is marked as a recording on every screen, calls nothing outside
// the page, keeps nothing in the device's storage and offers no Save; the sample itself is unchanged after it.
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { shot } from './helpers.ts';

const P = 'd56f924f-c123-47db-9375-b25564fb0d1f'; // the sample process in public/demo-data/sample.json
const BANNER = 'A recorded sample call. Made-up: the notes, and what Avala OS found in them, were written in advance for this sample. Nothing here is read by the AI, and nothing is saved.';

const axe = async (page: Page) => {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
};
const storageKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage));

test('the recorded sample call plays from the briefing to the review, marked as a recording, saving nothing', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1:4173/')) outside.push(r.url()); });

  // The call page of the sample offers it above the briefing.
  await page.goto(`/demo/process/${P}/call`);
  await expect(page.getByTestId('call-briefing')).toBeVisible();
  await expect(page.getByTestId('recording-card')).toContainText('See the assistant at work on this sample');
  await axe(page);
  await page.getByTestId('play-recording').click();

  // The briefing: the recording's attendee and length, which cannot be changed.
  await expect(page.getByTestId('recording-banner')).toHaveText(BANNER);
  await expect(page.getByTestId('call-briefing')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Process owner or SME', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Add a question of your own')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Move up' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Leave out' })).toHaveCount(0);
  await axe(page);
  await shot(page, '200-demo-recording-briefing');
  await page.getByTestId('start-panel').click();

  // The panel, note by note: the notes box, End and Download are not offered.
  const panel = page.getByTestId('call-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('recording-banner')).toHaveText(BANNER);
  await expect(page.getByTestId('recording-step')).toHaveText('Note 1 of 6');
  await expect(panel.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByTestId('end-call')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Download' })).toHaveCount(0);
  await expect(page.getByTestId('ai-used')).toHaveCount(0);
  await expect(page.getByTestId('private-line')).toHaveCount(0);
  await expect(panel).toContainText('The policy is right: 2% or INR 5,000, whichever is lower.');
  await expect(page.getByTestId('ask-next-question')).toContainText(/volume/i);
  await axe(page);
  await shot(page, '201-demo-recording-note-1');

  for (const n of [2, 3, 4]) {
    await page.getByTestId('recording-next').click();
    await expect(page.getByTestId('recording-step')).toHaveText(`Note ${n} of 6`);
  }
  await expect(panel).toContainText('The AP Clerk does the three-way match.');
  // The question the notes raised is the one suggested next, in its own words.
  await expect(page.getByTestId('ask-next-question')).toHaveText('Who looks at a variance while the buyer is on leave?');
  await expect(page.getByTestId('raised')).toContainText('Who looks at a variance while the buyer is on leave?');
  await shot(page, '202-demo-recording-raised');
  await page.getByTestId('recording-next').click();
  await page.getByTestId('recording-next').click();
  await expect(page.getByTestId('recording-step')).toHaveText('Note 6 of 6');
  await expect(page.getByTestId('recording-next')).toHaveText('End the call and review');
  await page.getByTestId('recording-next').click();

  // The review: answers to tick, the two conflicts to choose, and no Save.
  const review = page.getByTestId('call-review');
  await expect(review).toBeVisible();
  await expect(page.getByTestId('recording-banner')).toHaveText(BANNER);
  const answers = page.getByTestId('review-answers');
  await expect(answers.getByRole('checkbox')).toHaveCount(4);
  for (const words of ['AP tracker (Excel on SharePoint)', 'AP Clerk', 'SAP S/4HANA', 'category manager']) await expect(answers).toContainText(words);
  await answers.getByRole('checkbox').first().uncheck();
  await expect(answers.getByRole('checkbox').first()).not.toBeChecked();
  await expect(page.getByTestId('review-choose')).toBeVisible();
  await expect(page.getByTestId('save-call')).toHaveCount(0);
  await expect(page.getByTestId('review-line')).toHaveText('Tick what you would keep. In this recording nothing is saved.');
  await expect(page.getByTestId('nothing-saved')).toHaveText('This is a recording: nothing is saved. In a workspace, Save keeps the notes as a source and records what you ticked.');
  await axe(page);
  await shot(page, '203-demo-recording-review');

  // Nothing was kept, and nothing outside the page was asked.
  expect((await storageKeys(page)).filter(k => k.startsWith('avala:'))).toEqual([]);
  expect(outside).toEqual([]);

  // Play it again starts over at the briefing; Back to the sample opens the questions.
  await page.getByTestId('recording-again').click();
  await expect(page.getByTestId('call-briefing')).toBeVisible();
  await page.getByTestId('start-panel').click();
  await expect(page.getByTestId('recording-step')).toHaveText('Note 1 of 6');
  for (let i = 0; i < 6; i++) await page.getByTestId('recording-next').click();
  await page.getByTestId('recording-back').click();
  await expect(page).toHaveURL(new RegExp(`/demo/process/${P}/documents\\?gaps=all$`));
  await expect(page.getByTestId('prepare-call')).toBeVisible();
});

test('the address opens the recording directly, and Closing the gaps offers it beside Prepare a call', async ({ page, context }) => {
  await page.goto(`/demo/process/${P}/call?recording=sample`);
  await expect(page.getByTestId('recording-banner')).toHaveText(BANNER);
  await expect(page.getByTestId('call-briefing')).toBeVisible();
  await expect(page.getByTestId('start-panel')).toHaveText('Play the recorded sample call');

  await page.goto(`/demo/process/${P}/documents?gaps=all`);
  const prepare = page.getByTestId('prepare-call');
  await expect(prepare.getByTestId('play-recorded-call')).toHaveText('Play a recorded call');
  const [call] = await Promise.all([context.waitForEvent('page'), prepare.getByTestId('play-recorded-call').click()]);
  await expect(call).toHaveURL(new RegExp(`/demo/process/${P}/call\\?recording=sample$`));
  await expect(call.getByTestId('recording-banner')).toBeVisible();
});

test('the demo’s own call is unchanged beside the recording', async ({ page }) => {
  await page.goto(`/demo/process/${P}/call`);
  await page.getByRole('checkbox', { name: 'Process owner or SME', exact: true }).check();
  await expect(page.getByTestId('no-ai-line')).toBeVisible();
  await page.getByTestId('start-panel').click();
  await expect(page.getByTestId('recording-banner')).toHaveCount(0);
  await expect(page.getByTestId('end-call')).toBeVisible();
});
