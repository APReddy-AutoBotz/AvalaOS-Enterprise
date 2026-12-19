// The roles, action by action, on the first chat's screens (overnight plan, round 2, item 3; the table is in the
// round 2 report, claude/overnight-first-chat-10-dec.md). Each role sees exactly the actions the database lets it
// take: an admin manages people and settings; an editor adds processes, applications and board work; a viewer
// reads. The role is set in the in-browser store, as discovery.spec.ts does. Each check fails if its screen's own
// gate is removed (for example `canEdit` made true shows "Add process" to a viewer).
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { check, visit, type Who } from './rolesSweep.ts';

const KEY = 'avala.journey.memory.v1';
const setRole = (page: Page, role: 'admin' | 'editor' | 'viewer') => page.evaluate(({ KEY, role }) => {
  const s = JSON.parse(localStorage.getItem(KEY)!);
  s.workspaces[0].role = role;
  localStorage.setItem(KEY, JSON.stringify(s));
}, { KEY, role });

/** What each role is offered on each screen: true where the action is shown. */
const OFFERED = {
  admin: { addProcess: true, newProject: true, addSomeone: true, addApplication: true, saveAssessment: true, saveAi: true, saveDocuments: true },
  editor: { addProcess: true, newProject: true, addSomeone: false, addApplication: true, saveAssessment: false, saveAi: false, saveDocuments: false },
  viewer: { addProcess: false, newProject: false, addSomeone: false, addApplication: false, saveAssessment: false, saveAi: false, saveDocuments: false },
} as const;

const shown = async (page: Page, locator: ReturnType<Page['getByRole']>, expected: boolean) => {
  if (expected) await expect(locator.first()).toBeVisible();
  else await expect(locator).toHaveCount(0);
};

for (const role of ['admin', 'editor', 'viewer'] as const) {
  test(`${role}: each of the first chat's screens offers exactly what the database allows`, async ({ page }) => {
    await signInAndCreateProcess(page);
    await setRole(page, role);
    const o = OFFERED[role];

    await page.goto('/processes');
    await expect(page.getByRole('heading', { name: 'Processes', exact: true })).toBeVisible();
    await shown(page, page.getByRole('button', { name: 'Add process' }), o.addProcess);

    await page.goto('/board');
    await expect(page.getByTestId('board')).toBeVisible();
    await shown(page, page.getByRole('button', { name: 'New project' }), o.newProject);

    await page.goto('/settings/people');
    await expect(page.getByTestId('people')).toBeVisible();
    await shown(page, page.getByRole('heading', { name: 'Add someone' }), o.addSomeone);

    await page.goto('/settings/applications');
    await expect(page.getByTestId('applications-list')).toBeVisible();
    await shown(page, page.getByRole('button', { name: 'Add an application' }), o.addApplication);

    await page.goto('/settings/assessment');
    await expect(page.getByTestId('workspace-settings')).toBeVisible();
    await shown(page, page.getByRole('button', { name: 'Save settings' }), o.saveAssessment);

    await page.goto('/settings/ai');
    await expect(page.getByTestId('ai-provider')).toBeVisible();
    await shown(page, page.getByTestId('ai-provider').getByRole('button', { name: 'Save', exact: true }), o.saveAi);

    await page.goto('/settings/documents');
    await expect(page.getByTestId('document-branding')).toBeVisible();
    await shown(page, page.getByRole('button', { name: 'Save how documents look' }), o.saveDocuments);
    if (!o.saveDocuments) await expect(page.getByLabel('Organization name')).toBeDisabled();
  });
}

// Roles on every screen (the first chat's block 5, night of 12 to 13 December 2026). The tests above check one action
// per screen of the first chat's own screens; here every screen of the product is swept (rolesSweep.ts), on the
// demo's sample, where every stage has content, as four people: an admin who can approve, an editor, a viewer, and an admin of another
// workspace who opens this one's addresses. On each screen the sweep lists every control a person can use that
// would change something (a button, a field, a switch), by its name. Then:
// - a viewer is offered none, apart from what the database lets every member do (comment, ask, their own name);
// - an editor is offered, screen by screen, exactly what the admin is offered, apart from what only an admin may do
//   (the database's rules: People, the workspace's settings, deleting a project, deleting others' comments) and
//   approving (can_approve);
// - the other workspace's admin is offered nothing on this workspace's process, board or items;
// - nobody but an approver is offered Approve.
// Every difference is listed at the end of the run, so one run shows them all. Made-up content only.
test('every screen offers each role exactly what the database allows it', async ({ browser }) => {
  test.setTimeout(480_000);
  const at: Partial<Record<Who, Record<string, string[]>>> = {};
  for (const who of ['admin', 'editor', 'viewer', 'outsider'] as const) at[who] = await visit(browser, who, test.info().project.use.baseURL);
  const problems = check(at as Record<Who, Record<string, string[]>>);
  test.info().attach('controls by role and screen', { body: JSON.stringify(at, null, 1), contentType: 'application/json' });
  expect(problems, problems.join('\n')).toEqual([]);
});
