// The reading looks for the process owner (walk of the twenty-third release, 18 December 2026, finding 1). The walk's
// case: an owner was typed, and two sources name another. The later reading now asks which is right; before, no part of
// the reading looked for an owner, so it asked nothing. The AI is stood in task by task (domain/extract/standInRun.ts):
// the quotes are checked word for word and the process assembled as on the server. Every name is made up.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const TYPED = 'Made-up Anil Rao';
const QUESTION = `Process owner: you confirmed "${TYPED}"; the sources say "Meera Iyer, Manager - Accounts Payable". Which is right?`;
const owners = {
  'sop-1': { owners: [{ name: 'Meera Iyer, Manager - Accounts Payable', segmentId: 'sop-1:1', excerpt: 'Process owner: Meera Iyer, Manager - Accounts Payable.' }] },
  'call-1': { owners: [{ name: 'Meera Iyer', segmentId: 'call-1:1', excerpt: 'Meera Iyer owns this process end to end.' }] },
};

test('an owner typed, two sources name another: the reading asks which is right, and the typed owner stays', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [{ tasks: { source_facts: owners } }] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ KEY, gold, TYPED }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    const p = s.processes[0];
    s.revisions.find((r: { state: string }) => r.state === 'working').model = { ...gold, meta: { ...gold.meta, owner: { value: TYPED, status: 'user-confirmed', sources: [] } } };
    const row = (key: string, title: string, format: string, kind: string, text: string, locator: Record<string, string>) => ({
      id: `row-${key}`, key, title, fileName: `${key}.${format}`, format, kind, inferred: false, segmentCount: 1, warnings: [],
      createdAt: new Date().toISOString(), archived: false, processId: p.id,
      segments: [{ id: `${key}:1`, sourceId: key, kind: 'paragraph', text, locator }],
    });
    s.sources.push(
      row('sop-1', 'Invoice SOP (made up)', 'txt', 'document', 'Process owner: Meera Iyer, Manager - Accounts Payable.', { heading: 'Document control' }),
      row('call-1', 'Kick-off call (made up)', 'txt', 'document', 'Meera Iyer owns this process end to end.', { section: '1' }),
    );
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { KEY, gold, TYPED });

  await page.goto(`${processUrl}/sources`);
  await page.getByRole('button', { name: 'Read 2 sources' }).click();
  const review = page.getByTestId('change-review');
  const change = review.getByRole('listitem').filter({ hasText: 'Process owner' });
  await expect(change).toContainText(`You confirmed "${TYPED}"; the sources say "Meera Iyer, Manager - Accounts Payable".`, { timeout: 20_000 });
  await expect(change.getByRole('checkbox')).toBeChecked();
  await review.getByRole('button', { name: /^Apply \d+ changes?$/ }).click();
  await expect(review).toHaveCount(0, { timeout: 20_000 });

  const model = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model, KEY);
  expect(model.meta.owner.value).toBe(TYPED);
  expect(model.openQuestions.map((q: { question: string }) => q.question)).toContain(QUESTION);
});
