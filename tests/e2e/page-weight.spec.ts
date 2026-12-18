// What each page downloads, measured in the browser (13 December 2026; the build's own report is
// domain/site/pageWeight.ts): for each screen, opened afresh, the code and styles fetched by the time its first
// heading shows, and once the other pages' files have come. It reports and never fails on weight. It fails only when a heavy reader is
// fetched before it is used: the map editor before a flow is edited, the Word export before a Word file is
// downloaded, pdf.js (nothing in the demo reads a PDF) and the section editor before a section is edited.
import fs from 'node:fs';
import { test, expect, type Page, type Request } from '@playwright/test';

const P = 'd56f924f-c123-47db-9375-b25564fb0d1f'; // the sample process in public/demo-data/sample.json

/** The built file a heavy reader lives in, by the name the build gives it. */
const READERS: Record<string, RegExp> = {
  'the map editor': /\/assets\/BpmnCanvas-[^/]+\.(js|css)$/,
  'the Word export': /\/assets\/docx-[^/]+\.js$/,
  'pdf.js': /\/assets\/pdf(\.worker\.min)?-[^/]+\.m?js$/,
  'the section editor': /\/assets\/SectionEditor-[^/]+\.js$/,
};

const SCREENS: { name: string; path: string }[] = [
  { name: 'Home', path: '/' },
  { name: 'Privacy', path: '/privacy' },
  { name: 'Sign in', path: '/signin' },
  { name: 'My work (demo)', path: '/demo/work' },
  { name: 'Processes (demo)', path: '/demo/processes' },
  { name: 'Sources (demo)', path: `/demo/process/${P}/sources` },
  { name: 'Assessment (demo)', path: `/demo/process/${P}/assessment` },
  { name: 'Documents (demo)', path: `/demo/process/${P}/documents` },
  { name: 'Flows (demo)', path: `/demo/process/${P}/flows` },
  { name: 'Delivery board (demo)', path: '/demo/board' },
  { name: 'Settings (demo)', path: '/demo/settings/people' },
];

type Fetched = { url: string; bytes: number };
/** Every script and style sheet the page fetches from the site itself, with the bytes the test's server sent
 * (`vite preview` sends them uncompressed: the build's report gives the gzip sizes the live site sends). */
function watch(page: Page): Fetched[] {
  const got: Fetched[] = [];
  page.on('requestfinished', async (r: Request) => {
    const url = r.url();
    if (!/\/assets\/[^/]+\.(m?js|css)$/.test(url)) return;
    const sizes = await r.sizes().catch(() => null);
    got.push({ url, bytes: sizes ? sizes.responseBodySize : 0 });
  });
  return got;
}
const kb = (list: Fetched[]) => (list.reduce((n, f) => n + f.bytes, 0) / 1024).toFixed(1);
const readersIn = (list: Fetched[]) => Object.entries(READERS).filter(([, re]) => list.some(f => re.test(f.url))).map(([n]) => n);

test('each screen: what it fetches to open and once idle; no heavy reader before it is used', async ({ browser }) => {
  test.setTimeout(300_000);
  const rows: string[] = [];
  const early: string[] = [];
  for (const s of SCREENS) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const got = watch(page);
    await page.goto(s.path);
    await expect(page.locator('h1').first()).toBeVisible({ timeout: 20_000 });
    // What it fetched by the time its first heading shows; the other pages' files come straight after
    // (warmPages in journey/JourneyApp.tsx).
    const toOpen = [...got];
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3_000);
    await page.waitForLoadState('networkidle');
    rows.push(`${s.name}: ${kb(toOpen)} kB in ${toOpen.length} files by its first heading; ${kb(got)} kB in ${got.length} files once the rest is fetched`);
    for (const r of readersIn(got)) early.push(`${s.name}: ${r} was fetched without being used`);
    await context.close();
  }

  // Used, each reader comes: the map editor on "Edit the As-Is flow", the Word export on "Download Word".
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const got = watch(page);
  await page.goto(`/demo/process/${P}/flows`);
  await page.getByRole('tab', { name: 'Edit the As-Is flow' }).click();
  await expect(page.getByTestId('bpmn-canvas').locator('.djs-element[data-element-id]').first()).toBeVisible();
  await expect.poll(() => readersIn(got)).toContain('the map editor');
  await page.goto(`/demo/process/${P}/documents`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Word' }).first().click();
  await download;
  await expect.poll(() => readersIn(got)).toContain('the Word export');
  rows.push(`Used: the map editor and the Word export, ${kb(got)} kB in ${got.length} files across both`);
  await context.close();

  fs.mkdirSync('test-results/page-weight', { recursive: true });
  fs.writeFileSync('test-results/page-weight/screens.txt', `${rows.join('\n')}\n`);
  for (const r of rows) console.log(`PAGE WEIGHT|${r}`);
  expect(early).toEqual([]);
});
