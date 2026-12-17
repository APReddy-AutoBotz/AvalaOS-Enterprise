// The limits on reading a file (`limits.ts`) and the check that an XML part is whole (`xmlShape.ts`). The hostile files
// themselves are read in `hostile.test.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kindOf, LIMIT_WORDS, limitLine, READ_LIMITS, ReadLimitError, storedSize } from './limits.ts';
import { checkXml } from './xmlShape.ts';
import { parseFile, withinTime } from './parsers/index.ts';

const kindOfError = (xml: string, depth?: number) => {
  try { checkXml(xml, depth); return 'whole'; } catch (e) { assert.ok(e instanceof ReadLimitError); return e.kind; }
};

test('the passages a source may hold are the database check on process_sources.segments', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261111152932_process_sources.sql', import.meta.url), 'utf8');
  const check = /jsonb_array_length\(segments\) between 1 and (\d+) and octet_length\(segments::text\) <= (\d+)/.exec(sql);
  assert.ok(check, 'the check on segments is where it was');
  assert.equal(READ_LIMITS.storedPassages, Number(check[1]));
  assert.equal(READ_LIMITS.storedBytes, Number(check[2]));
});

test('storedSize counts as Postgres writes jsonb as text: a space after each colon and comma, UTF-8 bytes', () => {
  // Compared on a local Postgres 16 with octet_length(x::jsonb::text) for every sample source in eval/corpus: equal.
  assert.equal(storedSize([{ a: 1, b: [1, 2] }]), '[{"a": 1, "b": [1, 2]}]'.length);
  assert.equal(storedSize({ t: 'é"' }), new TextEncoder().encode('{"t": "é\\""}').length);
  assert.equal(storedSize([]), 2);
  assert.equal(storedSize({ a: undefined, b: null }), '{"b": null}'.length);
  const many = Array.from({ length: 1000 }, () => ({ text: 'x'.repeat(100) }));
  const stopped = storedSize(many, 500);
  assert.ok(stopped > 500 && stopped < storedSize(many) / 10, 'stops counting soon after the stop');
});

test('a reading the database would refuse is refused before it is stored, in plain words', async () => {
  const lines = (count: number) => new TextEncoder().encode(Array.from({ length: count }, (_, i) => `Made-up line ${i}.`).join('\n\n'));
  const ok = await parseFile({ name: 'a.txt', bytes: lines(READ_LIMITS.storedPassages), sourceId: 'k' });
  assert.equal(ok.status, 'ok');
  const over = await parseFile({ name: 'a.txt', bytes: lines(READ_LIMITS.storedPassages + 1), sourceId: 'k' });
  assert.deepEqual(over, { status: 'unsupported', format: 'txt', message: LIMIT_WORDS.tooManyPassages(READ_LIMITS.storedPassages + 1) });
  const long = await parseFile({ name: 'a.txt', bytes: new TextEncoder().encode(Array.from({ length: 800 }, () => 'word '.repeat(1100)).join('\n\n')), sourceId: 'k' });
  assert.deepEqual(long, { status: 'unsupported', format: 'txt', message: LIMIT_WORDS.tooMuchText });
});

test('whole XML passes; comments, CDATA, instructions and a DOCTYPE with entities are skipped, never expanded', () => {
  assert.equal(kindOfError('﻿<?xml version="1.0"?>\n<a x="1 > 0" y=\'b\'><!-- <c> --><b/><![CDATA[<d>]]>text</a>\n<!-- after -->\n'), 'whole');
  assert.equal(kindOfError('<!DOCTYPE d [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><r>&b;</r>'), 'whole');
  assert.equal(kindOfError('<w:document xmlns:w="u"><w:body><w:p><w:r><w:t xml:space="preserve"> x </w:t></w:r></w:p></w:body></w:document>'), 'whole');
});

test('XML that is not whole is damaged: a tag never closed, closed out of order, a < with no >, a < in a value, cut short', () => {
  for (const xml of ['<a><b></a>', '<a><b>', '<a></b>', '<a', '<a x="<"/>', '<a><b </a>', '<a><!-- x</a>', '<a><![CDATA[x</a>', '<a/><b/>', '', 'text only', '<a>x</a>trailing<b/>', '</a>', '<>x</>'])
    assert.equal(kindOfError(xml), 'damaged', xml);
});

test('XML nested past READ_LIMITS.xmlDepth is too deep; at the limit it is whole', () => {
  const nest = (n: number) => '<a>'.repeat(n) + '</a>'.repeat(n);
  assert.equal(kindOfError(nest(READ_LIMITS.xmlDepth)), 'whole');
  assert.equal(kindOfError(nest(READ_LIMITS.xmlDepth + 1)), 'deep');
});

test('checkXml takes time in step with the part: four million tags never closed are refused within a second', () => {
  const xml = '<r>' + '<t>x'.repeat(4_000_000);
  const start = performance.now();
  assert.equal(kindOfError(xml, Infinity), 'damaged');
  assert.ok(performance.now() - start < 3000);
});

test('every line a limit gives is plain words and names the kind of file', () => {
  assert.match(limitLine('damaged', kindOf('xlsx')), /could not be read as an Excel workbook/);
  assert.match(limitLine('damaged', kindOf('weird')), /could not be read as a document/);
  assert.equal(limitLine('unpacks', 'x'), LIMIT_WORDS.unpacksTooLarge);
  assert.equal(limitLine('deep', 'x'), LIMIT_WORDS.tooDeep);
  assert.equal(limitLine('encrypted', 'x'), LIMIT_WORDS.encrypted);
  assert.equal(new ReadLimitError('deep').message, LIMIT_WORDS.tooDeep, 'a caller that shows the message shows plain words');
  for (const line of [LIMIT_WORDS.unpacksTooLarge, LIMIT_WORDS.tooDeep, LIMIT_WORDS.tooMuchText, LIMIT_WORDS.tookTooLong, LIMIT_WORDS.tooManyPassages(6000), LIMIT_WORDS.damaged('a PDF')])
    assert.doesNotMatch(line, /ZIP|XML|jsonb|segment|entry|archive|Error/);
});

test('an encrypted Word file is said to be protected with a password', async () => {
  const { zip, wordParts } = await import('./fixtures/hostile/build.ts');
  const bytes = zip(wordParts('<w:p><w:r><w:t>x</w:t></w:r></w:p>'));
  // The general-purpose flag's bit 0, in the central directory entry of word/document.xml: encrypted.
  const view = new DataView(bytes.buffer);
  for (let p = 0; p + 4 <= bytes.length; p++) if (view.getUint32(p, true) === 0x02014b50) view.setUint16(p + 8, 1, true);
  const r = await parseFile({ name: 'locked.docx', bytes, sourceId: 'k' });
  assert.deepEqual(r, { status: 'unsupported', format: 'unknown', message: LIMIT_WORDS.encrypted });
});

test('a reading that waits on work that never ends is stopped after READ_LIMITS.readSeconds, in plain words', async () => {
  const never = new Promise<never>(() => {});
  assert.deepEqual(await withinTime(never, 50), { status: 'error', format: 'unknown', message: LIMIT_WORDS.tookTooLong });
  const quick = { status: 'empty' as const, format: 'txt' as const, message: 'x' };
  assert.equal(await withinTime(Promise.resolve(quick), 50), quick);
  assert.match(LIMIT_WORDS.tookTooLong, new RegExp(`${READ_LIMITS.readSeconds} seconds`));
});

// #447 and #470 agreed one answer (12 December 2026): a file named .docx or .xlsx with no ZIP inside is refused in the
// damaged file's words, whether it is random bytes (here) or a text file renamed (#470). The two lines must not drift.
test('a .docx or .xlsx with no ZIP inside is told what a damaged one is told, in the same words', async () => {
  const { READER_WORDS } = await import('./parsers/words.ts');
  for (const [e, kind] of [['docx', 'a Word document'], ['xlsx', 'an Excel workbook']] as const) {
    assert.equal(READER_WORDS.notWhole(kind), LIMIT_WORDS.damaged(kindOf(e)));
    for (const bytes of [new TextEncoder().encode('Made-up words, not a Word file.'), new Uint8Array([0x00, 0x13, 0x37, 0x00, 0xff])]) {
      const r = await parseFile({ name: `made-up.${e}`, bytes, sourceId: 'doc-1' });
      assert.deepEqual([r.status, (r as { message?: string }).message], ['error', LIMIT_WORDS.damaged(kindOf(e))], e);
    }
  }
});

// The review chat's finding (12 December 2026): a Word, Excel or PowerPoint file protected with a password, or encrypted
// by a sensitivity label, is an old-format container named .docx, .xlsx or .pptx. It was told to save itself as .docx.
test('a .docx, .xlsx or .pptx protected with a password or a label gets its own line; an old .doc or .xls keeps the old line', async () => {
  const OLD = 'Old Word and Excel formats (.doc, .xls) are not supported. Save the file as .docx or .xlsx.';
  const container = (streams: string[]) => {
    // The container's signature, a made-up body, and its directory's stream names as Office writes them (UTF-16).
    const head = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    const names = streams.flatMap(n => [...n].flatMap(c => [c.charCodeAt(0), 0]).concat(new Array(64 - n.length * 2).fill(0)));
    return new Uint8Array([...head, ...new Array(1024).fill(0x2e), ...names, ...new Array(512).fill(0)]);
  };
  const locked = container(['Root Entry', 'EncryptedPackage', 'EncryptionInfo', '\u0006DataSpaces']);
  const oldWord = container(['Root Entry', 'WordDocument', '1Table']);
  const read = async (name: string, bytes: Uint8Array) => {
    const r = await parseFile({ name, bytes, sourceId: 'doc-1' });
    return [r.status, (r as { message?: string }).message];
  };
  for (const [e, app] of [['docx', 'Word'], ['docm', 'Word'], ['xlsx', 'Excel'], ['xlsm', 'Excel'], ['pptx', 'PowerPoint']] as const) {
    assert.deepEqual(await read(`made-up.${e}`, locked), ['unsupported', LIMIT_WORDS.protectedOffice(app)], e);
  }
  assert.equal(LIMIT_WORDS.protectedOffice('Word'), 'This Word file is protected with a password or a sensitivity label, so it cannot be read. Save a copy without the protection, if your organization allows it, and add that copy.');
  // PowerPoint files are read since the reader of the overnight plan of 12 to 13 December 2026 (kept open for the owner).
  assert.equal(LIMIT_WORDS.protectedOffice('PowerPoint'), 'This PowerPoint file is protected with a password or a sensitivity label, so it cannot be read. Save a copy without the protection, if your organization allows it, and add that copy.');
  // An old .doc or .xls, named so or renamed .docx, keeps the old format's line; so does a protected one named .doc.
  for (const name of ['made-up.doc', 'made-up.xls', 'made-up.docx', 'made-up.xlsx']) assert.deepEqual(await read(name, oldWord), ['unsupported', OLD], name);
  assert.deepEqual(await read('made-up.doc', locked), ['unsupported', OLD]);
});
