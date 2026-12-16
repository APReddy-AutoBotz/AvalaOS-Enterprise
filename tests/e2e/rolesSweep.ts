// The sweep behind roles-every-screen.spec.ts: who is seeded how, what a control is, and what each role may be offered.
import type { Browser, Page } from '@playwright/test';


export const PROCESS = 'd56f924f-c123-47db-9375-b25564fb0d1f';
export const PROJECT = 'e69c1588-a1ce-43e1-96b1-d1b48c33372f';
export const ITEM = '79294979-2c6e-42dd-ad37-cf68ac257597';
export const STAGES = ['sources', 'process', 'assessment', 'documents', 'flows', 'work-items'] as const;
export const SETTINGS = ['people', 'applications', 'assessment', 'ai', 'documents', 'parts', 'content', 'you', 'requests'] as const;

export type Who = 'admin' | 'editor' | 'viewer' | 'outsider';

/** The demo's sample, with this person's place in its workspace. The outsider is an admin of a workspace of their own. */
export const seed = (page: Page, who: Who) => page.route('**/demo-data/sample.json', async route => {
  const res = await route.fetch();
  const d = await res.json();
  const ws = d.workspaces[0];
  if (who === 'outsider') {
    const other = '0f0f0f0f-0000-4000-8000-000000000001';
    d.workspaces = [{ ...ws, id: other, organizationId: other, name: 'Another made-up workspace', organizationName: 'Another made-up company', role: 'admin', canApprove: true }];
    d.people = { [other]: { members: [{ ...d.people[ws.id].members.find((m: { userId: string }) => m.userId === d.me.id), role: 'admin', canApprove: true }], invites: [], audit: [] } };
  } else {
    const canApprove = who === 'admin';
    Object.assign(ws, { role: who, canApprove });
    Object.assign(d.people[ws.id].members.find((m: { userId: string }) => m.userId === d.me.id), { role: who, canApprove });
  }
  await route.fulfill({ response: res, json: d });
});

/** Every control on the page a person can use to change something, by kind and name. */
export const sweep = (page: Page, within?: string) => page.evaluate(within => {
  const root = within ? document.querySelector(within) : document;
  if (!root) return ['(not there)'];
  const seen = (el: Element) => {
    const r = (el as HTMLElement).getClientRects();
    return r.length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"], [inert]');
  };
  const nameOf = (el: Element) => {
    const label = el.getAttribute('aria-label') ?? (el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null)
      ?? el.closest('label')?.textContent ?? el.getAttribute('placeholder') ?? (el as HTMLElement).innerText ?? el.textContent ?? '';
    return label.replace(/\s+/g, ' ').trim().slice(0, 80);
  };
  const out: string[] = [];
  for (const el of root.querySelectorAll('button, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], input, textarea, select, [contenteditable="true"]')) {
    if (!seen(el) || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (!within && el.closest('header, [role="banner"], nav, [role="tablist"]')) continue;
    if (el.closest('[role="tablist"]')) continue;
    if (el instanceof HTMLInputElement && (el.readOnly || ['hidden', 'search'].includes(el.type))) continue;
    if (el instanceof HTMLTextAreaElement && el.readOnly) continue;
    if (el.getAttribute('aria-expanded') !== null && el.tagName === 'BUTTON' && !/^(Add|New|Edit|Change)/.test(nameOf(el))) continue; // show and hide
    const kind = el instanceof HTMLButtonElement || el.getAttribute('role') === 'button' ? 'button' : el.getAttribute('role') ?? el.tagName.toLowerCase();
    out.push(`${kind}: ${nameOf(el)}`);
  }
  return [...new Set(out)].sort();
}, within);

/**
 * A control that would change something: a button whose words say so, or any field, switch or choice, apart from
 * those that only choose what is shown or are open to every member (asking, commenting). Buttons whose words name
 * a step, an item or a question open it; they change nothing. A work item's title can start with a verb
 * ("Confirm how …", "Set up access …"), so on the board a button counts only when its words are the action alone.
 */
export const CHANGES = /^button: (Add|Save|Delete|Remove|Approve$|Archive|Upload|Edit|Change|Start|Read (it|again|them)|Create|New |Import|Apply|Keep|Set aside|Move|Rename|Bring back|Not right|Record|Take|Use |Resolve|Reopen|Mark |Restore|Assign|Switch|Select all|Clear selection|Discard|Merge|Split|Reject|Accept|Send|Invite|Email the invitation|Look in|Update|Generate|Draft|Drop|Skip|Leave it|Retire|Withdraw|Complete (the )?sprint|Answer several|Confirm( the| all| selected|$)|Yes|No$|Done$|Test this key)/;
export const VIEW_ONLY = /^(select|input|textarea): (Asking about|Your question|Project|Show work of|Sprint|Search|Filter|Find|Show)\b/;
export const ANYONE = [/comment/i, /^textarea: Your question/, /^button: Ask$/];
/** What the database lets only an admin do on the screens an editor also sees. */
export const ADMIN_ONLY = [/^button: Delete (the |this )?project/i, /^button: Delete .*comment/i];
export const APPROVE = /^button: (Approve|Keep it as it reads now)$/;

export async function visit(browser: Browser, who: Who, baseURL?: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await seed(page, who);
  const found: Record<string, string[]> = {};
  const go = async (where: string, path: string, then?: () => Promise<void>, within?: string) => {
    await page.goto(`/demo${path}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('main').first().waitFor();
    await page.waitForTimeout(400);
    if (then) await then();
    found[where] = await sweep(page, within);
  };
  await go('My work', '/work');
  await go('Processes', '/processes');
  for (const s of STAGES) await go(`Process: ${s}`, `/process/${PROCESS}/${s}`);
  for (const tab of ['Ask', 'Questions', 'Suggestions', 'Discovery']) {
    await go(`Ask Avala: ${tab}`, `/process/${PROCESS}/assessment`, async () => {
      await page.getByRole('banner').getByRole('button', { name: 'Ask Avala' }).click();
      const t = page.getByRole('tablist', { name: 'Ask Avala' }).getByRole('tab', { name: new RegExp(`^${tab}`) });
      if (await t.count()) await t.click();
      await page.waitForTimeout(300);
    }, '[role="dialog"][aria-label="Ask Avala"]');
  }
  await go('Call', `/process/${PROCESS}/call`);
  await go('History', `/process/${PROCESS}/process`, async () => {
    await page.getByRole('button', { name: 'History' }).first().click();
    await page.waitForTimeout(300);
  });
  await go('Board', '/board');
  await go('Board: project', `/board/${PROJECT}`);
  await go('Board: item', `/board/${PROJECT}/${ITEM}`);
  if (who !== 'outsider') for (const s of SETTINGS) await go(`Settings: ${s}`, `/settings/${s}`);
  await context.close();
  return found;
}


/** Every difference between what a role is offered and what the database allows it, in words. */
export function check(at: Record<Who, Record<string, string[]>>): string[] {
  const { admin, editor, viewer, outsider } = at ;
  const problems: string[] = [];
  // On the call page the briefing's own choices (who is on the call, how long) shape what it shows; nothing keeps them.
  const callChoice = (where: string, c: string) => where === 'Call' && !c.startsWith('button: ');
  const writes = (list: string[]) => list.filter(c => !ANYONE.some(r => r.test(c)) && !VIEW_ONLY.test(c) && (CHANGES.test(c) || !c.startsWith('button: ')));

  for (const [where, list] of Object.entries(viewer)) {
    if (where === 'Settings: you' || where === 'Settings: parts') continue; // every member's own name; the Avala OS team's choice
    for (const c of writes(list).filter(c => !callChoice(where, c))) problems.push(`viewer, ${where}: offered "${c}"`);
  }
  for (const [where, list] of Object.entries(outsider)) {
    if (!where.startsWith('Process: ') && !where.startsWith('Board: ') && !where.startsWith('Ask Avala')) continue;
    // New project makes a project in their own workspace, which the board they are on belongs to.
    for (const c of writes(list).filter(c => c !== 'button: New project')) problems.push(`another workspace's admin, ${where}: offered "${c}"`);
  }
  for (const where of Object.keys(admin)) {
    if (where.startsWith('Settings: ')) continue;
    const a = new Set(writes(admin[where]!).filter(c => !ADMIN_ONLY.some(r => r.test(c)) && !APPROVE.test(c)));
    const e = new Set(writes(editor[where] ?? []));
    for (const c of a) if (!e.has(c)) problems.push(`editor, ${where}: missing "${c}", which the admin is offered`);
    for (const c of e) if (!a.has(c)) problems.push(`editor, ${where}: offered "${c}", which the admin is not`);
    for (const c of e) if (ADMIN_ONLY.some(r => r.test(c))) problems.push(`editor, ${where}: offered "${c}", which only an admin may do`);
  }
  for (const [who, screens] of [['editor', editor], ['viewer', viewer], ['outsider', outsider]] as const) {
    for (const [where, list] of Object.entries(screens)) for (const c of list) if (APPROVE.test(c)) problems.push(`${who}, ${where}: offered "${c}" without the right to approve`);
  }
  // Settings: an editor may change the applications and their own name; nothing else.
  for (const s of SETTINGS) {
    const list = writes(editor[`Settings: ${s}`] ?? []);
    if (s === 'parts') continue; // the Avala OS team's choice (set_organization_modules), whatever the role
    if (s === 'applications' || s === 'you') { if (!list.length) problems.push(`editor, Settings: ${s}: offered nothing`); continue; }
    for (const c of list) problems.push(`editor, Settings: ${s}: offered "${c}"`);
  }
  for (const s of ['people', 'applications', 'assessment', 'ai', 'documents'] as const) {
    if (!writes(admin[`Settings: ${s}`] ?? []).length) problems.push(`admin, Settings: ${s}: offered nothing`);
  }
  for (const where of ['Processes', 'Process: process', 'Board: project']) {
    if (!writes(editor[where] ?? []).length) problems.push(`editor, ${where}: offered nothing to change`);
  }

  return problems;
}
