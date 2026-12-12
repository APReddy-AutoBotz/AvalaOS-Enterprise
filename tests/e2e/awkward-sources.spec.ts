// Awkward files on the Sources stage (overnight plan, round 2 of 11 to 12 December 2026, second chat, block 1): a Word
// file with tracked changes, a comment, a header and a picture; a meeting where two people speak at once; a form in
// PDF; a PDF behind a password; and a Word file that is only a picture. What each reader leaves out is named under
// the source in the reader's own words; the two that cannot be read say why and are not kept. The files are made up,
// built by domain/ingest/fixtures/awkward/build.ts.
import { test, expect } from '@playwright/test';
import { INTERNAL, primaryText, signInAndCreateProcess } from './helpers.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';
import { commented, del, docx, ins, p, pdf, picture, r } from '../../domain/ingest/fixtures/awkward/build.ts';

const file = (name: string, bytes: Uint8Array | string, mimeType: string) =>
  ({ name, mimeType, buffer: Buffer.from(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes) });
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

test('awkward files on the Sources stage: what is read, what is left out named, and the files that cannot be read say why', async ({ page }) => {
  await signInAndCreateProcess(page);
  await expect(page.getByText('flowcharts (draw.io, BPMN, Visio, or an image)')).toBeVisible();
  await page.getByLabel('Upload source files').setInputFiles([
    file('made-up-sop.docx', docx({
      body: p('Made-up invoice procedure', { style: 'Heading1' }) + p(r('Check the ') + del('old ') + ins('new ') + r('vendor.')) + p(commented(1, 'Approve within two days.')) + p(picture(1)),
      comments: [{ id: 1, text: 'Made up: is two days right?' }],
      headers: ['Made-up SOP, version 3'],
    }), WORD),
    file('made-up-call.vtt', 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Asha Rao>We check the invoice first.</v>\n\n00:00:05.000 --> 00:00:07.000\n<v Asha Rao>Right.</v><v Ben Kumar>Then the PO.</v>\n\n00:00:08.000 --> 00:00:09.000\nAnd the goods receipt.\n', 'text/vtt'),
    file('made-up-form.pdf', pdf({ pages: [{ lines: [{ x: 72, y: 780, text: 'Made-up vendor change request, filled in by the requester.' }], fields: [
      { name: 'vendor', label: 'Vendor name', kind: 'text', value: 'Made Up Traders', rect: [72, 700, 300, 720] },
      { name: 'approver', kind: 'text', rect: [72, 640, 300, 660] },
    ] }] }), 'application/pdf'),
    file('made-up-locked.pdf', pdf({ password: true, pages: [{ lines: [{ x: 72, y: 780, text: 'Made-up text behind a password.' }] }] }), 'application/pdf'),
    file('made-up-scan.docx', docx({ body: p(picture(1)) }), WORD),
  ]);
  const notes = page.getByTestId('upload-note');
  await expect(notes).toHaveCount(5, { timeout: 20_000 });
  await expect(notes.filter({ hasText: 'made-up-sop.docx' })).toContainText('Added: 3 passages');
  await expect(notes.filter({ hasText: 'made-up-call.vtt' })).toContainText('Added: 4 passages');
  await expect(notes.filter({ hasText: 'made-up-form.pdf' })).toContainText('Added: 2 passages');
  await expect(notes.filter({ hasText: 'made-up-locked.pdf' })).toContainText(READER_WORDS.password);
  await expect(notes.filter({ hasText: 'made-up-scan.docx' })).toContainText(READER_WORDS.onlyPictures);

  const rows = page.getByTestId('source-row');
  await expect(rows).toHaveCount(3);
  const sop = rows.filter({ hasText: 'made-up-sop.docx' });
  for (const line of [READER_WORDS.trackedChanges, READER_WORDS.comments(1), READER_WORDS.headersFooters, READER_WORDS.pictures(1)]) await expect(sop).toContainText(line);
  const call = rows.filter({ hasText: 'made-up-call.vtt' });
  await expect(call).toContainText(READER_WORDS.noSpeaker(1, 4));
  await expect(call).toContainText(READER_WORDS.together(1));
  await expect(rows.filter({ hasText: 'made-up-form.pdf' })).toContainText(READER_WORDS.formFields(1, 1));
  expect(await primaryText(page)).not.toMatch(INTERNAL);
  await page.reload();
  await expect(page.getByTestId('source-row')).toHaveCount(3);
  await expect(page.getByTestId('source-row').filter({ hasText: 'made-up-sop.docx' })).toContainText(READER_WORDS.comments(1));
});
