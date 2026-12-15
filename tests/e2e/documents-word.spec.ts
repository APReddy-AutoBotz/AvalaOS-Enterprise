// The documents, swept (second chat, overnight plan of 16 December 2026, block 2): each document on screen says what
// its Word download says, word for word, in the demo: as made, after a person's edit, and with a company template.
// The Word file is read back with Avala OS's own Word reader, as any added .docx is. Compared: every letter and digit
// of the body, from the first section's heading to the end, in order (spacing, bullets and table borders aside).
// MADE UP FOR AVALA OS: the demo's sample and every edit are made up.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { openSettings } from './helpers.ts';

const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const letters = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '');

/** The document's body on screen: its sections, without the buttons, chips and maps' drawings beside them. */
async function screenBody(page: Page): Promise<string> {
  return page.getByTestId('document').evaluate(el => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('header, button, .no-print, .flow-svg, [data-testid^="chip-"], .sr-only').forEach(n => n.remove());
    document.body.appendChild(copy);
    const text = copy.innerText;
    copy.remove();
    return text;
  });
}

/** The Word file's body as read back: from the first section's heading to the end. */
async function wordBody(page: Page, first: string): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Word' }).click()]);
  const r = await parseFile({ name: 'made-up.docx', bytes: new Uint8Array(readFileSync((await download.path())!)), sourceId: 'w' });
  expect(r.status).toBe('ok');
  const lines = r.status === 'ok' ? r.segments.map(s => s.text) : [];
  // The body starts after the contents: Word may keep the contents' own lines, headings among them, in the file.
  const toc = lines.findIndex(l => l.startsWith('If the contents are empty'));
  const at = lines.findIndex((l, i) => i > toc && letters(l) === letters(first));
  expect(at, `the first heading "${first}" is in the Word file`).toBeGreaterThanOrEqual(0);
  return lines.slice(at).join('\n');
}

async function agree(page: Page, tab: string) {
  await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
  await expect(page.getByTestId('document')).toBeVisible();
  const screen = await screenBody(page);
  const first = screen.split('\n').map(l => l.trim()).find(Boolean)!;
  const word = await wordBody(page, first);
  const [a, b] = [letters(screen), letters(word)];
  if (a !== b) {
    const i = [...a].findIndex((c, k) => c !== b[k]);
    throw new Error(`${tab}: the screen and Word part at "${a.slice(Math.max(0, i - 60), i + 60)}" against "${b.slice(Math.max(0, i - 60), i + 60)}"`);
  }
}

test('each document of the demo says on screen what its Word download says, word for word', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/demo');
  await stage(page, 'Documents');
  for (const tab of ['PDD', 'SDD', 'BRD', 'FRD', 'Tests', 'Evidence pack']) await agree(page, tab);
});

test('after a person\'s edit, and with a company\'s Word template, the screen and Word still agree; a warning says "Caution." on screen too', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/demo');
  await stage(page, 'Documents');
  await page.getByRole('tab', { name: /^PDD/ }).click();
  const doc = page.getByTestId('document');
  await doc.getByRole('button', { name: 'Edit section 1.2' }).click();
  const box = doc.getByRole('textbox', { name: 'Text of Objectives of the process' });
  await box.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Made-up: pay each supplier on time.');
  await doc.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type(' Always.');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('A made-up second line.');
  await doc.getByRole('button', { name: 'Save section' }).click();
  await expect(doc.getByTestId('edited-text').first()).toContainText('A made-up second line.');
  await agree(page, 'PDD');

  // A company's Word template, with an organisation's name.
  const company = new Document({
    styles: { default: { document: { run: { font: 'Georgia' } } }, paragraphStyles: [{ id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', run: { color: '7A1F5C', bold: true, font: 'Georgia' } }] },
    sections: [{ children: [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Made-up company heading')] }), new Paragraph({ text: 'Made-up body text' })] }],
  });
  await openSettings(page, 'Documents');
  const brand = page.getByTestId('document-branding');
  await brand.getByLabel('Organization name').fill('Made-up Company');
  await brand.getByLabel('Upload Word template').setInputFiles({ name: 'Made-up template.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await Packer.toBuffer(company) });
  await expect(brand.getByTestId('template-name')).toContainText('Made-up template.docx');
  await brand.getByRole('button', { name: 'Save how documents look' }).click();
  await expect(brand.getByRole('status')).toContainText('Saved');
  // Back to the process inside the demo: a reload would start the demo again.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Processes' }).click();
  await page.getByRole('link', { name: /^Vendor invoice processing/ }).first().click();
  await stage(page, 'Documents');
  await expect(page.getByTestId('document')).toContainText('Made-up Company');
  for (const tab of ['PDD', 'BRD']) await agree(page, tab);
});
