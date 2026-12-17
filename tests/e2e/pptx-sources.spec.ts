// A PowerPoint presentation added on the Sources stage (overnight plan of 12 to 13 December 2026, second chat, block 1;
// kept open for the owner). The file is made up and built when the test runs. The reader is tested rule by rule in
// domain/ingest/pptx.test.ts; here, what a person sees: the passages counted, the kind, and the hidden slide named.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { pptx } from '../../domain/ingest/fixtures/pptx/build.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';
import { LIMIT_WORDS } from '../../domain/ingest/limits.ts';

const DECK = Buffer.from(pptx([
  { title: 'Made-up refunds: how it works today', body: ['A customer asks for a refund by email.'], notes: ['Most refunds are under 50 euros.'] },
  { title: 'Who does what', table: [['Step', 'Who'], ['Pay the refund', 'Finance clerk']] },
  { title: 'Draft ideas', body: ['Made-up: not for the customer.'], hidden: true },
]));
const PRESENTATION = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

test('a PowerPoint presentation is added: its passages counted, its kind, the hidden slide named; a broken one says why', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([
    { name: 'made-up-refunds.pptx', mimeType: PRESENTATION, buffer: DECK },
    { name: 'made-up-broken.pptx', mimeType: PRESENTATION, buffer: Buffer.from('Made-up words, not a presentation.') },
  ]);
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(2, { timeout: 20_000 });
  // Title, text and notes of slide 1; title and two rows of slide 2; nothing of the hidden slide 3.
  await expect(notes.filter({ hasText: 'made-up-refunds.pptx' })).toContainText('Added: 6 passages.');
  await expect(notes.filter({ hasText: 'made-up-broken.pptx' })).toContainText(LIMIT_WORDS.damaged('a PowerPoint presentation'));
  const row = page.getByTestId('source-row').filter({ hasText: 'made up refunds' });
  await expect(row).toContainText('PowerPoint presentation');
  await expect(row).toContainText(READER_WORDS.hiddenSlides([3]));
  await expect(page.getByTestId('source-row')).toHaveCount(1);
});
