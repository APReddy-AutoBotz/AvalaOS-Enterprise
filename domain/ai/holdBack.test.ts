import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { abaValid, findHeld, heldCounts, heldLine, holdBackSegments, holdBackTexts, ibanValid, luhn, restoreHeld, verhoeff, type HeldKind } from './holdBack.ts';

// Secrets are put together here so that the repository's own secret scan does not read the test as a leaked key.
const OPENAI_LIKE = 'sk-' + 'proj' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6';
const AWS_LIKE = 'AKIA' + 'IOSFODNN7EXAMPLE';
const GITHUB_LIKE = 'gh' + 'p_' + 'abcdefghijklmnopqrstuvwxyz0123456789';

const kinds = (text: string) => findHeld(text).map(f => [f.kind, text.slice(f.start, f.end)]);

test('the checks: Luhn, IBAN mod-97, ABA and Verhoeff', () => {
  assert.ok(luhn('4111111111111111'));
  assert.ok(!luhn('4111111111111112'));
  assert.ok(ibanValid('DE89 3704 0044 0532 0130 00'));
  assert.ok(ibanValid('GB82WEST12345698765432'));
  assert.ok(!ibanValid('GB82WEST12345698765433'));
  assert.ok(abaValid('021000021'));
  assert.ok(!abaValid('021000022'));
  assert.ok(verhoeff('234567890124'));
  assert.ok(!verhoeff('234567890125'));
});

test('held back: each kind in the forms people write it', () => {
  const cases: [string, HeldKind, string][] = [
    ['Pay with card 4111 1111 1111 1111 please.', 'card', '4111 1111 1111 1111'],
    ['The corporate card is 4242-4242-4242-4242.', 'card', '4242-4242-4242-4242'],
    ['Amex 3782 822463 10005 is on file.', 'card', '3782 822463 10005'],
    ['Their IBAN is DE89 3704 0044 0532 0130 00.', 'bank_account', 'DE89 3704 0044 0532 0130 00'],
    ['Pay to GB82WEST12345698765432 by Friday.', 'bank_account', 'GB82WEST12345698765432'],
    ['Credit a/c no. 50100123456789 at HDFC.', 'bank_account', '50100123456789'],
    ['The bank account number is 12345678.', 'bank_account', '12345678'],
    ['Use sort code 20-00-00 for the transfer.', 'bank_account', '20-00-00'],
    ['The routing number 021000021 is for the US entity.', 'bank_code', '021000021'],
    ['Her Aadhaar is 2345 6789 0124.', 'identity', '2345 6789 0124'],
    ['Aadhaar number 234567890124 was checked.', 'identity', '234567890124'],
    ['The supplier PAN is ABCPE1234F.', 'identity', 'ABCPE1234F'],
    ['SSN 123-45-6789 is on the W-9.', 'identity', '123-45-6789'],
    ['NI number AB 12 34 56 C on the form.', 'identity', 'AB 12 34 56 C'],
    ['Her National Insurance AB123456C is on file.', 'identity', 'AB123456C'],
    // A supplier's, vendor's or customer's bank account is held back: the cue says bank (owner, 6 December 2026).
    ["The supplier's bank account number is 50100123456789.", 'bank_account', '50100123456789'],
    ['Vendor bank account 12345678 changed last week.', 'bank_account', '12345678'],
    ['Refund to the customer bank account number 9876543210.', 'bank_account', '9876543210'],
    ['New supplier bank details: account number 40012345678.', 'bank_account', '40012345678'],
    ['Ring Rahul on +91 98765 43210 if it fails.', 'phone', '+91 98765 43210'],
    ['Call 07700 900123 for the UK desk.', 'phone', '07700 900123'],
    ['His mobile is 9876543210.', 'phone', '9876543210'],
    [`The key ${OPENAI_LIKE} was pasted here.`, 'secret', OPENAI_LIKE],
    [`AWS ${AWS_LIKE} in the config.`, 'secret', AWS_LIKE],
    [`Token ${GITHUB_LIKE} for the repo.`, 'secret', GITHUB_LIKE],
    ['The bot password: Tr0ub4dor&3 is shared.', 'secret', 'Tr0ub4dor&3'],
    ['The password is S3cret!2026.', 'secret', 'S3cret!2026'],
  ];
  for (const [text, kind, value] of cases) assert.deepEqual(kinds(text), [[kind, value]], text);
});

test('not held back: business figures, document numbers, codes, dates, names and email addresses', () => {
  const sentences = [
    'We get 9,000 to 10,000 invoices a month.',
    'Invoices over €10,000 need a second approver; ₹2,50,000 is the CFO limit.',
    'The total was 1,500.00 and 95–98% are matched first time.',
    'It is a 3-way match with a 2-step approval.',
    'Received 24/11/2026, posted 2026-11-24 at 09:30, in Q3 FY2026.',
    'PO 4500012345 and invoice INV-2026-00123 were matched.',
    'Post to GL account 400000, cost centre 1020, company code 1000, plant 1100.',
    'The vendor account 100234 is blocked; the vendor account number 100234 too.',
    'Vendor account 100234 is on hold.',
    'GL account 400000 takes the freight.',
    'Ticket SR123456A was raised for it.',
    'Change request CR 12 34 56 B moved the date.',
    'Use MIRO, ME21N and FB60 in SAP S/4HANA 2023.',
    'We follow ISO 27001 and SOX 404.',
    'The office is in Pune 411001; the branch IFSC is HDFC0001234.',
    'An internal reference 1234567890123452 is on the voucher.',
    'The batch 9000000000000000 ran overnight.',
    'Document 450001234509 was parked.',
    'Ask Meera Iyer (meera.iyer@example.com) or call the AP desk.',
    'The password is required for the robot user.',
    'The bank account details are checked within 2 days.',
    'Call volumes are about 1800 a month.',
  ];
  for (const s of sentences) assert.deepEqual(kinds(s), [], s);
});

test('one call: the same value gets the same placeholder across texts; restored by exact placeholder only', () => {
  const a = 'Pay IBAN DE89 3704 0044 0532 0130 00 now.';
  const b = 'Confirm DE89 3704 0044 0532 0130 00 and card 4111 1111 1111 1111.';
  const held = holdBackTexts([a, b, 'Nothing here.']);
  assert.deepEqual(held.texts, ['Pay IBAN [bank account number 1] now.', 'Confirm [bank account number 1] and card [card number 1].', 'Nothing here.']);
  assert.deepEqual(held.counts, { bank_account: 2, card: 1 });
  assert.equal(held.restore.size, 2);

  const reply = { answers: [{ value: 'Paid to [bank account number 1]', excerpt: 'Confirm [bank account number 1] and card [card number 1].' }], other: '[card number 2] and bank account number 1', n: 3 };
  const restored = restoreHeld(reply, held.restore);
  assert.equal(restored.answers[0].value, 'Paid to DE89 3704 0044 0532 0130 00');
  assert.equal(restored.answers[0].excerpt, b);
  assert.equal(restored.other, '[card number 2] and bank account number 1', 'an unknown or altered placeholder is left as it came');
  assert.equal(restored.n, 3);
  assert.deepEqual(restoreHeld(reply, new Map()), reply);

  // A later part of the same call (a listing) keeps the numbering.
  const later = holdBackTexts(['Listing: DE89 3704 0044 0532 0130 00; 4242 4242 4242 4242'], held);
  assert.deepEqual(later.texts, ['Listing: [bank account number 1]; [card number 2]']);
  assert.equal(later.restore.get('[card number 2]'), '4242 4242 4242 4242');
});

test('segments keep every other field; a segment with nothing to hold back is the same object', () => {
  const segs = [{ id: 'n:1', text: 'a/c no. 50100123456789', locator: 'Answer 1' }, { id: 'n:2', text: 'Nothing.' }];
  const { segments, held } = holdBackSegments(segs);
  assert.deepEqual(segments[0], { id: 'n:1', text: 'a/c no. [bank account number 1]', locator: 'Answer 1' });
  assert.equal(segments[1], segs[1]);
  assert.equal(held.counts.bank_account, 1);
});

test('the line says counts only, never a value', () => {
  const text = 'Card 4111 1111 1111 1111, IBAN DE89 3704 0044 0532 0130 00, a/c no. 50100123456789, call +91 98765 43210.';
  assert.equal(heldLine(heldCounts(text)), 'Held back before sending: 1 card number, 2 bank account numbers, 1 phone number.');
  assert.equal(heldLine({}), '');
  assert.equal(heldLine({ secret: 1, identity: 2 }), 'Held back before sending: 2 identity numbers, 1 secret.');
});

test('every text we hold holds nothing to hold back: the sources, replays, measure, demo and their answers', () => {
  const files = [
    ...['eval/corpus/ap-invoice/sources', 'eval/discovery', 'eval/discovery/call', 'eval/ask', 'public/demo-data', 'public/demo-data/teardowns']
      .flatMap(dir => fs.readdirSync(dir).map(f => path.join(dir, f)))
      .filter(f => /\.(vtt|srt|txt|drawio|json)$/.test(f))
      // The hold-back replay's notes hold five planted numbers on purpose (eval/discovery/call/held.test.ts checks them).
      .filter(f => path.basename(f) !== 'h1-notes.txt'),
    'eval/corpus/ap-invoice/expected.model.json',
    'eval/corpus/ap-invoice/build/make_sop.py',
  ];
  assert.ok(files.length >= 15, String(files.length));
  const found = files.flatMap(f => {
    const text = fs.readFileSync(f, 'utf8');
    return findHeld(text).map(h => `${f}: ${h.kind} "${text.slice(h.start, h.end)}"`);
  });
  assert.deepEqual(found, []);
});

test('known misses, kept on purpose so that a change to them is a decision: a password that is a plain word, a landline without its country code', () => {
  // "password: changeme" would also match "the password is required"; a plain word is not read as a password.
  assert.deepEqual(kinds('The bot password: changeme'), []);
  // UK and Indian landlines are written in too many groupings to tell from figures without the country code.
  assert.deepEqual(kinds('tel. no 020 7946 0958'), []);
  assert.deepEqual(kinds('tel. +44 20 7946 0958'), [['phone', '+44 20 7946 0958']]);
});
