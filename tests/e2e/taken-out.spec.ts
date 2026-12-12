// What a person took out stays out (built by the second chat at the owner's request on #480's advice, 12 December 2026; whether it goes in is his to say). A step
// deleted on the Process stage is noted as taken out; a later reading that still finds it offers it unticked with
// when it was taken out; as ticked by default it stays out; ticked, it comes back and the note goes. The reading is
// the sample's hand-checked model (the browser tests' stand-in).
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8')) as ProcessModel;
const CALL = 'eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt';
const STEP = 'Scan paper invoice';
const working = (page: Page) => page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model as ProcessModel, KEY);
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

test('a step taken out on the Process stage is offered unticked by a later reading; ticked, it comes back', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, { extraction: [gold, gold] });
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });

  // Deleted on the Process stage, by its own button: noted with who and when.
  await page.goto(`${processUrl}/process`);
  await page.getByRole('tab', { name: /^Steps/ }).click();
  await page.getByRole('button', { name: `Delete step "${STEP}"`, exact: true }).click();
  await page.getByRole('button', { name: `Delete step "${STEP}"?`, exact: true }).click();
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
  const me = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).me.id as string, KEY);
  await expect.poll(async () => (await working(page)).meta.takenOut?.map(x => [x.kind, x.name, x.byId])).toEqual([['step', STEP, me]]);

  // A later reading still finds it: offered unticked, with the line.
  await page.goto(`${processUrl}/sources`);
  await page.getByLabel('Upload source files').setInputFiles([CALL]);
  await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Read 1 source' }).click();
  const review = page.getByTestId('change-review');
  const item = review.getByRole('checkbox', { name: new RegExp(`${STEP}.*You took this out`) });
  await expect(item).not.toBeChecked({ timeout: 30_000 });
  await expect(review).toContainText(`You took this out on ${today()}; the sources still name it. Tick it to bring it back.`);

  // Ticked, it comes back and its note goes.
  await item.check();
  await review.getByRole('button', { name: /^Apply \d+ changes?$/ }).click();
  await expect.poll(async () => (await working(page)).steps.filter(s => s.name === STEP).length, { timeout: 20_000 }).toBe(1);
  expect((await working(page)).meta.takenOut).toBeUndefined();
});
