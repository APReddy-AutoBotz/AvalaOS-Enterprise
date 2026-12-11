// A Teams transcript saved as Word on the Sources stage (round 3 of 11 to 12 December 2026, second chat, block 1): it
// is read as a transcript, one passage per turn, and the line under it says so; an SOP with names and times in a table
// stays a Word document. Both files are made up, built by domain/ingest/fixtures/awkward/build.ts.
import { test, expect } from '@playwright/test';
import { INTERNAL, primaryText, signInAndCreateProcess } from './helpers.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';
import { docx, p, tbl } from '../../domain/ingest/fixtures/awkward/build.ts';

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const file = (name: string, bytes: Uint8Array) => ({ name, mimeType: WORD, buffer: Buffer.from(bytes) });

test('a Teams transcript saved as Word is read turn by turn; an SOP with names and times in a table is not', async ({ page }) => {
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
  await expect(notes.filter({ hasText: 'made-up-teams-transcript.docx' })).toContainText('Added: 6 passages');
  await expect(notes.filter({ hasText: 'made-up-approvers.docx' })).toContainText('Added: 5 passages');
  const rows = page.getByTestId('source-row');
  await expect(rows.filter({ hasText: 'made-up-teams-transcript.docx' })).toContainText(READER_WORDS.wordTranscript(3));
  await expect(rows.filter({ hasText: 'made-up-approvers.docx' })).not.toContainText('meeting transcript');
  expect(await primaryText(page)).not.toMatch(INTERNAL);
});
