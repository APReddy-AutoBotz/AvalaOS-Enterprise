// An email saved as a file (.eml) as a source (overnight plan of 12 to 13 December 2026, second chat, block 4; kept open
// for the owner): the message, the thread in order, attachments named but not read, no address in a passage's label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from './parsers/index.ts';
import { decodeWords, htmlToText } from './parsers/eml.ts';
import { locatorLabel, type ParseResult } from './segment.ts';
import { READ_LIMITS } from './limits.ts';
import { base64, eml, longChain, nestedParts, OUTLOOK, THREAD } from './fixtures/eml/build.ts';
import { formatFromName, FORMAT_LABEL, sourceKey } from '../workspace/sources.ts';

const read = (bytes: Uint8Array, name = 'made-up.eml') => parseFile({ name, bytes, sourceId: 'mail-1' });
const ok = (r: ParseResult) => { assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.message); return r as Extract<ParseResult, { status: 'ok' }>; };
const labels = (r: ParseResult) => ok(r).segments.map(s => locatorLabel(s.locator));
const NO_ADDRESS = /@|made-up\.example/;

test('a reply: the thread in order, oldest first, each passage saying its message, date and sender, the signature and the "wrote:" lines left out', async () => {
  const r = ok(await read(eml({ body: THREAD })));
  assert.equal(r.format, 'eml');
  assert.deepEqual(r.segments.map(s => [s.kind, locatorLabel(s.locator), s.text]), [
    ['heading', 'Subject, message 3 of 3', 'Made-up: invoice approvals this month'],
    ['paragraph', 'Meera Iyer, Message 1 of 3, 10 Dec 2026', 'Ravi, how long do stores take to post a goods receipt?\nWe see invoices waiting a week.'],
    ['paragraph', 'Ravi Kumar, Message 2 of 3, 11 Dec 2026', 'Stores post the goods receipt within two working days of delivery.'],
    ['paragraph', 'Meera Iyer, Message 3 of 3, 12 Dec 2026', 'Thanks Ravi. Then we park them until the goods receipt is posted.'],
    ['paragraph', 'Meera Iyer, Message 3 of 3, 12 Dec 2026', 'Meera'],
  ]);
  assert.match(r.warnings[0]!, /^Read as a thread of 3 messages, oldest first\./);
  for (const s of r.segments) assert.doesNotMatch(s.text, /wrote:|\+91|Manager - Accounts Payable/);
});

test('Outlook\'s "From: … Sent: …" block and a forwarded message start an earlier message; their header lines are not kept', async () => {
  const r = ok(await read(eml({ body: OUTLOOK, from: 'Finance Controller <controller@made-up.example>' })));
  assert.deepEqual(r.segments.filter(s => s.kind === 'paragraph').map(s => [locatorLabel(s.locator), s.text]), [
    ['Sunita Rao, Message 1 of 2, 11 Dec 2026', 'Please approve the non-PO invoice from the made-up supplier; it is above INR 5,00,000.'],
    ['Finance Controller, Message 2 of 2, 12 Dec 2026', 'Approved. Please post it today.'],
  ]);
  const fwd = ok(await read(eml({ body: 'See below.\n\n---------- Forwarded message ---------\nFrom: Made-up Supplier <billing@made-up.example>\nDate: Tue, 9 Dec 2026 at 11:00\nSubject: Made-up invoice\nTo: <ap-team@made-up.example>\n\nPlease find our made-up invoice attached.\n' })));
  assert.deepEqual(fwd.segments.filter(s => s.kind === 'paragraph').map(s => [locatorLabel(s.locator), s.text]), [
    ['Made-up Supplier, Message 1 of 2, 9 Dec 2026', 'Please find our made-up invoice attached.'],
    ['Meera Iyer, Message 2 of 2, 12 Dec 2026', 'See below.'],
  ]);
});

test('a plain text and a formatted version: the plain text is read, in its own character set and transfer encoding', async () => {
  const r = ok(await read(eml({
    multipart: 'multipart/alternative',
    parts: [
      { type: 'text/plain; charset=iso-8859-1', encoding: 'quoted-printable', body: 'The caf=E9 supplier sends a r=\nevised invoice.' },
      { type: 'text/html; charset=utf-8', body: '<p>Not this one.</p>' },
    ],
  })));
  assert.deepEqual(r.segments.filter(s => s.kind === 'paragraph').map(s => s.text), ['The café supplier sends a revised invoice.']);
  assert.deepEqual(r.warnings, []);
});

test('a formatted version only: read as text, quotes and all, and said so', async () => {
  const html = '<html><head><style>p{color:red}</style></head><body><div>Yes, the tolerance is 2%.</div><div><br></div>'
    + '<div>On Thu, 11 Dec 2026 at 16:02, Ravi Kumar &lt;ravi.kumar@made-up.example&gt; wrote:</div>'
    + '<blockquote><p>Is the price tolerance 2% or 5%?</p></blockquote></body></html>';
  const r = ok(await read(eml({ type: 'text/html; charset=utf-8', body: html })));
  assert.deepEqual(r.segments.filter(s => s.kind === 'paragraph').map(s => [locatorLabel(s.locator), s.text]), [
    ['Ravi Kumar, Message 1 of 2, 11 Dec 2026', 'Is the price tolerance 2% or 5%?'],
    ['Meera Iyer, Message 2 of 2, 12 Dec 2026', 'Yes, the tolerance is 2%.'],
  ]);
  assert.ok(r.warnings.some(w => /no plain-text version/.test(w)));
  assert.equal(htmlToText('<table><tr><td>A</td><td>B</td></tr></table>').trim(), 'A | B |');
});

test('attachments are named, not read, an attached email too; the message is read', async () => {
  const r = ok(await read(eml({
    parts: [
      { type: 'text/plain; charset=utf-8', body: 'The made-up invoice and the tracker are attached.' },
      { type: 'application/pdf; name="invoice-001.pdf"', encoding: 'base64', disposition: 'attachment; filename="invoice-001.pdf"', body: base64('%PDF-1.4 made-up') },
      { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', encoding: 'base64', disposition: "attachment; filename*=UTF-8''AP%20tracker%20%E2%80%93%20Dec.xlsx", body: base64('PK made-up') },
      { type: 'message/rfc822', disposition: 'attachment', body: 'From: x\nSubject: Made-up earlier email\n\nNot read.' },
      { type: 'text/plain; name="notes.txt"', disposition: 'attachment; filename="notes.txt"', body: 'Not read either.' },
    ],
  })));
  assert.deepEqual(r.segments.filter(s => s.kind === 'paragraph').map(s => s.text), ['The made-up invoice and the tracker are attached.']);
  assert.deepEqual(r.warnings, ['The 4 attachments "invoice-001.pdf", "AP tracker – Dec.xlsx", "an attached email", "notes.txt" were not read. Add each as their own source to read them.']);
});

test('no address is ever kept in a passage\'s label, from a name, a subject or a quoted header', async () => {
  const cases = [
    eml({ body: THREAD }),
    eml({ body: OUTLOOK }),
    eml({ from: 'meera.iyer@made-up.example', subject: 'Made-up: ask meera.iyer@made-up.example', body: 'Made-up words.\n\nOn Thu, 11 Dec 2026, ravi.kumar@made-up.example wrote:\n> Made-up earlier words.' }),
    eml({ from: '"Iyer, Meera" <meera.iyer@made-up.example>', body: 'Made-up words.' }),
    eml({ from: '=?UTF-8?B?TcOpcmEgSXllcg==?= <meera.iyer@made-up.example>', subject: '=?ISO-8859-1?Q?Caf=E9_invoices?=', body: 'Made-up words.' }),
  ];
  const all: string[] = [];
  for (const c of cases) all.push(...labels(await read(c)));
  for (const l of all) assert.doesNotMatch(l, NO_ADDRESS, l);
  assert.ok(all.includes('Iyer, Meera, Message 1 of 1, 12 Dec 2026'));
  assert.ok(all.includes('Méra Iyer, Message 1 of 1, 12 Dec 2026'));
  // A sender known only by an address is named by nobody.
  assert.ok(all.includes('Message 2 of 2, 12 Dec 2026'));
  assert.equal(decodeWords('=?UTF-8?Q?Made-up_=E2=80=93_words?='), 'Made-up – words');
});

test('hostile emails: not an email, encrypted, nested past the limit, a chain past the limit, no text', async () => {
  const notEmail = await read(new TextEncoder().encode('Just some made-up words, not an email.\n'));
  assert.deepEqual([notEmail.status, notEmail.status !== 'ok' && notEmail.message], ['unsupported', 'This file does not look like an email message, so it was not read. Save the email from your mail program as a .eml file and add that.']);
  const encrypted = await read(eml({ type: 'application/pkcs7-mime; smime-type=enveloped-data; name="smime.p7m"', body: base64('made-up') }));
  assert.match(encrypted.status !== 'ok' ? encrypted.message : '', /This email is encrypted, so it cannot be read/);
  // The limit holds: one level under it is read, one over it is refused in plain words.
  assert.equal((await read(nestedParts(READ_LIMITS.mimeDepth))).status, 'ok');
  const deep = await read(nestedParts(READ_LIMITS.mimeDepth + 1));
  assert.match(deep.status !== 'ok' ? deep.message : '', /has far more parts, or parts inside parts, than a mail program writes/);
  const chain = ok(await read(longChain(READ_LIMITS.threadMessages + 50)));
  assert.equal(chain.segments.filter(s => s.kind === 'paragraph').length, READ_LIMITS.threadMessages);
  assert.match(locatorLabel(chain.segments.at(-1)!.locator), new RegExp(`Message ${READ_LIMITS.threadMessages} of ${READ_LIMITS.threadMessages}`));
  assert.ok(chain.warnings.includes(`Only the latest ${READ_LIMITS.threadMessages} messages of this thread were read; the earlier ones it quotes were not. Add an earlier email of the thread as its own source to read them.`));
  // The latest messages are the ones read.
  assert.equal(chain.segments.at(-1)!.text, `Made-up message ${READ_LIMITS.threadMessages + 50}.`);
  const empty = await read(eml({ body: '\n\n' }));
  assert.deepEqual([empty.status, empty.status !== 'ok' && empty.message], ['empty', 'No text was found in the email.']);
});

test('an email is a source of its own kind: key, label and the file picker', () => {
  assert.equal(formatFromName('Made-up thread.eml'), 'eml');
  assert.equal(sourceKey('eml', ['mail-1']), 'mail-2');
  assert.equal(FORMAT_LABEL.eml, 'Email');
});

test('the email limits: parts at READ_LIMITS.mimeParts are read and one more is refused; a chain quoted 2,000 deep stops at READ_LIMITS.threadWork, within seconds', async () => {
  // The message itself is one part, the multipart around them another.
  const parts = (n: number) => eml({ parts: Array.from({ length: n }, (_, i) => ({ type: 'text/plain', body: i ? 'x' : 'Made-up words.' })) });
  assert.equal((await read(parts(READ_LIMITS.mimeParts - 1))).status, 'ok');
  const over = await read(parts(READ_LIMITS.mimeParts));
  assert.match(over.status !== 'ok' ? over.message : '', /far more parts/);
  const file = longChain(2000);
  const t = Date.now();
  const chain = ok(await read(file));
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
  const read_ = chain.segments.filter(s => s.kind === 'paragraph').length;
  assert.ok(read_ > 1 && read_ < READ_LIMITS.threadMessages, `${read_} messages: the work limit, not the count, stopped it`);
  assert.ok(chain.warnings.some(w => /^Only the latest/.test(w)));
});

test('an Outlook .msg file is told how to save the email as one Avala OS reads, not that it is an old Word or Excel file', async () => {
  const msg = await read(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(500).fill(0)]), 'made-up.msg');
  assert.deepEqual([msg.status, msg.status !== 'ok' && msg.message], ['unsupported', "Outlook's own email files (.msg) are not read. Save the email as a .eml file instead, if your mail program can, and add that."]);
});
