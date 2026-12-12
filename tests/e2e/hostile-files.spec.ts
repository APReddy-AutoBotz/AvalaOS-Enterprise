// Hostile files on the Sources stage (plan of 12 to 13 December 2026, second chat, block 1): a Word file cut short,
// random bytes named as a PDF, a draw.io page nested two thousand deep, a BPMN file whose tags never close, a Word file
// whose parts unpack to far more than it weighs and a transcript of six thousand cues. Each says why in plain words and
// is not kept; a good file added with them is read, and the page answers throughout. The files are made up, built by
// domain/ingest/fixtures/hostile/build.ts; every hostile file is read outside the browser in domain/ingest/hostile.test.ts.
import { test, expect } from '@playwright/test';
import { INTERNAL, primaryText, signInAndCreateProcess } from './helpers.ts';
import { LIMIT_WORDS } from '../../domain/ingest/limits.ts';
import { air, cutShort, docx, nestedXml, p, randomBytes, wordParts, zip } from '../../domain/ingest/fixtures/hostile/build.ts';

const file = (name: string, bytes: Uint8Array | string, mimeType: string) =>
  ({ name, mimeType, buffer: Buffer.from(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes) });
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

test('hostile files on the Sources stage: each says why in plain words, none is kept, a good file beside them is read', async ({ page }) => {
  await signInAndCreateProcess(page);
  const cues = Array.from({ length: 6000 }, (_, i) => `00:00:01.000 --> 00:00:02.000\nAsha Rao: Made-up words ${i}.\n`).join('\n');
  await page.getByLabel('Upload source files').setInputFiles([
    file('made-up-cut.docx', cutShort(docx({ body: p('Made-up text.').repeat(400) })), WORD),
    file('made-up-noise.pdf', randomBytes(50_000), 'application/pdf'),
    file('made-up-deep.drawio', `<mxfile><diagram><mxGraphModel><root>${nestedXml('object', 2000, '<mxCell id="2" vertex="1" value="Made-up step"/>')}</root></mxGraphModel></diagram></mxfile>`, 'application/xml'),
    file('made-up-open.bpmn', `<definitions>${'<process id="p">'.repeat(20_000)}`, 'application/xml'),
    file('made-up-bomb.docx', zip(wordParts('<w:p><w:r><w:t>Made-up text.</w:t></w:r></w:p>', Array.from({ length: 3 }, (_, i) => ({ name: `word/header${i + 1}.xml`, data: `<w:hdr>${air(60)}</w:hdr>` })))), WORD),
    file('made-up-long-call.vtt', `WEBVTT\n\n${cues}`, 'text/vtt'),
    file('made-up-good.txt', 'Made-up step one: check the request.\n\nMade-up step two: approve it.', 'text/plain'),
  ]);
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(7, { timeout: 30_000 });
  await expect(notes.filter({ hasText: 'made-up-cut.docx' })).toContainText(LIMIT_WORDS.damaged('a Word document'));
  await expect(notes.filter({ hasText: 'made-up-noise.pdf' })).toContainText(LIMIT_WORDS.damaged('a PDF'));
  await expect(notes.filter({ hasText: 'made-up-deep.drawio' })).toContainText(LIMIT_WORDS.tooDeep);
  await expect(notes.filter({ hasText: 'made-up-open.bpmn' })).toContainText(LIMIT_WORDS.tooDeep);
  await expect(notes.filter({ hasText: 'made-up-bomb.docx' })).toContainText(LIMIT_WORDS.unpacksTooLarge);
  await expect(notes.filter({ hasText: 'made-up-long-call.vtt' })).toContainText(LIMIT_WORDS.tooManyPassages(6000));
  await expect(notes.filter({ hasText: 'made-up-good.txt' })).toContainText('Added: 2 passages');
  const rows = page.getByTestId('source-row');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('made-up-good.txt');
  expect(await primaryText(page)).not.toMatch(INTERNAL);
  expect(await primaryText(page)).not.toMatch(/ZIP|Invalid PDF|archive/);
});
