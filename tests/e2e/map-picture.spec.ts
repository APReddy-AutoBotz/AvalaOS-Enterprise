// A map as a picture (the overnight plan of 13 December 2026, third chat, block 3; kept open for the owner): "Download
// PNG" and "Download SVG" on Flows, beside BPMN and draw.io. For each map (As-Is, To-Be) and each shape (swimlanes, a
// simple flow): the SVG holds the very picture drawn on the page, every element and word of it, under a band with the
// map's title; the PNG is that picture drawn at a size that prints sharp on a slide. Everything here is made up.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { pngScale, TITLE_BAND } from '../../domain/flowchart/picture.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

/** Every element under a picture, as tag, attributes and own words, for comparing two pictures element by element. */
const elementsOnPage = (page: Page) => page.evaluate(() => {
  const list = (root: Element) => [...root.querySelectorAll('*')].map(n => `${n.tagName.toLowerCase()}|${[...n.attributes].map(a => `${a.name}=${a.value}`).sort().join(',')}|${n.children.length ? '' : n.textContent}`);
  return list(document.querySelector('[data-testid="flow-map"] svg')!);
});
const elementsInFile = (page: Page, text: string) => page.evaluate(text => {
  const list = (root: Element) => [...root.querySelectorAll('*')].map(n => `${n.tagName.toLowerCase()}|${[...n.attributes].map(a => `${a.name}=${a.value}`).sort().join(',')}|${n.children.length ? '' : n.textContent}`);
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const inner = [...doc.documentElement.children].find(c => c.tagName === 'svg')!;
  return { inner: list(inner), title: doc.documentElement.querySelector('title')?.textContent ?? '', band: doc.documentElement.querySelector(':scope > text')?.textContent ?? '', y: inner.getAttribute('y') };
}, text);

/** A PNG's width and height, from its header. */
function pngSize(bytes: Buffer) {
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('Flows: "Download SVG" and "Download PNG" give each map, in each shape, as drawn, under its title, at slide size', async ({ page }) => {
  test.setTimeout(180_000);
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
  await page.goto(`${processUrl}/flows`);
  const map = page.getByTestId('flow-map');
  await expect(map).toBeVisible();

  for (const [tab, name] of [['As-Is map', 'As-Is map'], ['To-Be map', 'To-Be map']] as const) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    for (const [button, shape] of [['Swimlanes', 'swimlanes'], ['Simple flow', 'simple']] as const) {
      await page.getByTestId('map-shape').getByRole('button', { name: button }).click();
      await expect(map).toHaveAttribute('data-shape', shape);

      const [svgFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()]);
      expect(svgFile.suggestedFilename()).toBe(`${gold.meta.name} - ${name}.svg`);
      const text = fs.readFileSync((await svgFile.path())!, 'utf8');
      const file = await elementsInFile(page, text);
      // The very picture on the page, element by element, below the title band.
      expect(file.inner).toEqual(await elementsOnPage(page));
      expect(file.y).toBe(String(TITLE_BAND));
      expect(file.title).toBe(`${name} of ${gold.meta.name}`);
      expect(file.band).toContain(name);

      const [pngFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PNG' }).click()]);
      expect(pngFile.suggestedFilename()).toBe(`${gold.meta.name} - ${name}.png`);
      const bytes = fs.readFileSync((await pngFile.path())!);
      const size = pngSize(bytes);
      const w = Number(/width="(\d+)"/.exec(text)![1]), h = Number(/height="(\d+)"/.exec(text)![1]);
      const k = pngScale(w, h);
      expect(size).toEqual({ width: Math.round(w * k), height: Math.round(h * k) });
      // A slide's width on its longer side, and a drawing in it, not an empty canvas.
      expect(Math.max(size.width, size.height)).toBeGreaterThanOrEqual(2400);
      expect(bytes.length).toBeGreaterThan(40_000);
    }
  }
  // While editing the flow, the pictures are not offered: the canvas is not a map yet.
  await page.getByRole('tab', { name: 'Edit the As-Is flow' }).click();
  await expect(page.getByRole('button', { name: 'Download PNG' })).toHaveCount(0);
});
