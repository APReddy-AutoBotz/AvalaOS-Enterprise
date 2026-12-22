// Discovery and Closing the gaps by keyboard and screen reader (readiness plan
// `claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md`, items 7.1, 7.2 and 7.4, owner, 6 December 2026).
// 7.1: axe at WCAG 2 A and AA on Discovery's first reading, each kind of card, "Where discovery stands", Closing the gaps
// and "Answer several". 7.2 and 7.4: by keyboard alone, start Discovery, save a choice, leave one with someone, skip one
// and answer one in words; after each, the focus is on the next card's question and its place is announced.
// The reading and the AI's answers are the browser tests' stand-in.
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
// The sample without its end (a card answered in words that waits for the update), without its handling time (a
// figure card) and with Workday's ways in unknown (a ways-in card).
const ends = new Set(gold.events.filter((e: { kind: string }) => e.kind === 'end').map((e: { id: string }) => e.id));
const reading = {
  ...gold,
  meta: { ...gold.meta, metrics: gold.meta.metrics.filter((m: { kind: string }) => m.kind !== 'handling_time') },
  systems: gold.systems.map((s: { id: string }) => (s.id === 'sys-workday' ? { ...s, access: [] } : s)),
  events: gold.events.filter((e: { id: string }) => !ends.has(e.id)),
  flows: gold.flows.filter((f: { from: string; to: string }) => !ends.has(f.from) && !ends.has(f.to)),
};
const WORDS = 'Supplier invoices arrive in the AP shared mailbox. An AP clerk checks the mandatory fields, then matches each invoice against the purchase order and the goods receipt in SAP.';
const END_Q = 'When is a case finished: what is the last thing that happens?';
const END = 'The invoice is posted in SAP and the case is closed.';
const empty = { questions: [], wanted: [] };

async function axe(page: Page, selector: string, what: string) {
  const result = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.map(v => `${what}: ${v.id} (${v.nodes.map(n => n.target.join(' ')).join(', ')})`)).toEqual([]);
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

/** Presses Tab until the control has the focus: it is reached by keyboard, in order, within `max` presses. */
async function tabTo(page: Page, control: Locator, max = 60) {
  for (let i = 0; i < max; i++) {
    if (await control.evaluate(el => el === document.activeElement)) return;
    await tabOnce(page);
  }
  await expect(control).toBeFocused();
}

/** Picks a radio by keyboard: Tab into its group (the first radio takes the focus), Space, then the arrows to it. */
async function pickRadio(page: Page, scope: Locator, label: string) {
  const target = scope.getByLabel(label);
  const name = await target.getAttribute('name');
  await tabTo(page, scope.locator(`input[type="radio"][name="${name}"]`).first());
  await page.keyboard.press('Space');
  for (let i = 0; i < 8 && !(await target.isChecked()); i++) await page.keyboard.press('ArrowDown');
  await expect(target).toBeChecked();
}

test('axe finds nothing on Discovery\'s first reading, each kind of card, where it stands, Closing the gaps and "Answer several"', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [reading], discoveryQuestions: [empty, empty, empty] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' }).click();
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');
  await axe(page, '[data-testid="discovery"]', 'describe');
  await discovery.getByLabel('Assess it and document it').check();
  await discovery.getByLabel('In your own words').fill(WORDS);
  await discovery.getByRole('button', { name: 'Save and read it' }).click();
  await expect(discovery.getByTestId('discovery-steps')).toBeVisible({ timeout: 20_000 });
  await axe(page, '[data-testid="discovery"]', 'first reading');
  await discovery.getByRole('button', { name: 'Start the process from this' }).click();

  // Round the cards once with Skip, scanning the first card of each kind.
  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  await expect(question).toBeVisible({ timeout: 20_000 });
  const kinds = new Set<string>();
  const seen: string[] = [];
  for (let i = 0; i < 80; i++) {
    const q = (await question.textContent())!;
    if (seen.includes(q)) break;
    seen.push(q);
    const kind = (await card.getAttribute('data-kind'))!;
    if (!kinds.has(kind)) { kinds.add(kind); await axe(page, '[data-testid="discovery-card"]', `card ${kind}`); }
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  // Skipped round once, Discovery offers the questions that can wait (Discovery at size): go on, and scan theirs.
  const canWait = discovery.getByTestId('discovery-can-wait');
  await expect(canWait).toBeVisible();
  await axe(page, '[data-testid="discovery-can-wait"]', 'can wait');
  await canWait.getByRole('button', { name: /^Go on with the / }).click();
  const later: string[] = [];
  for (let i = 0; i < 80; i++) {
    const q = (await question.textContent())!;
    if (later.includes(q)) break;
    later.push(q);
    const kind = (await card.getAttribute('data-kind'))!;
    if (!kinds.has(kind)) { kinds.add(kind); await axe(page, '[data-testid="discovery-card"]', `card ${kind}`); }
    await card.getByRole('button', { name: 'Skip' }).click();
    await expect(question).not.toHaveText(q);
  }
  expect([...kinds].sort()).toEqual(expect.arrayContaining(['change', 'choose', 'figure', 'waits', 'ways', 'words']));

  await discovery.getByRole('button', { name: 'Where discovery stands' }).click();
  await axe(page, '[data-testid="discovery-summary"]', 'where discovery stands');

  // Closing the gaps, one question and several at once.
  await page.goto(`${processUrl}/assessment`);
  await page.getByTestId('questions-line').getByRole('button', { name: 'Answer them' }).click();
  const assistant = page.getByTestId('gaps-assistant');
  await expect(assistant).toBeVisible();
  await axe(page, '[data-testid="gaps-assistant"]', 'closing the gaps');
  await assistant.getByRole('tab', { name: /^Several at once/ }).click();
  await assistant.getByLabel('Your answers').fill('Invoices are approved by the AP lead.');
  await axe(page, '[data-testid="gaps-assistant"]', 'answer several');
});

test('by keyboard alone: save a choice, leave one with someone, skip one, answer one in words; the focus follows the next question', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [reading], discoveryQuestions: [empty, empty, empty, empty] });
  await signInAndCreateProcess(page);
  const start = page.getByTestId('own-words-discovery').getByRole('button', { name: 'Start with Ask Avala' });
  await start.focus();
  await page.keyboard.press('Enter');
  const discovery = page.getByTestId('ask-panel').getByTestId('discovery');

  // The opening: a choice by Space, the words typed, "Save and read it" by Enter.
  await pickRadio(page, discovery, 'Assess it and document it');
  await tabTo(page, discovery.getByLabel('In your own words'));
  await page.keyboard.type(WORDS);
  await tabTo(page, discovery.getByRole('button', { name: 'Save and read it' }));
  await page.keyboard.press('Enter');
  await expect(discovery.getByTestId('discovery-steps')).toBeVisible({ timeout: 20_000 });
  await tabTo(page, discovery.getByRole('button', { name: 'Start the process from this' }), 80);
  await page.keyboard.press('Enter');

  // The first card takes the focus because the button that started it is gone.
  const card = discovery.getByTestId('discovery-card');
  const question = card.getByTestId('discovery-question');
  const announce = discovery.getByTestId('discovery-announce');
  await expect(question).toHaveText('Is the work done today?', { timeout: 20_000 });
  await expect(question).toBeFocused();

  // A choice: Tab into the group, Space picks the first, Tab to Save, Enter.
  await tabTo(page, card.getByRole('radio').first());
  await page.keyboard.press('Space');
  await expect(card.getByRole('radio').first()).toBeChecked();
  await tabTo(page, card.getByRole('button', { name: 'Save', exact: true }));
  await page.keyboard.press('Enter');
  await expect(question).not.toHaveText('Is the work done today?');
  await expect(question).toBeFocused();
  await expect(announce).toHaveText(/^Question \d+ of \d+ · [A-Z][^:]+: /);
  await expect(announce).toContainText((await question.textContent())!);

  // Left with someone.
  const left = (await question.textContent())!;
  await tabTo(page, card.getByRole('button', { name: 'Not known, ask someone' }));
  await page.keyboard.press('Enter');
  await tabTo(page, card.getByLabel('Who would know?'));
  await page.keyboard.type('Rahul in AP');
  await tabTo(page, card.getByRole('button', { name: 'Leave it with them' }));
  await page.keyboard.press('Enter');
  await expect(discovery.getByTestId('discovery-notice')).toContainText('Left with Rahul in AP.');
  await expect(question).not.toHaveText(left);
  await expect(question).toBeFocused();

  // Skip, by keyboard, until the card answered in words.
  let skipped = 0;
  for (let i = 0; i < 40 && (await question.textContent()) !== END_Q; i++) {
    const q = (await question.textContent())!;
    await tabTo(page, card.getByRole('button', { name: 'Skip' }));
    await page.keyboard.press('Enter');
    await expect(question).not.toHaveText(q);
    await expect(question).toBeFocused();
    skipped++;
  }
  expect(skipped).toBeGreaterThan(0);
  await expect(question).toHaveText(END_Q);

  // In words: typed, then Save.
  await tabTo(page, card.getByLabel('Or answer in your own words'));
  await page.keyboard.type(END);
  await tabTo(page, card.getByRole('button', { name: 'Save', exact: true }));
  await page.keyboard.press('Enter');
  await expect(discovery.getByTestId('discovery-notice')).toHaveText('Kept. The draft is unchanged until you update it (1 answer waiting).');
  await expect(question).not.toHaveText(END_Q);
  await expect(question).toBeFocused();
});
