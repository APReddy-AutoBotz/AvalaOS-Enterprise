// Every screen checked for access in one place (13 December 2026): every screen of the product, on the sample (the
// demo's Vendor invoice processing, the same records a workspace shows), with the public pages and sign-in, at 380,
// 768 and 1280 pixels wide. On each: the automatic checker, axe, at WCAG 2.0 and 2.1, levels A and AA, over the whole
// page; and at every width, that the page does not scroll sideways.
//
// A fault of serious or critical impact fails the test unless it is in KNOWN (tests/e2e/accessKnown.ts), which says
// who owns it; a KNOWN entry no longer found fails the test too, so the list stays true. Faults of moderate or minor
// impact are reported, never failed. Every finding is written to test-results/access/<width>.json and printed one per
// line ("ACCESS|…"), which the draft accessibility statement (claude/accessibility-statement-13-dec.md) is written
// from. Other specs go deeper on a screen's states: keyboard, announcements, dialogs (my-screens-a11y.spec.ts,
// third-screens-access.spec.ts, discovery-a11y.spec.ts and the like).
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { KNOWN, knownKey, type Finding } from './accessKnown.ts';

const P = 'd56f924f-c123-47db-9375-b25564fb0d1f'; // the sample process in public/demo-data/sample.json
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

type Screen = { name: string; path: string; then?: (page: Page) => Promise<void> };

/** Every screen: the public pages, sign-in, and every page of the product on the sample, with the views a page opens. */
export const SCREENS: Screen[] = [
  { name: 'Home', path: '/' },
  { name: 'Home: Book a walkthrough', path: '/', then: async page => {
    const link = page.locator('a[data-walk]').first();
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page.getByRole('dialog', { name: 'Book a walkthrough' })).toBeVisible();
  } },
  { name: 'Privacy', path: '/privacy' },
  { name: 'Terms', path: '/terms' },
  { name: 'Security', path: '/security' },
  { name: 'Unsubscribe', path: '/unsubscribe' },
  { name: 'Sign in', path: '/signin' },
  { name: 'Reset password', path: '/reset-password' },
  { name: 'My work', path: '/demo/work' },
  { name: 'Processes: cards', path: '/demo/processes' },
  { name: 'Processes: list', path: '/demo/processes', then: async page => { await page.getByRole('tab', { name: 'List' }).click(); } },
  { name: 'Portfolio', path: '/demo/processes', then: async page => { await page.getByRole('tab', { name: 'Portfolio' }).click(); } },
  { name: 'Sources', path: `/demo/process/${P}/sources` },
  { name: 'Process', path: `/demo/process/${P}/process` },
  { name: 'Assessment', path: `/demo/process/${P}/assessment` },
  { name: 'Documents', path: `/demo/process/${P}/documents` },
  { name: 'Flows', path: `/demo/process/${P}/flows` },
  { name: 'Flows: the map editor', path: `/demo/process/${P}/flows`, then: async page => {
    await page.getByRole('tab', { name: 'Edit the As-Is flow' }).click();
    await expect(page.getByTestId('bpmn-canvas').locator('.djs-element[data-element-id]').first()).toBeVisible();
  } },
  { name: 'Work items', path: `/demo/process/${P}/work-items` },
  { name: 'History', path: `/demo/process/${P}/assessment`, then: async page => {
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  } },
  { name: 'Ask Avala', path: `/demo/process/${P}/assessment`, then: async page => {
    await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
    await expect(page.getByRole('tablist', { name: 'Ask Avala' })).toBeVisible();
  } },
  { name: 'Prepare a call', path: `/demo/process/${P}/call` },
  { name: 'Delivery board', path: '/demo/board' },
  { name: 'Delivery board: a work item', path: '/demo/board', then: async page => {
    await page.getByTestId('board-card').first().getByRole('button').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
  } },
  ...([['people', 'People'], ['applications', 'Applications'], ['assessment', 'Assessment'], ['ai', 'AI'], ['documents', 'Documents'],
    ['parts', 'Parts of Avala OS'], ['content', 'Content'], ['you', 'Your name']] as const)
    .map(([id, label]) => ({ name: `Settings: ${label}`, path: `/demo/settings/${id}` })),
];

/** Opens a screen and waits until it has drawn: a first heading, no request in flight, and any `then` done. */
async function open(page: Page, s: Screen) {
  await page.goto(s.path);
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  if (s.then) await s.then(page);
  await page.waitForTimeout(300);
}

/** axe over the whole page, and whether the page scrolls sideways, as findings. */
async function findings(page: Page, s: Screen, width: number): Promise<Finding[]> {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const out: Finding[] = result.violations.map(v => ({
    screen: s.name, width, rule: v.id, impact: (v.impact ?? 'minor') as Finding['impact'], help: v.help, count: v.nodes.length,
    targets: v.nodes.slice(0, 4).map(n => n.target.join(' ')),
  }));
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (sideways > 1) out.push({ screen: s.name, width, rule: 'page-scrolls-sideways', impact: 'serious', help: `The page is ${sideways} pixels wider than the window`, count: 1, targets: [] });
  return out;
}

for (const width of [380, 768, 1280]) {
  test(`every screen at ${width} pixels: no serious or critical fault but those known, each with its owner`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width, height: 900 });
    const all: Finding[] = [];
    const broken: string[] = [];
    for (const s of SCREENS) {
      try {
        await open(page, s);
        all.push(...await findings(page, s, width));
      } catch (e) {
        broken.push(`${s.name}: could not be opened (${String(e).split('\n')[0].slice(0, 160)})`);
      }
    }
    fs.mkdirSync('test-results/access', { recursive: true });
    fs.writeFileSync(`test-results/access/${width}.json`, JSON.stringify(all, null, 1));
    for (const f of all) console.log(`ACCESS|${f.width}|${f.screen}|${f.rule}|${f.impact}|${f.count}|${f.help}|${f.targets.join(' ; ')}`);

    const grave = all.filter(f => f.impact === 'serious' || f.impact === 'critical');
    const known = KNOWN.filter(k => k.widths.includes(width));
    const isKnown = (f: Finding) => known.some(k => knownKey(k.screen, k.rule) === knownKey(f.screen, f.rule));
    const unknown = grave.filter(f => !isKnown(f)).map(f => `${f.screen}: ${f.rule} (${f.impact}, ${f.count}) ${f.help}; ${f.targets.join(' ; ')}`);
    const gone = known.filter(k => !grave.some(f => knownKey(k.screen, k.rule) === knownKey(f.screen, f.rule)))
      .map(k => `${k.screen}: ${k.rule} is no longer found at ${width} pixels: take it out of KNOWN (tests/e2e/accessKnown.ts) for this width`);
    expect({ broken, unknown, gone }).toEqual({ broken: [], unknown: [], gone: [] });
  });
}
