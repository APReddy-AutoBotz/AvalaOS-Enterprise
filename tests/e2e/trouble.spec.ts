// The first chat's screens when things go wrong, apart from the AI (overnight plan, round 2, item 4): the server
// cannot be reached, the session has ended, the person has no access, someone else changed it first. A test stands
// for the server failing by setting `window.__avalaTrouble` (journey/store/troubleForTests.ts): the named store
// methods then throw what the Supabase store throws, in the libraries' own technical words, and each screen must
// show the plain line (domain/site/trouble.ts) and keep what was typed. Each check fails if its screen shows the
// error as it came (`troubleOf` back to `messageOf`), since the alert would then read "TypeError: Failed to fetch".
// "Someone else changed it first" applies where the server can tell: a board item and an application removed or
// changed meanwhile. Settings records are saved whole, last save wins (listed in the round 2 report).
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { TROUBLE_WORDS, type TroubleKind } from '../../domain/site/trouble.ts';

const KEY = 'avala.journey.memory.v1';
type Trouble = { kind: TroubleKind; methods: string[] };
/** From now on, on this page: the named methods fail. */
const failNow = (page: Page, t: Trouble) => page.evaluate(t => { (window as unknown as { __avalaTrouble: unknown }).__avalaTrouble = t; }, t);
/** On every page loaded from now on: the named methods fail. */
const failOnLoad = (page: Page, t: Trouble) => page.addInitScript(t => { (window as unknown as { __avalaTrouble: unknown }).__avalaTrouble = t; }, t);
const plain = (page: Page, kind: TroubleKind) => expect(page.getByRole('alert').filter({ hasText: TROUBLE_WORDS[kind] }).first()).toBeVisible();
const OPENAI_KEY = ['sk', 'proj', '0123456789abcdefghijklmnopqrstuvTR42'].join('-');

const WRITES: TroubleKind[] = ['unreachable', 'session', 'access'];
const READS: TroubleKind[] = ['unreachable', 'session'];

// ---- Signed out: sign-in, the public walkthrough request --------------------------------------------------------

test('sign-in: the server cannot be reached', async ({ page }) => {
  await page.goto('/processes');
  await expect(page).toHaveURL(/\/signin$/);
  await failNow(page, { kind: 'unreachable', methods: ['signIn'] });
  await page.getByLabel('Email').fill('analyst@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await plain(page, 'unreachable');
  await expect(page.getByLabel('Email')).toHaveValue('analyst@example.test');
});

test('the walkthrough request: the server cannot be reached, and what was typed stays', async ({ page }) => {
  await page.route('**/functions/v1/journey-inquiry', route => route.abort('internetdisconnected'));
  await page.goto('/');
  await page.locator('a[data-walk]').first().click();
  const d = page.getByRole('dialog', { name: 'Book a walkthrough' });
  await d.getByLabel('Your name').fill('Asha Rao');
  await d.getByLabel('Work email').fill('asha@example.com');
  await d.getByLabel('Company').fill('Kaveri Components');
  await d.getByRole('button', { name: 'Send' }).click();
  await expect(d.getByTestId('inquiry-failed')).toHaveText('We could not send this. Please write to hello@avalaos.com.');
  await expect(d.getByLabel('Work email')).toHaveValue('asha@example.com');
});

for (const kind of READS) {
  test(`password reset: ${kind}`, async ({ page }) => {
    await signInAndCreateProcess(page);
    await page.goto('/reset-password');
    await failNow(page, { kind, methods: ['setNewPassword'] });
    await page.getByLabel('New password', { exact: true }).fill('a-new-secret');
    await page.getByLabel('New password again').fill('a-new-secret');
    await page.getByRole('button', { name: 'Save the new password' }).click();
    await plain(page, kind);
  });
}

// ---- Loads: the screen opens with the line in place of its content -----------------------------------------------

const LOADS: { screen: string; path: string; methods: string[]; owner?: boolean }[] = [
  { screen: 'Processes', path: '/processes', methods: ['listProcesses'] },
  { screen: 'My work', path: '/work', methods: ['listProcesses'] },
  { screen: 'the Board', path: '/board', methods: ['listProjects'] },
  { screen: 'Settings → People', path: '/settings/people', methods: ['listPeople'] },
  { screen: 'Settings → Applications', path: '/settings/applications', methods: ['listApplications'] },
  { screen: 'Settings → Assessment', path: '/settings/assessment', methods: ['getSettings'] },
  { screen: 'Settings → AI', path: '/settings/ai', methods: ['getWorkspaceAi'] },
  { screen: 'Settings → Documents', path: '/settings/documents', methods: ['getDocumentSettings'] },
  { screen: 'Settings → Walkthrough requests', path: '/settings/requests', methods: ['listWalkthroughRequests'], owner: true },
];

for (const l of LOADS) for (const kind of READS) {
  test(`${l.screen} opening: ${kind}`, async ({ page }) => {
    await signInAndCreateProcess(page);
    if (l.owner) await page.evaluate(KEY => { const s = JSON.parse(localStorage.getItem(KEY)!); s.platformOwner = true; localStorage.setItem(KEY, JSON.stringify(s)); }, KEY);
    await failOnLoad(page, { kind, methods: l.methods });
    await page.goto(l.path);
    await plain(page, kind);
  });
}

// ---- Saves: the line beside the form, and what was typed stays -----------------------------------------------------

const SAVES: { screen: string; kinds: TroubleKind[]; methods: string[]; act: (page: Page) => Promise<void>; kept?: (page: Page) => Promise<void> }[] = [
  {
    screen: 'Processes, Add process', kinds: WRITES, methods: ['createProcess'],
    act: async page => {
      await page.goto('/processes');
      await page.getByRole('button', { name: 'Add process' }).first().click();
      await page.getByLabel('Process name').fill('Supplier onboarding');
    },
    kept: page => expect(page.getByLabel('Process name')).toHaveValue('Supplier onboarding'),
  },
  {
    screen: 'the Board, New project', kinds: WRITES, methods: ['createProject'],
    act: async page => {
      await page.goto('/board');
      await page.getByRole('button', { name: 'New project' }).click();
      await page.getByLabel('New project name').fill('Website');
    },
    kept: page => expect(page.getByLabel('New project name')).toHaveValue('Website'),
  },
  {
    screen: 'Settings → People, Add person', kinds: WRITES, methods: ['invitePerson'],
    act: async page => {
      await page.goto('/settings/people');
      await page.getByTestId('people').getByLabel('Work email').fill('ravi@acme.com');
    },
    kept: page => expect(page.getByTestId('people').getByLabel('Work email')).toHaveValue('ravi@acme.com'),
  },
  {
    screen: 'Settings → Applications, Add application', kinds: WRITES, methods: ['saveApplication'],
    act: async page => {
      await page.goto('/settings/applications');
      await page.getByRole('button', { name: 'Add an application' }).click();
      await page.getByRole('form', { name: 'New application' }).getByRole('textbox', { name: 'Name', exact: true }).fill('SAP S/4HANA');
    },
    kept: page => expect(page.getByRole('form', { name: 'New application' }).getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('SAP S/4HANA'),
  },
  {
    screen: 'Settings → Assessment, Save settings', kinds: WRITES, methods: ['saveSettings'],
    act: async page => { await page.goto('/settings/assessment'); await expect(page.getByTestId('workspace-settings')).toBeVisible(); },
  },
  {
    screen: 'Settings → AI, Save', kinds: WRITES, methods: ['saveWorkspaceAi'],
    act: async page => {
      await page.goto('/settings/ai');
      const ai = page.getByTestId('ai-provider');
      await ai.getByLabel('Model').fill('gpt-5.5');
      await ai.getByLabel('API key').fill(OPENAI_KEY);
    },
    kept: page => expect(page.getByTestId('ai-provider').getByLabel('Model')).toHaveValue('gpt-5.5'),
  },
  {
    screen: 'Settings → Documents, Save how documents look', kinds: WRITES, methods: ['saveDocumentSettings'],
    act: async page => { await page.goto('/settings/documents'); await page.getByLabel('Organization name').fill('Kaveri Components'); },
    kept: page => expect(page.getByLabel('Organization name')).toHaveValue('Kaveri Components'),
  },
  {
    screen: 'Settings → Your name, Save', kinds: READS, methods: ['setMyName'],
    act: async page => { await page.goto('/settings/you'); await expect(page.getByLabel('Name', { exact: true })).toBeEnabled(); await page.getByLabel('Name', { exact: true }).fill('Asha Rao'); },
    kept: page => expect(page.getByLabel('Name', { exact: true })).toHaveValue('Asha Rao'),
  },
  {
    screen: 'Settings → Parts of Avala OS, Save', kinds: READS, methods: ['setOrganizationModules'],
    act: async page => { await page.goto('/settings/parts'); await page.locator('input[type="radio"][value="assess"]').check(); },
  },
];

const SUBMIT: Record<string, { name: string; exact?: boolean; within?: string }> = {
  'Processes, Add process': { name: 'Add process', exact: true },
  'the Board, New project': { name: 'Create project' },
  'Settings → People, Add person': { name: 'Add person' },
  'Settings → Applications, Add application': { name: 'Add application', exact: true },
  'Settings → Assessment, Save settings': { name: 'Save settings' },
  'Settings → AI, Save': { name: 'Save', exact: true, within: 'ai-provider' },
  'Settings → Documents, Save how documents look': { name: 'Save how documents look' },
  'Settings → Your name, Save': { name: 'Save', exact: true, within: 'your-name' },
  'Settings → Parts of Avala OS, Save': { name: 'Save', exact: true },
};

for (const s of SAVES) for (const kind of s.kinds) {
  test(`${s.screen}: ${kind}`, async ({ page }) => {
    await signInAndCreateProcess(page);
    await s.act(page);
    await failNow(page, { kind, methods: s.methods });
    const b = SUBMIT[s.screen]!;
    const scope = b.within ? page.getByTestId(b.within) : page;
    await scope.getByRole('button', { name: b.name, exact: b.exact }).click();
    await plain(page, kind);
    if (s.kept) await s.kept(page);
  });
}

// ---- Someone else changed it first --------------------------------------------------------------------------------

test('the Board: an item someone else removed meanwhile says so inside its panel, where the person is looking', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/board');
  const board = page.getByTestId('board');
  await board.getByRole('button', { name: 'New project' }).click();
  await board.getByLabel('New project name').fill('Website');
  await board.getByRole('button', { name: 'Create project' }).click();
  await board.getByRole('button', { name: 'New item' }).click();
  const d = page.getByTestId('new-item');
  await d.getByLabel('Kind').selectOption({ label: 'Task' });
  await d.getByLabel('Title').fill('Pay by card');
  await d.getByRole('button', { name: 'Add item' }).click();
  await board.getByRole('button', { name: 'Pay by card' }).click();
  const panel = page.getByTestId('item-panel');
  await failNow(page, { kind: 'changed', methods: ['updateWorkItem'] });
  await panel.getByLabel('Priority').selectOption({ label: 'High' });
  await expect(panel.getByTestId('item-error')).toHaveText(TROUBLE_WORDS.changed);
  // Shown once: the board's own line under the panel stays empty while the panel is open.
  await expect(page.getByRole('alert').filter({ hasText: TROUBLE_WORDS.changed })).toHaveCount(1);
});

test('Settings → Applications: an application someone else changed or removed meanwhile', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/applications');
  const list = page.getByTestId('applications-list');
  await list.getByRole('button', { name: 'Add an application' }).click();
  await list.getByRole('form', { name: 'New application' }).getByRole('textbox', { name: 'Name', exact: true }).fill('SAP S/4HANA');
  await list.getByRole('button', { name: 'Add application', exact: true }).click();
  await expect(list.getByTestId('application-row')).toHaveCount(1);
  await list.getByRole('button', { name: 'Edit SAP S/4HANA' }).click();
  // The form is named after the draft's name, which changes as it is typed: find the one form open.
  const form = list.getByRole('form');
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('SAP ECC');
  await failNow(page, { kind: 'changed', methods: ['saveApplication'] });
  await form.getByRole('button', { name: 'Save changes' }).click();
  await plain(page, 'changed');
  await expect(form.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('SAP ECC');
});
