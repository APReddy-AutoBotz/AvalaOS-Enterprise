// The lists never disagree with the process (overnight plan of 13 December 2026, third chat, block 4). Eight made-up
// processes in every state a list tells apart: nothing yet, a working draft, approved, approved then changed, documented
// as it is, its approach decided by a person, and hours known as a calculated range; work items wait on every process
// that plans work. Each process's own page is read first (its tag, Closing the gaps, its Assessment and its Work
// items); then every count, stage and badge on the Processes page (cards and list), the Portfolio and My work must
// say the same. Each "Open" on My work must land on a stage the process has. Made-up content only.
import fs from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { approveFirst, signInAndCreateProcess } from './helpers.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { addStep, setProcessMetric, setStepTrait, setTypicalTrait } from '../../domain/processModel/patch.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const sample = (name: string): ProcessModel => JSON.parse(fs.readFileSync(`eval/corpus/${name}/expected.model.json`, 'utf8'));
const AT = '2026-12-13T01:00:00.000Z';

/** Made-up claims: three rule-based steps, each with its time and share, and a volume of 4,000 to 5,000 a month. */
function knownTimes(): ProcessModel {
  let m = emptyModel('Made-up claims');
  for (const name of ['Made-up claim opened', 'Made-up claim checked', 'Made-up claim paid']) m = addStep(m, { step: { name, taskType: 'user' } }).model;
  for (const [trait, value] of [['rulesComplete', true], ['input', 'structured'], ['judgment', false], ['physical', false]] as const) m = setTypicalTrait(m, { trait, value }).model;
  m = setProcessMetric(m, { kind: 'volume', value: 5000, period: 'month' }).model;
  m.meta.metrics[0]!.range = [4000, 5000];
  for (const s of m.steps) {
    m = setStepTrait(m, { stepId: s.id, trait: 'effortMinutes', value: 4 }).model;
    m = setStepTrait(m, { stepId: s.id, trait: 'sharePercent', value: 100 }).model;
  }
  return m;
}

type State = 'none' | 'draft' | 'approved' | 'changed';
interface Made { name: string; model?: ProcessModel; state: State }
const invoices = sample('ap-invoice');
const PROCESSES: Made[] = [
  { name: 'Made-up invoices in draft', model: invoices, state: 'draft' },
  { name: 'Made-up onboarding approved', model: sample('onboarding'), state: 'approved' },
  { name: 'Made-up refunds changed after approval', model: sample('refunds'), state: 'changed' },
  { name: 'Made-up refunds kept as they are', model: { ...sample('refunds'), meta: { ...sample('refunds').meta, purpose: { value: 'as_is', by: null, at: AT } } }, state: 'draft' },
  { name: 'Made-up invoices with the approach decided', model: { ...invoices, meta: { ...invoices.meta, purpose: { value: 'decided', by: null, at: AT }, decidedApproach: { approach: 'rpa', reason: 'Made-up reason for the test.', by: null, at: AT } } }, state: 'draft' },
  { name: 'Made-up onboarding approved twice', model: sample('onboarding'), state: 'approved' },
  { name: 'Made-up claims with known step times', model: knownTimes(), state: 'draft' },
];
const EMPTY = 'Vendor invoice processing';

async function addProcess(page: Page, made: Made): Promise<string> {
  await page.goto('/processes');
  await page.getByRole('button', { name: 'Add process' }).click();
  await page.getByLabel('Process name').fill(made.name);
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
  const url = page.url().replace(/\/sources$/, '');
  const id = url.split('/').pop()!;
  await page.goto(`${url}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ id, model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { processId: string; state: string }) => r.processId === id && r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { id, model: made.model, KEY });
  await page.reload();
  const status = page.getByTestId('revision-status');
  if (made.state === 'approved' || made.state === 'changed') {
    await approveFirst(page);
    await expect(status).toHaveText('Approved version 1');
  }
  if (made.name === 'Made-up onboarding approved twice') {
    await renameFirstStep(page, 'Made-up first step, renamed');
    await expect(status).toHaveText('Approved version 1 · unapproved changes');
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    // From version 2 the window asks why, in three words or more.
    const dialog = page.getByTestId('approve-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('approve-reason').fill('Made-up reason: the first step renamed');
    await dialog.getByTestId('approve-confirm').click();
    await expect(status).toHaveText('Approved version 2');
  }
  if (made.state === 'changed') {
    await renameFirstStep(page, 'Made-up first step, renamed');
    await expect(status).toHaveText('Approved version 1 · unapproved changes');
  }
  return url;
}

async function renameFirstStep(page: Page, name: string) {
  const first = page.getByLabel(/^Name of step \d+$/).first();
  await first.fill(name);
  await first.press('Enter');
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
}

/** What the process's own page says. Counts left out where they are zero, as the lists leave them out. */
interface PageSays { status: string; purpose: string | null; stages: string[]; open: Record<string, number>; fit: string | null; hours: string | null }

const num = async (l: Locator) => Number(((await l.textContent()) ?? '').replace(/[^\d]/g, '') || '0');

async function readPage(page: Page, url: string, steps: boolean): Promise<PageSays> {
  const id = url.split('/').pop()!;
  await page.goto(`${url}/sources?gaps=all`);
  const statusTag = page.getByTestId('revision-status');
  await expect(statusTag).toBeVisible();
  const status = (await statusTag.textContent())!.trim();
  const purpose = (await page.getByTestId('purpose-tag').count()) ? (await page.getByTestId('purpose-tag').textContent())!.trim() : null;
  const hrefs = await page.getByRole('navigation', { name: 'Stages' }).getByRole('link').evaluateAll(as => as.map(a => (a as HTMLAnchorElement).pathname));
  const stages = hrefs.map(h => h.split('/').pop()!);
  const open: Record<string, number> = {};
  if (!steps) open.noSources = 1;
  if (steps) {
    const gaps = page.getByTestId('gaps-assistant');
    await expect(gaps).toBeVisible();
    for (const v of ['now', 'found', 'wait'] as const) {
      const n = await num(gaps.getByTestId(`gaps-view-${v}`).locator('span').first());
      if (n > 0) open[v] = n;
    }
  }
  let fit: string | null = null, hours: string | null = null;
  if (steps && stages.includes('assessment')) {
    await page.goto(`${url}/assessment`);
    const hero = page.getByRole('region', { name: 'Recommended approach' });
    const fitLabel = hero.getByText('of steps fit automation', { exact: true });
    await expect(fitLabel).toBeVisible();
    fit = (await fitLabel.locator('xpath=..').locator('dd').first().textContent())!.trim();
    hours = (await page.getByTestId('value').locator('span.font-display').first().textContent())!.trim();
  }
  if (steps && stages.includes('work-items')) {
    await page.goto(`${url}/work-items`);
    await expect(page.getByTestId('work-items')).toBeVisible();
    const shown = async () => { let n = 0; for (const dd of await page.getByTestId('proposal-counts').locator('dd').all()) n += await num(dd); return n; };
    const stored = () => page.evaluate(({ KEY, id }) => (JSON.parse(localStorage.getItem(KEY)!).proposals?.[id] ?? []).filter((p: { state: string }) => p.state === 'proposed' || p.state === 'selected').length, { KEY, id });
    // The items the stage worked out are saved on its first opening; the lists read them from there.
    await expect.poll(async () => (await shown()) > 0 && (await shown()) === (await stored())).toBe(true);
    const items = await shown();
    if (items > 0) open.items = items;
  }
  return { status, purpose, stages, open, fit, hours };
}

/** A list's open items in numbers, read from its words. */
function openOf(texts: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of texts.map(x => x.trim()).filter(Boolean)) {
    let m: RegExpMatchArray | null;
    if (t === 'No sources yet') out.noSources = 1;
    else if ((m = t.match(/^(\d+) questions? to answer now$/))) out.now = Number(m[1]);
    else if ((m = t.match(/^(\d+) answers? to confirm$/))) out.found = Number(m[1]);
    else if ((m = t.match(/^(\d+) can wait until sign-off$/))) out.wait = Number(m[1]);
    else if ((m = t.match(/^(\d+) work items? to confirm$/))) out.items = Number(m[1]);
    else throw new Error(`An open item the test does not know: "${t}"`);
  }
  return out;
}

/** My work's needs for one process, in numbers. Only what needs a person: what can wait is not a need. */
function needsOf(texts: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of texts.map(x => x.trim()).filter(Boolean)) {
    let m: RegExpMatchArray | null;
    if (t === 'Add sources and start the process model') out.noSources = 1;
    else if ((m = t.match(/^(\d+) questions? only your people can answer$/))) out.now = Number(m[1]);
    else if ((m = t.match(/^(\d+) answers? found in the sources to confirm$/))) out.found = Number(m[1]);
    else if ((m = t.match(/^(\d+) work items? waiting to be confirmed to the board$/))) out.items = Number(m[1]);
    else if (/waiting for approval$/.test(t)) out.approval = 1;
    else throw new Error(`A need the test does not know: "${t}"`);
  }
  return out;
}

const tagApproach = (purpose: string | null) => purpose?.match(/^Approach decided: (.+)$/)?.[1] ?? null;

test('every count, stage and badge on My work, Processes and the Portfolio says what the process\'s own page says', async ({ page }) => {
  test.setTimeout(600_000);
  test.slow(test.info().project.name !== 'chromium', 'Firefox and WebKit run these steps several times slower than Chrome');
  await signInAndCreateProcess(page);
  const urls = new Map<string, string>([[EMPTY, page.url().replace(/\/sources$/, '')]]);
  for (const made of PROCESSES) urls.set(made.name, await addProcess(page, made));

  const says = new Map<string, PageSays>();
  for (const [name, url] of urls) says.set(name, await readPage(page, url, name !== EMPTY));
  // The states the test means to cover are there.
  const statuses = [...says.values()].map(s => s.status);
  expect(statuses).toEqual(expect.arrayContaining(['Not started', 'Working draft', 'Approved version 1', 'Approved version 1 · unapproved changes', 'Approved version 2']));
  expect(says.get('Made-up refunds kept as they are')!.purpose).toBe('Documented as it is');
  expect(tagApproach(says.get('Made-up invoices with the approach decided')!.purpose)).toBe('Rule-based RPA');
  expect(says.get('Made-up claims with known step times')!.hours).toMatch(/^[\d,]+–[\d,]+$/);
  expect(says.get('Made-up invoices in draft')!.open.items).toBeGreaterThan(0);

  const assessed = [...says].filter(([, s]) => s.fit !== null).map(([n]) => n);

  // The Processes page. Past six processes it opens as a list (`CARDS_UP_TO`); the cards are one tab away.
  await page.goto('/processes');
  // The summary goes on with the hours across the assessed processes, when known.
  await expect(page.getByTestId('processes-summary')).toHaveText(new RegExp(`^${urls.size} processes, ${assessed.length} assessed\\.`));
  // As a list, as it opens.
  await expect(page.getByTestId('process-row')).toHaveCount(urls.size);
  await expect(page.getByTestId('process-card')).toHaveCount(0);
  for (const [name, s] of says) {
    const row = page.getByTestId('process-row').filter({ hasText: name }).filter({ has: page.getByText(name, { exact: true }) });
    const cells = row.locator('a > span');
    await expect(cells.nth(3), `${name}: status in the list`).toHaveText(s.status);
    const openText = (await cells.nth(2).textContent())!.trim();
    expect(openOf(openText === 'Nothing open' ? [] : openText.split(' · ')), `${name}: open in the list`).toEqual(s.open);
  }


  // As cards.
  await page.getByRole('tab', { name: 'Cards' }).click();
  const cardFigures: Record<string, { approach: string; hours: string; fit: string }> = {};
  for (const [name, s] of says) {
    const card = page.getByTestId('process-card').filter({ has: page.getByRole('link', { name, exact: true }) });
    await expect(card.getByTestId('status-pill'), `${name}: status on its card`).toHaveText(s.status);
    expect(openOf(await card.getByTestId('open-chip').allTextContents()), `${name}: open on its card`).toEqual(s.open);
    if (s.fit !== null) {
      const figure = (label: string) => card.locator(`[data-figure="${label}"] > div`).first();
      await expect(figure('Hours a year'), `${name}: hours on its card`).toHaveText(s.hours!);
      await expect(figure('Steps that fit'), `${name}: fit on its card`).toHaveText(s.fit);
      cardFigures[name] = { approach: (await figure('Recommended approach').textContent())!.trim(), hours: s.hours!, fit: s.fit };
    } else {
      await expect(card.locator('[data-figure]'), `${name}: no figures on its card`).toHaveCount(0);
    }
    if (tagApproach(s.purpose)) await expect(card.getByTestId('decided-card')).toContainText(`Approach decided by a person: ${tagApproach(s.purpose)}.`);
    else await expect(card.getByTestId('decided-card')).toHaveCount(0);
    await expect(card.getByTestId('not-assessed')).toHaveCount(s.purpose === 'Documented as it is' ? 1 : 0);
  }


  // The Portfolio: the assessed processes, each with its page's figures and its card's approach.
  await page.getByRole('tab', { name: 'Portfolio' }).click();
  await expect(page.getByTestId('portfolio-row')).toHaveCount(assessed.length);
  for (const name of assessed) {
    const cells = page.getByTestId('portfolio-row').filter({ has: page.getByRole('button', { name, exact: true }) }).locator('td');
    await expect(cells.nth(2), `${name}: approach in the Portfolio`).toHaveText(cardFigures[name]!.approach);
    await expect(cells.nth(3), `${name}: fit in the Portfolio`).toHaveText(cardFigures[name]!.fit);
    await expect(cells.nth(5), `${name}: hours in the Portfolio`).toHaveText(cardFigures[name]!.hours);
  }

  // My work: the processes, and what needs you on each.
  await page.goto('/work');
  const mine = page.getByTestId('my-processes');
  // Past six processes My work shows the first six: once its count is in, every one is opened. (Asked once at once,
  // the button was not there yet.)
  await expect(mine.locator('h2 + span')).toHaveText(String(urls.size));
  await mine.getByRole('button', { name: `Show all ${urls.size}` }).click();
  for (const [name, s] of says) {
    const item = mine.locator('li').filter({ has: page.getByRole('link', { name, exact: true }) });
    await expect(item.getByTestId('status-pill'), `${name}: status on My work`).toHaveText(s.status);
    const line = (await item.locator('p').first().textContent())!.trim();
    if (s.fit !== null) expect(line, `${name}: figures on My work`).toBe(`${cardFigures[name]!.approach} · ${s.hours!.replace(/^Up to /, 'up to ')} hours a year`);
    else if (tagApproach(s.purpose)) expect(line).toMatch(new RegExp(`^Approach decided by a person: ${tagApproach(s.purpose)}`));
    else if (s.purpose === 'Documented as it is') expect(line).toMatch(/^Documented as it is, not assessed/);
  }

  const needs = page.getByTestId('needs-you');
  const showAllNeeds = needs.getByRole('button', { name: /^Show all \d+ processes$/ });
  // Every one of the eight has something that needs a person, so the groups go past six too.
  await showAllNeeds.click();
  for (const [name, s] of says) {
    const group = needs.locator('xpath=./ul/li').filter({ has: page.getByRole('link', { name, exact: true }) });
    const texts = (await group.count()) ? await group.locator('ul > li span.block.text-sm').allTextContents() : [];
    const want: Record<string, number> = {};
    for (const k of ['noSources', 'now', 'found', 'items'] as const) if (s.open[k]) want[k] = s.open[k]!;
    if (s.status === 'Working draft' || s.status.endsWith('unapproved changes')) want.approval = 1;
    expect(needsOf(texts), `${name}: what needs you on My work`).toEqual(want);
  }

  // Each "Open" lands on a stage the process has.
  const opens = await needs.getByRole('button', { name: /^Open: / }).evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')!));
  expect(opens.length).toBeGreaterThan(0);
  for (const label of opens) {
    const name = [...says.keys()].find(n => label.endsWith(`, ${n}`))!;
    await page.goto('/work');
    await showAllNeeds.click();
    await needs.getByRole('button', { name: label, exact: true }).click();
    const id = urls.get(name)!.split('/').pop()!;
    await expect(page).toHaveURL(new RegExp(`/process/${id}/[a-z-]+`));
    await expect(page.getByTestId('revision-status')).toBeVisible();
    const stage = new URL(page.url()).pathname.split('/').pop()!;
    expect(says.get(name)!.stages, `${label}: lands on a stage of the process`).toContain(stage);
  }
});
