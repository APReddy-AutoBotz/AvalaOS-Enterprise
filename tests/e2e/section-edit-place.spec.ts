// A person's own text of a requirement stays with it when a step is taken out (16 December 2026, domain/docs/editPlace.ts),
// on the Documents page with the invoice sample's made-up record: an edit kept under the section's number, as every
// release before this kept it; then one saved over it and one on the requirement that has its old number now.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { hashText } from '../../domain/docs/edits.ts';
import { removeStep } from '../../domain/processModel/patch.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold: ProcessModel = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

async function setModel(page: Page, model: ProcessModel) {
  await page.evaluate(({ model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model, KEY });
}
const keysOf = (page: Page) => page.evaluate(KEY => (Object.values(JSON.parse(localStorage.getItem(KEY)!).docEdits ?? {}).flat() as { sectionKey: string }[]).map(e => e.sectionKey).sort(), KEY);

test('a step taken out: my words stay on their requirement, the next one is mine to write, and neither writes over the other', async ({ page }) => {
  test.setTimeout(120_000);
  await signInAndCreateProcess(page);
  const url = page.url().replace(/\/sources$/, '');
  await page.goto(`${url}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await setModel(page, gold);
  const frd = async () => {
    await page.goto(`${url}/documents?doc=frd`);
    await expect(page.getByTestId('document').getByText(/^FR-001/).first()).toBeVisible();
    return page.getByTestId('document').getByTestId('doc-section');
  };
  let sections = await frd();
  const requirement = (code: string) => sections.filter({ has: page.getByRole('heading', { name: new RegExp(`${code} `) }) });

  // FR-003's edit as it was kept before: under "s-3-3" alone, with the hash of the text it replaced.
  await expect(requirement('FR-003')).toHaveAttribute('id', 's-3-3');
  const statement = await requirement('FR-003').locator('p.leading-7').first().innerText();
  const esc = statement.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  await page.evaluate(({ KEY, id, edit }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.docEdits = { ...s.docEdits, [id]: [edit] };
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, id: url.split('/').pop()!, edit: { docType: 'frd', sectionKey: 's-3-3', html: '<p>Made-up: our words for FR-003.</p>', baseHash: hashText(`<p>${esc}</p>`), updatedAt: '2026-12-15T10:00:00.000Z' } });
  sections = await frd();
  await expect(requirement('FR-003').getByTestId('edited-text')).toHaveText('Made-up: our words for FR-003.');
  await expect(requirement('FR-003').getByTestId('chip-edited')).toBeVisible();

  // The first step goes: FR-003 is 3.2 now, and the requirement after it has 3.3.
  await setModel(page, removeStep(gold, { stepId: gold.steps[0]!.id }).model);
  sections = await frd();
  await expect(requirement('FR-003')).not.toHaveAttribute('id', 's-3-3');
  await expect(requirement('FR-003').getByTestId('edited-text')).toHaveText('Made-up: our words for FR-003.');
  await expect(requirement('FR-003').getByTestId('chip-review')).toHaveCount(0);
  const next = page.getByTestId('document').locator('[id="s-3-3"]');
  await expect(next.getByTestId('edited-text')).toHaveCount(0);

  const write = async (section: typeof next, words: string) => {
    await section.getByRole('button', { name: /^Edit section/ }).click();
    await section.getByRole('textbox').first().click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(words);
    await section.getByRole('button', { name: 'Save section' }).click();
    await expect(section.getByTestId('edited-text')).toHaveText(words);
  };
  const code = /FR-\d+/.exec(await next.getByRole('heading').first().innerText())![0];
  await write(next, 'Made-up: our words for the next one.');
  await write(requirement('FR-003'), 'Made-up: our second words for FR-003.');
  expect(await keysOf(page)).toEqual(['FR-003', code].sort());
  sections = await frd();
  await expect(requirement('FR-003').getByTestId('edited-text')).toHaveText('Made-up: our second words for FR-003.');
  await expect(next.getByTestId('edited-text')).toHaveText('Made-up: our words for the next one.');

  // Its step comes back: everything is where it was written.
  await setModel(page, gold);
  sections = await frd();
  await expect(requirement('FR-003')).toHaveAttribute('id', 's-3-3');
  await expect(requirement('FR-003').getByTestId('edited-text')).toHaveText('Made-up: our second words for FR-003.');
  await expect(requirement(code).getByTestId('edited-text')).toHaveText('Made-up: our words for the next one.');
  await expect(page.getByTestId('edits-not-shown')).toHaveCount(0);
});
