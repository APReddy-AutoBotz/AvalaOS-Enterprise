// The product tour on the homepage uses real screens. This walk runs the sample case in the repository
// (eval/corpus/ap-invoice: a made-up company, its call transcripts, procedure and flowchart, and the
// hand-checked process model for them) through the product and captures each stage. The captured
// screens are committed to public/marketing/tour/ when the tour is refreshed.
// How each picture is made from these screens (sizes and crops): AGENTS.md, "Homepage".
import fs from 'node:fs';
import { approveFirst } from './helpers.ts';
import { test, expect, type Locator, type Page } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

const corpus = (name: string) => `eval/corpus/ap-invoice/sources/${name}`;
const snap = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/tour-${name}.jpg`, type: 'jpeg', quality: 80 });
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const settle = (page: Page) => page.waitForTimeout(700);
/** The same screen at a phone's width, from `top` down: what `npm run pictures` cuts the tour's phone pictures from. */
const snapPhone = async (page: Page, name: string, top: Locator, above = 80) => {
  const wide = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  await top.evaluate((el, above) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -above); }, above);
  await settle(page);
  await page.screenshot({ path: `test-results/screens/phone-${name}.png` });
  await page.setViewportSize(wide);
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(page);
};

test('tour: the sample case through every stage', async ({ page }) => {
  test.setTimeout(240_000);
  // The local-mode note belongs to the test build, not to the product a visitor will use.
  await page.addInitScript(() => {
    const css = document.createElement('style');
    css.textContent = '[data-testid="local-mode"]{display:none!important}';
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(css));
  });

  await page.goto('/processes');
  await page.getByLabel('Email').fill('rahul.deshpande@kaveri-ic.example');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Organization').fill('Kaveri Industrial Components');
  await page.getByLabel('First workspace').fill('Finance Operations');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.getByLabel('Process name').fill('Vendor invoice processing');
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);

  const files = ['01-discovery-call-2026-10-06.vtt', '02-exceptions-deep-dive-2026-10-09.srt', '03-sap-integration-call-2026-10-14.txt', '04-SOP-FIN-AP-004-vendor-invoice-processing.docx', '05-AP-Invoice-AsIs.drawio'];
  await page.getByLabel('Upload source files').setInputFiles(files.map(corpus));
  await expect(page.getByTestId('source-row')).toHaveCount(files.length, { timeout: 40_000 });
  await settle(page);
  await snap(page, 'sources');
  await snapPhone(page, 'sources', page.getByTestId('source-row').first());

  // The model the sources lead to. Extraction needs the server, so the hand-checked model for this
  // case stands in for it; everything after this is the product working on that model.
  await stage(page, 'Process');
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
  const keys = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/sources.json', 'utf8')) as Record<string, string>;
  await page.evaluate(({ gold, keys }) => {
    const KEY = 'avala.journey.memory.v1';
    const state = JSON.parse(localStorage.getItem(KEY)!);
    const rev = state.revisions.find((r: { state: string }) => r.state === 'working');
    rev.model = gold;
    // The hand-checked model stands in for the extraction, so the history records it as one: read from the
    // sources, three minutes after the first source was added. That is what the real extraction of these
    // documents took on the live server (12 November 2026: sources at 04:42:10, done at 04:45:17 UTC).
    rev.seq = 1;
    state.edits.push({ processId: rev.processId, revisionId: rev.id, seq: 1, origin: 'extraction', summary: 'Model extracted from sources', createdAt: new Date().toISOString(),
      operations: gold.steps.length + gold.roles.length + gold.systems.length + gold.rules.length + gold.exceptions.length });
    for (const s of state.sources) s.createdAt = new Date(Date.parse(s.createdAt) - 187_000).toISOString();
    for (const s of state.sources) for (const [key, file] of Object.entries(keys)) if (s.fileName === file) s.key = key;
    // The team of the sample company, and who is named on this process.
    const ws = state.workspaces[0].id, since = new Date().toISOString();
    const member = (name: string, role: string, job: string | null, canApprove: boolean) => ({ userId: crypto.randomUUID(), name, email: `${name.toLowerCase().replace(' ', '.')}@kaveri-ic.example`, role, job, canApprove, since });
    const meera = member('Meera Iyer', 'viewer', 'approver', true), vikram = member('Vikram Shah', 'editor', 'solution_architect', false);
    state.people = { [ws]: { members: [{ ...member('Rahul Deshpande', 'admin', null, true), userId: state.me.id }, meera, vikram], invites: [], audit: [] } };
    Object.assign(state.processes[0], { analystId: state.me.id, architectId: vikram.userId, approverId: meera.userId });
    localStorage.setItem(KEY, JSON.stringify(state));
  }, { gold, keys });
  await page.reload();

  // Facts for the sample that only its people could give, entered in the product's own Inputs view:
  // SAP is worked through its screens here (no API for this work, robots allowed), the rules are
  // written down, and only reading the incoming invoices is not rule-based work.
  await stage(page, 'Assessment');
  await page.getByRole('tab', { name: /^Inputs/ }).click();
  const saved = async () => { await page.waitForTimeout(200); await expect(page.getByTestId('save-state')).not.toContainText('Saving'); };
  const choose = async (label: string, option: string) => {
    await page.getByLabel(label, { exact: true }).selectOption({ label: option });
    await saved();
  };
  const type = async (label: string, value: string) => {
    const box = page.getByLabel(label, { exact: true });
    await box.fill(value);
    await box.blur();
    await saved();
  };
  await choose('Volume period', 'per month');
  await type('Volume', '9500');
  await type('Handling time', '11');
  await type('People', '8');
  await choose('Process change expected', 'No change expected');
  await choose('Application change expected', 'No change expected');
  await choose('API of SAP S/4HANA', 'No API');
  await choose('Robots allowed on the screens of SAP S/4HANA', 'Yes');
  await choose('Screens of SAP S/4HANA stable', 'Yes');
  await choose('SAP S/4HANA through a remote desktop', 'No');
  const whole = (title: string) => `${title} for the process as a whole`;
  await choose(whole('Rules stated in full and stable'), 'Yes');
  await choose(whole('Form of the input'), 'Structured');
  await choose(whole('Needs a judgment or accountable decision'), 'No');
  await choose(whole('Needs a physical action'), 'No');
  await choose(whole('Drafts, summarises or classifies free text'), 'No');
  await choose(whole('What it changes'), 'A record');
  await choose('Form of the input for Log invoice', 'Documents');
  await choose('Form of the input for Scan paper invoice', 'Paper');
  await choose('Needs a physical action for Scan paper invoice', 'Yes');
  for (const step of ['Approve non-PO invoice', 'Review high-value invoice', 'Investigate variance']) await choose(`Needs a judgment or accountable decision for ${step}`, 'Yes');
  await settle(page);
  await snap(page, 'inputs');

  // The brief, as the sample's analyst gives it: the work is done today, it is an existing process, and
  // nothing is decided yet about how to automate it. Which documents are wanted is left to the plan's rule.
  await stage(page, 'Process');
  const brief = page.getByTestId('brief');
  const briefLine = async (key: string, fill: () => Promise<unknown>) => {
    await brief.getByTestId(`brief-${key}`).getByRole('button', { name: 'Add' }).click();
    await fill();
    await brief.getByTestId(`brief-${key}`).getByRole('button', { name: 'Save' }).click();
    await expect(brief.getByTestId(`brief-${key}`).getByRole('button', { name: 'Change' })).toBeVisible();
    await saved();
  };
  await briefLine('summary', () => brief.getByLabel('What this is').fill('How supplier invoices for the India entity are received, checked, matched to the purchase order and goods receipt, and posted in SAP by the accounts payable team.'));
  await briefLine('doneToday', () => brief.getByLabel('Done today?').selectOption({ label: 'Done today' }));
  await briefLine('kind', () => brief.getByLabel('What kind of thing').selectOption({ label: 'An existing process' }));
  await briefLine('inMind', () => brief.getByLabel('Not decided yet').check());
  await settle(page);
  await snap(page, 'brief');
  // The steps, with the brief folded to its one line (a reload clears the note about the last change).
  await page.reload();
  await brief.getByRole('button', { name: /^The brief/ }).click();
  await expect(brief.getByTestId('brief-summary')).toHaveCount(0);
  await page.getByRole('tab', { name: /^Steps/ }).click();
  await settle(page);
  await snap(page, 'process');
  await snapPhone(page, 'process', page.getByRole('tab', { name: /^Steps/ }));

  await stage(page, 'Assessment');
  await expect(page.getByTestId('verdict')).toBeVisible();
  console.log(`TOUR_VERDICT ${await page.getByTestId('verdict').innerText()} | ${(await page.locator('section[aria-label="Recommended approach"]').innerText()).replace(/\s+/g, ' ')}`);
  await settle(page);
  await snap(page, 'assessment');
  // The same screen on a phone, for the homepage's opening picture on phones.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('verdict').evaluate(el => el.closest('section')!.scrollIntoView({ block: 'start' }));
  await page.mouse.wheel(0, -150);
  await settle(page);
  await snap(page, 'assessment-phone');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.mouse.wheel(0, -5000);
  await settle(page);
  await page.getByTestId('effort-card').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await settle(page);
  await snap(page, 'effort');
  await page.locator('[data-testid="step-split"]').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await settle(page);
  await snap(page, 'assessment-why');
  for (const [label, name] of [['Priority', 'assessment-priority'], ['Benefit', 'assessment-benefit'], ['Steps', 'assessment-steps']] as const) {
    await page.locator(`section[aria-label="${label}"]`).evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.mouse.wheel(0, -24);
    await settle(page);
    await snap(page, name);
  }

  await stage(page, 'Documents');
  await page.getByRole('tab', { name: /PDD/ }).click();
  await expect(page.getByTestId('document')).toContainText('Process Definition Document');
  await settle(page);
  await snap(page, 'document');
  await snapPhone(page, 'document', page.getByRole('button', { name: 'Download Word' }));
  await snapPhone(page, 'document-2', page.locator('#s-1-4'));
  await page.mouse.wheel(0, 1500);
  await settle(page);
  await snap(page, 'document-2');
  await page.getByRole('tab', { name: /BRD/ }).click();
  await expect(page.getByTestId('document')).toContainText('Business Requirements Document');
  await page.mouse.wheel(0, -5000);
  await settle(page);
  await snap(page, 'document-brd');
  await page.getByRole('tab', { name: /Tests/ }).click();
  await expect(page.getByTestId('document')).toContainText('Test Pack');
  await settle(page);
  await snap(page, 'tests');

  await stage(page, 'Flows');
  await page.getByRole('tab', { name: 'To-Be map' }).click();
  await settle(page);
  await snap(page, 'flows');
  // At full size, as a person reads the map on a phone.
  await page.getByRole('button', { name: 'Full size' }).click();
  await snapPhone(page, 'flows', page.getByTestId('flow-map').locator('div.overflow-auto'), 12);
  await page.getByRole('button', { name: 'Fit to width' }).click();
  await page.mouse.wheel(0, 520);
  await settle(page);
  await snap(page, 'flows-2');

  await page.mouse.wheel(0, -5000);
  await approveFirst(page);
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1');

  await stage(page, 'Work items');
  const items = page.getByTestId('work-items');
  await expect(items.getByTestId('proposal').first()).toBeVisible();
  await settle(page);
  await snap(page, 'work-items');
  await snapPhone(page, 'work-items', items.getByTestId('proposal').first());
  await items.getByRole('button', { name: 'Select all' }).click();
  const confirm = page.getByTestId('confirm-panel');
  await confirm.getByLabel('New project name').fill('Invoice automation');
  await confirm.getByRole('button', { name: /^Confirm \d+ to the board$/ }).click();
  await expect(confirm.getByRole('status')).toContainText('items added to the board');

  // A board part-way through delivery: statuses, owners and estimates as a team would have set them.
  await page.evaluate(() => {
    const KEY = 'avala.journey.memory.v1';
    const state = JSON.parse(localStorage.getItem(KEY)!);
    const flow = ['done', 'done', 'ready_for_release', 'testing', 'in_review', 'in_progress', 'in_progress', 'todo', 'todo', 'todo'];
    let n = 0;
    for (const item of state.workItems) {
      if (item.type === 'epic') continue;
      item.status = flow[n % flow.length];
      if (n % 3 !== 2) item.ownerId = state.me.id;
      if (n % 2 === 0) item.estimateHours = [6, 12, 16, 24][n % 4];
      if (n % 5 === 0) item.priority = 'high';
      n += 1;
    }
    localStorage.setItem(KEY, JSON.stringify(state));
  });
  await page.reload();
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.getByRole('link', { name: 'Delivery board' }).click();
  await expect(page.getByTestId('board-card').first()).toBeVisible();
  await settle(page);
  await snap(page, 'board');
  // On a phone, with the first two lanes folded: the columns' names stay above a lane that has cards in both.
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Hide the items in this lane' }).first().click();
  await snapPhone(page, 'board', page.getByTestId('board-card').first(), 200);
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Show the items in this lane' }).first().click();
  await page.getByTestId('board-card').filter({ hasText: 'Story' }).first().click();
  await settle(page);
  await snap(page, 'board-item');
  await snapPhone(page, 'board-item', page.getByText('Acceptance criteria', { exact: true }).last());
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/settings/people');
  const people = page.getByTestId('people');
  for (const [email, role] of [['karthik.raman@kaveri-ic.example', 'Developer'], ['sunita.rao@kaveri-ic.example', 'Viewer']] as const) {
    await people.getByLabel('Work email').fill(email);
    await people.getByLabel('Role for the new person').selectOption({ label: role });
    await people.getByRole('button', { name: 'Add person' }).click();
    await expect(page.getByTestId('invites')).toContainText(email);
  }
  await people.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByTestId('audit')).toBeVisible();
  await settle(page);
  await snap(page, 'people');
  await page.getByTestId('audit').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await settle(page);
  await snap(page, 'audit');

  await page.getByRole('link', { name: 'Processes' }).first().click();
  await page.getByRole('tab', { name: 'Portfolio' }).click();
  await settle(page);
  await snap(page, 'portfolio');
  await page.getByRole('link', { name: 'My work' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^(Welcome back|My work)/ })).toBeVisible();
  await settle(page);
  await snap(page, 'my-work');

  // The demo at /demo starts from this state. CI prints it on agent branches; it is committed as
  // public/demo-data/sample.json when the tour is refreshed (tests/e2e/demo.spec.ts checks the committed one).
  const sample = await page.evaluate(() => localStorage.getItem('avala.journey.memory.v1'));
  fs.mkdirSync('test-results/demo', { recursive: true });
  fs.writeFileSync('test-results/demo/sample.json', JSON.stringify(JSON.parse(sample!)));

  // Ask Avala for the homepage: the demo plays back an answer recorded on the sample case, each sentence
  // with its source (the walk's own store has no AI and no recorded answers).
  await page.goto('/demo/processes');
  await page.getByRole('link', { name: /Vendor invoice processing/ }).click();
  await stage(page, 'Assessment');
  await expect(page.getByTestId('verdict')).toBeVisible();
  await page.getByRole('button', { name: 'Ask Avala' }).click();
  const panel = page.getByTestId('ask-panel');
  await panel.getByRole('group', { name: 'Questions to start with' }).getByRole('button', { name: 'Why is this the recommended approach?' }).click();
  await expect(panel.getByTestId('ask-lead')).toBeVisible();
  await settle(page);
  await snap(page, 'ask');

  // The Audit stage's second picture (homepage, 20 December 2026): who approved what, by name, from the demo's evidence
  // pack, with no note of the test build in it. `audit` is this screen resized to 2000 by 1250.
  await page.keyboard.press('Escape');
  await page.goto(`${page.url().replace(/\/assessment.*$/, '/documents')}?doc=evidence#s-1`);
  await expect(page.locator('#s-1')).toContainText('Approved by');
  await page.locator('#s-1').evaluate(el => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -24); });
  await settle(page);
  await snap(page, 'evidence-approval');
  await snapPhone(page, 'audit', page.locator('#s-1'));

  // The opening picture and the Assess stage's second (design review, 20 December 2026): the demo's assessment, which says
  // "Approved version 1" as a visitor sees it; the demo's own banner and pointer line are left out, as the local-mode note
  // is above. `assessment` is this screen resized to 2000 by 1250.
  await page.goto(page.url().replace(/\/documents.*$/, '/assessment'));
  await page.addStyleTag({ content: '[data-testid="demo-banner"],[data-testid="demo-pointer"]{display:none!important}' });
  await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1');
  await expect(page.getByTestId('verdict')).toBeVisible();
  await settle(page);
  await snap(page, 'assessment-approved');
  await snapPhone(page, 'assessment', page.locator('section[aria-label="Recommended approach"]'));
});
