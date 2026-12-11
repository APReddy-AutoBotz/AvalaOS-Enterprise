// A Visio flowchart read as a source (overnight plan, round 2 of 10 to 11 December 2026, block 3): uploaded on the
// Sources stage, read in the browser into the same passages a draw.io file gives; what the reader leaves out is named
// under the source in plain words; a file that is not a flowchart, and a damaged one, say why and are not kept.
// The files are made up, built by domain/flowchart/fixtures/visio/build.ts.
import { test, expect } from '@playwright/test';
import { INTERNAL, primaryText, signInAndCreateProcess } from './helpers.ts';
import { VISIO_WORDS } from '../../domain/flowchart/visio.ts';

const visio = (name: string) => `domain/flowchart/fixtures/visio/${name}`;

test('Visio files on the Sources stage: flowcharts read with their lanes, what is left out named, the rest refused in plain words', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([
    visio('cross-functional.vsdx'), visio('decision.vsdx'), visio('not-a-flowchart.vsdx'), visio('damaged.vsdx'),
  ]);
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(4, { timeout: 20_000 });
  // Title, three lanes and five shapes; six shapes.
  await expect(notes.filter({ hasText: 'cross-functional.vsdx' })).toContainText('Added: 9 passages');
  await expect(notes.filter({ hasText: 'decision.vsdx' })).toContainText('Added: 6 passages');
  await expect(notes.filter({ hasText: 'not-a-flowchart.vsdx' })).toContainText(VISIO_WORDS.notFlowchart);
  await expect(notes.filter({ hasText: 'damaged.vsdx' })).toContainText(VISIO_WORDS.damaged);

  const rows = page.getByTestId('source-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'cross functional' })).toContainText('Flowchart (Visio)');
  const decision = rows.filter({ hasText: 'decision.vsdx' });
  await expect(decision).toContainText('Flowchart (Visio)');
  await expect(decision).toContainText('The file has 2 pages; only the first was read.');
  await expect(decision).toContainText('Left out: "Visitor register", a Visio "Database" shape, which is not a flowchart step.');
  await expect(decision).toContainText('Left out: the connector "Later", which is not attached to a shape at both ends.');
  await expect(page.getByRole('button', { name: 'Read 2 sources' })).toBeVisible();
  expect(await primaryText(page)).not.toMatch(INTERNAL);
  await page.reload();
  await expect(page.getByTestId('source-row')).toHaveCount(2);
});
