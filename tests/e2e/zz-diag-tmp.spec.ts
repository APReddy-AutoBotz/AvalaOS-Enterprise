// TEMPORARY, removed before the pull request is ready: logs what Firefox and WebKit do where their tests failed.
import fs from 'node:fs';
import { test, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const ends = new Set(gold.events.filter((e: { kind: string }) => e.kind === 'end').map((e: { id: string }) => e.id));
const first = { ...gold, events: gold.events.filter((e: { id: string }) => !ends.has(e.id)), flows: gold.flows.filter((f: { from: string; to: string }) => !ends.has(f.from) && !ends.has(f.to)) };
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt in SAP.';
const log = (b: string, what: string, v: unknown) => console.log(`DIAG ${b} ${what}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
const errors = (page: Page) => { const out: string[] = []; page.on('pageerror', e => out.push(`pageerror ${e.message}`)); page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') out.push(`${m.type()} ${m.text().slice(0, 200)}`); }); return out; };

test('diag: recording and speech', async ({ page, browserName }) => {
  await page.goto('/signin');
  log(browserName, 'media', await page.evaluate(() => ({ MediaRecorder: typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder, getUserMedia: typeof navigator.mediaDevices?.getUserMedia, secure: window.isSecureContext, types: typeof MediaRecorder !== 'undefined' ? ['audio/webm', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].map(t => [t, MediaRecorder.isTypeSupported(t)]) : null })));
});

test('diag: history after a reload', async ({ page, browserName }) => {
  await signInAndCreateProcess(page);
  const stages = page.getByRole('navigation', { name: 'Stages' }).getByRole('link');
  for (const name of ['Process', 'Work items', 'Process']) { await stages.filter({ hasText: name }).click(); await page.waitForTimeout(300); }
  log(browserName, 'before reload', await page.evaluate(() => ({ url: location.pathname, len: history.length, state: history.state })));
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => location.reload())]);
  await page.waitForTimeout(500);
  log(browserName, 'after location.reload', await page.evaluate(() => ({ url: location.pathname, len: history.length })));
  await page.reload();
  await page.waitForTimeout(500);
  log(browserName, 'after reload', await page.evaluate(() => ({ url: location.pathname, len: history.length, state: history.state })));
  await page.goBack();
  await page.waitForTimeout(1000);
  log(browserName, 'after goBack', await page.evaluate(() => ({ url: location.pathname, len: history.length, state: history.state })));
});

test('diag: Discovery Skip', async ({ page, browserName }) => {
  const errs = errors(page);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [first] });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('discovery');
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await discovery.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
  const card = discovery.getByTestId('discovery-card');
  await card.getByTestId('discovery-question').waitFor({ timeout: 20_000 });
  log(browserName, 'card before', (await card.innerText()).slice(0, 600));
  const skip = card.getByRole('button', { name: 'Skip' });
  log(browserName, 'skip', { enabled: await skip.isEnabled(), visible: await skip.isVisible() });
  await skip.click();
  await page.waitForTimeout(2500);
  log(browserName, 'card after', (await card.innerText()).replace(/\s+/g, ' ').slice(0, 1500));
  log(browserName, 'alerts', await page.locator('[role="alert"], [data-testid="discovery-card-refused"], [data-testid="discovery-error"]').allInnerTexts());
  log(browserName, 'discovery text', (await discovery.innerText()).replace(/\s+/g, ' ').slice(0, 1500));
  log(browserName, 'session', await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('avala.journey.memory.v1')!); return (s.discovery ?? []).map((d: { version: number; state: { skipped?: unknown; queue?: unknown } }) => ({ v: d.version, keys: Object.keys(d.state), skipped: d.state.skipped })); }));
  log(browserName, 'errors', errs);
});

test('diag: Tab order in Discovery', async ({ page, browserName }) => {
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [first] });
  await signInAndCreateProcess(page);
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('discovery');
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await discovery.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
  await discovery.getByTestId('discovery-question').waitFor({ timeout: 20_000 });
  const seen: string[] = [];
  for (let i = 0; i < 45; i++) {
    await page.keyboard.press('Tab');
    seen.push(await page.evaluate(() => { const e = document.activeElement as HTMLElement | null; if (!e) return 'none'; const r = e.getBoundingClientRect(); return `#${[...document.querySelectorAll('button,a,input,select,textarea,[tabindex]')].indexOf(e)}@${Math.round(r.x)},${Math.round(r.y)} ${e.tagName.toLowerCase()}${e.getAttribute('type') ? `[${e.getAttribute('type')}]` : ''}${e.getAttribute('name') ? `{${e.getAttribute('name')}}` : ''}:${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)}`; }));
  }
  log(browserName, 'tab order', seen.join(' | '));
});

test('diag: time to Processes after Create organization', async ({ page, browserName }) => {
  await page.goto('/processes');
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Organization').fill('Kaveri Industrial Components');
  await page.getByLabel('First workspace').fill('Finance Operations');
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.getByRole('heading', { name: 'Processes', exact: true }).waitFor({ timeout: 60_000 });
  log(browserName, 'ms to Processes', Date.now() - t0);
});

for (const how of ['mouse'] as ('mouse' | 'enter' | 'space' | 'event')[]) test(`diag: Skip by ${how}`, async ({ page, browserName }) => {
  test.setTimeout(120_000);
  {
    await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [first] });
    await signInAndCreateProcess(page);
    await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
    const discovery = page.getByTestId('discovery');
    await discovery.getByLabel('In your own words').fill(WORDS);
    await discovery.getByRole('button', { name: 'Save and read it' }).click();
    await discovery.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
    const card = discovery.getByTestId('discovery-card');
    const q = card.getByTestId('discovery-question');
    await q.waitFor({ timeout: 20_000 });
    await page.evaluate(() => {
      const w = window as unknown as { __ev: string[] }; w.__ev = [];
      const skipAt = () => { const b = [...document.querySelectorAll('[data-testid="discovery-card"] button')].find(x => x.textContent?.trim() === 'Skip'); const r = b?.getBoundingClientRect(); return r ? `${Math.round(r.top)},${Math.round(r.left)},${Math.round(r.height)}` : 'gone'; };
      const all = () => [...document.body.querySelectorAll('*')] as HTMLElement[];
      let heights = new Map<Element, number>();
      document.addEventListener('pointerdown', () => { heights = new Map(all().map(el => [el, el.getBoundingClientRect().height])); }, true);
      const state = (when: string) => {
        const why = [...document.querySelectorAll('[data-testid="discovery-card"] p')].find(x => x.textContent?.startsWith('Why it matters')) as HTMLElement | undefined;
        const card = document.querySelector('[data-testid="discovery-card"]') as HTMLElement | null;
        const loaded = [...document.fonts].filter(f => f.status === 'loaded').map(f => `${f.family}/${f.weight}`).join(';');
        const chain: string[] = [];
        for (let el = card as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
          const kids = [...el.parentElement!.children].map(k => Math.round(k.getBoundingClientRect().width)).join('/');
          chain.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)}=${el.getBoundingClientRect().width.toFixed(1)} sibs ${kids}`);
        }
        w.__ev.push(`CHAIN ${when}: ` + chain.join(' < '));
        w.__ev.push(`STATE ${when}: why ${why?.getBoundingClientRect().width.toFixed(1)}x${why?.getBoundingClientRect().height} font ${why ? getComputedStyle(why).fontFamily.slice(0, 40) : ''} card ${card?.getBoundingClientRect().width.toFixed(1)} bar ${innerWidth - document.documentElement.clientWidth} doc ${document.documentElement.scrollHeight} fonts ${document.fonts.status} [${loaded}]`);
      };
      document.addEventListener('pointerdown', () => state('down'), true);
      document.addEventListener('focusin', () => state('focusin'), true);
      document.addEventListener('pointerup', () => state('up'), true);
      state('ready');
      document.addEventListener('focusin', () => {
        if (!heights.size) return;
        const changed = all().filter(el => heights.has(el) ? Math.abs(heights.get(el)! - el.getBoundingClientRect().height) > 1 : el.getBoundingClientRect().height > 1);
        const leaves = changed.filter(el => !changed.some(o => o !== el && el.contains(o)));
        w.__ev.push('CHANGED ' + leaves.slice(0, 6).map(el => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)}[${heights.get(el) ?? 'new'}→${Math.round(el.getBoundingClientRect().height)}]"${(el.textContent ?? '').trim().slice(0, 60)}"`).join(' | '));
        w.__ev.push('GONE ' + [...heights.keys()].filter(el => !el.isConnected).slice(0, 4).map(el => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 80)}"${(el.textContent ?? '').trim().slice(0, 60)}"`).join(' | '));
        heights = new Map();
      }, true);
      for (const t of ['pointerdown', 'mousedown', 'focusin', 'focusout', 'pointerup', 'mouseup', 'click', 'scroll', 'resize']) document.addEventListener(t, e => {
        const el = e.target as HTMLElement; const me = e as MouseEvent;
        w.__ev.push(`${t}:${el.tagName?.toLowerCase?.() ?? 'doc'}:${(el.textContent ?? '').trim().slice(0, 12)}:${document.activeElement?.tagName.toLowerCase()}:y${Math.round(scrollY)}:skip${skipAt()}${'clientY' in me ? `:at${Math.round(me.clientY)}` : ''}:vh${innerHeight}`);
      }, true);
    });
    const skip = card.getByRole('button', { name: 'Skip' });
    const before = await q.textContent();
    if (how === 'mouse') await skip.click();
    if (how === 'enter') { await skip.focus(); await page.keyboard.press('Enter'); }
    if (how === 'space') { await skip.focus(); await page.keyboard.press('Space'); }
    if (how === 'event') await skip.dispatchEvent('click');
    await page.waitForTimeout(2000);
    log(browserName, `skip by ${how}`, { moved: (await q.textContent()) !== before, events: await page.evaluate(() => (window as unknown as { __ev: string[] }).__ev.filter(x => x.startsWith('STATE') || x.startsWith('CHAIN'))) });
  }
});
