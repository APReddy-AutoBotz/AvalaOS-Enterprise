// The Word download of every document on a process whose source is a flowchart file (overnight plan, round 2 of 10 to
// 11 December 2026, block 4): one test per kind of flow source, draw.io and Visio. The file is uploaded on the Sources
// stage and read with the browser tests' stand-in, which is sent the file's own passages and gives back the invoice
// sample's recorded reading (the reading itself is the AI's, on the server, and is not tried here). Then every document
// Documents offers is downloaded as Word and opened: the PDD holds its map as a picture, and its "Sources" table names
// the file by the key and title the Sources stage shows; any document whose Markdown names the file names it in Word too.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { openZip } from '../../domain/ingest/zip.ts';
import { signInAndCreateProcess } from './helpers.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const withStandIns = (page: Page, replies: unknown) => page.addInitScript(r => { (window as unknown as { __avalaStandIns: unknown }).__avalaStandIns = r; }, replies);
type Log = { task: string; answered: boolean; sources?: { key: string; passages: { text: string }[] }[] }[];

async function download(page: Page, button: ReturnType<Page['locator']>) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync((await file.path())!)) };
}

async function wordText(bytes: Uint8Array) {
  const zip = openZip(bytes);
  const xml = (await zip.readText('word/document.xml')) ?? '';
  const text = flat(xml.replace(/<w:tab\/>/g, ' ').replace(/<\/w:p>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
  // The rows of the Sources table (headed Key, Title), cell by cell.
  const rowsOf = (t: string) => [...t.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(r => [...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(c => flat(c[0].replace(/<[^>]+>/g, ' '))));
  const tables = [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(m => rowsOf(m[0]));
  const rows = tables.find(t => JSON.stringify(t[0]) === JSON.stringify(['Key', 'Title'])) ?? [];
  return { text, rows, pictures: zip.names.filter(n => n.startsWith('word/media/')).length };
}

const CASES = [
  { kind: 'draw.io', file: 'eval/corpus/ap-invoice/sources/05-AP-Invoice-AsIs.drawio', label: 'Flowchart (draw.io)', passage: 'Scan paper invoice to mailbox' },
  { kind: 'Visio', file: 'domain/flowchart/fixtures/visio/cross-functional.vsdx', label: 'Flowchart (Visio)', passage: 'Check the visitor in' },
] as const;

for (const c of CASES) {
  test(`a ${c.kind} file as the only source: read, then every document downloaded as Word, the PDD with its map and the file in its Sources`, async ({ page }) => {
    test.setTimeout(300_000);
    await withStandIns(page, { extraction: [gold] });
    await signInAndCreateProcess(page);
    await page.getByLabel('Upload source files').setInputFiles([c.file]);
    await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
    const row = page.getByTestId('source-row');
    await expect(row).toContainText(c.label);
    const title = flat((await row.locator('p').first().innerText()));

    // Read with the stand-in: it is sent the file's own passages, as the server would be.
    await page.getByRole('button', { name: 'Read 1 source' }).click();
    await page.getByRole('button', { name: 'Start the process from this' }).click({ timeout: 30_000 });
    const log = await page.evaluate(() => (window as unknown as { __avalaStandInLog: Log }).__avalaStandInLog);
    const read = log.find(x => x.task === 'extraction' && x.answered)!;
    expect(read.sources!.map(s => s.key)).toEqual(['flow-1']);
    expect(read.sources![0]!.passages.some(p => p.text.includes(c.passage))).toBe(true);
    await expect.poll(() => page.evaluate(KEY => !!JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working')?.model?.steps?.length, KEY)).toBe(true);

    // Every document Documents offers, as Word.
    await stage(page, 'Documents');
    const tabs = page.getByRole('tablist', { name: 'Documents' }).getByRole('tab');
    await expect(tabs.first()).toBeVisible();
    const labels = (await tabs.allInnerTexts()).map(flat);
    let pdd = false;
    for (let i = 0; i < labels.length; i++) {
      await tabs.nth(i).click();
      if (await page.getByTestId('doc-not-ready').count()) await page.getByRole('button', { name: /^Preview the SDD/ }).click();
      const doc = page.getByTestId('document');
      await expect(doc).toBeVisible();
      const word = await download(page, page.getByRole('button', { name: 'Download Word' }));
      expect(word.name.endsWith('.docx'), word.name).toBe(true);
      const w = await wordText(word.bytes);
      const md = Buffer.from((await download(page, page.getByRole('button', { name: 'Markdown' }))).bytes).toString('utf8');
      if (md.includes('flow-1')) expect(w.text, `${word.name} names the file as its Markdown does`).toContain('flow-1');
      if (!/^PDD/.test(labels[i]!)) continue;
      pdd = true;
      // Its map, as a picture, as the document on screen shows it.
      expect(await doc.getByTestId('flow-figure').count()).toBeGreaterThan(0);
      expect(w.pictures, `${word.name}: the map`).toBeGreaterThanOrEqual(await doc.getByTestId('flow-figure').count());
      // Its Sources table: the file by the key and title the Sources stage shows.
      expect(w.rows.slice(1), `${word.name}: Sources`).toEqual([['flow-1', title]]);
    }
    expect(pdd, 'the PDD is offered').toBe(true);
  });
}
