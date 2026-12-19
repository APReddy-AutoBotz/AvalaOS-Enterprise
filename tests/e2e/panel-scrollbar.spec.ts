// A card's buttons stay where they are when the panel's scrollbar comes or goes. Its own file, because the browser
// starts with scrollbars that take room, as on Windows and in WebKit's test browser: Playwright hides Chrome's own.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const ends = new Set(gold.events.filter((e: { kind: string }) => e.kind === 'end').map((e: { id: string }) => e.id));
const first = { ...gold, events: gold.events.filter((e: { id: string }) => !ends.has(e.id)), flows: gold.flows.filter((f: { from: string; to: string }) => !ends.has(f.from) && !ends.has(f.to)) };
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt in SAP.';
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);

// Found by the Firefox and WebKit run, 20 December 2026. In WebKit the scrollbar left as Skip was pressed, the card grew 9 px wider, "Why it matters" fitted on one
// line and Skip moved up 24 px under the pointer: the press was lost. Chrome on Linux has scrollbars that take room too.
// In WebKit "scrollbar-gutter: stable" fails this test (the room comes back once the panel scrolls); a scrollbar that
// is always there passes in all three browsers.
test('the panel keeps room for its scrollbar, so the card does not change width when the panel starts or stops scrolling', async ({ page }) => {
  await withStandIns(page, { extraction: [first] });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('discovery');
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await discovery.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
  const card = discovery.getByTestId('discovery-card');
  await expect(card.getByTestId('discovery-question')).toBeVisible({ timeout: 20_000 });
  const widths = await card.evaluate(async el => {
    let body = el.parentElement!;
    while (getComputedStyle(body).overflowY !== 'auto') body = body.parentElement!;
    const measure = () => new Promise<number>(r => requestAnimationFrame(() => r(el.getBoundingClientRect().width)));
    const short = document.createElement('div');
    const tall = document.createElement('div');
    tall.style.height = '4000px';
    body.append(tall);
    const scrolling = await measure();
    tall.remove();
    // Too short to scroll: the card's own content is hidden for the moment.
    const kept = [...body.children] as HTMLElement[];
    kept.forEach(k => { k.dataset.was = k.style.display; k.style.display = k.contains(el) ? '' : 'none'; });
    el.style.maxHeight = '10px'; el.style.overflow = 'hidden';
    body.append(short);
    const still = await measure();
    short.remove();
    el.style.maxHeight = ''; el.style.overflow = '';
    kept.forEach(k => { k.style.display = k.dataset.was ?? ''; });
    return { scrolling, still };
  });
  expect(widths.still).toBe(widths.scrolling);
});
