// Temporary: removed before the pull request is ready.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

const log = (b: string, what: string, v: unknown) => console.log(`DIAG ${b} ${what}: ${JSON.stringify(v)}`);
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const ends = new Set(gold.events.filter((e: { kind: string }) => e.kind === 'end').map((e: { id: string }) => e.id));
const first = { ...gold, events: gold.events.filter((e: { id: string }) => !ends.has(e.id)), flows: gold.flows.filter((f: { from: string; to: string }) => !ends.has(f.from) && !ends.has(f.to)) };
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt in SAP.';

async function watch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __ev: string[] }; w.__ev = [];
    for (const t of ['pointerdown', 'mousedown', 'focusin', 'focusout', 'pointerup', 'mouseup', 'click', 'submit']) document.addEventListener(t, e => {
      const el = e.target as HTMLElement; const me = e as MouseEvent; const r = (el as HTMLElement).getBoundingClientRect?.();
      w.__ev.push(`${performance.now().toFixed(0)} ${t}:${el.tagName?.toLowerCase()}:${(el.textContent ?? '').trim().slice(0, 14)}${'clientY' in me ? `@${Math.round(me.clientX)},${Math.round(me.clientY)}` : ''}${r ? ` box ${Math.round(r.top)}+${Math.round(r.height)}` : ''} dis ${(el as HTMLButtonElement).disabled ?? ''}`);
    }, true);
  });
}

for (let i = 0; i < 40; i++) test(`diag: create organization ${i}`, async ({ page, browserName }) => {
  await page.goto('/processes');
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Set up your organization' })).toBeVisible();
  await page.getByLabel('Organization').fill('Kaveri Industrial Components');
  await page.getByLabel('First workspace').fill('Finance Operations');
  await watch(page);
  const button = page.getByRole('button', { name: 'Create organization' });
  const box = await button.boundingBox();
  const t0 = Date.now();
  await button.click();
  try {
    await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible({ timeout: 5000 });
    if (i === 0) log(browserName, `create ${i} ok`, { ms: Date.now() - t0 });
  } catch {
    log(browserName, `create ${i} MISSED`, { box, ms: Date.now() - t0, events: await page.evaluate(() => (window as unknown as { __ev: string[] }).__ev), url: page.url() });
    await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible({ timeout: 20_000 }).then(() => log(browserName, `create ${i} late`, { ms: Date.now() - t0 }), () => log(browserName, `create ${i} never`, {}));
  }
});

test('diag: the panel scrollbar in this browser', async ({ page, browserName }) => {
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [first] });
  await page.goto('/processes');
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Organization').fill('Kaveri Industrial Components');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.getByLabel('Process name').fill('Vendor invoice processing');
  await page.getByRole('button', { name: 'Add process' }).click();
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('discovery');
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await discovery.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 20_000 });
  const card = discovery.getByTestId('discovery-card');
  await expect(card.getByTestId('discovery-question')).toBeVisible({ timeout: 20_000 });
  const out = await card.evaluate(async el => {
    let body = el.parentElement!;
    while (getComputedStyle(body).overflowY !== 'auto' && getComputedStyle(body).overflowY !== 'scroll') body = body.parentElement!;
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const m = (when: string) => `${when}: card ${el.getBoundingClientRect().width} body client ${body.clientWidth} offset ${body.offsetWidth} sh ${body.scrollHeight} ch ${body.clientHeight} gutter ${getComputedStyle(body).getPropertyValue('scrollbar-gutter')} supports ${CSS.supports('scrollbar-gutter', 'stable')}`;
    const lines = [m('first')];
    await frame(); lines.push(m('after a frame'));
    body.style.outline = '1px solid transparent'; await frame(); lines.push(m('after a style change'));
    const tall = document.createElement('div'); tall.style.height = '4000px'; body.append(tall); await frame(); lines.push(m('tall'));
    tall.remove(); await frame(); lines.push(m('tall removed'));
    body.style.overflowY = 'scroll'; await frame(); lines.push(m('overflow scroll'));
    body.append(tall); await frame(); lines.push(m('overflow scroll, tall'));
    tall.remove(); await frame(); lines.push(m('overflow scroll, tall removed'));
    return lines;
  });
  log(browserName, 'panel', out);
});
