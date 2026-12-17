// The Portfolio as a file (night plan 3 of 13 December 2026, third chat, task 3; kept open for the owner): no email
// address anywhere in it, cells a spreadsheet reads safely, and every column the Portfolio shows. Made-up rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cell, portfolioCsv, portfolioFileName, PORTFOLIO_CSV_HEADINGS, withoutAddresses, type PortfolioCsvRow } from './portfolioCsv.ts';

const row = (o: Partial<PortfolioCsvRow>): PortfolioCsvRow => ({
  rank: 1, name: 'Made-up invoices', stage: 'In the comparison', status: 'Working draft', recommendation: 'Rule-based RPA', stepsThatFit: '70%',
  hours: 'Up to 13,760', owner: 'Made-up Priya Sharma', questionsNow: 2, answersToConfirm: 0, canWait: 10, approvedVersion: '', ...o,
});
const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

test('every column the Portfolio shows, in order, one row per process', () => {
  const csv = portfolioCsv([row({}), row({ rank: null, name: 'Made-up refunds', stage: 'Documented as it is', recommendation: 'Documented as it is, not assessed', stepsThatFit: '', hours: '', questionsNow: 1, answersToConfirm: null, canWait: null, approvedVersion: 'Version 2' })]);
  assert.ok(csv.startsWith('﻿'));
  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines[0], PORTFOLIO_CSV_HEADINGS.join(','));
  assert.equal(lines[1], '1,Made-up invoices,In the comparison,Working draft,Rule-based RPA,70%,"Up to 13,760",Made-up Priya Sharma,2,0,10,');
  assert.equal(lines[2], ',Made-up refunds,Documented as it is,Working draft,"Documented as it is, not assessed",,,Made-up Priya Sharma,1,,,Version 2');
});

test('no email address anywhere in the file, whatever column holds one', () => {
  const csv = portfolioCsv([
    row({ owner: 'Made-up Priya Sharma <priya.sharma@example.com>' }),
    row({ owner: 'meera@example.org' }),
    row({ owner: 'Made-up Ravi (ravi.k@example.co.in), AP lead' }),
    row({ name: 'Made-up invoices for finance@example.com', status: 'Approved version 1', recommendation: 'Ask ops@example.net' }),
  ]);
  assert.doesNotMatch(csv, ADDRESS);
  assert.doesNotMatch(csv, /@/);
  assert.match(csv, /,Made-up Priya Sharma,/);
  assert.match(csv, /,Not recorded,/, 'an owner that was only an address');
  assert.match(csv, /,"Made-up Ravi, AP lead",/);
  assert.equal(withoutAddresses('a@b.co'), null);
});

test('cells a spreadsheet reads safely: commas, quotes, line breaks and formulas', () => {
  assert.equal(cell('Made-up, with a comma'), '"Made-up, with a comma"');
  assert.equal(cell('Made-up "quoted"'), '"Made-up ""quoted"""');
  assert.equal(cell('Made-up\nline'), '"Made-up\nline"');
  assert.equal(cell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(cell('+1'), "'+1");
  assert.equal(cell('-made-up'), "'-made-up");
  assert.equal(cell(-3), '-3', 'a number stays a number');
  assert.equal(cell(null), '');
  assert.equal(portfolioFileName('13 December 2026'), 'Portfolio 13 December 2026.csv');
});
