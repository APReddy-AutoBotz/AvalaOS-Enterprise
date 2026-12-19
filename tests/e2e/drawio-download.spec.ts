// The maps as a draw.io file (overnight plan of 10 December 2026, block 3): "Download draw.io" beside "Download BPMN"
// on Flows. The file is read back with the reader the Sources stage uses: the As-Is page and the To-Be page each give
// the model's steps, lanes, decision points and paths. Nothing else on the screen changes.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { parseDrawio } from '../../domain/flowchart/drawio.ts';
import { drawioPages } from '../../domain/flowchart/drawioOut.ts';
import { modelToGraph } from '../../domain/flowchart/bpmn.ts';
import { graphSignature } from '../../domain/flowchart/graph.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));

test('Flows: "Download draw.io" gives the As-Is and To-Be maps as two pages that read back as the model', async ({ page }) => {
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
  await expect(page.getByTestId('flow-map')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download BPMN' })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download draw.io' }).click()]);
  expect(file.suggestedFilename()).toBe(`${gold.meta.name} - As-Is and To-Be.drawio`);
  const xml = fs.readFileSync((await file.path())!, 'utf8');
  const pages = drawioPages(xml);
  expect(pages.map(p => p.name)).toEqual(['As-Is map', 'To-Be map']);
  const want = graphSignature(modelToGraph(gold));
  for (const p of pages) expect(graphSignature(await parseDrawio(p.file))).toEqual(want);
  // The To-Be page names how each step will be done.
  expect([...pages[1]!.file.matchAll(/approach="/g)].length).toBe(gold.steps.length);
});
