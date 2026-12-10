// The Word files (overnight plan, round 2, item 6): every kind of document offered, on the invoice sample and on the
// made-up onboarding process, downloaded and opened. Each file holds the document's headings and tables as the
// Markdown download of the same document has them, the maps as pictures where the document shows maps, and the version
// it says it is: the working draft before approval, approved version 1 after it.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { openZip } from '../../domain/ingest/zip.ts';
import { signInAndCreateProcess } from './helpers.ts';
import { hrModel } from '../../eval/ask/hr/model.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

async function processWith(page: Page, model: unknown) {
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
  return processUrl;
}

async function download(page: Page, button: ReturnType<Page['locator']>) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync((await file.path())!)) };
}

/** The Word file opened: its words, its tables, its pictures, and its heading paragraphs. */
async function openWord(bytes: Uint8Array) {
  expect(Buffer.from(bytes.subarray(0, 2)).toString()).toBe('PK');
  const zip = openZip(bytes);
  const xml = (await zip.readText('word/document.xml')) ?? '';
  const paragraphs = [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(m => m[0]);
  const text = (p: string) => flat(p.replace(/<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
  return {
    words: flat(paragraphs.map(text).join(' ')),
    headings: paragraphs.filter(p => /<w:pStyle w:val="Heading\d"\/>/.test(p)).map(text),
    tables: (xml.match(/<w:tbl>/g) ?? []).length,
    pictures: zip.names.filter(n => n.startsWith('word/media/')).length,
  };
}

/** What the Markdown download of the same document holds: its headings, without their numbers, and its tables. */
function readMarkdown(bytes: Uint8Array) {
  const lines = Buffer.from(bytes).toString('utf8').split('\n');
  const headings = lines.filter(l => /^#{2,4} /.test(l)).map(l => flat(l.replace(/^#+ /, '').replace(/^\d+(\.\d+)*\.?\s+/, '')));
  const tables = lines.filter((l, i) => /^\|[\s:|-]+\|$/.test(l.trim()) && i > 0 && lines[i - 1]!.trim().startsWith('|')).length;
  return { headings, tables };
}

/** Every document the Documents stage offers for this process, each downloaded as Word and compared with its Markdown. */
async function everyDocument(page: Page, name: string, status: 'Working draft' | 'Approved') {
  const tabs = page.getByRole('tablist', { name: 'Documents' }).getByRole('tab');
  const labels = (await tabs.allInnerTexts()).map(flat);
  expect(labels.length).toBeGreaterThanOrEqual(3);
  const seen: string[] = [];
  for (let i = 0; i < labels.length; i++) {
    await tabs.nth(i).click();
    const doc = page.getByTestId('document');
    if (await page.getByTestId('doc-not-ready').count()) {
      await page.getByRole('button', { name: /^Preview the SDD/ }).click();
    }
    await expect(doc).toBeVisible();
    const word = await download(page, page.getByRole('button', { name: 'Download Word' }));
    expect(word.name.startsWith(`${name} - `), word.name).toBe(true);
    expect(word.name.endsWith('.docx'), word.name).toBe(true);
    const md = readMarkdown((await download(page, page.getByRole('button', { name: 'Markdown' }))).bytes);
    const w = await openWord(word.bytes);
    // Its headings: every heading of the Markdown is a heading of the Word file, in its words.
    const headingWords = w.headings.join(' | ');
    for (const h of md.headings.filter(x => x.length > 2)) expect(headingWords, `${word.name}: heading "${h}"`).toContain(h);
    // Its tables: at least as many as the Markdown has (the Word file adds its own control table).
    expect(w.tables, `${word.name}: tables`).toBeGreaterThanOrEqual(md.tables);
    // Its maps, as pictures, where the document shows maps.
    const maps = await doc.getByTestId('flow-figure').count();
    expect(w.pictures, `${word.name}: pictures`).toBeGreaterThanOrEqual(maps);
    // The version it says it is, and the process it is about.
    expect(w.words, `${word.name}: process`).toContain(flat(name));
    expect(w.words, `${word.name}: status`).toContain(status);
    seen.push(word.name);
  }
  return seen;
}

for (const [label, model] of [['the invoice sample', gold], ['the onboarding process', hrModel()]] as const) {
  test(`every Word file of ${label}: headings, tables, maps and the version it says it is, before and after approval`, async ({ page }) => {
    test.setTimeout(300_000);
    await processWith(page, model);
    const name = (model as { meta: { name: string } }).meta.name;
    await stage(page, 'Documents');
    const draft = await everyDocument(page, name, 'Working draft');
    expect(draft.some(n => n.endsWith('PDD.docx'))).toBe(true);
    expect(draft.some(n => n.endsWith('Evidence pack.docx'))).toBe(true);

    // Approved version 1: the documents say so, and the kept version's file is named for it.
    await page.getByTestId('approve').click();
    await expect(page.getByTestId('revision-status')).toHaveText('Approved version 1', { timeout: 30_000 });
    await stage(page, 'Documents');
    await everyDocument(page, name, 'Approved');
    await page.getByTestId('versions').getByRole('button', { name: 'Approved versions (1)' }).click();
    await page.getByTestId('version-row').first().getByTestId('version-open').click();
    await page.getByTestId('kept-version').getByRole('tab', { name: /^PDD/ }).click();
    const kept = await download(page, page.getByTestId('version-word'));
    expect(kept.name).toBe(`PDD - ${name} - version 1.docx`);
    const w = await openWord(kept.bytes);
    expect(w.words).toContain('Approved');
    expect(w.headings.length).toBeGreaterThan(3);
  });
}
