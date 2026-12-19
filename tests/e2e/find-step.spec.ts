// Finding a step on the map (third chat, block 1 of the review of 12 December 2026's second pass; #430's finding: the
// big process's simple flow is 17,932 pixels tall). On the big made-up process (domain/docs/bigModel.ts): a step found
// by part of its name, by its number, and not at all; the map brought to it and the step outlined where the map draws
// it, fitted to the width, at full size and on swimlanes. Made-up content only.
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { bigModel } from '../../domain/docs/bigModel.ts';
import { flowPicture } from '../../domain/flowchart/svg.ts';
import { FIND_WORDS as W } from '../../domain/flowchart/find.ts';

const KEY = 'avala.journey.memory.v1';
const model = bigModel();
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();

async function bigProcess(page: Page) {
  await signInAndCreateProcess(page);
  const processUrl = page.url().replace(/\/sources$/, '');
  await page.goto(`${processUrl}/process`);
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ model, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = model;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { model, KEY });
  await page.reload();
}

/** The outline lies over the step's box as the map draws it, at the scale the map is shown. */
async function outlinesStep(page: Page, shape: 'simple' | 'swimlanes', id: string) {
  const place = flowPicture(model, { shape }).places.find(p => p.id === id)!;
  const pic = flowPicture(model, { shape });
  const svg = await page.getByTestId('flow-map').locator('svg').boundingBox();
  const ring = await page.getByTestId('found-step').boundingBox();
  const scale = svg!.width / pic.width;
  // The outline is the box with 6 units round it; within a pixel or two of rounding.
  expect(Math.abs(ring!.x - (svg!.x + (place.x - 6) * scale))).toBeLessThan(2);
  expect(Math.abs(ring!.y - (svg!.y + (place.y - 6) * scale))).toBeLessThan(2);
  expect(Math.abs(ring!.width - (place.w + 12) * scale)).toBeLessThan(2);
}

test('find a step on a long map: by name, by number and not at all; the map brought to it and the step outlined', async ({ page }) => {
  test.setTimeout(150_000);
  await bigProcess(page);
  await stage(page, 'Flows');
  const map = page.getByTestId('flow-map');
  await expect(map).toHaveAttribute('data-shape', 'simple');
  await expect(map.locator('svg rect[rx="9"]')).toHaveCount(model.steps.length);
  const find = page.getByTestId('find-step');
  await expect(find.getByLabel(W.label)).toBeVisible();

  // By part of its name: the steps found, in the map's order, the rest counted.
  const target = model.steps.find(s => / for step 140$/.test(s.name))!;
  await find.getByLabel(W.label).fill('for step 140');
  const results = find.getByTestId('find-results');
  await expect(results.getByRole('button')).toHaveCount(1);
  await results.getByRole('button', { name: new RegExp(target.name) }).click();
  await expect(page.getByTestId('find-shown')).toContainText(target.name);
  await expect(page.getByTestId('found-step')).toBeInViewport();
  await outlinesStep(page, 'simple', target.id);

  // By its number on the map, with Enter.
  const place = flowPicture(model, { shape: 'simple' }).places.find(p => p.no === 75)!;
  const seventyFifth = model.steps.find(s => s.id === place.id)!;
  await find.getByLabel(W.label).fill('75');
  await find.getByLabel(W.label).press('Enter');
  await expect(page.getByTestId('find-shown')).toHaveText(W.shown(75, seventyFifth.name));
  await expect(page.getByTestId('found-step')).toBeInViewport();
  await outlinesStep(page, 'simple', seventyFifth.id);
  // And as the line under the map writes it: "Step 75:" finds that step alone. Typing brings the box back into view,
  // so the step is picked again with Enter, which brings the map back to it.
  await find.getByLabel(W.label).fill('Step 75:');
  await expect(results.getByRole('button')).toHaveCount(1);
  await expect(results.getByRole('button')).toContainText(seventyFifth.name);
  await find.getByLabel(W.label).press('Enter');
  await expect(page.getByTestId('found-step')).toBeInViewport();
  await outlinesStep(page, 'simple', seventyFifth.id);

  // Many found: eight listed, the rest counted.
  await find.getByLabel(W.label).fill('step');
  await expect(results.getByRole('button')).toHaveCount(8);
  await expect(results).toContainText(W.more(model.steps.length - 8));

  // Nothing found.
  await find.getByLabel(W.label).fill('made-up unicorn');
  await expect(page.getByTestId('find-none')).toHaveText(W.none('made-up unicorn'));

  // At full size the map scrolls in its own box, and is brought to the step there.
  await page.getByRole('button', { name: 'Full size' }).click();
  await find.getByLabel(W.label).fill('for step 140');
  await results.getByRole('button').first().click();
  await expect(page.getByTestId('found-step')).toBeInViewport();
  await outlinesStep(page, 'simple', target.id);
  await page.getByRole('button', { name: 'Fit to width' }).click();

  // On swimlanes the step is outlined where that map draws it.
  await page.getByTestId('map-shape').getByRole('button', { name: 'Swimlanes' }).click();
  await expect(map).toHaveAttribute('data-shape', 'swimlanes');
  // The shape is saved for everyone; once that is done, picking the same step again brings it into view on this map.
  await expect(page.getByTestId('map-shape').getByRole('button', { name: 'Swimlanes' })).toBeEnabled();
  await results.getByRole('button').first().click();
  await expect(page.getByTestId('found-step')).toBeInViewport();
  await outlinesStep(page, 'swimlanes', target.id);

  // Clear: no outline, no list.
  await find.getByRole('button', { name: W.clear }).click();
  await expect(page.getByTestId('found-step')).toHaveCount(0);
  await expect(results).toHaveCount(0);
});
