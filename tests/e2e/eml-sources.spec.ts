// An email saved as a file (.eml) added on the Sources stage (overnight plan of 12 to 13 December 2026, second chat,
// block 4; kept open for the owner). The email is made up and built when the test runs. The reader is tested rule by
// rule in domain/ingest/eml.test.ts; here, what a person sees: the passages counted, the kind, the thread and the
// attachment named, and no address in what is shown; a file that is not an email says so.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { base64, eml, THREAD } from '../../domain/ingest/fixtures/eml/build.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';

const EMAIL = Buffer.from(eml({
  subject: 'Made-up: goods receipts',
  parts: [
    { type: 'text/plain; charset=utf-8', body: THREAD },
    { type: 'application/pdf', encoding: 'base64', disposition: 'attachment; filename="made-up-invoice.pdf"', body: base64('%PDF-1.4 made-up') },
  ],
}));

test('an email is added: its thread read oldest first, its attachment named and not read, no address shown; a file that is not an email says why', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([
    { name: 'made-up-goods-receipts.eml', mimeType: 'message/rfc822', buffer: EMAIL },
    { name: 'made-up-not-an-email.eml', mimeType: 'message/rfc822', buffer: Buffer.from('Made-up words, not an email.') },
  ]);
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(2, { timeout: 20_000 });
  // The subject, then the three messages' paragraphs: 1 + 1 + 1 + 2 ("Meera" stays with the latest message).
  await expect(notes.filter({ hasText: 'made-up-goods-receipts.eml' })).toContainText('Added: 5 passages.');
  await expect(notes.filter({ hasText: 'made-up-not-an-email.eml' })).toContainText(READER_WORDS.notAnEmail);
  const row = page.getByTestId('source-row').filter({ hasText: 'made up goods receipts' });
  await expect(row).toContainText('Email');
  await expect(row).toContainText(READER_WORDS.thread(3));
  await expect(row).toContainText(READER_WORDS.attachments(['made-up-invoice.pdf']));
  await expect(page.getByTestId('source-row')).toHaveCount(1);
  await expect(page.locator('body')).not.toContainText('@made-up.example');
});
