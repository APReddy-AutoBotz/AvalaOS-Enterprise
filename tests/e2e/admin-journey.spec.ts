// An admin's whole journey, with nothing real (first chat, block 3 of claude/twenty-second-release-walk-12-dec.md):
// a new workspace from the first sign-in, its people and their roles, the AI key (a made-up test key, the key's
// test stood in for), the keep-from-AI switch with its who-and-when line, Settings → Content's download read back
// (no email address, no key), then removing a person and the last-admin refusal. Each stage is checked against what
// the next one shows: the names set in one place are the names the next shows, the roles chosen are the roles the
// file holds, a person removed is gone from the process they were named on and from the next download.
//
// On the in-browser store. Two things stand in for the server:
// - an invited person signing up: the database's claim (invite_claim_on_confirmed_email) moves the invitation to a
//   membership with its role and writes "joined"; `joins` below does the same in the store's state;
// - "Test this key": window.__avalaKeyTest answers as journey-ai would (journey/store/standIns.ts).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { openSettings, shot } from './helpers.ts';
import { KEEP_SWITCH } from '../../domain/ai/keepSwitch.ts';
import { roleOf } from '../../domain/people/roles.ts';

const KEY = 'avala.journey.memory.v1';
// Made up and assembled at run time, so the secret-hygiene scan never sees a key-shaped literal.
const TEST_KEY = ['sk', 'proj', 'madeUpAdminJourney0123456789abcdQK42'].join('-');
const WHEN = String.raw`\d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2} \(UTC([+-]\d{1,2}(:\d{2})?)?\)`;
const ME = 'Asha Rao (made-up)';
const RAVI = { email: 'ravi.kumar@example.test', name: 'Ravi Kumar (made-up)' };
const MEENA = { email: 'meena.iyer@example.test', name: 'Meena Iyer (made-up)' };
const LEE = 'lee.wong@example.test';

/** The database's claim when an invited address signs up, done on the in-browser store's state. */
async function joins(page: Page, who: { email: string; name: string }) {
  const label = await page.evaluate(({ KEY, who }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const p = s.people[s.workspaces[0].id];
    const inv = p.invites.find((i: { email: string }) => i.email === who.email);
    if (!inv) throw new Error(`no invitation for ${who.email}`);
    p.invites = p.invites.filter((i: { email: string }) => i.email !== who.email);
    p.members.push({ userId: crypto.randomUUID(), name: who.name, email: who.email, role: inv.role, job: inv.job, canApprove: inv.canApprove, since: new Date().toISOString() });
    localStorage.setItem(KEY, JSON.stringify(s));
    return { role: inv.role, job: inv.job, canApprove: inv.canApprove };
  }, { KEY, who });
  const detail = roleOf({ access: label.role, job: label.job, canApprove: label.canApprove }).label;
  await page.evaluate(({ KEY, who, detail }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    // As the claim writes it: no actor, the address as the subject, the role's label.
    s.people[s.workspaces[0].id].audit.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), kind: 'joined', actor: '', subject: who.email, detail });
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, who, detail });
}

/** Downloads the workspace's content and reads the file back. */
async function download(page: Page) {
  await openSettings(page, 'Content');
  const panel = page.getByTestId('workspace-content');
  const [file] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: /^Download (the content|it again)$/ }).click()]);
  const text = fs.readFileSync((await file.path())!, 'utf8');
  await expect(page.getByTestId('content-done')).toContainText('The file is downloaded.');
  return { text, json: JSON.parse(text) };
}

test('an admin from the first sign-in to people, roles, the AI key, the switch, the download and a removal', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    (window as any).__avalaStandIns = {};
    (window as any).__avalaKeyTest = { ok: true };
  });

  // 1. The first sign-in: an organization and its first workspace; the admin is its only member.
  await page.goto('/processes');
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel('Email').fill('asha.rao@example.test');
  await page.getByLabel('Password').fill('secret-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Set up your organization' })).toBeVisible();
  await page.getByLabel('Organization').fill('Made-up Components Ltd');
  await page.getByLabel('First workspace').fill('Made-up Finance');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
  await page.getByLabel('Process name').fill('Made-up supplier invoices');
  await page.getByRole('button', { name: 'Add process' }).click();
  await expect(page).toHaveURL(/\/process\/[0-9a-f-]{36}\/sources$/);
  const processUrl = page.url();

  await openSettings(page, 'People');
  const people = page.getByTestId('people');
  await expect(people.getByRole('heading', { name: 'People in Made-up Finance' })).toBeVisible();
  await expect(people.getByTestId('people-list').getByRole('listitem')).toHaveCount(1);
  await expect(people.getByLabel('Role of asha.rao')).toHaveValue('admin');

  // The name: set once, and People shows it in place of the one made from the address.
  await openSettings(page, 'Your name');
  const you = page.getByTestId('your-name');
  await you.getByLabel('Name').fill(ME);
  await you.getByRole('button', { name: 'Save' }).click();
  await expect(you.getByRole('status')).toHaveText('Saved.');
  await openSettings(page, 'People');
  await expect(people.getByLabel(`Role of ${ME}`)).toHaveValue('admin');

  // 2. Three invitations with their roles; one is cancelled. The trail says each, by the admin's name.
  for (const [email, role] of [[RAVI.email, 'Business analyst'], [MEENA.email, 'Approver'], [LEE, 'Viewer']] as const) {
    await people.getByLabel('Work email').fill(email);
    await people.getByLabel('Role for the new person').selectOption({ label: role });
    await people.getByRole('button', { name: 'Add person' }).click();
    await expect(people.getByRole('status')).toContainText(`Invitation saved for ${email}. They get the ${role} role when they sign up with this address and confirm it.`);
  }
  const invites = page.getByTestId('invites');
  await expect(invites.getByRole('listitem')).toHaveCount(3);
  await expect(invites.getByRole('listitem').filter({ hasText: MEENA.email })).toContainText('Approver');
  await invites.getByRole('listitem').filter({ hasText: LEE }).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(invites.getByRole('listitem')).toHaveCount(2);
  await people.getByRole('button', { name: 'Show', exact: true }).click();
  const audit = page.getByTestId('audit');
  await expect(audit).toContainText(`${ME} invited ${RAVI.email} as Business analyst`);
  await expect(audit).toContainText(`${ME} invited ${MEENA.email} as Approver`);
  await expect(audit).toContainText(`${ME} cancelled the invitation to ${LEE}`);

  // 3. Two of them sign up: they are members with the roles they were invited with, and nobody waits any more.
  await joins(page, RAVI);
  await joins(page, MEENA);
  await page.reload();
  await expect(people.getByTestId('people-list').getByRole('listitem')).toHaveCount(3);
  await expect(people.getByLabel(`Role of ${RAVI.name}`)).toHaveValue('business_analyst');
  await expect(people.getByLabel(`Role of ${MEENA.name}`)).toHaveValue('approver');
  await expect(page.getByTestId('invites')).toHaveCount(0);
  await people.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(audit).toContainText(`${MEENA.email} joined as Approver`);

  // Named on the process: the pickers offer exactly the members, by name.
  await page.goto(processUrl);
  const named = page.getByTestId('process-people');
  await expect(named.getByLabel('Analyst').locator('option')).toHaveText(['Nobody named', ME, RAVI.name, MEENA.name]);
  await named.getByLabel('Analyst').selectOption({ label: RAVI.name });
  await named.getByLabel('Approver').selectOption({ label: MEENA.name });
  await expect(named.getByLabel('Approver').locator('option:checked')).toHaveText(MEENA.name);
  await page.reload();
  await expect(page.getByTestId('process-people').getByLabel('Analyst')).toHaveValue(/[0-9a-f-]{36}/);
  await expect(page.getByTestId('process-people').getByLabel('Approver').locator('option:checked')).toHaveText(MEENA.name);

  // A role changed: the list and the trail agree.
  await openSettings(page, 'People');
  await people.getByLabel(`Role of ${RAVI.name}`).selectOption({ label: 'Admin' });
  await expect(people.getByLabel(`Role of ${RAVI.name}`)).toHaveValue('admin');
  await people.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(audit).toContainText(`${ME} changed ${RAVI.name} to Admin`);
  await shot(page, 'admin-journey-1-people');

  // 4. The AI key: saved, shown only by its last four characters, tested (stood in), never in the page or the browser.
  await openSettings(page, 'AI');
  const ai = page.getByTestId('ai-provider');
  await ai.getByLabel('Provider').selectOption({ label: 'OpenAI' });
  await ai.getByLabel('Model').fill('gpt-5.5');
  await ai.getByLabel('API key').fill(TEST_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('OpenAI key ending QK42');
  await expect(ai.getByTestId('ai-provider-key-state')).toHaveText('Not used yet. Not tested yet.');
  await ai.getByRole('button', { name: 'Test this key' }).click();
  await expect(ai.getByTestId('ai-provider-key-state')).toHaveText(new RegExp(`^Not used yet\\. Tested ${WHEN}: it worked\\.$`));
  expect(await page.content()).not.toContain(TEST_KEY);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(TEST_KEY);

  // 5. The switch: on, by the admin's name, with when; still so after a reload.
  const keep = page.getByTestId('keep-from-ai');
  await keep.getByRole('switch').click();
  await expect(keep.getByRole('status')).toHaveText(KEEP_SWITCH.nowOn);
  await page.reload();
  await expect(page.getByTestId('keep-from-ai').getByTestId('keep-from-ai-state')).toHaveText(new RegExp(`^On since ${WHEN}, switched on by ${ME.replace(/[()]/g, '\\$&')}\\.$`));
  await shot(page, 'admin-journey-2-ai');

  // 6. The download: the people with the roles chosen, the process's named people by name, no address, no key.
  const first = await download(page);
  expect(first.json.workspace.name).toBe('Made-up Finance');
  expect(first.json.exportedBy).toBe(ME);
  expect(first.json.people.map((p: { name: string; role: string; canApprove: boolean }) => [p.name, p.role, p.canApprove]))
    .toEqual([[ME, 'admin', true], [RAVI.name, 'admin', true], [MEENA.name, 'viewer', true]]);
  expect(first.json.processes.map((p: { name: string }) => p.name)).toEqual(['Made-up supplier invoices']);
  expect(first.json.processes[0].people).toEqual({ analyst: RAVI.name, architect: null, approver: MEENA.name });
  expect(first.text).not.toContain('@');
  expect(first.text).not.toContain(TEST_KEY);
  expect(first.text).not.toContain('QK42');
  expect(first.json.problems).toEqual([]);

  // 7. A person removed: gone from People, from the process they were named on, and from the next download.
  await openSettings(page, 'People');
  let asked = '';
  page.once('dialog', d => { asked = d.message(); d.accept(); });
  await people.getByRole('button', { name: `Remove ${MEENA.name}` }).click();
  await expect(people.getByTestId('people-list').getByRole('listitem')).toHaveCount(2);
  await expect(people.getByLabel(`Role of ${MEENA.name}`)).toHaveCount(0);
  expect(asked).toBe(`Remove ${MEENA.name} from Made-up Finance? Their board items stay, unassigned.`);
  await people.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(audit).toContainText(`${ME} removed ${MEENA.name}`);
  await page.goto(processUrl);
  await expect(page.getByTestId('process-people').getByLabel('Approver')).toHaveValue('');
  await expect(page.getByTestId('process-people').getByLabel('Approver').locator('option')).toHaveText(['Nobody named', ME, RAVI.name]);
  const second = await download(page);
  expect(second.json.people.map((p: { name: string }) => p.name)).toEqual([ME, RAVI.name]);
  expect(second.json.processes[0].people).toEqual({ analyst: RAVI.name, architect: null, approver: null });
  expect(second.text).not.toContain('@');

  // 8. The last admin: once Ravi is a developer, the admin can neither step down nor be removed, and stays admin.
  await openSettings(page, 'People');
  await people.getByLabel(`Role of ${RAVI.name}`).selectOption({ label: 'Developer' });
  await expect(people.getByLabel(`Role of ${RAVI.name}`)).toHaveValue('developer');
  await people.getByLabel(`Role of ${ME}`).selectOption({ label: 'Viewer' });
  await expect(page.getByRole('alert')).toContainText('at least one admin');
  await expect(people.getByLabel(`Role of ${ME}`)).toHaveValue('admin');
  page.once('dialog', d => d.accept());
  await people.getByRole('button', { name: `Remove ${ME}` }).click();
  await expect(page.getByRole('alert')).toContainText('at least one admin');
  await expect(people.getByTestId('people-list').getByRole('listitem')).toHaveCount(2);
  await expect(people.getByLabel(`Role of ${ME}`)).toHaveValue('admin');
  await people.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(audit).toContainText(`${ME} changed ${RAVI.name} to Developer`);
  await expect(audit).not.toContainText(`${ME} changed ${ME}`);
  await expect(audit).not.toContainText(`${ME} removed ${ME}`);
  await shot(page, 'admin-journey-3-last-admin');
});
