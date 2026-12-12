// A Word file that looks like a Teams transcript on the Sources stage (round 3 of 11 to 12 December 2026, second chat,
// block 1; the person's choice since 12 December 2026): it is added as a Word document with one line and a button
// under it; "Read it as one" reads it turn by turn as a new source and archives the Word reading; "Read it as a Word
// document again" goes back the same way. An SOP with names and times in a table is not offered. Both files are made
// up, built by domain/ingest/fixtures/awkward/build.ts.
import { test, expect } from '@playwright/test';
import { INTERNAL, primaryText, signInAndCreateProcess } from './helpers.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';
import { docx, p, tbl } from '../../domain/ingest/fixtures/awkward/build.ts';

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const file = (name: string, bytes: Uint8Array) => ({ name, mimeType: WORD, buffer: Buffer.from(bytes) });

test('a Word file that looks like a transcript is read as one only when the person presses, and can go back', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([
    file('made-up-teams-transcript.docx', docx({ body: p('Made-up invoice exceptions review') + p('2 December 2026, 10:00') + p('31m 12s')
      + p('Asha Rao   0:03') + p('We check the invoice against the PO first.')
      + p('Ben Kumar (Guest)   0:41') + p('And the goods receipt.')
      + p('Asha Rao   12:45') + p('The buyer has two days.') })),
    file('made-up-approvers.docx', docx({ body: p('Who approves') + tbl([['Approver', 'Cut-off'], ['Asha Rao', '10:00'], ['Ben Kumar', '12:45'], ['Chitra Nair', '1:02:15']]) })),
  ]);
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(2, { timeout: 20_000 });
  // As a Word document first: every paragraph a passage.
  await expect(notes.filter({ hasText: 'made-up-teams-transcript.docx' })).toContainText('Added: 9 passages');
  await expect(notes.filter({ hasText: 'made-up-approvers.docx' })).toContainText('Added: 5 passages');

  const rows = page.getByTestId('source-row');
  const inUse = (name: string) => rows.filter({ hasText: name }).filter({ hasNotText: 'archived' });
  await expect(inUse('made-up-approvers.docx').getByTestId('looks-like-transcript')).toHaveCount(0);
  const offer = inUse('made-up-teams-transcript.docx').getByTestId('looks-like-transcript');
  await expect(offer).toContainText(READER_WORDS.looksLikeTranscript);

  // The press: a new source read turn by turn; the Word reading archived.
  await offer.getByRole('button', { name: 'Read it as one' }).click();
  await expect(inUse('made-up-teams-transcript.docx')).toContainText(READER_WORDS.readAsTranscript(3));
  await expect(inUse('made-up-teams-transcript.docx')).toContainText('6 passages');
  await expect(rows.filter({ hasText: 'made-up-teams-transcript.docx' }).filter({ hasText: 'archived' })).toHaveCount(1);
  expect(await primaryText(page)).not.toMatch(INTERNAL);

  // The way back: the Word reading again, as a new source; the transcript reading archived.
  await inUse('made-up-teams-transcript.docx').getByTestId('read-as-document').click();
  await expect(inUse('made-up-teams-transcript.docx').getByTestId('looks-like-transcript')).toContainText(READER_WORDS.looksLikeTranscript);
  await expect(inUse('made-up-teams-transcript.docx')).toContainText('9 passages');
  await expect(rows.filter({ hasText: 'made-up-teams-transcript.docx' }).filter({ hasText: 'archived' })).toHaveCount(2);
  await page.reload();
  await expect(page.getByTestId('source-row').filter({ hasText: 'made-up-teams-transcript.docx' })).toHaveCount(3);
});

test('one press at a time: a double click on either button reads the file once', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.getByLabel('Upload source files').setInputFiles([
    file('made-up-double.docx', docx({ body: p('Asha Rao   0:03') + p('We check the PO.') + p('Ben Kumar   0:10') + p('And the receipt.') + p('Asha Rao   0:20') + p('Then we post it.') })),
  ]);
  await expect(page.getByTestId('upload-note')).toHaveCount(1, { timeout: 20_000 });
  const rows = page.getByTestId('source-row');
  const inUse = rows.filter({ hasText: 'made-up-double.docx' }).filter({ hasNotText: 'archived' });
  // Both clicks land before the page redraws; the second does nothing.
  await inUse.getByRole('button', { name: 'Read it as one' }).dblclick();
  await expect(inUse).toContainText(READER_WORDS.readAsTranscript(3));
  await expect(rows.filter({ hasText: 'made-up-double.docx' })).toHaveCount(2);
  await inUse.getByTestId('read-as-document').dblclick();
  await expect(inUse.getByTestId('looks-like-transcript')).toContainText(READER_WORDS.looksLikeTranscript);
  await expect(rows.filter({ hasText: 'made-up-double.docx' })).toHaveCount(3);
  await page.reload();
  await expect(page.getByTestId('source-row').filter({ hasText: 'made-up-double.docx' })).toHaveCount(3, { timeout: 10_000 });
});
