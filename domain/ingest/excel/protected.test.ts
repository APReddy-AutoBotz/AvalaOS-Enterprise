// Excel sweep: protection. A sheet protected with a password ("Protect Sheet") stops changes, not reading: it is read
// as Excel shows it. A whole file protected with a password (or a sensitivity label) is encrypted: it is refused with
// #447's line, never read and never mistaken for an old Excel file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { parseFile } from '../parsers/index.ts';
import { LIMIT_WORDS } from '../limits.ts';
import { readBook } from './read.ts';

test('a protected sheet is read; a workbook protected with a password is refused in plain words', async () => {
  const { passages, lines } = await readBook(workbook([{ name: 'Locked', rows: [['Step', 'Owner'], ['Post invoice', 'AP Clerk']], protect: true }]));
  assert.deepEqual(passages, [['Locked!A1:B1', 'Step | Owner'], ['Locked!A2:B2', 'Post invoice | AP Clerk']]);
  assert.deepEqual(lines, []);
  // An encrypted Office file: the compound file's signature, and a stream named EncryptedPackage.
  const name = [...'EncryptedPackage'].flatMap(c => [c.charCodeAt(0), 0]);
  const locked = new Uint8Array(2048);
  locked.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  locked.set(name, 1024);
  const r = await parseFile({ name: 'made-up-locked.xlsx', bytes: locked, sourceId: 'sheet-1' });
  assert.deepEqual([r.status, r.status !== 'ok' && r.message], ['unsupported', LIMIT_WORDS.protectedOffice('Excel')]);
});
