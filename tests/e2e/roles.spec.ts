// The roles, action by action, on the first chat's screens (overnight plan, round 2, item 3; the table is in the
// round 2 report, claude/overnight-first-chat-10-dec.md). Each role sees exactly the actions the database lets it
// take: an admin manages people and settings; an editor adds processes, applications and board work; a viewer
// reads. The role is set in the in-browser store, as discovery.spec.ts does. Each check fails if its screen's own
// gate is removed (for example `canEdit` made true shows "Add process" to a viewer).
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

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
